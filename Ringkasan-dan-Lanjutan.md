# Ringkasan Pekerjaan & Cara Melanjutkan — Dans Pantau Order

Terakhir diperbarui: Jumat, 27 November 2026, malam

---

## A. Yang sudah dikerjakan

### 24 Nov — Akses ke server
- Kunci SSH dibuat di komputer ini: `C:\Users\dansc\.ssh\id_ed25519_dans` (kunci rahasia tidak pernah ditampilkan atau dikirim).
- Kunci publik didaftarkan Pak Wildan di Hostinger dengan nama "Claude Wildan".
- Nama pendek `vps-dans` disimpan di `C:\Users\dansc\.ssh\config`.
- Uji sambungan berhasil: server srv2194137, jam WIB, 2 wadah menyala.

### 27 Nov — Mempelajari sistem (hanya membaca)
- Versi terpasang **3.1.5**. Kodenya rapi: tidak ada file di atas 2.000 baris, tidak ada file `.bak`.
- Sambungan Desty di kode **hanya membaca** (pesanan, retur, produk).
- Ditemukan beberapa hal yang **berbeda dari pengantar Muezzacorp**:
  1. Server ini sudah **aplikasi utama** (bukan salinan uji), sudah boleh keluar ke internet, dan HTTPS sudah aktif.
  2. **Belum ada cadangan otomatis.**
  3. Di server **tidak ada Git, CHANGELOG.txt, maupun file pengujian**. Kode aslinya dipegang Muezzacorp.
  4. Database punya 3 perusahaan (pengantar menyebut 2).
- Contoh pesan pertanyaan untuk Muezzacorp sudah dibuat (lihat bagian D).

### 27 Nov — Reset data kegiatan (atas perintah Pak Wildan)
- Rencana tertulis: [Rencana-Reset-Database.md](Rencana-Reset-Database.md).
- Keputusan Pak Wildan: stok jadi 0 ✔, nomor dokumen mulai dari 1 ✔, riwayat disimpan ✔, Desty tetap mati ✔, dikerjakan saat itu juga ✔, Muezzacorp sudah dikabari ✔.
- Dikerjakan pukul 23:12–23:14 WIB. Aplikasi mati ±2 menit.
- Hasil: 13 baris uji coba terhapus (kasir, kas, log scan, mutasi stok, nomor dokumen). Database sehat. Aplikasi menyala lagi dengan status "healthy".
- **Cadangan sebelum reset:**
  - `/root/arsip/dans-pantau-order/sebelum-reset-20261127-2312/pantau-order.db`
  - `/root/arsip/dans-pantau-order/sebelum-reset-20261127-2312.tgz`
- Sudah dicocokkan dengan dokumen Muezzacorp "Rekomendasi Mulai dari Nol" (25 Nov): **sesuai**. Satu-satunya beda adalah riwayat yang disimpan (keputusan Pak Wildan).

## B. Keadaan aplikasi sekarang

| Bagian | Isi |
|---|---|
| Perusahaan | 3 (aktif semua) |
| Pengguna | 4 (dokumen Muezzacorp menyebut 7 — perlu dicek) |
| Toko / toko Desty | 16 / 15 |
| Barang | 2.212, **semuanya di perusahaan nomor 2**, tidak ada kode ganda |
| Barang yang sudah ada modal (HPP) | 1.338 — **874 belum** |
| Stok | **semua 0** |
| Karyawan / pemasok / rak / akun kas | 23 / 1 / 3 / 1 |
| Pesanan, PO, kasir, kas, absensi, gaji | kosong |
| Tarik Desty | **mati** |

## C. Yang masih perlu dikerjakan (urut prioritas)

1. **Pak Wildan coba masuk ke aplikasi** dan pastikan barang, karyawan, dan toko terlihat, sedangkan pesanan kosong. *(Belum dikonfirmasi.)*
2. **Isi modal (HPP) untuk 874 barang** yang belum ada modalnya.
3. **Isi stok awal** lewat Stok Opname atau unggah Excel.
4. Cek apakah **perusahaan lain** juga perlu daftar barang (sekarang hanya perusahaan nomor 2 yang punya barang).
5. Setelah nomor 2 dan 3 selesai, **nyalakan tarik Desty** di Admin > Sambungan Desty. Pesanan 14 hari terakhir akan ikut masuk.
6. **Cadangan otomatis harian** — dibicarakan dengan Muezzacorp siapa yang memasang.
7. Minta Muezzacorp mengirim **kode asli (Git) + CHANGELOG + pengantar terbaru**.
8. Bagi tugas daftar pembaruan (nomor 1, 2a, 2b, 2c, 7, 8, 9, 10): mana yang dikerjakan Muezzacorp, mana yang dikerjakan Claude.
9. Simpan pengantar Muezzacorp sebagai aturan proyek (CLAUDE.md) di folder ini — sebaiknya setelah Muezzacorp mengirim versi terbaru.

Catatan teknis untuk Muezzacorp: saat dihentikan, wadah aplikasi tidak merespons perintah berhenti sehingga dihentikan paksa (kode 137). Tidak merusak data, tetapi sebaiknya diperbaiki.

## D. Pertanyaan untuk Muezzacorp (kalau belum dikirim)

1. Apakah pemindahan ke server baru sudah dinyatakan selesai? Mohon kirim pengantar terbaru.
2. Siapa yang memasang cadangan otomatis harian?
3. Mohon kirim kode asli (Git), CHANGELOG, dan pengujiannya.
4. Perusahaan ketiga itu apa?
5. Kenapa akun pengguna sekarang 4, padahal di dokumen 25 Nov tertulis 7?
6. Pembagian tugas daftar pembaruan.

---

## E. Cara memulai kembali besok

1. Buka aplikasi Claude, masuk ke tab **Code**, dan pilih folder **Project Cloude** yang sama.
2. Ketik:

   > Baca Ringkasan-dan-Lanjutan.md lalu lanjutkan dari bagian C.

3. Kalau sudah ada balasan dari Muezzacorp, tempelkan sekalian.

Aturan yang tetap berlaku: Claude **hanya melihat** di server, kecuali Pak Wildan memberi perintah jelas. Setiap perubahan didahului cadangan.
