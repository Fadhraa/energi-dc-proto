# GridWatch - Backend TypeScript untuk Vercel

**Alur yang digunakan:** ESP32 -> HTTPS API Vercel -> Supabase -> frontend Next.js. Respons `/api/ingest` membawa perintah terbaru kembali ke ESP32. Tidak membutuhkan Mosquitto, Node-RED, atau Supabase Auth.

Target project pengguna: `https://hglpvptbvqmgrrzthasy.supabase.co`. File ini tidak berisi secret asli dan bukan bukti deployment sudah dilakukan.

## 1. Supabase

Project sudah ada: tidak perlu membuat project baru. Pada SQL Editor project yang benar, jalankan seluruh `supabase/setup.sql`.

Tiga tabel utama sesuai panduan:

- `public.pengukuran`: waktu, kanal 1-4, tegangan, arus, daya. Ditambah kolom opsional `temperature_c` dan `relay_on`.
- `public.status_perangkat`: satu ESP32 (`id=1`), last_seen, LED aktual, RSSI, uptime. Ditambah JSON status relay aktual jika dilaporkan firmware.
- `public.perintah`: desired state untuk `led`, `relay1` sampai `relay4`. Ditambah ID perintah dan waktu laporan konfirmasi.

Tiga tabel pendukung menjaga fitur frontend tidak hanya tersimpan di browser: `gridwatch_settings`, `gridwatch_alerts`, `gridwatch_activity_logs`. Jadi ada enam tabel; tiga pertama tetap sama dengan panduan. Nama kanal, batas daya, tarif dan cooldown disimpan bersama. URL API, mode sumber, izin notifikasi, serta sesi admin tetap lokal di browser.

SQL bersifat penambahan untuk tabel prototype lama dan telah diuji terhadap skema lama. Tidak menghapus data/tabel lama. Dapat dijalankan ulang untuk versi yang sama. Jika sebelumnya sudah membuat skema `gridwatch` versi multi-node, data di skema itu tidak dipindah otomatis dan tidak dihapus; backend ini memakai tabel `public` di atas.

Semua tabel RLS aktif tanpa policy publik; hak akses anon/authenticated dicabut. Backend memakai secret key/service_role. Fungsi `dc_*` memakai SECURITY INVOKER dan hanya service_role boleh menjalankannya. Public read pada website dilakukan lewat API backend, bukan akses langsung publishable key ke tabel.

Ambil Project URL dan secret key dari Supabase. Secret key hanya untuk backend, tidak untuk frontend/ESP32/GitHub.

## 2. Lima environment variable

| Nama | Isi |
|---|---|
| SUPABASE_URL | https://hglpvptbvqmgrrzthasy.supabase.co |
| SUPABASE_SECRET_KEY | Secret key project, sb_secret_...; service_role lama juga didukung |
| DEVICE_TOKEN | String acak yang sama dengan sketch ESP32 |
| ADMIN_PASSWORD | Satu password admin yang kuat |
| SESSION_SECRET | String acak lain untuk tanda tangan token 12 jam |

Buat string acak dengan `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`, atau `npm run tokens` untuk dua nilai acak sekaligus. Jangan menaruh nilai asli dalam repo. `.env.example` hanya berisi placeholder.

Lokal: Node.js 22.x (sesuai engines package.json), `npm ci`, salin `.env.example` menjadi `.env`, isi nilainya, `npm run dev`. Backend berjalan di port 3002, sedangkan frontend repo di port 3001.

Opsional: `ALLOWED_ORIGINS` untuk domain frontend lain, `PUBLIC_READ=false` agar pembacaan data juga butuh token admin, dan `PORT` untuk port lokal. Tanpa opsi ini, origin yang diizinkan adalah domain frontend pengguna dan localhost 3000/3001. Tidak ada kewajiban DEVICE_TOKENS_JSON, ADMIN_EMAILS, atau publishable key.

## 3. Deploy backend ke Vercel

Untuk struktur monorepo pada paket lengkap, **Root Directory project Vercel harus `backend`**. Framework Preset Other. Build Command `npm run typecheck` sudah diatur dalam vercel.json. Jika memakai CLI:

```sh
cd energi-dc-proto/backend
vercel login
vercel
# Tambahkan 5 environment variable di Vercel Project Settings.
vercel --prod
```

Perintah global `npm i -g vercel` bisa dipakai jika CLI belum terpasang. Alternatif: import repo lewat dashboard Vercel dan pilih Root Directory backend. Deploy ulang setelah mengubah environment.

Satu handler TypeScript `api/index.ts` dengan rewrite melayani semua endpoint. Website frontend dideploy sebagai project terpisah dengan Root Directory frontend. Memasang backend tidak otomatis mengganti website yang sudah tayang.

## 4. Tes tanpa ESP32

Ganti URL dan token pada contoh berikut. Ini contoh Bash/curl:

```sh
curl -i -X POST URL/api/ingest \
  -H 'x-device-token: salah' -H 'Content-Type: application/json' -d '{}'
# Expected: 401

curl -i -X POST URL/api/ingest \
  -H 'x-device-token: DEVICE_TOKEN_KAMU' -H 'Content-Type: application/json' \
  -d '{"kanal":[{"ch":1,"v":12,"i":0.2,"p":2.4}],"led_on":false}'
# Expected: 200, {"ok":true,"perintah":{...}}

curl -i 'URL/api/pengukuran?limit=20'
```

Contoh PowerShell (gunakan curl.exe untuk curl asli, atau cmdlet berikut):

```powershell
$apiUrl = 'https://BACKEND_ANDA.vercel.app'
$deviceToken = 'DEVICE_TOKEN_KAMU'
$payload = @{ kanal = @(@{ch=1;v=12;i=0.2;p=2.4}); led_on=$false } | ConvertTo-Json -Depth 4
Invoke-RestMethod -Uri "$apiUrl/api/ingest" -Method Post -Headers @{'x-device-token'=$deviceToken} -ContentType 'application/json' -Body $payload
Invoke-RestMethod -Uri "$apiUrl/api/pengukuran?limit=20"
```

`npm run simulate` mengirim contoh yang sama ke backend lokal. Untuk backend remote, isi API_URL saat menjalankannya. Ini pengiriman data simulasi manual, tidak berjalan otomatis.

Login: `POST /api/login` dengan `{"password":"ADMIN_PASSWORD_KAMU"}` -> `{token,expires_in:43200}`. Gunakan `Authorization: Bearer TOKEN` pada `POST /api/perintah`, misalnya `{"target":"led","nilai":true}`. Respons 200 berarti perintah tersimpan, bukan bukti alat sudah berubah. Tanpa ESP32, konfirmasi tidak akan muncul. Login hanya satu password sesuai prototype; belum ada multi-user atau pencabutan token individual. Logout menghapus token browser; rotasi SESSION_SECRET membatalkan semua token. Delay satu detik pada password salah bukan rate limit terdistribusi.

## 5. Hubungkan frontend

Frontend paket ini sudah disesuaikan. Isi `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=https://BACKEND_ANDA.vercel.app
```

Hanya URL API publik yang masuk NEXT_PUBLIC_; jangan isi secret key. Bisa juga memasukkan URL di Pengaturan frontend dan memilih Live API. Login admin menggunakan ADMIN_PASSWORD pada panel **Login Admin & Tes LED ESP32** di Pengaturan. Tidak membutuhkan email atau akun Supabase Auth.

Panel memiliki Nyalakan LED dan Matikan LED. Respons ESP32 pada kiriman berikutnya (`led_on`) dipakai untuk konfirmasi. Data Kanal 1 dari contoh tampil sekitar 2,4 W. Kontrol relay memerlukan laporan aktual relay dari sketch INA219 yang disertakan. Sketch LED hanya mengontrol LED; empat relay tidak dianggap tersedia hanya karena data simulasi empat kanal ada.

Frontend membaca pengukuran/status tiap 3 detik, serta histori/settings/alert/aktivitas setiap 15 detik. Mode Live tidak mengganti data gagal dengan simulasi. Grafik 7/30 hari dan energi berasal dari database. Biaya merupakan estimasi tarif x energi terukur. Pengaturan bersama harus disimpan oleh admin; pengaturan koneksi/izin browser tetap lokal.

## 6. ESP32

Pasang board esp32 by Espressif dan ArduinoJson 7.x. Pada monorepo file berada di `firmware/esp32_led_dashboard/esp32_led_dashboard.ino` (bukan folder esp32/ lama). Isi WIFI_SSID, WIFI_PASS, API_URL dengan URL backend + `/api/ingest`, dan DEVICE_TOKEN yang sama dengan Vercel. Upload dan buka Serial Monitor 115200. Sketch LED lama tetap kompatibel tanpa boot_id, sequence, MQTT, atau endpoint ACK tambahan.

Versi sensor nyata: `firmware/esp32_energi_dc/esp32_energi_dc.ino`. Pasang Adafruit INA219 dan ArduinoJson. Pin tetap mengikuti `firmware/PINOUT.md`. PAKAI_SENSOR=false untuk uji relay dengan data simulasi. Pin sensor/relay tidak diubah oleh integrasi backend ini.

Versi INA219 pada paket ditambah field opsional berikut sebelum membaca perintah server:

```json
{"kanal":[{"ch":1,"v":12,"i":0.2,"p":2.4}],"led_on":false,"relay_on":{"relay1":true,"relay2":false,"relay3":false,"relay4":false},"rssi":-55,"uptime_s":120}
```

Data sensor dan format respons perintah tetap sama. Status GPIO aktual dikirim pada siklus berikut setelah perintah diterapkan, biasanya sekitar 3 detik. Backend dapat mencatat konfirmasi ketika laporan state cocok dengan desired state. Tanpa `relay_on`, data tetap diterima tetapi relay tidak diklaim terkonfirmasi. Laporan GPIO bukan bukti mekanik kontak relay/beban, yang membutuhkan sensor feedback tersendiri.

Server menyimpan desired state terakhir seperti prototype. Timeout UI 12 detik hanya berarti belum ada konfirmasi, **bukan pembatalan perintah**; perintah tetap dapat diterapkan ketika perangkat kembali online. Atur state boot/reconnect bersama tim hardware sebelum demo alat.

Suhu opsional dapat ditambahkan per kanal sebagai `temperature_c`; frontend menampilkannya di detail kanal bila ada. Tidak ada pemasangan/library DS18B20 baru pada sketch ini. Sensor yang tidak terbaca tetap dilewati sesuai firmware lama; nilai hilang bukan diganti nol.

Untuk TFT, pasang Adafruit ILI9341 dan Adafruit GFX Library, cek kabel sesuai PINOUT. `client.setInsecure()` pada sketch tetap merupakan batasan prototype sesuai kode awal; ganti dengan verifikasi root CA pada firmware final.

## 7. Endpoint tambahan untuk fitur frontend

| Endpoint | Fungsi |
|---|---|
| GET /api/health | Memastikan tabel/fungsi Supabase dapat diakses |
| GET /api/pengukuran?limit=240 | Data ASC, status, desired perintah, status kanal/relay aktual |
| GET /api/history?range=today\|yesterday\|7d\|30d | Riwayat dan energi WIB |
| GET/PUT /api/settings | Baca publik/simpan admin pengaturan bersama |
| GET/POST /api/alerts | Baca alert; admin acknowledge/hide_resolved |
| GET /api/activities | Aktivitas server |

API utama tetap POST ingest/login/perintah dan GET pengukuran. Keamanan read-only public mengikuti prototype. Mengaktifkan PUBLIC_READ=false mewajibkan token untuk baca.

Riwayat energi dihitung dengan integrasi trapezoidal, memisahkan bucket sesuai Asia/Jakarta. Gap >10 detik tidak diisi sebagai daya konstan. Null berarti belum ada pasangan sampel yang dapat diintegrasikan. Grafik hanya menampilkan bucket dengan data empat kanal yang lengkap; CSV berasal dari grafik aktif. Protokol lama tidak punya ID sampel, jadi retry POST yang sama bisa menghasilkan baris baru; tidak ada jaminan deduplikasi.

Alert daya di server aktif setelah admin menyimpan pengaturan (angka awal contoh perlu disesuaikan dengan miniatur). Threshold total hanya dievaluasi bila empat kanal punya data <=5 detik. Alert per kanal pulih saat data kembali di bawah batas; pengakuan pengguna tidak mengklaim pemulihan fisik. Notifikasi browser memakai alert baru ketika aplikasi aktif dan izin diberikan; belum ada web push ketika browser ditutup. Belum ada ML, deteksi suhu/arus berbasis aturan, auto-trip, retensi otomatis atau backup terjadwal.

## 8. Troubleshooting dan verifikasi

- konfigurasi_belum_lengkap: periksa nama environment dan deploy ulang.
- ingest 401: DEVICE_TOKEN firmware tidak sama dengan Vercel.
- perintah 401: login dengan ADMIN_PASSWORD dan kirim Bearer token.
- database_tidak_tersedia: cek project/key, jalankan seluruh setup.sql, dan pastikan service_role memiliki akses Data API/RPC.
- frontend gagal lintas domain: tambahkan domain spesifik ke ALLOWED_ORIGINS dan deploy ulang.
- data ada tetapi relay belum terkonfirmasi: sketch LED tidak mengirim status relay; gunakan sketch INA219 paket ini dan periksa wiring/GPIO.

Error respons tidak membocorkan SQL/key. Lihat Vercel logs untuk request_id. DEBUG_ERRORS tidak diperlukan untuk operasi normal dan tidak menampilkan pesan SQL mentah.

```sh
npm ci
npm test
npm run test:database
```

Test database memakai PostgreSQL/PGlite lokal dengan skema prototype lama lebih dulu, bukan project Supabase remote. Frontend: `node scripts/test-api.mjs`, `npm run typecheck`, `npm run build`. Pengujian firmware fisik/kompilasi Arduino dan deployment Vercel perlu dilakukan terpisah.

Referensi: https://supabase.com/docs/guides/database/functions dan https://supabase.com/docs/guides/getting-started/api-keys .


## TypeScript dan status kesiapan

Kode API/server berada pada api/index.ts, lib/*.ts, dan server.ts. tsconfig.json memakai strict mode dan noUncheckedIndexedAccess. lib/types.ts mendefinisikan format request/response kontrak frontend. Tidak ada perubahan skema SQL yang diperlukan untuk migrasi dari backend JavaScript versi 1.1 ke TypeScript versi 1.2.

Perintah pengembangan/pemeriksaan:

```sh
npm ci
npm run typecheck
npm test
npm run test:database
npm run build
npm start
```

`npm run dev` menjalankan server.ts dengan tsx dan watch. `npm run build` menghasilkan JavaScript dalam dist/ untuk menjalankan `npm start` lokal. Deploy Vercel membaca api/index.ts langsung; tidak perlu mengunggah dist/ atau node_modules/. Gunakan Node 22.x pada Vercel sesuai package.json. Folder backend tidak membutuhkan Next.js atau Express.

Kontrak yang diberikan pengguna disimpan tanpa diubah dalam docs/FRONTEND_API_CONTRACT.reference.md. Hasil pencocokan ada di CONTRACT_REVIEW.md. Timeout permintaan Supabase 4 detik agar kegagalan normal dapat dikembalikan sebelum batas GET frontend 5 detik; latensi jaringan/cold start tetap harus diuji saat deployment. Frontend pendamping memakai timeout GET 5 detik dan POST 7 detik sesuai kontrak; penantian laporan relay dilakukan terpisah setelah respons perintah diterima.

Kode telah diuji lokal; autentikasi admin yang diperlukan API tetap aktif. Frontend original dalam kontrak belum mengirim token, jadi bagian kontrol tidak langsung berfungsi sebelum integrasi login/Bearer disambungkan. Frontend pendamping paket proyek lengkap telah menyertakan login dan header Bearer tersebut. Fitur tambahan history/settings/alerts/activities tidak wajib digunakan frontend original, yang masih boleh mengelolanya di browser sesuai kontrak.

Referensi Vercel: https://vercel.com/docs/functions/runtimes/node-js .
