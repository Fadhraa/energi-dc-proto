import type { NextRequest } from "next/server";
import {
  clearSessionCookie,
  getBackendBaseUrl,
  jsonNoStore,
  readSealedSession,
} from "@/lib/server-backend";

export async function POST(request: NextRequest) {
  const session = await readSealedSession(request);
  const backendUrl = getBackendBaseUrl();

  if (session && backendUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      await fetch(`${backendUrl}/api/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: "{}",
        cache: "no-store",
        signal: controller.signal,
      });
    } catch {
      // Best-effort revocation; cookie still gets cleared unconditionally
    } finally {
      clearTimeout(timer);
    }
  }

  return clearSessionCookie(jsonNoStore({ ok: true }, 200));
}
