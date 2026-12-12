import { randomUUID } from 'node:crypto';
import { ApiError, isCommandTarget, object, queryInteger, validateReading, validateSettings } from './validation.js';
import { createSupabase } from './supabase.js';
import {
  makeSessionToken,
  same,
  sha256Hex,
  verifyPassword,
  verifyProxyIp,
  verifySessionToken,
} from './auth.js';
import type { AppOptions, BackendEnv, RequestHandler } from './types.js';

const DEFAULT_ORIGINS =
  'https://gridwatch-frontend-omega.vercel.app,https://frontend-ten-rho-31.vercel.app,http://localhost:3000,http://localhost:3001';

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'gunakan_application_json');
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 8192) throw new ApiError(413, 'payload_terlalu_besar');
  try {
    return object(JSON.parse(raw));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'json_tidak_valid');
  }
}

function method(request: Request, allowed: readonly string[]): void {
  if (!allowed.includes(request.method)) {
    throw new ApiError(405, 'method_tidak_diizinkan', { allow: allowed.join(', ') });
  }
}

function requireEnv(env: BackendEnv, keys: readonly string[]): void {
  const missing = keys.filter((key) => !env[key]);
  if (missing.length) throw new ApiError(500, 'konfigurasi_belum_lengkap', { hilang: missing });
}

interface VerifiedSession {
  sid: string;
  username: string;
  role: 'admin';
  expires_at?: string;
}

export function createApp({
  env = process.env,
  db = createSupabase(env),
  now = () => Date.now(),
  logger = console,
  delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}: AppOptions = {}): RequestHandler {
  return async function handle(request) {
    const id = randomUUID();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Request-Id': id,
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    };
    const respond = (body: unknown, status = 200): Response =>
      new Response(body === null ? null : JSON.stringify(body), { status, headers });

    try {
      const origin = request.headers.get('origin');
      const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((value) => value.trim());
      if (origin && !allowed.includes(origin)) throw new ApiError(403, 'origin_tidak_diizinkan');
      if (origin) headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Device-Token';
      headers['Access-Control-Expose-Headers'] = 'X-Request-Id';
      if (request.method === 'OPTIONS') return respond(null, 204);

      const url = new URL(request.url);
      const path =
        url.pathname === '/api/index' && url.searchParams.has('endpoint')
          ? `/api/${url.searchParams.get('endpoint')}`
          : url.pathname.replace(/\/$/, '');

      async function requireAuth(): Promise<VerifiedSession> {
        requireEnv(env, ['SESSION_SECRET']);
        const auth = request.headers.get('authorization') || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
        const claims = verifySessionToken(token, env.SESSION_SECRET, now());
        if (!claims) throw new ApiError(401, 'tidak_diizinkan');

        const verified = (await db.rpc('dc_verify_session', {
          p_session_id: claims.sid,
          p_token_hash: sha256Hex(token),
        })) as { valid?: boolean; username?: string; role?: 'admin'; expires_at?: string } | null;

        if (!verified || verified.valid !== true || !verified.username || verified.role !== 'admin') {
          throw new ApiError(401, 'tidak_diizinkan');
        }
        return {
          sid: claims.sid,
          username: verified.username,
          role: verified.role,
          expires_at: verified.expires_at,
        };
      }

      if (path === '/api/health') {
        method(request, ['GET']);
        await db.rpc('dc_health');
        return respond({ ok: true, database: 'connected', version: '1.2.0', server_time: new Date(now()).toISOString() });
      }

      if (path === '/api/login') {
        method(request, ['POST']);
        requireEnv(env, ['SESSION_SECRET']);
        const body = await jsonBody(request);
        if (
          typeof body.username !== 'string' ||
          !body.username.trim() ||
          body.username.trim().length > 64 ||
          typeof body.password !== 'string' ||
          !body.password
        ) {
          throw new ApiError(400, 'username_atau_password_wajib');
        }

        const username = body.username.trim().toLowerCase();
        const trustedProxyIp = verifyProxyIp(
          request.headers.get('x-bff-client-ip'),
          request.headers.get('x-bff-sig'),
          env.BFF_PROXY_SECRET,
        );
        const clientIp =
          trustedProxyIp ||
          request.headers.get('x-real-ip')?.trim() ||
          request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
          'unknown';

        const lookup = (await db.rpc('dc_user_for_login', {
          p_username: username,
          p_ip: clientIp,
        })) as {
          locked?: boolean;
          retry_after_s?: number;
          user?: {
            id: string;
            username: string;
            password_hash: string;
            role: 'admin';
            is_active: boolean;
          } | null;
        };

        if (lookup?.locked) {
          const retryAfter = Math.max(1, Number(lookup.retry_after_s) || 900);
          headers['Retry-After'] = String(retryAfter);
          throw new ApiError(429, 'terlalu_banyak_percobaan', { retry_after_s: retryAfter });
        }

        const user = lookup?.user;
        const ok = Boolean(user && user.is_active && verifyPassword(body.password, user.password_hash));
        if (!ok || !user) {
          const attempt = (await db.rpc('dc_record_login_attempt', {
            p_username: username,
            p_ip: clientIp,
            p_success: false,
          })) as { locked?: boolean; retry_after_s?: number } | null;
          await delay(1000);
          if (attempt?.locked) {
            const retryAfter = Math.max(1, Number(attempt.retry_after_s) || 900);
            headers['Retry-After'] = String(retryAfter);
            throw new ApiError(429, 'terlalu_banyak_percobaan', { retry_after_s: retryAfter });
          }
          throw new ApiError(401, 'username_atau_password_salah');
        }

        await db.rpc('dc_record_login_attempt', {
          p_username: username,
          p_ip: clientIp,
          p_success: true,
        });

        const currentMs = now();
        const sid = randomUUID();
        const token = makeSessionToken(
          { sid, username: user.username, role: user.role },
          env.SESSION_SECRET!,
          currentMs,
        );
        await db.rpc('dc_create_session', {
          p_session_id: sid,
          p_user_id: user.id,
          p_token_hash: sha256Hex(token),
          p_expires_at: new Date(currentMs + 43200 * 1000).toISOString(),
        });

        return respond({
          token,
          expires_in: 43200,
          user: { username: user.username, role: user.role },
        });
      }

      if (path === '/api/logout') {
        method(request, ['POST']);
        const session = await requireAuth();
        await db.rpc('dc_revoke_session', { p_session_id: session.sid });
        return respond({ ok: true });
      }

      if (path === '/api/session') {
        method(request, ['GET']);
        const session = await requireAuth();
        return respond({
          authenticated: true,
          user: { username: session.username, role: session.role },
          expires_at: session.expires_at ?? null,
        });
      }

      if (path === '/api/ingest') {
        method(request, ['POST']);
        requireEnv(env, ['DEVICE_TOKEN']);
        if (!same(request.headers.get('x-device-token') || '', env.DEVICE_TOKEN)) {
          throw new ApiError(401, 'tidak_diizinkan');
        }
        return respond(await db.rpc('dc_ingest', { p_body: validateReading(await jsonBody(request)) }));
      }

      if (path === '/api/perintah') {
        method(request, ['POST']);
        await requireAuth();
        const body = await jsonBody(request);
        if (!isCommandTarget(body.target) || typeof body.nilai !== 'boolean') {
          throw new ApiError(400, 'target_atau_nilai_tidak_valid');
        }
        return respond(await db.rpc('dc_command', { p_target: body.target, p_nilai: body.nilai }));
      }

      if (path === '/api/pengukuran') {
        method(request, ['GET']);
        await requireAuth();
        return respond(await db.rpc('dc_snapshot', { p_limit: queryInteger(url, 'limit', 240, 1, 1000) }));
      }

      if (path === '/api/history') {
        method(request, ['GET']);
        await requireAuth();
        const range = url.searchParams.get('range') || 'today';
        if (!['today', 'yesterday', '7d', '30d'].includes(range)) throw new ApiError(400, 'range_tidak_valid');
        return respond(await db.rpc('dc_history', { p_range: range }));
      }

      if (path === '/api/settings') {
        method(request, ['GET', 'PUT']);
        await requireAuth();
        if (request.method === 'GET') {
          return respond(await db.rpc('dc_settings'));
        }
        return respond(await db.rpc('dc_set_settings', { p_settings: validateSettings(await jsonBody(request)) }));
      }

      if (path === '/api/alerts') {
        method(request, ['GET', 'POST']);
        await requireAuth();
        if (request.method === 'POST') {
          const body = await jsonBody(request);
          if (
            !['acknowledge', 'hide_resolved'].includes(String(body.action)) ||
            (body.action === 'acknowledge' && !/^\d+$/.test(String(body.id)))
          ) {
            throw new ApiError(400, 'aksi_tidak_valid');
          }
          return respond(
            await db.rpc('dc_alert_action', { p_action: body.action, p_id: body.id ? String(body.id) : null }),
          );
        }
        return respond(await db.rpc('dc_alerts', { p_limit: queryInteger(url, 'limit', 100, 1, 500) }));
      }

      if (path === '/api/activities') {
        method(request, ['GET']);
        await requireAuth();
        return respond(await db.rpc('dc_activities', { p_limit: queryInteger(url, 'limit', 100, 1, 500) }));
      }

      throw new ApiError(404, 'endpoint_tidak_ditemukan');
    } catch (error) {
      const known = error instanceof ApiError;
      const status = known ? error.status : 500;
      const details = known ? error.details : undefined;
      if (typeof details?.allow === 'string') headers.Allow = details.allow;
      if (status >= 500) {
        logger.error(JSON.stringify({ request_id: id, status, code: known ? error.code : 'server_error' }));
      }
      return respond({ error: known ? error.code : 'server_error', ...(details ? { details } : {}), request_id: id }, status);
    }
  };
}
