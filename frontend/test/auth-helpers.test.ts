import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NO_STORE_HEADERS,
  SESSION_COOKIE_NAME,
  sealSessionCookie,
  unsealSessionCookie,
} from '../src/lib/session-cookie';
import { safeNextPath } from '../src/lib/redirect';
import {
  checkBffRateLimit,
  mapLoginUpstreamFailure,
  parseLoginBody,
  recordBffAttempt,
  shouldClearSessionOnStatus,
  signBffIpHeaders,
} from '../src/lib/server-backend';

test('sealSessionCookie and unsealSessionCookie roundtrip and reject tampering or expiry', async () => {
  const secret = 'frontend-cookie-secret-test-123456';
  const nowSec = 1_700_000_000;
  const sealed = await sealSessionCookie(
    {
      token: 'backend.jwt.token',
      username: 'admin',
      role: 'admin',
      exp: nowSec + 3600,
    },
    secret,
  );

  assert.equal(SESSION_COOKIE_NAME, 'gw_session');
  assert.match(NO_STORE_HEADERS['Cache-Control'], /no-store/);

  const valid = await unsealSessionCookie(sealed, secret, nowSec * 1000 + 10_000);
  assert.deepEqual(valid, {
    token: 'backend.jwt.token',
    username: 'admin',
    role: 'admin',
    exp: nowSec + 3600,
  });

  assert.equal(await unsealSessionCookie(`${sealed}x`, secret, nowSec * 1000), null);
  assert.equal(await unsealSessionCookie(sealed, 'wrong-secret', nowSec * 1000), null);
  assert.equal(await unsealSessionCookie(sealed, secret, (nowSec + 3600) * 1000), null);
  assert.equal(await unsealSessionCookie(undefined, secret, nowSec * 1000), null);
});

test('safeNextPath rejects open redirects and allows internal paths only', () => {
  assert.equal(safeNextPath('/dashboard'), '/dashboard');
  assert.equal(safeNextPath('/devices/2?tab=power'), '/devices/2?tab=power');
  assert.equal(safeNextPath('https://evil.com'), '/dashboard');
  assert.equal(safeNextPath('http://evil.com'), '/dashboard');
  assert.equal(safeNextPath('//evil.com'), '/dashboard');
  assert.equal(safeNextPath('/\\evil.com'), '/dashboard');
  assert.equal(safeNextPath('devices'), '/dashboard');
  assert.equal(safeNextPath(null), '/dashboard');
  assert.equal(safeNextPath('/login'), '/dashboard');
  assert.equal(safeNextPath('/\t/evil.com'), '/dashboard');
  assert.equal(safeNextPath('/\n/evil.com'), '/dashboard');
  assert.equal(safeNextPath('/\r/evil.com'), '/dashboard');
  assert.equal(safeNextPath('/login?next=/dashboard'), '/dashboard');
});

test('BFF rate limit locks after 10 failures and resets on success, and signs client IP when secret is set', () => {
  const ip = '198.51.100.25';
  const baseMs = 1_700_000_000_000;
  for (let i = 0; i < 9; i++) {
    recordBffAttempt(ip, false, baseMs + i * 1000);
    assert.equal(checkBffRateLimit(ip, baseMs + i * 1000).locked, false);
  }
  recordBffAttempt(ip, false, baseMs + 10_000);
  assert.equal(checkBffRateLimit(ip, baseMs + 11_000).locked, true);
  recordBffAttempt(ip, true, baseMs + 12_000);
  assert.equal(checkBffRateLimit(ip, baseMs + 13_000).locked, false);

  process.env.BFF_PROXY_SECRET = 'shared-proxy-secret';
  const signed = signBffIpHeaders(ip);
  assert.equal(signed['x-bff-client-ip'], ip);
  assert.ok(signed['x-bff-sig']);
});

test('parseLoginBody rejects null, arrays, and non-string credentials cleanly', () => {
  assert.equal(parseLoginBody(null), null);
  assert.equal(parseLoginBody([]), null);
  assert.equal(parseLoginBody({ username: 'admin', password: 123 }), null);
  assert.deepEqual(parseLoginBody({ username: ' admin ', password: 'pw' }), {
    username: 'admin',
    password: 'pw',
  });
});

test('BFF login failure mapping does not count 429/5xx as credential failures and session only clears on 401/403', () => {
  const ip = '198.51.100.77';
  const baseMs = 1_700_000_000_000;
  for (let i = 0; i < 12; i++) {
    const res503 = mapLoginUpstreamFailure(503, {}, ip, baseMs + i * 1000);
    assert.equal(res503.status, 503);
    const res429 = mapLoginUpstreamFailure(429, { details: { retry_after_s: 600 } }, ip, baseMs + i * 1000);
    assert.equal(res429.status, 429);
  }
  assert.equal(checkBffRateLimit(ip, baseMs + 20_000).locked, false);
  assert.equal(shouldClearSessionOnStatus(401), true);
  assert.equal(shouldClearSessionOnStatus(403), true);
  assert.equal(shouldClearSessionOnStatus(503), false);
  assert.equal(shouldClearSessionOnStatus(500), false);
});
