import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createDatabase } from '../db.js';
import { seedDatabase } from '../seedData.js';
import { createPronunciationService, DEFAULT_PRONUNCIATION_USER_AGENT } from '../pronunciation.js';
import { createAppHandler, serveStaticFile } from '../app.js';
import { listAiProviders } from '../aiClient.js';
import {
  PRIVACY_VERSION,
  buildExpiredSessionCookie,
  buildSessionCookie,
  createAuthStore,
  extractSessionCookie,
} from './authStore.js';
import {
  currentAiAnalytics,
  createAiProxy,
  readAiConfigFromHeaders,
  runWithAiContext,
} from './aiProxy.js';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://upload.wikimedia.org",
    "media-src 'self' https://upload.wikimedia.org",
    "connect-src 'self'",
    "font-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

/**
 * Public multi-user HTTP handler.
 *
 * Each account gets its own learning database (the existing single-user schema),
 * so all existing routes work without cross-user query changes. Account/session,
 * consent and optional anonymous analytics live in a separate auth database.
 */
export function createPublicHandler({
  authDbPath,
  usersDir,
  frontendDir,
  authStore: providedAuthStore,
  aiProxy = createAiProxy(),
  cookieSecure,
  audioCacheDir,
  audioFetchImpl = globalThis.fetch,
} = {}) {
  if (!usersDir) throw new Error('usersDir is required');
  fs.mkdirSync(usersDir, { recursive: true });
  const resolvedAudioCacheDir = audioCacheDir || path.join(path.dirname(usersDir), 'audio-cache');
  fs.mkdirSync(resolvedAudioCacheDir, { recursive: true });
  const authStore = providedAuthStore || createAuthStore(authDbPath);
  const ownsAuthStore = !providedAuthStore;
  const authAttempts = new Map();

  const workspaces = new Map();

  function getWorkspace(userId) {
    const existing = workspaces.get(userId);
    if (existing) return existing;
    const dbPath = path.join(usersDir, `${Number(userId)}.db`);
    const db = createDatabase(dbPath);
    seedDatabase(db);
    const basePronunciation = createPronunciationService({ db });
    const pronunciationService = {
      async lookup(term) {
        return proxyWikimediaAudio(await basePronunciation.lookup(term));
      },
      getCached(term) {
        return proxyWikimediaAudio(basePronunciation.getCached(term));
      },
    };
    const handler = createAppHandler({
      db,
      deepseek: aiProxy,
      frontendDir,
      pronunciationService,
      persistUserText: false,
      onEvent(eventName, properties) {
        try {
          authStore.recordAnalyticsEvent(userId, eventName, {
            ...(properties || {}),
            ...currentAiAnalytics(),
          });
        } catch {
          // Analytics must never break learning requests.
        }
      },
    });
    const workspace = { db, handler, userId };
    workspaces.set(userId, workspace);
    return workspace;
  }

  async function handlePublicRequest(req, res) {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return sendJson(res, 400, { error: '无效的请求地址', code: 'BAD_URL' });
    }
    const pathname = url.pathname;

    res._disableCors = true;
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(name, value);
    }

    try {
      if (!pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          return sendJson(res, 405, { error: '不支持的请求方法', code: 'METHOD_NOT_ALLOWED' });
        }
        return serveStaticFile(frontendDir, pathname, res);
      }

      if (req.method === 'OPTIONS') {
        return sendJson(res, 204, {});
      }

      if (pathname !== '/api/auth/register' && pathname !== '/api/auth/login' && pathname !== '/api/auth/me') {
        const unsafeMethod = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
        if (unsafeMethod && isCrossOriginRequest(req)) {
          return sendJson(res, 403, { error: '跨站请求被拒绝', code: 'BAD_ORIGIN' });
        }
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          publicMode: true,
          authRequired: true,
          privacyVersion: PRIVACY_VERSION,
          aiProviders: listAiProviders(),
        });
      }

      if (pathname === '/api/auth/me' && req.method === 'GET') {
        const { user } = getAuth(req, authStore);
        if (!user) {
          return sendJson(res, 200, {
            authenticated: false,
            authRequired: true,
            privacyVersion: PRIVACY_VERSION,
          });
        }
        return sendJson(res, 200, {
          authenticated: true,
          authRequired: true,
          user: publicUser(user),
          consent: authStore.getConsent(user.id),
          privacyVersion: PRIVACY_VERSION,
        });
      }

      if (pathname === '/api/auth/register' && req.method === 'POST') {
        if (isAuthRateLimited(authAttempts, req, 'register', 20, 10 * 60 * 1000)) {
          return sendJson(res, 429, { error: '操作过于频繁，请稍后再试。', code: 'RATE_LIMITED' });
        }
        const body = await readJsonBody(req);
        const user = authStore.createUser({ email: body.email, password: body.password });
        const session = authStore.createSession(user.id);
        res.setHeader('Set-Cookie', buildSessionCookie(session.token, session.expires_at, {
          secure: isSecureRequest(req, cookieSecure),
        }));
        return sendJson(res, 200, {
          authenticated: true,
          user: publicUser(user),
          consent: authStore.getConsent(user.id),
          privacyVersion: PRIVACY_VERSION,
        });
      }

      if (pathname === '/api/auth/login' && req.method === 'POST') {
        if (isAuthRateLimited(authAttempts, req, 'login', 30, 10 * 60 * 1000)) {
          return sendJson(res, 429, { error: '尝试次数过多，请稍后再试。', code: 'RATE_LIMITED' });
        }
        const body = await readJsonBody(req);
        const user = authStore.authenticate({ email: body.email, password: body.password });
        if (!user) {
          return sendJson(res, 401, { error: '邮箱或密码不正确。', code: 'BAD_CREDENTIALS' });
        }
        const session = authStore.createSession(user.id);
        res.setHeader('Set-Cookie', buildSessionCookie(session.token, session.expires_at, {
          secure: isSecureRequest(req, cookieSecure),
        }));
        return sendJson(res, 200, {
          authenticated: true,
          user: publicUser(user),
          consent: authStore.getConsent(user.id),
          privacyVersion: PRIVACY_VERSION,
        });
      }

      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        const { token } = getAuth(req, authStore);
        if (token) authStore.revokeSession(token);
        res.setHeader('Set-Cookie', buildExpiredSessionCookie({
          secure: isSecureRequest(req, cookieSecure),
        }));
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/privacy/consent' && req.method === 'POST') {
        const { user } = getAuth(req, authStore);
        if (!user) return sendJson(res, 401, { error: '请先登录。', code: 'UNAUTHORIZED', authRequired: true });
        const body = await readJsonBody(req);
        if (body.accepted !== true) {
          return sendJson(res, 400, { error: '需要同意隐私与数据说明才能继续使用。', code: 'CONSENT_REQUIRED' });
        }
        if (body.privacy_version && body.privacy_version !== PRIVACY_VERSION) {
          return sendJson(res, 409, { error: '隐私说明已更新，请刷新页面后重新阅读。', code: 'PRIVACY_VERSION_MISMATCH' });
        }
        const consent = authStore.setConsent(user.id, {
          privacy_version: PRIVACY_VERSION,
          analytics_opt_in: body.analytics_opt_in === true,
        });
        return sendJson(res, 200, { consent, privacyVersion: PRIVACY_VERSION });
      }

      const { user } = getAuth(req, authStore);
      if (!user) {
        return sendJson(res, 401, {
          error: '请先登录。',
          code: 'UNAUTHORIZED',
          authRequired: true,
        });
      }

      const consent = authStore.getConsent(user.id);
      if (!consent.accepted) {
        return sendJson(res, 403, {
          error: '请先阅读并同意隐私与数据说明。',
          code: 'CONSENT_REQUIRED',
          authRequired: true,
          privacyVersion: PRIVACY_VERSION,
        });
      }

      if (pathname === '/api/pronunciation/audio' && req.method === 'GET') {
        return handleAudioProxy(req, res, url, {
          audioCacheDir: resolvedAudioCacheDir,
          audioFetchImpl,
        });
      }

      const workspace = getWorkspace(user.id);
      const { aiConfig, error: aiConfigError } = readAiConfigFromHeaders(req.headers);
      const aiContext = { aiConfig, aiConfigError };
      return await runWithAiContext(aiContext, () => workspace.handler(req, res));
    } catch (err) {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      const status = err.statusCode || 500;
      return sendJson(res, status, {
        error: err.message || '服务器内部错误',
        code: err.code || 'ERROR',
      });
    }
  }

  handlePublicRequest.close = () => {
    for (const workspace of workspaces.values()) {
      try {
        workspace.db.close();
      } catch {
        // Already closed; nothing else to release.
      }
    }
    workspaces.clear();
    if (ownsAuthStore) {
      try {
        authStore.close();
      } catch {
        // Already closed.
      }
    }
  };

  return handlePublicRequest;
}

const AUDIO_MIME_BY_EXT = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
};

function proxyWikimediaAudio(result) {
  if (!result?.available || !result.audio_url) return result;
  try {
    const parsed = new URL(result.audio_url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'upload.wikimedia.org') return result;
    return {
      ...result,
      audio_url: `/api/pronunciation/audio?target=${encodeURIComponent(result.audio_url)}`,
    };
  } catch {
    return result;
  }
}

async function handleAudioProxy(req, res, url, { audioCacheDir, audioFetchImpl }) {
  const target = url.searchParams.get('target') || '';
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return sendJson(res, 400, { error: '无效的音频地址', code: 'BAD_AUDIO_URL' });
  }
  const ext = path.extname(parsed.pathname).toLowerCase();
  if (
    parsed.protocol !== 'https:'
    || parsed.hostname !== 'upload.wikimedia.org'
    || (parsed.port && parsed.port !== '443')
    || parsed.username
    || parsed.password
    || !parsed.pathname.startsWith('/wikipedia/commons/')
    || !AUDIO_MIME_BY_EXT[ext]
  ) {
    return sendJson(res, 400, { error: '只允许代理 Wikimedia Commons 的音频文件', code: 'BAD_AUDIO_URL' });
  }

  const cacheKey = crypto.createHash('sha256').update(target).digest('hex');
  const cachePath = path.join(audioCacheDir, `${cacheKey}${ext}`);

  try {
    if (!fs.existsSync(cachePath)) {
      const upstream = await audioFetchImpl(target, {
        headers: {
          'User-Agent': DEFAULT_PRONUNCIATION_USER_AGENT,
          Accept: 'audio/*,*/*;q=0.5',
        },
        signal: AbortSignal.timeout(20000),
      });
      if (!upstream.ok) {
        return sendJson(res, upstream.status === 404 ? 404 : 502, {
          error: '原始录音暂时无法获取',
          code: 'AUDIO_UPSTREAM_ERROR',
        });
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
        return sendJson(res, 502, { error: '录音文件大小异常', code: 'AUDIO_BAD_SIZE' });
      }
      fs.writeFileSync(cachePath, buffer);
    }
    const stat = fs.statSync(cachePath);
    res.writeHead(200, {
      'Content-Type': AUDIO_MIME_BY_EXT[ext],
      'Content-Length': stat.size,
      'Cache-Control': 'private, max-age=86400',
      'Content-Disposition': 'inline',
    });
    fs.createReadStream(cachePath).pipe(res);
    return undefined;
  } catch (err) {
    if (res.headersSent) {
      if (!res.writableEnded) res.end();
      return undefined;
    }
    return sendJson(res, 502, {
      error: err.name === 'TimeoutError' ? '录音下载超时' : '录音下载失败',
      code: 'AUDIO_PROXY_ERROR',
    });
  }
}

function getAuth(req, authStore) {
  const token = extractSessionCookie(req);
  const user = token ? authStore.getSessionUser(token) : null;
  return { token, user };
}

function publicUser(user) {
  return {
    public_id: user.public_id,
    email: user.email,
    created_at: user.created_at,
  };
}

function isAuthRateLimited(attempts, req, action, limit, windowMs) {
  const key = `${action}:${clientIp(req)}`;
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowMs };
    attempts.set(key, entry);
  }
  entry.count += 1;
  if (attempts.size > 5000) {
    for (const [mapKey, value] of attempts) {
      if (value.resetAt <= now) attempts.delete(mapKey);
    }
  }
  return entry.count > limit;
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'unknown';
}

function isSecureRequest(req, cookieSecure) {
  if (cookieSecure === true) return true;
  if (cookieSecure === false) return false;
  if (process.env.COOKIE_SECURE === '1') return true;
  if (process.env.COOKIE_SECURE === '0') return false;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

function isCrossOriginRequest(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host;
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return Boolean(host) && originHost !== host;
  } catch {
    return true;
  }
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 64 * 1024) {
        const err = new Error('请求体过大');
        err.statusCode = 413;
        err.code = 'BODY_TOO_LARGE';
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (req.destroyed) return;
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('无效的 JSON 请求体');
        err.statusCode = 400;
        err.code = 'BAD_JSON';
        reject(err);
      }
    });
    req.on('error', reject);
  });
}
