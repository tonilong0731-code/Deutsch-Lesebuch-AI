import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/db.js';
import { seedDatabase } from '../src/seedData.js';
import {
  annotateArticleParagraphs,
  buildVocabIndex,
  getGenderRuleHint,
  matchTokenToDictionary,
  splitGermanCompound,
  tokenizeParagraph,
} from '../src/germanNlp.js';

test('tokenizes German umlauts and matches separable verbs across a sentence', () => {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const dictRows = db.prepare('SELECT * FROM vocab_dictionary').all();
  const vocabIndex = buildVocabIndex(dictRows);

  const tokens = tokenizeParagraph('Am Montag steht er früh auf.');
  const wordTokens = tokens.filter((t) => t.is_word);
  const stehtTok = wordTokens.find((t) => t.text === 'steht');
  const aufTok = wordTokens.find((t) => t.text === 'auf');

  const matchStem = matchTokenToDictionary(stehtTok, tokens, vocabIndex);
  const matchPrefix = matchTokenToDictionary(aufTok, tokens, vocabIndex);

  assert.equal(matchStem?.entry?.lemma, 'aufstehen');
  assert.equal(matchStem?.partnerIdx, aufTok.idx);
  assert.equal(matchPrefix?.entry?.lemma, 'aufstehen');
  assert.equal(matchPrefix?.partnerIdx, stehtTok.idx);
});

test('matches separable past participles like eingezogen and aufgestanden', () => {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const dictRows = db.prepare('SELECT * FROM vocab_dictionary').all();
  const vocabIndex = buildVocabIndex(dictRows);

  const tokens = tokenizeParagraph('Wir sind gestern eingezogen.');
  const tok = tokens.find((t) => t.text === 'eingezogen');
  const matched = matchTokenToDictionary(tok, tokens, vocabIndex);
  assert.equal(matched?.entry?.lemma, 'einziehen');
});

test('splits compound nouns and provides gender suffix hints', () => {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const dictRows = db.prepare('SELECT * FROM vocab_dictionary').all();
  const vocabIndex = buildVocabIndex(dictRows);

  const split = splitGermanCompound('Stadtwohnung', vocabIndex.nounEntries);
  assert.equal(split?.right, 'Wohnung');
  assert.equal(split?.rightGender, 'die');

  const hint = getGenderRuleHint('Entscheidung', 'die');
  assert.match(hint, /-ung/);
});

test('annotateArticleParagraphs attaches target metadata onto tokens', () => {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const dictRows = db.prepare('SELECT * FROM vocab_dictionary').all();
  const vocabIndex = buildVocabIndex(dictRows);

  const annotated = annotateArticleParagraphs(
    [{ id: 1, text_de: 'Die Miete für die Wohnung ist hoch.', text_zh: '公寓房租很高。' }],
    { 'Miete::N': { lemma: 'Miete', pos: 'N', gender: 'die', surface_forms_used: ['Miete'] } },
    vocabIndex,
    new Map()
  );

  const mieteTok = annotated[0].tokens.find((t) => t.text === 'Miete');
  assert.equal(mieteTok.lemma_id, 'Miete::N');
  assert.equal(mieteTok.gender, 'die');
  assert.equal(mieteTok.is_target, true);
});
