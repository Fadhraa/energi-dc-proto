import type { ChannelId, CommandTarget, IngestPayload, RelayReports, RelayTarget, SharedSettings } from './types.js';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: Record<string, unknown>,
  ) { super(code); }
}

function fail(field: string): never {
  throw new ApiError(400, 'payload_tidak_valid', { field });
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== 'object') fail('body');
  return value as Record<string, unknown>;
}

export function integer(value: unknown, min: number, max: number, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) fail(field);
  return value;
}

export function queryInteger(url: URL, key: string, fallback: number, min: number, max: number): number {
  const value = url.searchParams.get(key);
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) fail(key);
  return integer(Number(value), min, max, key);
}

function number(value: unknown, min: number, max: number, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(field);
  return value;
}

export function isCommandTarget(value: unknown): value is CommandTarget {
  return typeof value === 'string' && ['led', 'relay1', 'relay2', 'relay3', 'relay4'].includes(value);
}

export function validateReading(input: unknown): IngestPayload {
  const body = object(input);
  if (!Array.isArray(body.kanal) || body.kanal.length < 1 || body.kanal.length > 4) fail('kanal');
  const seen = new Set<ChannelId>();
  const kanal = body.kanal.map((raw: unknown) => {
    const item = object(raw);
    const ch = integer(item.ch, 1, 4, 'ch') as ChannelId;
    if (seen.has(ch)) fail('kanal_duplikat');
    seen.add(ch);
    const v = number(item.v, -100, 100, 'v');
    const i = number(item.i, -50, 50, 'i');
    const p = number(item.p === undefined ? v * i : item.p, -5000, 5000, 'p');
    let startup: { peak_a: number; duration_ms: number | null } | null = null;
    if (item.startup != null) {
      const s = object(item.startup);
      startup = {
        peak_a: number(s.peak_a, 0, 50, 'startup.peak_a'),
        duration_ms: s.duration_ms == null ? null : number(s.duration_ms, 0, 60000, 'startup.duration_ms'),
      };
    }
    return { ch, v, i, p, temperature_c: item.temperature_c == null ? null : number(item.temperature_c, -55, 125, 'temperature_c'), startup };
  });
  if (body.led_on !== undefined && typeof body.led_on !== 'boolean') fail('led_on');
  const relay_on: RelayReports = {};
  if (body.relay_on !== undefined) {
    for (const [key, value] of Object.entries(object(body.relay_on))) {
      if (!/^relay[1-4]$/.test(key) || typeof value !== 'boolean') fail('relay_on');
      relay_on[key as RelayTarget] = value;
    }
  }
  return {
    kanal, led_on: body.led_on ?? false, relay_on,
    rssi: body.rssi == null ? null : integer(body.rssi, -150, 0, 'rssi'),
    uptime_s: body.uptime_s == null ? null : integer(body.uptime_s, 0, Number.MAX_SAFE_INTEGER, 'uptime_s'),
  };
}

export function validateSettings(input: unknown): SharedSettings {
  const body = object(input);
  const names = object(body.channelNames);
  const thresholds = object(body.channelThresholds);
  const channelNames = {} as Record<ChannelId, string>;
  const channelThresholds = {} as Record<ChannelId, number>;
  for (const id of [1, 2, 3, 4] as const) {
    const name = names[id];
    if (typeof name !== 'string' || !name.trim() || name.length > 60) fail(`channelNames.${id}`);
    channelNames[id] = name.trim();
    channelThresholds[id] = number(thresholds[id], 0, 5000, `channelThresholds.${id}`);
  }
  return {
    channelNames, channelThresholds,
    totalThresholdW: number(body.totalThresholdW, 0, 20000, 'totalThresholdW'),
    tariffPerKwh: number(body.tariffPerKwh, 0, 100000, 'tariffPerKwh'),
    cooldownSeconds: number(body.cooldownSeconds, 5, 3600, 'cooldownSeconds'),
  };
}
