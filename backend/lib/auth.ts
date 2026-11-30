import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export function same(a: unknown, b: unknown): boolean {
  return timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(String(b)).digest());
}

export function makeToken(secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: Math.floor(now / 1000) + 12 * 3600 })).toString('base64url');
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}

export function validToken(token: unknown, secret: string | undefined, now = Date.now()): boolean {
  if (typeof token !== 'string' || !secret) return false;
  const parts = token.split('.');
  const [payload, signature] = parts;
  if (parts.length !== 2 || !payload || !signature) return false;
  if (!same(signature, createHmac('sha256', secret).update(payload).digest('base64url'))) return false;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!claims || typeof claims !== 'object' || !('role' in claims) || !('exp' in claims)) return false;
    return claims.role === 'admin' && typeof claims.exp === 'number' && Number.isSafeInteger(claims.exp) &&
      claims.exp > now / 1000 && claims.exp <= now / 1000 + 12 * 3600 + 1;
  } catch { return false; }
}
