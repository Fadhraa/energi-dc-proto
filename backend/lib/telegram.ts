export type TelegramFetch = typeof fetch;

export interface PendingTelegramAlert {
  id: number;
  channel: number;
  severity: 'warning' | 'critical';
  measured_w: number;
  threshold_w: number;
  resolved: boolean;
  opened_at?: string;
  resolved_at?: string | null;
}

export interface PendingTelegramBatch {
  subscribers: number[];
  channelNames: Record<string, string>;
  items: PendingTelegramAlert[];
}

export interface TelegramWebhookMessage {
  chat?: {
    id?: number;
    type?: string;
    username?: string;
    first_name?: string;
    last_name?: string;
    title?: string;
  };
  from?: {
    username?: string;
    first_name?: string;
    last_name?: string;
  };
  text?: string;
}

export interface TelegramUpdate {
  message?: TelegramWebhookMessage;
}

const DEFAULT_TIMEOUT_MS = 2500;

function formatWibTime(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date) + ' WIB';
}

function formatWatts(value: number): string {
  return `${Number(value).toFixed(1)} W`;
}

export function formatAlertTelegramMessage(
  item: PendingTelegramAlert,
  channelNames: Record<string, string>,
): string {
  const channelLabel = item.channel === 0
    ? 'Total Daya Rumah'
    : `Kanal ${item.channel}${channelNames[String(item.channel)] ? ` (${channelNames[String(item.channel)]})` : ''}`;

  if (item.resolved) {
    return [
      '✅ NORMAL KEMBALI — GridWatch',
      `Lokasi: ${channelLabel}`,
      `Batas aman: ${formatWatts(item.threshold_w)}`,
      `Waktu: ${formatWibTime(item.resolved_at)}`,
    ].join('\n');
  }

  const header = item.severity === 'critical'
    ? '🚨 CRITICAL: OVERLOAD DAYA — GridWatch'
    : '⚠️ WARNING: DAYA MELEBIHI BATAS — GridWatch';

  return [
    header,
    `Lokasi: ${channelLabel}`,
    `Terukur: ${formatWatts(item.measured_w)} (Batas: ${formatWatts(item.threshold_w)})`,
    `Waktu: ${formatWibTime(item.opened_at)}`,
    'Buka dashboard GridWatch untuk memantau atau mematikan relay.',
  ].join('\n');
}

export function parseStartCommandToken(text: unknown): { isStart: boolean; token: string | null } {
  if (typeof text !== 'string') return { isStart: false, token: null };
  const trimmed = text.trim();
  const match = /^\/start(?:@[A-Za-z0-9_]+)?(?:\s+([A-Za-z0-9_-]{16,128}))?$/i.exec(trimmed);
  if (!match) return { isStart: false, token: null };
  return { isStart: true, token: match[1] ?? null };
}

export function extractTelegramDisplayName(msg: TelegramWebhookMessage): {
  username: string | null;
  displayName: string | null;
} {
  const username = msg.from?.username || msg.chat?.username || null;
  const fullName = [msg.from?.first_name || msg.chat?.first_name, msg.from?.last_name || msg.chat?.last_name]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ')
    .trim();
  const displayName = fullName || msg.chat?.title || username || null;
  return { username, displayName };
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: number,
  text: string,
  fetchImpl: TelegramFetch = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const body = await response.json().catch(() => ({ ok: false })) as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
