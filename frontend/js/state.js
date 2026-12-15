export const store = {
  view: 'loading', // 'onboarding' | 'dashboard' | 'reader' | 'vocab'
  health: { ok: true, apiKeyConfigured: false, authRequired: false },
  auth: null,
  aiConfig: null,
  aiSetupRequired: false,
  dashboard: null,
  currentArticle: null,
  listeners: new Set(),
};

export function subscribe(fn) {
  store.listeners.add(fn);
  return () => store.listeners.delete(fn);
}

export function setState(patch) {
  Object.assign(store, patch);
  for (const fn of store.listeners) fn(store);
}

export function showToast(message, isError = false) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${isError ? 'error' : ''}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

export function genderBadgeHtml(pos, gender) {
  if (pos === 'Chunk') return `<span class="gender-badge gender-chunk">词块</span>`;
  if (pos === 'N' && gender) {
    return `<span class="gender-badge gender-${gender}">${gender}</span>`;
  }
  const map = { V: '动词', Adj: '形容词', Adv: '副词', Prep: '介词', Conj: '连词', Pron: '代词' };
  return `<span class="gender-badge gender-other">${map[pos] || pos || '词'}</span>`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
