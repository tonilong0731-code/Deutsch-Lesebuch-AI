import { escapeHtml, store } from '../state.js';

export function renderHeader() {
  const profile = store.dashboard?.profile;
  const dueCount = store.dashboard?.stats?.due_count ?? 0;
  const publicMode = Boolean(store.health?.authRequired);
  const aiConfig = store.aiConfig;
  const providerLabel = store.health?.aiProviders?.find((item) => item.id === aiConfig?.provider)?.label
    || aiConfig?.provider
    || '';
  const aiReady = publicMode ? Boolean(aiConfig?.apiKey) : store.health?.apiKeyConfigured;
  const userEmail = store.auth?.user?.email || '';
  const showNav = ['dashboard', 'reader', 'vocab', 'onboarding'].includes(store.view) && Boolean(store.dashboard);

  return `
    <header class="app-header">
      <div class="header-inner">
        <div class="brand" data-nav="${showNav ? 'dashboard' : ''}" role="${showNav ? 'button' : 'presentation'}" tabindex="${showNav ? '0' : '-1'}">
          <span class="brand-mark">DE</span>
          <span>Deutsch Lesebuch AI</span>
        </div>

        ${showNav ? `
          <nav class="nav-tabs" aria-label="主导航">
            <button class="nav-btn ${store.view === 'dashboard' ? 'active' : ''}" data-nav="dashboard">今日学习台</button>
            ${store.currentArticle ? `<button class="nav-btn ${store.view === 'reader' ? 'active' : ''}" data-nav="reader">当前阅读</button>` : ''}
            <button class="nav-btn ${store.view === 'vocab' ? 'active' : ''}" data-nav="vocab">词库与曲线 (${dueCount})</button>
            <button class="nav-btn ${store.view === 'onboarding' ? 'active' : ''}" data-nav="onboarding">重新定级</button>
          </nav>
        ` : '<div class="nav-tabs"></div>'}

        <div class="header-status">
          ${profile && showNav ? `<span class="cefr-pill">${escapeHtml(profile.cefr_label)} · ${profile.cefr_score}</span>` : ''}
          ${publicMode ? `
            <span class="api-dot ${aiReady ? '' : 'missing'}" title="${aiReady ? `当前 AI：${escapeHtml(providerLabel || '已配置')}` : '还没有配置自己的 AI'}">
              ${aiReady ? escapeHtml(providerLabel || 'AI 已配置') : '未配置 AI'}
            </span>
            ${userEmail ? `<span class="user-email" title="${escapeHtml(userEmail)}">${escapeHtml(userEmail)}</span>` : ''}
            <button type="button" class="btn btn-sm btn-ghost header-action" data-nav="privacy">隐私</button>
            <button type="button" class="btn btn-sm header-action" data-nav="ai-settings">AI 设置</button>
            <button type="button" class="btn btn-sm btn-ghost header-action" id="btn-logout">退出</button>
          ` : `
            <span class="api-dot ${aiReady ? '' : 'missing'}" title="${aiReady ? 'DeepSeek API Key 已就绪' : '未检测到 API.txt 密钥'}">
              ${aiReady ? 'DeepSeek 已连接' : '未配置 API'}
            </span>
          `}
        </div>
      </div>
    </header>
  `;
}

export function bindHeaderEvents(root, onNavigate, { onLogout } = {}) {
  root.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.getAttribute('data-nav');
      if (target) onNavigate(target);
    });
    if (el.getAttribute('role') === 'button') {
      el.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          const target = el.getAttribute('data-nav');
          if (target) onNavigate(target);
        }
      });
    }
  });
  const logout = root.querySelector('#btn-logout');
  if (logout) logout.addEventListener('click', () => onLogout?.());
}
