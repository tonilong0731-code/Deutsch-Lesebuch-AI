import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeExercisePack, normalizeGeneratedArticle } from '../src/exerciseValidation.js';

const ARTICLE = 'Endlich ziehen wir in die neue Wohnung ein. Die Miete ist fair. Am Samstag hilft ein Freund beim Umzug.';
const ARTICLE_ZH = '我们终于搬进新公寓。房租很合理。周六一个朋友帮忙搬家。';

function validPack() {
  return {
    reading_comprehension: [
      {
        id: 1,
        type: 'detail',
        question_zh: '谁在周六帮忙？',
        options: ['房东', '朋友', '邻居', '同事'],
        answer_index: 1,
        evidence_sentence_de: 'Am Samstag hilft ein Freund beim Umzug.',
        explanation_zh: '文中说一个朋友帮忙。',
      },
      {
        id: 2,
        type: 'main_idea',
        question_zh: '这段主要讲什么？',
        options: ['新公寓和搬家', '旅行计划', '考试成绩', '天气变化'],
        answer_index: 0,
        evidence_sentence_de: 'Endlich ziehen wir in die neue Wohnung ein.',
        explanation_zh: '主要谈新公寓和搬家。',
      },
    ],
    gender_drills: [
      { lemma: 'Miete', meaning_zh: '房租', context_hint_de: '___ Miete ist fair', answer: 'die', explanation_zh: 'die Miete' },
      { lemma: 'Wohnung', meaning_zh: '公寓', context_hint_de: '___ Wohnung ist neu', answer: 'die', explanation_zh: 'die Wohnung' },
      { lemma: 'Freund', meaning_zh: '朋友', context_hint_de: '___ Freund hilft', answer: 'der', explanation_zh: 'der Freund' },
    ],
    collocation_clozes: [
      { target_lemma: 'warten', question_de: 'Ich warte ___ den Zug.', options: ['auf', 'für', 'mit', 'an'], answer: 'auf', explanation_zh: 'warten auf + A' },
      { target_lemma: 'freuen', question_de: 'Ich freue mich ___ das Wochenende.', options: ['auf', 'über', 'für', 'an'], answer: 'auf', explanation_zh: 'sich freuen auf + A' },
    ],
    translation_task: {
      scene_zh: '打电话给房东改时间',
      items: [
        { id: 1, zh: '你能帮我给房东打电话吗？', reference_de: 'Kannst du den Vermieter anrufen?', focus_zh: '可分动词' },
        { id: 2, zh: '我们想下周去签合同。', reference_de: 'Wir möchten nächste Woche den Vertrag unterschreiben.', focus_zh: '情态动词' },
      ],
      target_lemmas: ['Wohnung'],
    },
  };
}

test('valid exercise pack passes validation and shuffles choices while preserving the correct answer', () => {
  const result = normalizeExercisePack(validPack(), { articleText: ARTICLE, articleTextZh: ARTICLE_ZH });
  assert.deepEqual(result.issues, []);
  assert.equal(result.exercises.reading_comprehension.length, 2);
  const first = result.exercises.reading_comprehension[0];
  assert.equal(first.options[first.answer_index], '朋友');
  const second = result.exercises.reading_comprehension[1];
  assert.equal(second.options[second.answer_index], '新公寓和搬家');
  assert.equal(result.exercises.translation_task.items.length, 2);
  const cloze = result.exercises.collocation_clozes[0];
  assert.equal(cloze.answer, 'auf');
  assert.ok(cloze.options.includes('auf'));
});

test('evidence must exist in the article and at least one higher-order question is required', () => {
  const pack = validPack();
  pack.reading_comprehension[0].evidence_sentence_de = '这句话不在原文里。';
  pack.reading_comprehension[1].type = 'detail';
  const result = normalizeExercisePack(pack, { articleText: ARTICLE, articleTextZh: ARTICLE_ZH });
  assert.ok(result.issues.some((x) => x.startsWith('comprehension_evidence_not_found')));
  assert.ok(result.issues.includes('comprehension_all_literal'));
  assert.equal(result.exercises.reading_comprehension[0].evidence_sentence_de, '');
});

test('gender drills with a case-mismatched stem like "zum ___" are rejected', () => {
  const pack = validPack();
  pack.gender_drills[0] = {
    lemma: 'Supermarkt',
    meaning_zh: '超市',
    context_hint_de: 'Wir gehen zum ___.',
    answer: 'der',
    explanation_zh: '错误示例',
  };
  const result = normalizeExercisePack(pack, { articleText: ARTICLE, articleTextZh: ARTICLE_ZH });
  assert.ok(result.issues.some((x) => x.startsWith('gender_drill_case_mismatch')));
  assert.ok(!result.exercises.gender_drills.some((d) => d.lemma === 'Supermarkt'));
  assert.ok(result.issues.some((x) => x.startsWith('gender_drill_count_low')));
});

test('verb+preposition clozes are checked against the curated lexicon', () => {
  const pack = validPack();
  pack.collocation_clozes[0].answer = 'für';
  const result = normalizeExercisePack(pack, { articleText: ARTICLE, articleTextZh: ARTICLE_ZH });
  assert.ok(result.issues.some((x) => x.startsWith('collocation_lexicon_mismatch')));
  assert.ok(!result.exercises.collocation_clozes.some((c) => c.target_lemma === 'warten'));
});

test('translation task rejects references copied from the article and allows independent context', () => {
  const pack = validPack();
  pack.translation_task.items[0].reference_de = 'Endlich ziehen wir in die neue Wohnung ein.';
  const result = normalizeExercisePack(pack, { articleText: ARTICLE, articleTextZh: ARTICLE_ZH });
  assert.ok(result.issues.some((x) => x.startsWith('translation_reference_copies_article')));
  assert.equal(result.exercises.translation_task, null);

  const valid = normalizeExercisePack(validPack(), { articleText: ARTICLE, articleTextZh: ARTICLE_ZH });
  assert.ok(valid.exercises.translation_task);
});

test('dialogue generation keeps speaker labels and validates two speakers', () => {
  const generated = {
    title_de: 'Ein Gespräch im Hausflur',
    title_zh: '楼道里的对话',
    paragraphs: [
      { id: 1, speaker: 'Lena', text_de: 'Guten Tag, Herr Weber.', text_zh: '您好，韦伯先生。' },
      { id: 2, speaker: 'Herr Weber', text_de: 'Hallo Lena, wie geht es Ihnen?', text_zh: '你好 Lena，您好吗？' },
      { id: 3, speaker: 'Lena', text_de: 'Danke, gut.', text_zh: '谢谢，很好。' },
      { id: 4, speaker: 'Herr Weber', text_de: 'Das freut mich.', text_zh: '很高兴听到。' },
    ],
    vocab_in_context: [],
    exercises: validPack(),
  };
  const result = normalizeGeneratedArticle(generated, { plan: { text_type: 'dialogue' } });
  assert.equal(result.article.paragraphs[0].speaker, 'Lena');
  assert.ok(!result.issues.includes('dialogue_speakers_missing'));
  assert.ok(!result.issues.includes('dialogue_turns_too_few'));
});
