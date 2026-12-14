// Menjalankan evaluasi walk-forward pada histori SIMULASI dan mencetak tabelnya.
// Pemakaian: npm run evaluasi [tanggal-hari-ini YYYY-MM-DD]
// Angka yang keluar hanya menggambarkan cara kerja metode pada data buatan. Ini bukan akurasi perangkat GridWatch.
import { computeForecast, MODEL_INFO, simulateRows, type PeriodResult } from "../src/lib/forecast/index";

const today = process.argv[2] ?? new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const seconds = 12 * 3600;
const f = (v: number | null | undefined, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? "-" : v.toFixed(d));

function table(title: string, r: PeriodResult, unit: string) {
  console.log(`\n${title} (${unit})`);
  console.log("metode".padEnd(38), "uji".padStart(4), "MAE".padStart(9), "RMSE".padStart(9), "R2".padStart(8));
  for (const m of r.models) {
    const label = MODEL_INFO[m.id].label + (m.chosen ? "  <= dipakai" : "");
    if (!m.eligible) console.log(label.padEnd(38), `butuh ${m.minDays} hari`.padStart(31));
    else if (!m.metrics) console.log(label.padEnd(38), "belum ada hasil uji".padStart(31));
    else console.log(label.padEnd(38), String(m.metrics.n).padStart(4), f(m.metrics.mae).padStart(9), f(m.metrics.rmse).padStart(9), f(m.metrics.r2).padStart(8));
  }
}

console.log(`Histori simulasi, hari ini = ${today}, 540 hari, SIMULASI (bukan data perangkat).`);
const started = Date.now();
const full = computeForecast({ rows: simulateRows(today, seconds, 540), today, secondsIntoToday: seconds, now: 1 });
console.log(`Waktu hitung: ${((Date.now() - started) / 1000).toFixed(1)} detik, ${full.series.complete} hari lengkap.`);
table("Besok", full.tomorrow, "kWh/hari");
table("Akhir bulan ini", full.monthEnd, "kWh/bulan");
table("Bulan depan", full.nextMonth, "kWh/bulan");

console.log("\nPengaruh jumlah data (metode yang dipakai):");
console.log("hari".padStart(6), "besok".padEnd(22), "akhir bulan".padEnd(22), "bulan depan");
for (const days of [5, 14, 30, 60, 120, 240, 540]) {
  const b = computeForecast({ rows: simulateRows(today, seconds, days), today, secondsIntoToday: seconds, now: 1 });
  const cell = (r: PeriodResult) => (r.status === "collecting" ? "mengumpulkan data" : `${r.model}${r.tested ? "" : " (belum teruji)"}`).padEnd(22);
  console.log(String(days).padStart(6), cell(b.tomorrow), cell(b.monthEnd), cell(b.nextMonth));
}
