# Ruang Muse

Aplikasi Android untuk mengelola beberapa sesi [muse.ai](https://muse.ai) dalam satu HP. Tiap akun jalan di profil WebView terpisah, jadi login-nya tidak tercampur. Ada Mode Pantau (beberapa panel sekaligus), Broadcast (kirim satu pesan ke beberapa akun), Transfer Skill, dan notifikasi izin/tugas selesai.

Aplikasi ini buatan independen. Bukan aplikasi resmi Muse, dan kode Muse Hub tidak dipakai di sini.

## Kenapa open source

Banyak aplikasi hub Muse lain tertutup kodenya. Padahal isinya sesi login dan pesan pengguna. Pengguna disuruh percaya begitu saja tanpa bisa memeriksa.

Di sini kebalikannya. Kodenya terbuka. Siapa pun bisa membaca, memeriksa, dan membangun APK-nya sendiri dari source ini. Kalau ada celah, laporkan lewat jalur di [SECURITY.md](SECURITY.md). Kalau mau bantu perbaiki, baca [CONTRIBUTING.md](CONTRIBUTING.md).

## Cara build

Ada dua jalan.

**Jalan 1: Android Studio / Gradle**

- Android Studio dengan SDK 35, JDK 17, Gradle 8.9
- Android Gradle Plugin 8.7.3, AndroidX WebKit 1.12.1

```sh
gradle :app:assembleDebug
```

**Jalan 2: tanpa Gradle (Linux)**

Siapkan JDK 17 atau 21, Android Platform 35, Build Tools 35.0.0, `curl`, `zip`, `unzip`, `openssl`, `sha256sum`. Lalu:

```sh
export ANDROID_HOME=/path/ke/android-sdk
bash tools/build.sh
```

Skrip ini mengunduh AndroidX WebKit dari Google Maven, memeriksa hash-nya, membuat kunci uji lokal di `.testkeys/`, dan menghasilkan APK di `build/`.

Catatan soal kunci:

- Kunci uji dibuat di mesinmu sendiri, tidak ada di repo ini.
- APK dengan kunci berbeda tidak bisa menimpa APK yang ditandatangani kunci lain. Jadi APK build sendiri tidak bisa update di atas APK rilis resmi, dan sebaliknya. Itu aturan Android, bukan pilihan kami.
- Jangan bagikan folder `.testkeys/` dan jangan pakai kunci uji untuk rilis publik.

## Izin Android yang dipakai

Cuma dua izin. Tidak ada izin kontak, lokasi, kamera, mikrofon, atau penyimpanan.

| Izin | Alasan |
|---|---|
| `INTERNET` | Membuka muse.ai di WebView. Tanpa ini aplikasi tidak bisa apa-apa. |
| `POST_NOTIFICATIONS` | Notifikasi jumlah izin yang menunggu dan tugas selesai. Isi notifikasi hanya nama akun label lokal, bukan isi pesan. Bisa dimatikan dari pengaturan Android. |

Pengaturan keamanan di manifest:

- `allowBackup="false"` — data aplikasi tidak ikut backup Android.
- `usesCleartextTraffic="false"` — koneksi HTTP biasa ditolak, harus HTTPS.

## Privasi: data apa tersimpan di mana

Semua data tersimpan lokal di penyimpanan privat aplikasi di HP pengguna. Tidak ada server kami. Aplikasi ini tidak mengirim data ke mana pun selain ke muse.ai yang dibuka pengguna sendiri.

Yang tersimpan lokal:

- Label profil: nama dan email label yang diketik pengguna (label saja, bukan kredensial). Kata sandi tidak pernah disimpan aplikasi; login terjadi di halaman muse.ai.
- Pengaturan, tema, pilihan Pantau, Skill, keputusan tautan.
- Log harian (maksimal 3.000 catatan), statistik sesi, riwayat hasil Broadcast 30 pengiriman terbaru: waktu, status, jumlah lampiran. Isi pesan Broadcast tidak disimpan di disk.
- Cuplikan tugas maksimal 110 karakter, hanya kalau pengguna menyalakan **Pengaturan → Simpan cuplikan tugas**. Bawaan-nya mati. Penyaringan teks sensitif ada, tapi tidak menjamin semua rahasia tersamarkan. Jangan masukkan rahasia ke perintah atau Skill.
- Sesi login tiap akun ada di profil WebView masing-masing, dikelola Android System WebView.

Data lokal ini tidak dienkripsi tambahan oleh aplikasi. Siapa pun yang memegang HP dalam keadaan terbuka bisa membacanya. Hapus riwayat lewat **Pengaturan → Hapus riwayat aktivitas**.

## Batas yang diketahui

Jujur saja, ini yang belum bisa:

- **Unduhan belum didukung.** Berkas hasil Muse belum bisa diunduh dari aplikasi. Tautan yang membuka jendela baru juga belum jalan.
- **Update manual.** Tidak ada pemeriksa update di dalam aplikasi. Versi baru dipasang manual dari rilis resmi. Pengguna tidak dapat pemberitahuan otomatis kalau ada perbaikan keamanan.
- **Kamera dan mikrofon belum jalan** di dalam halaman. Lampiran dipilih lewat pemilih berkas Android.
- **Tergantung tampilan muse.ai.** Aplikasi membaca penanda akun, obrolan, dan kartu izin dari halaman. Kalau situs berubah, pemantauan, Auto Approve, dan deteksi selesai bisa meleset. Bila tujuan tidak bisa dipastikan, pengiriman dikunci dan pengguna diarahkan kirim manual.
- **Status "Diajukan" belum pasti.** Itu berarti kolom pesan sudah kosong, bukan bukti pesan diterima. Periksa sendiri di obrolan sebelum mengulang kirim.
- **Auto Approve terbatas.** Hanya kategori cek waktu, cek cuaca, dan perhitungan dasar. Pembayaran, hapus data, kredensial, dan yang meragukan selalu manual. Harus diaktifkan ulang tiap sesi aplikasi.
- Pemantauan berhenti saat aplikasi di latar belakang atau ditutup.
- Android 9 ke atas. Profil terpisah butuh Android System WebView/Chrome yang cukup baru.

## Lisensi

Lihat berkas `LICENSE` di repo ini. Aset pihak ketiga punya lisensi sendiri di `app/src/main/assets/assets/`: ikon Lucide (ISC), font Inter (SIL OFL 1.1), AndroidX WebKit (Apache-2.0).
