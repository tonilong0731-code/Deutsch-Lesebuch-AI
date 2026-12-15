const STORAGE_KEY = 'deutsch_ai_config_v1';
let memoryConfig = null;

function browserStorage(kind) {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadAiConfig() {
  if (isAiConfigComplete(memoryConfig)) return memoryConfig;
  for (const kind of ['local', 'session']) {
    const storage = browserStorage(kind);
    if (!storage) continue;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (isAiConfigComplete(parsed)) {
        memoryConfig = parsed;
        return parsed;
      }
    } catch {
      // Ignore malformed storage and let the user reconfigure.
    }
  }
  return null;
}

export function saveAiConfig(config, { remember = true } = {}) {
  const clean = {
    provider: String(config?.provider || '').trim(),
    apiKey: String(config?.apiKey || '').trim(),
    model: String(config?.model || '').trim(),
    remember: Boolean(remember),
  };
  clearAiConfig();
  memoryConfig = clean;
  const storage = browserStorage(remember ? 'local' : 'session');
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // The in-memory copy still lets the current tab use the config.
    }
  }
  return clean;
}

export function clearAiConfig() {
  memoryConfig = null;
  for (const kind of ['local', 'session']) {
    const storage = browserStorage(kind);
    if (!storage) continue;
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors; the in-memory state will still be cleared by callers.
    }
  }
}

export function isAiConfigComplete(config) {
  return Boolean(
    config
    && typeof config.provider === 'string' && config.provider.trim()
    && typeof config.apiKey === 'string' && config.apiKey.trim()
    && typeof config.model === 'string' && config.model.trim()
  );
}

export function getAiRequestHeaders() {
  const config = loadAiConfig();
  if (!isAiConfigComplete(config)) return {};
  return {
    'X-AI-Provider': config.provider,
    'X-AI-API-Key': config.apiKey,
    'X-AI-Model': config.model,
  };
}
