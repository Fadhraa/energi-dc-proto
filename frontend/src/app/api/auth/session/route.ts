import type { NextRequest } from "next/server";
import {
  clearSessionCookie,
  getBackendBaseUrl,
  jsonNoStore,
  readSealedSession,
  shouldClearSessionOnStatus,
} from "@/lib/server-backend";

export async function GET(request: NextRequest) {
  const session = await readSealedSession(request);
  const backendUrl = getBackendBaseUrl();

  if (!session || !backendUrl) {
    return clearSessionCookie(jsonNoStore({ authenticated: false }, 401));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const upstream = await fetch(`${backendUrl}/api/session`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      cache: "no-store",
      signal: controller.signal,
    });

    if (!upstream.ok) {
      if (shouldClearSessionOnStatus(upstream.status)) {
        return clearSessionCookie(jsonNoStore({ authenticated: false }, 401));
      }
      return jsonNoStore({ authenticated: false, error: "server_tidak_terjangkau" }, 503);
    }

    const data = (await upstream.json()) as {
      authenticated?: boolean;
      user?: { username: string; role: "admin" };
    };

    if (!data.authenticated || !data.user) {
      return clearSessionCookie(jsonNoStore({ authenticated: false }, 401));
    }

    return jsonNoStore({ authenticated: true, user: data.user }, 200);
  } catch {
    return jsonNoStore({ authenticated: false, error: "server_tidak_terjangkau" }, 503);
  } finally {
    clearTimeout(timer);
  }
}
