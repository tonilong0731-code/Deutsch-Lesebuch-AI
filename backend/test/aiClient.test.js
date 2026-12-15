import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAiClient,
  listAiProviders,
  normalizeAiConfig,
} from '../src/aiClient.js';

function reply(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

test('AI provider registry exposes Chinese and international providers with fixed endpoints', () => {
  const providers = listAiProviders();
  const ids = providers.map((provider) => provider.id);
  for (const id of ['deepseek', 'qwen', 'moonshot', 'zhipu', 'siliconflow', 'openai', 'anthropic', 'gemini']) {
    assert.ok(ids.includes(id), `missing provider ${id}`);
  }
  assert.ok(providers.every((provider) => provider.baseUrl.startsWith('https://')));
});

test('normalizeAiConfig requires a supported provider, key and model', () => {
  assert.throws(() => normalizeAiConfig({ provider: 'unknown', apiKey: 'k' }), (err) => err.code === 'AI_CONFIG_INVALID');
  assert.throws(() => normalizeAiConfig({ provider: 'deepseek', apiKey: '' }), (err) => err.code === 'AI_CONFIG_REQUIRED');
  const config = normalizeAiConfig({ provider: 'deepseek', apiKey: ' sk-test ', model: '' });
  assert.equal(config.apiKey, 'sk-test');
  assert.equal(config.model, 'deepseek-chat');
  assert.equal(config.provider, 'deepseek');
});

test('OpenAI-compatible provider sends JSON mode and parses fenced JSON', async () => {
  const calls = [];
  const client = createAiClient({
    provider: 'deepseek',
    apiKey: 'sk-test',
    model: 'deepseek-chat',
    fetchImpl: async (url, options) => {
      calls.push({ url, options, body: JSON.parse(options.body) });
      return reply(200, {
        choices: [{ message: { content: '```json\n{"cefr_score":2.4,"ok":true}\n```' } }],
      });
    },
  });
  const result = await client.diagnosePlacement({ self: 'A2' });
  assert.deepEqual(result, { cefr_score: 2.4, ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.deepseek.com/chat/completions');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer sk-test');
  assert.equal(calls[0].body.response_format.type, 'json_object');
  assert.equal(calls[0].body.messages[0].role, 'system');
});

test('OpenAI-compatible provider retries without response_format when the model rejects JSON mode', async () => {
  const bodies = [];
  const client = createAiClient({
    provider: 'zhipu',
    apiKey: 'test-key',
    model: 'glm-4-flash',
    fetchImpl: async (url, options) => {
      const body = JSON.parse(options.body);
      bodies.push(body);
      if (bodies.length === 1) {
        return reply(400, { error: { message: 'response_format json_object is not supported' } });
      }
      assert.equal(body.response_format, undefined);
      return reply(200, { choices: [{ message: { content: '{"result":"ok"}' } }] });
    },
  });
  const result = await client.generateCalibrationPassage({ test: true });
  assert.deepEqual(result, { result: 'ok' });
  assert.equal(bodies.length, 2);
  assert.ok(bodies[0].response_format);
  assert.ok(bodies[1].max_tokens <= 4096, 'provider output limit is clamped');
});

test('Anthropic adapter uses Messages API headers and parses text content', async () => {
  let captured;
  const client = createAiClient({
    provider: 'anthropic',
    apiKey: 'sk-ant-test',
    model: 'claude-test',
    fetchImpl: async (url, options) => {
      captured = { url, options, body: JSON.parse(options.body) };
      return reply(200, { content: [{ type: 'text', text: '{"feedback":"gut"}' }] });
    },
  });
  const result = await client.gradeSentencePractice({ user_sentence: 'Ich lerne.' });
  assert.deepEqual(result, { feedback: 'gut' });
  assert.equal(captured.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(captured.options.headers['x-api-key'], 'sk-ant-test');
  assert.equal(captured.options.headers['anthropic-version'], '2023-06-01');
  assert.equal(captured.body.system.includes('德语'), true);
});

test('Gemini adapter calls generateContent with JSON mime type and parses candidates', async () => {
  let captured;
  const client = createAiClient({
    provider: 'gemini',
    apiKey: 'gemini-test-key',
    model: 'gemini-2.0-flash',
    fetchImpl: async (url, options) => {
      captured = { url, body: JSON.parse(options.body) };
      return reply(200, { candidates: [{ content: { parts: [{ text: '{"meaning":"Hund"}' }] } }] });
    },
  });
  const result = await client.inspectWordInContext({ word: 'Hund' });
  assert.deepEqual(result, { meaning: 'Hund' });
  assert.match(captured.url, /models\/gemini-2\.0-flash:generateContent\?key=gemini-test-key/);
  assert.equal(captured.body.generationConfig.responseMimeType, 'application/json');
});

test('upstream errors never echo the user API key', async () => {
  const client = createAiClient({
    provider: 'openai',
    apiKey: 'sk-super-secret-key',
    model: 'gpt-4o-mini',
    fetchImpl: async () => reply(401, 'invalid key sk-super-secret-key'),
  });
  await assert.rejects(
    () => client.inspectWordInContext({ word: 'Haus' }),
    (err) => {
      assert.equal(err.statusCode, 401);
      assert.equal(err.message.includes('sk-super-secret-key'), false);
      assert.equal(err.message.includes('***'), true);
      return true;
    }
  );
});
