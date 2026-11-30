import { randomUUID } from 'node:crypto';
import { ApiError, isCommandTarget, object, queryInteger, validateReading, validateSettings } from './validation.js';
import { createSupabase } from './supabase.js';
import { same, makeToken, validToken } from './auth.js';
import type { AppOptions, BackendEnv, RequestHandler } from './types.js';

const DEFAULT_ORIGINS = 'https://frontend-ten-rho-31.vercel.app,http://localhost:3000,http://localhost:3001';

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new ApiError(415, 'gunakan_application_json');
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 8192) throw new ApiError(413, 'payload_terlalu_besar');
  try { return object(JSON.parse(raw)); } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'json_tidak_valid');
  }
}

function method(request: Request, allowed: readonly string[]): void {
  if (!allowed.includes(request.method)) throw new ApiError(405, 'method_tidak_diizinkan', { allow: allowed.join(', ') });
}

function requireEnv(env: BackendEnv, keys: readonly string[]): void {
  const missing = keys.filter(key => !env[key]);
  if (missing.length) throw new ApiError(500, 'konfigurasi_belum_lengkap', { hilang: missing });
}

export function createApp({ env = process.env, db = createSupabase(env), now = () => Date.now(), logger = console,
  delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)) }: AppOptions = {}): RequestHandler {
  return async function handle(request) {
    const id = randomUUID();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Request-Id': id, 'X-Content-Type-Options': 'nosniff', Vary: 'Origin',
    };
    const respond = (body: unknown, status = 200): Response =>
      new Response(body === null ? null : JSON.stringify(body), { status, headers });
    try {
      const origin = request.headers.get('origin');
      const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map(value => value.trim());
      if (origin && !allowed.includes(origin)) throw new ApiError(403, 'origin_tidak_diizinkan');
      if (origin) headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Device-Token';
      headers['Access-Control-Expose-Headers'] = 'X-Request-Id';
      if (request.method === 'OPTIONS') return respond(null, 204);
      const url = new URL(request.url);
      const path = url.pathname === '/api/index' && url.searchParams.has('endpoint')
        ? `/api/${url.searchParams.get('endpoint')}` : url.pathname.replace(/\/$/, '');

      function admin(): void {
        requireEnv(env, ['SESSION_SECRET']);
        const match = /^Bearer (\S+)$/.exec(request.headers.get('authorization') || '');
        if (!match || !validToken(match[1], env.SESSION_SECRET, now())) throw new ApiError(401, 'harus_login_admin');
      }
      function readAccess(): void { if (env.PUBLIC_READ === 'false') admin(); }

      if (path === '/api/health') {
        method(request, ['GET']); await db.rpc('dc_health');
        return respond({ ok: true, database: 'connected', version: '1.2.0', server_time: new Date(now()).toISOString() });
      }
      if (path === '/api/login') {
        method(request, ['POST']); requireEnv(env, ['ADMIN_PASSWORD', 'SESSION_SECRET']);
        const body = await jsonBody(request);
        if (typeof body.password !== 'string' || !same(body.password, env.ADMIN_PASSWORD)) {
          await delay(1000); throw new ApiError(401, 'password_salah');
        }
        return respond({ token: makeToken(env.SESSION_SECRET!, now()), expires_in: 43200 });
      }
      if (path === '/api/ingest') {
        method(request, ['POST']); requireEnv(env, ['DEVICE_TOKEN']);
        if (!same(request.headers.get('x-device-token') || '', env.DEVICE_TOKEN)) throw new ApiError(401, 'tidak_diizinkan');
        return respond(await db.rpc('dc_ingest', { p_body: validateReading(await jsonBody(request)) }));
      }
      if (path === '/api/perintah') {
        method(request, ['POST']); admin(); const body = await jsonBody(request);
        if (!isCommandTarget(body.target) || typeof body.nilai !== 'boolean') throw new ApiError(400, 'target_atau_nilai_tidak_valid');
        return respond(await db.rpc('dc_command', { p_target: body.target, p_nilai: body.nilai }));
      }
      if (path === '/api/pengukuran') {
        method(request, ['GET']); readAccess();
        return respond(await db.rpc('dc_snapshot', { p_limit: queryInteger(url, 'limit', 240, 1, 1000) }));
      }
      if (path === '/api/history') {
        method(request, ['GET']); readAccess();
        const range = url.searchParams.get('range') || 'today';
        if (!['today', 'yesterday', '7d', '30d'].includes(range)) throw new ApiError(400, 'range_tidak_valid');
        return respond(await db.rpc('dc_history', { p_range: range }));
      }
      if (path === '/api/settings') {
        method(request, ['GET', 'PUT']);
        if (request.method === 'GET') { readAccess(); return respond(await db.rpc('dc_settings')); }
        admin(); return respond(await db.rpc('dc_set_settings', { p_settings: validateSettings(await jsonBody(request)) }));
      }
      if (path === '/api/alerts') {
        method(request, ['GET', 'POST']);
        if (request.method === 'POST') {
          admin(); const body = await jsonBody(request);
          if (!['acknowledge', 'hide_resolved'].includes(String(body.action)) ||
              (body.action === 'acknowledge' && !/^\d+$/.test(String(body.id)))) throw new ApiError(400, 'aksi_tidak_valid');
          return respond(await db.rpc('dc_alert_action', { p_action: body.action, p_id: body.id ? String(body.id) : null }));
        }
        readAccess(); return respond(await db.rpc('dc_alerts', { p_limit: queryInteger(url, 'limit', 100, 1, 500) }));
      }
      if (path === '/api/activities') {
        method(request, ['GET']); readAccess();
        return respond(await db.rpc('dc_activities', { p_limit: queryInteger(url, 'limit', 100, 1, 500) }));
      }
      throw new ApiError(404, 'endpoint_tidak_ditemukan');
    } catch (error) {
      const known = error instanceof ApiError;
      const status = known ? error.status : 500;
      const details = known ? error.details : undefined;
      if (typeof details?.allow === 'string') headers.Allow = details.allow;
      if (status >= 500) logger.error(JSON.stringify({ request_id: id, status, code: known ? error.code : 'server_error' }));
      return respond({ error: known ? error.code : 'server_error', ...(details ? { details } : {}), request_id: id }, status);
    }
  };
}
