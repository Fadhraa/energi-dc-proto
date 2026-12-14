// Histori energi SIMULASI untuk Mode Simulasi. Dibuat dari rumus deterministik (pola mingguan, musim, tren,
// perubahan pola pemakaian, dan beberapa hari alat offline). Ini bukan data perangkat asli.
// Hasil prediksi dari data ini tetap dihitung oleh algoritma di engine.ts, bukan ditulis tangan.
import { addDays, dayDiff, type EnergyRow, parseDay, weekday } from "./series";

/** Energi dasar kWh/hari per kanal, sebanding dengan daya contoh dashboard simulasi. */
const BASE_KWH = [0.72, 0.69, 2.35, 0.38] as const;
const WEEKEND = [1.25, 0.55, 1.1, 1.2] as const;
const SEASON_WEIGHT = [0.3, 0.1, 1.5, 0.2] as const;

/** Berapa hari sebelum hari ini pola pemakaian berubah (AC kamar dan ruang keluarga dipakai lebih lama). */
export const SIM_SHIFT_DAYS_AGO = 45;
export const SIM_HISTORY_DAYS = 540;

function hash(n: number): number {
  let x = Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}

function dayNumber(day: string): number {
  return Math.round(parseDay(day) / 86_400_000);
}

export function simulatedKwh(day: string, channel: 1 | 2 | 3 | 4, today: string): number {
  const c = channel - 1;
  const n = dayNumber(day);
  const w = weekday(day);
  const weekend = w === 0 || w === 6 ? WEEKEND[c]! : 1;
  const yearDay = (n % 365) / 365;
  const season = 1 + 0.1 * SEASON_WEIGHT[c]! * Math.sin(2 * Math.PI * (yearDay - 0.12));
  const trend = 1 + 0.00025 * (n - dayNumber(today));
  const ago = dayDiff(day, today);
  const shift = ago <= SIM_SHIFT_DAYS_AGO ? (c === 2 ? 1.34 : c === 0 ? 1.1 : 1) : 1;
  const weather = 1 + (hash(n * 7 + 1) - 0.5) * 0.14;
  const own = 1 + (hash(n * 13 + channel) - 0.5) * 0.16;
  const away = hash(n * 29 + 5) < 0.03 ? 0.6 : 1;
  return Math.max(0.02, BASE_KWH[c]! * weekend * season * trend * shift * weather * own * away);
}

/** Beberapa hari ESP32 offline: separuh hari tidak terekam. Hari itu harus diperlakukan sebagai data hilang. */
function offlineShare(day: string): number {
  return hash(dayNumber(day) * 53 + 3) < 0.012 ? 0.5 : 1;
}

export function simulateRows(today: string, secondsIntoToday: number, days = SIM_HISTORY_DAYS): EnergyRow[] {
  const rows: EnergyRow[] = [];
  const span = Math.min(days, SIM_HISTORY_DAYS);
  for (let back = span - 1; back >= 0; back--) {
    const day = addDays(today, -back);
    const isToday = back === 0;
    const share = isToday ? Math.min(1, Math.max(60, secondsIntoToday) / 86_400) : offlineShare(day);
    for (const channel of [1, 2, 3, 4] as const) {
      rows.push({
        day,
        channel,
        kwh: Math.round(simulatedKwh(day, channel, today) * share * 10000) / 10000,
        covered_s: Math.round(share * 86_400),
      });
    }
  }
  return rows;
}
