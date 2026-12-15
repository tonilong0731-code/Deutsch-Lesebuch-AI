import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExposureMap,
  createSeededRng,
  detectDiversityIssues,
  inferDomainFromTopic,
  planArticle,
} from '../src/contentPlanner.js';

test('auto / random topics are not sent as literal topics and explicit domain+type are respected', () => {
  const plan = planArticle({
    profile: { topic_preferences: [] },
    articles: [],
    requestedTopic: '随机',
    requestedDomain: 'life',
    requestedTextType: 'dialogue',
    rng: createSeededRng(1),
  });
  assert.equal(plan.requested_topic, null);
  assert.equal(plan.domain, 'life');
  assert.equal(plan.text_type, 'dialogue');
  assert.match(plan.scene_key, /^life_/);
  assert.ok(plan.format_instruction.includes('speaker'));
});

test('custom topic is preserved and mapped to a domain when possible', () => {
  assert.equal(inferDomainFromTopic('退货'), 'service');
  const plan = planArticle({
    profile: { topic_preferences: [] },
    articles: [],
    requestedTopic: '售后退货',
    rng: createSeededRng(2),
  });
  assert.equal(plan.domain, 'service');
  assert.equal(plan.requested_topic, '售后退货');
});

test('explicit scene key is respected so the UI recommendation matches what gets generated', () => {
  const plan = planArticle({
    profile: { topic_preferences: [] },
    articles: [],
    requestedDomain: 'life',
    requestedTextType: 'dialogue',
    requestedSceneKey: 'life_neighbor_noise',
    rng: createSeededRng(4),
  });
  assert.equal(plan.scene_key, 'life_neighbor_noise');
  assert.equal(plan.scene_zh, '邻居噪音与礼貌沟通');
});

test('planner avoids recently used text type and scene', () => {
  const recent = [{
    content_plan: JSON.stringify({ domain: 'life', text_type: 'dialogue', scene_key: 'life_move_in' }),
    read_status: 'completed',
  }];
  const plan = planArticle({
    profile: { topic_preferences: [] },
    articles: recent,
    requestedDomain: 'life',
    rng: createSeededRng(3),
  });
  assert.notEqual(plan.text_type, 'dialogue');
  assert.notEqual(plan.scene_key, 'life_move_in');
  assert.equal(plan.domain, 'life');
});

test('exposure map counts completed and pending planned articles', () => {
  const map = buildExposureMap([
    { content_plan: { domain: 'life', text_type: 'dialogue', scene_key: 'life_move_in' }, read_status: 'completed' },
    { content_plan: { domain: 'life', text_type: 'dialogue', scene_key: 'life_move_in' }, read_status: 'unread' },
    { content_plan: '{}', read_status: 'completed' },
  ]);
  const cell = map.cells.find((c) => c.domain === 'life' && c.text_type === 'dialogue');
  assert.equal(cell.completed, 1);
  assert.equal(cell.pending, 1);
  assert.equal(cell.unlocked, true);
  assert.equal(map.unlocked_cells, 1);
  assert.ok(map.total_cells > 20);
});

test('diversity detector catches repeated title, opening, scene and target-word context', () => {
  const plan = { domain: 'life', text_type: 'narrative', scene_key: 'life_move_in' };
  const generated = {
    title_de: 'Die neue Wohnung',
    paragraphs: [{ text_de: 'Die Miete ist fair. Der Umzug beginnt morgen.' }],
    vocab_in_context: [{ lemma: 'Miete', sentence_example: 'Die Miete ist fair.' }],
  };
  const issues = detectDiversityIssues(generated, {
    plan,
    recentArticles: [{
      title_de: 'Die neue Wohnung',
      opening_sentence: 'Die Miete ist fair.',
      scene_key: 'life_move_in',
      content_words: ['miete', 'fair', 'umzug'],
    }],
    recentWordContexts: { Miete: ['Die Miete ist fair.'] },
  });
  assert.ok(issues.some((i) => i.startsWith('title_repeats_recent')));
  assert.ok(issues.some((i) => i.startsWith('opening_sentence_reused')));
  assert.ok(issues.some((i) => i.startsWith('scene_reused')));
  assert.ok(issues.some((i) => i.startsWith('target_word_context_reused')));
});
