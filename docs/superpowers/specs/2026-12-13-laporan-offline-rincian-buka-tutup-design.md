# Laporan Penjualan Offline: rincian buka-tutup + ekspor lengkap

Disetujui pemilik 13 Des 2026 ("Ya, sesuai"; tab Barang/Kategori: "Usulan Anda").

## Tujuan
Pemilik menelusuri pelanggan → nota → barang langsung di tabel, tanpa tab atau dropdown baru, dan berkas yang
dikirim (Excel, PDF, PNG) selalu memuat rincian barang yang sama dengan layar.

Bukan tujuan: baris buka-tutup di tab Penjualan per Barang dan per Kategori (layar tetap rekap); `tsc` / build
(proyek JavaScript biasa, cek = `node --check` + tes). Gagal bila: ekspor berbeda dari layar, rincian terpotong
paginasi layar, atau harus membuka baris satu per satu sebelum ekspor.

## Pendekatan
Dipilih: **rincian ikut dikirim bersama laporan** — server menyertakan nota + barang (hanya nota sah, sesuai filter)
dalam jawaban laporan offline; layar, PDF, PNG, dan Excel memakai data yang sama; buka-tutup instan.
Ditolak: ambil rincian saat baris dibuka (jeda tiap klik, dua jalur data harus dijaga sama, "Buka Semua" lambat).
Batas: 5.000 baris barang di layar/PDF/PNG, 20.000 di Excel; lewat batas → keterangan "perkecil periodenya".

## Rancangan
- **Tab Detail Penjualan dihapus** (layar dan server). Nama berkas `[Judul_Tab]_[Dari]_sd_[Sampai]` tetap.
- **Penjualan per Pelanggan:** nama pelanggan bisa diklik → daftar nota (No. Dokumen, Waktu, Kasir · Metode Bayar,
  Total); tiap nota bisa diklik → barang satu baris per barang: Nama Barang | Qty | Harga Satuan | Subtotal
  (+ HPP | Laba Kotor bila akun boleh melihat modal). Nota mengikuti kelompok pelanggan yang sama dengan rekap
  (terdaftar per id; nama bebas tanpa beda huruf/spasi; kosong = "Tanpa nama").
- **Penjualan per Kasir & Shift:** nomor nota sah bisa dibuka → barang (kolom sama). Rekap shift tidak berubah.
- Tombol kecil **Buka Semua / Tutup Semua** di atas tabel rincian, hanya di dua tab itu.
- **PDF dan Gambar** keduanya membuka pratinjau cetak (`cetakDokumen`, sudah ada) dengan kop, ringkasan, dan tabel
  yang semua rinciannya terbuka; Gambar diunduh dari pratinjau (Simpan Gambar PNG).
- **Excel keempat tab:** lembar ketiga **Rincian Barang**: `Pelanggan, No_Dokumen, Waktu, Nama_Barang, Qty,
  Harga_Satuan, Subtotal, HPP, Laba_Kotor` (dua terakhir hanya bila boleh lihat modal); semua nominal angka.
- Gaya mengikuti `gaya.css` (gelap, ringkas). Berkas tetap di bawah ±600 baris.

## Diserahkan ke pembangun
Bentuk data rincian di jawaban server, cara menandai baris terbuka, ikon ▸/▾, urutan nota (terbaru dulu).
