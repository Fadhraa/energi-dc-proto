import 'node:fs';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

function loadDotEnv(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadDotEnv();

const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const backendUrl = (process.env.BACKEND_PUBLIC_URL || 'https://backend-nu-nine-95.vercel.app').trim().replace(/\/+$/, '');

if (!botToken || !webhookSecret) {
  console.error('Missing TELEGRAM_BOT_TOKEN or TELEGRAM_WEBHOOK_SECRET in environment / backend/.env');
  process.exit(1);
}

const webhookUrl = `${backendUrl}/api/telegram-webhook`;

const response = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    url: webhookUrl,
    secret_token: webhookSecret,
    allowed_updates: ['message'],
  }),
});

const result = await response.json();
if (!response.ok || !result.ok) {
  console.error('Failed to set Telegram webhook:', result);
  process.exit(1);
}

console.log(`Telegram webhook registered successfully -> ${webhookUrl}`);
