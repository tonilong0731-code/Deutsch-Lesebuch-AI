import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createAuthStore, PRIVACY_VERSION } from '../src/public/authStore.js';
import { createPublicHandler } from '../src/public/publicServer.js';
import { createAiProxy } from '../src/public/aiProxy.js';

async function startPublicServer({ audioFetchImpl, aiProxy } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deutsch-public-test-'));
  const usersDir = path.join(tmpDir, 'users');
  const authStore = createAuthStore(':memory:');
  const handler = createPublicHandler({
    authDbPath: path.join(tmpDir, 'auth.db'),
    usersDir,
    frontendDir: path.resolve('frontend'),
    authStore,
    audioFetchImpl,
    aiProxy,
  });
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl,
    authStore,
    handler,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      handler.close?.();
      authStore.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function call(baseUrl, pathname, { method = 'GET', body = null, cookie = '', headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  const setCookie = res.headers.getSetCookie?.()?.[0] || res.headers.get('set-cookie') || '';
  return { status: res.status, data, setCookie, cookie: setCookie.split(';')[0] };
}

async function register(baseUrl, email, password = 'password123') {
  const result = await call(baseUrl, '/api/auth/register', { method: 'POST', body: { email, password } });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.match(result.setCookie, /HttpOnly/);
  assert.match(result.setCookie, /SameSite=Lax/);
  return result.cookie;
}

test('public server enforces auth, consent, analytics opt-in and per-account data isolation', async () => {
  const server = await startPublicServer();
  try {
    const health = await call(server.baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.publicMode, true);
    assert.equal(health.data.authRequired, true);
    assert.equal(health.data.privacyVersion, PRIVACY_VERSION);
    assert.ok(health.data.aiProviders.length >= 8);

    assert.equal((await call(server.baseUrl, '/api/dashboard')).status, 401);
    const guest = await call(server.baseUrl, '/api/auth/me');
    assert.equal(guest.data.authenticated, false);

    const aliceCookie = await register(server.baseUrl, 'Alice@Example.com');
    const me = await call(server.baseUrl, '/api/auth/me', { cookie: aliceCookie });
    assert.equal(me.data.authenticated, true);
    assert.equal(me.data.user.email, 'alice@example.com');
    assert.equal(me.data.consent.accepted, false);

    const beforeConsent = await call(server.baseUrl, '/api/dashboard', { cookie: aliceCookie });
    assert.equal(beforeConsent.status, 403);
    assert.equal(beforeConsent.data.code, 'CONSENT_REQUIRED');

    const consent = await call(server.baseUrl, '/api/privacy/consent', {
      method: 'POST',
      cookie: aliceCookie,
      body: { accepted: true, analytics_opt_in: true, privacy_version: PRIVACY_VERSION },
    });
    assert.equal(consent.status, 200);
    assert.equal(consent.data.consent.analytics_opt_in, true);

    const dashboard = await call(server.baseUrl, '/api/dashboard', { cookie: aliceCookie });
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.data.profile.onboarded, false);

    const noAiConfig = await call(server.baseUrl, '/api/onboarding/calibration', {
      method: 'POST',
      cookie: aliceCookie,
      body: {},
    });
    assert.equal(noAiConfig.status, 400);
    assert.equal(noAiConfig.data.code, 'AI_CONFIG_REQUIRED');

    const onboarding = await call(server.baseUrl, '/api/onboarding/complete', {
      method: 'POST',
      cookie: aliceCookie,
      body: {
        skip_ai: true,
        self_estimated_level: 'A2',
        topics: ['日常生活'],
        quiz_score: 0.6,
      },
    });
    assert.equal(onboarding.status, 200);
    assert.equal(onboarding.data.profile.onboarded, true);

    const events = server.authStore.getAnalyticsEvents();
    const onboardingEvent = events.find((event) => event.event_name === 'onboarding_completed');
    assert.ok(onboardingEvent);
    assert.equal(onboardingEvent.properties.cefr_label, onboarding.data.profile.cefr_label);
    assert.equal(JSON.stringify(events).includes('alice@example.com'), false);
    assert.equal(JSON.stringify(events).includes('alice@example.com'.toLowerCase()), false);

    const bobCookie = await register(server.baseUrl, 'bob@example.com');
    await call(server.baseUrl, '/api/privacy/consent', {
      method: 'POST',
      cookie: bobCookie,
      body: { accepted: true, analytics_opt_in: false, privacy_version: PRIVACY_VERSION },
    });
    const bobDashboard = await call(server.baseUrl, '/api/dashboard', { cookie: bobCookie });
    assert.equal(bobDashboard.status, 200);
    assert.equal(bobDashboard.data.profile.onboarded, false, 'Bob must not see Alice onboarding state');

    const bobOnboarding = await call(server.baseUrl, '/api/onboarding/complete', {
      method: 'POST',
      cookie: bobCookie,
      body: { skip_ai: true, self_estimated_level: 'A1', topics: ['日常生活'], quiz_score: 0.4 },
    });
    assert.equal(bobOnboarding.status, 200);
    assert.equal(server.authStore.getAnalyticsEvents().length, events.length, 'analytics opt-out must not write events');
  } finally {
    await server.close();
  }
});

test('public AI proxy reads per-request provider headers and never stores the key', async () => {
  let capturedConfig = null;
  const aiProxy = createAiProxy({
    createClient: (config) => {
      capturedConfig = config;
      return {
        hasKey: () => true,
        async generateCalibrationPassage(payload) {
          return {
            title: 'Test',
            text_de: `Hallo ${payload.self_estimated_level}.`,
            text_zh: '你好。',
            new_words: [],
          };
        },
      };
    },
  });
  const server = await startPublicServer({ aiProxy });
  try {
    const cookie = await register(server.baseUrl, 'ai@example.com');
    await call(server.baseUrl, '/api/privacy/consent', {
      method: 'POST',
      cookie,
      body: { accepted: true, analytics_opt_in: false, privacy_version: PRIVACY_VERSION },
    });
    const calibration = await call(server.baseUrl, '/api/onboarding/calibration', {
      method: 'POST',
      cookie,
      headers: {
        'X-AI-Provider': 'deepseek',
        'X-AI-API-Key': 'sk-test-header-only',
        'X-AI-Model': 'deepseek-chat',
      },
      body: { self_estimated_level: 'A2', quiz_answers: {} },
    });
    assert.equal(calibration.status, 200, JSON.stringify(calibration.data));
    assert.match(calibration.data.passage.text_de, /Hallo A2/);
    assert.equal(capturedConfig.id, 'deepseek');
    assert.equal(capturedConfig.apiKey, 'sk-test-header-only');
    assert.equal(capturedConfig.model, 'deepseek-chat');
    assert.equal(JSON.stringify(server.authStore.getAnalyticsEvents()).includes('sk-test-header-only'), false);
  } finally {
    await server.close();
  }
});

test('public server serves the app shell and privacy page without auth', async () => {
  const server = await startPublicServer();
  try {
    const index = await fetch(`${server.baseUrl}/`);
    assert.equal(index.status, 200);
    assert.match(index.headers.get('content-security-policy') || '', /default-src 'self'/);
    const html = await index.text();
    assert.match(html, /Deutsch Lesebuch AI/);
    assert.match(html, /js\/main\.js/);

    const privacy = await fetch(`${server.baseUrl}/privacy.html`);
    assert.equal(privacy.status, 200);
    const privacyHtml = await privacy.text();
    assert.match(privacyHtml, /隐私与数据收集说明/);
    assert.match(privacyHtml, /不会收集|不保存什么/);

    const script = await fetch(`${server.baseUrl}/js/main.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type') || '', /javascript/);
  } finally {
    await server.close();
  }
});

test('public audio proxy only allows Wikimedia upload URLs and caches audio', async () => {
  let upstreamCalls = 0;
  const server = await startPublicServer({
    audioFetchImpl: async (url) => {
      upstreamCalls += 1;
      return {
        ok: true,
        status: 200,
        async arrayBuffer() {
          return Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00]);
        },
      };
    },
  });
  try {
    const cookie = await register(server.baseUrl, 'audio@example.com');
    await call(server.baseUrl, '/api/privacy/consent', {
      method: 'POST',
      cookie,
      body: { accepted: true, analytics_opt_in: false, privacy_version: PRIVACY_VERSION },
    });
    const target = 'https://upload.wikimedia.org/wikipedia/commons/a/aa/De-Hund.ogg/De-Hund.ogg.mp3';
    const audioUrl = `${server.baseUrl}/api/pronunciation/audio?target=${encodeURIComponent(target)}`;

    const first = await fetch(audioUrl, { headers: { Cookie: cookie } });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('content-type'), 'audio/mpeg');
    assert.deepEqual(Buffer.from(await first.arrayBuffer()), Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00]));
    assert.equal(upstreamCalls, 1);

    const second = await fetch(audioUrl, { headers: { Cookie: cookie } });
    assert.equal(second.status, 200);
    await second.arrayBuffer();
    assert.equal(upstreamCalls, 1, 'audio file should be served from local cache');

    const badUrl = `${server.baseUrl}/api/pronunciation/audio?target=${encodeURIComponent('https://evil.example/wikipedia/commons/a.mp3')}`;
    const bad = await call(server.baseUrl, badUrl.replace(server.baseUrl, ''), { cookie });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.code, 'BAD_AUDIO_URL');
  } finally {
    await server.close();
  }
});

test('public login/logout, duplicate email, privacy version mismatch and cross-origin protection', async () => {
  const server = await startPublicServer();
  try {
    const cookie = await register(server.baseUrl, 'student@example.com');

    const duplicate = await call(server.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { email: 'STUDENT@example.com', password: 'password123' },
    });
    assert.equal(duplicate.status, 409);

    const wrongPassword = await call(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'wrong-password' },
    });
    assert.equal(wrongPassword.status, 401);

    const mismatch = await call(server.baseUrl, '/api/privacy/consent', {
      method: 'POST',
      cookie,
      body: { accepted: true, analytics_opt_in: false, privacy_version: 'old-version' },
    });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.data.code, 'PRIVACY_VERSION_MISMATCH');

    const badOrigin = await call(server.baseUrl, '/api/privacy/consent', {
      method: 'POST',
      cookie,
      headers: { Origin: 'https://evil.example' },
      body: { accepted: true, analytics_opt_in: false, privacy_version: PRIVACY_VERSION },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.data.code, 'BAD_ORIGIN');

    const logout = await call(server.baseUrl, '/api/auth/logout', { method: 'POST', cookie, body: {} });
    assert.equal(logout.status, 200);
    assert.match(logout.setCookie, /Max-Age=0/);
    const afterLogout = await call(server.baseUrl, '/api/dashboard', { cookie });
    assert.equal(afterLogout.status, 401);

    const login = await call(server.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'password123' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.authenticated, true);
    assert.ok(login.cookie.startsWith('dl_session='));
  } finally {
    await server.close();
  }
});
