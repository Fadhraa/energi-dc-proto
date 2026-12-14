// ESP32 tiruan untuk menguji mode lokal tanpa alat.
// Mengirim data 4 kanal tiap 3 detik dan menjalankan perintah relay dari server, seperti firmware asli.
//
//   npm run esp32-tiruan                       skenario normal
//   npm run esp32-tiruan -- --skenario=putus   kanal 2 putus-nyambung (300, 300, 160 mA)
//   npm run esp32-tiruan -- --skenario=naik    arus kanal 2 naik pelan
//   npm run esp32-tiruan -- --skenario=macet   kanal 2 naik ke 260 mA dan bertahan
//
// Kanal 1: kipas 3 kecepatan (100/160/230 mA) berganti tiap 40 detik
// Kanal 2: kipas 1 kecepatan, 160 mA
// Kanal 3: motor DC, 300 mA
// Kanal 4: lampu LED, 60 mA
import { readFileSync } from 'node:fs';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const scenario = arg('skenario', 'normal');
const base = arg('url', 'http://127.0.0.1:3002');
let token = process.env.DEVICE_TOKEN;
if (!token) {
  try {
    token = JSON.parse(readFileSync(new URL('../.lokal/config.json', import.meta.url), 'utf8')).deviceToken;
  } catch {
    console.error('Token tidak ditemukan. Jalankan mode lokal dulu, atau isi DEVICE_TOKEN.');
    process.exit(1);
  }
}

const relay = [false, false, false, false];
const startedAt = Date.now();
const pendingStartup = [null, null, null, null];
const noise = (value, ratio = 0.015) => value * (1 + (Math.random() * 2 - 1) * ratio);

function runningCurrent(channel, seconds) {
  if (channel === 0) return [0.1, 0.16, 0.23][Math.floor(seconds / 40) % 3];
  if (channel === 1) {
    if (scenario === 'putus' && seconds > 120) return [0.3, 0.3, 0.16][Math.floor(seconds / 3) % 3];
    if (scenario === 'naik') return 0.16 + Math.max(0, seconds - 120) * 0.0002;
    if (scenario === 'macet' && seconds > 120) return 0.26;
    return 0.16;
  }
  if (channel === 2) return 0.3;
  return 0.06;
}

async function send() {
  const seconds = (Date.now() - startedAt) / 1000;
  const kanal = relay.map((on, k) => {
    const v = noise(5.02, 0.004);
    const i = on ? noise(runningCurrent(k, seconds)) : 0;
    const item = { ch: k + 1, v: +v.toFixed(2), i: +i.toFixed(3), p: +(v * i).toFixed(3) };
    if (pendingStartup[k]) {
      item.startup = pendingStartup[k];
      pendingStartup[k] = null;
    }
    return item;
  });
  const body = {
    kanal,
    led_on: false,
    relay_on: Object.fromEntries(relay.map((on, k) => [`relay${k + 1}`, on])),
    rssi: -55,
    uptime_s: Math.round(seconds),
  };
  try {
    const response = await fetch(`${base}/api/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-token': token },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) return console.log(`HTTP ${response.status}`, data);
    for (let k = 0; k < 4; k++) {
      const wanted = data.perintah?.[`relay${k + 1}`];
      if (typeof wanted === 'boolean' && wanted !== relay[k]) {
        relay[k] = wanted;
        if (wanted) {
          // Lonjakan awal kira-kira 2× arus kerja. Pada skenario "naik", lonjakan juga ikut naik.
          const extra = scenario === 'naik' ? Math.max(0, seconds - 120) * 0.0005 : 0;
          const peak = noise(runningCurrent(k, seconds) * 2 + extra, 0.03);
          pendingStartup[k] = { peak_a: +peak.toFixed(3), duration_ms: Math.round(noise(350, 0.1)) };
        }
        console.log(`relay${k + 1} -> ${wanted ? 'ON' : 'OFF'}`);
      }
    }
    const line = kanal.map((c) => `${c.ch}:${Math.round(c.i * 1000)}mA`).join('  ');
    console.log(`${Math.round(seconds).toString().padStart(4)} s  ${line}`);
  } catch (error) {
    console.log('Server tidak terjangkau:', error.message);
  }
}

console.log(`ESP32 tiruan -> ${base} (skenario: ${scenario}). Nyalakan relay dari website.`);
await send();
setInterval(send, 3000);
