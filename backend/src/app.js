import fs from 'node:fs';
import path from 'node:path';
import {
  cefrScoreToLabel,
  ensureUserVocabState,
  getProfile,
  logExposure,
  normalizePos,
  parseJsonSafe,
  updateProfile,
  upsertVocabEntry,
} from './db.js';
import { computeFamiliarityLevel, Rating, scheduleReview, State } from './fsrs.js';
import {
  annotateArticleParagraphs,
  buildVocabIndex,
  getGenderRuleHint,
  splitGermanCompound,
  tokenizeParagraph,
} from './germanNlp.js';
import {
  buildExposureMap,
  detectDiversityIssues,
  domainLabel,
  extractContentWords,
  extractOpeningSentence,
  getArticlePlan,
  planArticle,
  textTypeLabel,
} from './contentPlanner.js';
import {
  normalizeExercisePack,
  normalizeGeneratedArticle,
  withExerciseDefaults,
  createDefaultExercises,
} from './exerciseValidation.js';
import { buildLexiconHints } from './lexicon.js';
import { getKlexikonArticle, listKlexikonCatalog, splitArticleParagraphs } from './klexikon.js';
import { createPronunciationService, normalizePronunciationTerm } from './pronunciation.js';
import { PLACEMENT_QUIZ } from './seedData.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export function createAppHandler({ db, deepseek, frontendDir, pronunciationService, onEvent, persistUserText = true }) {
  const pronunciation = pronunciationService || createPronunciationService({ db });
  const emitEvent = typeof onEvent === 'function' ? onEvent : () => {};

  function loadVocabIndexAndStates() {
    const dictRows = db.prepare('SELECT * FROM vocab_dictionary').all().map(hydrateDictRow);
    const vocabIndex = buildVocabIndex(dictRows);
    const stateRows = db.prepare('SELECT * FROM user_vocab_state').all();
    const stateMap = new Map(stateRows.map((r) => [r.lemma_id, { ...r }]));
    return { dictRows, vocabIndex, stateMap };
  }

  function hydrateDictRow(row) {
    return {
      ...row,
      is_separable: Boolean(row.is_separable),
      collocations: parseJsonSafe(row.collocations, []),
      synonyms: parseJsonSafe(row.synonyms, []),
      sample_sentences: parseJsonSafe(row.sample_sentences, []),
    };
  }

  function hydrateArticle(row) {
    if (!row) return null;
    const { vocabIndex, stateMap } = loadVocabIndexAndStates();
    const rawParagraphs = parseJsonSafe(row.paragraphs, []);
    const vocabInContext = parseJsonSafe(row.vocab_in_context, {});
    const enrichedParagraphs = annotateArticleParagraphs(rawParagraphs, vocabInContext, vocabIndex, stateMap);

    return {
      ...row,
      paragraphs: enrichedParagraphs,
      target_vocab_ids: parseJsonSafe(row.target_vocab_ids, []),
      vocab_in_context: vocabInContext,
      micro_grammar_notes: parseJsonSafe(row.micro_grammar_notes, []),
      memory_anchors: parseJsonSafe(row.memory_anchors, []),
      exercises: withExerciseDefaults(parseJsonSafe(row.exercises, {})),
      content_plan: parseJsonSafe(row.content_plan, {}),
      settlement_summary: parseJsonSafe(row.settlement_summary, null),
    };
  }

  function loadRecentArticleRows(limit = 12) {
    return db.prepare(`
      SELECT id, mode, title_de, title_zh, topic, paragraphs, vocab_in_context, content_plan, read_status, created_at
      FROM articles
      ORDER BY id DESC
      LIMIT ?
    `).all(limit);
  }

  function summarizeArticleRow(row) {
    const paragraphs = parseJsonSafe(row.paragraphs, []);
    const plan = getArticlePlan(row) || {};
    const vocab = parseJsonSafe(row.vocab_in_context, {});
    const excluded = new Set();
    for (const info of Object.values(vocab)) {
      if (info?.lemma) excluded.add(info.lemma);
      for (const sf of info?.surface_forms_used || []) {
        for (const word of String(sf).match(/[A-Za-zÄÖÜäöüß]+/g) || []) excluded.add(word);
      }
    }
    return {
      id: row.id,
      title_de: row.title_de,
      title_zh: row.title_zh || '',
      topic: row.topic || '',
      mode: row.mode,
      domain: plan.domain || '',
      domain_label: plan.domain_label || domainLabel(plan.domain),
      text_type: plan.text_type || '',
      text_type_label: plan.text_type_label || textTypeLabel(plan.text_type),
      scene_key: plan.scene_key || '',
      scene_zh: plan.scene_zh || '',
      opening_sentence: extractOpeningSentence(paragraphs),
      content_words: extractContentWords(paragraphs.map((p) => p.text_de || '').join(' '), excluded),
    };
  }

  function buildRecentWordContexts(reviewWords, rows) {
    const contexts = {};
    for (const word of reviewWords) contexts[word.lemma] = [];
    for (const row of rows) {
      const vocab = parseJsonSafe(row.vocab_in_context, {});
      for (const info of Object.values(vocab)) {
        if (!info?.lemma || !info?.sentence_example) continue;
        for (const word of reviewWords) {
          if (String(info.lemma).toLowerCase() !== String(word.lemma).toLowerCase()) continue;
          const list = contexts[word.lemma];
          if (list.length < 3 && !list.includes(info.sentence_example)) list.push(info.sentence_example);
        }
      }
    }
    return contexts;
  }

  function findTargetVocabForArticle(paragraphs) {
    const { vocabIndex, stateMap, dictRows } = loadVocabIndexAndStates();
    const dictById = new Map(dictRows.map((d) => [d.lemma_id, d]));
    const annotated = annotateArticleParagraphs(paragraphs, {}, vocabIndex, stateMap);
    const nowIso = new Date().toISOString();
    const candidates = new Map();
    for (const para of annotated) {
      for (const tok of para.tokens || []) {
        if (!tok.lemma_id || !stateMap.has(tok.lemma_id)) continue;
        const state = stateMap.get(tok.lemma_id);
        const isDue = state.next_review_at <= nowIso;
        const current = candidates.get(tok.lemma_id) || {
          lemma_id: tok.lemma_id,
          sentence_example: tok.sentence_text || '',
          surface_forms: new Set(),
          isDue,
          stability: Number(state.fsrs_stability || 0),
          lapses: Number(state.lapses || 0),
        };
        if (tok.is_word && tok.text) current.surface_forms.add(tok.text);
        if (!current.sentence_example && tok.sentence_text) current.sentence_example = tok.sentence_text;
        candidates.set(tok.lemma_id, current);
      }
    }
    const chosen = Array.from(candidates.values())
      .sort((a, b) => {
        if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
        if (b.lapses !== a.lapses) return b.lapses - a.lapses;
        return a.stability - b.stability;
      })
      .slice(0, 8);
    const targetVocabIds = [];
    const vocabInContext = {};
    for (const item of chosen) {
      const dict = dictById.get(item.lemma_id);
      if (!dict) continue;
      targetVocabIds.push(item.lemma_id);
      vocabInContext[item.lemma_id] = {
        lemma: dict.lemma,
        is_new_word: false,
        surface_forms_used: Array.from(item.surface_forms).slice(0, 4),
        sentence_example: item.sentence_example,
        pos: dict.pos,
        gender: dict.gender || 'null',
        plural_or_forms: dict.plural_or_forms || null,
        meaning_in_context: dict.meaning_zh || '',
        collocations: dict.collocations || [],
        grammar_note_in_sentence: '',
      };
    }
    return { targetVocabIds, vocabInContext };
  }

  function normalizeTranslationGrading(raw, task, answers) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const rawItems = Array.isArray(source.items) ? source.items : [];
    const answersById = new Map((answers || []).map((a) => [Number(a.id), String(a.user_sentence || '')]));
    const items = (task?.items || []).map((taskItem, idx) => {
      const rawItem = rawItems.find((it) => Number(it?.id) === Number(taskItem.id)) || rawItems[idx] || {};
      const score = Math.max(1, Math.min(5, Number(rawItem.score_1_to_5 ?? rawItem.score) || 1));
      const corrected = String(rawItem.corrected_sentence_de || answersById.get(Number(taskItem.id)) || '').trim();
      return {
        id: taskItem.id,
        user_sentence: answersById.get(Number(taskItem.id)) || '',
        passed: score >= 3,
        score_1_to_5: score,
        corrected_sentence_de: corrected,
        error_tags: Array.isArray(rawItem.error_tags) ? rawItem.error_tags.map(String).slice(0, 6) : [],
        feedback_zh: String(rawItem.feedback_zh || ''),
        target_word_errors: Array.isArray(rawItem.target_word_errors)
          ? rawItem.target_word_errors.map(String).filter((lemma) => (task?.target_lemmas || []).some((t) => t.toLowerCase() === lemma.toLowerCase()))
          : [],
      };
    });
    const avg = items.length ? items.reduce((sum, it) => sum + it.score_1_to_5, 0) / items.length : 1;
    return {
      overall_score_1_to_5: Math.max(1, Math.min(5, Number(source.overall_score_1_to_5) || Math.round(avg))),
      overall_feedback_zh: String(source.overall_feedback_zh || ''),
      items,
    };
  }

  function getKlexikonCatalogWithStatus() {
    const rows = db.prepare("SELECT id, read_status, content_plan FROM articles WHERE mode = 'klexikon' ORDER BY id DESC").all();
    const byKey = new Map();
    for (const row of rows) {
      const plan = getArticlePlan(row);
      if (plan?.source_key && !byKey.has(plan.source_key)) {
        byKey.set(plan.source_key, row);
      }
    }
    return listKlexikonCatalog().map((item) => {
      const existing = byKey.get(item.key);
      return {
        ...item,
        imported: Boolean(existing),
        imported_id: existing?.id || null,
        read_status: existing?.read_status || null,
      };
    });
  }

  async function generateExercisesWithRetry({ row, plan, targetVocab, withRetry = true }) {
    const paragraphs = Array.isArray(row.paragraphs) ? row.paragraphs : parseJsonSafe(row.paragraphs, []);
    const articleText = paragraphs.map((p) => p.text_de || '').join('\n');
    const articleTextZh = paragraphs.map((p) => p.text_zh || '').filter(Boolean).join('\n');
    const profile = getProfile(db);
    const basePayload = {
      cefr_label: profile.cefr_label,
      title_de: row.title_de,
      paragraphs: paragraphs.map((p) => ({ id: p.id, speaker: p.speaker || null, text_de: p.text_de || '' })),
      article_text_zh: articleTextZh,
      target_vocab: targetVocab || [],
      content_plan: plan || {},
    };
    let raw = await deepseek.generateExercisesForArticle({ ...basePayload, repair_instructions: [] });
    let normalized = normalizeExercisePack({
      ...(raw?.exercises && typeof raw.exercises === 'object' ? raw.exercises : raw),
      _paragraphs: paragraphs,
    }, {
      articleText,
      articleTextZh,
      plan,
      seedBase: `${row.title_de}:${row.id || ''}`,
    });
    let grammarNotes = Array.isArray(raw?.micro_grammar_notes) ? raw.micro_grammar_notes : [];
    let attempts = 1;
    if (withRetry && normalized.issues.length) {
      attempts = 2;
      raw = await deepseek.generateExercisesForArticle({
        ...basePayload,
        repair_instructions: normalized.issues,
      });
      normalized = normalizeExercisePack({
        ...(raw?.exercises && typeof raw.exercises === 'object' ? raw.exercises : raw),
        _paragraphs: paragraphs,
      }, {
        articleText,
        articleTextZh,
        plan,
        seedBase: `${row.title_de}:${row.id || ''}:retry`,
      });
      grammarNotes = Array.isArray(raw?.micro_grammar_notes) ? raw.micro_grammar_notes : grammarNotes;
    }
    return {
      exercises: normalized.exercises,
      issues: normalized.issues,
      micro_grammar_notes: grammarNotes
        .map((g) => ({
          title: String(g?.title || '').trim(),
          example_from_text: String(g?.example_from_text || '').trim(),
          explanation_zh: String(g?.explanation_zh || '').trim(),
        }))
        .filter((g) => g.title || g.example_from_text),
      attempts,
    };
  }

  function selectReviewAndNewWords(profile, mode = 'standard') {
    const nowIso = new Date().toISOString();
    const reviewTarget = mode === 'stubborn_story' ? 5 : (profile.daily_review_target || 8);

    let dueRows;
    if (mode === 'stubborn_story') {
      dueRows = db.prepare(`
        SELECT s.*, d.lemma, d.pos, d.gender, d.cefr_level, d.meaning_zh, d.collocations, d.is_separable
        FROM user_vocab_state s
        JOIN vocab_dictionary d ON d.lemma_id = s.lemma_id
        WHERE s.is_stubborn = 1 OR s.lapses >= 2
        ORDER BY s.lapses DESC, s.lookup_count DESC
        LIMIT ?
      `).all(reviewTarget);
    } else {
      dueRows = db.prepare(`
        SELECT s.*, d.lemma, d.pos, d.gender, d.cefr_level, d.meaning_zh, d.collocations, d.is_separable
        FROM user_vocab_state s
        JOIN vocab_dictionary d ON d.lemma_id = s.lemma_id
        WHERE s.next_review_at <= ?
        ORDER BY s.is_stubborn DESC, s.lapses DESC, s.next_review_at ASC
        LIMIT ?
      `).all(nowIso, reviewTarget);
    }

    // If user has very few due words (e.g., fresh start), pull from active learning or seed level-matched vocab
    if (dueRows.length < 3) {
      const targetLevels = levelsForCefr(profile.cefr_score);
      const placeholders = targetLevels.map(() => '?').join(',');
      const alreadyIds = new Set(dueRows.map((r) => r.lemma_id));
      const extraCandidates = db.prepare(`
        SELECT d.*, s.id as state_id, s.gender_correct, s.gender_total, s.collocation_correct, s.collocation_total
        FROM vocab_dictionary d
        LEFT JOIN user_vocab_state s ON s.lemma_id = d.lemma_id
        WHERE d.cefr_level IN (${placeholders}) AND d.pos != 'Chunk'
        ORDER BY CASE WHEN s.id IS NOT NULL THEN 0 ELSE 1 END, d.freq_rank ASC
        LIMIT 15
      `).all(...targetLevels);

      for (const cand of extraCandidates) {
        if (dueRows.length >= 5) break;
        if (!alreadyIds.has(cand.lemma_id)) {
          ensureUserVocabState(db, cand.lemma_id, true);
          dueRows.push(cand);
          alreadyIds.add(cand.lemma_id);
        }
      }
    }

    return dueRows.map((r) => {
      let focusReason = r.focus_reason || '';
      if (!focusReason && r.gender_total > 0 && r.gender_correct / r.gender_total < 0.7) {
        focusReason = '上次词性判断有误，请在文中配合定冠词/不定冠词明确展现词性';
      } else if (!focusReason && r.collocation_total > 0 && r.collocation_correct / r.collocation_total < 0.7) {
        focusReason = '固定搭配不熟，请在文中完整展示其介词或格位搭配';
      } else if (!focusReason && r.pos === 'V' && r.is_separable) {
        focusReason = '可分动词，请在真实句子中展示前缀分离或完成时用法';
      }
      return {
        lemma_id: r.lemma_id,
        lemma: r.lemma,
        pos: r.pos,
        gender: r.gender || null,
        focus_reason: focusReason || '到期复习词，请自然嵌入并展示地道搭配',
      };
    });
  }

  function findDictEntryByLemmaOrSurface(lemma, posHint, vocabIndex) {
    const clean = String(lemma || '').trim();
    if (!clean) return null;
    if (posHint) {
      const normPos = normalizePos(posHint);
      const exactId = `${clean}::${normPos}`;
      const rows = vocabIndex.byLowerLemma.get(clean.toLowerCase()) || [];
      const exact = rows.find((r) => r.lemma_id === exactId);
      if (exact) return exact;
    }
    const rows = vocabIndex.byLowerLemma.get(clean.toLowerCase()) || [];
    return rows[0] || null;
  }

  return async function handleRequest(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = url.pathname;

    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeaders());
        return res.end();
      }

      // --- API Routes ---
      if (pathname === '/api/health' && req.method === 'GET') {
        const vocabCount = db.prepare('SELECT COUNT(*) as c FROM vocab_dictionary').get().c;
        const articlesCount = db.prepare('SELECT COUNT(*) as c FROM articles').get().c;
        return sendJson(res, 200, {
          ok: true,
          publicMode: false,
          authRequired: false,
          apiKeyConfigured: deepseek.hasKey(),
          vocabCount,
          articlesCount,
        });
      }

      if (pathname === '/api/dashboard' && req.method === 'GET') {
        const profile = getProfile(db);
        const nowIso = new Date().toISOString();
        const states = db.prepare(`
          SELECT s.*, d.lemma, d.pos, d.gender, d.meaning_zh, d.cefr_level
          FROM user_vocab_state s
          JOIN vocab_dictionary d ON d.lemma_id = s.lemma_id
        `).all();

        let knownWords = 0;
        let learningWords = 0;
        let dueCount = 0;
        let stubbornCount = 0;
        let weakGenderCount = 0;
        const duePreview = [];

        for (const s of states) {
          if (s.fsrs_state === State.Review && s.fsrs_stability >= 7) knownWords++;
          else learningWords++;
          if (s.next_review_at <= nowIso) {
            dueCount++;
            if (duePreview.length < 8) {
              duePreview.push({
                lemma_id: s.lemma_id,
                lemma: s.lemma,
                pos: s.pos,
                gender: s.gender,
                meaning_zh: s.meaning_zh,
                lapses: s.lapses,
              });
            }
          }
          if (s.is_stubborn || s.lapses >= 2) stubbornCount++;
          if (s.gender_total >= 1 && s.gender_correct / s.gender_total < 0.7) weakGenderCount++;
        }

        const recentArticles = db.prepare(`
          SELECT id, mode, title_de, title_zh, topic, target_cefr, word_count, read_status, user_rating, created_at, completed_at, content_plan
          FROM articles
          ORDER BY id DESC
          LIMIT 20
        `).all().map((article) => ({
          ...article,
          content_plan: parseJsonSafe(article.content_plan, {}),
        }));

        const planRows = db.prepare('SELECT content_plan, read_status FROM articles ORDER BY id DESC').all();
        const exposureMap = buildExposureMap(planRows);
        const nextPlan = planArticle({
          profile,
          articles: loadRecentArticleRows(12),
        });

        return sendJson(res, 200, {
          profile,
          stats: {
            total_vocab_tracked: states.length,
            known_words: knownWords,
            learning_words: learningWords,
            due_count: dueCount,
            stubborn_count: stubbornCount,
            weak_gender_count: weakGenderCount,
          },
          due_preview: duePreview,
          recent_articles: recentArticles,
          exposure_map: exposureMap,
          next_plan: nextPlan,
          klexikon_catalog: getKlexikonCatalogWithStatus(),
        });
      }

      if (pathname === '/api/profile' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const updated = updateProfile(db, body);
        return sendJson(res, 200, { profile: updated });
      }

      // --- Onboarding ---
      if (pathname === '/api/onboarding/quiz' && req.method === 'GET') {
        return sendJson(res, 200, { questions: PLACEMENT_QUIZ });
      }

      if (pathname === '/api/onboarding/calibration' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const { self_estimated_level = 'A2', topics = ['日常生活'], quiz_answers = {} } = body;

        let correct = 0;
        const wrongNotes = [];
        for (const q of PLACEMENT_QUIZ) {
          const picked = quiz_answers[q.id];
          if (picked === q.answer_index) {
            correct++;
          } else {
            wrongNotes.push(`${q.type}: ${q.note}`);
          }
        }
        const quizScore = correct / PLACEMENT_QUIZ.length;
        const quizNotes = `答对 ${correct}/${PLACEMENT_QUIZ.length}。${wrongNotes.length ? '薄弱点提示：' + wrongNotes.join('；') : '基础判断较稳。'}`;

        const passage = await deepseek.generateCalibrationPassage({
          self_estimated_level,
          topics,
          placement_quiz_accuracy: quizScore,
          placement_quiz_notes: quizNotes,
        });

        const tokens = tokenizeParagraph(passage.text_de || '');
        return sendJson(res, 200, {
          quiz_score: quizScore,
          quiz_notes: quizNotes,
          passage: { ...passage, tokens },
        });
      }

      if (pathname === '/api/onboarding/complete' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const {
          self_estimated_level = 'A2',
          topics = ['日常生活'],
          quiz_score = 0.5,
          quiz_notes = '',
          passage_text = '',
          clicked_words = [],
          comprehension_answers = [],
          comprehension_questions = [],
          skip_ai = false,
        } = body;

        let diagnosis;
        if (skip_ai || !deepseek.hasKey()) {
          const baseMap = { A1: 1.3, A2: 2.1, B1: 3.1, B2: 4.1 };
          const base = baseMap[self_estimated_level] || 2.0;
          const adj = (quiz_score - 0.5) * 0.6 - Math.min(0.4, clicked_words.length * 0.04);
          const score = Math.max(1.0, Math.min(5.5, Number((base + adj).toFixed(2))));
          diagnosis = {
            cefr_score: score,
            cefr_label: cefrScoreToLabel(score),
            estimated_vocab_count: Math.round(score * 450),
            weak_grammar_tags: ['名词词性(der/die/das)', '动词介词搭配'],
            diagnostic_summary_zh: `已完成快速定级（当前约 ${cefrScoreToLabel(score)}）。建议每天读 1~2 篇 i+1 短文，重点留意名词冠词颜色与动词固定搭配。`,
            clicked_words_analysis: [],
          };
        } else {
          diagnosis = await deepseek.diagnosePlacement({
            self_estimated_level,
            placement_quiz_accuracy: quiz_score,
            placement_quiz_notes: quiz_notes,
            calibration_passage_text: passage_text,
            clicked_unknown_words: clicked_words,
            comprehension_results: comprehension_questions.map((q, idx) => ({
              question: q.question_zh,
              user_correct: comprehension_answers[idx] === q.answer_index,
            })),
          });
        }

        // Persist clicked words from calibration into user vocab queue
        for (const cw of diagnosis.clicked_words_analysis || []) {
          const lemmaId = upsertVocabEntry(db, {
            lemma: cw.lemma || cw.surface,
            pos: cw.pos || 'Other',
            gender: cw.gender || null,
            plural_or_forms: cw.plural_or_forms || null,
            cefr_level: diagnosis.cefr_label?.slice(0, 2) || 'A2',
            meaning_zh: cw.meaning_in_context || '',
            collocations: cw.collocations || [],
            source: 'deepseek',
          });
          ensureUserVocabState(db, lemmaId, true);
        }

        // Seed 6 level-matched initial words into user queue so first article has review anchors
        const targetLevels = levelsForCefr(diagnosis.cefr_score);
        const placeholders = targetLevels.map(() => '?').join(',');
        const starterWords = db.prepare(`
          SELECT lemma_id FROM vocab_dictionary
          WHERE cefr_level IN (${placeholders})
          ORDER BY freq_rank ASC
          LIMIT 6
        `).all(...targetLevels);
        for (const sw of starterWords) {
          ensureUserVocabState(db, sw.lemma_id, true);
        }

        const profile = updateProfile(db, {
          onboarded: true,
          cefr_score: diagnosis.cefr_score,
          cefr_label: diagnosis.cefr_label,
          estimated_vocab_count: diagnosis.estimated_vocab_count,
          weak_grammar_tags: diagnosis.weak_grammar_tags || [],
          topic_preferences: topics,
          diagnostic_summary_zh: diagnosis.diagnostic_summary_zh || '',
        });

        emitEvent('onboarding_completed', {
          cefr_score: profile.cefr_score,
          cefr_label: profile.cefr_label,
          estimated_vocab_count: profile.estimated_vocab_count,
        });

        return sendJson(res, 200, { profile, diagnosis });
      }

      // --- Articles ---
      if (pathname === '/api/articles/generate' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const profile = getProfile(db);
        const mode = body.mode === 'stubborn_story' ? 'stubborn_story' : 'standard';
        const wordCountTarget = Number(body.word_count_target || 220);
        const generationStartedAt = Date.now();
        const recentRows = loadRecentArticleRows(12);
        const plan = planArticle({
          profile,
          articles: recentRows,
          requestedTopic: body.topic || '',
          requestedTextType: mode === 'stubborn_story' ? 'narrative' : (body.text_type || ''),
          requestedDomain: body.domain || '',
          requestedSceneKey: body.scene_key || '',
        });
        const reviewWords = selectReviewAndNewWords(profile, mode);
        const recentSummaries = recentRows.slice(0, 6).map(summarizeArticleRow);
        const recentWordContexts = buildRecentWordContexts(reviewWords, recentRows);

        const basePayload = {
          cefr_score: profile.cefr_score,
          cefr_label: profile.cefr_label,
          topic: plan.requested_topic || plan.domain_label,
          requested_topic: plan.requested_topic,
          word_count_target: wordCountTarget,
          weak_grammar_tags: profile.weak_grammar_tags,
          content_plan: plan,
          must_include_review_words: reviewWords,
          introduce_new_words_count: mode === 'stubborn_story' ? 2 : (profile.daily_new_word_limit || 4),
          gender_drills_count: 3,
          collocation_clozes_count: 2,
          lexicon_hints: buildLexiconHints(reviewWords),
          recent_articles_avoid: recentSummaries.map((article) => ({
            title_de: article.title_de,
            domain: article.domain,
            domain_label: article.domain_label,
            text_type: article.text_type,
            text_type_label: article.text_type_label,
            scene_zh: article.scene_zh,
            opening_sentence: article.opening_sentence,
          })),
          recent_word_contexts: recentWordContexts,
          retry_feedback: [],
        };

        const callModel = (payload) => mode === 'stubborn_story'
          ? deepseek.generateStubbornStory({ ...payload, stubborn_words: reviewWords })
          : deepseek.generateArticleWithVocab(payload);

        let rawGenerated = await callModel(basePayload);
        let normalized = normalizeGeneratedArticle(rawGenerated, { plan, requiredLemmas: reviewWords });
        let issues = Array.from(new Set([
          ...normalized.issues,
          ...detectDiversityIssues(normalized.article, {
            plan,
            recentArticles: recentSummaries,
            recentWordContexts,
            reviewLemmas: reviewWords.map((word) => word.lemma),
          }),
        ]));
        let retryUsed = false;
        if (issues.length) {
          retryUsed = true;
          rawGenerated = await callModel({ ...basePayload, retry_feedback: issues });
          normalized = normalizeGeneratedArticle(rawGenerated, { plan, requiredLemmas: reviewWords });
          issues = Array.from(new Set([
            ...normalized.issues,
            ...detectDiversityIssues(normalized.article, {
              plan,
              recentArticles: recentSummaries,
              recentWordContexts,
              reviewLemmas: reviewWords.map((word) => word.lemma),
            }),
          ]));
        }

        const generated = normalized.article;
        if (!generated.paragraphs.length) {
          return sendJson(res, 502, { error: 'DeepSeek 返回的文章结构不完整，请重试生成' });
        }

        // Save vocab_in_context into vocab_dictionary and build lemma_id map
        const vocabInContextMap = {};
        const targetVocabIds = [];
        for (const item of generated.vocab_in_context || []) {
          const lemmaId = upsertVocabEntry(db, {
            lemma: item.lemma,
            pos: item.pos,
            gender: item.gender === 'null' ? null : item.gender,
            plural_or_forms: item.plural_or_forms === 'null' ? null : item.plural_or_forms,
            cefr_level: profile.cefr_label.slice(0, 2),
            meaning_zh: item.meaning_in_context || '',
            collocations: item.collocations || [],
            sample_sentences: item.sentence_example ? [{ de: item.sentence_example, zh: '' }] : [],
            source: 'deepseek',
          });
          ensureUserVocabState(db, lemmaId, true);
          targetVocabIds.push(lemmaId);
          vocabInContextMap[lemmaId] = item;
        }

        const paragraphs = generated.paragraphs.map((p, i) => ({
          id: p.id || i + 1,
          speaker: p.speaker || null,
          text_de: p.text_de || '',
          text_zh: p.text_zh || '',
        }));
        const actualWordCount = paragraphs
          .map((p) => p.text_de.split(/\s+/).filter(Boolean).length)
          .reduce((a, b) => a + b, 0);

        const finalPlan = {
          ...plan,
          validation: {
            retry_used: retryUsed,
            issues: issues.slice(0, 12),
          },
        };
        const topicLabel = plan.requested_topic || plan.scene_zh || plan.domain_label;
        const now = new Date().toISOString();
        const inserted = db.prepare(`
          INSERT INTO articles (
            mode, title_de, title_zh, topic, target_cefr, word_count,
            paragraphs, target_vocab_ids, vocab_in_context,
            micro_grammar_notes, memory_anchors, exercises, content_plan, read_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unread', ?)
          RETURNING *
        `).get(
          mode,
          generated.title_de || 'Deutsch Lesetext',
          generated.title_zh || '',
          topicLabel,
          profile.cefr_label,
          actualWordCount,
          JSON.stringify(paragraphs),
          JSON.stringify(Array.from(new Set(targetVocabIds))),
          JSON.stringify(vocabInContextMap),
          JSON.stringify(generated.micro_grammar_notes || []),
          JSON.stringify(generated.memory_anchors || []),
          JSON.stringify(generated.exercises || createDefaultExercises()),
          JSON.stringify(finalPlan),
          now
        );

        emitEvent('article_generated', {
          mode,
          domain: plan.domain,
          domain_label: plan.domain_label,
          text_type: plan.text_type,
          text_type_label: plan.text_type_label,
          scene_key: plan.scene_key,
          word_count: actualWordCount,
          retry_used: retryUsed,
          cefr_label: profile.cefr_label,
          duration_ms: Date.now() - generationStartedAt,
        });

        return sendJson(res, 200, {
          article: hydrateArticle(inserted),
          generation_notes: finalPlan.validation,
        });
      }

      if (pathname === '/api/articles/import' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const textDe = String(body.text_de || '').trim();
        if (!textDe) {
          return sendJson(res, 400, { error: '请输入要导入的德语文本' });
        }
        const profile = getProfile(db);
        const rawParas = textDe
          .split(/\n\s*\n+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t, i) => ({ id: i + 1, text_de: t, text_zh: '' }));

        const wordCount = rawParas
          .map((p) => p.text_de.split(/\s+/).filter(Boolean).length)
          .reduce((a, b) => a + b, 0);

        const now = new Date().toISOString();
        const inserted = db.prepare(`
          INSERT INTO articles (
            mode, title_de, title_zh, topic, target_cefr, word_count,
            paragraphs, target_vocab_ids, vocab_in_context,
            micro_grammar_notes, memory_anchors, exercises, read_status, created_at
          ) VALUES ('imported', ?, '', ?, ?, ?, ?, '[]', '{}', '[]', '[]', '{"gender_drills":[],"collocation_clozes":[]}', 'unread', ?)
          RETURNING *
        `).get(
          body.title_de?.trim() || '外部导入文章',
          body.topic?.trim() || '外部阅读',
          profile.cefr_label,
          wordCount,
          JSON.stringify(rawParas),
          now
        );

        return sendJson(res, 200, { article: hydrateArticle(inserted) });
      }

      if (pathname === '/api/klexikon/catalog' && req.method === 'GET') {
        return sendJson(res, 200, { items: getKlexikonCatalogWithStatus() });
      }

      if (pathname === '/api/articles/import-klexikon' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const source = getKlexikonArticle(body.key);
        if (!source) return sendJson(res, 404, { error: 'Klexikon 文章不存在' });

        const existingRows = db.prepare("SELECT * FROM articles WHERE mode = 'klexikon' ORDER BY id DESC").all();
        const existing = existingRows.find((row) => getArticlePlan(row)?.source_key === source.key);
        if (existing) {
          return sendJson(res, 200, { article: hydrateArticle(existing), existing: true });
        }

        const profile = getProfile(db);
        const rawParas = splitArticleParagraphs(source.text_de).map((text, idx) => ({
          id: idx + 1,
          speaker: null,
          text_de: text,
          text_zh: '',
        }));
        if (!rawParas.length) return sendJson(res, 400, { error: '该 Klexikon 文章没有可导入的正文' });

        const { targetVocabIds, vocabInContext } = findTargetVocabForArticle(rawParas);
        const plan = {
          blueprint_key: `klexikon::${source.key}`,
          domain: source.domain,
          domain_label: domainLabel(source.domain),
          text_type: source.text_type || 'sachtext',
          text_type_label: textTypeLabel(source.text_type || 'sachtext'),
          scene_key: `klexikon::${source.key}`,
          scene_zh: source.title_zh ? `${source.title_zh}（Klexikon 原文）` : source.title_de,
          setting: 'Klexikon 真实文章',
          characters: '',
          communication_goal: '阅读真实德语百科文章并完成配套练习',
          register: 'sachlich',
          format_instruction: '真实原文，不改写正文',
          source: 'klexikon',
          source_key: source.key,
          source_url: source.source_url || '',
          license: source.license || 'CC-BY-SA-4.0',
          attribution: source.attribution || '',
          level_hint: source.level_hint || '',
        };

        let exercises = createDefaultExercises();
        let grammarNotes = [];
        let exerciseIssues = [];
        if (body.with_exercises !== false && deepseek.hasKey()) {
          try {
            const generatedExercises = await generateExercisesWithRetry({
              row: { id: null, title_de: source.title_de, paragraphs: rawParas },
              plan,
              targetVocab: Object.values(vocabInContext),
              withRetry: true,
            });
            exercises = generatedExercises.exercises;
            grammarNotes = generatedExercises.micro_grammar_notes;
            exerciseIssues = generatedExercises.issues;
          } catch (err) {
            exerciseIssues = [`exercise_generation_failed:${err.message}`];
          }
        }
        plan.exercise_issues = exerciseIssues.slice(0, 10);

        const wordCount = rawParas
          .map((p) => p.text_de.split(/\s+/).filter(Boolean).length)
          .reduce((a, b) => a + b, 0);
        const now = new Date().toISOString();
        const inserted = db.prepare(`
          INSERT INTO articles (
            mode, title_de, title_zh, topic, target_cefr, word_count,
            paragraphs, target_vocab_ids, vocab_in_context,
            micro_grammar_notes, memory_anchors, exercises, content_plan, read_status, created_at
          ) VALUES ('klexikon', ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, 'unread', ?)
          RETURNING *
        `).get(
          source.title_de,
          source.title_zh || '',
          source.title_zh || source.title_de,
          profile.cefr_label,
          wordCount,
          JSON.stringify(rawParas),
          JSON.stringify(targetVocabIds),
          JSON.stringify(vocabInContext),
          JSON.stringify(grammarNotes),
          JSON.stringify(exercises),
          JSON.stringify(plan),
          now
        );

        return sendJson(res, 200, {
          article: hydrateArticle(inserted),
          exercise_issues: exerciseIssues,
        });
      }

      const exerciseMatch = pathname.match(/^\/api\/articles\/(\d+)\/generate-exercises$/);
      if (exerciseMatch && req.method === 'POST') {
        const id = Number(exerciseMatch[1]);
        const row = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
        if (!row) return sendJson(res, 404, { error: '文章不存在' });
        const plan = getArticlePlan(row) || {};
        const vocabInContext = parseJsonSafe(row.vocab_in_context, {});
        const generated = await generateExercisesWithRetry({
          row,
          plan,
          targetVocab: Object.values(vocabInContext),
          withRetry: true,
        });
        const contentPlan = parseJsonSafe(row.content_plan, {});
        const nextPlan = {
          ...(contentPlan && typeof contentPlan === 'object' ? contentPlan : {}),
          exercises_generated_at: new Date().toISOString(),
          exercise_issues: generated.issues.slice(0, 10),
        };
        db.prepare(`
          UPDATE articles SET exercises = ?, micro_grammar_notes = ?, content_plan = ?
          WHERE id = ?
        `).run(
          JSON.stringify(generated.exercises),
          JSON.stringify(generated.micro_grammar_notes),
          JSON.stringify(nextPlan),
          id
        );
        const updated = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
        return sendJson(res, 200, {
          article: hydrateArticle(updated),
          exercise_issues: generated.issues,
        });
      }

      const articleMatch = pathname.match(/^\/api\/articles\/(\d+)$/);
      if (articleMatch && req.method === 'GET') {
        const id = Number(articleMatch[1]);
        const row = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
        if (!row) return sendJson(res, 404, { error: '文章不存在' });
        return sendJson(res, 200, { article: hydrateArticle(row) });
      }

      if (articleMatch && req.method === 'DELETE') {
        const id = Number(articleMatch[1]);
        db.prepare('DELETE FROM articles WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }

      // --- Reader Inspector & Interactions ---
      if (pathname === '/api/reader/inspect' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const { article_id = null, surface = '', sentence = '', lemma_id = null, record_lookup = true } = body;
        const { vocabIndex } = loadVocabIndexAndStates();

        let dictEntry = null;
        if (lemma_id) {
          const row = db.prepare('SELECT * FROM vocab_dictionary WHERE lemma_id = ?').get(lemma_id);
          if (row) dictEntry = hydrateDictRow(row);
        }
        if (!dictEntry && surface) {
          dictEntry = findDictEntryByLemmaOrSurface(surface, null, vocabIndex);
        }

        let articleCtxInfo = null;
        if (article_id) {
          const art = db.prepare('SELECT vocab_in_context FROM articles WHERE id = ?').get(article_id);
          const map = parseJsonSafe(art?.vocab_in_context, {});
          if (dictEntry && map[dictEntry.lemma_id]) {
            articleCtxInfo = map[dictEntry.lemma_id];
          }
        }

        // On-demand DeepSeek fallback if not in local dictionary
        if (!dictEntry && surface) {
          const inspected = await deepseek.inspectWordInContext({
            clicked_surface: surface,
            sentence: sentence || surface,
          });
          const newId = upsertVocabEntry(db, {
            lemma: inspected.lemma || surface,
            pos: inspected.pos || 'Other',
            gender: inspected.gender === 'null' ? null : inspected.gender,
            plural_or_forms: inspected.plural_or_forms === 'null' ? null : inspected.plural_or_forms,
            cefr_level: inspected.cefr_level || 'A2',
            meaning_zh: inspected.meaning_in_context || '',
            collocations: inspected.core_collocations || [],
            sample_sentences: sentence ? [{ de: sentence, zh: '' }] : [],
            source: 'deepseek',
          });
          dictEntry = hydrateDictRow(db.prepare('SELECT * FROM vocab_dictionary WHERE lemma_id = ?').get(newId));
          articleCtxInfo = {
            meaning_in_context: inspected.meaning_in_context,
            grammar_note_in_sentence: inspected.grammar_role_in_sentence,
            collocations: inspected.core_collocations || [],
          };
        }

        if (!dictEntry) {
          return sendJson(res, 404, { error: '无法解析该词条' });
        }

        const userState = ensureUserVocabState(db, dictEntry.lemma_id, true);
        if (record_lookup) {
          db.prepare('UPDATE user_vocab_state SET lookup_count = lookup_count + 1, updated_at = ? WHERE lemma_id = ?')
            .run(new Date().toISOString(), dictEntry.lemma_id);
          logExposure(db, {
            article_id,
            lemma_id: dictEntry.lemma_id,
            action_type: 'CLICK_LOOKUP',
            context_sentence: sentence,
          });
          emitEvent('word_lookup', {
            lemma_id: dictEntry.lemma_id,
            action_type: 'CLICK_LOOKUP',
          });
        }

        const compoundInfo = dictEntry.pos === 'N'
          ? splitGermanCompound(dictEntry.lemma, vocabIndex.nounEntries)
          : splitGermanCompound(surface, vocabIndex.nounEntries);
        const genderHint = dictEntry.pos === 'N'
          ? getGenderRuleHint(dictEntry.lemma, dictEntry.gender)
          : null;
        const historyLogs = db.prepare(`
          SELECT e.*, a.title_de
          FROM exposure_logs e
          LEFT JOIN articles a ON a.id = e.article_id
          WHERE e.lemma_id = ?
          ORDER BY e.id DESC
          LIMIT 10
        `).all(dictEntry.lemma_id);

        const refreshedState = db.prepare('SELECT * FROM user_vocab_state WHERE lemma_id = ?').get(dictEntry.lemma_id);

        return sendJson(res, 200, {
          entry: dictEntry,
          user_state: refreshedState,
          context_info: articleCtxInfo,
          compound_info: compoundInfo,
          gender_hint: genderHint,
          history_logs: historyLogs,
          pronunciation: pronunciation.getCached?.(dictEntry.lemma) || null,
        });
      }

      if (pathname === '/api/pronunciation' && req.method === 'GET') {
        const term = normalizePronunciationTerm(url.searchParams.get('term') || '');
        if (!term) return sendJson(res, 400, { error: '缺少要查询读音的德语词条' });
        const result = await pronunciation.lookup(term);
        emitEvent('pronunciation_lookup', {
          term,
          available: Boolean(result.available),
        });
        return sendJson(res, 200, { pronunciation: result });
      }

      if (pathname === '/api/reader/chunk' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const phrase = String(body.phrase || '').trim();
        if (!phrase) return sendJson(res, 400, { error: '短语不能为空' });
        const lemmaId = upsertVocabEntry(db, {
          lemma: phrase,
          pos: 'Chunk',
          gender: null,
          cefr_level: body.cefr_level || 'A2',
          meaning_zh: body.meaning_zh || '语境搭配词块',
          collocations: body.sentence ? [body.sentence] : [],
          sample_sentences: body.sentence ? [{ de: body.sentence, zh: '' }] : [],
          source: 'user',
        });
        ensureUserVocabState(db, lemmaId, true);
        logExposure(db, {
          article_id: body.article_id || null,
          lemma_id: lemmaId,
          action_type: 'CHUNK_SAVED',
          context_sentence: body.sentence || '',
        });
        return sendJson(res, 200, { lemma_id: lemmaId });
      }

      if (pathname === '/api/reader/sentence-practice' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const profile = getProfile(db);
        const feedback = await deepseek.gradeSentencePractice({
          user_cefr: profile.cefr_label,
          target_lemma: body.target_lemma,
          target_collocation: body.target_collocation || '',
          user_sentence: body.user_sentence,
        });

        if (body.lemma_id) {
          logExposure(db, {
            article_id: body.article_id || null,
            lemma_id: body.lemma_id,
            action_type: 'SENTENCE_PRACTICE',
            context_sentence: persistUserText ? body.user_sentence : '',
            ai_feedback: persistUserText ? feedback : null,
          });
        }
        return sendJson(res, 200, { feedback });
      }

      if (pathname === '/api/reader/translation-practice' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const articleId = Number(body.article_id);
        const articleRow = db.prepare('SELECT * FROM articles WHERE id = ?').get(articleId);
        if (!articleRow) return sendJson(res, 404, { error: '文章不存在' });
        const exercises = withExerciseDefaults(parseJsonSafe(articleRow.exercises, {}));
        const task = exercises.translation_task;
        if (!task || !Array.isArray(task.items) || task.items.length !== 2) {
          return sendJson(res, 400, { error: '这篇文章还没有两句翻译题' });
        }
        const rawAnswers = Array.isArray(body.answers) ? body.answers : [];
        const answers = task.items.map((item, idx) => {
          const found = rawAnswers.find((a) => Number(a?.id) === Number(item.id)) || rawAnswers[idx] || {};
          return {
            id: item.id,
            user_sentence: String(found.user_sentence ?? found.answer ?? '').trim(),
          };
        });
        if (answers.some((a) => !a.user_sentence)) {
          return sendJson(res, 400, { error: '请先填写两句翻译再提交' });
        }
        const profile = getProfile(db);
        const rawFeedback = await deepseek.gradeTranslation({
          cefr_label: profile.cefr_label,
          article_title: articleRow.title_de,
          scene_zh: task.scene_zh || '',
          target_lemmas: task.target_lemmas || [],
          items: task.items.map((item) => ({
            id: item.id,
            zh: item.zh,
            reference_de: item.reference_de,
            focus_zh: item.focus_zh || '',
          })),
          user_answers: answers,
        });
        const feedback = normalizeTranslationGrading(rawFeedback, task, answers);

        const { vocabIndex } = loadVocabIndexAndStates();
        const answerById = new Map(answers.map((a) => [Number(a.id), a.user_sentence]));
        for (const item of feedback.items) {
          for (const errorLemma of item.target_word_errors || []) {
            const entry = findDictEntryByLemmaOrSurface(errorLemma, null, vocabIndex);
            if (!entry) continue;
            ensureUserVocabState(db, entry.lemma_id, true);
            logExposure(db, {
              article_id: articleRow.id,
              lemma_id: entry.lemma_id,
              action_type: 'QUIZ_TRANSLATION_FAIL',
              context_sentence: persistUserText ? (answerById.get(Number(item.id)) || '') : '',
              ai_feedback: persistUserText
                ? { score: item.score_1_to_5, error_tags: item.error_tags, feedback_zh: item.feedback_zh }
                : null,
            });
          }
        }
        return sendJson(res, 200, { feedback });
      }

      // --- Complete Article & Dual-Track Exposure Settlement ---
      const completeMatch = pathname.match(/^\/api\/articles\/(\d+)\/complete$/);
      if (completeMatch && req.method === 'POST') {
        const articleId = Number(completeMatch[1]);
        const articleRow = db.prepare('SELECT * FROM articles WHERE id = ?').get(articleId);
        if (!articleRow) return sendJson(res, 404, { error: '文章不存在' });

        const body = await readJsonBody(req);
        const clickedSet = new Set(body.clicked_lemma_ids || []);
        const genderResults = body.gender_results || [];
        const collocationResults = body.collocation_results || [];
        const comprehensionResults = Array.isArray(body.comprehension_results) ? body.comprehension_results : [];
        const translationResults = Array.isArray(body.translation_result?.items)
          ? body.translation_result.items
          : (Array.isArray(body.translation_results) ? body.translation_results : []);
        const userRating = body.user_rating || 'just_right';

        const targetVocabIds = parseJsonSafe(articleRow.target_vocab_ids, []);
        const vocabInContext = parseJsonSafe(articleRow.vocab_in_context, {});
        const paragraphs = parseJsonSafe(articleRow.paragraphs, []);
        const { vocabIndex } = loadVocabIndexAndStates();
        const now = new Date();

        // Map quiz mistakes by lemma_id
        const quizPenaltyMap = new Map();
        let quizTotal = 0;
        let quizCorrect = 0;

        for (const gr of genderResults) {
          quizTotal++;
          if (gr.correct) quizCorrect++;
          const entry = findDictEntryByLemmaOrSurface(gr.lemma, 'N', vocabIndex);
          if (!entry) continue;
          const cur = db.prepare('SELECT * FROM user_vocab_state WHERE lemma_id = ?').get(entry.lemma_id)
            || ensureUserVocabState(db, entry.lemma_id, true);
          db.prepare(`
            UPDATE user_vocab_state
            SET gender_correct = gender_correct + ?, gender_total = gender_total + 1, updated_at = ?
            WHERE lemma_id = ?
          `).run(gr.correct ? 1 : 0, now.toISOString(), entry.lemma_id);
          logExposure(db, {
            article_id: articleId,
            lemma_id: entry.lemma_id,
            action_type: gr.correct ? 'QUIZ_GENDER_PASS' : 'QUIZ_GENDER_FAIL',
            context_sentence: gr.context_hint_de || '',
          });
          if (!gr.correct) {
            quizPenaltyMap.set(entry.lemma_id, '词性题答错，需在文章中重点展示定/不定冠词');
          }
        }

        for (const cr of collocationResults) {
          quizTotal++;
          if (cr.correct) quizCorrect++;
          const entry = findDictEntryByLemmaOrSurface(cr.target_lemma, null, vocabIndex);
          if (!entry) continue;
          ensureUserVocabState(db, entry.lemma_id, true);
          db.prepare(`
            UPDATE user_vocab_state
            SET collocation_correct = collocation_correct + ?, collocation_total = collocation_total + 1, updated_at = ?
            WHERE lemma_id = ?
          `).run(cr.correct ? 1 : 0, now.toISOString(), entry.lemma_id);
          logExposure(db, {
            article_id: articleId,
            lemma_id: entry.lemma_id,
            action_type: cr.correct ? 'QUIZ_COLLOC_PASS' : 'QUIZ_COLLOC_FAIL',
            context_sentence: cr.question_de || '',
          });
          if (!cr.correct) {
            quizPenaltyMap.set(entry.lemma_id, '搭配题答错，下次需加强介词/格位搭配暴露');
          }
        }

        let comprehensionCorrect = 0;
        let comprehensionTotal = 0;
        for (const qr of comprehensionResults) {
          comprehensionTotal++;
          quizTotal++;
          if (qr.correct) {
            comprehensionCorrect++;
            quizCorrect++;
          }
        }

        let translationPassedCount = 0;
        let translationTotal = 0;
        let translationScoreSum = 0;
        for (const item of translationResults) {
          translationTotal++;
          quizTotal++;
          const score = Math.max(1, Math.min(5, Number(item.score_1_to_5 ?? item.score) || 1));
          translationScoreSum += score;
          const passed = score >= 3;
          if (passed) {
            translationPassedCount++;
            quizCorrect++;
          }
          for (const lemma of Array.isArray(item.target_word_errors) ? item.target_word_errors : []) {
            const entry = findDictEntryByLemmaOrSurface(lemma, null, vocabIndex);
            if (!entry) continue;
            quizPenaltyMap.set(entry.lemma_id, '翻译题中目标词使用有误，需换语境再次暴露');
          }
        }
        const translationScore = translationTotal > 0 ? Number((translationScoreSum / translationTotal).toFixed(2)) : null;
        const comprehensionAccuracy = comprehensionTotal > 0 ? Number((comprehensionCorrect / comprehensionTotal).toFixed(2)) : null;

        // Settle every target word + any clicked word
        const allSettledIds = Array.from(new Set([...targetVocabIds, ...clickedSet]));
        const settledDetails = [];

        db.exec('BEGIN');
        try {
          for (const lemmaId of allSettledIds) {
            const state = ensureUserVocabState(db, lemmaId, true);
            const wasClicked = clickedSet.has(lemmaId);
            const quizFocus = quizPenaltyMap.get(lemmaId);

            let rating = Rating.Good;
            if (wasClicked) rating = Rating.Again;
            else if (quizFocus) rating = Rating.Hard;

            const scheduled = scheduleReview(state, rating, now);
            const sampleSentence = vocabInContext[lemmaId]?.sentence_example || paragraphs[0]?.text_de?.slice(0, 140) || '';

            db.prepare(`
              UPDATE user_vocab_state SET
                fsrs_state = ?, fsrs_stability = ?, fsrs_difficulty = ?,
                fsrs_elapsed_days = ?, fsrs_scheduled_days = ?,
                reps = ?, lapses = ?, is_stubborn = ?,
                last_exposed_at = ?, next_review_at = ?,
                exposure_count = exposure_count + 1,
                focus_reason = ?,
                updated_at = ?
              WHERE lemma_id = ?
            `).run(
              scheduled.fsrs_state,
              scheduled.fsrs_stability,
              scheduled.fsrs_difficulty,
              scheduled.fsrs_elapsed_days,
              scheduled.fsrs_scheduled_days,
              scheduled.reps,
              scheduled.lapses,
              scheduled.is_stubborn,
              scheduled.last_exposed_at,
              scheduled.next_review_at,
              quizFocus || (wasClicked ? '阅读时点查遗忘，需短期复现' : null),
              now.toISOString(),
              lemmaId
            );

            if (!wasClicked && targetVocabIds.includes(lemmaId)) {
              logExposure(db, {
                article_id: articleId,
                lemma_id: lemmaId,
                action_type: 'PASSIVE_READ_GOOD',
                context_sentence: sampleSentence,
              });
            }

            settledDetails.push({
              lemma_id: lemmaId,
              rating: rating === Rating.Again ? 'Again' : rating === Rating.Hard ? 'Hard' : 'Good',
              scheduled_days: scheduled.fsrs_scheduled_days,
              lapses: scheduled.lapses,
            });
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }

        // Dynamic CEFR update
        const profile = getProfile(db);
        const lookupRate = articleRow.word_count > 0 ? clickedSet.size / Math.max(1, articleRow.word_count * 0.65) : 0;
        const quizAcc = quizTotal > 0 ? quizCorrect / quizTotal : 1;
        let delta = 0;
        if (userRating === 'too_easy' || (lookupRate <= 0.04 && quizAcc >= 0.85)) {
          delta = 0.06;
        } else if (userRating === 'too_hard' || lookupRate >= 0.14 || quizAcc < 0.5) {
          delta = -0.08;
        }
        const newScore = Math.max(1.0, Math.min(6.0, Number((profile.cefr_score + delta).toFixed(2))));

        const updatedProfile = updateProfile(db, {
          cefr_score: newScore,
          total_words_read: profile.total_words_read + (articleRow.word_count || 0),
          articles_completed: profile.articles_completed + 1,
        });

        const summary = {
          settled_count: settledDetails.length,
          clicked_count: clickedSet.size,
          quiz_accuracy: Number(quizAcc.toFixed(2)),
          comprehension_accuracy: comprehensionAccuracy,
          translation_score_1_to_5: translationScore,
          translation_passed_count: translationPassedCount,
          translation_total: translationTotal,
          cefr_delta: delta,
          new_cefr_label: updatedProfile.cefr_label,
          details: settledDetails,
        };

        db.prepare(`
          UPDATE articles
          SET read_status = 'completed', user_rating = ?, settlement_summary = ?, completed_at = ?
          WHERE id = ?
        `).run(userRating, JSON.stringify(summary), now.toISOString(), articleId);

        const completionPlan = parseJsonSafe(articleRow.content_plan, {});
        const completionMetrics = {
          mode: articleRow.mode,
          domain: completionPlan.domain,
          domain_label: completionPlan.domain_label,
          text_type: completionPlan.text_type,
          text_type_label: completionPlan.text_type_label,
          scene_key: completionPlan.scene_key,
          word_count: articleRow.word_count,
          cefr_label: updatedProfile.cefr_label,
          cefr_delta: delta,
          quiz_accuracy: Number(quizAcc.toFixed(2)),
          comprehension_total: comprehensionTotal,
          comprehension_correct: comprehensionCorrect,
          gender_total: genderResults.length,
          gender_correct: genderResults.filter((item) => item.correct).length,
          collocation_total: collocationResults.length,
          collocation_correct: collocationResults.filter((item) => item.correct).length,
          translation_total: translationTotal,
          translation_passed: translationPassedCount,
        };
        emitEvent('exercise_submitted', { ...completionMetrics, exercise_type: 'article_mixed' });
        emitEvent('article_completed', completionMetrics);

        return sendJson(res, 200, { summary, profile: updatedProfile });
      }

      // --- Vocab Vault & Quick Flashcard Review ---
      if (pathname === '/api/vocab' && req.method === 'GET') {
        const filter = url.searchParams.get('filter') || 'all';
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const nowIso = new Date().toISOString();

        const rows = db.prepare(`
          SELECT s.*, d.lemma, d.pos, d.gender, d.plural_or_forms, d.cefr_level,
                 d.meaning_zh, d.collocations, d.synonyms, d.sample_sentences, d.is_separable
          FROM user_vocab_state s
          JOIN vocab_dictionary d ON d.lemma_id = s.lemma_id
          ORDER BY s.next_review_at ASC
        `).all().map((r) => ({
          ...r,
          collocations: parseJsonSafe(r.collocations, []),
          synonyms: parseJsonSafe(r.synonyms, []),
          sample_sentences: parseJsonSafe(r.sample_sentences, []),
          familiarity: computeFamiliarityLevel(r),
          is_due: r.next_review_at <= nowIso,
        }));

        const filtered = rows.filter((r) => {
          if (q && !r.lemma.toLowerCase().includes(q) && !r.meaning_zh.toLowerCase().includes(q)) return false;
          if (filter === 'due') return r.is_due;
          if (filter === 'stubborn') return r.is_stubborn || r.lapses >= 2;
          if (filter === 'weak_gender') return r.pos === 'N' && (r.gender_total === 0 || r.gender_correct / r.gender_total < 0.7);
          if (filter === 'chunks') return r.pos === 'Chunk';
          return true;
        });

        return sendJson(res, 200, { items: filtered });
      }

      if (pathname.startsWith('/api/vocab/') && req.method === 'GET') {
        const lemmaId = decodeURIComponent(pathname.slice('/api/vocab/'.length));
        const row = db.prepare(`
          SELECT s.*, d.lemma, d.pos, d.gender, d.plural_or_forms, d.cefr_level,
                 d.meaning_zh, d.collocations, d.synonyms, d.sample_sentences, d.is_separable
          FROM user_vocab_state s
          JOIN vocab_dictionary d ON d.lemma_id = s.lemma_id
          WHERE s.lemma_id = ?
        `).get(lemmaId);
        if (!row) return sendJson(res, 404, { error: '词条未找到' });

        const { vocabIndex } = loadVocabIndexAndStates();
        const logs = db.prepare(`
          SELECT e.*, a.title_de
          FROM exposure_logs e
          LEFT JOIN articles a ON a.id = e.article_id
          WHERE e.lemma_id = ?
          ORDER BY e.id DESC
          LIMIT 25
        `).all(lemmaId);

        return sendJson(res, 200, {
          item: {
            ...row,
            collocations: parseJsonSafe(row.collocations, []),
            synonyms: parseJsonSafe(row.synonyms, []),
            sample_sentences: parseJsonSafe(row.sample_sentences, []),
            gender_hint: row.pos === 'N' ? getGenderRuleHint(row.lemma, row.gender) : null,
            compound_info: row.pos === 'N' ? splitGermanCompound(row.lemma, vocabIndex.nounEntries) : null,
          },
          logs,
          pronunciation: pronunciation.getCached?.(row.lemma) || null,
        });
      }

      if (pathname === '/api/vocab/review' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const { lemma_id, rating, gender_correct = null } = body;
        const state = db.prepare('SELECT * FROM user_vocab_state WHERE lemma_id = ?').get(lemma_id);
        if (!state) return sendJson(res, 404, { error: '词条不在个人复习队列中' });

        const validRating = [1, 2, 3, 4].includes(Number(rating)) ? Number(rating) : Rating.Good;
        const now = new Date();
        const scheduled = scheduleReview(state, validRating, now);

        const gAddTotal = gender_correct === null ? 0 : 1;
        const gAddCorrect = gender_correct === true ? 1 : 0;

        db.prepare(`
          UPDATE user_vocab_state SET
            fsrs_state = ?, fsrs_stability = ?, fsrs_difficulty = ?,
            fsrs_elapsed_days = ?, fsrs_scheduled_days = ?,
            reps = ?, lapses = ?, is_stubborn = ?,
            last_exposed_at = ?, next_review_at = ?,
            gender_correct = gender_correct + ?, gender_total = gender_total + ?,
            updated_at = ?
          WHERE lemma_id = ?
        `).run(
          scheduled.fsrs_state,
          scheduled.fsrs_stability,
          scheduled.fsrs_difficulty,
          scheduled.fsrs_elapsed_days,
          scheduled.fsrs_scheduled_days,
          scheduled.reps,
          scheduled.lapses,
          scheduled.is_stubborn,
          scheduled.last_exposed_at,
          scheduled.next_review_at,
          gAddCorrect,
          gAddTotal,
          now.toISOString(),
          lemma_id
        );

        logExposure(db, {
          lemma_id,
          action_type: 'FLASHCARD_REVIEW',
          context_sentence: `主动卡片复习评分: ${validRating}`,
        });

        return sendJson(res, 200, { scheduled });
      }

      const toggleMatch = pathname.match(/^\/api\/vocab\/(.+)\/toggle-stubborn$/);
      if (toggleMatch && req.method === 'POST') {
        const lemmaId = decodeURIComponent(toggleMatch[1]);
        const state = ensureUserVocabState(db, lemmaId, true);
        const nextVal = state.is_stubborn ? 0 : 1;
        db.prepare('UPDATE user_vocab_state SET is_stubborn = ?, updated_at = ? WHERE lemma_id = ?')
          .run(nextVal, new Date().toISOString(), lemmaId);
        return sendJson(res, 200, { is_stubborn: Boolean(nextVal) });
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: `未知接口: ${pathname}` });
      }

      // --- Static Frontend Serving ---
      return serveStaticFile(frontendDir, pathname, res);
    } catch (err) {
      const status = err.statusCode || (err.code === 'MISSING_API_KEY' ? 400 : 500);
      return sendJson(res, status, { error: err.message || '服务器内部错误', code: err.code || 'ERROR' });
    }
  };
}

function levelsForCefr(score) {
  if (score < 2.0) return ['A1', 'A2'];
  if (score < 3.0) return ['A1', 'A2', 'B1'];
  return ['A2', 'B1', 'B2'];
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (!res._disableCors) Object.assign(headers, corsHeaders());
  res.writeHead(status, headers);
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 2 * 1024 * 1024) {
        const err = new Error('请求体过大');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('无效的 JSON 请求体');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export function serveStaticFile(frontendDir, reqPath, res) {
  const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
  let fullPath = path.join(frontendDir, safePath);
  if (!fullPath.startsWith(path.resolve(frontendDir))) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    fullPath = path.join(frontendDir, 'index.html');
  }
  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(fullPath).pipe(res);
}
