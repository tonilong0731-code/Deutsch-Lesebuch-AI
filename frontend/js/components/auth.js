import { api } from '../api.js';

export function createAuthController({ onSuccess }) {
  let mode = 'login';
  let errorMessage = '';

  function render() {
    const isRegister = mode === 'register';
    return `
      <div class="auth-page">
        <div class="auth-shell">
          <section class="auth-aside" aria-label="产品介绍">
            <div class="auth-brand">
              <span class="brand-mark">DE</span>
              <span>Deutsch Lesebuch AI</span>
            </div>
            <h1>在语境里，<br><em>真正读会</em>德语。</h1>
            <p class="auth-lead">读分级德语文章，点击生词听真人读音，再让 FSRS 在合适的时间把词带回来。</p>
            <ul class="auth-points">
              <li>按你的水平生成德语阅读与练习</li>
              <li>Klexikon 真实百科原文，按主题挑选</li>
              <li>阅读理解、冠词搭配与两句翻译</li>
              <li>使用你自己的 AI API Key，本站不保存密钥</li>
            </ul>
            <a class="auth-privacy-link" href="/privacy.html" target="_blank" rel="noopener">隐私与数据收集说明</a>
          </section>

          <section class="auth-card" aria-label="账号">
            <div class="auth-tabs" role="tablist" aria-label="登录或注册">
              <button type="button" class="auth-tab ${!isRegister ? 'active' : ''}" role="tab" aria-selected="${!isRegister}" data-auth-mode="login">登录</button>
              <button type="button" class="auth-tab ${isRegister ? 'active' : ''}" role="tab" aria-selected="${isRegister}" data-auth-mode="register">注册</button>
            </div>
            <h2>${isRegister ? '创建你的学习空间' : '继续你的学习'}</h2>
            <p class="muted">${isRegister ? '只需要邮箱和密码。你的 AI Key 不会发送到这里。' : '登录后继续使用你的个人词库和阅读记录。'}</p>
            <form id="auth-form" class="auth-form" novalidate>
              <div class="auth-field">
                <label class="field-label" for="auth-email">邮箱</label>
                <input id="auth-email" name="email" type="email" autocomplete="email" inputmode="email" required placeholder="you@example.com" />
              </div>
              <div class="auth-field">
                <label class="field-label" for="auth-password">密码</label>
                <input id="auth-password" name="password" type="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" required minlength="8" maxlength="128" placeholder="${isRegister ? '至少 8 个字符' : '输入密码'}" />
                ${isRegister ? '<p class="field-hint">至少 8 个字符。请使用只有你知道的密码。</p>' : ''}
              </div>
              <div class="inline-error" id="auth-error" role="alert" ${errorMessage ? '' : 'hidden'}>${escapeHtml(errorMessage)}</div>
              <button class="btn btn-primary auth-submit" id="auth-submit" type="submit">${isRegister ? '注册并开始' : '登录'}</button>
            </form>
            <div class="auth-foot">
              <a href="/privacy.html" target="_blank" rel="noopener">隐私与数据说明</a>
              <span>AI 调用费用由你与服务商结算</span>
            </div>
          </section>
        </div>
      </div>
    `;
  }

  function bind(root, rerender) {
    root.querySelectorAll('[data-auth-mode]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const next = tab.getAttribute('data-auth-mode');
        if (next && next !== mode) {
          mode = next;
          errorMessage = '';
          rerender();
        }
      });
    });
    const form = root.querySelector('#auth-form');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const email = form.querySelector('#auth-email')?.value.trim() || '';
      const password = form.querySelector('#auth-password')?.value || '';
      const button = form.querySelector('#auth-submit');
      const errorEl = root.querySelector('#auth-error');
      errorMessage = '';
      if (!email || !email.includes('@')) {
        errorMessage = '请输入有效的邮箱地址。';
        if (errorEl) {
          errorEl.textContent = errorMessage;
          errorEl.hidden = false;
        }
        return;
      }
      if (password.length < 8) {
        errorMessage = '密码至少需要 8 个字符。';
        if (errorEl) {
          errorEl.textContent = errorMessage;
          errorEl.hidden = false;
        }
        return;
      }
      if (button) {
        button.disabled = true;
        button.textContent = mode === 'register' ? '正在创建…' : '正在登录…';
      }
      if (errorEl) errorEl.hidden = true;
      try {
        const result = mode === 'register'
          ? await api.register({ email, password })
          : await api.login({ email, password });
        await onSuccess(result);
      } catch (err) {
        errorMessage = err.message || '操作失败，请稍后重试。';
        if (errorEl) {
          errorEl.textContent = errorMessage;
          errorEl.hidden = false;
        }
        if (button) {
          button.disabled = false;
          button.textContent = mode === 'register' ? '注册并开始' : '登录';
        }
      }
    });
  }

  function reset() {
    mode = 'login';
    errorMessage = '';
  }

  return { render, bind, reset };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
