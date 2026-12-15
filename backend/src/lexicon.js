import { VERB_PREPOSITIONS, VERB_PREPOSITION_META } from './data/verbPrepositions.js';

const PREPOSITIONS = new Set([
  'an', 'auf', 'aus', 'bei', 'für', 'gegen', 'in', 'mit', 'nach', 'über', 'um', 'unter', 'von', 'vor', 'zu',
]);

function normalizeVerb(verb) {
  return String(verb || '').trim().toLowerCase().replace(/^sich\s+/, '');
}

const BY_VERB = new Map();
for (const entry of VERB_PREPOSITIONS) {
  const base = normalizeVerb(entry.verb);
  const rows = BY_VERB.get(base) || [];
  rows.push({ ...entry, baseVerb: base });
  BY_VERB.set(base, rows);
}

export function isPrepositionToken(value) {
  return PREPOSITIONS.has(String(value || '').trim().toLowerCase());
}

export function getVerbPrepositions(verb) {
  return BY_VERB.get(normalizeVerb(verb)) || [];
}

export function getAllowedPrepositions(verb) {
  return Array.from(new Set(getVerbPrepositions(verb).map((entry) => entry.prep)));
}

/**
 * Build short, structured hints for review words so DeepSeek does not invent
 * collocations or wrong governed cases.
 */
export function buildLexiconHints(entries = []) {
  return entries.map((word) => {
    const lemma = word.lemma || '';
    const patterns = getVerbPrepositions(lemma);
    const hints = patterns.slice(0, 3).map((entry) => ({
      verb: entry.verb,
      preposition: entry.prep,
      case: entry.case,
      reflection: entry.refl,
      separable: entry.sep,
      meaning_zh: entry.zh,
      level: entry.level,
    }));
    return {
      lemma,
      pos: word.pos || null,
      verb_preposition_patterns: hints,
    };
  }).filter((x) => x.lemma && x.verb_preposition_patterns.length > 0);
}

/**
 * Check a generated verb+preposition cloze against the curated lexicon.
 * Returns null when the item is acceptable or not a preposition drill.
 */
export function validatePrepositionCloze({ target_lemma, options = [], answer = '' }) {
  const allowed = getAllowedPrepositions(target_lemma);
  if (!allowed.length) return null;
  const optionPreps = options
    .map((o) => String(o || '').trim().toLowerCase())
    .filter((o) => PREPOSITIONS.has(o));
  const normalizedAnswer = String(answer || '').trim().toLowerCase();
  if (optionPreps.length < 2 || !PREPOSITIONS.has(normalizedAnswer)) return null;
  if (!allowed.includes(normalizedAnswer)) {
    return `介词搭配与词表不一致：${target_lemma} 期望 ${allowed.join('/')}，生成了 ${normalizedAnswer}`;
  }
  return null;
}

export { VERB_PREPOSITIONS, VERB_PREPOSITION_META };
