import { AsyncLocalStorage } from 'node:async_hooks';
import { createAiClient, normalizeAiConfig } from '../aiClient.js';

const requestContext = new AsyncLocalStorage();
const AI_METHODS = [
  'generateCalibrationPassage',
  'diagnosePlacement',
  'generateArticleWithVocab',
  'inspectWordInContext',
  'gradeSentencePractice',
  'generateStubbornStory',
  'gradeTranslation',
  'generateExercisesForArticle',
];

export function runWithAiContext(context, fn) {
  return requestContext.run(context, fn);
}

export function getAiRequestContext() {
  return requestContext.getStore() || null;
}

export function readAiConfigFromHeaders(headers = {}) {
  const provider = firstHeader(headers['x-ai-provider']);
  const apiKey = firstHeader(headers['x-ai-api-key']);
  const model = firstHeader(headers['x-ai-model']);
  if (!provider && !apiKey && !model) return { aiConfig: null, error: null };
  try {
    return { aiConfig: normalizeAiConfig({ provider, apiKey, model }), error: null };
  } catch (err) {
    return { aiConfig: null, error: err };
  }
}

/**
 * A DeepSeekClient-shaped object used by the existing app routes.
 * The actual provider/key/model come from the current HTTP request's headers.
 */
export function createAiProxy({ createClient = createAiClient } = {}) {
  const proxy = {
    hasKey() {
      return Boolean(getAiRequestContext()?.aiConfig);
    },
  };
  for (const method of AI_METHODS) {
    proxy[method] = (payload) => {
      const ctx = getAiRequestContext();
      if (ctx?.aiConfigError) throw ctx.aiConfigError;
      if (!ctx?.aiConfig) {
        const err = new Error('请先在「AI 设置」中填写你选择的 AI 服务商和 API Key。');
        err.statusCode = 400;
        err.code = 'AI_CONFIG_REQUIRED';
        throw err;
      }
      if (!ctx.aiClient) ctx.aiClient = createClient(ctx.aiConfig);
      return ctx.aiClient[method](payload);
    };
  }
  return proxy;
}

export function currentAiAnalytics() {
  const ctx = getAiRequestContext();
  if (!ctx?.aiConfig) return {};
  return {
    ai_provider: ctx.aiConfig.id,
    ai_model: ctx.aiConfig.model,
  };
}

function firstHeader(value) {
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
}
