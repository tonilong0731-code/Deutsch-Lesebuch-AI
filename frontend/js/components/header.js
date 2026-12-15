import { escapeHtml, setState, store } from '../state.js';

export function renderHeader(onNavigate) {
  const profile = store.dashboard?.profile;
  const dueCount = store.dashboard?.stats?.due_count ?? 0;
  const apiOk = store.health?.apiKeyConfigured;

  return `
    <header class="app-header">
      <div class="header-inner">
        <div class="brand" data-nav="dashboard">
          <span class="brand-mark">DE</span>
          <span>Deutsch Lesebuch AI</span>
        </div>

        <nav class="nav-tabs">
          <button class="nav-btn ${store.view === 'dashboard' ? 'active' : ''}" data-nav="dashboard">今日学习台</button>
          ${store.currentArticle ? `<button class="nav-btn ${store.view === 'reader' ? 'active' : ''}" data-nav="reader">当前阅读</button>` : ''}
          <button class="nav-btn ${store.view === 'vocab' ? 'active' : ''}" data-nav="vocab">词库与曲线 (${dueCount})</button>
          <button class="nav-btn ${store.view === 'onboarding' ? 'active' : ''}" data-nav="onboarding">重新定级</button>
        </nav>

        <div class="header-status">
          ${profile ? `<span class="cefr-pill">${escapeHtml(profile.cefr_label)} · ${profile.cefr_score}</span>` : ''}
          <span class="api-dot ${apiOk ? '' : 'missing'}" title="${apiOk ? 'DeepSeek API Key 已就绪' : '未检测到 API.txt 密钥'}">
            ${apiOk ? 'DeepSeek 已连接' : '未配置 API'}
          </span>
        </div>
      </div>
    </header>
  `;
}

export function bindHeaderEvents(root, onNavigate) {
  root.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.getAttribute('data-nav');
      if (target) onNavigate(target);
    });
  });
}
