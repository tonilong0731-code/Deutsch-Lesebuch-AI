import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const PRIVACY_VERSION = '2026-12-15';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ALLOWED_ANALYTICS_KEYS = new Set([
  'mode',
  'domain',
  'domain_label',
  'text_type',
  'text_type_label',
  'scene_key',
  'scene_zh',
  'word_count',
  'retry_used',
  'cefr_score',
  'cefr_label',
  'estimated_vocab_count',
  'lemma_id',
  'is_target',
  'action_type',
  'comprehension_total',
  'comprehension_correct',
  'gender_total',
  'gender_correct',
  'collocation_total',
  'collocation_correct',
  'translation_total',
  'translation_passed',
  'exercise_type',
  'provider',
  'model',
  'available',
  'term',
  'ai_provider',
  'ai_model',
  'duration_ms',
  'success',
  'cefr_delta',
  'quiz_accuracy',
]);

/**
 * Central account/session/consent/analytics store for the public version.
 * Learning content lives in one SQLite database per user (see publicServer.js).
 */
export function createAuthStore(authDbPath) {
  if (authDbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(authDbPath), { recursive: true });
  }
  const db = new DatabaseSync(authDbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      public_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS consents (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      privacy_version TEXT NOT NULL,
      analytics_opt_in INTEGER NOT NULL DEFAULT 0,
      accepted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anon_id TEXT NOT NULL,
      event_name TEXT NOT NULL,
      properties TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_analytics_events_time ON analytics_events(created_at);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_name ON analytics_events(event_name);
  `);

  // Keep raw analytics bounded to about 12 months and drop expired sessions on boot.
  const analyticsCutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM analytics_events WHERE created_at < ?').run(analyticsCutoff);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());

  const insertUser = db.prepare(`
    INSERT INTO users (public_id, email, password_hash, created_at)
    VALUES (?, ?, ?, ?)
  `);
  const findUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
  const findUserById = db.prepare('SELECT * FROM users WHERE id = ?');
  const insertSession = db.prepare(`
    INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const findSession = db.prepare(`
    SELECT u.id, u.public_id, u.email, u.created_at, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `);
  const touchSession = db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const purgeExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const findConsent = db.prepare('SELECT * FROM consents WHERE user_id = ?');
  const upsertConsent = db.prepare(`
    INSERT INTO consents (user_id, privacy_version, analytics_opt_in, accepted_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      privacy_version = excluded.privacy_version,
      analytics_opt_in = excluded.analytics_opt_in,
      accepted_at = excluded.accepted_at,
      updated_at = excluded.updated_at
  `);
  const insertAnalytics = db.prepare(`
    INSERT INTO analytics_events (anon_id, event_name, properties, created_at)
    VALUES (?, ?, ?, ?)
  `);

  function createUser({ email, password }) {
    const cleanEmail = normalizeEmail(email);
    validateEmail(cleanEmail);
    validatePassword(password);
    if (findUserByEmail.get(cleanEmail)) {
      throw httpError('这个邮箱已经注册过了，请直接登录。', 409, 'EMAIL_TAKEN');
    }
    const now = new Date().toISOString();
    const publicId = crypto.randomUUID();
    const passwordHash = hashPassword(password);
    let result;
    try {
      result = insertUser.run(publicId, cleanEmail, passwordHash, now);
    } catch (err) {
      if (String(err.message || '').includes('UNIQUE')) {
        throw httpError('这个邮箱已经注册过了，请直接登录。', 409, 'EMAIL_TAKEN');
      }
      throw err;
    }
    return { id: Number(result.lastInsertRowid), public_id: publicId, email: cleanEmail, created_at: now };
  }

  function authenticate({ email, password }) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || typeof password !== 'string') return null;
    const row = findUserByEmail.get(cleanEmail);
    if (!row) return null;
    if (!verifyPassword(password, row.password_hash)) return null;
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, row.id);
    return { id: row.id, public_id: row.public_id, email: row.email, created_at: row.created_at };
  }

  function createSession(userId) {
    purgeExpiredSessions.run(new Date().toISOString());
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
    insertSession.run(tokenHash, userId, createdAt, expiresAt, createdAt);
    return { token, expires_at: expiresAt };
  }

  function getSessionUser(token) {
    if (!token) return null;
    const tokenHash = hashToken(String(token));
    const row = findSession.get(tokenHash, new Date().toISOString());
    if (!row) return null;
    touchSession.run(new Date().toISOString(), tokenHash);
    return {
      id: row.id,
      public_id: row.public_id,
      email: row.email,
      created_at: row.created_at,
      session_expires_at: row.expires_at,
    };
  }

  function revokeSession(token) {
    if (!token) return;
    deleteSession.run(hashToken(String(token)));
  }

  function getUserById(userId) {
    const row = findUserById.get(Number(userId));
    if (!row) return null;
    return { id: row.id, public_id: row.public_id, email: row.email, created_at: row.created_at };
  }

  function getConsent(userId) {
    const row = findConsent.get(Number(userId));
    if (!row) {
      return {
        accepted: false,
        privacy_version: null,
        analytics_opt_in: false,
        accepted_at: null,
      };
    }
    return {
      accepted: row.privacy_version === PRIVACY_VERSION,
      privacy_version: row.privacy_version,
      analytics_opt_in: Boolean(row.analytics_opt_in),
      accepted_at: row.accepted_at,
      stale: row.privacy_version !== PRIVACY_VERSION,
    };
  }

  function setConsent(userId, { privacy_version = PRIVACY_VERSION, analytics_opt_in = false } = {}) {
    const now = new Date().toISOString();
    upsertConsent.run(
      Number(userId),
      String(privacy_version || PRIVACY_VERSION),
      analytics_opt_in ? 1 : 0,
      now,
      now
    );
    return getConsent(userId);
  }

  function recordAnalyticsEvent(userId, eventName, properties = {}) {
    const consent = getConsent(userId);
    if (!consent.accepted || !consent.analytics_opt_in) return false;
    const user = getUserById(userId);
    if (!user) return false;
    const event = String(eventName || '').trim().slice(0, 80);
    if (!event) return false;
    const cleanProps = {};
    for (const [key, value] of Object.entries(properties || {})) {
      if (!ALLOWED_ANALYTICS_KEYS.has(key)) continue;
      if (value === undefined || value === null) continue;
      if (typeof value === 'string') cleanProps[key] = value.slice(0, 160);
      else if (typeof value === 'number' || typeof value === 'boolean') cleanProps[key] = value;
    }
    const payload = JSON.stringify(cleanProps);
    if (payload.length > 4000) return false;
    insertAnalytics.run(user.public_id, event, payload, new Date().toISOString());
    return true;
  }

  function getAnalyticsEvents({ anonId = '', limit = 100 } = {}) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 1000));
    const rows = anonId
      ? db.prepare('SELECT * FROM analytics_events WHERE anon_id = ? ORDER BY id DESC LIMIT ?').all(String(anonId), safeLimit)
      : db.prepare('SELECT * FROM analytics_events ORDER BY id DESC LIMIT ?').all(safeLimit);
    return rows.map((row) => ({ ...row, properties: safeJsonParse(row.properties) }));
  }

  function close() {
    db.close();
  }

  return {
    createUser,
    authenticate,
    createSession,
    getSessionUser,
    revokeSession,
    getUserById,
    getConsent,
    setConsent,
    recordAnalyticsEvent,
    getAnalyticsEvents,
    close,
  };
}

export function extractSessionCookie(req) {
  const raw = req.headers?.cookie || '';
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (name === 'dl_session') {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function buildSessionCookie(token, expiresAt, { secure = false } = {}) {
  const maxAge = Math.max(60, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  return [
    `dl_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
    secure ? 'Secure' : null,
  ].filter(Boolean).join('; ');
}

export function buildExpiredSessionCookie({ secure = false } = {}) {
  return [
    'dl_session=',
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    secure ? 'Secure' : null,
  ].filter(Boolean).join('; ');
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function validateEmail(email) {
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError('请输入有效的邮箱地址。', 400, 'INVALID_EMAIL');
  }
  return email;
}

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw httpError('密码长度需要在 8 到 128 个字符之间。', 400, 'INVALID_PASSWORD');
  }
  return password;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function httpError(message, statusCode = 400, code = 'BAD_REQUEST') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
