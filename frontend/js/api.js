async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  dashboard: () => request('/api/dashboard'),
  updateProfile: (body) => request('/api/profile', { method: 'PUT', body: JSON.stringify(body) }),

  onboardingQuiz: () => request('/api/onboarding/quiz'),
  onboardingCalibration: (body) => request('/api/onboarding/calibration', { method: 'POST', body: JSON.stringify(body) }),
  onboardingComplete: (body) => request('/api/onboarding/complete', { method: 'POST', body: JSON.stringify(body) }),

  generateArticle: (body) => request('/api/articles/generate', { method: 'POST', body: JSON.stringify(body) }),
  importArticle: (body) => request('/api/articles/import', { method: 'POST', body: JSON.stringify(body) }),
  importKlexikon: (key, withExercises = true) =>
    request('/api/articles/import-klexikon', { method: 'POST', body: JSON.stringify({ key, with_exercises: withExercises }) }),
  generateExercises: (id) => request(`/api/articles/${id}/generate-exercises`, { method: 'POST', body: JSON.stringify({}) }),
  getKlexikonCatalog: () => request('/api/klexikon/catalog'),
  getArticle: (id) => request(`/api/articles/${id}`),
  deleteArticle: (id) => request(`/api/articles/${id}`, { method: 'DELETE' }),
  completeArticle: (id, body) => request(`/api/articles/${id}/complete`, { method: 'POST', body: JSON.stringify(body) }),

  inspectWord: (body) => request('/api/reader/inspect', { method: 'POST', body: JSON.stringify(body) }),
  getPronunciation: (term) => request(`/api/pronunciation?term=${encodeURIComponent(term)}`),
  saveChunk: (body) => request('/api/reader/chunk', { method: 'POST', body: JSON.stringify(body) }),
  gradeSentence: (body) => request('/api/reader/sentence-practice', { method: 'POST', body: JSON.stringify(body) }),
  gradeTranslation: (body) => request('/api/reader/translation-practice', { method: 'POST', body: JSON.stringify(body) }),

  listVocab: (filter = 'all', q = '') =>
    request(`/api/vocab?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(q)}`),
  getVocabDetail: (lemmaId) => request(`/api/vocab/${encodeURIComponent(lemmaId)}`),
  reviewVocab: (body) => request('/api/vocab/review', { method: 'POST', body: JSON.stringify(body) }),
  toggleStubborn: (lemmaId) =>
    request(`/api/vocab/${encodeURIComponent(lemmaId)}/toggle-stubborn`, { method: 'POST' }),
};
