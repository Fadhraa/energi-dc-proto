// Mesin prediksi energi: fitur, walk-forward validation, pemilihan model, dan tiga periode prediksi.
// Semua fungsi murni. Data hilang (null) tidak pernah dianggap konsumsi nol.
import { fitBoost, fitForest, fitLinear, type Regressor } from "./ml";
import {
  addDays,
  buildSeries,
  COMPLETE_COVERAGE,
  dayDiff,
  daysInMonth,
  type EnergyRow,
  mean,
  metrics,
  type Metrics,
  monthDays,
  monthOf,
  nextMonth,
  weekday,
} from "./series";

export type ModelId = "sma7" | "dow" | "linear" | "forest" | "boost";

export const MODEL_INFO: Record<ModelId, { label: string; family: "statistik" | "ml"; rank: number; short: string }> = {
  sma7: { label: "Rata-rata bergerak 7 hari (SMA-7)", family: "statistik", rank: 0, short: "SMA-7" },
  dow: { label: "Rata-rata per hari dalam minggu", family: "statistik", rank: 1, short: "Rata-rata hari" },
  linear: { label: "Regresi Linear", family: "ml", rank: 2, short: "Regresi Linear" },
  forest: { label: "Random Forest", family: "ml", rank: 3, short: "Random Forest" },
  boost: { label: "Gradient Boosting (gaya XGBoost)", family: "ml", rank: 4, short: "Gradient Boosting" },
};
export const MODEL_IDS = Object.keys(MODEL_INFO) as ModelId[];

/** Jumlah hari data lengkap minimal agar sebuah metode boleh dipakai. */
export const MIN_DAYS = {
  tomorrow: { sma7: 7, dow: 28, linear: 35, forest: 75, boost: 75 },
  monthEnd: { sma7: 7, dow: 28, linear: 60, forest: 60, boost: 60 },
  nextMonth: { sma7: 7, dow: 28, linear: 120, forest: 120, boost: 120 },
} as const;

/** Banyak titik uji walk-forward minimal sebelum hasil evaluasi dipakai untuk memilih model. */
export const MIN_EVAL = { tomorrow: 14, monthEnd: 6, nextMonth: 4 } as const;
/** Model yang lebih rumit hanya dipilih jika MAE-nya lebih baik lebih dari batas ini. */
export const SIMPLICITY_MARGIN = 0.03;
const EVAL_WINDOW = 120;
const REFIT_EVERY = 7;
const MAX_RANGE_ROWS = 450;
/** Walk-forward bulanan hanya memakai titik asal dari sekitar 14 bulan terakhir. */
const MONTHLY_EVAL_DAYS = 420;
const MIN_ROWS: Record<"linear" | "forest" | "boost", number> = { linear: 21, forest: 60, boost: 60 };

const TWO_PI = Math.PI * 2;
function calendar(w: number): number[] {
  return [Math.sin((TWO_PI * w) / 7), Math.cos((TWO_PI * w) / 7), w === 0 || w === 6 ? 1 : 0];
}

type Values = readonly (number | null | undefined)[];
interface Sample {
  i: number;
  x: number[];
  y: number;
}

// ---------------------------------------------------------------- prediksi besok (fitur harian)

/** Fitur untuk hari target i, hanya memakai hari sebelum i: kemarin, 7 hari lalu, rata-rata 7 dan 14 hari, hari, akhir pekan. */
export function dailyFeatures(v: Values, i: number, dow0: number): number[] | null {
  if (i < 14) return null;
  const lag1 = v[i - 1];
  const lag7 = v[i - 7];
  if (lag1 == null || lag7 == null) return null;
  const m7 = mean(v.slice(i - 7, i), 5);
  const m14 = mean(v.slice(i - 14, i), 10);
  if (m7 === null || m14 === null) return null;
  return [lag1, lag7, m7, m14, ...calendar((dow0 + i) % 7)];
}

function dailySamples(v: Values, dow0: number): Sample[] {
  const out: Sample[] = [];
  for (let i = 14; i < v.length; i++) {
    const y = v[i];
    if (y == null) continue;
    const x = dailyFeatures(v, i, dow0);
    if (x) out.push({ i, x, y });
  }
  return out;
}

function fitModel(id: "linear" | "forest" | "boost", rows: Sample[], light = false): Regressor | null {
  if (rows.length < MIN_ROWS[id]) return null;
  const X = rows.map((r) => r.x);
  const y = rows.map((r) => r.y);
  if (id === "linear") return fitLinear(X, y);
  if (id === "forest") return fitForest(X, y, { trees: light ? 12 : 24, maxDepth: 5, minLeaf: 3 });
  return fitBoost(X, y, { rounds: light ? 30 : 50, maxDepth: 3, eta: light ? 0.15 : 0.12 });
}

function statDaily(id: "sma7" | "dow", v: Values, i: number): number | null {
  if (id === "sma7") return mean(v.slice(Math.max(0, i - 7), i), 5);
  const same: (number | null | undefined)[] = [];
  for (let k = 1; k <= 8; k++) same.push(v[i - 7 * k]);
  return mean(same, 3);
}

interface WalkResult {
  idx: number[];
  actual: number[];
  predicted: number[];
}

/** Walk-forward: tiap hari uji i diprediksi hanya dari data sebelum i. Model ML dilatih ulang tiap REFIT_EVERY hari. */
export function walkForwardDaily(id: ModelId, v: Values, dow0: number, evalFrom: number): WalkResult {
  const out: WalkResult = { idx: [], actual: [], predicted: [] };
  const samples = id === "sma7" || id === "dow" ? [] : dailySamples(v, dow0);
  let fit: Regressor | null = null;
  let fitAt = -Infinity;
  for (let i = Math.max(evalFrom, 14); i < v.length; i++) {
    const y = v[i];
    if (y == null) continue;
    let p: number | null;
    if (id === "sma7" || id === "dow") {
      p = statDaily(id, v, i);
    } else {
      if (!fit || i - fitAt >= REFIT_EVERY) {
        fit = fitModel(id, samples.filter((s) => s.i < i));
        fitAt = i;
      }
      const x = dailyFeatures(v, i, dow0);
      p = fit && x ? fit.predict(x) : null;
    }
    if (p === null || !Number.isFinite(p)) continue;
    out.idx.push(i);
    out.actual.push(y);
    out.predicted.push(Math.max(0, p));
  }
  return out;
}

// ---------------------------------------------------------------- prediksi rentang (akhir bulan, bulan depan)

const HORIZONS = [1, 2, 3, 5, 7, 10, 14, 18, 21, 25, 28, 32, 36, 40, 45, 50, 56, 62];

/** Fitur pada titik asal O untuk hari target t > O: level 7 dan 28 hari, tren, hari, akhir pekan, jarak hari. */
export function rangeFeatures(v: Values, O: number, t: number, dow0: number): number[] | null {
  const l7 = mean(v.slice(Math.max(0, O - 6), O + 1), 5);
  const l28 = mean(v.slice(Math.max(0, O - 27), O + 1), 20);
  if (l7 === null || l28 === null) return null;
  return [l7, l28, l7 - l28, ...calendar((dow0 + t) % 7), (t - O) / 30];
}

function rangeSamples(v: Values, dow0: number, cutoff: number): Sample[] {
  const out: Sample[] = [];
  for (let O = 27; O <= cutoff; O += 2) {
    for (const h of HORIZONS) {
      const t = O + h;
      if (t > cutoff) break;
      const y = v[t];
      if (y == null) continue;
      const x = rangeFeatures(v, O, t, dow0);
      if (x) out.push({ i: t, x, y });
    }
  }
  // Batasi jumlah baris latih (diambil merata) supaya waktu hitung tetap kecil.
  if (out.length <= MAX_RANGE_ROWS) return out;
  const step = out.length / MAX_RANGE_ROWS;
  return Array.from({ length: MAX_RANGE_ROWS }, (_, k) => out[Math.floor(k * step)]!);
}

type RangeFits = Partial<Record<"linear" | "forest" | "boost", Regressor>>;

function fitRange(v: Values, dow0: number, O: number, wanted: readonly ModelId[]): RangeFits {
  const need = wanted.filter((m): m is "linear" | "forest" | "boost" => m === "linear" || m === "forest" || m === "boost");
  if (!need.length) return {};
  const rows = rangeSamples(v, dow0, O);
  const fits: RangeFits = {};
  for (const id of need) {
    const model = fitModel(id, rows, true);
    if (model) fits[id] = model;
  }
  return fits;
}

/** Prediksi harian untuk hari-hari target (indeks > O) dari data sampai O. */
export function predictRange(id: ModelId, fits: RangeFits, v: Values, dow0: number, O: number, targets: readonly number[]): (number | null)[] {
  if (id === "sma7") {
    const level = mean(v.slice(Math.max(0, O - 6), O + 1), 5);
    return targets.map(() => level);
  }
  if (id === "dow") {
    const byDay: (number | null)[] = [];
    for (let w = 0; w < 7; w++) {
      const same: (number | null | undefined)[] = [];
      for (let k = Math.max(0, O - 55); k <= O; k++) if ((dow0 + k) % 7 === w) same.push(v[k]);
      byDay.push(mean(same, 3));
    }
    return targets.map((t) => byDay[(dow0 + t) % 7] ?? null);
  }
  const fit = fits[id];
  if (!fit) return targets.map(() => null);
  return targets.map((t) => {
    const x = rangeFeatures(v, O, t, dow0);
    return x ? Math.max(0, fit.predict(x)) : null;
  });
}

export interface MonthEval {
  model: ModelId;
  origin: string;
  month: string;
  predicted: number;
  actual: number;
}

const ORIGIN_DAYS = [7, 14, 21];

function present(v: Values, idx: number[]): number[] {
  return idx.filter((t) => t >= 0 && t < v.length && v[t] != null);
}

/**
 * Walk-forward bulanan. Untuk tiap titik asal (tanggal 7, 14, 21), model hanya melihat data sampai tanggal itu.
 * Hasilnya dibandingkan dengan total aktual akhir bulan itu (monthEnd) dan total bulan kalender berikutnya (nextMonth).
 * Hanya bulan yang punya >= 90% hari lengkap yang dihitung, dan hari hilang tidak dianggap nol.
 */
export function evaluateMonthly(v: Values, firstDay: string): { monthEnd: MonthEval[]; nextMonth: MonthEval[] } {
  const dow0 = weekday(firstDay);
  const out = { monthEnd: [] as MonthEval[], nextMonth: [] as MonthEval[] };
  for (let O = Math.max(27, v.length - MONTHLY_EVAL_DAYS); O < v.length; O++) {
    const day = addDays(firstDay, O);
    if (!ORIGIN_DAYS.includes(Number(day.slice(8)))) continue;
    const month = monthOf(day);
    const idxOf = (m: string) => monthDays(m).map((d) => dayDiff(firstDay, d));
    const endIdx = idxOf(month);
    const nextIdx = idxOf(nextMonth(month));
    const endOk = endIdx[0]! >= 0 && endIdx[endIdx.length - 1]! < v.length;
    const nextOk = nextIdx[0]! >= 0 && nextIdx[nextIdx.length - 1]! < v.length;
    if (!endOk && !nextOk) continue;
    const history = O + 1;
    const wanted = MODEL_IDS.filter((m) => history >= Math.min(MIN_DAYS.monthEnd[m], MIN_DAYS.nextMonth[m]));
    const known = v.slice(0, O + 1);
    const fits = fitRange(known, dow0, O, wanted);

    for (const id of wanted) {
      if (endOk && history >= MIN_DAYS.monthEnd[id]) {
        const P = present(v, endIdx);
        if (P.length >= 0.9 * endIdx.length && P.length >= 1) {
          const future = P.filter((t) => t > O);
          const pred = predictRange(id, fits, known, dow0, O, future);
          if (pred.every((p) => p !== null)) {
            const map = new Map(future.map((t, k) => [t, pred[k]!] as const));
            let predicted = 0;
            let actual = 0;
            for (const t of P) {
              actual += v[t]!;
              predicted += t <= O ? v[t]! : map.get(t)!;
            }
            const scale = endIdx.length / P.length;
            out.monthEnd.push({ model: id, origin: day, month, predicted: predicted * scale, actual: actual * scale });
          }
        }
      }
      if (nextOk && history >= MIN_DAYS.nextMonth[id]) {
        const P = present(v, nextIdx);
        if (P.length >= 0.9 * nextIdx.length) {
          const pred = predictRange(id, fits, known, dow0, O, P);
          if (pred.every((p) => p !== null)) {
            const scale = nextIdx.length / P.length;
            out.nextMonth.push({
              model: id,
              origin: day,
              month: nextMonth(month),
              predicted: pred.reduce<number>((s, p) => s + p!, 0) * scale,
              actual: P.reduce((s, t) => s + v[t]!, 0) * scale,
            });
          }
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- laporan model dan pemilihan

export interface ModelReport {
  id: ModelId;
  label: string;
  family: "statistik" | "ml";
  /** Hari data minimal agar metode ini dipakai. */
  minDays: number;
  eligible: boolean;
  metrics: Metrics | null;
  chosen: boolean;
}

function report(id: ModelId, minDays: number, days: number, m: Metrics | null): ModelReport {
  return { id, label: MODEL_INFO[id].label, family: MODEL_INFO[id].family, minDays, eligible: days >= minDays, metrics: m && m.n > 0 ? m : null, chosen: false };
}

/** Model dengan MAE terkecil; jika model yang lebih sederhana hanya kalah tipis (<= 3%), pakai yang sederhana. */
export function pickModel(reports: readonly ModelReport[], minEval: number): ModelId | null {
  const ok = reports.filter((r) => r.eligible && r.metrics && r.metrics.n >= minEval && Number.isFinite(r.metrics.mae));
  if (!ok.length) return null;
  const best = Math.min(...ok.map((r) => r.metrics!.mae));
  const sorted = [...ok].sort((a, b) => MODEL_INFO[a.id].rank - MODEL_INFO[b.id].rank);
  return sorted.find((r) => r.metrics!.mae <= best * (1 + SIMPLICITY_MARGIN))!.id;
}

/** Batas keunggulan MAE model lain yang diperlukan untuk menggantikan Regresi Linear pada prediksi besok. */
export const LINEAR_PREFERENCE_MARGIN = 0.1;

/**
 * Prediksi besok memakai Regresi Linear sesuai kebutuhan proyek. Model lain hanya menggantikannya jika
 * MAE-nya lebih baik lebih dari 10% pada walk-forward, supaya model yang jelas lebih buruk tidak dipakai.
 */
export function pickTomorrowModel(reports: readonly ModelReport[], minEval: number): { model: ModelId | null; replacedLinear: boolean } {
  const tested = reports.filter((r) => r.eligible && r.metrics && r.metrics.n >= minEval && Number.isFinite(r.metrics.mae));
  const linear = tested.find((r) => r.id === "linear");
  if (!linear) return { model: pickModel(reports, minEval), replacedLinear: false };
  const best = Math.min(...tested.map((r) => r.metrics!.mae));
  if (linear.metrics!.mae <= best * (1 + LINEAR_PREFERENCE_MARGIN)) return { model: "linear", replacedLinear: false };
  return { model: pickModel(reports, minEval), replacedLinear: true };
}

function summarizeMonthly(evals: readonly MonthEval[], id: ModelId): Metrics | null {
  const rows = evals.filter((e) => e.model === id);
  return rows.length ? metrics(rows.map((r) => r.actual), rows.map((r) => r.predicted)) : null;
}

// ---------------------------------------------------------------- hasil untuk antarmuka

export type PeriodKey = "tomorrow" | "monthEnd" | "nextMonth";

export interface ChartPoint {
  day: string;
  actual: number | null;
  forecast: number | null;
}

export interface BacktestRow {
  label: string;
  predicted: number;
  actual: number;
}

export interface PeriodResult {
  period: PeriodKey;
  /** collecting = data belum cukup, ok = siap. */
  status: "collecting" | "ok";
  collecting?: { have: number; need: number };
  model: ModelId | null;
  modelLabel: string;
  /** false jika evaluasi belum cukup, sehingga model dipilih dari aturan data minimal saja. */
  tested: boolean;
  note: string | null;
  kwh: number | null;
  /** Kesalahan khas (MAE) model terpilih pada uji walk-forward, jika ada. Satuan kWh/hari atau kWh/bulan. */
  mae: number | null;
  /** Pembanding persentase: rata-rata harian 30 hari (besok), bulan lalu (akhir bulan), proyeksi bulan ini (bulan depan). */
  baseline: { label: string; value: number } | null;
  chart: ChartPoint[];
  chartUnit: "harian" | "akumulasi";
  models: ModelReport[];
  backtest: BacktestRow[];
  backtestLabel: string;
  trainFrom: string | null;
  trainTo: string | null;
  days: number;
  /** Rincian khusus per periode. */
  extra: {
    actualToDate?: number;
    estimatedMissingDays?: number;
    remainingDays?: number;
    monthLabel?: string;
    month?: string;
    dailyForecast?: { day: string; kwh: number }[];
  };
}

export interface ForecastInput {
  rows: readonly EnergyRow[];
  today: string;
  secondsIntoToday: number;
  /** Waktu pembuatan (ms epoch). */
  now: number;
}

export interface ForecastBundle {
  generatedAt: number;
  today: string;
  tomorrow: PeriodResult;
  monthEnd: PeriodResult;
  nextMonth: PeriodResult;
  /** Rata-rata kWh/hari tiap kanal dari 30 hari lengkap terakhir, untuk saran penghematan. */
  channelAverage: [number, number, number, number] | null;
  dailyAverage30: number | null;
  series: { firstDay: string; days: number; complete: number };
  /** Total bulan lalu bila lengkap. */
  previousMonthKwh: number | null;
}

function emptyResult(period: PeriodKey, have: number, need: number, firstDay: string | null): PeriodResult {
  return {
    period,
    status: "collecting",
    collecting: { have, need },
    model: null,
    modelLabel: "—",
    tested: false,
    note: null,
    kwh: null,
    mae: null,
    baseline: null,
    chart: [],
    chartUnit: period === "monthEnd" ? "akumulasi" : "harian",
    models: [],
    backtest: [],
    backtestLabel: "",
    trainFrom: firstDay,
    trainTo: null,
    days: have,
    extra: {},
  };
}

function finite(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

export function computeForecast(input: ForecastInput): ForecastBundle {
  const series = buildSeries(input.rows, input.today, input.secondsIntoToday);
  const v = series.values;
  const n = v.length;
  const dow0 = weekday(series.firstDay);
  const have = v.filter((x) => x !== null).length;
  const lastDay = n ? addDays(series.firstDay, n - 1) : null;
  const dayAt = (i: number) => addDays(series.firstDay, i);

  const ref = mean(v.slice(Math.max(0, n - 7)), 5); // level SMA-7 untuk menutup bagian hari yang tidak terekam
  const monthly = n >= 28 ? evaluateMonthly(v, series.firstDay) : { monthEnd: [], nextMonth: [] };

  // ---- rata-rata kanal dan harian 30 hari
  const last30 = v.slice(Math.max(0, n - 30));
  const dailyAverage30 = mean(last30, 10);
  let channelAverage: [number, number, number, number] | null = null;
  {
    const sums = [0, 0, 0, 0];
    let count = 0;
    for (let k = Math.max(0, n - 30); k < n; k++) {
      const d = series.info.get(dayAt(k));
      if (!d || v[k] === null) continue;
      d.perChannel.forEach((x, c) => (sums[c]! += x));
      count++;
    }
    if (count >= 7) channelAverage = sums.map((s) => s / count) as [number, number, number, number];
  }

  const month = monthOf(input.today);
  const prevMonthKey = (() => {
    const [y, m] = month.split("-").map(Number) as [number, number];
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  })();
  let previousMonthKwh: number | null = null;
  {
    const idx = monthDays(prevMonthKey).map((d) => dayDiff(series.firstDay, d));
    const P = present(v, idx);
    if (idx[0]! >= 0 && P.length >= 0.9 * idx.length) previousMonthKwh = (P.reduce((s, t) => s + v[t]!, 0) * idx.length) / P.length;
  }

  // ======================================================== BESOK
  let tomorrow: PeriodResult;
  if (n < MIN_DAYS.tomorrow.sma7 || ref === null) {
    tomorrow = emptyResult("tomorrow", have, MIN_DAYS.tomorrow.sma7, n ? series.firstDay : null);
  } else {
    const evalFrom = Math.max(14, n - EVAL_WINDOW);
    const walks = new Map<ModelId, WalkResult>();
    const reports: ModelReport[] = MODEL_IDS.map((id) => {
      const min = MIN_DAYS.tomorrow[id];
      if (n < min) return report(id, min, n, null);
      const w = walkForwardDaily(id, v, dow0, evalFrom);
      walks.set(id, w);
      return report(id, min, n, metrics(w.actual, w.predicted));
    });
    const { model: picked, replacedLinear } = pickTomorrowModel(reports, MIN_EVAL.tomorrow);
    const tested = picked !== null;
    const model: ModelId = picked ?? (n >= MIN_DAYS.tomorrow.dow ? "dow" : "sma7");
    reports.find((r) => r.id === model)!.chosen = true;

    // Hari ini belum selesai: nilainya diperkirakan dari yang terukur + sisa hari pada level SMA-7. Dipakai hanya sebagai fitur.
    const todayEstimate = series.todayInfo.measured + ref * (1 - Math.min(1, series.todayInfo.coveredS / 86_400));
    const ext = [...v, todayEstimate];
    const target = n + 1;
    let kwh: number | null;
    if (model === "sma7" || model === "dow") {
      kwh = statDaily(model, ext, target);
    } else {
      const fit = fitModel(model, dailySamples(v, dow0));
      const x = dailyFeatures(ext, target, dow0);
      kwh = fit && x ? fit.predict(x) : null;
    }
    if (kwh === null) kwh = ref;
    kwh = Math.max(0, kwh);

    const walk = walks.get(model);
    const backtest: BacktestRow[] = [];
    if (walk) {
      for (let k = Math.max(0, walk.idx.length - 14); k < walk.idx.length; k++) {
        backtest.push({ label: dayAt(walk.idx[k]!), predicted: walk.predicted[k]!, actual: walk.actual[k]! });
      }
    }
    const tail = Math.min(30, n);
    const chart: ChartPoint[] = [];
    for (let k = n - tail; k < n; k++) chart.push({ day: dayAt(k), actual: v[k] ?? null, forecast: k === n - 1 && v[k] != null ? v[k] : null });
    chart.push({ day: input.today, actual: null, forecast: null });
    chart.push({ day: addDays(input.today, 1), actual: null, forecast: kwh });
    // Hari ini ditandai terpisah: garis putus-putus melewati titik perkiraan hari ini.
    chart[chart.length - 2]!.forecast = todayEstimate;
    const chosenReport = reports.find((r) => r.id === model)!;
    tomorrow = {
      period: "tomorrow",
      status: "ok",
      model,
      modelLabel: MODEL_INFO[model].label,
      tested,
      note: !tested
        ? "Data belum cukup untuk Regresi Linear atau evaluasinya, memakai metode statistik sederhana."
        : replacedLinear
          ? "Model lain lebih akurat lebih dari 10% pada uji, jadi menggantikan Regresi Linear."
          : null,
      kwh,
      mae: chosenReport.metrics && tested ? chosenReport.metrics.mae : null,
      baseline: dailyAverage30 === null ? null : { label: "rata-rata 30 hari", value: dailyAverage30 },
      chart,
      chartUnit: "harian",
      models: reports,
      backtest,
      backtestLabel: "Uji walk-forward 14 hari terakhir",
      trainFrom: series.firstDay,
      trainTo: lastDay,
      days: have,
      extra: {},
    };
  }

  // ======================================================== AKHIR BULAN + BULAN DEPAN (satu kali fit per metode)
  const O = n - 1;
  const known = v;
  const wantedNow = MODEL_IDS.filter((m) => n >= Math.min(MIN_DAYS.monthEnd[m], MIN_DAYS.nextMonth[m]));
  const fitsNow: RangeFits = n >= 28 ? fitRange(known, dow0, O, wantedNow) : {};

  const buildReports = (key: "monthEnd" | "nextMonth", evals: readonly MonthEval[]) =>
    MODEL_IDS.map((id) => {
      const min = MIN_DAYS[key][id];
      return report(id, min, n, n >= min ? summarizeMonthly(evals, id) : null);
    });

  // ---- akhir bulan
  let monthEnd: PeriodResult;
  if (n < MIN_DAYS.monthEnd.sma7 || ref === null) {
    monthEnd = emptyResult("monthEnd", have, MIN_DAYS.monthEnd.sma7, n ? series.firstDay : null);
  } else {
    const reports = buildReports("monthEnd", monthly.monthEnd);
    const picked = pickModel(reports, MIN_EVAL.monthEnd);
    const model: ModelId = picked ?? "sma7";
    reports.find((r) => r.id === model)!.chosen = true;

    const allDays = monthDays(month);
    const todayIdx = dayDiff(series.firstDay, input.today); // = n
    const futureIdx = allDays.map((d) => dayDiff(series.firstDay, d)).filter((t) => t >= todayIdx);
    let predicted = predictRange(model, fitsNow, known, dow0, O, futureIdx);
    if (predicted.some((p) => p === null)) predicted = predictRange("sma7", fitsNow, known, dow0, O, futureIdx);
    const predToday = predicted[0]!;

    // Aktual bulan berjalan = semua energi terukur, termasuk hari ini sampai sekarang.
    let actualToDate = 0;
    let estimatedMissing = 0;
    let running = 0;
    const chart: ChartPoint[] = [];
    for (const d of allDays) {
      if (d >= input.today) break;
      const info = series.info.get(d);
      const measured = info?.measured ?? 0;
      actualToDate += measured;
      let value = measured;
      if ((info?.coverage ?? 0) < COMPLETE_COVERAGE) {
        // Hari lampau yang datanya tidak lengkap: bagian yang tidak terekam ditutup dengan level SMA-7, bukan nol.
        value += ref * (1 - (info?.coverage ?? 0));
        estimatedMissing += 1;
      }
      running += value;
      chart.push({ day: d, actual: running, forecast: null });
    }
    if (chart.length) chart[chart.length - 1]!.forecast = chart[chart.length - 1]!.actual;

    // Hari ini: terukur + sisa hari pada prediksi model. Bagian yang sudah terukur tidak dihitung lagi.
    const todayInfo = series.todayInfo;
    actualToDate += todayInfo.measured;
    const todayRest = predToday * (1 - Math.min(1, todayInfo.coveredS / 86_400));
    let cum = running + todayInfo.measured + todayRest;
    chart.push({ day: input.today, actual: running + todayInfo.measured, forecast: cum });
    futureIdx.slice(1).forEach((t, k) => {
      cum += predicted[k + 1]!;
      chart.push({ day: dayAt(t), actual: null, forecast: cum });
    });
    const total = cum;

    const mm = summarizeMonthly(monthly.monthEnd, model);
    monthEnd = {
      period: "monthEnd",
      status: "ok",
      model,
      modelLabel: MODEL_INFO[model].label,
      tested: picked !== null,
      note: picked !== null ? null : "Evaluasi belum cukup, memakai SMA-7 sebagai acuan.",
      kwh: total,
      mae: picked !== null && mm ? mm.mae : null,
      baseline: previousMonthKwh === null ? null : { label: "bulan lalu", value: previousMonthKwh },
      chart,
      chartUnit: "akumulasi",
      models: reports,
      backtest: monthly.monthEnd
        .filter((e) => e.model === model)
        .slice(-8)
        .map((e) => ({ label: `${e.origin} → ${e.month}`, predicted: e.predicted, actual: e.actual })),
      backtestLabel: "Uji walk-forward bulanan (prediksi dari tanggal 7, 14, 21)",
      trainFrom: series.firstDay,
      trainTo: lastDay,
      days: have,
      extra: {
        actualToDate,
        estimatedMissingDays: estimatedMissing,
        remainingDays: allDays.length - Number(input.today.slice(8)),
        month,
      },
    };
  }

  // ---- bulan depan
  let nextMonthResult: PeriodResult;
  if (n < MIN_DAYS.nextMonth.sma7 || ref === null) {
    nextMonthResult = emptyResult("nextMonth", have, MIN_DAYS.nextMonth.sma7, n ? series.firstDay : null);
  } else {
    const reports = buildReports("nextMonth", monthly.nextMonth);
    const picked = pickModel(reports, MIN_EVAL.nextMonth);
    const model: ModelId = picked ?? (n >= MIN_DAYS.nextMonth.dow ? "dow" : "sma7");
    reports.find((r) => r.id === model)!.chosen = true;
    const target = nextMonth(month);
    const days = monthDays(target);
    const idx = days.map((d) => dayDiff(series.firstDay, d));
    let predicted = predictRange(model, fitsNow, known, dow0, O, idx);
    if (predicted.some((p) => p === null)) predicted = predictRange("sma7", fitsNow, known, dow0, O, idx);
    const daily = days.map((d, k) => ({ day: d, kwh: predicted[k]! }));
    const total = daily.reduce((sum, d) => sum + d.kwh, 0);

    const chart: ChartPoint[] = [];
    const thisMonth = monthDays(month);
    for (const d of thisMonth) {
      if (d >= input.today) break;
      const k = dayDiff(series.firstDay, d);
      chart.push({ day: d, actual: k >= 0 ? (v[k] ?? null) : null, forecast: null });
    }
    if (chart.length && chart[chart.length - 1]!.actual !== null) chart[chart.length - 1]!.forecast = chart[chart.length - 1]!.actual;
    for (const d of daily) chart.push({ day: d.day, actual: null, forecast: d.kwh });

    const mm = summarizeMonthly(monthly.nextMonth, model);
    nextMonthResult = {
      period: "nextMonth",
      status: "ok",
      model,
      modelLabel: MODEL_INFO[model].label,
      tested: picked !== null,
      note:
        picked !== null
          ? null
          : n >= MIN_DAYS.nextMonth.dow
            ? "Belum pernah diuji pada data ini. Memakai rata-rata per hari dalam minggu."
            : "Data masih sedikit. Perkiraan kasar dari SMA-7, belum teruji.",
      kwh: total,
      mae: picked !== null && mm ? mm.mae : null,
      baseline: finite(monthEnd.kwh) ? { label: "proyeksi bulan ini", value: monthEnd.kwh } : null,
      chart,
      chartUnit: "harian",
      models: reports,
      backtest: monthly.nextMonth
        .filter((e) => e.model === model)
        .slice(-8)
        .map((e) => ({ label: `${e.origin} → ${e.month}`, predicted: e.predicted, actual: e.actual })),
      backtestLabel: "Uji walk-forward bulan kalender berikutnya",
      trainFrom: series.firstDay,
      trainTo: lastDay,
      days: have,
      extra: { monthLabel: target, month: target, dailyForecast: daily, remainingDays: daysInMonth(target) },
    };
  }

  return {
    generatedAt: input.now,
    today: input.today,
    tomorrow,
    monthEnd,
    nextMonth: nextMonthResult,
    channelAverage,
    dailyAverage30,
    series: { firstDay: series.firstDay, days: n, complete: have },
    previousMonthKwh,
  };
}

