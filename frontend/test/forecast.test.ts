import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  buildSeries,
  computeForecast,
  dailyFeatures,
  fitBoost,
  fitForest,
  fitLinear,
  MIN_DAYS,
  type ModelReport,
  metrics,
  pickModel,
  pickTomorrowModel,
  simulateRows,
  walkForwardDaily,
  weekday,
  type EnergyRow,
} from "../src/lib/forecast/index";

const TODAY = "2026-12-14"; // Senin
const NOON = 12 * 3600;

/** Satu baris per kanal; total harian dibagi rata ke 4 kanal. */
function rowsFor(values: (number | null)[], today: string, opts: { covered?: Record<string, number>; todayKwh?: number; todayCovered?: number } = {}): EnergyRow[] {
  const rows: EnergyRow[] = [];
  const start = addDays(today, -values.length);
  values.forEach((total, k) => {
    const day = addDays(start, k);
    if (total === null) return;
    const covered = opts.covered?.[day] ?? 86_400;
    for (const channel of [1, 2, 3, 4]) rows.push({ day, channel, kwh: total / 4, covered_s: covered });
  });
  if (opts.todayKwh !== undefined) {
    for (const channel of [1, 2, 3, 4]) rows.push({ day: today, channel, kwh: opts.todayKwh / 4, covered_s: opts.todayCovered ?? NOON });
  }
  return rows;
}

const flat = (days: number, kwh: number) => Array.from({ length: days }, () => kwh);

test("metrik: MAE, RMSE, R2 sesuai hitungan tangan", () => {
  const m = metrics([1, 2, 3], [1, 2, 4]);
  assert.equal(m.n, 3);
  assert.ok(Math.abs(m.mae - 1 / 3) < 1e-12);
  assert.ok(Math.abs(m.rmse - Math.sqrt(1 / 3)) < 1e-12);
  assert.ok(Math.abs(m.r2! - 0.5) < 1e-12); // 1 - 1/2
  assert.equal(metrics([2, 2, 2], [2, 2, 3]).r2, null); // aktual konstan: R2 tidak terdefinisi
});

test("regresi linear menemukan hubungan linear; boosting menangkap pola bertingkat", () => {
  const X = Array.from({ length: 60 }, (_, i) => [i, (i * 7) % 5]);
  const y = X.map(([a, b]) => 2 * a! - 3 * b! + 5);
  const lin = fitLinear(X, y, 1e-6);
  assert.ok(Math.abs(lin.predict([10, 2]) - (2 * 10 - 6 + 5)) < 0.01);

  const stepX = Array.from({ length: 80 }, (_, i) => [i]);
  const stepY = stepX.map(([a]) => (a! < 40 ? 1 : 9));
  assert.ok(Math.abs(fitBoost(stepX, stepY).predict([10]) - 1) < 0.5);
  assert.ok(Math.abs(fitBoost(stepX, stepY).predict([70]) - 9) < 0.5);
  assert.ok(Math.abs(fitForest(stepX, stepY).predict([70]) - 9) < 0.5);
});

test("hari dengan data tidak lengkap menjadi null, bukan nol", () => {
  const values = flat(20, 4);
  const day = addDays(addDays(TODAY, -20), 8);
  const series = buildSeries(rowsFor(values, TODAY, { covered: { [day]: 43_200 } }), TODAY, NOON);
  assert.equal(series.values.length, 20);
  assert.equal(series.values[8], null);
  assert.equal(series.values.filter((x) => x === 4).length, 19);
});

test("fitur harian tidak membaca hari target atau sesudahnya", () => {
  const v = Array.from({ length: 40 }, (_, k) => 3 + (k % 7));
  const a = dailyFeatures(v, 30, 1)!;
  const changed = v.map((x, k) => (k >= 30 ? x * 100 : x));
  assert.deepEqual(dailyFeatures(changed, 30, 1), a);
});

test("walk-forward: prediksi suatu hari tidak berubah jika data sesudahnya diubah (tanpa kebocoran)", () => {
  const base = simulateRows(TODAY, NOON, 160);
  const v = buildSeries(base, TODAY, NOON).values;
  const tampered = v.map((x, k) => (k >= v.length - 10 && x !== null ? x * 5 : x));
  for (const id of ["sma7", "dow", "linear", "forest", "boost"] as const) {
    const a = walkForwardDaily(id, v, 0, 60);
    const b = walkForwardDaily(id, tampered, 0, 60);
    const cut = v.length - 10;
    const pairs = a.idx.map((i, k) => [i, a.predicted[k]!] as const).filter(([i]) => i < cut);
    assert.ok(pairs.length > 20, id);
    for (const [i, p] of pairs) {
      const q = b.predicted[b.idx.indexOf(i)];
      assert.ok(Math.abs(p - q!) < 1e-9, `${id} hari ${i}`);
    }
  }
});

test("akhir bulan: rumus SMA-7 dan hari berjalan tidak dihitung dua kali", () => {
  // 4 kWh/hari penuh sejak 20 Nov. Hari ini (14 Des) sudah 2 kWh dengan data 12 jam, dari 24 jam hari ini.
  const rows = rowsFor(flat(24, 4), TODAY, { todayKwh: 2, todayCovered: NOON });
  const b = computeForecast({ rows, today: TODAY, secondsIntoToday: NOON, now: Date.parse(`${TODAY}T05:00:00Z`) });
  const m = b.monthEnd;
  assert.equal(m.status, "ok");
  assert.equal(m.model, "sma7");
  assert.equal(m.tested, false);
  // 13 hari penuh (1-13 Des) = 52, hari ini = 2 terukur + 4 * 0,5 sisa, 17 hari tersisa = 68. Total 124.
  assert.ok(Math.abs(m.kwh! - (52 + 2 + 2 + 68)) < 1e-9, String(m.kwh));
  assert.ok(Math.abs(m.extra.actualToDate! - 54) < 1e-9);
  assert.equal(m.extra.remainingDays, 17);
});

test("akhir bulan: hari yang tidak terekam ditutup dengan level SMA-7, bukan nol", () => {
  const dayMissing = addDays(TODAY, -5);
  const rows = rowsFor(flat(24, 4), TODAY, { todayKwh: 0, todayCovered: 0, covered: { [dayMissing]: 43_200 } });
  // Hari itu terukur separuh (kWh 4 dari data penuh tetap tertulis 4 di rowsFor), jadi turunkan ke 2 kWh.
  for (const r of rows) if (r.day === dayMissing) r.kwh = 0.5;
  const b = computeForecast({ rows, today: TODAY, secondsIntoToday: NOON, now: Date.now() });
  assert.equal(b.monthEnd.extra.estimatedMissingDays, 1);
  // 12 hari penuh = 48, hari kurang = 2 terukur + 2 estimasi, hari ini 4, sisa 17 hari = 68. Total 124 (bukan 122).
  assert.ok(Math.abs(b.monthEnd.kwh! - 124) < 1e-9, String(b.monthEnd.kwh));
});

test("data belum cukup: status pengumpulan data, tidak ada angka karangan", () => {
  const rows = rowsFor(flat(4, 3), TODAY);
  const b = computeForecast({ rows, today: TODAY, secondsIntoToday: NOON, now: Date.now() });
  for (const p of [b.tomorrow, b.monthEnd, b.nextMonth]) {
    assert.equal(p.status, "collecting");
    assert.equal(p.kwh, null);
    assert.equal(p.collecting!.need, MIN_DAYS.tomorrow.sma7);
    assert.equal(p.collecting!.have, 4);
  }
});

test("pemilihan model: sederhana menang jika selisih MAE <= 3%, ML menang jika jelas lebih baik", () => {
  const make = (id: ModelReport["id"], mae: number, n = 50): ModelReport => ({
    id,
    label: id,
    family: id === "sma7" || id === "dow" ? "statistik" : "ml",
    minDays: 7,
    eligible: true,
    metrics: { n, mae, rmse: mae, r2: 0.5 },
    chosen: false,
  });
  assert.equal(pickModel([make("sma7", 1.0), make("linear", 0.98), make("forest", 1.2)], 14), "sma7");
  assert.equal(pickModel([make("sma7", 1.0), make("linear", 0.8)], 14), "linear");
  assert.equal(pickModel([make("sma7", 1.0, 5), make("linear", 0.5, 5)], 14), null); // titik uji kurang
  const off = make("linear", 0.1);
  off.eligible = false;
  assert.equal(pickModel([make("sma7", 1.0), off], 14), "sma7");
});

test("pola minggu yang jelas membuat model berbasis hari lebih baik dari SMA-7", () => {
  // Hari kerja 3 kWh, akhir pekan 7 kWh, 120 hari. Besok (Selasa) harus sekitar 3.
  const start = addDays(TODAY, -120);
  const values = Array.from({ length: 120 }, (_, k) => {
    const w = weekday(addDays(start, k));
    return w === 0 || w === 6 ? 7 : 3;
  });
  const b = computeForecast({ rows: rowsFor(values, TODAY), today: TODAY, secondsIntoToday: 3600, now: Date.now() });
  assert.equal(b.tomorrow.status, "ok");
  assert.notEqual(b.tomorrow.model, "sma7");
  assert.ok(Math.abs(b.tomorrow.kwh! - 3) < 0.5, String(b.tomorrow.kwh));
  assert.ok(b.tomorrow.mae! < 0.5);
});

test("bulan depan: jumlah hari mengikuti kalender, termasuk Februari kabisat", () => {
  const dec = computeForecast({ rows: simulateRows(TODAY, NOON, 120), today: TODAY, secondsIntoToday: NOON, now: Date.now() });
  assert.equal(dec.nextMonth.extra.dailyForecast!.length, 31);
  assert.equal(dec.nextMonth.extra.month, "2027-01");
  const jan = "2028-01-20";
  const feb = computeForecast({ rows: simulateRows(jan, NOON, 120), today: jan, secondsIntoToday: NOON, now: Date.now() });
  assert.equal(feb.nextMonth.extra.dailyForecast!.length, 29);
  assert.equal(feb.nextMonth.extra.month, "2028-02");
});

test("simulasi: ketiga periode dihitung dari data, bukan angka tetap", () => {
  const rows = simulateRows(TODAY, NOON);
  const a = computeForecast({ rows, today: TODAY, secondsIntoToday: NOON, now: 1 });
  assert.equal(a.tomorrow.status, "ok");
  assert.equal(a.monthEnd.status, "ok");
  assert.equal(a.nextMonth.status, "ok");
  assert.ok(a.tomorrow.tested && a.monthEnd.tested && a.nextMonth.tested);
  // Data dilipatgandakan -> prediksi ikut berubah, dan bulan depan setara jumlah hari * rata-rata harian.
  const doubled = rows.map((r) => ({ ...r, kwh: r.kwh * 2 }));
  const b = computeForecast({ rows: doubled, today: TODAY, secondsIntoToday: NOON, now: 1 });
  assert.ok(Math.abs(b.monthEnd.kwh! / a.monthEnd.kwh! - 2) < 0.15);
  assert.ok(b.tomorrow.kwh! > a.tomorrow.kwh! * 1.7);
  // Evaluasi pakai hari uji yang cukup banyak dan metrik terdefinisi.
  const chosen = a.tomorrow.models.find((m) => m.chosen)!;
  assert.ok(chosen.metrics!.n >= 14 && Number.isFinite(chosen.metrics!.rmse));
});

test("deterministik: data sama menghasilkan prediksi yang sama", () => {
  const rows = simulateRows(TODAY, NOON, 200);
  const a = computeForecast({ rows, today: TODAY, secondsIntoToday: NOON, now: 1 });
  const b = computeForecast({ rows, today: TODAY, secondsIntoToday: NOON, now: 1 });
  assert.equal(a.monthEnd.kwh, b.monthEnd.kwh);
  assert.equal(a.nextMonth.kwh, b.nextMonth.kwh);
  assert.equal(a.tomorrow.kwh, b.tomorrow.kwh);
});

import { budgetLimit, budgetStatus, monthEndPlan, savingPlan, simulateSaving, percentChange } from "../src/lib/forecast/index";

test("anggaran: batas, status, dan perubahan persen", () => {
  assert.equal(budgetLimit("tomorrow", { dailyKwh: 4, monthlyKwh: 100 }), 4);
  assert.equal(budgetLimit("monthEnd", { dailyKwh: 4, monthlyKwh: 100 }), 100);
  assert.equal(budgetLimit("nextMonth", { dailyKwh: 4, monthlyKwh: null }), null);
  assert.equal(budgetStatus(80, 100).kind, "ok");
  assert.equal(budgetStatus(95, 100).kind, "near");
  assert.equal(budgetStatus(101, 100).kind, "over");
  assert.equal(budgetStatus(5, null).kind, "none");
  assert.equal(percentChange(5, 4), 25);
  assert.equal(percentChange(5, 0), null);
});

test("sisa anggaran dan target harian akhir bulan", () => {
  // 124 kWh diprediksi, terpakai 54, anggaran 100, 17 hari penuh + setengah hari tersisa.
  const rows = rowsFor(flat(24, 4), TODAY, { todayKwh: 2, todayCovered: NOON });
  const b = computeForecast({ rows, today: TODAY, secondsIntoToday: NOON, now: 1 });
  const plan = monthEndPlan(b.monthEnd, 100, NOON)!;
  assert.ok(Math.abs(plan.remaining - 46) < 1e-9);
  assert.ok(Math.abs(plan.potentialExcess - 24) < 1e-9);
  assert.ok(Math.abs(plan.targetPerDay - 46 / 17.5) < 1e-9);
  assert.equal(monthEndPlan(b.monthEnd, null, NOON), null);
});

test("rencana penghematan: kelebihan, target per hari, pembebanan ke kanal terbesar, dan simulasi", () => {
  const plan = savingPlan({ kwh: 140, limit: 130, days: 10, channelAverage: [1, 0.5, 3, 0.5], powerW: [100, 80, 300, 0], tariff: 1500 })!;
  assert.equal(plan.excessKwh, 10);
  assert.equal(plan.excessRupiah, 15000);
  assert.equal(plan.cutPerDay, 1);
  assert.equal(plan.contributors[0]!.channel, 3);
  assert.ok(Math.abs(plan.contributors[0]!.share - 0.6) < 1e-9);
  // Kanal 3 rata-rata 3 kWh/hari, maksimal dipotong 40% = 1,2, jadi cukup untuk 1 kWh/hari.
  assert.equal(plan.suggestions.length, 1);
  assert.ok(Math.abs(plan.suggestions[0]!.cutKwhPerDay - 1) < 1e-9);
  assert.ok(Math.abs(plan.suggestions[0]!.hours! - 1 / 0.3) < 1e-9); // 1 kWh / 0,3 kW
  assert.equal(plan.notEnough, false);
  const hard = savingPlan({ kwh: 200, limit: 100, days: 10, channelAverage: [1, 1, 1, 1], powerW: [], tariff: null })!;
  assert.equal(hard.notEnough, true);
  assert.equal(savingPlan({ kwh: 90, limit: 100, days: 10, channelAverage: null, powerW: [], tariff: 1 }), null);
  const sim = simulateSaving({ kwh: 140, watts: 300, hoursPerDay: 2, days: 10 });
  assert.equal(sim.savedKwh, 6);
  assert.equal(sim.newKwh, 134);
});

import { actualForTarget } from "../src/lib/forecast/index";

test("aktual untuk prediksi tersimpan: hanya dari hari atau bulan yang sudah selesai dan lengkap", () => {
  const info = new Map<string, { measured: number; coverage: number }>();
  for (let d = 1; d <= 30; d++) info.set(`2026-11-${String(d).padStart(2, "0")}`, { measured: 4, coverage: 1 });
  assert.equal(actualForTarget("tomorrow", "2026-11-10", info, "2026-12-14"), 4);
  assert.equal(actualForTarget("tomorrow", "2026-12-14", info, "2026-12-14"), null); // belum selesai
  assert.equal(actualForTarget("month_end", "2026-11", info, "2026-12-14"), 120);
  assert.equal(actualForTarget("month_end", "2026-12", info, "2026-12-14"), null);
  info.set("2026-11-05", { measured: 1, coverage: 0.5 }); // hari tidak lengkap dilewati dan hasilnya diskalakan
  assert.equal(actualForTarget("next_month", "2026-11", info, "2026-12-14"), 120);
  for (let d = 6; d <= 15; d++) info.delete(`2026-11-${String(d).padStart(2, "0")}`);
  assert.equal(actualForTarget("next_month", "2026-11", info, "2026-12-14"), null); // < 90% hari
});

test("prediksi besok memakai Regresi Linear, kecuali model lain lebih baik lebih dari 10%", () => {
  const make = (id: ModelReport["id"], mae: number): ModelReport => ({
    id,
    label: id,
    family: id === "sma7" || id === "dow" ? "statistik" : "ml",
    minDays: 7,
    eligible: true,
    metrics: { n: 60, mae, rmse: mae, r2: 0.3 },
    chosen: false,
  });
  // SMA-7 lebih baik 2% saja: tetap Regresi Linear.
  assert.deepEqual(pickTomorrowModel([make("sma7", 0.98), make("linear", 1.0)], 14), { model: "linear", replacedLinear: false });
  // SMA-7 lebih baik 20%: Regresi Linear digantikan.
  assert.deepEqual(pickTomorrowModel([make("sma7", 0.8), make("linear", 1.0)], 14), { model: "sma7", replacedLinear: true });
  // Regresi Linear belum bisa dipakai (data kurang): jatuh ke metode statistik.
  const off = make("linear", 0.5);
  off.eligible = false;
  assert.equal(pickTomorrowModel([make("sma7", 1.0), off], 14).model, "sma7");
});
