import type { NextRequest } from "next/server";
import { getAuthSecret, sealSessionCookie } from "@/lib/session-cookie";
import {
  checkBffRateLimit,
  extractClientIp,
  getBackendBaseUrl,
  jsonNoStore,
  mapLoginUpstreamFailure,
  parseLoginBody,
  recordBffAttempt,
  setSessionCookie,
  signBffIpHeaders,
} from "@/lib/server-backend";

export async function POST(request: NextRequest) {
  const backendUrl = getBackendBaseUrl();
  const authSecret = getAuthSecret();
  if (!backendUrl || !authSecret) {
    return jsonNoStore(
      { error: "konfigurasi_belum_lengkap", message: "Konfigurasi autentikasi server belum lengkap." },
      500,
    );
  }

  const clientIp = extractClientIp(request);
  const bffLimit = checkBffRateLimit(clientIp);
  if (bffLimit.locked) {
    return jsonNoStore(
      {
        error: "terlalu_banyak_percobaan",
        message: "Terlalu banyak percobaan login gagal. Coba lagi nanti.",
        retry_after_s: bffLimit.retryAfterS,
      },
      429,
      { "Retry-After": String(bffLimit.retryAfterS) },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonNoStore({ error: "json_tidak_valid", message: "Permintaan login tidak valid." }, 400);
  }

  const parsedBody = parseLoginBody(rawBody);
  if (!parsedBody) {
    return jsonNoStore(
      { error: "username_atau_password_wajib", message: "Username dan password wajib diisi." },
      400,
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await fetch(`${backendUrl}/api/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...signBffIpHeaders(clientIp),
      },
      body: JSON.stringify(parsedBody),
      cache: "no-store",
      signal: controller.signal,
    });

    const data = (await upstream.json().catch(() => ({}))) as {
      token?: string;
      expires_in?: number;
      user?: { username: string; role: "admin" };
      error?: string;
      details?: { retry_after_s?: number };
    };

    if (!upstream.ok || !data.token || !data.user) {
      const mapped = mapLoginUpstreamFailure(upstream.status, data, clientIp);
      const headerRetryAfter = upstream.headers.get("retry-after") || mapped.retryAfter;
      return jsonNoStore(
        mapped.body,
        mapped.status,
        headerRetryAfter ? { "Retry-After": headerRetryAfter } : undefined,
      );
    }

    recordBffAttempt(clientIp, true);
    const exp = Math.floor(Date.now() / 1000) + (data.expires_in || 43200);
    const sealed = await sealSessionCookie(
      {
        token: data.token,
        username: data.user.username,
        role: data.user.role,
        exp,
      },
      authSecret,
    );

    const response = jsonNoStore({ ok: true, user: data.user }, 200);
    return setSessionCookie(response, sealed);
  } catch {
    return jsonNoStore(
      { error: "server_tidak_terjangkau", message: "Server autentikasi tidak dapat dijangkau." },
      503,
    );
  } finally {
    clearTimeout(timer);
  }
}
