export const SESSION_COOKIE_NAME = "gw_session";

export const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
};

export interface SealedSessionPayload {
  token: string;
  username: string;
  role: "admin";
  exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export function getAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") {
    return "gridwatch-local-dev-auth-secret-change-in-prod";
  }
  return "";
}

export async function sealSessionCookie(
  payload: SealedSessionPayload,
  secret: string,
): Promise<string> {
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const signature = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(encodedPayload),
  );
  return `${encodedPayload}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function unsealSessionCookie(
  cookieValue: string | undefined,
  secret: string | undefined,
  nowMs = Date.now(),
): Promise<SealedSessionPayload | null> {
  if (!cookieValue || !secret) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  const sigBytes = fromBase64Url(encodedSig);
  const payloadBytes = fromBase64Url(encodedPayload);
  if (!sigBytes || !payloadBytes) return null;

  try {
    const key = await importHmacKey(secret);
    const validSig = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      encoder.encode(encodedPayload),
    );
    if (!validSig) return null;

    const raw: unknown = JSON.parse(decoder.decode(payloadBytes));
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Record<string, unknown>;
    if (
      typeof obj.token !== "string" ||
      !obj.token ||
      typeof obj.username !== "string" ||
      !obj.username ||
      obj.role !== "admin" ||
      typeof obj.exp !== "number" ||
      !Number.isSafeInteger(obj.exp)
    ) {
      return null;
    }

    if (obj.exp <= nowMs / 1000 || obj.exp > nowMs / 1000 + 12 * 3600 + 60) {
      return null;
    }

    return {
      token: obj.token,
      username: obj.username,
      role: "admin",
      exp: obj.exp,
    };
  } catch {
    return null;
  }
}
