// Deret energi harian untuk prediksi. Hari yang datanya tidak lengkap dianggap HILANG (null), bukan nol.

export const COMPLETE_COVERAGE = 0.95;
const DAY_MS = 86_400_000;

export interface EnergyRow {
  day: string;
  channel: number;
  kwh: number;
  covered_s: number;
}

export function parseDay(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}
export function addDays(day: string, n: number): string {
  return new Date(parseDay(day) + n * DAY_MS).toISOString().slice(0, 10);
}
export function dayDiff(from: string, to: string): number {
  return Math.round((parseDay(to) - parseDay(from)) / DAY_MS);
}
/** 0 = Minggu ... 6 = Sabtu. */
export function weekday(day: string): number {
  return new Date(parseDay(day)).getUTCDay();
}
export function isWeekend(day: string): boolean {
  const d = weekday(day);
  return d === 0 || d === 6;
}
export function monthOf(day: string): string {
  return day.slice(0, 7);
}
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
export function monthDays(month: string): string[] {
  return Array.from({ length: daysInMonth(month) }, (_, k) => `${month}-${String(k + 1).padStart(2, "0")}`);
}

export interface DayInfo {
  /** Energi terukur (kWh), termasuk hari yang tidak lengkap. */
  measured: number;
  /** Bagian dari waktu yang sudah berjalan yang punya data, 0 sampai 1. Hari lampau: dibanding 24 jam. */
  coverage: number;
  /** Detik yang punya data (kanal terbaik). Untuk hari ini, dibanding 86.400 detik, bukan waktu yang sudah berjalan. */
  coveredS: number;
  perChannel: [number, number, number, number];
}

export interface Series {
  today: string;
  /** Hari pertama deret model (hari lengkap pertama). */
  firstDay: string;
  /** Nilai kWh per hari mulai firstDay sampai kemarin. null = data hilang atau tidak lengkap. */
  values: (number | null)[];
  info: Map<string, DayInfo>;
  /** Energi terukur hari ini sampai sekarang. */
  todayInfo: DayInfo;
}

export function buildSeries(rows: readonly EnergyRow[], today: string, secondsIntoToday: number): Series {
  const info = new Map<string, DayInfo>();
  for (const row of rows) {
    if (row.channel < 1 || row.channel > 4 || !Number.isFinite(row.kwh) || row.kwh < 0) continue;
    const entry = info.get(row.day) ?? { measured: 0, coverage: 0, coveredS: 0, perChannel: [0, 0, 0, 0] as [number, number, number, number] };
    entry.measured += row.kwh;
    entry.perChannel[row.channel - 1]! += row.kwh;
    const length = row.day === today ? Math.max(1, secondsIntoToday) : 86_400;
    entry.coverage = Math.max(entry.coverage, Math.min(1, row.covered_s / length));
    entry.coveredS = Math.max(entry.coveredS, Math.min(86_400, row.covered_s));
    info.set(row.day, entry);
  }
  const todayInfo = info.get(today) ?? { measured: 0, coverage: 0, coveredS: 0, perChannel: [0, 0, 0, 0] as [number, number, number, number] };

  const past = [...info.keys()].filter((d) => d < today).sort();
  const completeDays = past.filter((d) => info.get(d)!.coverage >= COMPLETE_COVERAGE);
  if (completeDays.length === 0) return { today, firstDay: today, values: [], info, todayInfo };
  const firstDay = completeDays[0]!;
  const count = dayDiff(firstDay, today);
  const values: (number | null)[] = [];
  for (let k = 0; k < count; k++) {
    const d = info.get(addDays(firstDay, k));
    values.push(d && d.coverage >= COMPLETE_COVERAGE ? d.measured : null);
  }
  return { today, firstDay, values, info, todayInfo };
}

// ---------------------------------------------------------------- metrik

export interface Metrics {
  n: number;
  mae: number;
  rmse: number;
  /** null jika semua nilai aktual sama (R2 tidak terdefinisi). */
  r2: number | null;
}

export function metrics(actual: readonly number[], predicted: readonly number[]): Metrics {
  const n = actual.length;
  if (n === 0) return { n: 0, mae: NaN, rmse: NaN, r2: null };
  let abs = 0;
  let sq = 0;
  let mean = 0;
  for (let i = 0; i < n; i++) {
    const e = predicted[i]! - actual[i]!;
    abs += Math.abs(e);
    sq += e * e;
    mean += actual[i]! / n;
  }
  let total = 0;
  for (let i = 0; i < n; i++) total += (actual[i]! - mean) ** 2;
  return { n, mae: abs / n, rmse: Math.sqrt(sq / n), r2: total > 1e-12 ? 1 - sq / total : null };
}

export function mean(values: readonly (number | null | undefined)[], minCount = 1): number | null {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    sum += v;
    count++;
  }
  return count >= minCount ? sum / count : null;
}
