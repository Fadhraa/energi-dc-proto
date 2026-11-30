import { ApiError } from './validation.js';
import type { BackendEnv, Database } from './types.js';

/** Kept below the frontend's 5-second GET deadline from the supplied contract. */
export const DATABASE_TIMEOUT_MS = 4000;

export function createSupabase(env: BackendEnv, fetchImpl: typeof fetch = fetch): Database {
  return {
    async rpc(name, params = {}) {
      if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new ApiError(503, 'konfigurasi_belum_lengkap');
      let base: URL;
      try { base = new URL(env.SUPABASE_URL); } catch { throw new ApiError(503, 'konfigurasi_belum_lengkap'); }
      if (base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) throw new ApiError(503, 'supabase_memerlukan_https');
      const key = env.SUPABASE_SECRET_KEY;
      const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
      if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;
      let response: Response;
      try {
        response = await fetchImpl(`${base.origin}/rest/v1/rpc/${name}`, {
          method: 'POST', headers, body: JSON.stringify(params), signal: AbortSignal.timeout(DATABASE_TIMEOUT_MS),
        });
      } catch { throw new ApiError(503, 'supabase_tidak_terjangkau'); }
      let data: unknown;
      try { data = await response.json(); } catch { throw new ApiError(503, 'respons_database_tidak_valid'); }
      if (!response.ok) throw new ApiError(503, 'database_tidak_tersedia');
      return data;
    },
  };
}
