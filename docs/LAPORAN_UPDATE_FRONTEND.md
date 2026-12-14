# Laporan Update & Dokumentasi Frontend — GridWatch (Energi DC 4-Kanal)

**Tanggal Laporan:** 14 Desember 2026  
**Repositori:** `https://github.com/rainxmei/energi-dc-proto.git` (branch `main`)  
**URL Produksi Frontend:** `https://gridwatch-frontend-omega.vercel.app`  
**Framework:** Next.js `15.5` (App Router) · React `19` · TypeScript `5.8` · Tailwind CSS `4`

---

## 1. Ringkasan Pembaruan

Pembaruan frontend pada fase ini mencakup:
1. **Sistem login aman berbasis BFF (*Backend-for-Frontend*)** dengan cookie `HttpOnly` (`gw_session`), proteksi Edge Middleware, dan proteksi tombol Back browser setelah logout.
2. **Integrasi UI Telegram Bot (`@GrindWatch_bot`)** pada halaman `/alerts` untuk pairing satu klik, uji notifikasi, dan pemutusan koneksi.
3. **Konsolidasi tata letak antar halaman** (`/devices`, `/history`, `/alerts`, `/settings`) untuk menghilangkan duplikasi kontrol dan grafik.
4. **Sinkronisasi live `Energi Hari Ini` (kWh)** dari database backend beserta **preset tarif resmi PLN (Permen ESDM Nomor 7 Tahun 2024)** pada `/settings` dan `/dashboard`.
5. **Integrasi fitur lanjutan (merge dari tim):** UI **Device Learning**, **Otomatisasi & Timer**, **Analisis & Anggaran Energi**, serta **Prediksi Energi (ML di frontend)** yang mendukung Mode Live maupun Mode Simulasi.

---

## 2. Daftar Commit Utama Frontend

| Commit | Ringkasan Perubahan |
| --- | --- |
| `4b18249` | Implementasi halaman `/login`, arsitektur BFF (`/api/auth/*`, `/api/backend/[...path]`), cookie sesi `HttpOnly`, Edge `middleware.ts`, dan proteksi tombol Back browser setelah logout. |
| `4d6159f` | Penambahan kartu `TelegramIntegrationCard` pada halaman `/alerts` untuk pairing bot satu klik, tes notifikasi, dan putus koneksi. |
| `dc77bde` | Penyederhanaan tombol izin notifikasi di `/alerts`, konsolidasi pengaturan nama & batas daya 4 kanal di `/devices`, penghapusan duplikasi `Riwayat Aktivitas` di `/devices`, serta penghapusan form batas per kanal duplikat di `/settings`. |
| `3bb76cf` | Pemindahan grafik riwayat 4 kanal dari `/devices` ke `/history` menjadi satu kartu terpadu (`MultiChannelChart.tsx`) dengan pemilih mode tampilan (*Total Daya*, *Semua 4 Kanal*, atau per kanal `K1`–`K4`). |
| `de1373a` | Sinkronisasi `todayEnergyKwh` dan `yesterdayEnergyKwh` secara live dari endpoint `/api/backend/history`, penghapusan angka fallback statis (`2.48` / `2.82`), dan penambahan preset tarif resmi PLN. |
| `b90c2d9` | Penerapan pilihan golongan tarif resmi PLN secara penuh pada halaman `/settings` (menghapus input manual agar estimasi selalu mengacu pada standar PLN). |
| *Merge terbaru* | Integrasi halaman & komponen Device Learning (`/devices/[channel]`, `PatternEvents`, `LearningNotifier`), Otomatisasi (`/devices/automation`), Analisis & Anggaran (`/history/energy`), serta Prediksi Energi (`/history/forecast`). |

---

## 3. Rincian Perubahan Teknis

### 3.1 Sistem Login, BFF Proxy, & Proteksi Tombol Back
- **Arsitektur BFF (Backend-for-Frontend):**
  - Token sesi dari backend tidak pernah disimpan di `localStorage` atau dapat diakses JavaScript browser.
  - Route internal Next.js (`/api/auth/login`, `/api/auth/logout`, `/api/auth/session`, dan `/api/backend/[...path]`) menjadi perantara aman ke backend memakai cookie `gw_session` berflag `HttpOnly`, `SameSite=Lax`, dan `Secure` (di produksi), ditandatangani dengan `AUTH_SECRET`.
  - Allowlist proxy BFF mencakup: `health`, `pengukuran`, `history`, `settings`, `alerts`, `activities`, `perintah`, `telegram`, `learning`, `automation`, `energy`, dan `forecast`.
- **Proteksi Rute (`frontend/src/middleware.ts`):**
  - Seluruh rute dashboard beserta sub-halamannya (`/dashboard/:path*`, `/devices/:path*`, `/history/:path*`, `/alerts/:path*`, `/settings/:path*`) diproteksi di level Edge Middleware; pengguna tanpa sesi valid otomatis diarahkan ke `/login`.
  - Menerapkan header `Cache-Control: no-store, no-cache, must-revalidate, private` pada halaman terproteksi.
- **Proteksi Tombol Back Browser setelah Logout:**
  - Saat logout, cookie `gw_session` dihapus secara server-side (`Max-Age=0`), sesi direvokasi di database backend, dan `AppShell.tsx` memantau event `pageshow` (bfcache) sehingga menekan tombol Back tidak menampilkan halaman dashboard lama.
- **Halaman Login (`frontend/src/app/login/page.tsx`):** Desain selaras dengan tema glassmorphism GridWatch, dilengkapi toggle visibility password dan pesan error autentikasi yang jelas.

### 3.2 Integrasi Telegram Bot & Peringatan (`/alerts`)
- **Komponen `TelegramIntegrationCard.tsx`:**
  - Menampilkan status koneksi Telegram (*Terhubung* / *Belum Terhubung*).
  - Tombol **Hubungkan ke Telegram Bot** memanggil `POST /api/backend/telegram` (`action: "create_link"`) untuk membuat tautan pairing unik sekali pakai (`https://t.me/GrindWatch_bot?start=<token>`).
  - Menyediakan tombol **Kirim Tes Notifikasi** (`action: "test"`) dan **Putuskan Koneksi** (`action: "disconnect"`).
- **Komponen `PatternEvents.tsx` & `LearningNotifier`:**
  - Menampilkan daftar kejadian anomali pola perangkat & otomatisasi dari server pada `/alerts` dengan aksi tandai dibaca dan bersihkan selesai.
  - `LearningNotifier` dipasang sekali di `layout.tsx` (hanya polling saat `authStatus === "authenticated"` dan Mode Live) untuk memunculkan toast & notifikasi browser ketika kejadian baru masuk.
- **Kartu izin notifikasi browser:** Disederhanakan agar fokus pada satu tombol utama **Aktifkan Notifikasi**.

### 3.3 Perapian Arsitektur Informasi & Konsistensi UI
- **Halaman Perangkat (`/devices` & `/devices/[channel]`):**
  - Pengaturan **nama kanal dan batas daya (W) tiap kanal** dipusatkan di `/devices` dalam grid 2×2 yang mendukung desimal `0,1 W`, ditambah tautan cepat ke `/devices/automation` dan detail tiap kanal.
  - Menghapus blok `Riwayat Aktivitas` dan grafik 4 kanal duplikat dari `/devices`.
  - Halaman detail kanal (`/devices/[channel]`) kini dilengkapi kartu **Device Learning** (`DeviceLearningCard.tsx`, `CurrentChart.tsx`) untuk kalibrasi/pola/observasi 48 jam serta kartu **Timer Kanal** (`TimerControl.tsx`).
- **Halaman Otomatisasi (`/devices/automation`):**
  - Pengelolaan aturan otomatisasi server-side (timer, jadwal WIB, batas daya kanal/total, batas energi harian Wh, aturan antarkanal, dan prioritas pemadaman).
- **Halaman Riwayat (`/history`):**
  - Grafik penggunaan daya digabung menjadi satu kartu terpadu (`MultiChannelChart.tsx`) dengan pemilih mode **Total Daya**, **Semua 4 Kanal**, serta filter individual **K1–K4** untuk rentang *Hari Ini*, *7 Hari*, dan *30 Hari*, dilengkapi tautan ke `/history/energy` dan `/history/forecast`.
- **Halaman Analisis & Anggaran (`/history/energy`):**
  - Menampilkan anggaran harian/bulanan, proyeksi akhir bulan, peringkat konsumsi antar kanal, perbandingan 7 hari, simulasi penghematan, dan cetak PDF (`energy-analysis.ts`).
- **Halaman Prediksi Energi (`/history/forecast`):**
  - Menjalankan mesin prediksi konsumsi (`frontend/src/lib/forecast/`: `ml.ts`, `series.ts`, `engine.ts`, `describe.ts`, `simulation.ts`) untuk target *besok*, *akhir bulan*, dan *bulan depan*, dilengkapi grafik (`ForecastChart.tsx`), rincian evaluasi model (`ForecastDetail.tsx`), rencana penghematan (`SavingPlan.tsx`), serta pelacakan akurasi terhadap hasil aktual dari `/api/backend/forecast`.
- **Halaman Pengaturan (`/settings`):**
  - Menghapus duplikasi form *Label & Batas per Kanal* (dialihkan ke `/devices`).
  - Fokus pada **Batas Total Daya**, **Jeda Anti-Spam Notifikasi**, **Golongan Tarif Listrik PLN Resmi**, **Sumber Data (Live / Simulasi)**, dan **Instalasi PWA**.

### 3.4 Sinkronisasi Energi Real-Time (kWh) & Estimasi Biaya Standar PLN
- **Data Live dari Backend (`frontend/src/lib/api.ts` & `GridWatchContext.tsx`):**
  - `fetchBackendHistory("today")` dan `fetchBackendHistory("yesterday")` menyinkronkan nilai energi terintegrasi (kWh) dari Supabase setiap 30 detik pada Mode Live (menampilkan `0,00 kWh` saat belum ada konsumsi hari berjalan, tanpa angka dummy statis).
- **Standar Tarif Resmi Pemerintah Indonesia (`frontend/src/lib/simulation.ts`):**
  - Preset golongan rumah tangga tegangan rendah berdasarkan **Permen ESDM Nomor 7 Tahun 2024**:
    - `R-1/TR 450 VA` (Bersubsidi): **Rp 415 / kWh**
    - `R-1/TR 900 VA` (Bersubsidi): **Rp 605 / kWh**
    - `R-1/TR 900 VA RTM` (Nonsubsidi): **Rp 1.352,00 / kWh**
    - `R-1/TR 1.300 VA` (Nonsubsidi — *default*): **Rp 1.444,70 / kWh**
    - `R-1/TR 2.200 VA` (Nonsubsidi): **Rp 1.444,70 / kWh**
    - `R-2/TR 3.500–5.500 VA` (Nonsubsidi): **Rp 1.699,53 / kWh**
    - `R-3/TR ≥ 6.600 VA` (Nonsubsidi): **Rp 1.699,53 / kWh**
  - Kartu **Estimasi Biaya** pada `/dashboard` menampilkan badge tarif aktif (contoh: `Rp 1.444,7/kWh`) dengan rumus $\text{round}(\text{todayEnergyKwh} \times \text{tariffPerKwh})$.

---

## 4. Variabel Lingkungan (Environment Variables) Frontend

Variabel utama pada Vercel Frontend:
- `BACKEND_API_URL` — URL server backend (`https://backend-nu-nine-95.vercel.app`) untuk BFF proxy.
- `AUTH_SECRET` — Kunci penandatanganan cookie sesi `gw_session`.
- `BFF_PROXY_SECRET` — Rahasia bersama untuk penerusan IP client bertanda tangan ke backend.

---

## 5. Verifikasi & Pengujian Terkini

Hasil pemeriksaan yang dijalankan pada 14 Desember 2026:
- **TypeScript Type Check (`tsc --noEmit`):** Lolos tanpa error (`exit code 0`).
- **Unit Tests (`auth-helpers.test.ts` & `forecast.test.ts`):** **23/23** skenario uji lulus (**PASS**) — 5 test autentikasi/cookie/BFF/redirect + 18 test metrik, walk-forward, pemilihan model, anggaran, dan prediksi energi.
- **Production Build (`npm run build` / `next build`):** Lolos tanpa error; seluruh **18 rute** (termasuk `/devices/automation`, `/history/energy`, `/history/forecast`, `/devices/[channel]`, `/alerts`, `/settings`) berhasil dikompilasi dan dioptimalkan.
- **Uji Produksi Langsung:** Login BFF, proteksi tombol Back pasca-logout, pairing Telegram Bot dari `/alerts`, kontrol kanal di `/devices`, grafik terpadu di `/history`, dan pemilihan golongan tarif PLN di `/settings` telah berjalan di deployment produksi Vercel.
