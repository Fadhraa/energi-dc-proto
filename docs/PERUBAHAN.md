# Perubahan: Device Learning, otomatisasi, analisis energi

Dibuat di atas commit `3bb76cf`. Tampilan yang sudah ada tidak diubah, hanya disisipi kartu dan tautan.

## Fitur

| Fitur | Diproses di | Halaman |
|---|---|---|
| Device Learning: kalibrasi, pola, rentang normal, deteksi penyimpangan, lonjakan saat menyala, relay/arus tidak cocok, pergeseran pelan, pola baru, pengamatan 48 jam | Server, tiap `/api/ingest` | Kartu di `/devices/[channel]`, daftar di `/alerts` |
| Otomatisasi: timer, jadwal, batas daya/total/energi, antarkanal, prioritas pemadaman | Server, tiap `/api/ingest` | `/devices/automation`, kartu timer di `/devices/[channel]` |
| Analisis energi: anggaran, perkiraan akhir bulan, peringkat, perbandingan 7 hari, simulasi hemat, cetak PDF | Website dari energi harian server | `/history/energy` |
| Mode lokal: backend + PostgreSQL (PGlite) di laptop | Laptop | `npm run lokal` |
| Firmware: ukur lonjakan saat relay menyala, selalu kirim `relay_on`, dukung `http://`, kode TFT dihapus | ESP32 | — |

Kejadian Device Learning dan otomatisasi ikut dikirim ke Telegram yang sudah terhubung.

## File

**Baru**

- `backend/lib/learning.ts` — algoritma Device Learning (fungsi murni)
- `backend/lib/automation.ts` — mesin aturan
- `backend/lib/features.ts` — penghubung ke `/api/ingest`, rute `/api/learning`, `/api/automation`, `/api/energy`
- `backend/supabase/fitur-tambahan.sql` — 4 tabel dan fungsi `dc_*` baru
- `backend/local-server.ts`, `scripts/lokal.mjs` — mode lokal
- `backend/scripts/esp32-tiruan.mjs` — ESP32 tiruan untuk uji tanpa alat
- `backend/test/learning.test.ts`, `backend/test/automation.test.ts`, `backend/scripts/test-features.js`
- `frontend/src/lib/features-api.ts`, `frontend/src/lib/energy-analysis.ts`
- `frontend/src/components/learning/*` — kartu, grafik arus, daftar kejadian, timer
- `frontend/src/app/devices/automation/page.tsx`, `frontend/src/app/history/energy/page.tsx`

**Diubah sedikit**

- `backend/lib/app.ts` — ingest memanggil mesin (gagal = dicatat, ingest tetap sukses), 3 rute baru
- `backend/lib/validation.ts`, `backend/lib/types.ts` — field `startup` opsional per kanal
- `frontend/src/app/api/backend/[...path]/route.ts` — izinkan `learning`, `automation`, `energy`
- `frontend/src/context/GridWatchContext.tsx` — `pushToast` diekspor
- `frontend/src/app/layout.tsx` — notifikasi kejadian server
- `frontend/src/app/devices/[channel]/page.tsx`, `devices/page.tsx`, `history/page.tsx`, `alerts/page.tsx` — sisipan kartu/tautan
- `firmware/esp32_energi_dc/esp32_energi_dc.ino`, `firmware/PINOUT.md`
- `.gitignore` — sisa tanda konflik dirapikan, `backend/.lokal/` diabaikan

## Memasang di server online

1. Supabase SQL Editor: jalankan seluruh `backend/supabase/fitur-tambahan.sql` **setelah** `setup.sql`. Aman diulang.
2. Deploy backend dan frontend seperti biasa. Tidak ada variabel lingkungan baru.
3. Firmware: `API_URL` diisi alamat https Vercel.

Sebelum SQL dijalankan, backend baru tetap menerima data ESP32 seperti biasa. Fitur baru saja yang belum aktif.

## Pengujian yang sudah dijalankan

| Perintah | Hasil |
|---|---|
| `npm --prefix backend test` | 53 lolos (29 lama + 24 baru) |
| `npm --prefix backend run test:database` | 34 + 13 pemeriksaan lolos (PostgreSQL lokal, bukan Supabase) |
| `npm --prefix frontend run typecheck`, `npm --prefix frontend run build` | Lolos |
| `arduino-cli compile --fqbn esp32:esp32:esp32` (core 3.0.7) | Lolos, 81% memori program |
| Mode lokal + ESP32 tiruan + browser | Kipas 3 kecepatan → 3 pola, Silhouette 0,97, 3 kali pindah tanpa alarm. Arus naik ke 262 mA → peringatan |

Belum diuji: alat fisik, Supabase dan Vercel sungguhan, pengiriman Telegram sungguhan.

## Mode Simulasi (demo)

Di Mode Simulasi, halaman Anggaran, Timer & Aturan, kartu Pembelajaran Perangkat, dan daftar kejadian memakai server tiruan di browser (`frontend/src/lib/features-demo.ts`). Datanya contoh, bukan hasil alat, dan setiap halaman menampilkan label itu. Timer demo hanya menghitung mundur dan tidak mengubah relay. Mode Live tidak berubah dan tetap memakai backend.

## Prediksi energi

Dokumentasi lengkap: `docs/PREDIKSI.md`.

- **Frontend (baru):** `frontend/src/lib/forecast/` (algoritma murni: `ml.ts`, `series.ts`, `engine.ts`, `describe.ts`, `simulation.ts`), `frontend/src/components/forecast/`, halaman `frontend/src/app/history/forecast/page.tsx`, tes `frontend/test/forecast.test.ts`, dan `frontend/scripts/evaluasi-prediksi.ts`. Tautan "Prediksi energi" ditambahkan di halaman Riwayat dan Analisis.
- **Frontend (diubah):** allowlist BFF (`forecast`), `features-api.ts`, `features-demo.ts` (histori simulasi 540 hari), dan devDependency `tsx` untuk menjalankan tes.
- **Backend (diubah):** `lib/features.ts` (rute `/api/forecast`, `/api/energy` sampai 800 hari, pengiriman Telegram dipisah jadi fungsi), `lib/app.ts`, `lib/types.ts`.
- **SQL:** `fitur-tambahan.sql` menambah tabel `gridwatch_energy_daily` dan `gridwatch_forecast_log`, fungsi `dc_energy_calc`, `dc_forecast_save`, `dc_forecast_log`, serta `dc_daily_energy` yang membaca ringkasan harian. Jalankan ulang file ini di Supabase.
- **Tidak diubah:** deteksi anomali dan pembelajaran perangkat, autentikasi, desain global.
