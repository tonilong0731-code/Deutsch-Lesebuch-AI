import { getAiRequestHeaders } from './aiConfig.js';

async function request(path, options = {}) {
  const { ai = false, headers, ...rest } = options;
  const finalHeaders = {
    'Content-Type': 'application/json',
    ...(headers || {}),
    ...(ai ? getAiRequestHeaders() : {}),
  };

  let res;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...rest,
      headers: finalHeaders,
    });
  } catch {
    throw new Error('网络连接失败，请稍后重试。');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.authRequired && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('deutsch-auth-required'));
    }
    const err = new Error(data.error || `请求失败 (${res.status})`);
    err.code = data.code || 'REQUEST_FAILED';
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  authMe: () => request('/api/auth/me'),
  register: (body) => request('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  logout: () => request('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) }),
  submitConsent: (body) => request('/api/privacy/consent', { method: 'POST', body: JSON.stringify(body) }),

  dashboard: () => request('/api/dashboard'),
  updateProfile: (body) => request('/api/profile', { method: 'PUT', body: JSON.stringify(body) }),

  onboardingQuiz: () => request('/api/onboarding/quiz'),
  onboardingCalibration: (body) => request('/api/onboarding/calibration', { method: 'POST', body: JSON.stringify(body), ai: true }),
  onboardingComplete: (body) => request('/api/onboarding/complete', { method: 'POST', body: JSON.stringify(body), ai: true }),

  generateArticle: (body) => request('/api/articles/generate', { method: 'POST', body: JSON.stringify(body), ai: true }),
  importArticle: (body) => request('/api/articles/import', { method: 'POST', body: JSON.stringify(body) }),
  importKlexikon: (key, withExercises = true) =>
    request('/api/articles/import-klexikon', {
      method: 'POST',
      body: JSON.stringify({ key, with_exercises: withExercises }),
      ai: withExercises,
    }),
  generateExercises: (id) => request(`/api/articles/${id}/generate-exercises`, { method: 'POST', body: JSON.stringify({}), ai: true }),
  getKlexikonCatalog: () => request('/api/klexikon/catalog'),
  getArticle: (id) => request(`/api/articles/${id}`),
  deleteArticle: (id) => request(`/api/articles/${id}`, { method: 'DELETE' }),
  completeArticle: (id, body) => request(`/api/articles/${id}/complete`, { method: 'POST', body: JSON.stringify(body) }),

  inspectWord: (body) => request('/api/reader/inspect', { method: 'POST', body: JSON.stringify(body), ai: true }),
  getPronunciation: (term) => request(`/api/pronunciation?term=${encodeURIComponent(term)}`),
  saveChunk: (body) => request('/api/reader/chunk', { method: 'POST', body: JSON.stringify(body) }),
  gradeSentence: (body) => request('/api/reader/sentence-practice', { method: 'POST', body: JSON.stringify(body), ai: true }),
  gradeTranslation: (body) => request('/api/reader/translation-practice', { method: 'POST', body: JSON.stringify(body), ai: true }),

  listVocab: (filter = 'all', q = '') =>
    request(`/api/vocab?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(q)}`),
  getVocabDetail: (lemmaId) => request(`/api/vocab/${encodeURIComponent(lemmaId)}`),
  reviewVocab: (body) => request('/api/vocab/review', { method: 'POST', body: JSON.stringify(body) }),
  toggleStubborn: (lemmaId) =>
    request(`/api/vocab/${encodeURIComponent(lemmaId)}/toggle-stubborn`, { method: 'POST' }),
};
