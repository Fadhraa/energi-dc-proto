// Tes integrasi fitur-tambahan.sql + API dengan PostgreSQL lokal (PGlite), tanpa Supabase.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createApp } from '../lib/app.js';
import { hashPassword } from '../lib/auth.js';

const pg = new PGlite();
let passed = 0;
const check = async (name, f) => { await f(); passed++; console.log(`PASS ${name}`); };
await pg.exec('create role anon;create role authenticated;create role service_role bypassrls;');
const setup = await readFile(new URL('../supabase/setup.sql', import.meta.url), 'utf8');
const extra = await readFile(new URL('../supabase/fitur-tambahan.sql', import.meta.url), 'utf8');
await pg.exec(setup);
const rpc = async (name, params = {}) => {
  const keys = Object.keys(params);
  const r = await pg.query(`select public.${name}(${keys.map((k, i) => `${k}=>$${i + 1}`).join(',')}) as data`,
    Object.values(params).map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v)));
  return r.rows[0].data;
};

let clock = Date.parse('2026-12-14T03:00:00Z');
const sent = [];
const errors = [];
const env = { DEVICE_TOKEN: 'dev-token', SESSION_SECRET: 'session-secret', TELEGRAM_BOT_TOKEN: 'bot' };
const app = createApp({
  env, db: { rpc }, now: () => clock, delay: async () => {},
  logger: { error: (...a) => errors.push(a.join(' ')) },
  telegramFetch: async (url, init) => { sent.push(JSON.parse(init.body).text); return new Response('{"ok":true}'); },
});
const ingest = async (kanal, relay_on = { relay1: true }) => {
  clock += 3000;
  const r = await app(new Request('http://local/api/ingest', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-device-token': env.DEVICE_TOKEN },
    body: JSON.stringify({ kanal, relay_on }),
  }));
  assert.equal(r.status, 200);
  return r.json();
};
const fan = (i, extra = {}) => [{ ch: 1, v: 5, i, p: +(5 * i).toFixed(4), ...extra }];

try {
  await check('ingest tetap berhasil sebelum fitur-tambahan.sql dipasang', async () => {
    const r = await ingest(fan(0.16));
    assert.equal(r.ok, true);
    assert.ok(errors.some((e) => e.includes('engine_failed')));
  });

  await pg.exec(extra);
  await check('fitur-tambahan.sql bisa dijalankan berulang', async () => { await pg.exec(extra); await pg.exec(setup); await pg.exec(extra); });

  await rpc('dc_upsert_user', { p_username: 'admin', p_password_hash: hashPassword('PasswordUji!123'), p_role: 'admin' });
  const login = await (await app(new Request('http://local/api/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'PasswordUji!123' }),
  }))).json();
  const auth = { authorization: `Bearer ${login.token}` };
  const api = async (path, method = 'GET', body) => {
    const r = await app(new Request(`http://local${path}`, {
      method, headers: { ...auth, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
    }));
    return { status: r.status, body: await r.json() };
  };
  const chat = await pg.query("select id from public.gridwatch_users where username='admin'");
  await pg.query("insert into public.gridwatch_telegram_subscriptions(user_id,chat_id) values($1,555)", [chat.rows[0].id]);

  await check('rute fitur butuh login', async () => {
    for (const path of ['/api/learning', '/api/automation', '/api/energy', '/api/forecast']) {
      assert.equal((await app(new Request(`http://local${path}`))).status, 401);
    }
  });

  await check('kalibrasi dari website lalu data ESP32 membentuk profil', async () => {
    const start = await api('/api/learning', 'POST', { action: 'start', channel: 1, kind: 'single' });
    assert.equal(start.status, 200);
    for (let k = 0; k < 24; k++) await ingest(fan(0.16 + (k % 3) * 0.001));
    const s = (await api('/api/learning?channel=1')).body;
    assert.equal(s.channels['1'].status, 'active');
    assert.equal(s.channels['1'].profile.patterns.length, 1);
    assert.ok(s.samples.length > 20);
  });

  await check('anomali tersimpan sebagai kejadian dan terkirim ke Telegram sekali', async () => {
    sent.length = 0;
    for (let k = 0; k < 6; k++) await ingest(fan(0.23));
    const s = (await api('/api/learning?channel=1')).body;
    const open = s.events.filter((e) => e.kind === 'pattern' && !e.closedAt);
    assert.equal(open.length, 1);
    assert.equal(sent.length, 1);
    assert.match(sent[0], /Pola arus berbeda/);
    const notified = await pg.query('select count(*)::int n from public.gridwatch_learning_events where notified_at is not null');
    assert.equal(notified.rows[0].n, 1);
  });

  await check('kejadian tertutup saat arus kembali normal', async () => {
    for (let k = 0; k < 6; k++) await ingest(fan(0.16));
    const s = (await api('/api/learning?channel=1')).body;
    assert.ok(s.events.every((e) => e.closedAt));
  });

  await check('aksi pengguna yang tidak berlaku ditolak dengan jelas', async () => {
    const r = await api('/api/learning', 'POST', { action: 'accept_offer', channel: 1 });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'tidak_ada_tawaran');
  });

  await check('rev mencegah state saling menimpa', async () => {
    const before = (await rpc('dc_learning', { p_channel: 1, p_limit: 1 })).channels['1'];
    const ok = await rpc('dc_learning_set', { p_channel: 1, p_rev: before.rev, p_state: before.state, p_message: '' });
    const stale = await rpc('dc_learning_set', { p_channel: 1, p_rev: before.rev, p_state: before.state, p_message: '' });
    assert.equal(ok.ok, true);
    assert.equal(stale.ok, false);
  });

  await check('timer dari website mematikan relay lewat balasan ingest', async () => {
    await rpc('dc_command', { p_target: 'relay1', p_nilai: true });
    const created = await api('/api/automation', 'POST', { action: 'create', rule: { kind: 'timer', target: 1, action: 'off', value: 1 } });
    assert.equal(created.status, 200);
    assert.match(created.body.rules[0].text, /setelah 1 menit/);
    const extended = await api('/api/automation', 'POST', { action: 'extend', id: created.body.rules[0].id, minutes: 5 });
    assert.equal(extended.body.rules[0].state.due - created.body.rules[0].state.due, 5 * 60_000);
    clock += 6 * 60_000 + 1000;
    const r = await ingest(fan(0.16));
    assert.equal(r.perintah.relay1, false);
    assert.equal((await api('/api/automation')).body.rules.length, 0);
  });

  await check('aturan tidak valid ditolak', async () => {
    const r = await api('/api/automation', 'POST', { action: 'create', rule: { kind: 'timer', target: 9, action: 'off', value: 5 } });
    assert.equal(r.status, 400);
  });

  await check('energi harian dan anggaran tersimpan', async () => {
    const put = await api('/api/energy', 'PUT', { dailyKwh: 0.05, monthlyKwh: 1.2 });
    assert.equal(put.body.budget.monthlyKwh, 1.2);
    const e = (await api('/api/energy?days=7')).body;
    assert.equal(e.timezone, 'Asia/Jakarta');
    assert.ok(e.days.some((d) => d.channel === 1 && d.kwh > 0));
    assert.equal(e.budget.dailyKwh, 0.05);
  });

  await check('histori energi lama diringkas sekali lalu tetap, dan batas 800 hari berlaku', async () => {
    const anchor = "((date_trunc('day', now() at time zone 'Asia/Jakarta') - interval '3 days' + interval '12 hours') at time zone 'Asia/Jakarta')";
    await pg.query(`insert into public.pengukuran(created_at,channel,voltage_v,current_a,power_w)
      select ${anchor} + (g || ' seconds')::interval, 1, 5, 0.02, 100 from generate_series(0,597,3) g`);
    const day = (await pg.query("select to_char((now() at time zone 'Asia/Jakarta')::date - 3,'YYYY-MM-DD') d")).rows[0].d;
    const first = (await api('/api/energy?days=10')).body;
    const row = first.days.find((d) => d.day === day && d.channel === 1);
    assert.ok(row, 'hari lampau muncul');
    assert.ok(Math.abs(row.kwh - 0.016583) < 1e-4, String(row.kwh));
    assert.equal(Math.round(row.covered_s), 597);
    assert.ok((await pg.query('select count(*)::int n from public.gridwatch_energy_daily')).rows[0].n > 0);
    // Data mentah tambahan untuk hari yang sudah lewat tidak mengubah ringkasan (hari lampau dianggap final).
    await pg.query(`insert into public.pengukuran(created_at,channel,voltage_v,current_a,power_w)
      select ${anchor} + interval '1 hour' + (g || ' seconds')::interval, 1, 5, 0.02, 100 from generate_series(0,597,3) g`);
    const second = (await api('/api/energy?days=10')).body.days.find((d) => d.day === day && d.channel === 1);
    assert.equal(second.kwh, row.kwh);
    const big = await api('/api/energy?days=5000');
    assert.equal(big.status, 200);
  });

  await check('prediksi tersimpan dengan tanggal pembuatan, satu baris per hari per target', async () => {
    const row = (kwh, kind = 'tomorrow', model = 'linear', target = '2026-12-15') => ({ kind, target, model, predicted_kwh: kwh, detail: { mae: 0.3 } });
    assert.equal((await api('/api/forecast', 'POST', { rows: [row(4.2)], over: false })).body.saved, 1);
    assert.equal((await api('/api/forecast', 'POST', { rows: [row(4.6), row(140, 'month_end', 'sma7', '2026-12')], over: false })).body.saved, 2);
    const log = (await api('/api/forecast')).body.log;
    assert.equal(log.length, 2);
    assert.equal(log.find((l) => l.kind === 'tomorrow').predicted_kwh, 4.6);
    assert.ok(log.every((l) => /^\d{4}-\d{2}-\d{2}$/.test(l.created_on)));
    assert.equal((await api('/api/forecast', 'POST', { rows: [row(1, 'besok')] })).status, 400);
    assert.equal((await api('/api/forecast', 'POST', { rows: [row(1, 'tomorrow', 'arima')] })).status, 400);
    assert.equal((await api('/api/forecast', 'POST', { rows: [row(-3)] })).status, 400);
  });

  await check('peringatan anggaran: satu kejadian per bulan, tanpa notifikasi ganda, tertutup saat aman', async () => {
    sent.length = 0;
    const over = { rows: [], over: true, month: '2026-12', predictedKwh: 150, budgetKwh: 135 };
    assert.equal((await api('/api/forecast', 'POST', over)).status, 200);
    assert.equal(sent.length, 1);
    assert.match(sent[0], /melebihi anggaran/);
    await api('/api/forecast', 'POST', { ...over, predictedKwh: 152 });
    await api('/api/forecast', 'POST', over);
    assert.equal(sent.length, 1, 'tidak dikirim ulang');
    const open = (await api('/api/learning')).body.events.filter((e) => e.kind === 'forecast_budget' && !e.closedAt);
    assert.equal(open.length, 1);
    assert.equal(open[0].channel, 0);
    await api('/api/forecast', 'POST', { rows: [], over: false, month: '2026-12' });
    assert.equal((await api('/api/learning')).body.events.filter((e) => e.kind === 'forecast_budget' && !e.closedAt).length, 0);
    // Bulan baru: kejadian baru boleh dikirim lagi.
    await api('/api/forecast', 'POST', { ...over, month: '2027-01' });
    assert.equal(sent.length, 2);
  });

  await check('firmware lama (tanpa relay_on dan startup) tetap diterima', async () => {
    const r = await ingest([{ ch: 2, v: 12, i: 0.2, p: 2.4 }], {});
    assert.equal(r.ok, true);
  });

  await check('tabel baru memakai RLS dan tertutup untuk anon', async () => {
    const r = await pg.query("select relname,relrowsecurity from pg_class join pg_namespace n on n.oid=relnamespace where n.nspname='public' and relkind='r' and relname like 'gridwatch_%'");
    assert.ok(r.rows.every((x) => x.relrowsecurity));
    await pg.exec('set role anon');
    await assert.rejects(rpc('dc_learning'), (e) => e.code === '42501');
    await pg.exec('reset role');
  });
} finally {
  await pg.close();
}
console.log(`\n${passed} pemeriksaan fitur tambahan lolos (PostgreSQL lokal, bukan Supabase).`);
