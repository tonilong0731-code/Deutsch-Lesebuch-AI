import {
  PROMPT_1A_SYSTEM,
  PROMPT_1B_SYSTEM,
  PROMPT_2_SYSTEM,
  PROMPT_3_SYSTEM,
  PROMPT_4_SYSTEM,
  PROMPT_5_SYSTEM,
  PROMPT_6_SYSTEM,
  PROMPT_7_SYSTEM,
} from './deepseek.js';

/**
 * User-selectable AI providers for the public (BYOK) version.
 * Base URLs are fixed on the server to avoid SSRF through user-supplied endpoints.
 * Provider keys are supplied per request and are never persisted server-side.
 */
export const AI_PROVIDERS = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    maxOutputTokens: 8000,
    note: '中国大陆可直接使用；默认模型 deepseek-chat。',
  },
  {
    id: 'qwen',
    label: '通义千问（DashScope）',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    maxOutputTokens: 8000,
    note: '阿里云百炼兼容接口；也可改用你自己的模型 ID。',
  },
  {
    id: 'moonshot',
    label: 'Kimi（Moonshot）',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-32k',
    maxOutputTokens: 8000,
    note: 'Moonshot 开放平台。',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    maxOutputTokens: 4096,
    note: '智谱开放平台。',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    maxOutputTokens: 4096,
    note: '模型 ID 请按 SiliconFlow 官网填写。',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    maxOutputTokens: 8192,
    note: '国际聚合服务，能否使用取决于你的网络与地区。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    maxOutputTokens: 8192,
    note: '国际服务，中国大陆/香港可能不可用。',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-3-5-sonnet-latest',
    maxOutputTokens: 8192,
    note: '国际服务，需用户自行确认地区可用性。',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    maxOutputTokens: 8192,
    note: '国际服务，中国大陆/香港可能不可用。',
  },
];

const PROVIDER_MAP = new Map(AI_PROVIDERS.map((provider) => [provider.id, provider]));
const REQUEST_TIMEOUT_MS = 120000;

export function listAiProviders() {
  return AI_PROVIDERS.map((provider) => ({
    id: provider.id,
    label: provider.label,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    defaultModel: provider.defaultModel,
    note: provider.note,
  }));
}

export function getAiProvider(id) {
  return PROVIDER_MAP.get(String(id || '').trim().toLowerCase()) || null;
}

export function normalizeAiConfig({ provider, apiKey, model } = {}) {
  const meta = getAiProvider(provider);
  if (!meta) {
    throw aiError('不支持的 AI 服务商，请重新选择。', 400, 'AI_CONFIG_INVALID');
  }
  const key = String(apiKey || '').trim();
  if (!key) {
    throw aiError('请先在「AI 设置」中填写你选择的 AI API Key。', 400, 'AI_CONFIG_REQUIRED');
  }
  if (key.length > 4096) {
    throw aiError('AI API Key 过长，请检查是否粘贴了多余内容。', 400, 'AI_CONFIG_INVALID');
  }
  const modelName = String(model || '').trim() || meta.defaultModel;
  if (!modelName) {
    throw aiError('请在「AI 设置」中填写模型 ID。', 400, 'AI_CONFIG_INVALID');
  }
  if (modelName.length > 200) {
    throw aiError('模型 ID 过长，请检查是否粘贴错误。', 400, 'AI_CONFIG_INVALID');
  }
  return { ...meta, provider: meta.id, apiKey: key, model: modelName };
}

/**
 * Creates a structured-JSON AI client with the same method surface as DeepSeekClient.
 * The API key lives only in this object for the duration of the request.
 */
export function createAiClient({ provider, apiKey, model, fetchImpl = globalThis.fetch } = {}) {
  const config = normalizeAiConfig({ provider, apiKey, model });
  if (typeof fetchImpl !== 'function') {
    throw aiError('当前运行环境不支持 fetch', 500, 'AI_RUNTIME_ERROR');
  }

  async function callJson(systemPrompt, payload, { temperature = 0.2, maxTokens = 2000 } = {}) {
    const userText = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const tokens = Math.max(256, Math.min(Number(maxTokens) || 2000, config.maxOutputTokens));
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const rawText = await callProvider(config, {
          systemPrompt,
          userText,
          temperature,
          maxTokens: tokens,
          fetchImpl,
        });
        return parseJsonObject(rawText);
      } catch (err) {
        lastErr = err;
        if (err.code === 'AI_CONFIG_REQUIRED' || err.code === 'AI_CONFIG_INVALID') throw err;
        if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500 && err.statusCode !== 429) {
          throw err;
        }
      }
    }
    throw lastErr;
  }

  return {
    provider: config.id,
    label: config.label,
    model: config.model,
    hasKey() {
      return true;
    },
    generateCalibrationPassage(payload) {
      return callJson(PROMPT_1A_SYSTEM, payload, { temperature: 0.5, maxTokens: 1600 });
    },
    diagnosePlacement(payload) {
      return callJson(PROMPT_1B_SYSTEM, payload, { temperature: 0.2, maxTokens: 2000 });
    },
    generateArticleWithVocab(payload) {
      return callJson(PROMPT_2_SYSTEM, payload, { temperature: 0.8, maxTokens: 6000 });
    },
    inspectWordInContext(payload) {
      return callJson(PROMPT_3_SYSTEM, payload, { temperature: 0.1, maxTokens: 900 });
    },
    gradeSentencePractice(payload) {
      return callJson(PROMPT_4_SYSTEM, payload, { temperature: 0.2, maxTokens: 900 });
    },
    generateStubbornStory(payload) {
      return callJson(PROMPT_5_SYSTEM, payload, { temperature: 0.8, maxTokens: 6000 });
    },
    gradeTranslation(payload) {
      return callJson(PROMPT_6_SYSTEM, payload, { temperature: 0.15, maxTokens: 2400 });
    },
    generateExercisesForArticle(payload) {
      return callJson(PROMPT_7_SYSTEM, payload, { temperature: 0.45, maxTokens: 4000 });
    },
  };
}

async function callProvider(config, options) {
  if (config.protocol === 'anthropic') return callAnthropic(config, options);
  if (config.protocol === 'gemini') return callGemini(config, options);
  return callOpenAiCompatible(config, options);
}

async function callOpenAiCompatible(config, { systemPrompt, userText, temperature, maxTokens, fetchImpl }) {
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const variants = [
    { responseFormat: true, useMaxCompletionTokens: false },
    { responseFormat: false, useMaxCompletionTokens: false },
    { responseFormat: false, useMaxCompletionTokens: true },
  ];
  let lastErr;

  for (let index = 0; index < variants.length; index++) {
    const variant = variants[index];
    for (let retry = 0; retry < 2; retry++) {
      let res;
      let rawBody = '';
      try {
        res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify(buildOpenAiBody(config, { systemPrompt, userText, temperature, maxTokens, ...variant })),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        rawBody = await res.text();
      } catch (err) {
        lastErr = aiError(`AI 服务商连接失败：${sanitizeErrorText(err.message, config.apiKey)}`, 502, 'AI_NETWORK_ERROR');
        if (retry === 0) {
          await sleep(500);
          continue;
        }
        throw lastErr;
      }

      if (!res.ok) {
        const message = sanitizeErrorText(rawBody, config.apiKey).slice(0, 500);
        const upstreamStatus = res.status >= 400 && res.status < 500 && res.status !== 429 ? res.status : 502;
        lastErr = aiError(`${config.label} API 请求失败 (${res.status})：${message}`, upstreamStatus, 'AI_UPSTREAM_ERROR');
        const canTryNextVariant = index < variants.length - 1 && (res.status === 400 || res.status === 422)
          && /response_format|json_object|response format|max_tokens|max_completion_tokens|unsupported|不支持/i.test(rawBody);
        if (canTryNextVariant) break;
        if ((res.status === 429 || res.status >= 500) && retry === 0) {
          await sleep(600);
          continue;
        }
        throw lastErr;
      }

      let data;
      try {
        data = JSON.parse(rawBody);
      } catch {
        lastErr = aiError(`${config.label} 返回了无法解析的响应。`, 502, 'AI_BAD_RESPONSE');
        if (retry === 0) continue;
        throw lastErr;
      }
      const content = extractOpenAiContent(data);
      if (!content) {
        lastErr = aiError(`${config.label} 返回内容为空。`, 502, 'AI_EMPTY_RESPONSE');
        if (retry === 0) continue;
        throw lastErr;
      }
      return content;
    }
  }
  throw lastErr || aiError(`${config.label} API 请求失败。`, 502, 'AI_UPSTREAM_ERROR');
}

function buildOpenAiBody(config, { systemPrompt, userText, temperature, maxTokens, responseFormat, useMaxCompletionTokens }) {
  const body = {
    model: config.model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userText },
    ],
    temperature,
  };
  if (useMaxCompletionTokens) body.max_completion_tokens = maxTokens;
  else body.max_tokens = maxTokens;
  if (responseFormat) body.response_format = { type: 'json_object' };
  return body;
}

function extractOpenAiContent(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('');
  }
  return '';
}

async function callAnthropic(config, { systemPrompt, userText, temperature, maxTokens, fetchImpl }) {
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/v1/messages`;
  let lastErr;
  for (let retry = 0; retry < 2; retry++) {
    let res;
    let rawBody = '';
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: maxTokens,
          temperature,
          system: systemPrompt,
          messages: [{ role: 'user', content: userText }],
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      rawBody = await res.text();
    } catch (err) {
      lastErr = aiError(`AI 服务商连接失败：${sanitizeErrorText(err.message, config.apiKey)}`, 502, 'AI_NETWORK_ERROR');
      if (retry === 0) {
        await sleep(500);
        continue;
      }
      throw lastErr;
    }
    if (!res.ok) {
      const message = sanitizeErrorText(rawBody, config.apiKey).slice(0, 500);
      const upstreamStatus = res.status >= 400 && res.status < 500 && res.status !== 429 ? res.status : 502;
      lastErr = aiError(`${config.label} API 请求失败 (${res.status})：${message}`, upstreamStatus, 'AI_UPSTREAM_ERROR');
      if ((res.status === 429 || res.status >= 500) && retry === 0) {
        await sleep(600);
        continue;
      }
      throw lastErr;
    }
    let data;
    try {
      data = JSON.parse(rawBody);
    } catch {
      lastErr = aiError(`${config.label} 返回了无法解析的响应。`, 502, 'AI_BAD_RESPONSE');
      if (retry === 0) continue;
      throw lastErr;
    }
    const content = Array.isArray(data?.content)
      ? data.content.map((part) => (part?.type === 'text' ? part.text || '' : '')).join('')
      : '';
    if (!content) {
      lastErr = aiError(`${config.label} 返回内容为空。`, 502, 'AI_EMPTY_RESPONSE');
      if (retry === 0) continue;
      throw lastErr;
    }
    return content;
  }
  throw lastErr || aiError(`${config.label} API 请求失败。`, 502, 'AI_UPSTREAM_ERROR');
}

async function callGemini(config, { systemPrompt, userText, temperature, maxTokens, fetchImpl }) {
  const base = config.baseUrl.replace(/\/+$/, '');
  const endpoint = `${base}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  let lastErr;
  for (let retry = 0; retry < 2; retry++) {
    let res;
    let rawBody = '';
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\n用户输入（JSON）：\n${userText}` }],
          }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      rawBody = await res.text();
    } catch (err) {
      lastErr = aiError(`AI 服务商连接失败：${sanitizeErrorText(err.message, config.apiKey)}`, 502, 'AI_NETWORK_ERROR');
      if (retry === 0) {
        await sleep(500);
        continue;
      }
      throw lastErr;
    }
    if (!res.ok) {
      const message = sanitizeErrorText(rawBody, config.apiKey).slice(0, 500);
      const upstreamStatus = res.status >= 400 && res.status < 500 && res.status !== 429 ? res.status : 502;
      lastErr = aiError(`${config.label} API 请求失败 (${res.status})：${message}`, upstreamStatus, 'AI_UPSTREAM_ERROR');
      if ((res.status === 429 || res.status >= 500) && retry === 0) {
        await sleep(600);
        continue;
      }
      throw lastErr;
    }
    let data;
    try {
      data = JSON.parse(rawBody);
    } catch {
      lastErr = aiError(`${config.label} 返回了无法解析的响应。`, 502, 'AI_BAD_RESPONSE');
      if (retry === 0) continue;
      throw lastErr;
    }
    const parts = data?.candidates?.[0]?.content?.parts;
    const content = Array.isArray(parts) ? parts.map((part) => part?.text || '').join('') : '';
    if (!content) {
      lastErr = aiError(`${config.label} 返回内容为空。`, 502, 'AI_EMPTY_RESPONSE');
      if (retry === 0) continue;
      throw lastErr;
    }
    return content;
  }
  throw lastErr || aiError(`${config.label} API 请求失败。`, 502, 'AI_UPSTREAM_ERROR');
}

function parseJsonObject(raw) {
  const text = String(raw ?? '').trim();
  const withoutFence = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(withoutFence);
  } catch {
    // Some providers wrap JSON in prose despite json mode. Try the outer object.
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        // Fall through to a friendly error below.
      }
    }
    throw aiError('AI 返回的内容不是合法 JSON，请重试或换一个模型。', 502, 'AI_BAD_JSON');
  }
}

function sanitizeErrorText(text, apiKey) {
  let value = String(text || '');
  if (apiKey) value = value.split(apiKey).join('***');
  return value.replace(/\s+/g, ' ').trim();
}

function aiError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
