import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRules, validateRuleConfig, wib, type ChannelNow, type Rule } from '../lib/automation.ts';
import type { ChannelId } from '../lib/types.ts';

const at = (iso: string) => Date.parse(iso);
const channels = (powers: number[], relays: (boolean | null)[] = [true, true, true, true]) =>
  new Map<ChannelId, ChannelNow>(powers.map((p, k) => [(k + 1) as ChannelId, { power: p, relayOn: relays[k] ?? null }]));
const allOn = { relay1: true, relay2: true, relay3: true, relay4: true };
const rule = (id: string, config: Partial<Rule['config']>, state: Rule['state'] = {}): Rule => ({
  id: `${id}-0000-0000-0000-000000000000`,
  config: { kind: 'power', target: 1, source: 1, action: 'off', value: 0, time: '00:00', priority: 2, ...config },
  state,
});

test('WIB = UTC + 7 jam', () => {
  assert.deepEqual(wib(at('2026-12-14T17:30:00Z')), { day: '2026-12-15', minutes: 30 });
});

test('timer mematikan kanal saat waktunya habis lalu terhapus', () => {
  const now = at('2026-12-14T10:00:00Z');
  const r = evaluateRules([rule('aaaaaaaa', { kind: 'timer', value: 15 }, { due: now - 1 })], channels([1, 1, 1, 1]), allOn, {}, now);
  assert.deepEqual(r.commands, [{ target: 'relay1', value: false }]);
  assert.deepEqual(r.deleted, ['aaaaaaaa-0000-0000-0000-000000000000']);
});

test('jadwal berjalan sekali sehari pada jam WIB', () => {
  const rules = [rule('bbbbbbbb', { kind: 'schedule', time: '22:00', action: 'off', target: 2 })];
  const first = evaluateRules(rules, channels([1, 1, 1, 1]), allOn, {}, at('2026-12-14T15:00:30Z'));
  assert.deepEqual(first.commands, [{ target: 'relay2', value: false }]);
  const again = evaluateRules([{ ...rules[0]!, state: first.updates[0]!.state }], channels([1, 1, 1, 1]), allOn, {}, at('2026-12-14T15:01:00Z'));
  assert.equal(again.commands.length, 0);
});

test('aturan daya butuh 2 bacaan berturut-turut dan aktif lagi setelah turun', () => {
  let state = {};
  const step = (power: number) => {
    const r = evaluateRules([rule('cccccccc', { kind: 'power', value: 1 }, state)], channels([power, 0, 0, 0]), allOn, {}, Date.now());
    state = r.updates[0]?.state ?? state;
    return r.commands.length;
  };
  assert.deepEqual([step(2), step(2), step(2), step(0.5), step(2), step(2)], [0, 1, 0, 0, 0, 1]);
});

test('aturan energi menjumlahkan Wh dengan trapesium dan reset tiap hari', () => {
  let state = {};
  let fired = 0;
  let now = at('2026-12-14T10:00:00Z');
  for (let k = 0; k < 1300; k++) {
    now += 3000;
    const r = evaluateRules([rule('dddddddd', { kind: 'energy', value: 1, action: 'notify' }, state)], channels([1, 0, 0, 0]), allOn, {}, now);
    state = r.updates[0]?.state ?? state;
    fired += r.notifications.length;
  }
  // 1 W selama 3600 detik = 1 Wh. 1300 × 3 detik = 3900 detik.
  assert.equal(fired, 1);
});

test('antarkanal: saat kanal 1 menyala, kanal 3 dimatikan', () => {
  const r1 = rule('eeeeeeee', { kind: 'relay', source: 1, target: 3, action: 'off' }, { sourceOn: false });
  const r = evaluateRules([r1], channels([1, 0, 1, 0], [true, false, true, false]), { ...allOn, relay2: false, relay4: false }, {}, Date.now());
  assert.deepEqual(r.commands, [{ target: 'relay3', value: false }]);
});

test('prioritas: kanal prioritas 3 dimatikan lebih dulu, satu kanal per bacaan', () => {
  const rules = [
    rule('11111111', { kind: 'shed', target: 1, priority: 1 }, { over: 1 }),
    rule('33333333', { kind: 'shed', target: 3, priority: 3 }, { over: 1 }),
  ];
  const r = evaluateRules(rules, channels([2, 2, 2, 2]), allOn, { totalThresholdW: 6 }, Date.now());
  assert.deepEqual(r.commands, [{ target: 'relay3', value: false }]);
});

test('validasi menolak aturan yang tidak masuk akal', () => {
  assert.throws(() => validateRuleConfig({ kind: 'timer', target: 1, action: 'on', value: 5 }));
  assert.throws(() => validateRuleConfig({ kind: 'relay', target: 1, source: 1, action: 'off' }));
  assert.throws(() => validateRuleConfig({ kind: 'schedule', target: 1, action: 'off', time: '25:00' }));
  assert.equal(validateRuleConfig({ kind: 'shed', target: 4, action: 'off', priority: 3 }).priority, 3);
});
