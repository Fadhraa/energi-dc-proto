import { createHmac } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  getAuthSecret,
  NO_STORE_HEADERS,
  SESSION_COOKIE_NAME,
  unsealSessionCookie,
  type SealedSessionPayload,
} from "./session-cookie";

const bffLoginAttempts = new Map<string, { count: number; windowStart: number; lockedUntil: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const BFF_MAX_ATTEMPTS = 10;

export function getBackendBaseUrl(): string | null {
  const raw = (process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_URL || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function extractClientIp(request: NextRequest): string {
  const xReal = request.headers.get("x-real-ip")?.trim();
  if (xReal) return xReal.slice(0, 64);
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  return "unknown";
}

export function signBffIpHeaders(ip: string): Record<string, string> {
  const secret = process.env.BFF_PROXY_SECRET?.trim();
  if (!secret) return {};
  const sig = createHmac("sha256", secret).update(`bff-ip:${ip}`).digest("base64url");
  return {
    "x-bff-client-ip": ip,
    "x-bff-sig": sig,
  };
}

export function checkBffRateLimit(ip: string, nowMs = Date.now()): { locked: boolean; retryAfterS: number } {
  if (ip === "unknown") return { locked: false, retryAfterS: 0 };
  const rec = bffLoginAttempts.get(ip);
  if (!rec) return { locked: false, retryAfterS: 0 };
  if (rec.lockedUntil > nowMs) {
    return { locked: true, retryAfterS: Math.max(1, Math.ceil((rec.lockedUntil - nowMs) / 1000)) };
  }
  if (nowMs - rec.windowStart >= WINDOW_MS) {
    bffLoginAttempts.delete(ip);
  }
  return { locked: false, retryAfterS: 0 };
}

export function recordBffAttempt(ip: string, success: boolean, nowMs = Date.now()): void {
  if (ip === "unknown") return;
  if (success) {
    bffLoginAttempts.delete(ip);
    return;
  }
  const existing = bffLoginAttempts.get(ip);
  if (!existing || nowMs - existing.windowStart >= WINDOW_MS) {
    bffLoginAttempts.set(ip, { count: 1, windowStart: nowMs, lockedUntil: 0 });
    return;
  }
  const nextCount = existing.count + 1;
  existing.count = nextCount;
  if (nextCount >= BFF_MAX_ATTEMPTS) {
    existing.lockedUntil = nowMs + WINDOW_MS;
  }
}

export function parseLoginBody(raw: unknown): { username: string; password: string } | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.username !== "string" ||
    !obj.username.trim() ||
    typeof obj.password !== "string" ||
    !obj.password
  ) {
    return null;
  }
  return { username: obj.username.trim(), password: obj.password };
}

export function mapLoginUpstreamFailure(
  upstreamStatus: number,
  data: { error?: string; details?: { retry_after_s?: number } },
  clientIp: string,
  nowMs = Date.now(),
): {
  status: number;
  body: { error: string; message: string; retry_after_s?: number };
  retryAfter?: string;
} {
  if (upstreamStatus >= 500) {
    return {
      status: 503,
      body: {
        error: "server_tidak_terjangkau",
        message: "Server autentikasi sedang bermasalah. Coba lagi sebentar.",
      },
    };
  }
  if (upstreamStatus === 429) {
    const retryAfter = data.details?.retry_after_s ? String(data.details.retry_after_s) : undefined;
    return {
      status: 429,
      body: {
        error: data.error || "terlalu_banyak_percobaan",
        retry_after_s: data.details?.retry_after_s,
        message: "Terlalu banyak percobaan login gagal. Coba lagi dalam beberapa menit.",
      },
      retryAfter,
    };
  }
  recordBffAttempt(clientIp, false, nowMs);
  return {
    status: upstreamStatus === 400 ? 400 : 401,
    body: {
      error: data.error || "login_gagal",
      message: "Username atau password salah.",
    },
  };
}

export function shouldClearSessionOnStatus(status: number): boolean {
  return status === 401 || status === 403;
}

export function jsonNoStore(body: unknown, status = 200, extraHeaders?: Record<string, string>): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      ...NO_STORE_HEADERS,
      ...(extraHeaders || {}),
    },
  });
}

export function setSessionCookie(response: NextResponse, sealedValue: string): NextResponse {
  response.cookies.set(SESSION_COOKIE_NAME, sealedValue, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 43200,
  });
  return response;
}

export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  });
  return response;
}

export async function readSealedSession(request: NextRequest): Promise<SealedSessionPayload | null> {
  const secret = getAuthSecret();
  if (!secret) return null;
  const rawCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  return unsealSessionCookie(rawCookie, secret);
}
