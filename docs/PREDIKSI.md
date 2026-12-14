# Prediksi Konsumsi Energi GridWatch

Halaman: **Riwayat → Prediksi energi** (`/history/forecast`). Tiga periode: **Besok**, **Akhir bulan ini**, **Bulan depan**.

## 1. Ringkasan

| Periode | Metode | Catatan |
|---|---|---|
| Besok | **Regresi Linear** | Sesuai kebutuhan proyek. Diganti hanya jika model lain lebih baik lebih dari 10% (MAE) pada uji. |
| Akhir bulan ini | Dipilih dari hasil uji: SMA-7, rata-rata per hari, Regresi Linear, Random Forest, Gradient Boosting | SMA-7 selalu dihitung sebagai pembanding. |
| Bulan depan | Dipilih dari hasil uji, lima metode yang sama | Belum pernah diuji pada data nyata. |

- SMA-7 dan rata-rata per hari adalah **metode statistik**, bukan Machine Learning.
- Random Forest dan Gradient Boosting ditulis sendiri dalam TypeScript (`frontend/src/lib/forecast/ml.ts`). Gradient Boosting memakai rumus pohon XGBoost (gain dan bobot daun orde kedua, shrinkage, lambda), tetapi **bukan pustaka XGBoost**. Di halaman ia disebut "Gradient Boosting (gaya XGBoost)".
- Semua prediksi dihitung dari data. Tidak ada angka prediksi yang ditulis tetap di kode.

## 2. Alur data

```
INA219 (4 kanal) → ESP32 → POST /api/ingest tiap ±3 detik → tabel pengukuran
   → dc_daily_energy: energi per hari per kanal (metode trapesium, jeda > 10 detik tidak diisi)
   → ringkasan hari lampau disimpan di gridwatch_energy_daily (dihitung sekali)
   → GET /api/energy?days=540 → website
   → computeForecast() di browser: deret harian → fitur → walk-forward → pilih model → prediksi
   → POST /api/forecast: simpan prediksi + tanggal pembuatan, buka peringatan anggaran bila perlu
```

Perhitungan prediksi berjalan di browser dan memakai data terbaru setiap halaman dibuka. Model dilatih ulang otomatis saat ada data baru yang valid (data berganti, atau tiap 15 menit). Tidak ada file model yang disimpan.

## 3. Data hilang

- Hari dianggap **lengkap** jika perangkat mengirim data minimal **95%** dari 24 jam.
- Hari tidak lengkap atau tidak ada data menjadi `null`. Ia **tidak pernah dihitung sebagai nol**, tidak dipakai untuk melatih atau menguji, dan fitur yang butuh hari itu dilewati.
- Pada total akhir bulan, bagian hari yang tidak terekam ditutup dengan level SMA-7 (bukan nol), dan halaman menampilkan berapa hari yang diperkirakan.

### Data minimal

| Metode | Besok | Akhir bulan | Bulan depan |
|---|---|---|---|
| SMA-7 | 7 hari | 7 hari | 7 hari |
| Rata-rata per hari | 28 hari | 28 hari | 28 hari |
| Regresi Linear | 35 hari | 60 hari | 120 hari |
| Random Forest, Gradient Boosting | 75 hari | 60 hari | 120 hari |

- Kurang dari 7 hari lengkap: halaman menampilkan **status pengumpulan data** dan tidak ada angka.
- Metode ML belum cukup data: dipakai metode statistik sederhana dan ditandai "belum teruji".
- Hasil uji dipakai memilih model hanya jika titik ujinya cukup: besok ≥ 14, akhir bulan ≥ 6, bulan depan ≥ 4.

## 4. Rumus

### 4.1 Besok (fitur harian)

Untuk hari target `t`, hanya data **sebelum** `t` yang dipakai:

| Fitur | Arti |
|---|---|
| `lag1` | konsumsi hari sebelumnya |
| `lag7` | konsumsi 7 hari sebelum `t` |
| `mean7` | rata-rata 7 hari terakhir (minimal 5 hari ada) |
| `mean14` | rata-rata 14 hari terakhir (minimal 10 hari ada) |
| `sin(2πw/7)`, `cos(2πw/7)` | hari dalam minggu `w` |
| `weekend` | 1 untuk Sabtu dan Minggu, 0 untuk hari kerja |

Regresi Linear: `y = b0 + Σ bj·xj`. Fitur distandarkan, lalu `(X'X + λI) b = X'y` diselesaikan dengan eliminasi Gauss (λ = 1, ridge kecil agar fitur yang berkaitan tidak membuat hasil meledak).

Hari ini belum selesai, jadi nilainya diperkirakan hanya untuk fitur `lag1`: `terukur + level SMA-7 × (1 − bagian hari yang terekam)`. Data latih dan uji tidak memakai nilai perkiraan ini.

### 4.2 Akhir bulan (SMA-7 sebagai dasar)

```
Prediksi akhir bulan = Aktual bulan berjalan + Σ prediksi hari tersisa
SMA-7                = Aktual + (rata-rata 7 hari terakhir × sisa hari)
```

**Hari yang sedang berjalan tidak dihitung dua kali.** Hari ini dihitung sebagai `terukur + prediksi × (1 − bagian hari yang terekam)`. Bagian yang sudah terukur tidak ikut dihitung lagi sebagai prediksi.

Contoh (tes `akhir bulan: rumus SMA-7…`): rata-rata 4 kWh/hari, 14 Des pukul 12.00, hari ini sudah 2 kWh dengan data 12 jam.
- 1–13 Des: 13 × 4 = 52 kWh
- Hari ini: 2 (terukur) + 4 × 0,5 (sisa hari) = 4 kWh
- 15–31 Des: 17 × 4 = 68 kWh
- **Total = 124 kWh**

Sisa anggaran dan target harian:

```
sisa anggaran   = anggaran bulanan − aktual bulan berjalan
target harian   = sisa anggaran / (hari setelah hari ini + sisa hari ini)
potensi melebihi = max(0, prediksi − anggaran)
```

Contoh: anggaran 100, aktual 54 → sisa 46. Sisa waktu 17 + 0,5 hari → target = 46 / 17,5 = 2,63 kWh/hari.

### 4.3 Akhir bulan dan bulan depan (model langsung)

Prediksi dibuat dari titik asal `O` (hari lengkap terakhir) untuk hari target `t > O`. Fitur: `level7`, `level28` (rata-rata 7 dan 28 hari sampai `O`), `level7 − level28` (tren), hari dalam minggu, akhir pekan, dan jarak hari `(t − O)/30`. Latihnya memakai pasangan `(O', t')` dengan `t' ≤ O`, jadi tidak melihat masa depan.

- **SMA-7:** semua hari target = rata-rata 7 hari terakhir.
- **Rata-rata per hari:** hari target = rata-rata hari yang sama dalam 56 hari terakhir (minimal 3 data).
- **Bulan depan** = jumlah prediksi harian pada seluruh hari kalender bulan itu. Jumlah hari mengikuti kalender (Januari 31, Februari 28 atau 29).

### 4.4 Random Forest dan Gradient Boosting

Pohon dibelah dengan gain `½·(G_L²/(n_L+λ) + G_R²/(n_R+λ) − G²/(n+λ)) − γ`, bobot daun `G/(n+λ)`.

- **Random Forest:** rata-rata banyak pohon dari sampel bootstrap dan sebagian fitur acak (λ = 0).
- **Gradient Boosting:** pohon dangkal (kedalaman 3) dilatih bertahap pada residual, tiap pohon dikali shrinkage 0,12 (λ = 1).
- Pengacak memakai seed tetap, jadi hasil dari data yang sama selalu sama.

### 4.5 Metrik

```
MAE  = rata-rata |prediksi − aktual|
RMSE = akar dari rata-rata (prediksi − aktual)²
R²   = 1 − Σ(prediksi − aktual)² / Σ(aktual − rata-rata aktual)²
```

Contoh: aktual [1, 2, 3], prediksi [1, 2, 4] → MAE = 1/3, RMSE = √(1/3), R² = 1 − 1/2 = 0,5. R² negatif berarti model lebih buruk daripada selalu menebak rata-rata.

## 5. Evaluasi dan pemilihan model

**Walk-forward validation.** Setiap hari uji diprediksi hanya dari data sebelum hari itu. Model ML dilatih ulang tiap 7 hari. Untuk akhir bulan dan bulan depan, titik asal adalah tanggal 7, 14, 21 pada tiap bulan (sampai 14 bulan terakhir), dan hasilnya dibandingkan dengan total aktual bulan tersebut. Hanya bulan dengan ≥ 90% hari lengkap yang dinilai.

**Tanpa kebocoran data.** Fitur hari `t` tidak membaca `t` atau sesudahnya, dan latih hanya memakai baris dengan target sebelum hari uji. Ini diuji otomatis: jika data setelah hari uji diubah, prediksi hari uji tidak berubah (`walk-forward … tanpa kebocoran`).

**Pemilihan:**
- Besok: Regresi Linear, kecuali model lain lebih baik > 10% MAE.
- Akhir bulan dan bulan depan: MAE terkecil. Jika model yang lebih sederhana kalah tipis (≤ 3%), dipakai yang sederhana. Urutan kesederhanaan: SMA-7, rata-rata per hari, Regresi Linear, Random Forest, Gradient Boosting.

## 6. Hasil evaluasi

> **Angka di bawah dihitung pada histori SIMULASI buatan (`frontend/src/lib/forecast/simulation.ts`), bukan data perangkat GridWatch.** Histori itu dibuat dari rumus yang saya tulis (pola mingguan, musim, tren, perubahan pola 45 hari lalu, hari alat offline), sehingga hasilnya hanya memperlihatkan cara kerja metode. **Jangan dipakai sebagai klaim akurasi alat.**
>
> Hasil UCI yang Anda berikan (prediksi hari berikutnya: Regresi Linear MAE 4,451, RMSE 6,008, R² 0,518 pada 617 uji; akhir bulan: SMA-7 MAE 43,298, RMSE 51,132, R² 0,896 pada 16 bulan) tidak dapat saya jalankan ulang karena dataset UCI tidak tersedia di lingkungan ini. Angka itu hanya menjadi acuan awal pemilihan metode dan tidak muncul di aplikasi sebagai akurasi.

Dihasilkan dengan `npm --prefix frontend run evaluasi -- 2026-12-14` (hari ini = 14 Des 2026, 540 hari simulasi, 533 hari lengkap). Jalankan tanpa tanggal untuk memakai tanggal sekarang. Angka berubah mengikuti tanggal karena simulasi dibuat relatif terhadap hari ini.

**Besok (kWh/hari)**

| Metode | Uji | MAE | RMSE | R² |
|---|---|---|---|---|
| SMA-7 | 119 | 0,326 | 0,487 | 0,287 |
| Rata-rata per hari | 119 | 0,447 | 0,589 | −0,042 |
| **Regresi Linear (dipakai)** | 118 | 0,319 | 0,483 | 0,303 |
| Random Forest | 118 | 0,330 | 0,496 | 0,265 |
| Gradient Boosting | 118 | 0,343 | 0,519 | 0,196 |

**Akhir bulan ini (kWh/bulan)**

| Metode | Uji | MAE | RMSE | R² |
|---|---|---|---|---|
| **SMA-7 (dipakai)** | 40 | 2,449 | 2,936 | 0,919 |
| Rata-rata per hari | 40 | 3,439 | 4,330 | 0,825 |
| Regresi Linear | 40 | 2,587 | 3,184 | 0,905 |
| Random Forest | 40 | 3,440 | 4,456 | 0,814 |
| Gradient Boosting | 40 | 3,520 | 4,489 | 0,812 |

**Bulan depan (kWh/bulan)**

| Metode | Uji | MAE | RMSE | R² |
|---|---|---|---|---|
| **SMA-7 (dipakai)** | 37 | 7,406 | 9,753 | −0,025 |
| Rata-rata per hari | 37 | 8,905 | 10,054 | −0,089 |
| Regresi Linear | 37 | 9,343 | 10,711 | −0,236 |
| Random Forest | 37 | 10,501 | 12,707 | −0,739 |
| Gradient Boosting | 37 | 10,000 | 12,239 | −0,614 |

**Cara membaca:**
- Besok: Regresi Linear dan SMA-7 selisihnya hanya sekitar 2%. Pada data ini keduanya praktis setara.
- Akhir bulan: sebagian besar total sudah diketahui, jadi galatnya kecil dan SMA-7 sudah cukup. Metode yang lebih rumit tidak menolong.
- **Bulan depan: tidak ada metode yang lebih baik daripada menebak rata-rata (R² ≤ 0).** Penyebab utamanya perubahan pola pemakaian di data simulasi: model yang belajar dari masa lalu meleset saat level berubah (lihat tabel "Prediksi vs aktual" di Detail Prediksi: pada 14 Des 2026, prediksi untuk November meleset sekitar 20–30 kWh). Prediksi satu bulan ke depan adalah perkiraan kasar, bukan angka yang bisa dijanjikan.
- Pohon (Random Forest, Gradient Boosting) tidak dapat memperkirakan nilai di luar rentang data latihnya, jadi lemah saat level naik. Ini sifat modelnya, bukan kesalahan implementasi.

### Pengaruh jumlah data (simulasi, metode yang dipakai)

| Hari data | Besok | Akhir bulan | Bulan depan |
|---|---|---|---|
| 5 | mengumpulkan data | mengumpulkan data | mengumpulkan data |
| 14 | SMA-7 (belum teruji) | SMA-7 (belum teruji) | SMA-7 (belum teruji) |
| 30 | SMA-7 | SMA-7 (belum teruji) | rata-rata hari (belum teruji) |
| 60 | Regresi Linear | SMA-7 (belum teruji) | rata-rata hari (belum teruji) |
| 120 | SMA-7 | SMA-7 | rata-rata hari |
| 240 | Regresi Linear | Regresi Linear | SMA-7 |
| 540 | Regresi Linear | SMA-7 | SMA-7 |

## 7. Penyimpanan prediksi dan notifikasi

- Tiap kali halaman dibuka di mode live, prediksi ketiga periode disimpan ke `gridwatch_forecast_log` dengan tanggal pembuatan (WIB). Satu baris per jenis, target, dan tanggal; prediksi baru di hari yang sama menimpa yang lama.
- Setelah periodenya selesai, **Detail Prediksi → Prediksi yang pernah disimpan** menampilkan prediksi itu bersama nilai aktualnya. Aktual hanya ditampilkan jika hari atau bulannya lengkap.
- Jika prediksi akhir bulan melebihi anggaran bulanan, server membuka **satu** kejadian "Prediksi melebihi anggaran bulan ini" (muncul di halaman Peringatan dan dikirim ke Telegram yang sudah terhubung). Selama kejadian itu masih aktif ia hanya diperbarui, tidak dikirim ulang. Kejadian ditutup saat prediksi kembali di bawah anggaran atau bulan berganti. Aturan ini diuji di `test-features.js`.
- **Keterbatasan:** perhitungan berjalan di browser, jadi peringatan ini baru muncul saat halaman Prediksi dibuka. Ia tidak berjalan sendiri di server saat website tertutup.

## 8. Penghematan

Muncul hanya jika prediksi melebihi anggaran.

```
kelebihan          = prediksi − anggaran
target per hari    = kelebihan / jumlah hari periode
                     (besok: 1; akhir bulan: sisa waktu; bulan depan: jumlah hari bulan itu)
beban terbesar     = kanal dengan rata-rata kWh/hari terbesar dalam 30 hari lengkap terakhir
saran              = target dibebankan ke kanal terbesar, paling banyak 40% dari pemakaiannya,
                     sisanya ke kanal berikutnya
jam setara         = kWh yang dikurangi / (daya kanal dalam kW)
simulasi           = daya (W) × jam dikurangi per hari × jumlah hari / 1000 = kWh hemat
```

Contoh: kelebihan 10 kWh dalam 10 hari → 1 kWh/hari. Kamar Tidur rata-rata 3 kWh/hari, maksimal dipotong 1,2 → cukup. Dengan daya 300 W, 1 kWh ≈ 3,3 jam pemakaian. Jika pengurangan wajar tidak cukup, halaman menyebutnya terus terang.

## 9. Cara mendemonstrasikan ke juri

1. Jalankan `npm run lokal`, login, buka **Pengaturan** lalu pilih **Selalu Mode Simulasi (Demo)**.
2. Buka **Riwayat → Prediksi energi**. Tunggu ±4 detik sampai prediksi selesai dihitung dari histori 540 hari.
3. **Besok:** tunjukkan angka kWh, biaya, perubahan, status anggaran, dan grafik (solid = aktual, putus-putus = prediksi). Jika ada celah pada garis aktual, itu hari alat offline di simulasi yang **tidak dianggap nol**.
4. Klik **Akhir bulan ini:** tunjukkan aktual bulan berjalan, sisa anggaran, target harian, dan kartu **Penghematan** karena anggaran terlampaui. Coba simulasi "kurangi 2 jam".
5. Klik **Bulan depan**, lalu buka **Detail Prediksi**.
6. Di Detail Prediksi tunjukkan tabel perbandingan lima metode dengan MAE, RMSE, R², lalu tabel **Prediksi vs aktual**. Jelaskan bahwa model dipilih dari hasil uji walk-forward tanpa kebocoran data.
7. Sampaikan terus terang bahwa angka simulasi bukan akurasi alat, dan bahwa prediksi bulan depan masih kasar. Banner biru di halaman sudah menyatakan hal ini.
8. Untuk menunjukkan perilaku data sedikit, pindah ke **Mode Live** pada alat yang baru menyala: halaman menampilkan status pengumpulan data.

## 10. Menjalankan dan menguji

```
npm --prefix frontend test            # 18 tes algoritma prediksi
npm --prefix frontend run evaluasi    # tabel evaluasi pada data simulasi
npm --prefix backend test             # tes lama + baru
npm --prefix backend run test:database
```

Untuk Supabase, jalankan ulang `backend/supabase/fitur-tambahan.sql` (aman diulang). Penambahannya: tabel `gridwatch_energy_daily` dan `gridwatch_forecast_log`, fungsi `dc_forecast_save` dan `dc_forecast_log`, dan `dc_daily_energy` yang kini membaca ringkasan harian serta menerima sampai 800 hari. Tidak ada variabel lingkungan baru.

## 11. Yang masih perlu diuji

- **Semua dengan data perangkat asli.** Evaluasi di atas memakai data simulasi. Akurasi pada alat baru bisa dinilai setelah ada data berminggu-minggu, dan prediksi bulan depan setelah beberapa bulan.
- Fungsi `dc_daily_energy` yang baru pada Supabase asli dengan data mentah dalam jumlah besar. Sudah diuji pada PostgreSQL lokal (PGlite). Pada pemanggilan pertama histori lama, perhitungan dilakukan bertahap (maks. 31 hari per panggilan).
- Pengiriman Telegram asli untuk peringatan anggaran (diuji dengan Telegram tiruan).
- Waktu hitung di perangkat yang lambat. Pada laptop biasa ±4 detik untuk 540 hari. Histori live baru mencapai ukuran itu setelah lebih dari setahun.
- Pembulatan batas: hari lengkap 95%, bulan lengkap 90%, margin 3% dan 10%, titik uji minimal, dan data minimal adalah nilai awal. Semuanya konstanta di `frontend/src/lib/forecast/engine.ts` dan bisa disetel setelah ada data asli.
