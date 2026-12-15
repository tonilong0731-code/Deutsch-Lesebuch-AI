import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Opens or creates the SQLite database and ensures all 5 core tables exist.
 */
export function createDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS user_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      onboarded INTEGER NOT NULL DEFAULT 0,
      cefr_score REAL NOT NULL DEFAULT 1.5,
      cefr_label TEXT NOT NULL DEFAULT 'A1.2',
      estimated_vocab_count INTEGER NOT NULL DEFAULT 300,
      weak_grammar_tags TEXT NOT NULL DEFAULT '[]',
      topic_preferences TEXT NOT NULL DEFAULT '["日常生活","职场与学习","科技与未来"]',
      diagnostic_summary_zh TEXT NOT NULL DEFAULT '',
      daily_new_word_limit INTEGER NOT NULL DEFAULT 5,
      daily_review_target INTEGER NOT NULL DEFAULT 8,
      total_words_read INTEGER NOT NULL DEFAULT 0,
      articles_completed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vocab_dictionary (
      lemma_id TEXT PRIMARY KEY,
      lemma TEXT NOT NULL,
      pos TEXT NOT NULL,
      gender TEXT,
      plural_or_forms TEXT,
      is_separable INTEGER NOT NULL DEFAULT 0,
      separable_prefix TEXT,
      separable_stem TEXT,
      cefr_level TEXT NOT NULL DEFAULT 'A2',
      freq_rank INTEGER NOT NULL DEFAULT 5000,
      meaning_zh TEXT NOT NULL,
      collocations TEXT NOT NULL DEFAULT '[]',
      synonyms TEXT NOT NULL DEFAULT '[]',
      sample_sentences TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT 'seed',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_vocab_lemma ON vocab_dictionary(lemma);

    CREATE TABLE IF NOT EXISTS user_vocab_state (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lemma_id TEXT NOT NULL UNIQUE REFERENCES vocab_dictionary(lemma_id) ON DELETE CASCADE,
      fsrs_state INTEGER NOT NULL DEFAULT 0,
      fsrs_stability REAL NOT NULL DEFAULT 0,
      fsrs_difficulty REAL NOT NULL DEFAULT 0,
      fsrs_elapsed_days INTEGER NOT NULL DEFAULT 0,
      fsrs_scheduled_days INTEGER NOT NULL DEFAULT 0,
      reps INTEGER NOT NULL DEFAULT 0,
      lapses INTEGER NOT NULL DEFAULT 0,
      next_review_at TEXT NOT NULL,
      last_exposed_at TEXT,
      exposure_count INTEGER NOT NULL DEFAULT 0,
      lookup_count INTEGER NOT NULL DEFAULT 0,
      gender_correct INTEGER NOT NULL DEFAULT 0,
      gender_total INTEGER NOT NULL DEFAULT 0,
      collocation_correct INTEGER NOT NULL DEFAULT 0,
      collocation_total INTEGER NOT NULL DEFAULT 0,
      is_stubborn INTEGER NOT NULL DEFAULT 0,
      focus_reason TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_user_vocab_due ON user_vocab_state(next_review_at);
    CREATE INDEX IF NOT EXISTS idx_user_vocab_stubborn ON user_vocab_state(is_stubborn, lapses);

    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL DEFAULT 'standard',
      title_de TEXT NOT NULL,
      title_zh TEXT NOT NULL DEFAULT '',
      topic TEXT NOT NULL DEFAULT '',
      target_cefr TEXT NOT NULL DEFAULT 'A2.1',
      word_count INTEGER NOT NULL DEFAULT 0,
      paragraphs TEXT NOT NULL DEFAULT '[]',
      target_vocab_ids TEXT NOT NULL DEFAULT '[]',
      vocab_in_context TEXT NOT NULL DEFAULT '{}',
      micro_grammar_notes TEXT NOT NULL DEFAULT '[]',
      memory_anchors TEXT NOT NULL DEFAULT '[]',
      exercises TEXT NOT NULL DEFAULT '{}',
      content_plan TEXT NOT NULL DEFAULT '{}',
      read_status TEXT NOT NULL DEFAULT 'unread',
      user_rating TEXT,
      settlement_summary TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS exposure_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER REFERENCES articles(id) ON DELETE SET NULL,
      lemma_id TEXT NOT NULL REFERENCES vocab_dictionary(lemma_id) ON DELETE CASCADE,
      action_type TEXT NOT NULL,
      context_sentence TEXT NOT NULL DEFAULT '',
      ai_feedback TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_exposure_lemma ON exposure_logs(lemma_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS pronunciation_cache (
      term_key TEXT PRIMARY KEY,
      term TEXT NOT NULL,
      status TEXT NOT NULL,
      audio_url TEXT,
      original_audio_url TEXT,
      source TEXT,
      source_url TEXT,
      file_page_url TEXT,
      license TEXT,
      license_url TEXT,
      artist TEXT,
      credit TEXT,
      mime TEXT,
      reason TEXT,
      fetched_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  ensureColumn(db, 'articles', 'content_plan', "TEXT NOT NULL DEFAULT '{}'");
  ensureDefaultProfile(db);
  return db;
}

function ensureColumn(db, table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function ensureDefaultProfile(db) {
  const existing = db.prepare('SELECT id FROM user_profile WHERE id = 1').get();
  if (!existing) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO user_profile (id, onboarded, cefr_score, cefr_label, estimated_vocab_count, updated_at)
      VALUES (1, 0, 1.5, 'A1.2', 300, ?)
    `).run(now);
  }
}

export function parseJsonSafe(str, fallback) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

export function cefrScoreToLabel(score) {
  const clamped = Math.max(1.0, Math.min(6.0, Number(score) || 1.5));
  const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const idx = Math.min(5, Math.floor(clamped) - 1);
  const frac = clamped - Math.floor(clamped);
  const sub = clamped >= 6.0 ? '2' : frac >= 0.5 ? '2' : '1';
  return `${levels[idx]}.${sub}`;
}

export function getProfile(db) {
  const row = db.prepare('SELECT * FROM user_profile WHERE id = 1').get();
  return {
    ...row,
    onboarded: Boolean(row.onboarded),
    weak_grammar_tags: parseJsonSafe(row.weak_grammar_tags, []),
    topic_preferences: parseJsonSafe(row.topic_preferences, []),
  };
}

export function updateProfile(db, patch) {
  const cur = getProfile(db);
  const nextScore = patch.cefr_score !== undefined
    ? Math.max(1.0, Math.min(6.0, Number(patch.cefr_score)))
    : cur.cefr_score;
  const nextLabel = patch.cefr_label ?? cefrScoreToLabel(nextScore);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE user_profile SET
      onboarded = ?,
      cefr_score = ?,
      cefr_label = ?,
      estimated_vocab_count = ?,
      weak_grammar_tags = ?,
      topic_preferences = ?,
      diagnostic_summary_zh = ?,
      daily_new_word_limit = ?,
      daily_review_target = ?,
      total_words_read = ?,
      articles_completed = ?,
      updated_at = ?
    WHERE id = 1
  `).run(
    patch.onboarded !== undefined ? (patch.onboarded ? 1 : 0) : (cur.onboarded ? 1 : 0),
    Number(nextScore.toFixed(2)),
    nextLabel,
    patch.estimated_vocab_count ?? cur.estimated_vocab_count,
    JSON.stringify(patch.weak_grammar_tags ?? cur.weak_grammar_tags),
    JSON.stringify(patch.topic_preferences ?? cur.topic_preferences),
    patch.diagnostic_summary_zh ?? cur.diagnostic_summary_zh,
    patch.daily_new_word_limit ?? cur.daily_new_word_limit,
    patch.daily_review_target ?? cur.daily_review_target,
    patch.total_words_read ?? cur.total_words_read,
    patch.articles_completed ?? cur.articles_completed,
    now
  );

  return getProfile(db);
}

export function upsertVocabEntry(db, entry) {
  const now = new Date().toISOString();
  const pos = normalizePos(entry.pos);
  const lemma = String(entry.lemma || '').trim();
  const lemmaId = entry.lemma_id || `${lemma}::${pos}`;
  const existing = db.prepare('SELECT * FROM vocab_dictionary WHERE lemma_id = ?').get(lemmaId);

  const collocations = Array.isArray(entry.collocations)
    ? entry.collocations
    : parseJsonSafe(entry.collocations, []);
  const synonyms = Array.isArray(entry.synonyms)
    ? entry.synonyms
    : parseJsonSafe(entry.synonyms, []);
  const samples = Array.isArray(entry.sample_sentences)
    ? entry.sample_sentences
    : parseJsonSafe(entry.sample_sentences, []);

  if (!existing) {
    db.prepare(`
      INSERT INTO vocab_dictionary (
        lemma_id, lemma, pos, gender, plural_or_forms,
        is_separable, separable_prefix, separable_stem,
        cefr_level, freq_rank, meaning_zh,
        collocations, synonyms, sample_sentences, source, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      lemmaId,
      lemma,
      pos,
      entry.gender ?? null,
      entry.plural_or_forms ?? null,
      entry.is_separable ? 1 : 0,
      entry.separable_prefix ?? null,
      entry.separable_stem ?? null,
      entry.cefr_level || 'A2',
      entry.freq_rank ?? 5000,
      entry.meaning_zh || '',
      JSON.stringify(collocations),
      JSON.stringify(synonyms),
      JSON.stringify(samples),
      entry.source || 'deepseek',
      now
    );
  } else {
    // Merge missing details without overwriting richer seed/user metadata
    const mergedCollocs = Array.from(new Set([
      ...parseJsonSafe(existing.collocations, []),
      ...collocations,
    ])).slice(0, 6);
    const mergedSamples = mergeSamples(parseJsonSafe(existing.sample_sentences, []), samples);
    db.prepare(`
      UPDATE vocab_dictionary SET
        gender = COALESCE(gender, ?),
        plural_or_forms = COALESCE(plural_or_forms, ?),
        meaning_zh = CASE WHEN meaning_zh = '' THEN ? ELSE meaning_zh END,
        collocations = ?,
        sample_sentences = ?
      WHERE lemma_id = ?
    `).run(
      entry.gender ?? null,
      entry.plural_or_forms ?? null,
      entry.meaning_zh || '',
      JSON.stringify(mergedCollocs),
      JSON.stringify(mergedSamples),
      lemmaId
    );
  }

  return lemmaId;
}

function mergeSamples(existing, incoming) {
  const seen = new Set(existing.map((s) => s.de));
  const out = [...existing];
  for (const item of incoming) {
    if (item?.de && !seen.has(item.de)) {
      seen.add(item.de);
      out.push(item);
    }
  }
  return out.slice(0, 8);
}

export function normalizePos(pos) {
  const p = String(pos || 'Other').trim();
  const map = {
    noun: 'N', n: 'N', substantiv: 'N',
    verb: 'V', v: 'V',
    adj: 'Adj', adjective: 'Adj', adjektiv: 'Adj',
    adv: 'Adv', adverb: 'Adv',
    prep: 'Prep', preposition: 'Prep', präposition: 'Prep',
    conj: 'Conj', conjunction: 'Conj',
    pron: 'Pron', pronoun: 'Pron',
    chunk: 'Chunk', phrase: 'Chunk',
  };
  return map[p.toLowerCase()] || (['N', 'V', 'Adj', 'Adv', 'Prep', 'Conj', 'Pron', 'Chunk', 'Other'].includes(p) ? p : 'Other');
}

export function ensureUserVocabState(db, lemmaId, initialDueNow = true) {
  const existing = db.prepare('SELECT * FROM user_vocab_state WHERE lemma_id = ?').get(lemmaId);
  if (existing) return existing;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO user_vocab_state (
      lemma_id, fsrs_state, fsrs_stability, fsrs_difficulty,
      fsrs_elapsed_days, fsrs_scheduled_days, reps, lapses,
      next_review_at, updated_at
    ) VALUES (?, 0, 0, 0, 0, 0, 0, 0, ?, ?)
  `).run(lemmaId, initialDueNow ? now : new Date(Date.now() + 86400000).toISOString(), now);
  return db.prepare('SELECT * FROM user_vocab_state WHERE lemma_id = ?').get(lemmaId);
}

export function logExposure(db, { article_id = null, lemma_id, action_type, context_sentence = '', ai_feedback = null }) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO exposure_logs (article_id, lemma_id, action_type, context_sentence, ai_feedback, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    article_id,
    lemma_id,
    action_type,
    context_sentence,
    ai_feedback ? (typeof ai_feedback === 'string' ? ai_feedback : JSON.stringify(ai_feedback)) : null,
    now
  );
}
