import {
  clearAiConfig,
  loadAiConfig,
  saveAiConfig,
} from '../aiConfig.js';

export function createAiSettingsController({ onSaved, onCancel }) {
  let initial = false;
  let providers = [];
  let providerId = '';
  let apiKey = '';
  let model = '';
  let remember = true;
  let errorMessage = '';

  function setContext({ initial: nextInitial = false, providers: nextProviders = [], config = loadAiConfig() } = {}) {
    initial = nextInitial;
    providers = Array.isArray(nextProviders) ? nextProviders : [];
    const existing = config || null;
    const meta = providers.find((item) => item.id === existing?.provider) || providers[0] || null;
    providerId = existing?.provider && providers.some((item) => item.id === existing.provider)
      ? existing.provider
      : (meta?.id || '');
    apiKey = existing?.apiKey || '';
    model = existing?.model || meta?.defaultModel || '';
    remember = existing?.remember !== false;
    errorMessage = '';
  }

  function currentProvider() {
    return providers.find((item) => item.id === providerId) || null;
  }

  function render() {
    const meta = currentProvider();
    return `
      <div class="setup-page">
        <div class="setup-card">
          <div class="setup-head">
            <p class="eyebrow">${initial ? '公网版 · 第一步' : 'AI 设置'}</p>
            <h1>${initial ? '先接入你自己的 AI。' : '切换你的 AI。'}</h1>
            <p class="muted">公网版不共享站长的 AI 额度。你选择服务商并填写自己的 API Key，调用费用由你和服务商结算。</p>
          </div>

          ${providers.length ? `
            <div class="ai-form">
              <div class="ai-field">
                <label class="field-label" for="ai-provider">AI 服务商</label>
                <select id="ai-provider" name="provider">
                  ${providers.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === providerId ? 'selected' : ''}>${escapeHtml(item.label)}</option>`).join('')}
                </select>
                ${meta ? `<p class="field-hint">${escapeHtml(meta.note || '')}</p>` : ''}
              </div>

              ${meta ? `
                <div class="ai-endpoint">
                  <span class="field-label">请求地址（本站后端固定转发）</span>
                  <code>${escapeHtml(meta.baseUrl || '')}</code>
                </div>
              ` : ''}

              <div class="ai-field">
                <label class="field-label" for="ai-key">API Key</label>
                <input id="ai-key" name="apiKey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="粘贴你的 API Key" value="${escapeHtml(apiKey)}" />
                <p class="field-hint">只保存在这个浏览器里；AI 请求时由本站后端临时转发，不会写入服务器数据库或日志。</p>
              </div>

              <div class="ai-field">
                <label class="field-label" for="ai-model">模型 ID</label>
                <input id="ai-model" name="model" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${escapeHtml(meta?.defaultModel || '例如：deepseek-chat')}" value="${escapeHtml(model)}" />
                <p class="field-hint">默认填了这个服务商的常用模型，你可以按官网文档改成自己可用的模型。</p>
              </div>

              <label class="check-row" for="ai-remember">
                <input id="ai-remember" type="checkbox" ${remember ? 'checked' : ''} />
                <span>在这台电脑上记住配置（保存在浏览器本地，退出登录时会清除；公共电脑建议取消，只在本次会话使用）</span>
              </label>

              <div class="inline-error" id="ai-error" role="alert" ${errorMessage ? '' : 'hidden'}>${escapeHtml(errorMessage)}</div>

              <div class="setup-actions">
                <button class="btn btn-primary" id="ai-save" type="button">${initial ? '保存并开始' : '保存'}</button>
                ${initial ? '' : '<button class="btn btn-ghost" id="ai-cancel" type="button">取消</button>'}
                <button class="btn btn-ghost" id="ai-clear" type="button">清除配置</button>
              </div>
              ${initial ? '<p class="field-hint">保存后会进入定级；你可以随时在顶部「AI 设置」里切换服务商或模型。</p>' : ''}
            </div>
          ` : `
            <div class="inline-error" role="alert">无法加载 AI 服务商列表，请刷新页面或检查服务是否正常。</div>
          `}
        </div>
      </div>
    `;
  }

  function bind(root) {
    const providerSelect = root.querySelector('#ai-provider');
    const keyInput = root.querySelector('#ai-key');
    const modelInput = root.querySelector('#ai-model');
    const rememberInput = root.querySelector('#ai-remember');
    const errorEl = root.querySelector('#ai-error');
    const saveButton = root.querySelector('#ai-save');
    const clearButton = root.querySelector('#ai-clear');
    const cancelButton = root.querySelector('#ai-cancel');

    const showError = (message) => {
      errorMessage = message;
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = !message;
      }
    };

    if (providerSelect) {
      providerSelect.addEventListener('change', () => {
        providerId = providerSelect.value;
        const meta = currentProvider();
        model = meta?.defaultModel || '';
        if (modelInput) modelInput.value = model;
        const endpoint = root.querySelector('.ai-endpoint code');
        if (endpoint && meta) endpoint.textContent = meta.baseUrl || '';
        const hint = providerSelect.parentElement?.querySelector('.field-hint');
        if (hint && meta) hint.textContent = meta.note || '';
        // Keep the key in state before any parent re-render.
        apiKey = keyInput?.value || apiKey;
      });
    }
    if (keyInput) keyInput.addEventListener('input', () => { apiKey = keyInput.value; });
    if (modelInput) modelInput.addEventListener('input', () => { model = modelInput.value; });
    if (rememberInput) rememberInput.addEventListener('change', () => { remember = rememberInput.checked; });

    if (saveButton) {
      saveButton.addEventListener('click', () => {
        const cleanedKey = String(keyInput?.value ?? apiKey).trim();
        const cleanedModel = String(modelInput?.value ?? model).trim();
        if (!providerId) {
          showError('请选择 AI 服务商。');
          return;
        }
        if (!cleanedKey) {
          showError('请填写 API Key。');
          if (keyInput) keyInput.focus();
          return;
        }
        if (cleanedModel.length < 2) {
          showError('请填写模型 ID。');
          if (modelInput) modelInput.focus();
          return;
        }
        const config = saveAiConfig(
          { provider: providerId, apiKey: cleanedKey, model: cleanedModel },
          { remember: Boolean(rememberInput?.checked ?? remember) }
        );
        onSaved?.(config);
      });
    }
    if (clearButton) {
      clearButton.addEventListener('click', () => {
        clearAiConfig();
        apiKey = '';
        if (keyInput) keyInput.value = '';
        showError('');
        if (!initial) onSaved?.(null);
      });
    }
    if (cancelButton) cancelButton.addEventListener('click', () => onCancel?.());
  }

  return { render, bind, setContext };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
