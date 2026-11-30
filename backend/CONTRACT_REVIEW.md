# Hasil pencocokan kontrak frontend

Sumber: docs/FRONTEND_API_CONTRACT.reference.md, salinan utuh file yang diberikan pengguna. File referensi adalah dokumentasi kebutuhan, bukan izin untuk melepas autentikasi.

## Kontrak inti

| Kebutuhan frontend | Backend TypeScript | Hasil |
|---|---|---|
| GET /api/pengukuran?limit=240 | server_time, status, perintah, data; limit 1-1000 | Sesuai |
| Waktu ISO 8601 dan data urut ASC | Timestamp PostgreSQL JSON, aggregate diurutkan created_at/id | Sesuai |
| Kanal 1-4, voltage_v/current_a/power_w number | Validasi ingest + kolom numerik + respons pengukuran | Sesuai |
| status.online, last_seen, led_on, rssi, uptime_s | Snapshot perangkat, timeout offline 15 detik | Sesuai; sebelum ingest pertama status hanya online:false |
| perintah led dan relay1..4 boolean | Lima target seeded dalam setup.sql | Sesuai |
| POST /api/perintah {target,nilai} | Validasi target dan boolean ketat; 200 {ok,perintah,command} | Sesuai; command adalah field tambahan |
| CORS GET/POST/OPTIONS dan Authorization | Allowlist origin, mendukung header Content-Type dan Authorization | Sesuai; PUT dan X-Device-Token juga didukung |
| Error 401 untuk autentikasi | Bearer token dari /api/login diwajibkan pada kontrol | Sesuai; frontend original perlu login/header token |
| GET timeout 5s, POST timeout 7s di browser | Timeout Supabase internal 4s; operasi tunggal per endpoint inti | Diselaraskan; cold start/jaringan tetap perlu uji deployment |

GET tidak mewajibkan login secara default, sesuai demo publik dalam kontrak. PUBLIC_READ=false bersifat opsional. POST perintah selalu dilindungi token admin. Teks kontrak menawarkan menonaktifkan autentikasi untuk demo, tetapi backend ini memilih jalur integrasi login yang juga disebutkan kontrak.

## Hal yang harus disambungkan di frontend original

1. Panggil POST /api/login dengan body {"password":"..."}.
2. Simpan token sesi dengan aman di browser; implementasi pendamping menggunakan sessionStorage per URL backend dan tidak menyimpan password.
3. Kirim Authorization: Bearer TOKEN pada POST /api/perintah. Jangan memasukkan ADMIN_PASSWORD atau SESSION_SECRET ke NEXT_PUBLIC_.
4. Set NEXT_PUBLIC_API_URL atau kolom URL Backend API ke alamat deployment backend, bukan Project URL Supabase.
5. HTTP 200 perintah berarti tersimpan. Untuk menampilkan sukses fisik, baca laporan aktual relay dari field tambahan channels/command atau sesuaikan client seperti frontend pendamping.

Frontend yang sedang tayang tidak otomatis berubah hanya karena backend di-deploy. Kalau tetap menggunakan kode client original yang belum mengirim Authorization, monitoring GET dapat tersambung tetapi kontrol tetap 401. Tidak ada token admin statis yang ditanam ke frontend.

## Fitur di luar kontrak wajib

- Kontrak membolehkan alert, setting, notifikasi, CSV dikerjakan client. Backend menyediakan endpoint tambahan untuk penyimpanan bersama; client original tidak wajib memakainya.
- Query ?range=today|7d|30d pada GET /api/pengukuran merupakan usulan opsional dalam referensi, bukan bagian kontrak aktif. Backend memakai GET /api/history?range=... untuk agregasi. GET /api/pengukuran tetap raw snapshot dan tidak mengubah format berdasarkan range.
- Relai aktual adalah fitur tambahan. Backend menerima relay_on pada payload ESP32 dan mengembalikan laporan aktual di channels serta status.relay_on. perintah tetap desired state sesuai kontrak. Sketsa INA219 pendamping sudah mengirim laporan tersebut, sketch LED tidak berpura-pura punya empat relay.
- Perilaku mode otomatis/simulasi diatur frontend. Backend tidak membuat telemetry simulasi. Frontend pendamping menahan fallback saat URL live sudah diisi agar data gagal tidak diganti data palsu; perilaku ini berbeda dari fallback demo otomatis dalam referensi dan bukan persyaratan server.

## Kesiapan

Implementasi inti tersedia, TypeScript strict mode, skema SQL sama dengan versi RLS terakhir, dan tes lokal termasuk pencocokan format JSON sumber kontrak tersedia. Ini kesiapan kode untuk deployment; bukan bukti Supabase/Vercel produksi atau alat fisik telah lolos uji. Berikutnya diperlukan environment asli, deploy Vercel, pemeriksaan /api/health, integrasi frontend login, serta uji ESP32.

Deploy folder backend: Framework Other, Node.js 22.x, Build Command npm run typecheck (vercel.json), lima environment dari .env.example. Tidak perlu membuat tabel baru hanya karena backend berubah dari JavaScript ke TypeScript.
