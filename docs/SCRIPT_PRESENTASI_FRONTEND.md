# Script Presentasi & Demo Frontend — GridWatch (Energi DC 4-Kanal)

**Estimasi Durasi:** ± 6–7 menit (bisa dipersingkat jadi 3–4 menit dengan mengambil bagian yang ditebalkan)  
**URL Demo:** `https://gridwatch-frontend-omega.vercel.app`  
**Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Recharts · PWA

> **Tips Penyampaian:** Sambil berbicara, klik langsung bagian layar yang disebut di petunjuk **[Aksi Layar]** agar penguji/audiens langsung melihat alur UX-nya secara nyata.

---

## 1. Pembukaan & Arsitektur Frontend (± 45 detik)

> **[Aksi Layar]:** Tampilkan halaman awal (`/`) atau langsung halaman `/login`.

"Selamat pagi/siang Bapak/Ibu dan teman-teman. Di bagian **Frontend**, kami membangun aplikasi web **GridWatch** menggunakan **Next.js App Router, React, TypeScript, dan Tailwind CSS**, serta sudah mendukung **PWA (Progressive Web App)** sehingga bisa di-install layaknya aplikasi di HP maupun laptop.

Secara desain, kami sengaja memilih tema *glassmorphism* yang bersih dan tenang dengan warna dominan hijau zaitun agar angka-angka penting—seperti daya, status relay, dan peringatan bahaya—tetap kontras dan cepat dibaca.

Dari sisi arsitektur keamanan, frontend kami **tidak mengakses backend secara langsung dari browser**, melainkan menggunakan pola **BFF (*Backend-for-Frontend*)**. Artinya, seluruh request dari browser melewati API route internal Next.js terlebih dahulu sehingga token sesi tidak pernah terekspos ke `localStorage` ataupun JavaScript browser."

---

## 2. Halaman Login & Keamanan Sesi (`/login`) (± 1 menit)

> **[Aksi Layar]:** Masukkan username & password admin di `/login`, lalu klik **Masuk**.

"Sebelum masuk ke dashboard, pengguna wajib login terlebih dahulu. Akun admin disiapkan lewat perintah `npm run seed:admin` yang membaca kredensial dari `backend/.env` lalu menyimpannya ke database dalam bentuk hash **`scrypt`** dengan *salt* acak (bukan teks mentah).

Saat tombol **Masuk** diklik, alurnya berjalan aman dalam beberapa tahap:
1. **Next.js BFF** meneruskan username, password, dan **IP client** yang ditandatangani dengan **`BFF_PROXY_SECRET`** (tersimpan di env frontend & backend) agar pihak luar tidak bisa memalsukan IP untuk mengakali *rate-limiting* anti brute-force.
2. Jika cocok, **Backend** membuat token sesi (berlaku 12 jam) yang ditandatangani **`SESSION_SECRET`** dan menyimpan hash SHA-256-nya di tabel `gridwatch_sessions`.
3. **Next.js BFF** membungkus token tersebut ke dalam cookie **`gw_session`** dengan atribut **`HttpOnly`, `SameSite=Lax`, dan `Secure`**, lalu menyegelnya dengan **`AUTH_SECRET`**. Karena `HttpOnly`, cookie ini tidak bisa dibaca atau dicuri oleh JavaScript browser (aman dari XSS).

Setiap kali pengguna berpindah halaman dashboard, validasi berjalan **2 lapis**: pertama, **Edge Middleware** mengecek tanda tangan `AUTH_SECRET` dan masa berlaku cookie `gw_session`; kedua, setiap kali halaman mengambil data atau mengirim perintah, **Backend** memverifikasi ulang token terhadap `SESSION_SECRET` dan status sesi di database.

Saat pengguna klik **Keluar (Logout)**, pembersihan dilakukan di **2 sisi**: cookie `gw_session` dihapus di browser (`Max-Age=0`), dan record sesi di database **di-revoke** (kolom `revoked_at` diisi waktu saat itu, sehingga token lama langsung hangus seketika). Ditambah header `Cache-Control: no-store` di Middleware dan listener `pageshow` (*bfcache*) di `GridWatchContext.tsx`, menekan tombol **Back** pada browser tidak akan bisa membuka kembali halaman dashboard sebelumnya."

---

## 3. Halaman Dashboard (`/dashboard`) (± 1 menit)

> **[Aksi Layar]:** Arahkan kursor ke kartu Total Daya, Energi Hari Ini, Estimasi Biaya, dan ringkasan 4 kanal.

"Setelah login, pengguna langsung melihat **Dashboard** sebagai pusat ringkasan real-time:
- Di bagian atas terlihat **Total Daya aktif** dalam Watt, status koneksi **ESP32** (*Online / Offline / Mode Simulasi*), serta ringkasan 4 kanal beban.
- Di kartu **Energi Hari Ini (kWh)**, angka ini bukan angka dummy, melainkan hasil **integrasi numerik Aturan Trapesium** ($\int P(t)\,dt$) yang dihitung langsung di database Supabase dalam zona waktu **WIB**, dan otomatis melewati jeda jika ESP32 sedang offline agar tidak terjadi kesalahan hitung.
- Di sebelahnya ada **Estimasi Biaya (Rupiah)** yang dikalikan dengan **tarif resmi PLN berdasarkan Permen ESDM Nomor 7 Tahun 2024**—default-nya menggunakan golongan rumah tangga **R-1/TR 1.300 VA sebesar Rp 1.444,70 per kWh**. Di badge kartu juga langsung tampil tarif aktif yang sedang digunakan."

---

## 4. Halaman Perangkat (`/devices` & `/devices/[channel]`) (± 1,5 menit)

> **[Aksi Layar]:** Klik menu **Perangkat** di sidebar. Tunjukkan bar status ESP32, 4 kartu kanal, lalu klik pindah antara tab **Timer & Otomatisasi** dan **Nama & Batas Daya**.

"Masuk ke halaman **Perangkat**, dari sisi UX kami menyatukan seluruh kontrol dan otomasi perangkat di satu halaman agar pengguna tidak perlu bolak-balik pindah halaman:
- **Di bagian atas**, selalu tampil **bar status ESP32** (kekuatan sinyal Wi-Fi dBm dan uptime) serta **4 kartu kanal real-time** lengkap dengan toggle relay per kanal dan tombol master **Semua Kanal**. Jika ada timer yang sedang berjalan, di pojok kartu kanal juga langsung muncul **badge hitung mundur (*countdown*)**.
- **Di bagian bawah**, kami membaginya menjadi **2 Tab Segmented**:
  1. **Tab `Timer & Otomatisasi` (default):** berisi **Timer Mati Otomatis** untuk keempat kanal dalam grid 2×2—yang diproses di server jadi tetap berjalan walau browser ditutup—lalu di bawahnya ada form **Buat Aturan Otomatis** (mendukung 6 jenis aturan: jadwal harian WIB, batas daya kanal, batas total, batas energi harian, aturan antarkanal, dan prioritas pemadaman), daftar **Aturan Aktif**, serta **Saran Pengurangan Beban**.
  2. **Tab `Nama & Batas Daya`:** tempat terpusat untuk mengganti nama beban tiap kanal dan batas maksimal daya (mendukung desimal `0,1 W`) tanpa duplikasi di halaman lain."

> **[Aksi Layar]:** Klik **`Detail & latih pola →`** pada salah satu kartu kanal (misal Kanal 1) untuk menunjukkan `/devices/1`.

"Jika pengguna ingin melihat detail satu kanal lebih dalam, cukup klik **Detail & latih pola**. Di sini tersedia grafik arus per kanal dan kartu **Pembelajaran Perangkat (*Device Learning*)**—pengguna bisa mengkalibrasi pola arus normal perangkat (baik satu mode maupun multi-mode seperti kipas beberapa kecepatan) agar sistem otomatis mengenali jika suatu saat terjadi anomali arus atau kebocoran relay."

---

## 5. Halaman Riwayat (`/history`) (± 1,5 menit)

> **[Aksi Layar]:** Klik menu **Riwayat** di sidebar. Tunjukkan 3 tab utama, klik switcher kanal di grafik, lalu buka tab **Analisis & Anggaran** dan tab **Prediksi Energi**.

"Untuk halaman **Riwayat**, kami juga menerapkan pola **3 Tab Utama** yang mengikuti alur berpikir pengguna—dari masa lalu, evaluasi sekarang, sampai rencana ke depan—sekaligus menjaga performa karena tab Analisis dan Prediksi baru memuat data saat benar-benar dibuka (*lazy-mount*). Perhatikan juga tombol di pojok kanan atas bersifat **kontekstual**, berubah otomatis sesuai tab yang aktif:

1. **Tab `Grafik & Log`:** menampilkan satu kartu grafik terpadu di mana pengguna bisa memilih melihat **Total Daya**, **Semua 4 Kanal sekaligus**, atau memfilter per kanal **K1–K4** untuk rentang Hari Ini, 7 Hari, dan 30 Hari. Di bawahnya ada tabel **Data Pengukuran** dan **Log Aktivitas**, dengan tombol aksi **Unduh CSV** di kanan atas.
2. **Tab `Analisis & Anggaran`:** pengguna bisa menetapkan **target anggaran energi harian/bulanan**, melihat KPI pemakaian bulan ini, grafik batang energi 30 hari, peringkat beban paling boros, perbandingan 7 hari terakhir, hingga **simulasi penghematan**. Tombol aksi di kanan atas otomatis berubah menjadi **Cetak / Simpan PDF**.
3. **Tab `Prediksi Energi`:** memprediksi konsumsi untuk **Besok**, **Akhir Bulan Ini**, dan **Bulan Depan** menggunakan model statistik & *machine learning* ringan yang dievaluasi dengan metode *walk-forward*, lengkap dengan status anggaran dan rencana penghematan per kanal."

---

## 6. Halaman Peringatan (`/alerts`) (± 1 menit)

> **[Aksi Layar]:** Klik menu **Peringatan** di sidebar. Tunjukkan kartu izin notifikasi browser, kartu **Integrasi Telegram Bot**, dan daftar log peringatan.

"Di halaman **Peringatan**, pengguna mengelola dua jalur notifikasi secara terpisah:
- **Notifikasi Browser/PWA (atas):** cukup klik tombol **Aktifkan Notifikasi** untuk memberi izin notifikasi di browser/HP.
- **Integrasi Telegram Bot (`@GrindWatch_bot`):** kami tidak meminta pengguna memasukkan nomor HP atau menekan 'Bagikan Nomor', melainkan memakai metode **Deep-Link Pairing dengan token unik sekali pakai** agar lebih praktis dan menjaga privasi:
  1. Pengguna klik **Hubungkan ke Telegram Bot** → Backend men-generate token acak kriptografis 32 karakter (`randomBytes(24)` format `base64url`, berlaku 10 menit), menyimpan hash **SHA-256**-nya di database, lalu membuka tautan `https://t.me/GrindWatch_bot?start=<token>`.
  2. Pengguna cukup menekan tombol **Start** di Telegram (karena bot Telegram memang tidak bisa memulai percakapan duluan). Meski di gelembung chat hanya tampil `/start`, di balik layar Telegram mengirim `/start <token>` lengkap ke webhook Backend.
  3. Backend memverifikasi `TELEGRAM_WEBHOOK_SECRET`, menyaring format token (16–128 karakter), mencocokkan hash-nya di database, lalu menyimpan `chat_id` dan menandai token sudah terpakai.
  4. Bot membalas konfirmasi **Berhasil terhubung**, dan kartu di dashboard (yang otomatis *polling* tiap 3 detik) berubah menjadi status **Terhubung**—lengkap dengan tombol **Tes Notifikasi** dan **Putuskan**.
- Di bagian bawah tersusun **Riwayat Peringatan Daya** (overload/pemulihan) serta **Pola Perangkat & Otomatisasi** hasil deteksi server."

---

## 7. Halaman Pengaturan (`/settings`) & Penutup (± 30 detik)

> **[Aksi Layar]:** Klik menu **Pengaturan** di sidebar. Tunjukkan dropdown Golongan Tarif PLN, switch Live/Simulasi, dan tombol Pasang PWA.

"Terakhir di halaman **Pengaturan**, kami membuatnya tetap fokus pada konfigurasi global:
- **Batas Total Daya** dan **Jeda Anti-Spam Notifikasi**.
- **Golongan Tarif Listrik PLN Resmi** berbasis dropdown standar **Permen ESDM No. 7 Tahun 2024** (dari R-1/TR 450 VA bersubsidi sampai R-3/TR ≥ 6.600 VA) agar perhitungan biaya selalu akurat sesuai standar pemerintah Indonesia.
- Pengaturan **Sumber Data** (*Mode Live* ke ESP32/Backend atau *Mode Simulasi* untuk demo tanpa alat) serta tombol **Pasang Aplikasi (PWA)**.

Sekian penjelasan untuk bagian Frontend GridWatch. Terima kasih, silakan jika ada pertanyaan."

---

## 8. Cheatsheet Tanya-Jawab Penguji (Q&A)

| Kemungkinan Pertanyaan Penguji | Jawaban Singkat & Tepat |
| --- | --- |
| **Kenapa tidak simpan token login di `localStorage` saja?** | `localStorage` rentan terhadap serangan XSS karena bisa dibaca JavaScript. Dengan pola **BFF + cookie `HttpOnly`**, token backend tersimpan aman di cookie `gw_session` yang tidak bisa diakses script browser (`document.cookie`), dan hanya dikirim otomatis lewat HTTP header ke server. |
| **Bagaimana `gw_session` divalidasi saat berpindah halaman dashboard?** | Validasi berjalan **2 lapis**: (1) di **Edge Middleware**, tanda tangan `AUTH_SECRET`, struktur payload, dan masa berlaku cookie dicek cepat sebelum halaman dirender; (2) saat halaman mengambil data/mengirim perintah, token backend di dalam cookie diverifikasi ulang oleh Backend terhadap `SESSION_SECRET` dan tabel `gridwatch_sessions`. |
| **Apa maksudnya sesi di-revoke di database saat logout?** | Baris sesi di tabel `gridwatch_sessions` tidak langsung di-`DELETE`, melainkan kolom `revoked_at`-nya diisi waktu saat logout (`now()`). Selama `revoked_at` sudah terisi, backend langsung menolak token tersebut (`401`) secara instan meski masa berlaku 12 jamnya belum habis—sekaligus menyisakan jejak audit login/logout. |
| **Bagaimana menjamin setelah logout tombol Back tidak membuka dashboard lagi?** | Kombinasi 3 lapis: (1) cookie dihapus server-side (`Max-Age=0`) & sesi di-revoke di DB, (2) header `Cache-Control: no-store` di Edge Middleware (`middleware.ts`), dan (3) listener event `pageshow` (*bfcache*) di `GridWatchContext.tsx` agar browser tidak menampilkan *snapshot* cache halaman lama. |
| **Kenapa di chat Telegram cuma muncul `/start` tanpa token, apakah tokennya ikut terkirim?** | Ikut terkirim. Itu memang perilaku resmi **Deep Linking** Telegram: tampilan chat sengaja menyembunyikan parameter `<token>` agar rapi dan tidak terekspos di riwayat chat, tetapi payload webhook yang dikirim server Telegram ke backend tetap berisi `/start <token>` lengkap (32 karakter hasil `randomBytes(24).base64url`, divalidasi regex `{16,128}` dan dicocokkan lewat hash SHA-256 di database). |
| **Kenapa halaman Perangkat & Riwayat dibuat model Tab, bukan halaman terpisah atau scroll panjang?** | Dari sisi UX, user tidak kehilangan konteks dan tidak perlu klik bolak-balik halaman; dari sisi performa, fitur berat seperti **Prediksi Energi (540 hari + ML)** hanya dijalankan saat tab-nya dibuka (*lazy-mount*), sehingga halaman tetap cepat. |
| **Dari mana dasar angka Estimasi Biaya Rp 1.444,70/kWh?** | Mengacu pada regulasi resmi **Permen ESDM Nomor 7 Tahun 2024** untuk golongan rumah tangga **R-1/TR 1.300 VA**. Disebut *estimasi* karena belum memasukkan komponen daerah seperti PPJ (3%–10%) atau biaya admin pembayaran. |
| **Kenapa saat Mode Simulasi muncul notifikasi di web tapi tidak masuk ke Telegram?** | Karena Mode Simulasi berjalan 100% di browser untuk kebutuhan demo visual tanpa mengirim data dummy ke backend/database. Notifikasi Telegram sengaja hanya dipicu oleh data asli yang masuk ke endpoint `/api/ingest` di server agar tidak menimbulkan spam palsu. |
| **Apa bedanya Batas Daya manual di Perangkat dengan Device Learning?** | Batas Daya manual adalah **batas maksimum keras (*hard threshold*)** untuk proteksi overload (misal maksimal 120 W). Sedangkan **Device Learning** mempelajari **pola arus normal** alat lewat kalibrasi statistik (K-Means + MAD) untuk mendeteksi anomali halus seperti arus bocor saat relay mati atau penurunan performa beban. |
