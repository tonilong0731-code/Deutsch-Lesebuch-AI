import { api } from '../api.js';

export function createConsentController({ onAccepted, onLogout, onCancel }) {
  let firstRun = true;
  let consent = null;
  let privacyVersion = '';
  let errorMessage = '';

  function setMode({ firstRun: nextFirstRun = true, consent: nextConsent = null, privacyVersion: nextVersion = '' } = {}) {
    firstRun = nextFirstRun;
    consent = nextConsent;
    privacyVersion = nextVersion;
    errorMessage = '';
  }

  function render() {
    const analyticsChecked = Boolean(consent?.analytics_opt_in);
    return `
      <div class="consent-page">
        <div class="consent-card">
          <div class="auth-brand consent-brand">
            <span class="brand-mark">DE</span>
            <span>Deutsch Lesebuch AI</span>
          </div>
          <p class="eyebrow">${firstRun ? '开始之前' : '隐私设置'}</p>
          <h1>${firstRun ? '先说清楚我们收集什么。' : '你可以随时改变主意。'}</h1>
          <p class="consent-lead">学习记录用于让你自己的复习进度正常工作；去标识化学习统计用于判断哪些内容和题型更有帮助。本站不保存你的 AI API Key；你在造句、翻译中写的原文只会发送给你选择的 AI 服务商完成批改，不会进入本站的学习记录或去标识化统计。</p>

          <div class="consent-grid">
            <section class="consent-section">
              <h2>为学习功能保存</h2>
              <ul class="consent-list">
                <li>账号邮箱和加密后的密码（用于登录）</li>
                <li>你的等级、词库、FSRS 复习状态和学习偏好</li>
                <li>你生成或导入的文章、练习记录与学习历史</li>
                <li>运行所需的错误码、耗时等技术诊断信息</li>
              </ul>
              <p class="field-hint">这些数据保存在服务器上，只有你能访问，用于继续你的学习进度。</p>
            </section>
            <section class="consent-section">
              <h2>不会保存或用于统计</h2>
              <ul class="consent-list">
                <li>你的 AI API Key（只保存在你的浏览器里，请求时临时转发）</li>
                <li>你在造句、翻译中输入的自由文本（只转发给 AI 批改，本站不落库）</li>
                <li>完整的 AI prompt 与响应正文不会进入去标识化学习统计</li>
                <li>姓名、手机号、精准定位或第三方广告追踪</li>
              </ul>
            </section>
          </div>

          <div class="consent-optional">
            <label class="check-row" for="consent-analytics">
              <input id="consent-analytics" type="checkbox" ${analyticsChecked ? 'checked' : ''} />
              <span>
                <strong>去标识化学习统计（可选）</strong>
                <span class="muted">同意后，我们会记录粗粒度等级、领域/体裁、题型对错、耗时、点查的词典词元和所用 AI 服务商/模型，用于内容改进与我的学习数据分析。不包含你输入的自由文本。</span>
              </span>
            </label>
          </div>

          <div class="inline-error" id="consent-error" role="alert" ${errorMessage ? '' : 'hidden'}>${escapeHtml(errorMessage)}</div>

          ${firstRun ? `<label class="check-row" for="consent-read">
            <input id="consent-read" type="checkbox" />
            <span>我已阅读并同意 <a href="/privacy.html" target="_blank" rel="noopener">《隐私与数据收集说明》</a>，并了解为运行学习功能必须保存上述学习数据。</span>
          </label>` : ''}

          <div class="consent-actions">
            <button class="btn btn-primary" id="consent-submit" type="button">${firstRun ? '同意并继续' : '保存隐私设置'}</button>
            ${firstRun
              ? `<button class="btn btn-ghost" id="consent-logout" type="button">退出登录</button>`
              : `<button class="btn btn-ghost" id="consent-cancel" type="button">返回</button>`}
            <a class="consent-notice-link" href="/privacy.html" target="_blank" rel="noopener">查看完整说明</a>
          </div>
        </div>
      </div>
    `;
  }

  function bind(root) {
    const submit = root.querySelector('#consent-submit');
    const errorEl = root.querySelector('#consent-error');
    if (submit) {
      submit.addEventListener('click', async () => {
        const analytics = Boolean(root.querySelector('#consent-analytics')?.checked);
        const read = root.querySelector('#consent-read');
        if (firstRun && read && !read.checked) {
          errorMessage = '请先阅读并勾选同意隐私与数据说明。';
          if (errorEl) {
            errorEl.textContent = errorMessage;
            errorEl.hidden = false;
          }
          return;
        }
        errorMessage = '';
        if (errorEl) errorEl.hidden = true;
        submit.disabled = true;
        submit.textContent = '正在保存…';
        try {
          const result = await api.submitConsent({
            accepted: true,
            analytics_opt_in: analytics,
            privacy_version: privacyVersion,
          });
          await onAccepted(result.consent, { firstRun });
        } catch (err) {
          errorMessage = err.message || '保存失败，请稍后重试。';
          if (errorEl) {
            errorEl.textContent = errorMessage;
            errorEl.hidden = false;
          }
          submit.disabled = false;
          submit.textContent = firstRun ? '同意并继续' : '保存隐私设置';
        }
      });
    }
    const logout = root.querySelector('#consent-logout');
    if (logout) logout.addEventListener('click', () => onLogout?.());
    const cancel = root.querySelector('#consent-cancel');
    if (cancel) cancel.addEventListener('click', () => onCancel?.());
  }

  return { render, bind, setMode };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
