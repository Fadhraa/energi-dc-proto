// Server tiruan di browser untuk Mode Simulasi (demo).
// Semua angka di sini adalah data contoh yang dibuat dari rumus sederhana, bukan hasil pengukuran atau hasil algoritma server.
// Tujuannya hanya agar tampilan fitur bisa dicoba tanpa ESP32 dan backend.
import type { ChannelId } from "@/types/gridwatch";
import { simulateRows } from "./forecast/simulation";
import {
  FeatureError,
  type ForecastLogRow,
  type ForecastSaveBody,
  type Band,
  type ChannelLearning,
  type EnergyResponse,
  type LearningEvent,
  type LearningResponse,
  type Rule,
  type RuleConfig,
} from "./features-api";

const VOLTAGE = 220.4;
const STEP_MS = 3000;
const IDS: ChannelId[] = [1, 2, 3, 4];

/** Pola arus contoh (A). Dibuat konsisten dengan daya contoh di Dashboard mode simulasi. */
const DEMO_PATTERNS: Record<ChannelId, number[]> = {
  1: [0.27, 0.54, 0.78],
  2: [0.39],
  3: [1.52],
  4: [],
};
const DEMO_KIND: Record<ChannelId, ChannelLearning["kind"]> = { 1: "multi", 2: "single", 3: "single", 4: "auto" };

// Pseudo-acak deterministik supaya grafik tidak melompat setiap polling.
function hash(n: number): number {
  let x = Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Rumus yang sama dengan server: rentang = median ± 3 × skala, skala = max(5% median, 1,4826 × MAD, lantai). */
function makeBand(center: number, floor: number): Band {
  const mad = center * 0.012;
  const scale = Math.max(0.05 * center, 1.4826 * mad, floor);
  return { median: center, mad, scale, low: center - 3 * scale, high: center + 3 * scale };
}

function currentAt(channel: ChannelId, t: number): number {
  const patterns = patternsFor(channel);
  if (patterns.length === 0 && !calibrating.has(channel)) return 0;
  if (patterns.length === 0) return DEMO_PATTERNS[1][1]!;
  const slot = Math.floor(t / 90_000);
  const base = patterns[Math.floor(hash(slot * 7 + channel) * patterns.length)]!;
  return Math.max(0, base * (1 + (hash(Math.floor(t / STEP_MS) * 13 + channel) - 0.5) * 0.04));
}

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

interface Calibration {
  startedAt: number;
  kind: ChannelLearning["kind"];
}
const calibrating = new Map<ChannelId, Calibration>();
const learned = new Map<ChannelId, number[]>(); // pola hasil kalibrasi demo
const closedEventIds = new Set<string>();
const readEventIds = new Set<string>();
let hideClosed = false;

function patternsFor(channel: ChannelId): number[] {
  return learned.get(channel) ?? DEMO_PATTERNS[channel];
}

function buildChannel(channel: ChannelId, now: number): ChannelLearning {
  const kind = calibrating.get(channel)?.kind ?? DEMO_KIND[channel];
  const rules = { bandWidth: 3, relativeFloor: 0.05, windowSize: 5, windowTrigger: 3, minSilhouette: 0.7, startupSkipMs: 6000 };
  const base = {
    kind,
    message: null as string | null,
    canRestore: false,
    offer: null,
    rules,
    serverTime: now,
    updatedAt: new Date(now).toISOString(),
    observation: null,
  };
  const emptyDetection = { window: [], currentPattern: null, switches: 0, last: null, open: [] as string[] };
  const emptyStartup = { examples: 0, needed: 6, baseline: null, last: null };

  const cal = calibrating.get(channel);
  if (cal) {
    const target = cal.kind === "single" ? 20 : 60;
    const collected = Math.min(target, Math.floor((now - cal.startedAt) / STEP_MS));
    const seen = [...new Set(Array.from({ length: collected }, (_, k) => round(currentAt(channel, cal.startedAt + k * STEP_MS), 2)))];
    return {
      ...base,
      status: "calibrating",
      calibration: { startedAt: cal.startedAt, collected, target, canFinish: collected >= 20, preview: seen.slice(0, 4) },
      profile: null,
      detection: emptyDetection,
      startup: emptyStartup,
    };
  }

  const centers = patternsFor(channel);
  if (centers.length === 0) {
    return { ...base, status: "empty", calibration: null, profile: null, detection: emptyDetection, startup: emptyStartup };
  }

  const patterns = centers.map((c, index) => {
    const current = makeBand(c, 0.002);
    const power = makeBand(c * VOLTAGE, 0.01);
    return { index, current, power, anchor: current, n: 40 };
  });

  const t = Math.floor(now / STEP_MS) * STEP_MS;
  const window = Array.from({ length: 5 }, () => 0);
  const i = currentAt(channel, t);
  const currentPattern = patterns.findIndex((p) => i >= p.current.low && i <= p.current.high);

  let switches = 0;
  let previous = -1;
  for (let k = 0; k < 40; k++) {
    const at = t - (39 - k) * STEP_MS;
    const idx = patterns.findIndex((p) => currentAt(channel, at) >= p.current.low && currentAt(channel, at) <= p.current.high);
    if (previous !== -1 && idx !== previous) switches++;
    previous = idx;
  }

  const startupBaseline = makeBand(i * 2.4 || 0.5, 0.005);
  return {
    ...base,
    status: "active",
    calibration: null,
    profile: {
      createdAt: now - 6 * 3600_000,
      source: "calibration",
      samples: centers.length > 1 ? 60 : 20,
      silhouette: centers.length > 1 ? 0.97 : null,
      patterns,
    },
    detection: {
      window,
      currentPattern: currentPattern >= 0 ? currentPattern : null,
      switches,
      last: { t, i, p: i * VOLTAGE, pattern: currentPattern >= 0 ? currentPattern : null, abnormal: false },
      open: channel === 2 && !closedEventIds.has("demo-ev-2") ? ["pattern"] : [],
    },
    startup: {
      examples: 6,
      needed: 6,
      baseline: startupBaseline,
      last: { peak: round(startupBaseline.median * 1.03, 2), durationMs: 180, t: now - 40 * 60_000 },
    },
    observation: {
      startedAt: now - 5.4 * 3600_000,
      hours: 5.4,
      targetHours: 48,
      normal: 5800,
      abnormal: channel === 2 ? 14 : 0,
      events: channel === 2 ? 1 : 0,
      done: false,
      review: { ready: false, reason: "Pengamatan belum selesai.", patterns: [] },
    },
  };
}

function buildEvents(now: number): LearningEvent[] {
  const events: LearningEvent[] = [
    {
      id: "demo-ev-2",
      channel: 2,
      kind: "pattern",
      severity: "warning",
      title: "Pola arus berbeda dari biasanya",
      message: "Arus beberapa kali di luar rentang normal. Ini contoh kejadian untuk melihat tampilan.",
      details: {},
      openedAt: new Date(now - 25 * 60_000).toISOString(),
      lastSeenAt: new Date(now - 2 * 60_000).toISOString(),
      closedAt: closedEventIds.has("demo-ev-2") ? new Date(now - 60_000).toISOString() : null,
      readAt: readEventIds.has("demo-ev-2") ? new Date(now - 60_000).toISOString() : null,
    },
    {
      id: "demo-ev-1",
      channel: 3,
      kind: "startup",
      severity: "info",
      title: "Lonjakan saat menyala melebihi biasanya",
      message: "Contoh kejadian lama yang sudah selesai.",
      details: {},
      openedAt: new Date(now - 3 * 3600_000).toISOString(),
      lastSeenAt: new Date(now - 3 * 3600_000).toISOString(),
      closedAt: new Date(now - 2.9 * 3600_000).toISOString(),
      readAt: new Date(now - 2.9 * 3600_000).toISOString(),
    },
  ];
  return hideClosed ? events.filter((e) => !e.closedAt) : events;
}

function demoLearning(channel?: ChannelId, limit = 200): LearningResponse {
  const now = Date.now();
  const channels: Record<string, ChannelLearning> = {};
  for (const id of IDS) channels[String(id)] = buildChannel(id, now);
  const end = Math.floor(now / STEP_MS) * STEP_MS;
  const count = Math.min(limit, 120);
  const samples = channel
    ? Array.from({ length: count }, (_, k) => {
        const at = end - (count - 1 - k) * STEP_MS;
        const i = currentAt(channel, at);
        return { t: new Date(at).toISOString(), i: round(i, 4), p: round(i * VOLTAGE, 2), relay: patternsFor(channel).length > 0 || calibrating.has(channel) };
      })
    : [];
  return { serverTime: new Date(now).toISOString(), channels, events: buildEvents(now), samples };
}

function demoLearningAction(body: { action: string; channel?: ChannelId; kind?: string; id?: string }) {
  const channel = body.channel;
  switch (body.action) {
    case "start": {
      if (!channel) throw new FeatureError(400, "payload_tidak_valid");
      const kind = (["single", "multi", "auto"] as const).find((k) => k === body.kind) ?? "auto";
      calibrating.set(channel, { startedAt: Date.now(), kind });
      return { ok: true as const };
    }
    case "cancel": {
      if (channel) calibrating.delete(channel);
      return { ok: true as const };
    }
    case "finish": {
      if (!channel) throw new FeatureError(400, "payload_tidak_valid");
      const cal = calibrating.get(channel);
      if (!cal) throw new FeatureError(400, "tidak_sedang_kalibrasi");
      const collected = Math.floor((Date.now() - cal.startedAt) / STEP_MS);
      const seen: number[] = [];
      for (let k = 0; k < Math.min(collected, 60); k++) seen.push(currentAt(channel, cal.startedAt + k * STEP_MS));
      // Demo: kanal 4 tidak punya pola contoh, jadi hasilnya satu pola tetap agar tampilan hasil bisa dilihat.
      learned.set(channel, DEMO_PATTERNS[channel].length ? (cal.kind === "single" ? [median(seen)] : DEMO_PATTERNS[channel]) : [0.45]);
      calibrating.delete(channel);
      return { ok: true as const };
    }
    case "read":
      if (body.id) readEventIds.add(body.id);
      return { ok: true as const };
    case "hide_closed":
      hideClosed = true;
      return { ok: true as const };
    default:
      throw new FeatureError(400, "demo_tidak_tersedia");
  }
}

// ---------- Aturan & timer ----------

let rules: Rule[] = [
  {
    id: "demo-rule-1",
    config: { kind: "schedule", target: 2, source: 2, action: "off", value: 0, time: "22:00", priority: 2 },
    state: {},
    text: "",
  },
  {
    id: "demo-rule-2",
    config: { kind: "total", target: 3, source: 3, action: "off", value: 600, time: "00:00", priority: 2 },
    state: {},
    text: "",
  },
];
let ruleSeq = 0;

function describe(config: RuleConfig): string {
  const n = (id: number) => `Kanal ${id}`;
  const action = config.action === "on" ? "nyalakan" : config.action === "off" ? "matikan" : "beri tahu";
  switch (config.kind) {
    case "timer":
      return `Matikan ${n(config.target)} setelah ${config.value} menit`;
    case "schedule":
      return `Setiap hari ${config.time} WIB, ${action} ${n(config.target)}`;
    case "power":
      return `Jika ${n(config.target)} > ${config.value} W, ${action}`;
    case "total":
      return `Jika total daya > ${config.value} W, ${config.action === "notify" ? "beri tahu" : `matikan ${n(config.target)}`}`;
    case "energy":
      return `Jika energi ${n(config.target)} hari ini > ${config.value} Wh, ${action}`;
    case "relay":
      return `Saat ${n(config.source)} menyala, ${action} ${n(config.target)}`;
    case "shed":
      return `${n(config.target)} boleh dimatikan saat total melewati batas (prioritas ${config.priority})`;
  }
}

function listRules(): Rule[] {
  // Timer demo hanya menghitung mundur. Setelah habis, ia dihapus dan relay tidak diubah.
  rules = rules.filter((r) => !(r.config.kind === "timer" && r.state.due && r.state.due < Date.now() - 1500));
  return rules.map((r) => ({ ...r, text: describe(r.config) }));
}

function demoRules() {
  return { rules: listRules() };
}

function demoRuleAction(body: Record<string, unknown>) {
  const action = body.action;
  if (action === "create") {
    const config = body.rule as RuleConfig | undefined;
    if (!config || typeof config.kind !== "string") throw new FeatureError(400, "payload_tidak_valid");
    if (config.kind === "timer") {
      if (!(config.value >= 1 && config.value <= 1440)) throw new FeatureError(400, "payload_tidak_valid");
      rules = rules.filter((r) => !(r.config.kind === "timer" && r.config.target === config.target));
      rules.push({ id: `demo-timer-${++ruleSeq}`, config, state: { due: Date.now() + config.value * 60_000 }, text: "" });
    } else {
      if (rules.length >= 32) throw new FeatureError(400, "maksimal_32_aturan");
      rules.push({ id: `demo-rule-x${++ruleSeq}`, config, state: {}, text: "" });
    }
  } else if (action === "delete") {
    rules = rules.filter((r) => r.id !== body.id);
  } else if (action === "extend") {
    const rule = rules.find((r) => r.id === body.id);
    if (!rule || rule.config.kind !== "timer") throw new FeatureError(404, "timer_tidak_ditemukan");
    const minutes = Number(body.minutes) || 5;
    rule.state = { ...rule.state, due: (rule.state.due ?? Date.now()) + minutes * 60_000 };
  } else {
    throw new FeatureError(400, "payload_tidak_valid");
  }
  return { rules: listRules() };
}

// ---------- Energi ----------
// Histori simulasi 540 hari dibuat oleh lib/forecast/simulation.ts. Ini data contoh, bukan data perangkat.

let budget: EnergyResponse["budget"] = { dailyKwh: 4.5, monthlyKwh: 130 };

function wibDay(ms: number): string {
  return new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
}

function demoEnergy(days = 62): EnergyResponse {
  const now = Date.now();
  const today = wibDay(now);
  const secondsToday = Math.max(60, Math.floor(((now + 7 * 3600_000) % 86_400_000) / 1000));
  return { timezone: "Asia/Jakarta", today, days: simulateRows(today, secondsToday, days), budget };
}

function demoSaveBudget(next: NonNullable<EnergyResponse["budget"]>) {
  budget = { ...next };
  return { budget };
}

// Prediksi yang "tersimpan" di demo hanya hidup di memori halaman ini.
const demoForecastLog: ForecastLogRow[] = [];

function demoForecastSave(body: ForecastSaveBody) {
  return { saved: body.rows.length };
}

export const featuresDemo = {
  forecastLog: () => ({ log: demoForecastLog }),
  forecastSave: demoForecastSave,
  learning: demoLearning,
  learningAction: demoLearningAction,
  rules: demoRules,
  ruleAction: demoRuleAction,
  energy: demoEnergy,
  saveBudget: demoSaveBudget,
};
