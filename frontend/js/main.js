import { api } from './api.js';
import { setState, showToast, store, subscribe } from './state.js';
import { bindHeaderEvents, renderHeader } from './components/header.js';
import { createOnboardingController } from './components/onboarding.js';
import { createDashboardController } from './components/dashboard.js';
import { createReaderController } from './components/reader.js';
import { createVocabVaultController } from './components/vocabVault.js';

const rootEl = document.getElementById('app');

async function refreshDashboard() {
  const [health, dashboard] = await Promise.all([api.health(), api.dashboard()]);
  setState({ health, dashboard });
  return dashboard;
}

async function navigate(targetView) {
  if (targetView === 'onboarding') {
    await onboardingCtrl.ensureQuizLoaded();
    setState({ view: 'onboarding' });
    return;
  }
  if (targetView === 'vocab') {
    await vocabCtrl.load();
    setState({ view: 'vocab' });
    return;
  }
  if (targetView === 'reader' && store.currentArticle) {
    setState({ view: 'reader' });
    return;
  }
  await refreshDashboard();
  setState({ view: 'dashboard' });
}

const onboardingCtrl = createOnboardingController(async () => {
  await refreshDashboard();
  setState({ view: 'dashboard' });
});

const dashboardCtrl = createDashboardController({
  onOpenArticle: (article) => {
    setState({ currentArticle: article, view: 'reader' });
  },
  onRefresh: refreshDashboard,
});

const readerCtrl = createReaderController({
  onBack: async () => {
    await refreshDashboard();
    setState({ view: 'dashboard' });
  },
  onRefreshDashboard: refreshDashboard,
});

const vocabCtrl = createVocabVaultController({
  onRefreshDashboard: refreshDashboard,
});

function renderApp() {
  if (store.view === 'loading') {
    rootEl.innerHTML = `<div class="container"><div class="card">正在初始化 Deutsch Lesebuch AI...</div></div>`;
    return;
  }

  let bodyHtml = '';
  if (store.view === 'onboarding') bodyHtml = onboardingCtrl.render();
  else if (store.view === 'dashboard') bodyHtml = dashboardCtrl.render(store.dashboard);
  else if (store.view === 'reader') bodyHtml = readerCtrl.render(store.currentArticle);
  else if (store.view === 'vocab') bodyHtml = vocabCtrl.render();

  rootEl.innerHTML = `${renderHeader(navigate)}<main id="main-content">${bodyHtml}</main>`;
  bindHeaderEvents(rootEl, navigate);

  if (store.view === 'onboarding') onboardingCtrl.bind(rootEl, renderApp);
  else if (store.view === 'dashboard') dashboardCtrl.bind(rootEl, renderApp);
  else if (store.view === 'reader') readerCtrl.bind(rootEl, store.currentArticle, renderApp);
  else if (store.view === 'vocab') vocabCtrl.bind(rootEl, renderApp);
}

subscribe(renderApp);

window.addEventListener('keydown', (e) => {
  if (store.view === 'vocab') {
    vocabCtrl.handleKeydown(e);
  }
});

(async function boot() {
  try {
    const dashboard = await refreshDashboard();
    if (!dashboard.profile?.onboarded) {
      await onboardingCtrl.ensureQuizLoaded();
      setState({ view: 'onboarding' });
    } else {
      setState({ view: 'dashboard' });
    }
  } catch (err) {
    showToast(`启动失败: ${err.message}`, true);
    rootEl.innerHTML = `<div class="container"><div class="card">服务连接失败：${err.message}</div></div>`;
  }
})();
