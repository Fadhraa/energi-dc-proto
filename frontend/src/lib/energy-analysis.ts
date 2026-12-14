// Perhitungan halaman Analisis energi. Semua angka berasal dari energi harian terukur (metode trapesium di server).
import type { ChannelId } from "@/types/gridwatch";

export interface DayRow {
  day: string;
  channel: number;
  kwh: number;
  covered_s: number;
}

export interface DaySummary {
  day: string;
  total: number;
  perChannel: Record<ChannelId, number>;
  /** Bagian hari yang punya data (0–1). Hari ini dibandingkan dengan waktu yang sudah berjalan. */
  coverage: number;
}

export interface EnergyAnalysis {
  days: DaySummary[];
  today: DaySummary;
  monthKwh: number;
  monthPerChannel: Record<ChannelId, number>;
  last7: Record<ChannelId, number> & { total: number };
  prev7: Record<ChannelId, number> & { total: number };
  completeDays: number;
  projection: { ready: boolean; kwh: number | null; dailyAverage: number | null; basis: number };
}

/** Hari dianggap lengkap jika data mencakup minimal 95% hari itu. */
export const COMPLETE_COVERAGE = 0.95;
export const PROJECTION_MIN_DAYS = 7;
const IDS: ChannelId[] = [1, 2, 3, 4];
const zero = () => ({ 1: 0, 2: 0, 3: 0, 4: 0 }) as Record<ChannelId, number>;

function addDays(day: string, delta: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function analyzeEnergy(rows: DayRow[], today: string, secondsIntoToday: number, span = 62): EnergyAnalysis {
  const map = new Map<string, DaySummary>();
  for (let k = span - 1; k >= 0; k--) {
    const day = addDays(today, -k);
    map.set(day, { day, total: 0, perChannel: zero(), coverage: 0 });
  }
  for (const row of rows) {
    const entry = map.get(row.day);
    if (!entry || row.channel < 1 || row.channel > 4) continue;
    entry.perChannel[row.channel as ChannelId] += row.kwh;
    entry.total += row.kwh;
    const length = row.day === today ? Math.max(1, secondsIntoToday) : 86400;
    entry.coverage = Math.max(entry.coverage, Math.min(1, row.covered_s / length));
  }
  const days = [...map.values()];
  const todaySummary = map.get(today)!;
  const month = today.slice(0, 7);
  const monthDays = days.filter((d) => d.day.startsWith(month));
  const monthPerChannel = zero();
  for (const d of monthDays) for (const id of IDS) monthPerChannel[id] += d.perChannel[id];
  const monthKwh = monthDays.reduce((sum, d) => sum + d.total, 0);

  const window = (from: number, to: number) => {
    const out = { ...zero(), total: 0 };
    for (let k = from; k < to; k++) {
      const d = map.get(addDays(today, -k));
      if (!d) continue;
      for (const id of IDS) out[id] += d.perChannel[id];
      out.total += d.total;
    }
    return out;
  };

  // Proyeksi: rata-rata 7 hari lengkap terakhir dikalikan sisa hari bulan ini, ditambah pemakaian yang sudah terjadi.
  const complete = days.filter((d) => d.day !== today && d.coverage >= COMPLETE_COVERAGE).slice(-PROJECTION_MIN_DAYS);
  const ready = complete.length >= PROJECTION_MIN_DAYS;
  const dailyAverage = complete.length ? complete.reduce((s, d) => s + d.total, 0) / complete.length : null;
  const [y, m, dd] = today.split("-").map(Number) as [number, number, number];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const remainingToday = Math.max(0, 1 - secondsIntoToday / 86400);
  const projection =
    ready && dailyAverage !== null ? monthKwh + dailyAverage * (daysInMonth - dd + remainingToday) : null;

  return {
    days,
    today: todaySummary,
    monthKwh,
    monthPerChannel,
    last7: window(0, 7),
    prev7: window(7, 14),
    completeDays: days.filter((d) => d.day !== today && d.coverage >= COMPLETE_COVERAGE).length,
    projection: { ready, kwh: projection, dailyAverage, basis: complete.length },
  };
}

/** Energi kecil ditampilkan dalam Wh supaya angka prototipe DC tetap terbaca. */
export function formatEnergy(kwh: number | null | undefined): string {
  if (kwh === null || kwh === undefined || Number.isNaN(kwh)) return "—";
  if (Math.abs(kwh) < 1) return `${(kwh * 1000).toLocaleString("id-ID", { maximumFractionDigits: kwh * 1000 < 10 ? 2 : 1 })} Wh`;
  return `${kwh.toLocaleString("id-ID", { maximumFractionDigits: 2 })} kWh`;
}

export function secondsIntoDayWIB(now = Date.now()): number {
  const shifted = new Date(now + 7 * 3600_000);
  return shifted.getUTCHours() * 3600 + shifted.getUTCMinutes() * 60 + shifted.getUTCSeconds();
}
