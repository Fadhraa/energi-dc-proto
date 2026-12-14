# Panduan uji GridWatch di laptop

Mode lokal menjalankan website, backend, dan database di laptop. ESP32 mengirim data ke laptop lewat Wi-Fi yang sama. Vercel dan Supabase tidak dipakai.

## 1. Menjalankan

1. Pasang [Node.js 22](https://nodejs.org) jika belum ada.
2. Di folder proyek, jalankan `npm run lokal`. Pertama kali, dependensi dipasang otomatis (butuh internet, beberapa menit).
3. Jika Windows Firewall bertanya, pilih **Allow** untuk jaringan *Private*. Tanpa ini ESP32 tidak bisa mengirim data.
4. Jendela akan menampilkan:

   ```
   Login        : admin / gw-xxxxxxxx
   API_URL      = "http://192.168.x.x:3002/api/ingest"
   DEVICE_TOKEN = "..."
   ```

5. Buka <http://localhost:3001> dan login. Jendela hitam harus tetap terbuka.

Data, sandi, dan token tersimpan di `backend/.lokal/` dan tidak ikut Git. Hapus folder itu untuk mulai dari nol.

## 2. Firmware

1. Buka `firmware/esp32_energi_dc/esp32_energi_dc.ino` di Arduino IDE.
2. Isi `WIFI_SSID`, `WIFI_PASS`, lalu salin `API_URL` dan `DEVICE_TOKEN` dari jendela mode lokal.
3. Upload. Di Serial Monitor (115200) harus muncul `OK (200)` tiap 3 detik.

Jika muncul `Gagal terhubung`, cek: laptop dan ESP32 di Wi-Fi yang sama, firewall sudah *Allow*, dan hotspot HP tidak memakai *AP isolation*. IP laptop bisa berubah setelah sambung ulang Wi-Fi.

Tanpa alat, jalankan ESP32 tiruan di terminal kedua dari folder utama:

```
npm run esp32-tiruan
npm run esp32-tiruan -- --skenario=putus
```

Skenario lain: `naik` (arus kanal 2 naik pelan) dan `macet` (kanal 2 naik ke 260 mA).

## 3. Urutan uji

Catat angka yang benar-benar muncul. Jangan mengisi hasil yang tidak diuji.

| No | Langkah | Yang diharapkan |
|---|---|---|
| 1 | Nyalakan dan matikan relay dari website | Relay berbunyi, arus berubah dalam ±3 detik |
| 2 | Perangkat → kanal kipas → Pembelajaran Perangkat → **Beberapa mode** → Mulai. Coba tiap kecepatan 30–45 detik | Selesai di 60 sampel atau lewat tombol *Selesai sekarang*. Jumlah pola = jumlah kecepatan |
| 3 | Pindah kecepatan beberapa kali | Tidak ada peringatan. *Pola sekarang* ikut berubah |
| 4 | Matikan lalu nyalakan relay 6 kali (jeda ±10 detik) | *Lonjakan saat menyala* menampilkan rentang normal |
| 5 | Di kanal yang dikalibrasi **Satu mode**, ubah kecepatan atau tambah beban kecil | Peringatan *Pola arus berbeda* sekitar 9 detik kemudian, juga di halaman Peringatan |
| 6 | Cabut kabel beban saat relay menyala | *Relay menyala tetapi arus tidak terbaca* |
| 7 | Mulai timer 5 menit, lalu tutup website | Relay mati sendiri setelah 5 menit |
| 8 | Riwayat → Analisis & anggaran | Energi hari ini muncul dalam Wh |

Untuk demo, tombol **Unduh hasil** di kartu Pembelajaran Perangkat menyimpan median, MAD, rentang, dan kejadian dalam file teks. **Cara menghitung** menampilkan rumus dengan angka kanal itu.

## 4. Cara kerja singkat

- **Rentang normal** tiap pola = median ± 3 × skala. Skala = nilai terbesar dari 5% median, 1,4826 × MAD, dan 2 mA. Kipas 160 mA yang stabil → 136–184 mA.
- **Jumlah pola** dicari dengan K-Means 1 dimensi (2–4 kelompok). Dipakai jika tiap kelompok minimal 5 sampel, rentangnya tidak tumpang tindih, dan Silhouette ≥ 0,70.
- **Peringatan** muncul jika 3 dari 5 bacaan terakhir di luar semua rentang. Lonjakan sesaat diabaikan, gangguan putus-nyambung tetap tertangkap.
- **Pergeseran pelan** dibandingkan dengan acuan saat pola pertama disimpan. Profil tidak berubah sendiri.
- **Pola baru** hanya ditawarkan untuk beban beberapa mode atau otomatis, dan hanya jika arus bertahan stabil minimal 20 bacaan. Disimpan setelah dikonfirmasi, dan bisa dikembalikan.
- **Pengamatan 48 jam** dihitung dari data yang benar-benar masuk (jeda di atas 10 detik tidak dihitung). Setelah selesai, rentang bisa diperbarui dengan persetujuan, asal tidak bergeser jauh dari acuan awal.

Angka 3 dari 5, 20 bacaan, dan 48 jam adalah nilai awal yang perlu dibuktikan lewat uji ini. Semua angka itu ada di `backend/lib/learning.ts` bagian `RULES`.

## 5. Batasan

- Deteksi dan otomatisasi berjalan setiap ESP32 mengirim data. Jika ESP32 mati, keduanya ikut berhenti.
- Jadwal punya toleransi 3 menit. Jika ESP32 offline lebih lama di jam itu, jadwal hari itu terlewat.
- Lonjakan saat menyala dibaca tiap ±2 ms. Lonjakan yang lebih cepat bisa terlewat.
- Telegram di mode lokal: isi `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` di `backend/.env`. Tautan pairing hanya jalan di server online.
- Batas daya bawaan website masih skala rumah (ratusan watt). Sesuaikan di halaman Perangkat untuk beban 5 V.
