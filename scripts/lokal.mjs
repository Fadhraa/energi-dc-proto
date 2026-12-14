// Menjalankan backend lokal (port 3002) dan website (port 3001) sekaligus.
// Dipakai oleh `npm run lokal`. Tekan Ctrl+C untuk menghentikan keduanya.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const windows = process.platform === 'win32';
const run = (args, options = {}) =>
  spawn(windows ? 'npm.cmd' : 'npm', args, { stdio: 'inherit', shell: windows, ...options });

for (const part of ['backend', 'frontend']) {
  if (!existsSync(`${part}/node_modules`)) {
    console.log(`Memasang dependensi ${part} (sekali saja)...`);
    const code = await new Promise((resolve) => run(['--prefix', part, 'ci']).on('exit', resolve));
    if (code !== 0) process.exit(code ?? 1);
  }
}

const backend = run(['--prefix', 'backend', 'run', 'lokal']);
const configFile = 'backend/.lokal/config.json';
for (let i = 0; i < 120 && !existsSync(configFile); i++) await wait(250);
if (!existsSync(configFile)) {
  console.error('Backend lokal gagal dimulai.');
  backend.kill();
  process.exit(1);
}
const config = JSON.parse(readFileSync(configFile, 'utf8'));
const frontend = run(['--prefix', 'frontend', 'run', 'dev'], {
  env: {
    ...process.env,
    BACKEND_API_URL: `http://127.0.0.1:${process.env.PORT || 3002}`,
    AUTH_SECRET: config.authSecret,
    NEXT_TELEMETRY_DISABLED: '1',
  },
});

const stop = () => {
  backend.kill();
  frontend.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
backend.on('exit', stop);
frontend.on('exit', stop);
