import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { nodeHandler } from '../lib/node-handler.js';
import { createApp } from '../lib/app.js';
import {
  hashPassword,
  makeSessionToken,
  sha256Hex,
  signProxyIp,
  verifyPassword,
  verifyProxyIp,
  verifySessionToken,
} from '../lib/auth.js';
import { validateReading } from '../lib/validation.js';
import { createSupabase } from '../lib/supabase.js';

const env = {
  DEVICE_TOKEN: 'device-token-test',
  SESSION_SECRET: 'session-secret-test',
  BFF_PROXY_SECRET: 'bff-proxy-secret-test',
};

const demoPasswordHash = hashPassword('DemoPass!2026');
const calls = [];
const activeSessions = new Map();
let lockedUntilZero = false;

const db = {
  rpc: async (name, params = {}) => {
    calls.push({ name, params });
    if (name === 'dc_user_for_login') {
      if (lockedUntilZero) {
        return { locked: true, retry_after_s: 900, user: null };
      }
      if (params.p_username === 'admin') {
        return {
          locked: false,
          retry_after_s: 0,
          user: {
            id: '00000000-0000-4000-8000-000000000001',
            username: 'admin',
            password_hash: demoPasswordHash,
            role: 'admin',
            is_active: true,
          },
        };
      }
      return { locked: false, retry_after_s: 0, user: null };
    }
    if (name === 'dc_record_login_attempt') {
      return { locked: false, retry_after_s: 0 };
    }
    if (name === 'dc_create_session') {
      activeSessions.set(params.p_session_id, {
        token_hash: params.p_token_hash,
        username: 'admin',
        role: 'admin',
      });
      return { ok: true, session_id: params.p_session_id, expires_at: params.p_expires_at };
    }
    if (name === 'dc_verify_session') {
      const s = activeSessions.get(params.p_session_id);
      if (!s || s.token_hash !== params.p_token_hash) return { valid: false };
      return { valid: true, username: s.username, role: s.role, expires_at: new Date(Date.now() + 3600_000).toISOString() };
    }
    if (name === 'dc_revoke_session') {
      activeSessions.delete(params.p_session_id);
      return { ok: true };
    }
    return { ok: true, perintah: { led: false, relay1: false } };
  },
};

const app = createApp({ env, db, delay: async () => {}, logger: { error() {} } });
const req = (path, method = 'GET', body, headers = {}) =>
  new Request(`http://local${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const payload = { kanal: [{ ch: 1, v: 12, i: 0.2, p: 2.4 }], led_on: false };
const seededSid = '11111111-1111-4111-8111-111111111111';
const token = makeSessionToken({ sid: seededSid, username: 'admin', role: 'admin' }, env.SESSION_SECRET);
activeSessions.set(seededSid, { token_hash: sha256Hex(token), username: 'admin', role: 'admin' });
const admin = { Authorization: `Bearer ${token}` };

test('exact README payload accepted with 200', async () => {
  const r = await app(req('/api/ingest', 'POST', payload, { 'x-device-token': env.DEVICE_TOKEN }));
  assert.equal(r.status, 200);
  assert.ok((await r.json()).perintah);
});

test('wrong device token rejected before DB call', async () => {
  const count = calls.length;
  assert.equal((await app(req('/api/ingest', 'POST', payload, { 'x-device-token': 'salah' }))).status, 401);
  assert.equal(calls.length, count);
});

test('username + password login returns 12-hour session token and normalizes username', async () => {
  const r = await app(req('/api/login', 'POST', { username: ' Admin ', password: 'DemoPass!2026' }));
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(data.expires_in, 43200);
  assert.deepEqual(data.user, { username: 'admin', role: 'admin' });
  const claims = verifySessionToken(data.token, env.SESSION_SECRET);
  assert.ok(claims?.sid);
  assert.equal(claims?.username, 'admin');
});

test('wrong password or non-string credentials rejected', async () => {
  assert.equal((await app(req('/api/login', 'POST', { username: 'admin', password: 'wrong' }))).status, 401);
  assert.equal((await app(req('/api/login', 'POST', { username: 'unknown', password: 'DemoPass!2026' }))).status, 401);
  assert.equal((await app(req('/api/login', 'POST', { username: 'admin', password: 123 }))).status, 400);
  assert.equal((await app(req('/api/login', 'POST', { username: '   ', password: 'DemoPass!2026' }))).status, 400);
});

test('locked login attempt returns 429 with Retry-After', async () => {
  lockedUntilZero = true;
  try {
    const r = await app(req('/api/login', 'POST', { username: 'admin', password: 'DemoPass!2026' }));
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '900');
  } finally {
    lockedUntilZero = false;
  }
});

test('login trusts x-bff-client-ip only when signed with BFF_PROXY_SECRET', async () => {
  calls.length = 0;
  const sig = signProxyIp('203.0.113.42', env.BFF_PROXY_SECRET);
  await app(req('/api/login', 'POST', { username: 'admin', password: 'wrong' }, {
    'x-bff-client-ip': '203.0.113.42',
    'x-bff-sig': sig,
  }));
  const validCall = calls.find((c) => c.name === 'dc_user_for_login');
  assert.equal(validCall?.params.p_ip, '203.0.113.42');

  calls.length = 0;
  await app(req('/api/login', 'POST', { username: 'admin', password: 'wrong' }, {
    'x-bff-client-ip': '198.51.100.99',
    'x-bff-sig': 'tampered-signature',
  }));
  const spoofedCall = calls.find((c) => c.name === 'dc_user_for_login');
  assert.equal(spoofedCall?.params.p_ip, 'unknown');
});

test('all data and control endpoints require valid non-revoked session', async () => {
  for (const path of ['/api/pengukuran', '/api/history?range=7d', '/api/settings', '/api/alerts', '/api/activities', '/api/session']) {
    assert.equal((await app(req(path))).status, 401, `${path} GET should require auth`);
    assert.equal((await app(req(path, 'GET', undefined, admin))).status, 200, `${path} GET should succeed with token`);
  }
  assert.equal((await app(req('/api/perintah', 'POST', { target: 'led', nilai: true }))).status, 401);
  assert.equal((await app(req('/api/settings', 'PUT', {}))).status, 401);
  assert.equal((await app(req('/api/alerts', 'POST', { action: 'hide_resolved' }))).status, 401);
  assert.equal((await app(req('/api/logout', 'POST', {}))).status, 401);
});

test('logout revokes session so old token is immediately rejected with 401', async () => {
  const loginRes = await app(req('/api/login', 'POST', { username: 'admin', password: 'DemoPass!2026' }));
  const { token: freshToken } = await loginRes.json();
  const authHeader = { Authorization: `Bearer ${freshToken}` };
  assert.equal((await app(req('/api/session', 'GET', undefined, authHeader))).status, 200);
  const logoutRes = await app(req('/api/logout', 'POST', {}, authHeader));
  assert.equal(logoutRes.status, 200);
  assert.equal((await app(req('/api/session', 'GET', undefined, authHeader))).status, 401);
  assert.equal((await app(req('/api/pengukuran', 'GET', undefined, authHeader))).status, 401);
});

test('LED and all 4 relays supported', async () => {
  for (const target of ['led', 'relay1', 'relay2', 'relay3', 'relay4']) {
    assert.equal((await app(req('/api/perintah', 'POST', { target, nilai: true }, admin))).status, 200);
  }
});

test('invalid target or string boolean rejected', async () => {
  for (const b of [{ target: 'relay5', nilai: true }, { target: 'led', nilai: 'true' }]) {
    assert.equal((await app(req('/api/perintah', 'POST', b, admin))).status, 400);
  }
});

test('duplicate/invalid channels rejected', () => {
  for (const b of [{ kanal: [] }, { kanal: [payload.kanal[0], payload.kanal[0]] }, { kanal: [{ ch: 5, v: 12, i: 0.2 }] }, null, []]) {
    assert.throws(() => validateReading(b));
  }
});

test('sensor numeric data must be finite and numeric', () => {
  for (const v of ['12', null, true, NaN, Infinity, 101]) {
    assert.throws(() => validateReading({ kanal: [{ ch: 1, v, i: 0.2 }] }));
  }
});

test('missing p is calculated, temperature and relay reports optional', () => {
  const r = validateReading({ kanal: [{ ch: 1, v: 12, i: 0.2 }] });
  assert.ok(Math.abs(r.kanal[0].p - 2.4) < 1e-10);
  assert.deepEqual(r.relay_on, {});
  assert.equal(r.kanal[0].temperature_c, null);
});

test('optional relay state validates booleans', () => {
  assert.equal(validateReading({ ...payload, relay_on: { relay1: true } }).relay_on.relay1, true);
  assert.throws(() => validateReading({ ...payload, relay_on: { relay1: 'true' } }));
});

test('CORS preflight supported without env/database', async () => {
  const a = createApp({ env: {} });
  const r = await a(req('/api/perintah', 'OPTIONS', undefined, { Origin: 'https://frontend-ten-rho-31.vercel.app' }));
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://frontend-ten-rho-31.vercel.app');
});

test('unknown origin rejected', async () => {
  assert.equal((await app(req('/api/pengukuran', 'GET', undefined, { Origin: 'https://evil.example' }))).status, 403);
});

test('body size and content type validated', async () => {
  assert.equal((await app(req('/api/login', 'POST', { username: 'admin', password: 'x'.repeat(9000) }))).status, 413);
  assert.equal((await app(req('/api/login', 'POST', { username: 'admin', password: 'x' }, { 'content-type': 'text/plain' }))).status, 415);
});

test('method returns Allow header', async () => {
  const r = await app(req('/api/pengukuran', 'POST', {}));
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'GET');
});

test('query limits and ranges validated', async () => {
  for (const path of ['/api/pengukuran?limit=2.5', '/api/pengukuran?limit=1001', '/api/history?range=bad']) {
    assert.equal((await app(req(path, 'GET', undefined, admin))).status, 400);
  }
});

test('Vercel rewrite uses same route', async () => {
  assert.equal((await app(req('/api/index?endpoint=pengukuran', 'GET', undefined, admin))).status, 200);
});

test('unexpected error does not leak secrets', async () => {
  const a = createApp({
    env,
    db: {
      rpc: async (name) => {
        if (name === 'dc_verify_session') return { valid: true, username: 'admin', role: 'admin' };
        throw Error('SECRET_LEAK');
      },
    },
    logger: { error() {} },
  });
  const r = await a(req('/api/pengukuran', 'GET', undefined, admin));
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes('SECRET_LEAK'));
});

test('new Supabase keys are sent only as apikey', async () => {
  let headers;
  const sb = createSupabase({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test' }, async (_, options) => {
    headers = options.headers;
    return Response.json({ ok: true });
  });
  await sb.rpc('dc_health');
  assert.equal(headers.apikey, 'sb_secret_test');
  assert.equal(headers.Authorization, undefined);
});

test('invalid upstream JSON is a server failure, not a false successful response', async () => {
  const sb = createSupabase({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test' }, async () => new Response('not-json'));
  await assert.rejects(sb.rpc('dc_snapshot'), (error) => error.status === 503 && error.code === 'respons_database_tidak_valid');
});

test('real HTTP server accepts the documented request through Node adapter', async () => {
  const server = createServer((rq, rs) => nodeHandler(rq, rs, app));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-token': env.DEVICE_TOKEN },
      body: JSON.stringify(payload),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).ok, true);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('password hash uses per-user salt and rejects wrong or malformed hash', () => {
  const h1 = hashPassword('SangatRahasia!123');
  const h2 = hashPassword('SangatRahasia!123');
  assert.notEqual(h1, h2);
  assert.ok(h1.startsWith('scrypt$'));
  assert.equal(verifyPassword('SangatRahasia!123', h1), true);
  assert.equal(verifyPassword('salah', h1), false);
  assert.equal(verifyPassword('SangatRahasia!123', 'invalid-format'), false);
  assert.equal(verifyPassword('SangatRahasia!123', 'scrypt$bad$bad'), false);
  assert.equal(verifyPassword('anything', 'scrypt$salt$a'), false);
});

test('session token embeds sid/username/role and rejects tampering or expiry', () => {
  const now = 1700000000000;
  const t = makeSessionToken({ sid: seededSid, username: 'admin', role: 'admin' }, 'secret', now);
  const claims = verifySessionToken(t, 'secret', now + 1000);
  assert.equal(claims?.sid, seededSid);
  assert.equal(claims?.username, 'admin');
  assert.equal(claims?.role, 'admin');
  assert.equal(verifySessionToken(t, 'secret', now + 43200000), null);
  assert.equal(verifySessionToken(t + 'x', 'secret', now + 1000), null);
  assert.equal(sha256Hex('abc').length, 64);
});

test('proxy client ip signature validates only when secret and sig match', () => {
  const sig = signProxyIp('203.0.113.7', 'proxy-secret');
  assert.equal(verifyProxyIp('203.0.113.7', sig, 'proxy-secret'), '203.0.113.7');
  assert.equal(verifyProxyIp('203.0.113.7', sig, '  proxy-secret  '), '203.0.113.7');
  assert.equal(verifyProxyIp('203.0.113.7', 'tampered', 'proxy-secret'), '');
  assert.equal(verifyProxyIp('203.0.113.7', sig, undefined), '');
  assert.equal(verifyProxyIp('203.0.113.7', sig, '   '), '');
});

test('telegram webhook rejects missing/wrong secret and links valid start token', async () => {
  const sentMessages = [];
  const telegramLinks = new Map();
  let linkedChatId = null;

  const tgDb = {
    rpc: async (name, params = {}) => {
      if (name === 'dc_verify_session') {
        return { valid: true, username: 'admin', role: 'admin', expires_at: new Date(Date.now() + 3600_000).toISOString() };
      }
      if (name === 'dc_telegram_status') {
        return linkedChatId
          ? { connected: true, chat_id: linkedChatId, telegram_username: 'fadhra', display_name: 'Fadhra', linked_at: new Date().toISOString() }
          : { connected: false };
      }
      if (name === 'dc_telegram_create_link') {
        telegramLinks.set(params.p_token_hash, true);
        return { ok: true, expires_at: params.p_expires_at };
      }
      if (name === 'dc_telegram_complete_link') {
        if (!telegramLinks.has(params.p_token_hash)) return { ok: false, reason: 'invalid_or_expired' };
        telegramLinks.delete(params.p_token_hash);
        linkedChatId = params.p_chat_id;
        return { ok: true, username: 'admin' };
      }
      if (name === 'dc_telegram_disconnect') {
        linkedChatId = null;
        return { ok: true };
      }
      return { ok: true };
    },
  };

  const tgApp = createApp({
    env: {
      ...env,
      TELEGRAM_BOT_TOKEN: '123456:fake-bot-token',
      TELEGRAM_BOT_USERNAME: 'GrindWatch_bot',
      TELEGRAM_WEBHOOK_SECRET: 'tg-webhook-secret',
    },
    db: tgDb,
    logger: { error: () => {} },
    telegramFetch: async (url, init) => {
      sentMessages.push({ url: String(url), body: JSON.parse(String(init?.body || '{}')) });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });

  const adminToken = makeSessionToken({ sid: seededSid, username: 'admin', role: 'admin' }, env.SESSION_SECRET);

  // 1. Unauthorized webhook rejected
  const badWebhook = await tgApp(new Request('https://api.test/api/telegram-webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'wrong' },
    body: JSON.stringify({ message: { chat: { id: 999, type: 'private' }, text: '/start abc' } }),
  }));
  assert.equal(badWebhook.status, 401);

  // 2. Create pairing link from authenticated dashboard
  const createRes = await tgApp(new Request('https://api.test/api/telegram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'create_link' }),
  }));
  assert.equal(createRes.status, 200);
  const created = await createRes.json();
  assert.ok(created.url.startsWith('https://t.me/GrindWatch_bot?start='));
  const rawToken = created.url.split('?start=')[1];

  // 3. Complete pairing via Telegram webhook /start <token>
  const okWebhook = await tgApp(new Request('https://api.test/api/telegram-webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'tg-webhook-secret' },
    body: JSON.stringify({
      message: {
        chat: { id: 777123, type: 'private' },
        from: { username: 'fadhra', first_name: 'Fadhra' },
        text: `/start ${rawToken}`,
      },
    }),
  }));
  assert.equal(okWebhook.status, 200);
  assert.equal((await okWebhook.json()).linked, true);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].body.chat_id, 777123);

  // 4. Status reports connected without leaking chat_id
  const statusRes = await tgApp(new Request('https://api.test/api/telegram', {
    method: 'GET',
    headers: { Authorization: `Bearer ${adminToken}` },
  }));
  const statusBody = await statusRes.json();
  assert.equal(statusBody.connected, true);
  assert.equal(statusBody.telegramUsername, 'fadhra');
  assert.equal('chat_id' in statusBody, false);

  // 5. Test message & disconnect work
  const testRes = await tgApp(new Request('https://api.test/api/telegram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'test' }),
  }));
  assert.equal(testRes.status, 200);
  assert.equal(sentMessages.length, 2);

  const discRes = await tgApp(new Request('https://api.test/api/telegram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: 'disconnect' }),
  }));
  assert.equal(discRes.status, 200);
  assert.equal(linkedChatId, null);
});

test('ingest dispatches Telegram alert and still returns 200 if Telegram fails', async () => {
  const marked = [];
  let shouldFail = false;

  const ingestDb = {
    rpc: async (name, params = {}) => {
      if (name === 'dc_ingest') return { ok: true, perintah: { led: false, relay1: false, relay2: false, relay3: false, relay4: false } };
      if (name === 'dc_telegram_pending_notifications') {
        return {
          subscribers: [555111],
          channelNames: { '1': 'Ruang Keluarga' },
          items: [{ id: 42, channel: 1, severity: 'critical', measured_w: 22.5, threshold_w: 15, resolved: false, opened_at: new Date().toISOString() }],
        };
      }
      if (name === 'dc_telegram_mark_notified') {
        marked.push(params);
        return { ok: true };
      }
      return { ok: true };
    },
  };

  const ingestApp = createApp({
    env: { ...env, TELEGRAM_BOT_TOKEN: '123456:fake-bot-token' },
    db: ingestDb,
    logger: { error: () => {} },
    telegramFetch: async () => {
      if (shouldFail) throw new Error('network down');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });

  const payload = { kanal: [{ ch: 1, v: 12, i: 1.875, p: 22.5 }], led_on: false };
  const okRes = await ingestApp(new Request('https://api.test/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Token': env.DEVICE_TOKEN },
    body: JSON.stringify(payload),
  }));
  assert.equal(okRes.status, 200);
  assert.equal(marked.length, 1);
  assert.equal(marked[0].p_alert_id, 42);

  shouldFail = true;
  const resilientRes = await ingestApp(new Request('https://api.test/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Token': env.DEVICE_TOKEN },
    body: JSON.stringify(payload),
  }));
  assert.equal(resilientRes.status, 200);
  assert.equal(marked.length, 1);
});

test('ingest remaps relay1 <-> relay3 bidirectionally by default and respects RELAY_WIRE_MAP override', async () => {
  let capturedBody = null;
  const mapDb = {
    rpc: async (name, params = {}) => {
      if (name === 'dc_ingest') {
        capturedBody = params.p_body;
        return {
          ok: true,
          perintah: { led: false, relay1: true, relay2: false, relay3: false, relay4: false },
        };
      }
      return { ok: true };
    },
  };

  const defaultMapApp = createApp({ env, db: mapDb, logger: { error: () => {} } });
  const wirePayload = {
    kanal: [{ ch: 1, v: 4.99, i: 0.13, p: 0.64 }],
    led_on: false,
    relay_on: { relay1: false, relay2: false, relay3: true, relay4: false },
  };
  const resDefault = await defaultMapApp(new Request('https://api.test/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Token': env.DEVICE_TOKEN },
    body: JSON.stringify(wirePayload),
  }));
  assert.equal(resDefault.status, 200);
  // Incoming wire relay3=true is stored as logical relay1=true
  assert.deepEqual(capturedBody.relay_on, { relay1: true, relay2: false, relay3: false, relay4: false });
  // Outgoing logical relay1=true is sent to ESP32 as wire relay3=true
  const bodyDefault = await resDefault.json();
  assert.deepEqual(bodyDefault.perintah, { led: false, relay1: false, relay2: false, relay3: true, relay4: false });

  // Overriding RELAY_WIRE_MAP="1:1,2:2,3:3,4:4" restores 1-to-1 identity mapping
  const identityApp = createApp({
    env: { ...env, RELAY_WIRE_MAP: '1:1,2:2,3:3,4:4' },
    db: mapDb,
    logger: { error: () => {} },
  });
  const resIdentity = await identityApp(new Request('https://api.test/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Token': env.DEVICE_TOKEN },
    body: JSON.stringify(wirePayload),
  }));
  assert.equal(resIdentity.status, 200);
  assert.deepEqual(capturedBody.relay_on, { relay1: false, relay2: false, relay3: true, relay4: false });
  const bodyIdentity = await resIdentity.json();
  assert.deepEqual(bodyIdentity.perintah, { led: false, relay1: true, relay2: false, relay3: false, relay4: false });
});
