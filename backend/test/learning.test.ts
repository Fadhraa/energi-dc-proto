import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAction,
  emptyState,
  fitPatterns,
  makeBand,
  processReading,
  reviewObservation,
  RULES,
  type LearningState,
  type LoadKind,
  type Reading,
} from '../lib/learning.ts';

const V = 5;
let clock = 1_800_000_000_000;
let seed = 7;
const jitter = (value: number, ratio = 0.01) => {
  seed = (seed * 16807) % 2147483647;
  return value * (1 + ((seed / 2147483647) * 2 - 1) * ratio);
};
const reading = (current: number, relayOn: boolean | null = true, extra: Partial<Reading> = {}): Reading => ({
  current,
  power: current * V,
  voltage: V,
  relayOn,
  ...extra,
});

function feed(state: LearningState, currents: number[], step = 3000) {
  const events: { op: string; kind: string; message?: string }[] = [];
  for (const current of currents) {
    clock += step;
    const result = processReading(state, reading(current), clock);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

function calibrated(kind: LoadKind, levels: number[], perLevel: number): LearningState {
  let state = applyAction(emptyState(), { action: 'start', kind }, clock).state;
  // Relay baru dilaporkan menyala: 6 detik pertama dilewati.
  state = feed(state, [0.16, 0.16, 0.16]).state;
  for (const level of levels) state = feed(state, Array.from({ length: perLevel }, () => jitter(level))).state;
  return state;
}

test('rentang normal = median ± 3 × skala, minimal ±15%', () => {
  const band = makeBand([0.16, 0.16, 0.161, 0.159, 0.16], RULES.currentFloorA);
  assert.equal(band.median, 0.16);
  assert.equal(band.scale, 0.008);
  assert.equal(band.low, 0.136);
  assert.equal(band.high, 0.184);
});

test('kalibrasi satu mode selesai di 20 sampel dan 6 detik awal tidak dipakai', () => {
  let state = applyAction(emptyState(), { action: 'start', kind: 'single' }, clock).state;
  state = feed(state, [0.4, 0.16]).state;
  assert.equal(state.calibration?.samples.length, 0, 'bacaan awal relay dilewati');
  state = feed(state, Array.from({ length: 22 }, () => jitter(0.16))).state;
  assert.equal(state.status, 'active');
  assert.equal(state.profile?.patterns.length, 1);
  assert.equal(state.profile?.samples, 20);
});

test('beberapa mode: tiga kecepatan kipas menjadi tiga pola', () => {
  const state = calibrated('multi', [0.1, 0.16, 0.23], 20);
  assert.equal(state.status, 'active');
  assert.deepEqual(state.profile!.patterns.map((p) => Math.round(p.current.median * 1000)), [100, 160, 230]);
  assert.ok(state.profile!.silhouette! >= 0.7);
});

test('otomatis: data rapat selesai di 20, tiga mode diperpanjang ke 60', () => {
  const tight = calibrated('auto', [0.16], 24);
  assert.equal(tight.profile?.samples, 20);
  // Mode otomatis hanya mengenal kecepatan yang dicoba selama kalibrasi.
  let three = applyAction(emptyState(), { action: 'start', kind: 'auto' }, clock).state;
  three = feed(three, [0.1, 0.1, 0.1]).state;
  for (let round = 0; round < 3; round++) for (const level of [0.1, 0.16, 0.23]) three = feed(three, Array.from({ length: 7 }, () => jitter(level))).state;
  assert.equal(three.profile?.samples, 60);
  assert.equal(three.profile?.patterns.length, 3);
});

test('dua mode yang rentangnya tumpang tindih tidak dipaksa dipisah', () => {
  const samples = [...Array(30)].map((_, i) => ({ i: i % 2 ? jitter(0.386) : jitter(0.435), p: 0 }));
  const fit = fitPatterns(samples.map((s) => ({ ...s, p: s.i * V })));
  assert.equal(fit.patterns.length, 1);
});

test('lonjakan tunggal tidak memicu peringatan, tiga bacaan menyimpang memicu', () => {
  let state = calibrated('single', [0.16], 24);
  const spike = feed(state, [0.23, 0.16, 0.16, 0.16, 0.16]);
  assert.equal(spike.events.length, 0);
  state = spike.state;
  const sudden = feed(state, [0.23, 0.23, 0.23]);
  assert.deepEqual(sudden.events.map((e) => `${e.op}:${e.kind}`), ['open:pattern']);
  const back = feed(sudden.state, [0.16, 0.16, 0.16, 0.16, 0.16]);
  assert.ok(back.events.some((e) => e.op === 'close' && e.kind === 'pattern'));
});

test('gangguan putus-nyambung 300, 300, 160 mA terdeteksi', () => {
  const state = calibrated('single', [0.16], 24);
  const pattern = Array.from({ length: 30 }, (_, i) => [0.3, 0.3, 0.16][i % 3]!);
  const result = feed(state, pattern);
  assert.ok(result.events.some((e) => e.op === 'open' && e.kind === 'pattern'));
  assert.equal(result.state.offer, null, 'putus-nyambung tidak boleh ditawarkan sebagai pola baru');
});

test('pola baru ditawarkan setelah 20 bacaan stabil, bisa disimpan lalu dikembalikan', () => {
  let state = calibrated('multi', [0.1, 0.16], 30);
  const result = feed(state, Array.from({ length: 22 }, () => jitter(0.26)));
  assert.ok(result.events.some((e) => e.kind === 'new_pattern'));
  state = applyAction(result.state, { action: 'accept_offer' }, clock).state;
  assert.equal(state.profile!.patterns.length, 3);
  assert.equal(feed(state, [0.26, 0.26, 0.26, 0.26]).events.length, 0, '260 mA sekarang normal');
  state = applyAction(state, { action: 'restore' }, clock).state;
  assert.equal(state.profile!.patterns.length, 2);
});

test('beban satu mode tidak pernah menawarkan pola baru', () => {
  const state = calibrated('single', [0.16], 24);
  const result = feed(state, Array.from({ length: 40 }, () => jitter(0.26)));
  assert.equal(result.state.offer, null);
});

test('kenaikan pelan 160 → 230 mA selama 2 jam terdeteksi sebelum keluar rentang', () => {
  const state = calibrated('single', [0.16], 24);
  const steps = 2400;
  const currents = Array.from({ length: steps }, (_, k) => 0.16 + (0.07 * k) / steps);
  let s = state;
  let driftAt: number | null = null;
  let patternAt: number | null = null;
  for (let k = 0; k < steps; k++) {
    const r = feed(s, [currents[k]!]);
    s = r.state;
    for (const e of r.events) {
      if (e.op === 'open' && e.kind === 'drift' && driftAt === null) driftAt = currents[k]!;
      if (e.op === 'open' && e.kind === 'pattern' && patternAt === null) patternAt = currents[k]!;
    }
  }
  assert.ok(driftAt !== null && driftAt < 0.184, `pergeseran terdeteksi di ${driftAt}`);
  assert.ok(patternAt !== null, 'akhirnya juga keluar rentang');
  assert.ok(Math.abs(s.profile!.patterns[0]!.current.median - 0.16) < 0.002, 'profil tidak ikut bergeser');
});

test('lonjakan awal: 6 contoh menjadi acuan terkunci, kenaikan pelan tetap terdeteksi', () => {
  let state = calibrated('single', [0.16], 24);
  const start = (peak: number) => {
    clock += 3000;
    const off = processReading(state, reading(0, false), clock);
    clock += 3000;
    const on = processReading(off.state, reading(0.16, true, { startup: { peak, durationMs: 300 } }), clock);
    state = on.state;
    return on.events;
  };
  for (let k = 0; k < 6; k++) start(jitter(0.3, 0.02));
  assert.ok(state.startup.baseline);
  const events = [];
  for (let k = 0; k < 150; k++) events.push(...start(0.3 + (0.15 * k) / 150));
  assert.ok(events.some((e) => e.kind === 'startup' && e.op === 'open'));
  assert.ok(Math.abs(state.startup.baseline!.median - 0.3) < 0.01, 'acuan tidak ikut naik');
});

test('relay menyala tetapi arus nol memunculkan peringatan', () => {
  const state = calibrated('single', [0.16], 24);
  const result = feed(state, [0, 0, 0, 0]);
  assert.ok(result.events.some((e) => e.kind === 'relay_zero' && e.op === 'open'));
  assert.ok(!result.events.some((e) => e.kind === 'pattern'), 'arus nol bukan anomali pola');
});

test('arus mengalir saat relay mati memunculkan peringatan kritis', () => {
  let state = calibrated('single', [0.16], 24);
  const events = [];
  for (let k = 0; k < 6; k++) {
    clock += 3000;
    const r = processReading(state, reading(0.15, false), clock);
    state = r.state;
    events.push(...r.events);
  }
  assert.ok(events.some((e) => e.kind === 'relay_leak' && e.severity === 'critical'));
});

test('pengamatan hanya menghitung jeda ≤ 10 detik dan pembaruan butuh persetujuan', () => {
  let state = calibrated('single', [0.16], 24);
  const before = state.observation!.seconds;
  state = feed(state, Array.from({ length: 100 }, () => jitter(0.16))).state;
  assert.equal(Math.round(state.observation!.seconds - before), 300);
  state = feed(state, [0.16], 60_000).state;
  assert.equal(Math.round(state.observation!.seconds - before), 300, 'jeda 60 detik tidak dihitung');
  assert.equal(reviewObservation(state).ready, false);
  state.observation!.seconds = RULES.observationTargetSeconds;
  const done = feed(state, Array.from({ length: 30 }, () => jitter(0.165)));
  assert.ok(done.events.some((e) => e.kind === 'observation'));
  const review = reviewObservation(done.state);
  assert.equal(review.ready, true);
  const applied = applyAction(done.state, { action: 'apply_observation' }, clock).state;
  assert.equal(applied.profile!.source, 'observation');
  assert.equal(applied.profile!.patterns[0]!.anchor.median, done.state.profile!.patterns[0]!.anchor.median, 'acuan awal tetap');
});

test('pembaruan ditolak jika median baru terlalu jauh dari acuan awal', () => {
  let state = calibrated('single', [0.16], 24);
  state.observation!.reservoir = [Array.from({ length: 40 }, () => ({ i: 0.178, p: 0.89 }))];
  state.observation!.done = true;
  const review = reviewObservation(state);
  assert.equal(review.patterns[0]!.accepted, false);
  assert.throws(() => applyAction(state, { action: 'apply_observation' }, clock));
});

test('kalibrasi yang terlalu acak dinyatakan gagal', () => {
  let state = applyAction(emptyState(), { action: 'start', kind: 'single' }, clock).state;
  state = feed(state, [0.1, 0.1, 0.1]).state;
  state = feed(state, Array.from({ length: 20 }, (_, k) => 0.05 + (k % 5) * 0.06)).state;
  assert.equal(state.status, 'failed');
});
