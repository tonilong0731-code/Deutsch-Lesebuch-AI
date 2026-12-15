import { splitSentences } from './germanNlp.js';
import { germanWords } from './contentPlanner.js';
import { validatePrepositionCloze } from './lexicon.js';

const COMPREHENSION_TYPES = new Set(['detail', 'main_idea', 'inference', 'speaker_intent']);
const HIGHER_ORDER_TYPES = new Set(['main_idea', 'inference', 'speaker_intent']);
const GENDER_PREPOSITION_BEFORE_GAP = /\b(?:zum|zur|im|am|beim|vom|mit|nach|aus|bei|von|zu|in|an|auf|für|über|unter|vor|hinter|neben|zwischen)\s+_{2,}/i;

export function createDefaultExercises() {
  return {
    reading_comprehension: [],
    gender_drills: [],
    collocation_clozes: [],
    translation_task: null,
  };
}

export function withExerciseDefaults(raw) {
  const base = createDefaultExercises();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    reading_comprehension: Array.isArray(raw.reading_comprehension) ? raw.reading_comprehension : [],
    gender_drills: Array.isArray(raw.gender_drills) ? raw.gender_drills : [],
    collocation_clozes: Array.isArray(raw.collocation_clozes) ? raw.collocation_clozes : [],
    translation_task: raw.translation_task && typeof raw.translation_task === 'object' ? raw.translation_task : null,
  };
}

function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < String(input).length; i++) {
    hash ^= String(input).charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return function rng() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleOptions(options, answerIndex, seed) {
  const rng = mulberry32(hashString(seed));
  const items = options.map((text, index) => ({ text, correct: index === answerIndex }));
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return {
    options: items.map((item) => item.text),
    answerIndex: items.findIndex((item) => item.correct),
  };
}

function cleanString(value) {
  return String(value ?? '').trim();
}

function normalizeEvidenceText(value) {
  return cleanString(value)
    .toLowerCase()
    .replace(/[„“”"‚‘’']/g, '')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasSharedWordNgram(a, b, n = 5) {
  const wordsA = germanWords(a);
  const wordsB = germanWords(b);
  if (wordsA.length < n || wordsB.length < n) return false;
  const grams = new Set();
  for (let i = 0; i <= wordsA.length - n; i++) grams.add(wordsA.slice(i, i + n).join(' '));
  for (let i = 0; i <= wordsB.length - n; i++) if (grams.has(wordsB.slice(i, i + n).join(' '))) return true;
  return false;
}

function normalizeChinese(value) {
  return cleanString(value).replace(/[^\u3400-\u9fff0-9a-zA-Z]+/g, '');
}

function hasSharedChineseNgram(a, b, n = 8) {
  const ca = normalizeChinese(a);
  const cb = normalizeChinese(b);
  if (!ca || !cb) return false;
  if (ca === cb || ca.length >= 5 && cb.includes(ca) || cb.length >= 5 && ca.includes(cb)) return true;
  if (ca.length < n || cb.length < n) return false;
  const grams = new Set();
  for (let i = 0; i <= ca.length - n; i++) grams.add(ca.slice(i, i + n));
  for (let i = 0; i <= cb.length - n; i++) if (grams.has(cb.slice(i, i + n))) return true;
  return false;
}

function normalizeAssistOptions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((opt) => cleanString(opt)).filter(Boolean);
}

function parseAnswerIndex(question, options) {
  const raw = question?.answer_index ?? question?.answerIndex;
  if (Number.isInteger(Number(raw)) && Number(raw) >= 0 && Number(raw) < options.length) {
    return Number(raw);
  }
  const answerText = cleanString(question?.answer ?? question?.answer_text);
  if (answerText) {
    const idx = options.findIndex((opt) => cleanString(opt).toLowerCase() === answerText.toLowerCase());
    if (idx >= 0) return idx;
  }
  return -1;
}

function expectedComprehensionCount(articleText) {
  const words = String(articleText || '').split(/\s+/).filter(Boolean).length;
  return words >= 260 ? 3 : 2;
}

function normalizeComprehension(rawQuestions, { articleText, articleTextZh, issues, seedBase }) {
  const out = [];
  const seenQuestions = new Set();
  if (!Array.isArray(rawQuestions)) {
    issues.push('reading_comprehension_missing');
    return out;
  }
  const normalizedArticle = normalizeEvidenceText(articleText);
  for (let idx = 0; idx < rawQuestions.length; idx++) {
    const raw = rawQuestions[idx];
    if (!raw || typeof raw !== 'object') {
      issues.push(`comprehension_invalid_object:${idx + 1}`);
      continue;
    }
    const question = cleanString(raw.question_zh || raw.question);
    if (!question) {
      issues.push(`comprehension_question_missing:${idx + 1}`);
      continue;
    }
    const questionKey = question.toLowerCase();
    if (seenQuestions.has(questionKey)) {
      issues.push(`comprehension_question_duplicate:${idx + 1}`);
      continue;
    }
    const options = normalizeAssistOptions(raw.options).filter((opt, i, arr) => arr.indexOf(opt) === i);
    if (options.length !== 4) {
      issues.push(`comprehension_options_count:${idx + 1}`);
      continue;
    }
    const answerIndex = parseAnswerIndex(raw, options);
    if (answerIndex < 0) {
      issues.push(`comprehension_answer_index:${idx + 1}`);
      continue;
    }
    const type = COMPREHENSION_TYPES.has(raw.type) ? raw.type : 'detail';
    const evidenceRaw = cleanString(raw.evidence_sentence_de || raw.evidence_sentence || '');
    const evidenceValid = evidenceRaw && (!normalizedArticle || normalizedArticle.includes(normalizeEvidenceText(evidenceRaw)));
    if (!evidenceValid) issues.push(`comprehension_evidence_not_found:${idx + 1}`);

    const shuffled = shuffleOptions(options, answerIndex, `${seedBase}:comp:${idx}:${question}`);
    const item = {
      id: out.length + 1,
      type,
      question_zh: question,
      options: shuffled.options,
      answer_index: shuffled.answerIndex,
      explanation_zh: cleanString(raw.explanation_zh || raw.explanation),
      evidence_sentence_de: evidenceValid ? evidenceRaw : '',
    };
    seenQuestions.add(questionKey);
    out.push(item);
    if (out.length >= 3) break;
  }

  for (const item of out) {
    if (!String(item.explanation_zh || '').trim()) issues.push(`comprehension_explanation_missing:${item.id}`);
  }
  const expected = expectedComprehensionCount(articleText);
  if (out.length < expected) issues.push(`comprehension_count_low:${out.length}/${expected}`);
  if (out.length >= 2 && !out.some((q) => HIGHER_ORDER_TYPES.has(q.type))) {
    issues.push('comprehension_all_literal');
  }
  if (out.length && articleTextZh && out.some((q) => hasSharedChineseNgram(q.question_zh, articleTextZh, 10))) {
    issues.push('comprehension_question_copies_translation');
  }
  return out;
}

function normalizeGenderDrills(raw) {
  const issues = [];
  const out = [];
  const seen = new Set();
  if (!Array.isArray(raw)) return { items: out, issues: ['gender_drills_missing'] };
  for (let idx = 0; idx < raw.length; idx++) {
    const d = raw[idx];
    if (!d || typeof d !== 'object') continue;
    const lemma = cleanString(d.lemma);
    const answer = cleanString(d.answer).toLowerCase();
    const context = cleanString(d.context_hint_de || d.context_hint);
    if (!lemma || !['der', 'die', 'das'].includes(answer) || !/_{2,}/.test(context)) {
      issues.push(`gender_drill_invalid:${idx + 1}`);
      continue;
    }
    if (GENDER_PREPOSITION_BEFORE_GAP.test(context)) {
      issues.push(`gender_drill_case_mismatch:${idx + 1}`);
      continue;
    }
    const key = `${lemma.toLowerCase()}::${answer}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      lemma,
      meaning_zh: cleanString(d.meaning_zh),
      context_hint_de: context,
      answer,
      explanation_zh: cleanString(d.explanation_zh),
    });
    if (out.length >= 3) break;
  }
  if (out.length < 3) issues.push(`gender_drill_count_low:${out.length}/3`);
  return { items: out, issues };
}

function normalizeClozeDrills(raw, issues, seedBase) {
  const out = [];
  if (!Array.isArray(raw)) {
    issues.push('collocation_clozes_missing');
    return out;
  }
  for (let idx = 0; idx < raw.length; idx++) {
    const c = raw[idx];
    if (!c || typeof c !== 'object') continue;
    const question = cleanString(c.question_de || c.question);
    const gapCount = (question.match(/_{2,}/g) || []).length;
    const options = normalizeAssistOptions(c.options).filter((opt, i, arr) => arr.indexOf(opt) === i);
    const answer = cleanString(c.answer);
    if (!question || gapCount !== 1 || options.length !== 4 || !options.some((opt) => opt === answer)) {
      issues.push(`collocation_invalid:${idx + 1}`);
      continue;
    }
    const lexiconIssue = validatePrepositionCloze({
      target_lemma: cleanString(c.target_lemma),
      options,
      answer,
    });
    if (lexiconIssue) {
      issues.push(`collocation_lexicon_mismatch:${idx + 1}:${lexiconIssue}`);
      continue;
    }
    const answerIndex = options.findIndex((opt) => opt === answer);
    const shuffled = shuffleOptions(options, answerIndex, `${seedBase}:cloze:${idx}:${question}`);
    out.push({
      target_lemma: cleanString(c.target_lemma),
      question_de: question,
      options: shuffled.options,
      answer: answer,
      explanation_zh: cleanString(c.explanation_zh),
    });
    if (out.length >= 2) break;
  }
  if (out.length < 2) issues.push(`collocation_count_low:${out.length}/2`);
  return out;
}

function checkTranslationIndependence(task, { articleText, articleTextZh }) {
  const problems = [];
  if (!task || !Array.isArray(task.items)) return problems;
  const articleSentences = splitSentences(articleText || '');
  for (const item of task.items) {
    const ref = cleanString(item.reference_de);
    if (!ref) continue;
    for (const sentence of articleSentences) {
      if (normalizeEvidenceText(ref) === normalizeEvidenceText(sentence)
        || hasSharedWordNgram(ref, sentence, 5)) {
        problems.push(`translation_reference_copies_article:${item.id}`);
        break;
      }
    }
    if (articleTextZh && hasSharedChineseNgram(item.zh, articleTextZh, 8)) {
      problems.push(`translation_prompt_copies_article:${item.id}`);
    }
  }
  return problems;
}

function normalizeTranslationTask(raw, { articleText, articleTextZh, issues }) {
  if (!raw || typeof raw !== 'object') {
    issues.push('translation_task_missing');
    return null;
  }
  const itemsRaw = Array.isArray(raw.items) ? raw.items : [];
  if (itemsRaw.length !== 2) {
    issues.push(`translation_items_count:${itemsRaw.length}/2`);
    if (itemsRaw.length < 2) return null;
  }
  const items = itemsRaw.slice(0, 2).map((it, idx) => ({
    id: Number.isInteger(Number(it?.id)) ? Number(it.id) : idx + 1,
    zh: cleanString(it?.zh || it?.sentence_zh),
    reference_de: cleanString(it?.reference_de || it?.reference),
    focus_zh: cleanString(it?.focus_zh || it?.focus),
  }));
  if (items.some((it) => !it.zh || !it.reference_de)) {
    issues.push('translation_item_incomplete');
    return null;
  }
  const task = {
    scene_zh: cleanString(raw.scene_zh || raw.scene),
    instruction_zh: cleanString(raw.instruction_zh) || '把下面两句中文翻译成德语。',
    items,
    target_lemmas: Array.isArray(raw.target_lemmas)
      ? raw.target_lemmas.map((x) => cleanString(x)).filter(Boolean).slice(0, 6)
      : [],
  };
  const independenceProblems = checkTranslationIndependence(task, { articleText, articleTextZh });
  if (independenceProblems.length) {
    issues.push(...independenceProblems);
    return null;
  }
  return task;
}

/**
 * Normalize + validate the generated exercise payload.
 * Invalid drills are dropped; issues are returned so the generation route can retry
 * / repair only the exercise part.
 */
export function normalizeExercisePack(raw, {
  articleText = '',
  articleTextZh = '',
  plan = null,
  seedBase = 'article',
} = {}) {
  const issues = [];
  const source = raw && typeof raw === 'object' ? raw : {};
  const reading_comprehension = normalizeComprehension(source.reading_comprehension, {
    articleText,
    articleTextZh,
    issues,
    seedBase,
  });
  const gender = normalizeGenderDrills(source.gender_drills);
  issues.push(...gender.issues);
  const collocation_clozes = normalizeClozeDrills(source.collocation_clozes, issues, seedBase);
  const translation_task = normalizeTranslationTask(source.translation_task, {
    articleText,
    articleTextZh,
    issues,
  });

  if (plan?.text_type === 'dialogue' || plan?.text_type === 'interview') {
    const turns = Array.isArray(source._paragraphs) ? source._paragraphs : [];
    const speakerSet = new Set(turns.map((p) => cleanString(p?.speaker)).filter(Boolean));
    if (turns.length && (speakerSet.size < 2 || turns.length < 4)) {
      issues.push('dialogue_structure_invalid');
    }
  }

  return {
    exercises: {
      reading_comprehension,
      gender_drills: gender.items,
      collocation_clozes,
      translation_task,
    },
    issues,
  };
}

export function normalizeGeneratedArticle(generated, {
  plan = null,
  articleTextZh = '',
  requiredLemmas = [],
  seedBase = 'article',
} = {}) {
  const issues = [];
  const source = generated && typeof generated === 'object' ? generated : {};
  const title_de = cleanString(source.title_de) || 'Deutsch Lesetext';
  const title_zh = cleanString(source.title_zh);
  const rawParagraphs = Array.isArray(source.paragraphs) ? source.paragraphs : [];
  const paragraphs = rawParagraphs
    .map((p, idx) => {
      const speakerRaw = cleanString(p?.speaker);
      const speaker = speakerRaw && !/^(null|none|n\/a)$/i.test(speakerRaw) ? speakerRaw : null;
      return {
        id: idx + 1,
        speaker,
        text_de: cleanString(p?.text_de),
        text_zh: cleanString(p?.text_zh),
      };
    })
    .filter((p) => p.text_de);
  if (!paragraphs.length) issues.push('paragraphs_missing');

  if (plan?.text_type === 'dialogue' || plan?.text_type === 'interview') {
    const speakerSet = new Set(paragraphs.map((p) => p.speaker).filter(Boolean));
    if (speakerSet.size < 2) issues.push('dialogue_speakers_missing');
    if (paragraphs.length < 4) issues.push('dialogue_turns_too_few');
  }

  const vocab = [];
  for (const item of Array.isArray(source.vocab_in_context) ? source.vocab_in_context : []) {
    if (!item?.lemma) continue;
    const lemma = cleanString(item.lemma);
    const pos = cleanString(item.pos) || 'Other';
    const surfaces = Array.isArray(item.surface_forms_used)
      ? item.surface_forms_used.map((s) => cleanString(s)).filter(Boolean)
      : (item.surface_forms_used ? [cleanString(item.surface_forms_used)] : []);
    const collocations = Array.isArray(item.collocations)
      ? item.collocations.map((s) => cleanString(s)).filter(Boolean)
      : [];
    if (vocab.some((v) => v.lemma.toLowerCase() === lemma.toLowerCase() && v.pos === pos)) continue;
    vocab.push({
      ...item,
      lemma,
      pos,
      gender: item.gender === 'null' || !item.gender ? null : cleanString(item.gender),
      plural_or_forms: item.plural_or_forms === 'null' ? null : item.plural_or_forms || null,
      surface_forms_used: surfaces,
      sentence_example: cleanString(item.sentence_example),
      meaning_in_context: cleanString(item.meaning_in_context),
      collocations,
      grammar_note_in_sentence: cleanString(item.grammar_note_in_sentence),
      is_new_word: Boolean(item.is_new_word),
    });
  }
  const vocabLemmas = new Set(vocab.map((v) => v.lemma.toLowerCase()));
  for (const required of requiredLemmas) {
    const lemma = cleanString(required?.lemma ?? required);
    if (lemma && !vocabLemmas.has(lemma.toLowerCase())) issues.push(`review_word_missing_in_vocab:${lemma}`);
  }
  if (!vocab.length && requiredLemmas.length) issues.push('vocab_in_context_missing');

  const articleText = paragraphs.map((p) => p.text_de).join('\n');
  const articleZhText = articleTextZh || paragraphs.map((p) => p.text_zh).filter(Boolean).join('\n');
  const exercisesSource = {
    ...(source.exercises && typeof source.exercises === 'object' ? source.exercises : {}),
    _paragraphs: paragraphs,
  };
  const exercisesResult = normalizeExercisePack(exercisesSource, {
    articleText,
    articleTextZh: articleZhText,
    plan,
    seedBase: `${title_de}:${articleText.slice(0, 80)}`,
  });
  issues.push(...exercisesResult.issues);

  return {
    article: {
      title_de,
      title_zh,
      paragraphs,
      vocab_in_context: vocab,
      micro_grammar_notes: Array.isArray(source.micro_grammar_notes)
        ? source.micro_grammar_notes
          .map((g) => ({ title: cleanString(g?.title), example_from_text: cleanString(g?.example_from_text), explanation_zh: cleanString(g?.explanation_zh) }))
          .filter((g) => g.title || g.example_from_text)
        : [],
      memory_anchors: Array.isArray(source.memory_anchors)
        ? source.memory_anchors.filter((m) => m && m.lemma && m.anchor_zh)
        : [],
      exercises: exercisesResult.exercises,
    },
    issues,
    articleText,
    articleTextZh: articleZhText,
  };
}

export function checkExerciseGeneration(generated, { plan = null } = {}) {
  const source = generated && typeof generated === 'object' ? generated : {};
  return normalizeExercisePack(source, { plan });
}

export { checkTranslationIndependence };
