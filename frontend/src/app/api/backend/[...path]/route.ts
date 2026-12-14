import type { NextRequest } from "next/server";
import {
  clearSessionCookie,
  getBackendBaseUrl,
  jsonNoStore,
  readSealedSession,
} from "@/lib/server-backend";

const ALLOWED_ENDPOINTS = new Set([
  "pengukuran",
  "history",
  "settings",
  "alerts",
  "activities",
  "perintah",
  "telegram",
  "learning",
  "automation",
  "energy",
  "forecast",
]);

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const endpoint = path.length === 1 ? path[0] : "";
  if (!endpoint || !ALLOWED_ENDPOINTS.has(endpoint)) {
    return jsonNoStore({ error: "endpoint_tidak_ditemukan" }, 404);
  }

  const session = await readSealedSession(request);
  if (!session) {
    return clearSessionCookie(jsonNoStore({ error: "tidak_diizinkan" }, 401));
  }

  const backendUrl = getBackendBaseUrl();
  if (!backendUrl) {
    return jsonNoStore({ error: "konfigurasi_belum_lengkap" }, 500);
  }

  const search = request.nextUrl.search || "";
  const targetUrl = `${backendUrl}/api/${endpoint}${search}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const bodyText = hasBody ? await request.text() : undefined;

    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${session.token}`,
        ...(hasBody ? { "Content-Type": "application/json" } : {}),
      },
      ...(hasBody ? { body: bodyText } : {}),
      cache: "no-store",
      signal: controller.signal,
    });

    const data: unknown = await upstream.json().catch(() => ({}));
    const response = jsonNoStore(data, upstream.status);
    if (upstream.status === 401) {
      return clearSessionCookie(response);
    }
    return response;
  } catch {
    return jsonNoStore({ error: "server_tidak_terjangkau" }, 503);
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}
