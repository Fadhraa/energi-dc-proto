import type {
  AuthUser,
  BackendPengukuranResponse,
  ChannelId,
  ChannelReading,
  DeviceStatus,
  GridWatchSettings,
  PowerPoint,
} from "@/types/gridwatch";
import { DEFAULT_CHANNEL_ICONS, DEFAULT_CHANNEL_NAMES } from "./simulation";
import { formatTimeWIB } from "./format";

export class UnauthorizedError extends Error {
  constructor(message = "Sesi berakhir atau tidak sah.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export async function loginWithCredentials(
  username: string,
  password: string,
): Promise<{ ok: true; user: AuthUser } | { ok: false; status: number; message: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ username, password }),
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      user?: AuthUser;
      message?: string;
    };
    if (!res.ok || !data.ok || !data.user) {
      return {
        ok: false,
        status: res.status,
        message: data.message || "Username atau password salah.",
      };
    }
    return { ok: true, user: data.user };
  } catch {
    return {
      ok: false,
      status: 503,
      message: "Server autentikasi tidak dapat dijangkau.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    // Ignore network errors during logout; client state still clears & redirects
  }
}

export async function checkAuthSession(): Promise<{
  status: number;
  authenticated: boolean;
  user: AuthUser | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch("/api/auth/session", {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: res.status, authenticated: false, user: null };
    }
    const data = (await res.json().catch(() => ({}))) as {
      authenticated?: boolean;
      user?: AuthUser;
    };
    if (!data.authenticated || !data.user) {
      return { status: 401, authenticated: false, user: null };
    }
    return { status: 200, authenticated: true, user: data.user };
  } catch {
    return { status: 503, authenticated: false, user: null };
  } finally {
    clearTimeout(timer);
  }
}

export interface BackendHistoryResponse {
  range: string;
  timezone: string;
  energy_kwh: number | null;
  points?: Array<{
    channel: number;
    bucket_start: string;
    bucket_end: string;
    energy_kwh: number | null;
    average_power_w: number | null;
    covered_seconds: number;
  }>;
}

export async function fetchBackendHistory(
  range: "today" | "yesterday" | "7d" | "30d",
): Promise<BackendHistoryResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`/api/backend/history?range=${range}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (res.status === 401) {
      throw new UnauthorizedError();
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as BackendHistoryResponse;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBackendPengukuran(
  limit = 240,
): Promise<BackendPengukuranResponse> {
  const url = `/api/backend/pengukuran?limit=${limit}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (res.status === 401) {
      throw new UnauthorizedError();
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as BackendPengukuranResponse;
  } finally {
    clearTimeout(timer);
  }
}

export async function saveBackendSettings(
  settings: GridWatchSettings,
): Promise<boolean> {
  try {
    const res = await fetch("/api/backend/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({
        totalThresholdW: settings.totalThresholdW,
        channelThresholds: settings.channelThresholds,
        channelNames: settings.channelNames,
        tariffPerKwh: settings.tariffPerKwh,
        cooldownSeconds: settings.cooldownSeconds,
      }),
    });
    if (res.status === 401) {
      throw new UnauthorizedError();
    }
    return res.ok;
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    return false;
  }
}

export async function sendBackendRelayCommand(
  channelId: ChannelId,
  nextState: boolean,
): Promise<{ ok: boolean; unauthorized?: boolean; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch("/api/backend/perintah", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ target: `relay${channelId}`, nilai: nextState }),
      signal: controller.signal,
    });
    if (res.status === 401) {
      return {
        ok: false,
        unauthorized: true,
        error: "Sesi berakhir. Silakan login kembali.",
      };
    }
    if (!res.ok) {
      return { ok: false, error: `Server menolak perintah (${res.status}).` };
    }
    return { ok: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, error: "Timeout menunggu konfirmasi server." };
    }
    return { ok: false, error: "Server tidak dapat dijangkau." };
  } finally {
    clearTimeout(timer);
  }
}

export function mapBackendToState(
  payload: BackendPengukuranResponse,
  settings: GridWatchSettings,
): {
  channels: ChannelReading[];
  deviceStatus: DeviceStatus;
  series: PowerPoint[];
  todayKwh: number;
} {
  const latestByChannel = new Map<
    ChannelId,
    BackendPengukuranResponse["data"][number]
  >();

  for (const row of payload.data || []) {
    if (row.channel >= 1 && row.channel <= 4) {
      latestByChannel.set(row.channel as ChannelId, row);
    }
  }

  const channels: ChannelReading[] = ([1, 2, 3, 4] as ChannelId[]).map((id) => {
    const latest = latestByChannel.get(id);
    const relayKey = `relay${id}`;
    const relayOn = Boolean(payload.perintah?.[relayKey]);

    return {
      id,
      name: settings.channelNames[id] || DEFAULT_CHANNEL_NAMES[id],
      icon: DEFAULT_CHANNEL_ICONS[id],
      voltageV:
        latest && typeof latest.voltage_v === "number"
          ? latest.voltage_v
          : null,
      currentA:
        latest && typeof latest.current_a === "number"
          ? latest.current_a
          : null,
      powerW:
        latest && typeof latest.power_w === "number" ? latest.power_w : null,
      relayOn,
      commandState: "idle",
      lastUpdatedAt: latest?.created_at || null,
      thresholdW: settings.channelThresholds[id],
    };
  });

  // Group readings by rounded 3-second bucket to form a clean time series
  const buckets = new Map<
    string,
    { ts: string; values: Partial<Record<ChannelId, number>> }
  >();

  for (const row of payload.data || []) {
    const ch = row.channel as ChannelId;
    if (ch < 1 || ch > 4) continue;
    const ms = Date.parse(row.created_at);
    if (Number.isNaN(ms)) continue;
    const bucketKey = String(Math.floor(ms / 3000) * 3000);
    const existing = buckets.get(bucketKey) || {
      ts: row.created_at,
      values: {},
    };
    existing.values[ch] = row.power_w;
    buckets.set(bucketKey, existing);
  }

  const sortedBuckets = Array.from(buckets.entries())
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .slice(-24);

  let energyWh = 0;
  const series: PowerPoint[] = sortedBuckets.map(([, bucket], idx, arr) => {
    const ch1W = bucket.values[1] ?? 0;
    const ch2W = bucket.values[2] ?? 0;
    const ch3W = bucket.values[3] ?? 0;
    const ch4W = bucket.values[4] ?? 0;
    const totalW = Number((ch1W + ch2W + ch3W + ch4W).toFixed(2));
    if (idx > 0) {
      const dtSec = Math.min(
        60,
        Math.max(
          0,
          (Date.parse(bucket.ts) - Date.parse(arr[idx - 1][1].ts)) / 1000,
        ),
      );
      energyWh += (totalW * dtSec) / 3600;
    }
    return {
      label: formatTimeWIB(bucket.ts),
      timestamp: bucket.ts,
      totalW,
      ch1W,
      ch2W,
      ch3W,
      ch4W,
      energyKwh: Number((energyWh / 1000).toFixed(3)),
    };
  });

  const deviceStatus: DeviceStatus = {
    online: Boolean(payload.status?.online),
    lastSeen: payload.status?.last_seen || null,
    rssi: payload.status?.rssi ?? null,
    uptimeS: payload.status?.uptime_s ?? null,
    ledOn: Boolean(payload.status?.led_on),
  };

  return {
    channels,
    deviceStatus,
    series,
    todayKwh: Number((energyWh / 1000).toFixed(3)),
  };
}

export interface TelegramStatus {
  configured: boolean;
  connected: boolean;
  botUsername: string;
  telegramUsername: string | null;
  displayName: string | null;
  linkedAt: string | null;
}

export async function fetchTelegramStatus(): Promise<TelegramStatus> {
  const res = await fetch("/api/backend/telegram", {
    method: "GET",
    headers: { Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
  });
  if (res.status === 401) throw new UnauthorizedError();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as TelegramStatus;
}

export async function createTelegramPairingLink(): Promise<{
  url: string;
  botUsername: string;
  expires_at: string;
  expires_in: number;
}> {
  const res = await fetch("/api/backend/telegram", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify({ action: "create_link" }),
  });
  if (res.status === 401) throw new UnauthorizedError();
  const body = (await res.json().catch(() => ({}))) as {
    url?: string;
    botUsername?: string;
    expires_at?: string;
    expires_in?: number;
    error?: string;
  };
  if (!res.ok || !body.url) {
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return {
    url: body.url,
    botUsername: body.botUsername || "GrindWatch_bot",
    expires_at: body.expires_at || "",
    expires_in: body.expires_in ?? 600,
  };
}

export async function sendTelegramTest(): Promise<void> {
  const res = await fetch("/api/backend/telegram", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify({ action: "test" }),
  });
  if (res.status === 401) throw new UnauthorizedError();
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `HTTP ${res.status}`);
  }
}

export async function disconnectTelegram(): Promise<void> {
  const res = await fetch("/api/backend/telegram", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify({ action: "disconnect" }),
  });
  if (res.status === 401) throw new UnauthorizedError();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
