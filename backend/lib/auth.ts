import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export interface SessionClaims {
  sid: string;
  username: string;
  role: 'admin';
  exp: number;
}

export function same(a: unknown, b: unknown): boolean {
  return timingSafeEqual(
    createHash('sha256').update(String(a)).digest(),
    createHash('sha256').update(String(b)).digest(),
  );
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== 128 || !/^[0-9a-f]+$/i.test(expectedHex)) return false;
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const derived = scryptSync(password, salt, expected.length);
    return derived.length === 64 && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function makeSessionToken(
  claims: Omit<SessionClaims, 'exp'>,
  secret: string,
  now = Date.now(),
): string {
  const fullClaims: SessionClaims = {
    sid: claims.sid,
    username: claims.username,
    role: claims.role,
    exp: Math.floor(now / 1000) + 12 * 3600,
  };
  const payload = Buffer.from(JSON.stringify(fullClaims)).toString('base64url');
  return `${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
}

export function verifySessionToken(
  token: unknown,
  secret: string | undefined,
  now = Date.now(),
): SessionClaims | null {
  if (typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  const [payload, signature] = parts;
  if (parts.length !== 2 || !payload || !signature) return null;
  if (!same(signature, createHmac('sha256', secret).update(payload).digest('base64url'))) return null;
  try {
    const raw: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    if (
      typeof obj.sid !== 'string' || !obj.sid ||
      typeof obj.username !== 'string' || !obj.username ||
      obj.role !== 'admin' ||
      typeof obj.exp !== 'number' || !Number.isSafeInteger(obj.exp)
    ) {
      return null;
    }
    if (obj.exp <= now / 1000 || obj.exp > now / 1000 + 12 * 3600 + 1) return null;
    return {
      sid: obj.sid,
      username: obj.username,
      role: 'admin',
      exp: obj.exp,
    };
  } catch {
    return null;
  }
}

export function signProxyIp(ip: string, secret: string): string {
  return createHmac('sha256', secret).update(`bff-ip:${ip}`).digest('base64url');
}

export function verifyProxyIp(
  ip: string | null,
  signature: string | null,
  secret: string | undefined,
): string {
  const cleanSecret = secret?.trim();
  if (!ip || !signature || !cleanSecret) return '';
  const cleaned = ip.trim();
  if (!cleaned || cleaned.length > 64) return '';
  return same(signature, signProxyIp(cleaned, cleanSecret)) ? cleaned : '';
}
