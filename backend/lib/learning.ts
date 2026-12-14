/**
 * Device Learning GridWatch (berjalan di server, dipanggil setiap kiriman ESP32).
 *
 * Ringkasnya:
 * 1. Kalibrasi mengumpulkan contoh arus (A) dan daya (W) saat beban bekerja normal.
 * 2. Contoh dikelompokkan menjadi 1–4 pola (misalnya kecepatan kipas) dengan K-Means 1 dimensi.
 * 3. Tiap pola punya rentang normal: median ± 3 × skala, skala = max(5% median, 1,4826 × MAD, batas bawah).
 * 4. Bacaan di luar semua rentang dihitung menyimpang. Peringatan muncul jika 3 dari 5 bacaan terakhir menyimpang.
 * 5. Profil tidak berubah sendiri. Pola baru, pemulihan, dan pembaruan dari pengamatan selalu lewat persetujuan pengguna.
 *
 * File ini tidak menyentuh database. Semua fungsi menerima state lama dan mengembalikan state baru.
 */

export type LoadKind = 'single' | 'multi' | 'auto';
export type LearningStatus = 'empty' | 'calibrating' | 'active' | 'failed';
export type EventKind =
  | 'pattern'
  | 'relay_zero'
  | 'relay_leak'
  | 'startup'
  | 'drift'
  | 'startup_drift'
  | 'new_pattern'
  | 'observation';

export interface Band {
  median: number;
  mad: number;
  scale: number;
  low: number;
  high: number;
}

export interface Pattern {
  current: Band;
  power: Band;
  n: number;
  /** Rentang arus saat pola pertama kali disimpan. Tidak pernah ikut diperbarui, dipakai untuk mendeteksi pergeseran pelan. */
  anchor: Band;
}

export interface Profile {
  createdAt: number;
  kind: LoadKind;
  source: 'calibration' | 'new_pattern' | 'observation' | 'restore';
  patterns: Pattern[];
  silhouette: number | null;
  samples: number;
}

export interface Sample {
  i: number;
  p: number;
}

export interface Observation {
  startedAt: number;
  seconds: number;
  targetSeconds: number;
  normal: number;
  abnormal: number;
  events: number;
  lastAt: number | null;
  reservoir: Sample[][];
  seen: number[];
  done: boolean;
}

export interface StartupExample {
  peak: number;
  durationMs: number | null;
  t: number;
}

export interface LearningState {
  v: 1;
  status: LearningStatus;
  kind: LoadKind;
  message: string | null;
  calibration: { startedAt: number; target: number; samples: Sample[]; extended: boolean } | null;
  profile: Profile | null;
  history: Profile[];
  window: number[];
  deviantRun: Sample[];
  offer: { pattern: Pattern; at: number } | null;
  recent: number[][];
  currentPattern: number | null;
  candidate: { index: number; count: number } | null;
  switches: number;
  relay: { on: boolean | null; since: number | null };
  mismatch: { zero: number; leak: number };
  startup: { examples: StartupExample[]; baseline: Band | null; recent: number[]; last: StartupExample | null };
  observation: Observation | null;
  open: Partial<Record<EventKind, boolean>>;
  lastReading: { t: number; i: number; p: number; pattern: number | null; abnormal: boolean } | null;
  seed: number;
}

export interface Reading {
  current: number;
  power: number;
  voltage: number;
  relayOn: boolean | null;
  startup?: { peak: number; durationMs: number | null } | null;
}

export interface EventOp {
  op: 'open' | 'close';
  kind: EventKind;
  severity?: 'info' | 'warning' | 'critical';
  title?: string;
  message?: string;
  details?: Record<string, unknown>;
}

/** Semua angka yang menentukan perilaku dikumpulkan di sini supaya mudah dijelaskan dan diuji ulang. */
export const RULES = {
  /** Di bawah ini beban dianggap tidak menarik arus. Derau INA219 sudah dipotong 1,5 mA di firmware. */
  minCurrentA: 0.005,
  /** Bacaan 6 detik pertama setelah relay menyala tidak dipakai untuk pola operasi (lonjakan awal dinilai terpisah). */
  startupSkipMs: 6000,
  calibrationTarget: { single: 20, multi: 60, auto: 20 } as Record<LoadKind, number>,
  autoExtendedTarget: 60,
  /** Kalibrasi multi/otomatis boleh diselesaikan lebih awal setelah jumlah ini jika sudah ada ≥ 2 pola. */
  earlyFinishMin: 20,
  maxPatterns: 4,
  minPerPattern: 5,
  minSilhouette: 0.7,
  /** Rentang = median ± 3 × skala. Skala minimal 5% median, jadi rentang paling sempit ±15%. */
  bandWidth: 3,
  relativeFloor: 0.05,
  currentFloorA: 0.002,
  powerFloorW: 0.01,
  startupFloorA: 0.005,
  /** Peringatan pola: minimal 3 dari 5 bacaan stabil terakhir menyimpang. */
  windowSize: 5,
  windowTrigger: 3,
  /** Relay/arus tidak cocok harus terjadi 3 bacaan berturut-turut. */
  mismatchCount: 3,
  /** Pola baru hanya ditawarkan jika arus bertahan di nilai baru minimal 20 bacaan berturut-turut (sekitar 1 menit). */
  offerRun: 20,
  /** Pergeseran: median 60 bacaan normal terakhir bergeser lebih dari setengah toleransi (1,5 × skala) dari acuan. */
  driftSamples: 60,
  driftOpen: 1.5,
  driftClose: 1.0,
  startupExamples: 6,
  observationTargetSeconds: 48 * 3600,
  /** Jeda antarbacaan di atas 10 detik tidak dihitung sebagai waktu pengamatan. */
  observationMaxGapMs: 10_000,
  reservoirSize: 60,
  historySize: 5,
} as const;

// ---------------------------------------------------------------- statistik dasar

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Median Absolute Deviation: median dari |x − median|. Tahan terhadap beberapa bacaan aneh. */
export function mad(values: readonly number[], center = median(values)): number {
  return median(values.map((value) => Math.abs(value - center)));
}

export function makeBand(values: readonly number[], floor: number): Band {
  const m = median(values);
  const d = mad(values, m);
  const scale = Math.max(Math.abs(m) * RULES.relativeFloor, 1.4826 * d, floor);
  return {
    median: round(m),
    mad: round(d),
    scale: round(scale),
    low: round(Math.max(0, m - RULES.bandWidth * scale)),
    high: round(m + RULES.bandWidth * scale),
  };
}

function round(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

/**
 * K-Means 1 dimensi yang hasilnya pasti optimal (pemrograman dinamis pada data terurut).
 * Mengembalikan batas indeks tiap kelompok pada data terurut.
 */
export function kmeans1d(sorted: readonly number[], k: number): number[][] {
  const n = sorted.length;
  const prefix = [0];
  const prefix2 = [0];
  for (const value of sorted) {
    prefix.push(prefix[prefix.length - 1]! + value);
    prefix2.push(prefix2[prefix2.length - 1]! + value * value);
  }
  const cost = (a: number, b: number): number => {
    const count = b - a;
    const sum = prefix[b]! - prefix[a]!;
    return prefix2[b]! - prefix2[a]! - (sum * sum) / count;
  };
  const best: number[][] = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity));
  const cut: number[][] = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
  best[0]![0] = 0;
  for (let groups = 1; groups <= k; groups++) {
    for (let end = groups; end <= n; end++) {
      for (let start = groups - 1; start < end; start++) {
        const value = best[groups - 1]![start]! + cost(start, end);
        if (value < best[groups]![end]!) {
          best[groups]![end] = value;
          cut[groups]![end] = start;
        }
      }
    }
  }
  const ranges: number[][] = [];
  let end = n;
  for (let groups = k; groups >= 1; groups--) {
    const start = cut[groups]![end]!;
    ranges.unshift([start, end]);
    end = start;
  }
  return ranges;
}

/** Rata-rata Silhouette (−1 sampai 1). Mendekati 1 berarti kelompok rapat dan saling jauh. */
export function silhouette(groups: readonly (readonly number[])[]): number {
  let total = 0;
  let count = 0;
  for (let g = 0; g < groups.length; g++) {
    for (const value of groups[g]!) {
      const own = groups[g]!;
      const a = own.length > 1 ? own.reduce((sum, other) => sum + Math.abs(value - other), 0) / (own.length - 1) : 0;
      let b = Infinity;
      for (let h = 0; h < groups.length; h++) {
        if (h === g) continue;
        const other = groups[h]!;
        b = Math.min(b, other.reduce((sum, x) => sum + Math.abs(value - x), 0) / other.length);
      }
      const s = Math.max(a, b) === 0 ? 0 : (b - a) / Math.max(a, b);
      total += s;
      count++;
    }
  }
  return count ? total / count : 0;
}

function makePattern(samples: readonly Sample[]): Pattern {
  const current = makeBand(samples.map((s) => s.i), RULES.currentFloorA);
  return {
    current,
    power: makeBand(samples.map((s) => s.p), RULES.powerFloorW),
    n: samples.length,
    anchor: current,
  };
}

export interface FitResult {
  patterns: Pattern[];
  silhouette: number | null;
  candidates: { k: number; silhouette: number; valid: boolean; reason: string | null }[];
}

/**
 * Mencari jumlah pola terbaik (1–4). Syarat k ≥ 2:
 * tiap kelompok minimal 5 sampel, rentang arus antarkelompok tidak tumpang tindih, dan Silhouette ≥ 0,70.
 * Jika tidak ada yang memenuhi, data dianggap satu pola.
 */
export function fitPatterns(samples: readonly Sample[], maxK: number = RULES.maxPatterns): FitResult {
  const sorted = [...samples].sort((a, b) => a.i - b.i);
  const values = sorted.map((s) => s.i);
  const candidates: FitResult['candidates'] = [];
  let bestK = 1;
  let bestPatterns: Pattern[] = [makePattern(sorted)];
  let bestScore: number | null = null;
  for (let k = 2; k <= Math.min(maxK, Math.floor(sorted.length / RULES.minPerPattern)); k++) {
    const ranges = kmeans1d(values, k);
    const groups = ranges.map(([a, b]) => sorted.slice(a, b));
    const score = silhouette(groups.map((g) => g.map((s) => s.i)));
    let reason: string | null = null;
    if (groups.some((g) => g.length < RULES.minPerPattern)) reason = 'kelompok kurang dari 5 sampel';
    const patterns = groups.map(makePattern);
    for (let j = 1; !reason && j < patterns.length; j++) {
      if (patterns[j - 1]!.current.high >= patterns[j]!.current.low) reason = 'rentang tumpang tindih';
    }
    if (!reason && score < RULES.minSilhouette) reason = 'Silhouette di bawah 0,70';
    candidates.push({ k, silhouette: round(score), valid: !reason, reason });
    if (!reason && (bestScore === null || score > bestScore)) {
      bestK = k;
      bestPatterns = patterns;
      bestScore = score;
    }
  }
  return { patterns: bestPatterns, silhouette: bestK === 1 ? null : round(bestScore!), candidates };
}

// ---------------------------------------------------------------- state

export function emptyState(): LearningState {
  return {
    v: 1,
    status: 'empty',
    kind: 'auto',
    message: null,
    calibration: null,
    profile: null,
    history: [],
    window: [],
    deviantRun: [],
    offer: null,
    recent: [],
    currentPattern: null,
    candidate: null,
    switches: 0,
    relay: { on: null, since: null },
    mismatch: { zero: 0, leak: 0 },
    startup: { examples: [], baseline: null, recent: [], last: null },
    observation: null,
    open: {},
    lastReading: null,
    seed: 1,
  };
}

/** Membaca state dari database dengan aman. State rusak atau versi lain dianggap kosong. */
export function loadState(raw: unknown): LearningState {
  if (!raw || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return emptyState();
  return { ...emptyState(), ...(raw as Partial<LearningState>) } as LearningState;
}

function newObservation(now: number, patterns: number): Observation {
  return {
    startedAt: now,
    seconds: 0,
    targetSeconds: RULES.observationTargetSeconds,
    normal: 0,
    abnormal: 0,
    events: 0,
    lastAt: null,
    reservoir: Array.from({ length: patterns }, () => []),
    seen: new Array(patterns).fill(0),
    done: false,
  };
}

/** Dipanggil setiap kali profil berganti: penghitung deteksi dan pengamatan mulai dari nol. */
function activate(state: LearningState, profile: Profile, now: number, message: string | null): LearningState {
  return {
    ...state,
    status: 'active',
    kind: profile.kind,
    message,
    calibration: null,
    profile,
    window: [],
    deviantRun: [],
    offer: null,
    recent: profile.patterns.map(() => []),
    currentPattern: null,
    candidate: null,
    mismatch: { zero: 0, leak: 0 },
    observation: newObservation(now, profile.patterns.length),
    open: {},
  };
}

function pushHistory(history: readonly Profile[], profile: Profile | null): Profile[] {
  return profile ? [profile, ...history].slice(0, RULES.historySize) : [...history];
}

// ---------------------------------------------------------------- format pesan

export function formatAmp(value: number): string {
  if (Math.abs(value) < 1) return `${Math.round(value * 1000)} mA`;
  return `${value.toFixed(2).replace('.', ',')} A`;
}

export function formatWatt(value: number): string {
  return `${value.toFixed(value < 10 ? 2 : 1).replace('.', ',')} W`;
}

function bandText(band: Band, unit: (value: number) => string): string {
  return `${unit(band.low)}–${unit(band.high)}`;
}

// ---------------------------------------------------------------- klasifikasi

export interface Classification {
  index: number | null;
  nearest: number;
  distance: number;
}

/** Jarak ternormalisasi = |x − median| / skala. Normal jika ≤ 3 untuk arus dan daya pada pola yang sama. */
export function classify(profile: Profile, sample: Sample): Classification {
  let index: number | null = null;
  let nearest = 0;
  let distance = Infinity;
  let matchDistance = Infinity;
  profile.patterns.forEach((pattern, idx) => {
    const zi = Math.abs(sample.i - pattern.current.median) / pattern.current.scale;
    const zp = Math.abs(sample.p - pattern.power.median) / pattern.power.scale;
    if (zi < distance) {
      distance = zi;
      nearest = idx;
    }
    if (zi <= RULES.bandWidth && zp <= RULES.bandWidth && zi < matchDistance) {
      matchDistance = zi;
      index = idx;
    }
  });
  return { index, nearest, distance: round(distance) };
}

function nextRandom(state: LearningState): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

// ---------------------------------------------------------------- proses tiap bacaan

export function processReading(input: LearningState, reading: Reading, now: number): { state: LearningState; events: EventOp[] } {
  const state: LearningState = structuredClone(input);
  const events: EventOp[] = [];
  const open = (kind: EventKind, severity: EventOp['severity'], title: string, message: string, details: Record<string, unknown> = {}) => {
    if (!state.open[kind] && state.observation && kind !== 'new_pattern' && kind !== 'observation') state.observation.events++;
    state.open[kind] = true;
    events.push({ op: 'open', kind, severity, title, message, details });
  };
  const close = (kind: EventKind) => {
    if (!state.open[kind]) return;
    state.open[kind] = false;
    events.push({ op: 'close', kind });
  };

  if (reading.relayOn !== null && state.relay.on !== reading.relayOn) {
    state.relay = { on: reading.relayOn, since: now };
  }
  if (reading.startup && state.status !== 'empty') handleStartup(state, reading.startup, now, open, close);
  if (state.status === 'empty' || state.status === 'failed') {
    state.lastReading = { t: now, i: reading.current, p: reading.power, pattern: null, abnormal: false };
    return { state, events };
  }

  const settled = state.relay.since === null || now - state.relay.since >= RULES.startupSkipMs;
  const flowing = reading.current >= RULES.minCurrentA;
  const stable = reading.relayOn !== false && flowing && settled;
  const sample: Sample = { i: reading.current, p: reading.power };

  if (state.status === 'calibrating' && state.calibration) {
    if (stable) {
      state.calibration.samples.push(sample);
      finishCalibrationIfReady(state, now);
    }
    state.lastReading = { t: now, i: sample.i, p: sample.p, pattern: null, abnormal: false };
    return { state, events };
  }

  const profile = state.profile;
  if (state.status !== 'active' || !profile) return { state, events };

  // Relay dan arus harus sejalan. Hanya dicek bila ESP32 melaporkan status relay.
  if (reading.relayOn === true && settled) {
    state.mismatch.zero = flowing ? 0 : state.mismatch.zero + 1;
    if (state.mismatch.zero >= RULES.mismatchCount && !state.open.relay_zero) {
      open('relay_zero', 'warning', 'Relay menyala tetapi arus tidak terbaca',
        `Arus ${formatAmp(reading.current)} selama ${state.mismatch.zero} bacaan. Periksa kabel beban atau sekring.`);
    }
    if (flowing) close('relay_zero');
  } else state.mismatch.zero = 0;
  if (reading.relayOn === false && settled) {
    state.mismatch.leak = flowing ? state.mismatch.leak + 1 : 0;
    if (state.mismatch.leak >= RULES.mismatchCount && !state.open.relay_leak) {
      open('relay_leak', 'critical', 'Arus mengalir saat relay mati',
        `Terbaca ${formatAmp(reading.current)}. Kemungkinan kontak relay lengket atau kabel terhubung langsung.`);
    }
    if (!flowing) close('relay_leak');
  } else state.mismatch.leak = 0;

  if (!stable) {
    state.lastReading = { t: now, i: sample.i, p: sample.p, pattern: null, abnormal: false };
    return { state, events };
  }

  const result = classify(profile, sample);
  const abnormal = result.index === null;
  state.window = [...state.window, abnormal ? 1 : 0].slice(-RULES.windowSize);
  const deviations = state.window.reduce((sum, flag) => sum + flag, 0);
  state.lastReading = { t: now, i: sample.i, p: sample.p, pattern: result.index, abnormal };

  const near = profile.patterns[result.nearest]!;
  if (deviations >= RULES.windowTrigger && !state.open.pattern) {
    open('pattern', 'warning', 'Pola arus berbeda dari biasanya',
      `${deviations} dari ${state.window.length} bacaan terakhir di luar pola normal. Terakhir ${formatAmp(sample.i)}, pola terdekat ${formatAmp(near.current.median)} (normal ${bandText(near.current, formatAmp)}).`,
      { current: sample.i, power: sample.p, nearest: result.nearest, distance: result.distance });
  }
  if (state.open.pattern && state.window.length === RULES.windowSize && deviations === 0) {
    close('pattern');
    close('new_pattern');
    state.offer = null;
  }

  // Tawaran pola baru: hanya untuk beban multi/otomatis, dan arus harus bertahan stabil di nilai baru.
  if (abnormal) {
    state.deviantRun = [...state.deviantRun, sample].slice(-RULES.offerRun * 3);
  } else {
    state.deviantRun = [];
  }
  if (profile.kind !== 'single' && !state.offer && state.deviantRun.length >= RULES.offerRun &&
      profile.patterns.length < RULES.maxPatterns) {
    const run = state.deviantRun.slice(-RULES.offerRun);
    const candidate = makePattern(run);
    const insideOwnBand = run.filter((s) => s.i >= candidate.current.low && s.i <= candidate.current.high).length;
    const overlaps = profile.patterns.some((p) => candidate.current.low <= p.current.high && candidate.current.high >= p.current.low);
    if (insideOwnBand >= run.length * 0.9 && !overlaps) {
      state.offer = { pattern: candidate, at: now };
      open('new_pattern', 'info', 'Ada pola stabil baru',
        `Arus bertahan di sekitar ${formatAmp(candidate.current.median)} (${bandText(candidate.current, formatAmp)}). Simpan sebagai pola normal hanya jika ini memang mode perangkat, bukan gangguan.`,
        { current: candidate.current.median });
    }
  }

  // Perpindahan pola dikonfirmasi setelah 2 bacaan berturut-turut.
  if (result.index !== null && result.index !== state.currentPattern) {
    const count = state.candidate?.index === result.index ? state.candidate.count + 1 : 1;
    state.candidate = { index: result.index, count };
    if (count >= 2) {
      if (state.currentPattern !== null) state.switches++;
      state.currentPattern = result.index;
      state.candidate = null;
    }
  } else if (result.index !== null) state.candidate = null;

  // Pengamatan: hanya bacaan normal di luar kejadian yang dipakai sebagai bahan pembaruan.
  const obs = state.observation;
  if (obs) {
    if (obs.lastAt !== null && now - obs.lastAt <= RULES.observationMaxGapMs) obs.seconds += (now - obs.lastAt) / 1000;
    obs.lastAt = now;
    if (abnormal) obs.abnormal++;
    else obs.normal++;
    if (!abnormal && !state.open.pattern && result.index !== null) {
      const idx = result.index;
      obs.seen[idx] = (obs.seen[idx] ?? 0) + 1;
      const pool = (obs.reservoir[idx] ??= []);
      const keep = { i: round(sample.i), p: round(sample.p) };
      if (pool.length < RULES.reservoirSize) pool.push(keep);
      else {
        const slot = Math.floor(nextRandom(state) * obs.seen[idx]!);
        if (slot < RULES.reservoirSize) pool[slot] = keep;
      }
    }
    if (!obs.done && obs.seconds >= obs.targetSeconds) {
      obs.done = true;
      open('observation', 'info', 'Pengamatan selesai',
        `Sudah ${Math.round(obs.seconds / 3600)} jam data. Tinjau hasilnya dan putuskan apakah rentang perlu diperbarui.`);
    }
  }

  // Pergeseran pelan: dibandingkan dengan acuan saat pola pertama disimpan.
  if (!abnormal && result.index !== null) {
    const idx = result.index;
    const list = [...(state.recent[idx] ?? []), round(sample.i)].slice(-RULES.driftSamples);
    state.recent[idx] = list;
    if (list.length >= RULES.driftSamples) {
      const anchor = profile.patterns[idx]!.anchor;
      const shift = Math.abs(median(list) - anchor.median) / anchor.scale;
      if (shift > RULES.driftOpen && !state.open.drift) {
        open('drift', 'warning', 'Arus bergeser pelan dari acuan awal',
          `Median 3 menit terakhir ${formatAmp(median(list))}, acuan awal ${formatAmp(anchor.median)}. Masih di dalam rentang, tetapi arahnya perlu diperiksa.`,
          { pattern: idx, median: median(list), anchor: anchor.median });
      } else if (shift <= RULES.driftClose) close('drift');
    }
  }

  return { state, events };
}

function handleStartup(
  state: LearningState,
  startup: { peak: number; durationMs: number | null },
  now: number,
  open: (kind: EventKind, severity: EventOp['severity'], title: string, message: string, details?: Record<string, unknown>) => void,
  close: (kind: EventKind) => void,
): void {
  const example: StartupExample = { peak: round(startup.peak), durationMs: startup.durationMs, t: now };
  state.startup.last = example;
  if (startup.peak < RULES.minCurrentA) return;
  const baseline = state.startup.baseline;
  if (!baseline) {
    state.startup.examples = [...state.startup.examples, example].slice(-RULES.startupExamples);
    if (state.startup.examples.length >= RULES.startupExamples) {
      state.startup.baseline = makeBand(state.startup.examples.map((e) => e.peak), RULES.startupFloorA);
    }
    return;
  }
  // Acuan penyalaan dikunci. Contoh baru tidak mengubahnya, supaya kenaikan pelan tetap terlihat.
  if (startup.peak > baseline.high || startup.peak < baseline.low) {
    open('startup', 'warning', 'Lonjakan saat menyala berbeda',
      `Puncak ${formatAmp(startup.peak)}, biasanya ${bandText(baseline, formatAmp)}.`,
      { peak: startup.peak, durationMs: startup.durationMs });
  } else close('startup');
  state.startup.recent = [...state.startup.recent, example.peak].slice(-RULES.startupExamples);
  if (state.startup.recent.length >= RULES.startupExamples) {
    const shift = Math.abs(median(state.startup.recent) - baseline.median) / baseline.scale;
    if (shift > RULES.driftOpen && !state.open.startup_drift) {
      open('startup_drift', 'warning', 'Lonjakan saat menyala cenderung berubah',
        `Median 6 penyalaan terakhir ${formatAmp(median(state.startup.recent))}, acuan ${formatAmp(baseline.median)}.`);
    } else if (shift <= RULES.driftClose) close('startup_drift');
  }
}

function finishCalibrationIfReady(state: LearningState, now: number, force = false): void {
  const cal = state.calibration!;
  const n = cal.samples.length;
  if (!force && n < cal.target) return;
  const kind = state.kind;
  const fit = kind === 'single' ? fitPatterns(cal.samples, 1) : fitPatterns(cal.samples);

  if (kind === 'auto' && !cal.extended && fit.patterns.length === 1) {
    const only = fit.patterns[0]!;
    // Data otomatis yang menyebar lebar diperpanjang ke 60 sampel, karena mungkin ada beberapa mode.
    if (1.4826 * only.current.mad > only.current.median * RULES.relativeFloor && !force) {
      cal.target = RULES.autoExtendedTarget;
      cal.extended = true;
      state.message = 'Arus belum seragam. Pengumpulan diperpanjang sampai 60 sampel.';
      return;
    }
  }
  if (kind === 'auto' && !cal.extended && fit.patterns.length > 1 && !force) {
    cal.target = RULES.autoExtendedTarget;
    cal.extended = true;
    state.message = 'Terlihat lebih dari satu pola. Pengumpulan diperpanjang sampai 60 sampel.';
    return;
  }

  const spread = fit.patterns.length === 1 ? (1.4826 * fit.patterns[0]!.current.mad) / Math.max(fit.patterns[0]!.current.median, 1e-9) : 0;
  if (fit.patterns.length === 1 && spread > 0.25) {
    state.status = 'failed';
    state.message = `Arus terlalu berubah-ubah (sebaran ${Math.round(spread * 100)}% dari median). Pastikan beban menyala normal, lalu ulangi kalibrasi.`;
    return;
  }
  const profile: Profile = {
    createdAt: now,
    kind,
    source: 'calibration',
    patterns: fit.patterns,
    silhouette: fit.silhouette,
    samples: n,
  };
  const message = kind === 'multi' && fit.patterns.length === 1
    ? 'Hanya satu pola terlihat. Jika perangkat punya beberapa kecepatan, ulangi dan coba semua kecepatan.'
    : `Kalibrasi selesai: ${fit.patterns.length} pola dari ${n} sampel.`;
  const startup = state.startup;
  Object.assign(state, activate(state, profile, now, message));
  state.startup = startup;
}

// ---------------------------------------------------------------- aksi pengguna

export type LearningAction =
  | { action: 'start'; kind: LoadKind }
  | { action: 'cancel' }
  | { action: 'finish' }
  | { action: 'accept_offer' }
  | { action: 'dismiss_offer' }
  | { action: 'restore' }
  | { action: 'apply_observation' }
  | { action: 'reset' };

export class LearningActionError extends Error {}

/** Mengembalikan state baru dan kalimat untuk log aktivitas. Melempar LearningActionError jika aksi tidak berlaku. */
export function applyAction(input: LearningState, request: LearningAction, now: number): { state: LearningState; log: string } {
  const state: LearningState = structuredClone(input);
  switch (request.action) {
    case 'start': {
      const kept = state.profile ? pushHistory(state.history, state.profile) : state.history;
      const fresh = emptyState();
      return {
        state: {
          ...fresh,
          status: 'calibrating',
          kind: request.kind,
          history: kept,
          relay: state.relay,
          seed: state.seed,
          calibration: { startedAt: now, target: RULES.calibrationTarget[request.kind], samples: [], extended: false },
          message: null,
        },
        log: `Kalibrasi dimulai (${kindLabel(request.kind)})`,
      };
    }
    case 'cancel': {
      if (state.status !== 'calibrating' && state.status !== 'failed') throw new LearningActionError('tidak_sedang_kalibrasi');
      const previous = state.history[0];
      if (previous) {
        return { state: { ...activate({ ...state, history: state.history.slice(1) }, previous, now, 'Kalibrasi dibatalkan. Profil sebelumnya dipakai lagi.') }, log: 'Kalibrasi dibatalkan' };
      }
      return { state: { ...emptyState(), relay: state.relay, seed: state.seed }, log: 'Kalibrasi dibatalkan' };
    }
    case 'finish': {
      const cal = state.calibration;
      if (state.status !== 'calibrating' || !cal) throw new LearningActionError('tidak_sedang_kalibrasi');
      if (state.kind === 'single' || cal.samples.length < RULES.earlyFinishMin) throw new LearningActionError('sampel_belum_cukup');
      if (fitPatterns(cal.samples).patterns.length < 2) throw new LearningActionError('pola_belum_terpisah');
      finishCalibrationIfReady(state, now, true);
      return { state, log: 'Kalibrasi diselesaikan lebih awal' };
    }
    case 'accept_offer': {
      if (!state.profile || !state.offer) throw new LearningActionError('tidak_ada_tawaran');
      const patterns = [...state.profile.patterns, state.offer.pattern].sort((a, b) => a.current.median - b.current.median);
      const profile: Profile = { ...state.profile, createdAt: now, source: 'new_pattern', patterns };
      const label = formatAmp(state.offer.pattern.current.median);
      const next = activate({ ...state, history: pushHistory(state.history, state.profile) }, profile, now, `Pola ${label} disimpan sebagai normal.`);
      return { state: next, log: `Pola baru ${label} disimpan sebagai normal` };
    }
    case 'dismiss_offer': {
      if (!state.offer) throw new LearningActionError('tidak_ada_tawaran');
      state.offer = null;
      state.deviantRun = [];
      state.open.new_pattern = false;
      return { state, log: 'Tawaran pola baru diabaikan' };
    }
    case 'restore': {
      const previous = state.history[0];
      if (!previous) throw new LearningActionError('tidak_ada_profil_sebelumnya');
      const next = activate({ ...state, history: state.history.slice(1) }, { ...previous, source: 'restore' }, now, 'Profil sebelumnya dipulihkan.');
      return { state: next, log: 'Profil sebelumnya dipulihkan' };
    }
    case 'apply_observation': {
      const review = reviewObservation(state);
      if (!state.profile || !review.ready) throw new LearningActionError(review.reason ?? 'pengamatan_belum_siap');
      const patterns = state.profile.patterns.map((pattern, idx) => {
        const proposal = review.patterns[idx]!;
        if (!proposal.accepted || !proposal.next) return pattern;
        return { ...proposal.next, anchor: pattern.anchor };
      });
      const profile: Profile = { ...state.profile, createdAt: now, source: 'observation', patterns };
      const next = activate({ ...state, history: pushHistory(state.history, state.profile) }, profile, now, 'Rentang diperbarui dari data pengamatan.');
      return { state: next, log: 'Rentang diperbarui dari data pengamatan' };
    }
    case 'reset':
      return { state: { ...emptyState(), relay: state.relay, seed: state.seed }, log: 'Profil kanal dihapus' };
  }
}

export function kindLabel(kind: LoadKind): string {
  return kind === 'single' ? 'satu mode' : kind === 'multi' ? 'beberapa mode' : 'otomatis';
}

export interface ObservationReview {
  ready: boolean;
  reason: string | null;
  patterns: { index: number; samples: number; accepted: boolean; reason: string | null; current: Band | null; next: Pattern | null }[];
}

/**
 * Usulan pembaruan rentang dari data pengamatan. Pola hanya boleh diperbarui jika
 * median barunya tidak lebih jauh dari 1,5 × skala acuan awal. Ini mencegah kerusakan pelan dianggap normal.
 */
export function reviewObservation(state: LearningState): ObservationReview {
  const obs = state.observation;
  const profile = state.profile;
  if (!obs || !profile) return { ready: false, reason: 'belum_ada_profil', patterns: [] };
  const patterns = profile.patterns.map((pattern, index) => {
    const pool = obs.reservoir[index] ?? [];
    if (pool.length < 20) return { index, samples: pool.length, accepted: false, reason: 'Data kurang dari 20 sampel', current: null, next: null };
    const next = makePattern(pool);
    const shift = Math.abs(next.current.median - pattern.anchor.median) / pattern.anchor.scale;
    const accepted = shift <= RULES.driftOpen;
    return {
      index,
      samples: pool.length,
      accepted,
      reason: accepted ? null : 'Terlalu jauh dari acuan awal. Periksa perangkat atau kalibrasi ulang.',
      current: next.current,
      next,
    };
  });
  if (!obs.done) return { ready: false, reason: 'pengamatan_belum_selesai', patterns };
  if (!patterns.some((p) => p.accepted)) return { ready: false, reason: 'tidak_ada_pola_yang_layak', patterns };
  return { ready: true, reason: null, patterns };
}

// ---------------------------------------------------------------- ringkasan untuk website

export function summarize(state: LearningState, now: number) {
  const profile = state.profile;
  const obs = state.observation;
  return {
    status: state.status,
    kind: state.kind,
    message: state.message,
    calibration: state.calibration
      ? {
          startedAt: state.calibration.startedAt,
          collected: state.calibration.samples.length,
          target: state.calibration.target,
          canFinish:
            state.kind !== 'single' &&
            state.calibration.samples.length >= RULES.earlyFinishMin &&
            fitPatterns(state.calibration.samples).patterns.length >= 2,
          preview: state.calibration.samples.length >= 2 ? fitPatterns(state.calibration.samples, state.kind === 'single' ? 1 : RULES.maxPatterns).patterns.map((p) => p.current.median) : [],
        }
      : null,
    profile: profile
      ? {
          createdAt: profile.createdAt,
          source: profile.source,
          samples: profile.samples,
          silhouette: profile.silhouette,
          patterns: profile.patterns.map((p, index) => ({ index, current: p.current, power: p.power, anchor: p.anchor, n: p.n })),
        }
      : null,
    canRestore: state.history.length > 0,
    offer: state.offer ? { current: state.offer.pattern.current, power: state.offer.pattern.power, at: state.offer.at } : null,
    detection: {
      window: state.window,
      currentPattern: state.currentPattern,
      switches: state.switches,
      last: state.lastReading,
      open: Object.entries(state.open).filter(([, value]) => value).map(([key]) => key),
    },
    startup: {
      examples: state.startup.examples.length,
      needed: RULES.startupExamples,
      baseline: state.startup.baseline,
      last: state.startup.last,
    },
    observation: obs
      ? {
          startedAt: obs.startedAt,
          hours: Math.round(obs.seconds / 36) / 100,
          targetHours: obs.targetSeconds / 3600,
          normal: obs.normal,
          abnormal: obs.abnormal,
          events: obs.events,
          done: obs.done,
          review: reviewObservation(state),
        }
      : null,
    rules: {
      bandWidth: RULES.bandWidth,
      relativeFloor: RULES.relativeFloor,
      windowSize: RULES.windowSize,
      windowTrigger: RULES.windowTrigger,
      minSilhouette: RULES.minSilhouette,
      startupSkipMs: RULES.startupSkipMs,
    },
    serverTime: now,
  };
}

export type LearningSummary = ReturnType<typeof summarize>;
