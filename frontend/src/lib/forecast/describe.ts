// Turunan hasil prediksi untuk antarmuka: status anggaran, sisa anggaran, target harian, dan rencana penghematan.
// Semua angka dihitung dari hasil prediksi dan data aktual, tidak ada nilai tetap.
import type { PeriodKey, PeriodResult } from "./engine";

export interface Budget {
  dailyKwh: number | null;
  monthlyKwh: number | null;
}

export type BudgetKind = "none" | "ok" | "near" | "over";

/** Batas yang dibandingkan: harian untuk "besok", bulanan untuk akhir bulan dan bulan depan. */
export function budgetLimit(period: PeriodKey, budget: Budget | null): number | null {
  const value = period === "tomorrow" ? budget?.dailyKwh : budget?.monthlyKwh;
  return value && value > 0 ? value : null;
}

/** Aman <= 90% anggaran, mendekati 90-100%, melebihi > 100%. */
export function budgetStatus(kwh: number, limit: number | null): { kind: BudgetKind; ratio: number | null } {
  if (limit === null) return { kind: "none", ratio: null };
  const ratio = kwh / limit;
  return { kind: ratio > 1 ? "over" : ratio > 0.9 ? "near" : "ok", ratio };
}

export function percentChange(value: number, base: number | null | undefined): number | null {
  return base && base > 0 ? ((value - base) / base) * 100 : null;
}

/**
 * Sisa anggaran akhir bulan.
 * Target harian = sisa anggaran dibagi sisa waktu (hari setelah hari ini + sisa hari ini).
 * Contoh: anggaran 130, terpakai 60, sisa 18 hari penuh + 0,5 hari -> (130 - 60) / 18,5 = 3,78 kWh/hari.
 */
export function monthEndPlan(result: PeriodResult, monthlyBudget: number | null, secondsIntoToday: number) {
  const actual = result.extra.actualToDate ?? 0;
  const daysAfterToday = result.extra.remainingDays ?? 0;
  const timeLeft = daysAfterToday + Math.max(0, 1 - secondsIntoToday / 86_400);
  if (monthlyBudget === null || result.kwh === null) return null;
  const remaining = monthlyBudget - actual;
  return {
    actual,
    remaining,
    potentialExcess: Math.max(0, result.kwh - monthlyBudget),
    targetPerDay: remaining > 0 && timeLeft > 0 ? remaining / timeLeft : 0,
    timeLeft,
  };
}

export interface SavingSuggestion {
  channel: number;
  cutKwhPerDay: number;
  /** Persentase dari pemakaian rata-rata kanal itu. */
  percent: number;
  /** Jam per hari yang perlu dikurangi jika daya kanal diketahui. */
  hours: number | null;
}

export interface SavingPlan {
  excessKwh: number;
  excessRupiah: number | null;
  cutPerDay: number;
  contributors: { channel: number; avgKwh: number; share: number }[];
  suggestions: SavingSuggestion[];
  /** true jika pengurangan wajar pada perangkat saja belum menutup kelebihan. */
  notEnough: boolean;
}

const MAX_CUT_SHARE = 0.4;

/**
 * Rencana penghematan bila prediksi melebihi anggaran.
 * Kelebihan dibagi sisa hari menjadi target pengurangan per hari, lalu dibebankan ke kanal dengan
 * pemakaian terbesar, paling banyak 40% dari pemakaian rata-rata kanal itu agar tetap realistis.
 */
export function savingPlan(input: {
  kwh: number;
  limit: number;
  /** Pembagi hari untuk target per hari. */
  days: number;
  channelAverage: readonly number[] | null;
  powerW: readonly (number | null | undefined)[];
  tariff: number | null | undefined;
}): SavingPlan | null {
  const excess = input.kwh - input.limit;
  if (excess <= 0) return null;
  const cutPerDay = excess / Math.max(input.days, 1e-9);
  const total = input.channelAverage?.reduce((s, x) => s + x, 0) ?? 0;
  const contributors = (input.channelAverage ?? [])
    .map((avgKwh, k) => ({ channel: k + 1, avgKwh, share: total > 0 ? avgKwh / total : 0 }))
    .sort((a, b) => b.avgKwh - a.avgKwh);

  let left = cutPerDay;
  const suggestions: SavingSuggestion[] = [];
  for (const c of contributors) {
    if (left <= 1e-9 || c.avgKwh <= 0) break;
    const cut = Math.min(left, c.avgKwh * MAX_CUT_SHARE);
    const watts = input.powerW[c.channel - 1];
    suggestions.push({
      channel: c.channel,
      cutKwhPerDay: cut,
      percent: (cut / c.avgKwh) * 100,
      hours: watts && watts > 5 ? cut / (watts / 1000) : null,
    });
    left -= cut;
  }
  return {
    excessKwh: excess,
    excessRupiah: input.tariff ? excess * input.tariff : null,
    cutPerDay,
    contributors,
    suggestions,
    notEnough: left > 1e-9,
  };
}

/** Simulasi: daya (W) x jam dikurangi per hari x jumlah hari = energi yang dihemat. */
export function simulateSaving(input: { kwh: number; watts: number; hoursPerDay: number; days: number }) {
  const savedKwh = Math.max(0, (input.watts * input.hoursPerDay * input.days) / 1000);
  return { savedKwh, newKwh: Math.max(0, input.kwh - savedKwh) };
}

/**
 * Nilai aktual untuk sebuah prediksi yang pernah disimpan, atau null jika periodenya belum selesai atau datanya tidak lengkap.
 * Harian: hari target harus lengkap (>= 95%). Bulanan: bulan sudah lewat dan >= 90% harinya lengkap (hari hilang tidak dianggap nol).
 */
export function actualForTarget(
  kind: "tomorrow" | "month_end" | "next_month",
  target: string,
  info: ReadonlyMap<string, { measured: number; coverage: number }>,
  today: string,
): number | null {
  if (kind === "tomorrow") {
    if (target >= today) return null;
    const d = info.get(target);
    return d && d.coverage >= 0.95 ? d.measured : null;
  }
  if (target >= today.slice(0, 7)) return null; // bulan belum selesai
  const [y, m] = target.split("-").map(Number) as [number, number];
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let sum = 0;
  let count = 0;
  for (let day = 1; day <= length; day++) {
    const d = info.get(`${target}-${String(day).padStart(2, "0")}`);
    if (d && d.coverage >= 0.95) {
      sum += d.measured;
      count++;
    }
  }
  return count >= 0.9 * length ? (sum * length) / count : null;
}
