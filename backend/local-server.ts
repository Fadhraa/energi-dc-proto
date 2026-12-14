/**
 * Mode lokal GridWatch: backend + database PostgreSQL (PGlite) berjalan di laptop.
 * Tidak butuh Vercel atau Supabase. ESP32 mengirim ke laptop lewat Wi-Fi yang sama.
 *
 *   npm run lokal        (dari folder backend, atau `npm run lokal` di folder utama untuk sekalian website)
 *
 * Data tersimpan di backend/.lokal/ (tidak ikut Git). Hapus folder itu untuk mulai dari nol.
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './lib/app.js';
import { hashPassword } from './lib/auth.js';
import { nodeHandler } from './lib/node-handler.js';
import { ApiError } from './lib/validation.js';
import type { Database } from './lib/types.js';

const root = dirname(fileURLToPath(import.meta.url));
const folder = join(root, '.lokal');
const configFile = join(folder, 'config.json');
mkdirSync(folder, { recursive: true });

interface LocalConfig {
  deviceToken: string;
  sessionSecret: string;
  authSecret: string;
  adminUsername: string;
  adminPassword: string;
}

function loadConfig(): LocalConfig {
  if (existsSync(configFile)) return JSON.parse(readFileSync(configFile, 'utf8')) as LocalConfig;
  const config: LocalConfig = {
    deviceToken: randomBytes(18).toString('base64url'),
    sessionSecret: randomBytes(32).toString('base64url'),
    authSecret: randomBytes(32).toString('base64url'),
    adminUsername: 'admin',
    adminPassword: `gw-${randomBytes(6).toString('base64url')}`,
  };
  writeFileSync(configFile, JSON.stringify(config, null, 2));
  return config;
}

const config = loadConfig();
const started = Date.now();
const pg = await PGlite.create(join(folder, 'data'));
await pg.exec(`do $$begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end$$;`);
for (const file of ['setup.sql', 'fitur-tambahan.sql']) {
  await pg.exec(await readFile(join(root, 'supabase', file), 'utf8'));
}

const db: Database = {
  async rpc(name, params = {}) {
    const keys = Object.keys(params);
    const values = Object.values(params).map((value) => (value !== null && typeof value === 'object' ? JSON.stringify(value) : value));
    try {
      const result = await pg.query<{ data: unknown }>(
        `select public.${name}(${keys.map((key, index) => `${key}=>$${index + 1}`).join(',')}) as data`,
        values,
      );
      return result.rows[0]?.data ?? null;
    } catch (error) {
      console.error(`[database] ${name}:`, error instanceof Error ? error.message : error);
      throw new ApiError(503, 'database_tidak_tersedia');
    }
  },
};

await db.rpc('dc_upsert_user', { p_username: config.adminUsername, p_password_hash: hashPassword(config.adminPassword), p_role: 'admin' });

// Telegram opsional: isi TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID di backend/.env.
// Pairing lewat tautan butuh alamat publik, jadi di mode lokal chat dihubungkan langsung dengan ID.
const chatId = Number(process.env.TELEGRAM_CHAT_ID);
if (process.env.TELEGRAM_BOT_TOKEN && Number.isSafeInteger(chatId) && chatId !== 0) {
  await pg.query(
    `insert into public.gridwatch_telegram_subscriptions(user_id,chat_id,display_name)
     select id,$1,'Mode lokal' from public.gridwatch_users where username=$2
     on conflict(user_id) do update set chat_id=excluded.chat_id,is_active=true,updated_at=now()`,
    [chatId, config.adminUsername],
  );
}

const app = createApp({
  db,
  env: {
    ...process.env,
    DEVICE_TOKEN: config.deviceToken,
    SESSION_SECRET: config.sessionSecret,
    BFF_PROXY_SECRET: '',
  },
});

const port = Number(process.env.PORT || 3002);
const server = createServer((req, res) => nodeHandler(req, res, app));
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(port, '0.0.0.0', () => {
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal)
    .map((item) => item!.address);
  const line = '─'.repeat(60);
  console.log(`\n${line}\nGridWatch mode lokal siap (${Date.now() - started} ms)\n${line}`);
  console.log(`Website      : http://localhost:3001  (tunggu sampai website selesai dimuat)`);
  console.log(`Login        : ${config.adminUsername} / ${config.adminPassword}`);
  console.log(`\nIsi di firmware ESP32:`);
  if (addresses.length === 0) console.log('  (laptop belum tersambung ke Wi-Fi)');
  for (const address of addresses) console.log(`  API_URL      = "http://${address}:${port}/api/ingest"`);
  console.log(`  DEVICE_TOKEN = "${config.deviceToken}"`);
  console.log(`\nData tersimpan di backend/.lokal. Tekan Ctrl+C untuk berhenti.\n${line}\n`);
});

const stop = async () => {
  server.close();
  await pg.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

export { config };
