import { api } from './api.js';
import { clearAiConfig, loadAiConfig } from './aiConfig.js';
import { setState, showToast, store, subscribe } from './state.js';
import { bindHeaderEvents, renderHeader } from './components/header.js';
import { createOnboardingController } from './components/onboarding.js';
import { createDashboardController } from './components/dashboard.js';
import { createReaderController } from './components/reader.js';
import { createVocabVaultController } from './components/vocabVault.js';
import { createAuthController } from './components/auth.js';
import { createConsentController } from './components/privacy.js';
import { createAiSettingsController } from './components/aiSettings.js';

const rootEl = document.getElementById('app');
let privacyReturnView = 'dashboard';
let aiReturnView = 'dashboard';

function isPublicMode() {
  return Boolean(store.health?.authRequired || store.health?.publicMode);
}

function needsConsent() {
  return isPublicMode() && store.auth?.authenticated && !store.auth?.consent?.accepted;
}

function needsAiSetup() {
  return isPublicMode() && store.auth?.authenticated && store.auth?.consent?.accepted && !loadAiConfig();
}

async function refreshDashboard() {
  const [health, dashboard] = await Promise.all([api.health(), api.dashboard()]);
  setState({ health, dashboard });
  return dashboard;
}

async function continueAfterAuth() {
  const dashboard = await refreshDashboard();
  if (!dashboard.profile?.onboarded) {
    await onboardingCtrl.ensureQuizLoaded();
    setState({ view: 'onboarding' });
  } else {
    setState({ view: 'dashboard' });
  }
}

function showConsentGate() {
  const version = store.auth?.privacyVersion || store.health?.privacyVersion || '';
  consentCtrl.setMode({
    firstRun: true,
    consent: store.auth?.consent,
    privacyVersion: version,
  });
  setState({ view: 'privacy-consent' });
}

function openPrivacySettings() {
  if (!store.auth?.authenticated) {
    setState({ view: 'auth' });
    return;
  }
  privacyReturnView = ['dashboard', 'reader', 'vocab', 'onboarding'].includes(store.view)
    ? store.view
    : 'dashboard';
  consentCtrl.setMode({
    firstRun: false,
    consent: store.auth.consent,
    privacyVersion: store.auth.privacyVersion || store.health?.privacyVersion || '',
  });
  setState({ view: 'privacy' });
}

function openAiSettings({ initial = false } = {}) {
  if (!initial && store.view !== 'ai-settings') {
    aiReturnView = ['dashboard', 'reader', 'vocab', 'onboarding'].includes(store.view)
      ? store.view
      : 'dashboard';
  }
  const config = loadAiConfig();
  aiSettingsCtrl.setContext({
    initial,
    providers: store.health?.aiProviders || [],
    config,
  });
  setState({ view: 'ai-settings', aiConfig: config, aiSetupRequired: initial });
}

async function handleAuthSuccess(result) {
  setState({ auth: result, aiConfig: loadAiConfig(), view: 'loading' });
  if (!result.consent?.accepted) {
    showConsentGate();
    return;
  }
  if (isPublicMode() && !loadAiConfig()) {
    openAiSettings({ initial: true });
    return;
  }
  await continueAfterAuth();
}

async function handleConsentAccepted(consent, { firstRun } = {}) {
  setState({ auth: { ...(store.auth || {}), consent }, view: 'loading' });
  showToast('隐私设置已保存');
  if (!loadAiConfig()) {
    openAiSettings({ initial: true });
    return;
  }
  if (firstRun) {
    await continueAfterAuth();
  } else {
    await navigate(privacyReturnView || 'dashboard');
  }
}

async function handleAiSaved(config) {
  const wasRequired = store.aiSetupRequired;
  setState({ aiConfig: config, aiSetupRequired: false });
  if (config) showToast('AI 设置已保存');
  if (!config) {
    if (!wasRequired) await navigate(aiReturnView || 'dashboard');
    return;
  }
  if (wasRequired) {
    await continueAfterAuth();
  } else {
    await navigate(aiReturnView || 'dashboard');
  }
}

async function handleAiCancel() {
  if (store.aiSetupRequired) return;
  await navigate(aiReturnView || 'dashboard');
}

async function handleLogout() {
  try {
    await api.logout();
  } catch {
    // Even if the session already expired, clear the local browser state below.
  }
  clearAiConfig();
  authCtrl.reset();
  setState({
    auth: null,
    aiConfig: null,
    aiSetupRequired: false,
    dashboard: null,
    currentArticle: null,
    view: 'auth',
  });
  showToast('已退出登录');
}

async function navigate(targetView) {
  if (targetView === 'ai-settings') {
    openAiSettings({ initial: Boolean(store.aiSetupRequired) });
    return;
  }
  if (targetView === 'privacy') {
    openPrivacySettings();
    return;
  }
  if (isPublicMode()) {
    if (!store.auth?.authenticated) {
      setState({ view: 'auth' });
      return;
    }
    if (needsConsent()) {
      showConsentGate();
      return;
    }
    if (needsAiSetup()) {
      openAiSettings({ initial: true });
      return;
    }
  }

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

const authCtrl = createAuthController({ onSuccess: handleAuthSuccess });
const consentCtrl = createConsentController({
  onAccepted: handleConsentAccepted,
  onLogout: handleLogout,
  onCancel: () => navigate(privacyReturnView || 'dashboard'),
});
const aiSettingsCtrl = createAiSettingsController({
  onSaved: handleAiSaved,
  onCancel: handleAiCancel,
});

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
  if (store.view === 'auth') {
    rootEl.innerHTML = authCtrl.render();
    authCtrl.bind(rootEl, renderApp);
    return;
  }
  if (store.view === 'privacy-consent') {
    rootEl.innerHTML = consentCtrl.render();
    consentCtrl.bind(rootEl);
    return;
  }

  let bodyHtml = '';
  if (store.view === 'onboarding') bodyHtml = onboardingCtrl.render();
  else if (store.view === 'dashboard') bodyHtml = dashboardCtrl.render(store.dashboard);
  else if (store.view === 'reader') bodyHtml = readerCtrl.render(store.currentArticle);
  else if (store.view === 'vocab') bodyHtml = vocabCtrl.render();
  else if (store.view === 'privacy') bodyHtml = consentCtrl.render();
  else if (store.view === 'ai-settings') bodyHtml = aiSettingsCtrl.render();

  rootEl.innerHTML = `${renderHeader()}<main id="main-content">${bodyHtml}</main>`;
  bindHeaderEvents(rootEl, navigate, { onLogout: handleLogout });

  if (store.view === 'onboarding') onboardingCtrl.bind(rootEl, renderApp);
  else if (store.view === 'dashboard') dashboardCtrl.bind(rootEl, renderApp);
  else if (store.view === 'reader') readerCtrl.bind(rootEl, store.currentArticle, renderApp);
  else if (store.view === 'vocab') vocabCtrl.bind(rootEl, renderApp);
  else if (store.view === 'privacy') consentCtrl.bind(rootEl);
  else if (store.view === 'ai-settings') aiSettingsCtrl.bind(rootEl);
}

subscribe(renderApp);

window.addEventListener('keydown', (e) => {
  if (store.view === 'vocab') {
    vocabCtrl.handleKeydown(e);
  }
});

window.addEventListener('deutsch-auth-required', () => {
  if (!isPublicMode() || store.view === 'auth') return;
  authCtrl.reset();
  setState({
    auth: { authenticated: false, authRequired: true },
    dashboard: null,
    currentArticle: null,
    view: 'auth',
  });
  showToast('登录已失效，请重新登录。', true);
});

(async function boot() {
  try {
    const health = await api.health();
    setState({ health });
    if (health.authRequired) {
      const me = await api.authMe();
      setState({ auth: me, aiConfig: loadAiConfig() });
      if (!me.authenticated) {
        setState({ view: 'auth' });
        return;
      }
      if (!me.consent?.accepted) {
        showConsentGate();
        return;
      }
      if (!loadAiConfig()) {
        openAiSettings({ initial: true });
        return;
      }
      await continueAfterAuth();
      return;
    }

    const dashboard = await refreshDashboard();
    if (!dashboard.profile?.onboarded) {
      await onboardingCtrl.ensureQuizLoaded();
      setState({ view: 'onboarding' });
    } else {
      setState({ view: 'dashboard' });
    }
  } catch (err) {
    showToast(`启动失败: ${err.message}`, true);
    rootEl.innerHTML = `<div class="container"><div class="card">服务连接失败：${escapeHtml(err.message)}</div></div>`;
  }
})();

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
