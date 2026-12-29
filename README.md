<div align="center">

# Ruang Muse 1.4.0

**Kelola banyak akun Muse dalam satu aplikasi Android — terbuka, bisa diaudit, tanpa server perantara.**

[![Lisensi: GPL v3](https://img.shields.io/badge/Lisensi-GPLv3-blue.svg)](LICENSE)
[![Rilis](https://img.shields.io/github/v/release/yonschpnks/ruang-muse)](https://github.com/yonschpnks/ruang-muse/releases)
[![Platform](https://img.shields.io/badge/Platform-Android%209%2B-green.svg)](#persyaratan)
[![Izin](https://img.shields.io/badge/Izin-2%20saja-brightgreen.svg)](#izin-android)

[Unduh APK](https://github.com/yonschpnks/ruang-muse/releases/latest) ·
[Fitur](#fitur) ·
[Privasi](#privasi) ·
[Cara Build](#cara-build) ·
[Lapor Celah](SECURITY.md) ·
[Kontribusi](CONTRIBUTING.md)

</div>

---

Ruang Muse adalah aplikasi Android independen untuk mengelola beberapa sesi [muse.ai](https://muse.ai) dalam satu perangkat. Setiap akun berjalan di profil WebView yang terpisah, sehingga sesi login tidak pernah tercampur.

> **Catatan:** Ruang Muse adalah proyek independen. Aplikasi ini bukan produk resmi Muse dan tidak menggunakan kode Muse Hub.

## Kenapa Open Source?

Aplikasi hub sejenis umumnya tertutup kodenya — padahal yang dikelola adalah sesi login dan pesan pengguna. Pengguna diminta percaya begitu saja, tanpa cara memeriksa apa yang aplikasi lakukan di belakang layar.

Ruang Muse mengambil jalan sebaliknya:

- **Kode terbuka penuh.** Siapa pun dapat membaca, mengaudit, dan membangun APK sendiri dari source ini.
- **Tanpa server perantara.** Aplikasi tidak memiliki backend. Semua data tersimpan lokal di perangkat pengguna.
- **Izin minimal.** Hanya dua izin Android, masing-masing dengan alasan yang terdokumentasi.
- **Lisensi GPLv3.** Turunan yang disebar wajib tetap terbuka, sehingga tidak ada versi tertutup dari kode ini.

Menemukan celah keamanan? Laporkan melalui jalur privat di [SECURITY.md](SECURITY.md). Ingin membantu memperbaiki? Baca [CONTRIBUTING.md](CONTRIBUTING.md).

## Fitur

| Fitur | Keterangan |
|---|---|
| **Multi-akun terisolasi** | Setiap akun Muse berjalan di profil WebView terpisah; sesi login tidak tercampur antar-akun. |
| **Hero dinamis** | Lima tema lokal, simulasi 24 jam, dan animasi Hemat, Seimbang atau Penuh. |
| **Tampilan & Personalisasi** | Warna pilihan, kode HEX, warna otomatis sesuai Hero, serta tampilan terang, gelap atau mengikuti sistem. |
| **Jaga tetap aktif** | Buka hingga empat ruang pilihan saat aplikasi dimulai. Tidurkan semua melewati ruang yang dijaga, sibuk, menunggu izin atau belum selesai diperiksa. |
| **Stok Konten** | Kelola prompt dalam folder, cari dan gunakan sebagai draf Broadcast. Ekspor dan impor JSON terpisah dari backup profil. |
| **Skill Tim** | Impor JSON mempertahankan perbedaan kapitalisasi dan spasi. Entri identik dilewati. |
| **Statistik tugas** | Grafik tujuh hari, durasi rata-rata dan jumlah tugas selesai atau gagal per akun. |
| **Kuota per akun** | Sisa kuota mingguan, token tambahan, dan waktu reset tampil di kartu akun. Dibaca pasif dari panel Penggunaan akun itu sendiri; gagal terbaca ditampilkan apa adanya, tanpa angka karangan. |
| **Radar status** | Status tiap akun sekali lihat: bekerja, selesai, menunggu persetujuan, tidur, atau belum terbaca. Akun bisa diurutkan menurut sisa kuota. |
| **Mode Pantau** | Beberapa panel akun tampil sekaligus untuk memantau izin yang menunggu dan tugas yang selesai. |
| **Broadcast** | Kirim satu pesan — termasuk lampiran — ke beberapa akun sekaligus, dengan verifikasi tujuan sebelum pengiriman. |
| **Transfer Skill** | Pindahkan skill antar-akun tanpa menyalin manual. |
| **Notifikasi** | Izin yang menunggu, tugas selesai, dan status unduhan. Nama berkas bisa tampil pada notifikasi unduhan. |
| **Persetujuan manual** | Auto Approve tetap mati. Periksa nomor profil dan putuskan satu izin di pusat Persetujuan. Buka Muse untuk kartu yang tidak dikenali. |
| **Backup dan pemulihan** | Ekspor label profil, avatar, Skill, dan pengaturan. Pilih kata sandi untuk mengenkripsi berkas. Sesi login dan cookie tidak disertakan. |
| **Unduhan** | Simpan berkas setelah konfirmasi. Batasnya 20 MiB untuk Blob dan data lokal atau 100 MiB untuk unduhan jaringan. |
| **Cek update** | Periksa versi terbaru di GitHub dari Pengaturan. Pemasangan dilakukan manual. |

## Persyaratan

- Android 9 (API 28) atau lebih baru
- Android System WebView / Chrome versi cukup baru (dibutuhkan untuk profil terpisah)
- Akun Muse yang aktif

## Instalasi

Unduh APK terbaru dari halaman [Releases](https://github.com/yonschpnks/ruang-muse/releases/latest), lalu pasang seperti biasa. Android mungkin meminta izin memasang dari sumber ini — itu normal untuk APK di luar Play Store.

Verifikasi keaslian berkas dengan checksum SHA-256 yang tercantum di setiap rilis:

```sh
sha256sum Ruang-Muse-*.apk
```

## Privasi

Daftar akun, pengaturan, dan riwayat lokal tersimpan di ruang privat aplikasi. WebView terhubung ke Muse dan layanan terkait seperti autentikasi Meta. Unduhan menghubungi penyedia berkas. Tombol **Cek update** menghubungi API GitHub. Berkas hasil ekspor dan unduhan disimpan di luar ruang privat sesuai lokasi tujuan.

Ekspor JSON Stok Konten dan Skill tidak terenkripsi. Simpan berkas di lokasi pribadi. Pemulihan profil tetap mempertahankan Stok Konten lokal.

Backup tanpa kata sandi dapat dibaca siapa pun yang mendapat berkas. Gunakan enkripsi jika memuat data sensitif. Saat **Gabung**, profil dicocokkan dengan ID backup atau email. Profil tanpa email dari dua berkas lama yang berbeda dapat tampil terpisah. Saat **Ganti profil dan pengaturan**, riwayat lokal dihapus dan ruang lama ditutup setelah penyimpanan berhasil. Penghapusan data login lama memerlukan konfirmasi terpisah.

Aplikasi menyimpan data berikut di perangkat.

- Label profil (nama dan email label yang diketik pengguna — bukan kredensial; kata sandi tidak pernah disimpan, login terjadi di halaman muse.ai)
- Pengaturan, tema, pilihan Mode Pantau, Stok Konten, Skill, dan keputusan tautan
- Log harian (maks. 3.000 catatan), statistik sesi dan durasi tugas, keputusan izin dari pusat Persetujuan, dan riwayat hasil Broadcast 30 pengiriman terbaru (waktu, status, jumlah lampiran — **isi pesan tidak disimpan**)
- Cuplikan tugas maks. 110 karakter, hanya bila pengguna mengaktifkan **Pengaturan → Simpan cuplikan tugas** (bawaan: mati)
- Sesi login tiap akun, dikelola Android System WebView di profil masing-masing

Pengaman di manifest: `allowBackup="false"` (data tidak ikut backup Android) dan `usesCleartextTraffic="false"` (HTTP biasa ditolak, wajib HTTPS).

Data lokal tidak dienkripsi tambahan oleh aplikasi. Siapa pun yang memegang perangkat dalam keadaan terbuka dapat membacanya. Riwayat dapat dihapus melalui **Pengaturan → Hapus riwayat aktivitas**.

## Izin Android

Hanya dua izin. Tidak ada izin kontak, lokasi, kamera, mikrofon, atau penyimpanan.

| Izin | Alasan |
|---|---|
| `INTERNET` | Membuka Muse, autentikasi, unduhan dan pemeriksaan versi. |
| `POST_NOTIFICATIONS` | Notifikasi izin, tugas selesai, dan status unduhan. Dapat dimatikan dari pengaturan Android. |

## Cara Build

### Opsi 1 — Android Studio / Gradle

Persyaratan: Android Studio dengan SDK 35, JDK 17, Gradle 8.9, Android Gradle Plugin 8.7.3, AndroidX WebKit 1.12.1.

```sh
gradle :app:assembleDebug
```

### Opsi 2 — Tanpa Gradle (Linux)

Persyaratan: JDK 17 atau 21, Android Platform 35, Build Tools 35.0.0, `curl`, `zip`, `unzip`, `openssl`, `sha256sum`.

```sh
export ANDROID_HOME=/path/ke/android-sdk
bash tools/build.sh
```

Skrip mengunduh AndroidX WebKit dari Google Maven, memverifikasi hash-nya, membuat kunci uji lokal di `.testkeys/`, dan menghasilkan APK di `build/`.

> **Soal kunci penandatangan:** kunci uji dibuat di mesin Anda sendiri dan tidak ada di repo ini. APK dengan kunci berbeda tidak dapat menimpa APK yang ditandatangani kunci lain — itu aturan Android. Jangan bagikan folder `.testkeys/` dan jangan gunakan kunci uji untuk rilis publik.

Untuk memasang aplikasi uji berdampingan dengan aplikasi utama, gunakan `bash tools/build-uji.sh`. Paket uji `id.ruangmuse.hub.uji2` memiliki penyimpanan sendiri. Gunakan `TEST_KEY_DIR` untuk menentukan lokasi kunci uji. Untuk memperbarui aplikasi utama tanpa menghapus instalasi lama, gunakan `tools/build-pribadi.sh` dengan kunci asli melalui `RELEASE_KEYSTORE`, `RELEASE_KEYPASS` (lokasi berkas sandi) dan `RELEASE_ALIAS`.

### Pengujian

Gunakan Node.js, Playwright, Chromium dan JDK 17 atau 21. Variabel `CHROMIUM` dapat menunjuk ke lokasi browser selain `/usr/bin/chromium`.

```sh
bash tools/test.sh
```

Tes perangkat `SessionTest.java` memerlukan emulator kosong. 

## Batasan yang Diketahui

- **Kamera dan mikrofon belum berjalan** di dalam halaman. Lampiran dipilih melalui pemilih berkas Android.
- **Bergantung pada tampilan muse.ai.** Penanda akun, obrolan, dan kartu izin dibaca dari halaman. Jika situs berubah, pemantauan bisa meleset. Bila tujuan tidak dapat dipastikan, pengiriman dikunci dan pengguna diarahkan mengirim manual.
- **Status pengiriman.** Pesan yang terlihat di obrolan belum menjamin bahwa tugas berhasil. Periksa obrolan sebelum mengulang pengiriman yang belum pasti.
- Pemantauan berhenti saat aplikasi di latar belakang atau ditutup.

## Lisensi

Ruang Muse dilisensikan di bawah [GNU General Public License v3.0](LICENSE).

Aset pihak ketiga memiliki lisensi masing-masing di `app/src/main/assets/assets/`: ikon [Lucide](https://lucide.dev) (ISC), font [Inter](https://rsms.me/inter/) (SIL OFL 1.1), dan AndroidX WebKit (Apache-2.0).
