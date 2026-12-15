import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { FRONTEND_DIR } from '../src/config.js';
import { createDatabase } from '../src/db.js';
import { seedDatabase } from '../src/seedData.js';
import { createAppHandler } from '../src/app.js';

function createMockDeepSeek() {
  return {
    hasKey: () => true,
    async generateCalibrationPassage() {
      return {
        title_de: 'Ein Morgen in Berlin',
        text_de: 'Lukas steht früh auf und geht zum Bahnhof. Er wartet auf den Zug und liest ein Buch.',
        text_zh: '卢卡斯早起去火车站。他等火车并看一本书。',
        comprehension_questions: [
          { id: 1, question_zh: '卢卡斯去哪里？', options: ['学校', '火车站', '超市', '公园'], answer_index: 1, explanation_zh: '文中提到 zum Bahnhof。' },
        ],
      };
    },
    async diagnosePlacement() {
      return {
        cefr_score: 2.2,
        cefr_label: 'A2.1',
        estimated_vocab_count: 900,
        weak_grammar_tags: ['名词词性', '可分动词'],
        diagnostic_summary_zh: '基础良好，建议强化名词词性与可分动词。',
        clicked_words_analysis: [
          {
            surface: 'Bahnhof',
            lemma: 'Bahnhof',
            pos: 'N',
            gender: 'der',
            plural_or_forms: '-¨e',
            meaning_in_context: '火车站',
            collocations: ['am Bahnhof 在火车站'],
          },
        ],
      };
    },
    async generateArticleWithVocab() {
      return {
        title_de: 'Die neue Wohnung',
        title_zh: '新公寓',
        paragraphs: [
          {
            id: 1,
            text_de: 'Endlich ziehen wir in die neue Wohnung ein. Die Miete ist fair, obwohl die Stadt groß ist.',
            text_zh: '我们终于搬进新公寓了。虽然城市很大，但房租很合理。',
          },
        ],
        vocab_in_context: [
          {
            lemma: 'Miete',
            is_new_word: false,
            surface_forms_used: ['Miete'],
            sentence_example: 'Die Miete ist fair, obwohl die Stadt groß ist.',
            pos: 'N',
            gender: 'die',
            plural_or_forms: '-n',
            meaning_in_context: '房租',
            collocations: ['die Miete zahlen 付房租'],
            grammar_note_in_sentence: '作主语，第一格阴性定冠词 die',
          },
          {
            lemma: 'einziehen',
            is_new_word: false,
            surface_forms_used: ['ziehen', 'ein'],
            sentence_example: 'Endlich ziehen wir in die neue Wohnung ein.',
            pos: 'V',
            gender: 'null',
            plural_or_forms: 'zieht ein | zog ein | ist eingezogen',
            meaning_in_context: '搬入',
            collocations: ['in eine Wohnung einziehen 搬进公寓'],
            grammar_note_in_sentence: '可分动词，前缀 ein 置于句末',
          },
        ],
        micro_grammar_notes: [
          { title: 'obwohl 引导让步从句', example_from_text: 'obwohl die Stadt groß ist', explanation_zh: 'obwohl 后接从句，变位动词 ist 放在句末。' },
        ],
        exercises: {
          reading_comprehension: [
            {
              id: 1,
              type: 'detail',
              question_zh: '文中说公寓的房租怎么样？',
              options: ['合理', '太贵', '免费', '还没定'],
              answer_index: 0,
              evidence_sentence_de: 'Die Miete ist fair, obwohl die Stadt groß ist.',
              explanation_zh: '原文明确说 Die Miete ist fair。',
            },
            {
              id: 2,
              type: 'main_idea',
              question_zh: '这篇短文主要讲什么？',
              options: ['搬进新公寓', '一次求职面试', '一次长途旅行', '天气变化'],
              answer_index: 0,
              evidence_sentence_de: 'Endlich ziehen wir in die neue Wohnung ein.',
              explanation_zh: '文章围绕搬进新公寓展开。',
            },
          ],
          gender_drills: [
            { lemma: 'Miete', meaning_zh: '房租', context_hint_de: '___ Miete ist fair', answer: 'die', explanation_zh: '以 -e 结尾的常见阴性名词' },
            { lemma: 'Wohnung', meaning_zh: '公寓', context_hint_de: '___ Wohnung ist neu', answer: 'die', explanation_zh: 'die Wohnung' },
            { lemma: 'Stadt', meaning_zh: '城市', context_hint_de: '___ Stadt ist groß', answer: 'die', explanation_zh: 'die Stadt' },
          ],
          collocation_clozes: [
            { target_lemma: 'warten', question_de: 'Ich warte ___ den Zug.', options: ['auf', 'für', 'mit', 'an'], answer: 'auf', explanation_zh: 'warten auf + A' },
            { target_lemma: 'freuen', question_de: 'Ich freue mich ___ das Wochenende.', options: ['auf', 'über', 'für', 'an'], answer: 'auf', explanation_zh: 'sich freuen auf + A' },
          ],
          translation_task: {
            scene_zh: '打电话给房东改预约时间',
            instruction_zh: '把下面两句话翻译成德语。',
            items: [
              { id: 1, zh: '我明天下午能去看房吗？', reference_de: 'Kann ich die Wohnung morgen Nachmittag besichtigen?', focus_zh: '情态动词' },
              { id: 2, zh: '请给我回个电话。', reference_de: 'Bitte rufen Sie mich zurück.', focus_zh: '可分动词与命令式' },
            ],
            target_lemmas: ['Miete', 'Wohnung'],
          },
        },
      };
    },
    async gradeTranslation({ items }) {
      return {
        overall_score_1_to_5: 4,
        overall_feedback_zh: '第一句很好，第二句的介词还需要注意。',
        items: items.map((item, idx) => ({
          id: item.id,
          passed: idx === 0,
          score_1_to_5: idx === 0 ? 5 : 2,
          corrected_sentence_de: idx === 0 ? 'Kann ich die Wohnung morgen Nachmittag besichtigen?' : 'Bitte rufen Sie mich zurück.',
          error_tags: idx === 0 ? [] : ['介词错误'],
          feedback_zh: idx === 0 ? '表达正确。' : '请注意可分动词的位置。',
          target_word_errors: idx === 0 ? [] : ['Miete'],
        })),
      };
    },
    async generateExercisesForArticle({ paragraphs = [] }) {
      const text = paragraphs.map((p) => p.text_de || '').join(' ');
      const sentences = (text.match(/[^.!?]+[.!?]?/g) || []).map((s) => s.trim()).filter(Boolean);
      const evidence = sentences[0] || text;
      return {
        micro_grammar_notes: [{ title: '语序', example_from_text: evidence, explanation_zh: '注意动词位置。' }],
        exercises: {
          reading_comprehension: [
            {
              id: 1,
              type: 'detail',
              question_zh: '文章开头介绍了什么？',
              options: ['原文中的信息', '与原文无关的内容', '完全相反的内容', '文中没有的新主题'],
              answer_index: 0,
              evidence_sentence_de: evidence,
              explanation_zh: '依据文章第一句。',
            },
            {
              id: 2,
              type: 'main_idea',
              question_zh: '这段文字主要在说明什么？',
              options: ['一个主题', '一项体育运动', '一种疾病', '一次考试'],
              answer_index: 0,
              evidence_sentence_de: evidence,
              explanation_zh: '围绕文章主题展开。',
            },
          ],
          gender_drills: [
            { lemma: 'Miete', meaning_zh: '房租', context_hint_de: '___ Miete ist fair', answer: 'die', explanation_zh: 'die Miete' },
            { lemma: 'Wohnung', meaning_zh: '公寓', context_hint_de: '___ Wohnung ist neu', answer: 'die', explanation_zh: 'die Wohnung' },
            { lemma: 'Stadt', meaning_zh: '城市', context_hint_de: '___ Stadt ist groß', answer: 'die', explanation_zh: 'die Stadt' },
          ],
          collocation_clozes: [
            { target_lemma: 'warten', question_de: 'Ich warte ___ den Zug.', options: ['auf', 'für', 'mit', 'an'], answer: 'auf', explanation_zh: 'warten auf + A' },
            { target_lemma: 'freuen', question_de: 'Ich freue mich ___ das Wochenende.', options: ['auf', 'über', 'für', 'an'], answer: 'auf', explanation_zh: 'sich freuen auf + A' },
          ],
          translation_task: {
            scene_zh: '在书店询问一本书',
            instruction_zh: '把下面两句话翻译成德语。',
            items: [
              { id: 1, zh: '请问这本书还有库存吗？', reference_de: 'Ist dieses Buch noch vorrätig?', focus_zh: '疑问句' },
              { id: 2, zh: '我可以预订一本吗？', reference_de: 'Kann ich ein Exemplar reservieren?', focus_zh: '情态动词' },
            ],
            target_lemmas: [],
          },
        },
      };
    },
    async inspectWordInContext({ clicked_surface }) {
      return {
        lemma: clicked_surface,
        pos: 'Adj',
        gender: 'null',
        plural_or_forms: null,
        cefr_level: 'A2',
        meaning_in_context: '公平的，合理的',
        core_collocations: ['ein fairer Preis 合理的价格'],
        grammar_role_in_sentence: '作表语形容词',
      };
    },
    async gradeSentencePractice({ user_sentence }) {
      return {
        passed: true,
        score_1_to_5: 5,
        corrected_sentence_de: user_sentence,
        error_tags: [],
        feedback_zh: '语法与搭配完全正确！',
        native_upgrade_de: 'Die Miete für diese Wohnung ist ziemlich fair.',
      };
    },
  };
}

async function startTestServer({ pronunciationService } = {}) {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const handler = createAppHandler({
    db,
    deepseek: createMockDeepSeek(),
    frontendDir: FRONTEND_DIR,
    pronunciationService,
  });
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return { server, baseUrl, db };
}

async function reqJson(baseUrl, path, method = 'GET', body = null) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('full end-to-end learning lifecycle: onboarding -> generate -> inspect -> chunk -> settle FSRS -> vault', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Health & Frontend index
    const health = await reqJson(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.apiKeyConfigured, true);
    assert.ok(health.data.vocabCount >= 50);

    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Deutsch Lesebuch AI/);

    // 2. Onboarding
    const quiz = await reqJson(baseUrl, '/api/onboarding/quiz');
    assert.equal(quiz.data.questions.length, 5);

    const calib = await reqJson(baseUrl, '/api/onboarding/calibration', 'POST', {
      self_estimated_level: 'A2',
      topics: ['日常生活'],
      quiz_answers: { q1: 1, q2: 1 },
    });
    assert.equal(calib.status, 200);
    assert.ok(calib.data.passage.tokens.length > 5);

    const done = await reqJson(baseUrl, '/api/onboarding/complete', 'POST', {
      self_estimated_level: 'A2',
      topics: ['日常生活'],
      quiz_score: 0.4,
      passage_text: calib.data.passage.text_de,
      clicked_words: ['Bahnhof'],
      comprehension_questions: calib.data.passage.comprehension_questions,
      comprehension_answers: [1],
    });
    assert.equal(done.status, 200);
    assert.equal(done.data.profile.onboarded, true);
    assert.equal(done.data.profile.cefr_label, 'A2.1');

    // 3. Generate article
    const gen = await reqJson(baseUrl, '/api/articles/generate', 'POST', {
      topic: '租房经历',
      word_count_target: 200,
    });
    assert.equal(gen.status, 200);
    const article = gen.data.article;
    assert.equal(article.title_de, 'Die neue Wohnung');
    assert.equal(article.exercises.reading_comprehension.length, 2);
    assert.equal(article.exercises.translation_task.items.length, 2);
    const firstComp = article.exercises.reading_comprehension[0];
    assert.equal(firstComp.options[firstComp.answer_index], '合理');
    assert.ok(article.content_plan.domain);
    assert.ok(article.content_plan.text_type);
    const einTok = article.paragraphs[0].tokens.find((t) => t.text === 'ein');
    assert.equal(einTok.lemma_id, 'einziehen::V');

    // 4. Inspect unknown word via DeepSeek fallback & persist
    const insp = await reqJson(baseUrl, '/api/reader/inspect', 'POST', {
      article_id: article.id,
      surface: 'fair',
      sentence: 'Die Miete ist fair.',
    });
    assert.equal(insp.status, 200);
    assert.equal(insp.data.entry.lemma, 'fair');
    assert.equal(insp.data.user_state.lookup_count, 1);

    // 5. Save multi-word chunk & grade sentence practice
    const chunk = await reqJson(baseUrl, '/api/reader/chunk', 'POST', {
      article_id: article.id,
      phrase: 'in die neue Wohnung einziehen',
      meaning_zh: '搬进新公寓',
      sentence: 'Endlich ziehen wir in die neue Wohnung ein.',
    });
    assert.equal(chunk.status, 200);
    assert.equal(chunk.data.lemma_id, 'in die neue Wohnung einziehen::Chunk');

    const grade = await reqJson(baseUrl, '/api/reader/sentence-practice', 'POST', {
      article_id: article.id,
      lemma_id: 'Miete::N',
      target_lemma: 'Miete',
      user_sentence: 'Die Miete ist fair.',
    });
    assert.equal(grade.status, 200);
    assert.equal(grade.data.feedback.passed, true);

    // 6. Settle FSRS (clicked 'fair::Adj' -> Again, unclicked 'einziehen::V' -> Good, missed gender 'Miete::N' -> Hard)
    const settle = await reqJson(baseUrl, `/api/articles/${article.id}/complete`, 'POST', {
      clicked_lemma_ids: ['fair::Adj'],
      gender_results: [{ lemma: 'Miete', context_hint_de: '___ Miete', correct: false }],
      collocation_results: [{ target_lemma: 'warten', question_de: 'Ich warte ___ den Zug.', correct: true }],
      user_rating: 'just_right',
    });
    assert.equal(settle.status, 200);
    const einSettled = settle.data.summary.details.find((d) => d.lemma_id === 'einziehen::V');
    const mieteSettled = settle.data.summary.details.find((d) => d.lemma_id === 'Miete::N');
    const fairSettled = settle.data.summary.details.find((d) => d.lemma_id === 'fair::Adj');
    assert.equal(einSettled.rating, 'Good');
    assert.equal(mieteSettled.rating, 'Hard');
    assert.equal(fairSettled.rating, 'Again');

    // 7. Import external text & check Vocab Vault
    const imp = await reqJson(baseUrl, '/api/articles/import', 'POST', {
      title_de: 'Klexikon Test',
      text_de: 'Das Haus hat ein großes Zimmer.',
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.data.article.mode, 'imported');

    const vault = await reqJson(baseUrl, '/api/vocab?filter=weak_gender');
    assert.equal(vault.status, 200);
    assert.ok(vault.data.items.some((i) => i.lemma === 'Miete'));

    const detail = await reqJson(baseUrl, `/api/vocab/${encodeURIComponent('Miete::N')}`);
    assert.equal(detail.status, 200);
    assert.ok(detail.data.logs.length >= 1);

    const flash = await reqJson(baseUrl, '/api/vocab/review', 'POST', {
      lemma_id: 'Miete::N',
      rating: 3,
      gender_correct: true,
    });
    assert.equal(flash.status, 200);
    assert.ok(flash.data.scheduled.fsrs_scheduled_days >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('comprehension, two-sentence translation, Klexikon import and exposure map', async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    // Generate a planned article with the new exercise schema
    const gen = await reqJson(baseUrl, '/api/articles/generate', 'POST', {
      topic: '租房经历',
      word_count_target: 200,
    });
    assert.equal(gen.status, 200);
    const article = gen.data.article;
    assert.equal(article.exercises.reading_comprehension.length, 2);
    assert.equal(article.exercises.translation_task.items.length, 2);
    assert.equal(article.exercises.gender_drills.length, 3);
    assert.equal(article.exercises.collocation_clozes.length, 2);

    // Grade the two-sentence translation
    const graded = await reqJson(baseUrl, '/api/reader/translation-practice', 'POST', {
      article_id: article.id,
      answers: [
        { id: 1, user_sentence: 'Kann ich die Wohnung morgen Nachmittag besichtigen?' },
        { id: 2, user_sentence: 'Rufen Sie mich bitte zurück.' },
      ],
    });
    assert.equal(graded.status, 200);
    assert.equal(graded.data.feedback.items.length, 2);
    assert.equal(graded.data.feedback.items[0].passed, true);
    assert.equal(graded.data.feedback.items[1].passed, false);
    assert.deepEqual(graded.data.feedback.items[1].target_word_errors, ['Miete']);

    // Complete with comprehension + translation results and check settlement summary
    const complete = await reqJson(baseUrl, `/api/articles/${article.id}/complete`, 'POST', {
      clicked_lemma_ids: [],
      comprehension_results: [
        { id: 1, correct: true },
        { id: 2, correct: true },
      ],
      gender_results: [{ lemma: 'Miete', context_hint_de: '___ Miete ist fair', correct: false }],
      collocation_results: [{ target_lemma: 'warten', question_de: 'Ich warte ___ den Zug.', correct: true }],
      translation_result: {
        overall_score_1_to_5: graded.data.feedback.overall_score_1_to_5,
        items: graded.data.feedback.items.map((item) => ({
          id: item.id,
          passed: item.passed,
          score_1_to_5: item.score_1_to_5,
          target_word_errors: item.target_word_errors,
        })),
      },
      user_rating: 'just_right',
    });
    assert.equal(complete.status, 200);
    assert.equal(complete.data.summary.comprehension_accuracy, 1);
    assert.equal(complete.data.summary.translation_score_1_to_5, 3.5);
    assert.equal(complete.data.summary.translation_passed_count, 1);

    const dashboard = await reqJson(baseUrl, '/api/dashboard');
    assert.equal(dashboard.status, 200);
    assert.ok(dashboard.data.exposure_map.total_cells >= 40);
    assert.ok(dashboard.data.exposure_map.unlocked_cells >= 1);
    assert.ok(Array.isArray(dashboard.data.klexikon_catalog));
    assert.ok(dashboard.data.klexikon_catalog.length >= 20);
    assert.ok(dashboard.data.next_plan.domain);

    // Klexikon authentic article import (with generated exercises)
    const klex = await reqJson(baseUrl, '/api/articles/import-klexikon', 'POST', {
      key: 'temperatur',
      with_exercises: true,
    });
    assert.equal(klex.status, 200);
    assert.equal(klex.data.article.mode, 'klexikon');
    assert.equal(klex.data.article.content_plan.source, 'klexikon');
    assert.equal(klex.data.article.content_plan.license, 'CC-BY-SA-4.0');
    assert.ok(klex.data.article.paragraphs.length >= 1);
    assert.equal(klex.data.article.exercises.reading_comprehension.length, 2);
    assert.ok(klex.data.article.exercises.translation_task);
    assert.equal(klex.data.article.exercises.translation_task.items.length, 2);

    const duplicate = await reqJson(baseUrl, '/api/articles/import-klexikon', 'POST', {
      key: 'temperatur',
      with_exercises: false,
    });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.data.existing, true);
    assert.equal(duplicate.data.article.id, klex.data.article.id);

    const catalogAfterImport = await reqJson(baseUrl, '/api/klexikon/catalog');
    const importedCatalogItem = catalogAfterImport.data.items.find((item) => item.key === 'temperatur');
    assert.equal(importedCatalogItem.imported, true);
    assert.equal(importedCatalogItem.imported_id, klex.data.article.id);
    assert.ok(importedCatalogItem.excerpt.length > 20);

    // Complete the authentic article -> its exposure cell unlocks
    const klexComplete = await reqJson(baseUrl, `/api/articles/${klex.data.article.id}/complete`, 'POST', {
      clicked_lemma_ids: [],
      gender_results: [],
      collocation_results: [],
      user_rating: 'just_right',
    });
    assert.equal(klexComplete.status, 200);
    const dash2 = await reqJson(baseUrl, '/api/dashboard');
    const cell = dash2.data.exposure_map.cells.find((c) => c.domain === 'health' && c.text_type === 'sachtext');
    assert.ok(cell && cell.completed >= 1);

    // Exercise-only generation for an imported article
    const imp = await reqJson(baseUrl, '/api/articles/import', 'POST', {
      title_de: 'Import für Übungen',
      text_de: 'Endlich ziehen wir in die neue Wohnung ein. Die Miete ist fair.',
    });
    assert.equal(imp.status, 200);
    const ex = await reqJson(baseUrl, `/api/articles/${imp.data.article.id}/generate-exercises`, 'POST', {});
    assert.equal(ex.status, 200);
    assert.equal(ex.data.article.exercises.reading_comprehension.length, 2);
    assert.ok(ex.data.article.micro_grammar_notes.length >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('pronunciation endpoint and cached pronunciation on word inspect', async () => {
  const sample = {
    available: true,
    term: 'Hund',
    audio_url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/aa/De-Hund.ogg/De-Hund.ogg.mp3',
    source: 'de.wiktionary.org / Wikimedia Commons',
    source_url: 'https://de.wiktionary.org/wiki/Hund',
    file_page_url: 'https://commons.wikimedia.org/wiki/File:De-Hund.ogg',
    license: 'CC BY-SA 3.0',
    artist: 'Kampy',
  };
  const pronunciationService = {
    async lookup(term) {
      return { ...sample, term, cached: false };
    },
    getCached(term) {
      return term === 'Hund' ? { ...sample, cached: true } : null;
    },
  };
  const { server, baseUrl } = await startTestServer({ pronunciationService });
  try {
    const res = await reqJson(baseUrl, '/api/pronunciation?term=Hund');
    assert.equal(res.status, 200);
    assert.equal(res.data.pronunciation.available, true);
    assert.equal(res.data.pronunciation.audio_url, sample.audio_url);
    const bad = await reqJson(baseUrl, '/api/pronunciation?term=');
    assert.equal(bad.status, 400);

    const inspect = await reqJson(baseUrl, '/api/reader/inspect', 'POST', {
      surface: 'Hund',
      sentence: 'Der Hund bellt.',
      record_lookup: false,
    });
    assert.equal(inspect.status, 200);
    assert.equal(inspect.data.pronunciation.available, true);
    assert.equal(inspect.data.pronunciation.cached, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
