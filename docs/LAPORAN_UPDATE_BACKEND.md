# Laporan Update & Dokumentasi Backend Keseluruhan — GridWatch (Energi DC 4-Kanal)

**Tanggal Laporan:** 14 Desember 2026  
**Repositori:** `https://github.com/rainxmei/energi-dc-proto.git` (branch `main`)  
**URL Produksi Backend:** `https://backend-nu-nine-95.vercel.app`  
**Database Produksi:** Supabase (`qdioftmxenluwvswifro` — `https://qdioftmxenluwvswifro.supabase.co`)  
**Runtime & Versi:** Node.js `22.x` · TypeScript `5.9.3` · `gridwatch-backend` v`1.2.0`

---

## 1. Ringkasan Pembaruan & Gambaran Umum Backend

Backend GridWatch merupakan layanan API **TypeScript serverless** terpusat (tanpa Express/Next.js) yang menghubungkan perangkat **ESP32 (4-kanal INA219 + relay)**, **database PostgreSQL/Supabase**, **Telegram Bot (`@GrindWatch_bot`)**, dan **Frontend BFF Next.js**.

Pembaruan fase terbaru berfokus pada:
1. **Migrasi database Supabase baru** (`qdioftmxenluwvswifro`) menggunakan skema lengkap (`setup.sql` + `fitur-tambahan.sql`).
2. **Pembangunan sistem autentikasi berbasis database** (`gridwatch_users`, `gridwatch_sessions`, `gridwatch_login_attempts`), hashing `scrypt`, validasi sesi HMAC + SHA-256 dengan revokasi server-side, dan penghapusan bypass demo mode.
3. **Integrasi notifikasi otomatis Telegram Bot** dengan mekanisme *one-time pairing link*, webhook terverifikasi, cooldown, eskalasi keparahan, dan pesan pemulihan.
4. **Pembersihan file legacy JavaScript** (`ingest.js`, `login.js`, `pengukuran.js`, `perintah.js`, `helpers.js`) sehingga seluruh trafik melewati router TypeScript terpusat di `backend/lib/app.ts`.

Di luar pembaruan fase tersebut, laporan ini juga mendokumentasikan **keseluruhan sistem backend** yang mencakup mesin **Device Learning**, **mesin aturan otomatisasi**, **agregasi energi harian & log prediksi**, **mode lokal PGlite**, **seluruh skema tabel & RPC PostgreSQL**, serta **daftar lengkap endpoint API**.

---

## 2. Daftar Commit Utama Backend

| Commit | Ringkasan Perubahan |
| --- | --- |
| `4b18249` | Implementasi login berbasis database (`gridwatch_users`, `gridwatch_sessions`, `gridwatch_login_attempts`), validasi sesi HMAC + SHA-256, rate-limiting login dengan IP proxy bertanda tangan, dan penghapusan handler legacy JS. |
| `4d6159f` | Implementasi integrasi Telegram Bot (`@GrindWatch_bot`): token pairing satu kali pakai (`gridwatch_telegram_links`, `gridwatch_telegram_subscriptions`), webhook handler (`/api/telegram-webhook`), dan pengiriman notifikasi peringatan daya otomatis saat ingest data sensor. |

---

## 3. Arsitektur Backend Keseluruhan

### 3.1 Struktur Modul & Entrypoints
- **`backend/api/index.ts`:** Entrypoint serverless Vercel (`maxDuration: 15` detik pada `vercel.json`). Semua rute `/api/:endpoint*` diarahkan ke `/api/index?endpoint=:endpoint*` dan dieksekusi oleh `nodeHandler`.
- **`backend/lib/node-handler.ts`:** Adapter bersama antara `IncomingMessage`/`ServerResponse` Node.js dan Web Standard `Request`/`Response`. Membatasi ukuran body maksimal **8.192 byte** (`413 payload_terlalu_besar`).
- **`backend/server.ts`:** Server HTTP lokal standar untuk menjalankan backend di `127.0.0.1:3002` (atau `PORT` env) menggunakan Supabase remote.
- **`backend/local-server.ts`:** Mode lokal mandiri (`npm run lokal`) yang menjalankan backend sekaligus database PostgreSQL tertanam (**PGlite** di `backend/.lokal/data`) pada `0.0.0.0:3002` agar ESP32 dapat mengirim data lewat Wi-Fi lokal tanpa Vercel/Supabase.
- **`backend/lib/app.ts`:** Router HTTP utama, pengecekan CORS (`ALLOWED_ORIGINS` + preflight `OPTIONS`), penandaan `X-Request-Id` (UUID), header keamanan (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`), otentikasi sesi/perangkat, dan penanganan error terstruktur tanpa membocorkan secret atau SQL mentah.
- **`backend/lib/supabase.ts`:** Klien RPC PostgREST Supabase (`/rest/v1/rpc/<name>`). Wajib HTTPS (kecuali localhost), memakai `SUPABASE_SECRET_KEY` (mendukung format baru `sb_secret_...` lewat header `apikey` maupun `service_role` legacy), dengan timeout **4.000 ms** (di bawah batas timeout GET frontend 5 detik).
- **`backend/lib/validation.ts` & `backend/lib/types.ts`:** Validasi ketat tipe data dan batas nilai untuk payload sensor ESP32 (`validateReading`), pengaturan (`validateSettings`), target perintah (`isCommandTarget`), parameter query (`queryInteger`), dan kontrak tipe RPC (`RpcName`).

---

## 4. Rincian Modul Fungsional Backend

### 4.1 Sistem Autentikasi, Keamanan Sesi, & Rate-Limiting (`backend/lib/auth.ts`)
- **Penghapusan bypass mode demo:** Seluruh endpoint data, kontrol, pengaturan, Telegram, pembelajaran, otomatisasi, energi, dan prediksi kini wajib menyertakan Bearer token sesi yang valid.
- **Hashing password aman:** Menggunakan `scryptSync` dengan salt acak 16 byte (`scrypt$<salt>$<derived_hex>`) dan verifikasi `timingSafeEqual`.
- **Token sesi bertanda tangan + validasi DB:** Token memuat payload `base64url` (`sid`, `username`, `role: 'admin'`, `exp` berlaku **12 jam / 43.200 detik**) yang ditandatangani HMAC-SHA256 (`SESSION_SECRET`). Setiap request terproteksi memverifikasi tanda tangan lalu memeriksa hash SHA-256 token terhadap tabel `gridwatch_sessions` via RPC `dc_verify_session`, sehingga logout (`dc_revoke_session`) langsung membatalkan token di server.
- **Proteksi brute-force & proxy IP tepercaya:** Kegagalan login dicatat pada `gridwatch_login_attempts` melalui `dc_user_for_login` dan `dc_record_login_attempt`. Jika gagal **5 kali** per kombinasi `(IP, username)` atau **15 kali** per `IP` dalam jendela 15 menit, akun/IP dikunci selama **15 menit** (`429 Too Many Requests` + header `Retry-After`) disertai delay server 1.000 ms. IP klien yang diteruskan oleh BFF Next.js (`x-bff-client-ip`) hanya dipercaya jika disertai tanda tangan HMAC valid (`x-bff-sig`) menggunakan `BFF_PROXY_SECRET`.
- **Autentikasi perangkat ESP32:** Endpoint `POST /api/ingest` memvalidasi header `X-Device-Token` terhadap `DEVICE_TOKEN` menggunakan perbandingan constant-time (`same()` berbasis SHA-256 + `timingSafeEqual`).
- **Manajemen akun admin:** Script `backend/scripts/seed-admin.ts` (`npm run seed:admin`) membuat atau memperbarui akun admin ke database via `dc_upsert_user`.

### 4.2 Ingest Telemetry ESP32, Kontrol Relay, & Alerting Daya
- **Penerimaan telemetry (`POST /api/ingest`):**
  - Menerima `1–4` kanal (`ch`, `v`, `i`, `p` opsional — otomatis dihitung `v * i` bila tidak dikirim, `temperature_c` opsional, serta data lonjakan awal `startup: { peak_a, duration_ms }` opsional), status `led_on`, status aktual `relay_on` (`relay1`–`relay4`), `rssi`, dan `uptime_s`.
  - Disimpan secara atomik melalui RPC `dc_ingest` (menggunakan `pg_advisory_xact_lock(741903)`).
- **Konfirmasi perintah perangkat keras (`perintah`):**
  - Endpoint `POST /api/perintah` (`dc_command`) menyimpan *desired state* untuk target `led` atau `relay1`–`relay4` beserta `command_id` (UUID) dan `confirmed_at = null`.
  - Backend tidak memalsukan ACK perangkat; `confirmed_at` hanya terisi saat kiriman `POST /api/ingest` berikutnya melaporkan state aktual GPIO/LED yang cocok dengan nilai yang diminta.
  - Status perintah pada `GET /api/pengukuran` (`dc_snapshot`) ditandai `pending`, `confirmed`, atau `timeout` (> 12 detik tanpa laporan kecocokan). Perangkat dianggap `online` jika `last_seen` berada dalam 15 detik terakhir.
- **Evaluasi alert daya (`gridwatch_alerts`):**
  - Aktif setelah pengaturan disimpan (`alerts_enabled = true`).
  - Memeriksa daya tiap kanal terhadap `channelThresholds` dan total daya terhadap `totalThresholdW` (khusus total, dievaluasi jika ke-4 kanal memiliki pembacaan dalam ≤ 5 detik terakhir).
  - Tingkat keparahan: `warning` jika `> threshold`, `critical` jika `>= 1,15 × threshold`.
  - Satu alert aktif per kanal (`channel 0` untuk total, `1–4` untuk tiap kanal); otomatis ditandai `resolved_at` saat daya kembali di bawah batas.

### 4.3 Integrasi Telegram Bot & Notifikasi Otomatis (`backend/lib/telegram.ts`)
- **Skema Pairing Satu Kali Pakai (One-Time Link):**
  - `POST /api/telegram` dengan `{"action": "create_link"}` membuat token acak 24 byte (hash SHA-256 disimpan di `gridwatch_telegram_links`, masa berlaku **10 menit / 600 detik**) dan mengembalikan tautan `https://t.me/<botUsername>?start=<token>`.
  - `POST /api/telegram-webhook` memverifikasi header `X-Telegram-Bot-Api-Secret-Token` terhadap `TELEGRAM_WEBHOOK_SECRET`, mem-parsing perintah `/start <token>`, lalu menautkan `chat_id` ke `gridwatch_telegram_subscriptions` via `dc_telegram_complete_link`.
  - Mendukung cek status (`GET /api/telegram`), kirim tes (`{"action": "test"}`), dan putus koneksi (`{"action": "disconnect"}`).
- **Pengiriman notifikasi otomatis:**
  - Setiap `POST /api/ingest` memanggil `dc_telegram_pending_notifications` untuk mengirim alert baru, alert eskalasi (`warning` → `critical`), pengingat setelah melewati `cooldownSeconds`, serta notifikasi pemulihan (`NORMAL KEMBALI`), lalu menandai status kirim via `dc_telegram_mark_notified`.
  - Kejadian baru dari mesin Device Learning, otomatisasi, maupun peringatan anggaran prediksi (`notifyOpened` di `features.ts`) juga otomatis dikirim ke seluruh subscriber Telegram aktif dan ditandai melalui `dc_learning_mark_notified`.
  - Kegagalan pengiriman ke API Telegram dicatat pada log server tetapi tidak membatalkan respons sukses penyimpanan data sensor (`200 OK`).
  - Script `backend/scripts/setup-telegram-webhook.ts` (`npm run telegram:webhook`) mendaftarkan URL webhook ke Bot API Telegram.

### 4.4 Perhitungan Energi (kWh) & Riwayat Konsumsi
- Fungsi PostgreSQL `dc_history(p_range)` (`today`, `yesterday`, `7d`, `30d`) dan `dc_energy_calc(p_from, p_to)` menghitung energi per kanal dengan **Integrasi Numerik Aturan Trapesium**:
  $$E_{\text{kWh}} = \sum \frac{\frac{P_0 + P_1}{2} \times \Delta t}{3.600.000}$$
- Menggunakan filter jeda **`t1 - t0 <= interval '10 seconds'`** agar selang waktu saat ESP32 mati/offline tidak dianggap konsumsi konstan.
- Seluruh bucket jam maupun harian dikelompokkan dalam zona waktu **`Asia/Jakarta` (WIB)**.
- Endpoint `GET /api/energy` (`dc_daily_energy`) menyimpan ringkasan harian masa lalu secara permanen ke tabel `gridwatch_energy_daily` (maksimal 31 hari lampau diringkas per panggilan, jangkauan hingga 800 hari) sementara hari berjalan dihitung langsung dari data mentah.

### 4.5 Device Learning, Otomatisasi Server-Side, & Log Prediksi (`backend/lib/learning.ts`, `automation.ts`, `features.ts`)
- **Device Learning (`backend/lib/learning.ts` + `features.ts`):**
  - Berjalan otomatis di server setiap `POST /api/ingest` melalui `runEngine()` dan dikelola via `/api/learning`.
  - **Kalibrasi & Pemodelan Pola:** Mengumpulkan sampel arus (`A`) dan daya (`W`) saat beban bekerja normal (`single`: 20 sampel, `multi`: 60 sampel, `auto`: 20–60 sampel), mengelompokkannya menjadi **1–4 pola** dengan algoritma **K-Means 1 dimensi** optimal, dan memvalidasi kualitas klaster menggunakan **skor Silhouette (`>= 0,70`)** serta non-overlap antar rentang.
  - **Rentang Toleransi Statistik:** Dihitung sebagai $\text{median} \pm 3 \times \text{skala}$ dengan $\text{skala} = \max(5\% \times |\text{median}|,\ 1{,}4826 \times \text{MAD},\ \text{batas bawah})$.
  - **Deteksi Anomali & Diagnostik:**
    - Penyimpangan pola operasional (`pattern`: minimal **3 dari 5** bacaan stabil terakhir di luar semua rentang).
    - Ketidakcocokan relay/arus selama **3 bacaan berturut-turut** (`relay_zero`: relay menyala tetapi arus `< 0,005 A`; `relay_leak`: arus mengalir saat relay mati — severity `critical`).
    - Lonjakan arus awal (*startup inrush*) selama 6 detik pertama (`startup` & `startup_drift` dari baseline 6 contoh awal).
    - Pergeseran bertahap (*drift*) berdasarkan perbandingan median 60 sampel normal terakhir terhadap `anchor` awal pola.
    - Penawaran pola baru (`new_pattern`) setelah 20 bacaan stabil berturut-turut, serta pengamatan jangka panjang 48 jam (*reservoir sampling*) yang pembaruannya **selalu memerlukan persetujuan pengguna** (`accept_offer`, `apply_observation`, `restore`, `reset`).
  - Menggunakan kolom `rev` (*optimistic locking*) pada `gridwatch_learning` agar aksi web dan ingest ESP32 tidak saling menimpa.
- **Mesin Aturan Otomatisasi (`backend/lib/automation.ts` + `/api/automation`):**
  - Dievaluasi di server setiap `POST /api/ingest` sehingga aturan tetap berjalan walaupun website ditutup (maksimal 32 aturan di `gridwatch_rules`).
  - Mendukung 7 jenis aturan:
    1. `timer`: matikan kanal target setelah $N$ menit (`1–1440`), otomatis terhapus setelah tereksekusi.
    2. `schedule`: jalankan aksi (`on` / `off` / `notify`) setiap hari pada jam `HH:MM WIB` (toleransi jendela 3 menit).
    3. `power`: jika daya kanal > ambang (W) selama 2 pembacaan berturut-turut, matikan atau beri tahu.
    4. `total`: jika total 4 kanal > ambang (W) selama 2 pembacaan berturut-turut, matikan kanal target atau beri tahu.
    5. `energy`: jika energi kanal hari ini ≥ ambang (Wh), matikan atau beri tahu (reset tiap 00.00 WIB).
    6. `relay`: saat kanal sumber berubah menjadi menyala, nyalakan atau matikan kanal target.
    7. `shed`: *auto load-shedding* saat total daya melewati `totalThresholdW` (prioritas `3` dimatikan lebih dulu, lalu `2`, lalu `1`; satu kanal per pembacaan).
  - Perintah yang dihasilkan aturan langsung ditulis lewat `dc_command` dan dikembalikan dalam respons `perintah` pada `POST /api/ingest`.
- **Log Prediksi & Anggaran Energi (`/api/forecast` & `/api/energy`):**
  - Menyimpan anggaran harian/bulanan (`dailyKwh`, `monthlyKwh`) di `gridwatch_extra`.
  - Mencatat hasil prediksi model (`sma7`, `dow`, `linear`, `forest`, `boost`) untuk target `tomorrow`, `month_end`, dan `next_month` ke `gridwatch_forecast_log`.
  - Jika prediksi melebihi anggaran bulanan (`over: true`), membuka event `forecast_budget` (maksimal satu kejadian aktif per bulan) dan memicu notifikasi Telegram.

---

## 5. Skema Database Supabase Lengkap

### 5.1 Daftar Tabel (`backend/supabase/`)

**Dari `setup.sql` (11 tabel inti & pendukung):**
1. `public.pengukuran` — Data time-series sensor 4 kanal (`channel`, `voltage_v`, `current_a`, `power_w`, `temperature_c`, `relay_on`, `created_at`).
2. `public.status_perangkat` — Status terkini perangkat ESP32 (`id = 1`, `last_seen`, `led_on`, `rssi`, `uptime_s`, JSON `relay_on`).
3. `public.perintah` — *Desired state* untuk `led`, `relay1`–`relay4` beserta `command_id` dan `confirmed_at`.
4. `public.gridwatch_settings` — Pengaturan bersama JSON (`totalThresholdW`, `channelThresholds`, `channelNames`, `tariffPerKwh`, `cooldownSeconds`, `alerts_enabled`).
5. `public.gridwatch_alerts` — Log peringatan overload per kanal (`0` = total, `1–4` = kanal) beserta status resolusi, acknowledgement, dan pelacakan notifikasi Telegram.
6. `public.gridwatch_activity_logs` — Riwayat aktivitas sistem (perintah relay, konfirmasi ESP32, login/logout, update pengaturan, Telegram, learning, otomatisasi).
7. `public.gridwatch_users` — Akun admin (`username`, `password_hash`, `role`, `is_active`).
8. `public.gridwatch_sessions` — Sesi aktif (`id`, `user_id`, `token_hash`, `expires_at`, `revoked_at`).
9. `public.gridwatch_login_attempts` — Pelacakan percobaan gagal & `locked_until` per IP / kombinasi IP+username.
10. `public.gridwatch_telegram_links` — Token pairing sekali pakai (`token_hash`, `expires_at`, `used_at`).
11. `public.gridwatch_telegram_subscriptions` — Daftar penerima notifikasi Telegram aktif (`user_id`, `chat_id`, `telegram_username`, `display_name`).

**Dari `fitur-tambahan.sql` (6 tabel fitur lanjutan):**
12. `public.gridwatch_learning` — State JSON pembelajaran & nomor revisi `rev` per kanal (`1–4`).
13. `public.gridwatch_learning_events` — Kejadian anomali, pergeseran, startup, dan peringatan anggaran prediksi.
14. `public.gridwatch_rules` — Daftar aturan otomatisasi (`id`, `config`, `state`).
15. `public.gridwatch_extra` — Penyimpanan konfigurasi tambahan (seperti anggaran energi `budget`).
16. `public.gridwatch_energy_daily` — Ringkasan energi harian (`day`, `channel`, `kwh`, `covered_s`).
17. `public.gridwatch_forecast_log` — Riwayat hasil prediksi per `kind`, `target`, dan `created_on`.

**Dari `tambah_anomali.sql` (opsional):**
18. `public.anomali` — Tabel hasil deteksi anomali per kanal (`channel`, `label`, `skor`, `updated_at`) untuk skrip Python opsional.

### 5.2 Keamanan Database & Fungsi RPC PostgreSQL
- **Row Level Security (RLS):** Aktif pada seluruh tabel tanpa policy publik; seluruh hak akses `public`, `anon`, dan `authenticated` dicabut (`REVOKE ALL`). Hanya `service_role` yang memiliki akses tabel, sequence, dan fungsi.
- **Fungsi RPC (`SECURITY INVOKER`, `search_path = ''`):**
  - *Inti & Sensor:* `dc_health`, `dc_ingest`, `dc_command`, `dc_snapshot`, `dc_history`, `dc_settings`, `dc_set_settings`, `dc_alerts`, `dc_alert_action`, `dc_activities`.
  - *Autentikasi:* `dc_upsert_user`, `dc_user_for_login`, `dc_record_login_attempt`, `dc_create_session`, `dc_verify_session`, `dc_revoke_session`.
  - *Telegram:* `dc_telegram_status`, `dc_telegram_create_link`, `dc_telegram_complete_link`, `dc_telegram_disconnect`, `dc_telegram_pending_notifications`, `dc_telegram_mark_notified`.
  - *Engine, Energi, & Prediksi:* `dc_engine_load`, `dc_engine_save`, `dc_learning`, `dc_learning_set`, `dc_learning_event_action`, `dc_learning_mark_notified`, `dc_rule_change`, `dc_energy_calc`, `dc_daily_energy`, `dc_forecast_save`, `dc_forecast_log`, `dc_extra`.

---

## 6. Ringkasan Seluruh Endpoint Backend Aktif

| Endpoint | Method | Autentikasi | Fungsi |
| --- | --- | --- | --- |
| `/api/health` | `GET` | Publik | Cek status server (`v1.2.0`) & koneksi database (`dc_health`) |
| `/api/login` | `POST` | Publik (Rate-limited) | Validasi `username` + `password`, cek lockout, terbitkan token sesi 12 jam |
| `/api/logout` | `POST` | Bearer Session | Revokasi sesi di database (`dc_revoke_session`) |
| `/api/session` | `GET` | Bearer Session | Verifikasi sesi aktif dan informasi user |
| `/api/ingest` | `POST` | `X-Device-Token` | Terima telemetry ESP32, konfirmasi state, trigger alert Telegram, jalankan `runEngine` (learning + otomatisasi), dan kembalikan `perintah` |
| `/api/perintah` | `POST` | Bearer Session | Simpan perintah kontrol (`led`, `relay1`–`relay4`) |
| `/api/pengukuran` | `GET` | Bearer Session | Snapshot status perangkat, status perintah, 4 kanal terbaru, & hingga 1000 data terkini |
| `/api/history` | `GET` | Bearer Session | Riwayat daya & integrasi energi kWh (`today`, `yesterday`, `7d`, `30d`) zona WIB |
| `/api/settings` | `GET` / `PUT` | Bearer Session | Ambil & perbarui nama kanal, batas daya kanal/total, tarif, & cooldown |
| `/api/alerts` | `GET` / `POST` | Bearer Session | Daftar alert daya serta aksi `acknowledge` dan `hide_resolved` |
| `/api/activities` | `GET` | Bearer Session | Daftar log aktivitas server terbaru |
| `/api/telegram` | `GET` / `POST` | Bearer Session | Cek status koneksi, buat tautan pairing (`create_link`), kirim `test`, atau `disconnect` |
| `/api/telegram-webhook` | `POST` | `X-Telegram-Bot-Api-Secret-Token` | Callback resmi server Telegram untuk memproses `/start <token>` |
| `/api/learning` | `GET` / `POST` | Bearer Session | Status profil Device Learning 4 kanal, sampel arus, manajemen kalibrasi/pola/observasi, dan aksi event (`read`, `read_all`, `hide_closed`) |
| `/api/automation` | `GET` / `POST` | Bearer Session | Daftar aturan otomatisasi, buat aturan baru (`create`), hapus (`delete`), dan perpanjang timer (`extend`) |
| `/api/energy` | `GET` / `PUT` | Bearer Session | Ringkasan energi harian historis (hingga 800 hari) dan pengelolaan anggaran (`dailyKwh`, `monthlyKwh`) |
| `/api/forecast` | `GET` / `POST` | Bearer Session | Ambil log akurasi prediksi dan simpan hasil prediksi + evaluasi peringatan anggaran |

---

## 7. Variabel Lingkungan (Environment Variables) & Skrip Operasional

### 7.1 Environment Variables Backend
- **Wajib untuk produksi:**
  - `SUPABASE_URL` — URL proyek Supabase (`https://qdioftmxenluwvswifro.supabase.co`).
  - `SUPABASE_SECRET_KEY` — Secret key Supabase (`sb_secret_...` atau `service_role` legacy).
  - `DEVICE_TOKEN` — Token autentikasi perangkat ESP32 (header `X-Device-Token`).
  - `SESSION_SECRET` — Kunci penandatanganan HMAC token sesi admin.
- **Keamanan Proxy & CORS:**
  - `BFF_PROXY_SECRET` — Rahasia bersama dengan Frontend BFF untuk verifikasi tanda tangan `x-bff-client-ip`.
  - `ALLOWED_ORIGINS` — Daftar origin CORS yang diizinkan (default mencakup `https://gridwatch-frontend-omega.vercel.app`, `https://frontend-ten-rho-31.vercel.app`, `http://localhost:3000`, `http://localhost:3001`).
- **Integrasi Telegram Bot:**
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (default `GrindWatch_bot`), `TELEGRAM_WEBHOOK_SECRET`, serta `BACKEND_PUBLIC_URL` (untuk script setup webhook) dan `TELEGRAM_CHAT_ID` (opsional pada mode lokal).
- **Operasional / CLI:**
  - `DEMO_ADMIN_USERNAME`, `DEMO_ADMIN_PASSWORD` (untuk `npm run seed:admin`), `PORT` (default `3002`).

### 7.2 Skrip NPM Backend (`backend/package.json`)
- `npm run dev` — Jalankan `server.ts` dengan watch mode (`tsx`).
- `npm run typecheck` — Pemeriksaan tipe TypeScript ketat (`tsc --noEmit`).
- `npm run build` / `npm start` — Kompilasi ke `dist/` dan jalankan server produksi lokal.
- `npm test` — Menjalankan suite unit & API test (`test/api.test.js`, `test/learning.test.ts`, `test/automation.test.ts`).
- `npm run test:database` — Menjalankan uji integrasi database lokal (`scripts/test-database.js` & `scripts/test-features.js`) dengan PostgreSQL/PGlite.
- `npm run lokal` — Menjalankan mode lokal lengkap dengan PGlite (`local-server.ts`).
- `npm run seed:admin` — Membuat/memperbarui user admin di database.
- `npm run telegram:webhook` — Mendaftarkan URL webhook ke Telegram Bot API.
- `npm run simulate` / `npm run esp32-tiruan` / `npm run tokens` — Utilitas simulasi data sensor dan pembangkit token acak.

---

## 8. Verifikasi & Pengujian Terkini

Hasil pemeriksaan yang dijalankan pada 14 Desember 2026:
- **TypeScript Type Check (`npm run typecheck`):** Lolos tanpa error (`exit code 0`).
- **Unit & Module Tests (`npm test`):** **53/53** test lulus (**PASS**) — mencakup `test/api.test.js` (autentikasi, revokasi sesi, validasi payload ingest/settings, proxy IP, CORS, Telegram webhook & dispatch), `test/learning.test.ts` (K-Means, Silhouette, MAD, anomali, drift, startup, observasi), dan `test/automation.test.ts` (timer, schedule WIB, power, total, energy, relay, load-shedding).
- **Database & Feature Integration Tests (`npm run test:database`):**
  - `scripts/test-database.js`: **34/34** pemeriksaan skema inti, RPC, kontrak API frontend, RLS, auth, dan siklus pairing/notifikasi Telegram lulus (**PASS**) pada PostgreSQL/PGlite lokal.
  - `scripts/test-features.js`: **16/16** pemeriksaan Device Learning, otomatisasi, ringkasan energi harian, anggaran, dan log prediksi lulus (**PASS**) pada PostgreSQL/PGlite lokal.
- **Uji Produksi Langsung:** Koneksi ESP32, login dashboard melalui BFF, serta pairing bot `@GrindWatch_bot` (`✅ Berhasil terhubung ke GridWatch!`) telah terverifikasi berjalan normal di environment produksi Vercel + Supabase.
