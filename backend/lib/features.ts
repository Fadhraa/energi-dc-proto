/**
 * Penghubung Device Learning dan otomatisasi dengan API.
 * - runEngine(): dipanggil di /api/ingest setelah data tersimpan.
 * - handleFeatureRoute(): rute /api/learning, /api/automation, /api/energy untuk website.
 * Butuh backend/supabase/fitur-tambahan.sql. Jika belum dijalankan, ingest tetap berhasil seperti biasa.
 */
import { randomUUID } from 'node:crypto';
import {
  applyAction,
  LearningActionError,
  loadState,
  processReading,
  summarize,
  type EventOp,
  type LearningAction,
  type LoadKind,
} from './learning.js';
import { describeRule, evaluateRules, RuleError, validateRuleConfig, type Rule, type ChannelNow } from './automation.js';
import { sendTelegramMessage } from './telegram.js';
import { ApiError } from './validation.js';
import type { ChannelId, Database, IngestPayload } from './types.js';

interface EngineLoad {
  learning: Record<string, { state: unknown; rev: number }>;
  rules: Rule[];
  settings: { totalThresholdW?: number; channelNames?: Record<string, string> } | null;
  perintah: Record<string, boolean>;
}

interface EngineSave {
  conflicts: number[];
  opened: { id: number; channel: number; severity: string; title: string; message: string }[];
  perintah: Record<string, boolean>;
  channelNames: Record<string, string> | null;
  subscribers: number[];
}

export interface EngineOptions {
  db: Database;
  now: number;
  botToken?: string;
  telegramFetch?: typeof fetch;
  logger?: Pick<Console, 'error'>;
}

/** Menjalankan pembelajaran dan aturan untuk satu kiriman. Mengembalikan perintah relay terbaru jika ada yang berubah. */
export async function runEngine(payload: IngestPayload, options: EngineOptions): Promise<Record<string, boolean> | null> {
  const { db, now } = options;
  const loaded = (await db.rpc('dc_engine_load')) as EngineLoad;
  const learning: { channel: number; rev: number; state: unknown }[] = [];
  const events: (EventOp & { channel: number })[] = [];
  const channels = new Map<ChannelId, ChannelNow>();

  for (const item of payload.kanal) {
    const relayOn = payload.relay_on[`relay${item.ch}`] ?? null;
    channels.set(item.ch, { power: item.p, relayOn });
    const row = loaded.learning[String(item.ch)];
    if (!row) continue;
    const before = loadState(row.state);
    const { state, events: ops } = processReading(
      before,
      {
        current: Math.abs(item.i),
        power: Math.abs(item.p),
        voltage: item.v,
        relayOn,
        startup: item.startup ? { peak: item.startup.peak_a, durationMs: item.startup.duration_ms } : null,
      },
      now,
    );
    learning.push({ channel: item.ch, rev: row.rev, state });
    for (const op of ops) events.push({ ...op, channel: item.ch });
  }

  const automation = evaluateRules(loaded.rules ?? [], channels, loaded.perintah ?? {}, loaded.settings ?? {}, now);
  for (const note of automation.notifications) {
    events.push({ op: 'open', channel: note.channel, kind: note.kind as EventOp['kind'], severity: 'info', title: note.title, message: note.message });
    events.push({ op: 'close', channel: note.channel, kind: note.kind as EventOp['kind'] });
  }

  const saved = (await db.rpc('dc_engine_save', {
    p: {
      learning,
      events,
      rules: automation.updates,
      rules_delete: automation.deleted,
      commands: automation.commands,
      logs: automation.logs,
    },
  })) as EngineSave;

  await notifyOpened(options.db, saved, options.botToken, options.telegramFetch);
  return automation.commands.length ? saved.perintah : null;
}

/** Kirim kejadian yang baru terbuka ke Telegram dan tandai sudah dikirim. Kejadian yang masih aktif tidak dikirim ulang. */
async function notifyOpened(
  db: Database,
  saved: Pick<EngineSave, 'opened' | 'channelNames' | 'subscribers'>,
  botToken: string | undefined,
  telegramFetch: typeof fetch | undefined,
): Promise<void> {
  if (!botToken || !saved.opened.length || !saved.subscribers.length) return;
  const names = saved.channelNames ?? {};
  const sent: number[] = [];
  for (const event of saved.opened) {
    const where = event.channel ? names[String(event.channel)] || `Kanal ${event.channel}` : 'Sistem';
    const icon = event.severity === 'critical' ? '🔴' : event.severity === 'warning' ? '🟠' : 'ℹ️';
    const text = `${icon} GridWatch · ${where}\n${event.title}\n${event.message}`;
    let ok = false;
    for (const chatId of saved.subscribers) {
      if (await sendTelegramMessage(botToken, chatId, text, telegramFetch ?? fetch)) ok = true;
    }
    if (ok) sent.push(event.id);
  }
  if (sent.length) await db.rpc('dc_learning_mark_notified', { p_ids: sent });
}

// ---------------------------------------------------------------- rute website

function channelParam(value: unknown): ChannelId {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 4) throw new ApiError(400, 'payload_tidak_valid', { field: 'channel' });
  return n as ChannelId;
}

const FORECAST_MODELS = ['sma7', 'dow', 'linear', 'forest', 'boost'];
const ACTIONS = ['start', 'cancel', 'finish', 'accept_offer', 'dismiss_offer', 'restore', 'apply_observation', 'reset'];
const KINDS: LoadKind[] = ['single', 'multi', 'auto'];

interface LearningRow {
  state: unknown;
  rev: number;
  updated_at: string;
}

interface LearningResponse {
  server_time: string;
  channels: Record<string, LearningRow>;
  events: unknown[];
  samples: unknown[];
}

export async function handleFeatureRoute(
  path: string,
  request: Request,
  url: URL,
  context: {
    db: Database;
    now: () => number;
    body: () => Promise<Record<string, unknown>>;
    botToken?: string;
    telegramFetch?: typeof fetch;
  },
): Promise<unknown | undefined> {
  const { db, now } = context;

  if (path === '/api/learning') {
    if (request.method === 'GET') {
      const raw = url.searchParams.get('channel');
      const channel = raw === null ? null : channelParam(raw);
      const limit = Math.min(1200, Math.max(20, Number(url.searchParams.get('limit')) || 200));
      const data = (await db.rpc('dc_learning', { p_channel: channel, p_limit: limit })) as LearningResponse;
      const time = now();
      const channels: Record<string, unknown> = {};
      for (const [key, row] of Object.entries(data.channels ?? {})) {
        channels[key] = { ...summarize(loadState(row.state), time), updatedAt: row.updated_at };
      }
      return { serverTime: data.server_time, channels, events: data.events ?? [], samples: data.samples ?? [] };
    }
    if (request.method !== 'POST') throw new ApiError(405, 'method_tidak_diizinkan', { allow: 'GET, POST' });
    const body = await context.body();
    if (['read', 'read_all', 'hide_closed'].includes(String(body.action))) {
      if (body.action === 'read' && !/^\d+$/.test(String(body.id))) throw new ApiError(400, 'aksi_tidak_valid');
      return db.rpc('dc_learning_event_action', { p_action: body.action, p_id: body.id ? String(body.id) : null });
    }
    if (!ACTIONS.includes(String(body.action))) throw new ApiError(400, 'aksi_tidak_valid');
    const channel = channelParam(body.channel);
    const action = { action: body.action } as LearningAction;
    if (action.action === 'start') {
      if (!KINDS.includes(body.kind as LoadKind)) throw new ApiError(400, 'payload_tidak_valid', { field: 'kind' });
      action.kind = body.kind as LoadKind;
    }
    // Dua kali percobaan jika bentrok dengan kiriman ESP32 yang sedang diproses.
    for (let attempt = 0; attempt < 3; attempt++) {
      const data = (await db.rpc('dc_learning', { p_channel: channel, p_limit: 1 })) as LearningResponse;
      const row = data.channels?.[String(channel)];
      if (!row) throw new ApiError(503, 'fitur_belum_dipasang');
      let next;
      try {
        next = applyAction(loadState(row.state), action, now());
      } catch (error) {
        if (error instanceof LearningActionError) throw new ApiError(409, error.message);
        throw error;
      }
      const result = (await db.rpc('dc_learning_set', {
        p_channel: channel,
        p_rev: row.rev,
        p_state: next.state,
        p_message: `Kanal ${channel}: ${next.log}`,
      })) as { ok: boolean };
      if (result.ok) return { ok: true, channel: summarize(next.state, now()) };
    }
    throw new ApiError(409, 'sedang_diproses_coba_lagi');
  }

  if (path === '/api/automation') {
    if (request.method === 'GET') return withDescriptions(db, await db.rpc('dc_rule_change', { p_action: 'list', p_id: null, p_config: null, p_state: null }));
    if (request.method !== 'POST') throw new ApiError(405, 'method_tidak_diizinkan', { allow: 'GET, POST' });
    const body = await context.body();
    const action = String(body.action);
    if (action === 'create') {
      let config;
      try {
        config = validateRuleConfig(body.rule);
      } catch (error) {
        if (error instanceof RuleError) throw new ApiError(400, 'payload_tidak_valid', { field: error.message });
        throw error;
      }
      const state = config.kind === 'timer' ? { due: now() + config.value * 60_000 } : {};
      if (config.kind === 'timer') {
        // Satu timer per kanal: timer lama diganti.
        const list = (await db.rpc('dc_rule_change', { p_action: 'list', p_id: null, p_config: null, p_state: null })) as { rules: Rule[] };
        for (const old of list.rules.filter((r) => r.config.kind === 'timer' && r.config.target === config.target)) {
          await db.rpc('dc_rule_change', { p_action: 'delete', p_id: old.id, p_config: null, p_state: null });
        }
      }
      const created = (await db.rpc('dc_rule_change', { p_action: 'create', p_id: randomUUID(), p_config: config, p_state: state })) as { error?: string };
      if (created.error === 'limit') throw new ApiError(409, 'maksimal_32_aturan');
      return withDescriptions(db, created);
    }
    const id = String(body.id ?? '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(400, 'payload_tidak_valid', { field: 'id' });
    if (action === 'delete') return withDescriptions(db, await db.rpc('dc_rule_change', { p_action: 'delete', p_id: id, p_config: null, p_state: null }));
    if (action === 'extend') {
      const list = (await db.rpc('dc_rule_change', { p_action: 'list', p_id: null, p_config: null, p_state: null })) as { rules: Rule[] };
      const rule = list.rules.find((r) => r.id === id && r.config.kind === 'timer');
      if (!rule?.state.due) throw new ApiError(404, 'timer_tidak_ditemukan');
      const minutes = Math.min(120, Math.max(1, Number(body.minutes) || 5));
      const due = Math.max(rule.state.due, now()) + minutes * 60_000;
      return withDescriptions(db, await db.rpc('dc_rule_change', { p_action: 'update_state', p_id: id, p_config: null, p_state: { ...rule.state, due } }));
    }
    throw new ApiError(400, 'aksi_tidak_valid');
  }

  if (path === '/api/forecast') {
    if (request.method === 'GET') {
      return { log: await db.rpc('dc_forecast_log', { p_limit: 300 }) };
    }
    if (request.method !== 'POST') throw new ApiError(405, 'method_tidak_diizinkan', { allow: 'GET, POST' });
    const body = await context.body();
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length > 10) throw new ApiError(400, 'payload_tidak_valid', { field: 'rows' });
    const clean = rows.map((raw) => {
      const row = raw as Record<string, unknown>;
      const kind = String(row.kind);
      const target = String(row.target);
      const model = String(row.model);
      const kwh = row.predicted_kwh;
      const targetOk = kind === 'tomorrow' ? /^\d{4}-\d{2}-\d{2}$/.test(target) : /^\d{4}-\d{2}$/.test(target);
      if (!['tomorrow', 'month_end', 'next_month'].includes(kind) || !targetOk || !FORECAST_MODELS.includes(model)) {
        throw new ApiError(400, 'payload_tidak_valid', { field: 'rows' });
      }
      if (typeof kwh !== 'number' || !Number.isFinite(kwh) || kwh < 0 || kwh > 1e7) throw new ApiError(400, 'payload_tidak_valid', { field: 'predicted_kwh' });
      const detail = row.detail && typeof row.detail === 'object' && JSON.stringify(row.detail).length < 4000 ? row.detail : {};
      return { kind, target, model, predicted_kwh: kwh, detail };
    });
    const month = typeof body.month === 'string' && /^\d{4}-\d{2}$/.test(body.month) ? body.month : null;
    const over = body.over === true && month !== null;
    const saved = await db.rpc('dc_forecast_save', { p: { rows: clean, over, month } });
    // Peringatan anggaran: satu kejadian aktif per bulan. Selama masih aktif, kejadian hanya diperbarui dan tidak dikirim ulang.
    if (over) {
      const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e7 ? value : null);
      const predicted = num(body.predictedKwh);
      const budget = num(body.budgetKwh);
      if (predicted === null || budget === null) throw new ApiError(400, 'payload_tidak_valid', { field: 'predictedKwh' });
      const excess = Math.max(0, predicted - budget);
      const fmt = (x: number) => x.toLocaleString('id-ID', { maximumFractionDigits: 1 });
      const result = (await db.rpc('dc_engine_save', {
        p: {
          events: [
            {
              op: 'open',
              channel: 0,
              kind: 'forecast_budget',
              severity: 'warning',
              title: 'Prediksi melebihi anggaran bulan ini',
              message: `Perkiraan akhir bulan ${fmt(predicted)} kWh, anggaran ${fmt(budget)} kWh. Kelebihan sekitar ${fmt(excess)} kWh.`,
              details: { month, predictedKwh: predicted, budgetKwh: budget },
            },
          ],
        },
      })) as EngineSave;
      await notifyOpened(db, result, context.botToken, context.telegramFetch);
    }
    return saved;
  }

  if (path === '/api/energy') {
    if (request.method === 'GET') {
      const days = Math.min(800, Math.max(1, Number(url.searchParams.get('days')) || 62));
      const [energy, budget] = await Promise.all([
        db.rpc('dc_daily_energy', { p_days: days }),
        db.rpc('dc_extra', { p_key: 'budget', p_value: null }),
      ]);
      return { ...(energy as object), budget: budget ?? null };
    }
    if (request.method !== 'PUT') throw new ApiError(405, 'method_tidak_diizinkan', { allow: 'GET, PUT' });
    const body = await context.body();
    const number = (value: unknown, field: string) => {
      if (value === null || value === undefined || value === '') return null;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e6) throw new ApiError(400, 'payload_tidak_valid', { field });
      return value;
    };
    const budget = { dailyKwh: number(body.dailyKwh, 'dailyKwh'), monthlyKwh: number(body.monthlyKwh, 'monthlyKwh') };
    return { budget: await db.rpc('dc_extra', { p_key: 'budget', p_value: budget }) };
  }

  return undefined;
}

async function withDescriptions(db: Database, data: unknown) {
  const rules = ((data as { rules?: Rule[] }).rules ?? []) as Rule[];
  const settings = (await db.rpc('dc_settings')) as { settings?: { channelNames?: Record<string, string> } } | null;
  const names = settings?.settings?.channelNames ?? {};
  return { rules: rules.map((rule) => ({ ...rule, text: describeRule(rule.config, names) })) };
}
