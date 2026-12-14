/**
 * Mesin aturan otomatisasi GridWatch. Dijalankan di server setiap kiriman ESP32 (sekitar tiap 3 detik),
 * jadi aturan tetap berjalan walau website ditutup. Jika ESP32 tidak mengirim data, aturan ikut tertunda.
 *
 * Jenis aturan:
 * - timer     : matikan kanal setelah N menit.
 * - schedule  : nyalakan/matikan/beri tahu pada jam tertentu setiap hari (WIB).
 * - power     : jika daya kanal > nilai (W) selama 2 bacaan, matikan atau beri tahu.
 * - total     : jika total 4 kanal > nilai (W) selama 2 bacaan, matikan kanal target atau beri tahu.
 * - energy    : jika energi kanal hari ini > nilai (Wh), matikan atau beri tahu. Reset pukul 00.00 WIB.
 * - relay     : saat kanal sumber baru menyala, nyalakan/matikan kanal target.
 * - shed      : kanal boleh dimatikan otomatis saat total melewati batas total di Pengaturan.
 *               Prioritas 3 dimatikan lebih dulu, lalu 2, lalu 1. Satu kanal per bacaan.
 */
import type { ChannelId } from './types.js';

export type RuleKind = 'timer' | 'schedule' | 'power' | 'total' | 'energy' | 'relay' | 'shed';
export type RuleAction = 'on' | 'off' | 'notify';

export interface RuleConfig {
  kind: RuleKind;
  target: ChannelId;
  source: ChannelId;
  action: RuleAction;
  /** menit (timer), W (power/total), Wh (energy). */
  value: number;
  /** HH:MM WIB untuk schedule. */
  time: string;
  /** 1 = paling penting, 3 = dimatikan lebih dulu (shed). */
  priority: 1 | 2 | 3;
}

export interface RuleState {
  due?: number;
  over?: number;
  armed?: boolean;
  day?: string;
  wh?: number;
  lastT?: number;
  lastP?: number;
  sourceOn?: boolean | null;
  lastFired?: number;
}

export interface Rule {
  id: string;
  config: RuleConfig;
  state: RuleState;
}

export interface ChannelNow {
  power: number;
  relayOn: boolean | null;
}

export interface AutomationResult {
  commands: { target: string; value: boolean }[];
  logs: { channel: number; message: string; tone: string }[];
  notifications: { channel: number; kind: string; title: string; message: string }[];
  updates: { id: string; state: RuleState }[];
  deleted: string[];
}

/** Tanggal dan menit dalam WIB (UTC+7, tanpa musim panas). */
export function wib(now: number): { day: string; minutes: number } {
  const shifted = new Date(now + 7 * 3600_000);
  return { day: shifted.toISOString().slice(0, 10), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h! * 60 + m!;
}

const ACTION_TEXT: Record<RuleAction, string> = { on: 'dinyalakan', off: 'dimatikan', notify: 'diberi peringatan' };

export function describeRule(config: RuleConfig, names: Record<string, string> = {}): string {
  const name = (id: number) => names[String(id)] || `Kanal ${id}`;
  const action = config.action === 'on' ? 'nyalakan' : config.action === 'off' ? 'matikan' : 'beri tahu';
  switch (config.kind) {
    case 'timer':
      return `Matikan ${name(config.target)} setelah ${config.value} menit`;
    case 'schedule':
      return `Setiap hari ${config.time} WIB, ${action} ${config.action === 'notify' ? `tentang ${name(config.target)}` : name(config.target)}`;
    case 'power':
      return `Jika ${name(config.target)} > ${config.value} W, ${action}`;
    case 'total':
      return `Jika total daya > ${config.value} W, ${config.action === 'notify' ? 'beri tahu' : `matikan ${name(config.target)}`}`;
    case 'energy':
      return `Jika energi ${name(config.target)} hari ini > ${config.value} Wh, ${action}`;
    case 'relay':
      return `Saat ${name(config.source)} menyala, ${action} ${name(config.target)}`;
    case 'shed':
      return `${name(config.target)} boleh dimatikan saat total melewati batas (prioritas ${config.priority})`;
  }
}

export function evaluateRules(
  rules: readonly Rule[],
  channels: ReadonlyMap<ChannelId, ChannelNow>,
  commandsNow: Record<string, boolean>,
  settings: { totalThresholdW?: number; channelNames?: Record<string, string> },
  now: number,
): AutomationResult {
  const result: AutomationResult = { commands: [], logs: [], notifications: [], updates: [], deleted: [] };
  const handled = new Set<number>();
  const names = settings.channelNames ?? {};
  const name = (id: number) => names[String(id)] || `Kanal ${id}`;
  const clock = wib(now);
  const total = channels.size === 4 ? [...channels.values()].reduce((sum, ch) => sum + ch.power, 0) : null;

  const fire = (rule: Rule, reason: string): boolean => {
    const { action, target } = rule.config;
    if (action === 'notify') {
      result.notifications.push({ channel: target, kind: `automation:${rule.id.slice(0, 8)}`, title: reason, message: describeRule(rule.config, names) });
      return true;
    }
    if (handled.has(target)) return false;
    handled.add(target);
    const desired = action === 'on';
    if (commandsNow[`relay${target}`] !== desired) result.commands.push({ target: `relay${target}`, value: desired });
    result.logs.push({ channel: target, message: `${name(target)} ${ACTION_TEXT[action]} otomatis: ${reason}`, tone: action === 'off' ? 'warning' : 'normal' });
    return true;
  };

  const ordered = [...rules].sort((a, b) => {
    const rank = (r: Rule) => (r.config.kind === 'timer' ? 0 : r.config.kind === 'shed' ? 2 : 1);
    return rank(a) - rank(b) || b.config.priority - a.config.priority;
  });
  let shedDone = false;

  for (const rule of ordered) {
    const config = rule.config;
    const state: RuleState = { ...rule.state };
    const target = channels.get(config.target);
    switch (config.kind) {
      case 'timer':
        if (state.due !== undefined && state.due <= now) {
          fire(rule, `timer ${config.value} menit selesai`);
          result.deleted.push(rule.id);
          continue;
        }
        break;
      case 'schedule': {
        const start = minutesOf(config.time);
        // Toleransi 3 menit kalau kiriman ESP32 sempat terlambat.
        if (state.day !== clock.day && clock.minutes >= start && clock.minutes < start + 3) {
          fire(rule, `jadwal ${config.time} WIB`);
          state.day = clock.day;
          state.lastFired = now;
        }
        break;
      }
      case 'power':
      case 'total': {
        const value = config.kind === 'total' ? total : target?.power ?? null;
        if (value === null) break;
        if (value > config.value) {
          state.over = (state.over ?? 0) + 1;
          if (state.over >= 2 && state.armed !== false) {
            const label = config.kind === 'total' ? 'total daya' : `daya ${name(config.target)}`;
            if (fire(rule, `${label} ${value.toFixed(2)} W melewati ${config.value} W`)) {
              state.armed = false;
              state.lastFired = now;
            }
          }
        } else {
          state.over = 0;
          state.armed = true;
        }
        break;
      }
      case 'energy': {
        if (!target) break;
        if (state.day !== clock.day) {
          state.day = clock.day;
          state.wh = 0;
          state.armed = true;
          state.lastT = undefined;
        }
        if (state.lastT !== undefined && state.lastP !== undefined && now - state.lastT > 0 && now - state.lastT <= 10_000) {
          state.wh = (state.wh ?? 0) + ((state.lastP + target.power) / 2) * ((now - state.lastT) / 3_600_000);
        }
        state.lastT = now;
        state.lastP = target.power;
        if ((state.wh ?? 0) >= config.value && state.armed !== false) {
          if (fire(rule, `energi hari ini ${(state.wh ?? 0).toFixed(2)} Wh melewati ${config.value} Wh`)) {
            state.armed = false;
            state.lastFired = now;
          }
        }
        break;
      }
      case 'relay': {
        const source = channels.get(config.source);
        const on = source ? (source.relayOn ?? commandsNow[`relay${config.source}`] ?? null) : null;
        if (on === null) break;
        if (on && state.sourceOn === false) {
          fire(rule, `${name(config.source)} menyala`);
          state.lastFired = now;
        }
        state.sourceOn = on;
        break;
      }
      case 'shed': {
        const limit = settings.totalThresholdW ?? 0;
        if (total === null || limit <= 0) break;
        if (total > limit) {
          state.over = (state.over ?? 0) + 1;
          const isOn = commandsNow[`relay${config.target}`] === true && (target?.power ?? 0) > 0;
          if (!shedDone && state.over >= 2 && isOn) {
            if (fire(rule, `total ${total.toFixed(2)} W melewati batas ${limit} W (prioritas ${config.priority})`)) {
              shedDone = true;
              state.lastFired = now;
            }
          }
        } else state.over = 0;
        break;
      }
    }
    if (JSON.stringify(state) !== JSON.stringify(rule.state)) result.updates.push({ id: rule.id, state });
  }
  return result;
}

export class RuleError extends Error {}

const KINDS: RuleKind[] = ['timer', 'schedule', 'power', 'total', 'energy', 'relay', 'shed'];

/** Memeriksa aturan dari website. Mengembalikan config yang sudah bersih. */
export function validateRuleConfig(input: unknown): RuleConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RuleError('rule');
  const raw = input as Record<string, unknown>;
  const kind = raw.kind as RuleKind;
  if (!KINDS.includes(kind)) throw new RuleError('kind');
  const channel = (value: unknown, field: string) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 4) throw new RuleError(field);
    return value as ChannelId;
  };
  const target = channel(raw.target, 'target');
  const source = kind === 'relay' ? channel(raw.source, 'source') : target;
  if (kind === 'relay' && source === target) throw new RuleError('source');
  const action = raw.action as RuleAction;
  if (!['on', 'off', 'notify'].includes(action)) throw new RuleError('action');
  if ((kind === 'timer' || kind === 'shed') && action !== 'off') throw new RuleError('action');
  if (['power', 'total', 'energy'].includes(kind) && action === 'on') throw new RuleError('action');
  if (kind === 'relay' && action === 'notify') throw new RuleError('action');
  let value = 0;
  if (kind === 'timer') {
    if (typeof raw.value !== 'number' || !Number.isInteger(raw.value) || raw.value < 1 || raw.value > 1440) throw new RuleError('value');
    value = raw.value;
  } else if (['power', 'total', 'energy'].includes(kind)) {
    if (typeof raw.value !== 'number' || !Number.isFinite(raw.value) || raw.value <= 0 || raw.value > 1e6) throw new RuleError('value');
    value = raw.value;
  }
  const time = kind === 'schedule' ? String(raw.time ?? '') : '00:00';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RuleError('time');
  const priority = kind === 'shed' ? Number(raw.priority) : 2;
  if (![1, 2, 3].includes(priority)) throw new RuleError('priority');
  return { kind, target, source, action, value, time, priority: priority as 1 | 2 | 3 };
}
