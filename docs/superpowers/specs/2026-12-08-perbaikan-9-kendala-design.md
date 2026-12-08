# Perbaikan 9 Kendala (setelah pindah ke PostgreSQL)

Tanggal: 2026-12-08 · Branch: `sinkron` · Status: menunggu persetujuan pemilik

## Maksud

Hari ini aplikasi pindah dari SQLite ke PostgreSQL. Pemilik memakai aplikasinya dan menemukan 9 kendala: ada yang bug
(sebagian akibat pindah database), ada yang soal kenyamanan. Tujuannya: semua pekerjaan gudang, kasir, dan laporan
bisa jalan lagi tanpa jalan memutar, dan daftar panjang enak dibaca.

Urutan pengerjaan (keputusan pemilik): **bug dulu** (3, 2, 8, 9, 7, 4), baru **tampilan** (1, 5, 6). No. 3 paling
mendesak karena Stok Opname sama sekali tidak bisa dipakai di produksi.

## Bukan tujuan

- Tidak mengubah aturan bisnis (misalnya syarat barang boleh dihapus: stok 0, bukan isi bundle/dus, tidak dibutuhkan pesanan).
- Tidak mengubah aturan perhitungan laporan (tanggal, batal, bersih), hanya bentuk barisnya.
- Tidak membuat semua daftar dibagi di server (lihat Pendekatan).

## Rincian per kendala

### 3. Stok Opname tidak bisa menghitung (bug, akibat pindah database)

Penyebab (sudah direproduksi di salinan data asli): `layanan-opname.detail` memakai
`ORDER BY (lokasi IS NULL), lokasi, b.kode`. `lokasi` adalah nama kolom hasil (alias); PostgreSQL tidak mengizinkan
alias dipakai di dalam ekspresi ORDER BY, sehingga membuka sesi opname mana pun → "Terjadi kesalahan di server".
Perbaikan: urutkan memakai ekspresi aslinya (subkueri kode lokasi), bukan alias. Sudah dicek: tidak ada kueri lain
dengan pola yang sama. Wajib ada tes yang membuka detail sesi opname (tes yang ada tidak menyentuh jalur ini).

### 2. Hapus / Nonaktif Master Barang "tidak berjalan"

Hasil penelusuran: aksi massal berjalan, tetapi
- pesan hasil ("berhasil" / "Tidak ada yang dihapus. X: stoknya masih -1 …") dipasang di `#info-stok` di atas tabel,
  sedangkan bilah tombol massal menempel di atas layar saat digulir → pesannya muncul di luar layar;
- barang yang dinonaktifkan tetap tampil (pudar), jadi terlihat gagal;
- Hapus ditolak untuk stok ≠ 0, dan menolkan stok butuh Stok Opname yang rusak (no. 3).

Perbaikan:
- Pesan hasil aksi massal ditampilkan **di dalam bilah massal yang menempel** (selalu terlihat).
- **Barang nonaktif disembunyikan** dari daftar Stok Barang (keputusan pemilik). Saringan baru **"Nonaktif"** di
  pilihan saring menampilkan hanya barang nonaktif (untuk diaktifkan lagi).
- No. 3 diperbaiki, sehingga stok bisa dinolkan lalu barang dihapus.

### 4. Duplikat Master Barang terlihat kosong

Hasil penelusuran: kategori, satuan, harga jual, HPP, stok minimum, jenis/isi bundle, dus ikut tersalin. Yang
sengaja dikosongkan: Nama Barang (SKU), Kode Item, Barcode (tidak boleh kembar).

Perbaikan (keputusan pemilik): **SKU, Kode Item, dan Barcode diisi dari barang asal** supaya tinggal diubah sedikit.
Ketiganya tetap tidak boleh kembar (aturan lama), jadi Simpan ditolak dengan pesan yang sudah ada sampai ketiganya
diubah (Barcode boleh juga dikosongkan).

### 8. Excel "Penjualan per Toko": nama barang menyatu dengan Qty

Sekarang kolom Barang = `string_agg(sku || ' x' || jumlah)` per pesanan. Perbaikan: rincian jadi **satu baris per
barang** dengan kolom **Barang** dan **Qty** terpisah. Kolom pesanan (No. pesanan, Tanggal, Marketplace, Toko,
Status, Tanda) diulang di tiap baris; **Total pesanan hanya di baris pertama** tiap pesanan (baris berikutnya kosong)
supaya jumlah kolom Total di Excel tidak dobel. Berlaku di layar, PDF/gambar, dan Excel (sumber datanya satu).
Pesanan tanpa item tetap muncul satu baris dengan Barang kosong.

### 9. "Penjualan per Perusahaan" tanpa rincian

Sekarang satu baris per perusahaan (pesanan, omzet). Perbaikan (keputusan pemilik: **pecahan per toko**): tiap
perusahaan diikuti baris-baris tokonya (jumlah pesanan & omzet per toko), dengan aturan bersih yang sama. Bentuk:
rekap per perusahaan tetap, rincian = baris per toko dengan kolom Perusahaan, Toko, Pesanan, Omzet, diurutkan per
perusahaan lalu omzet. Toko tanpa perusahaan tetap tercatat di bawah "-".

### 7. Struk kasir tidak tegak / tidak di tengah

Pemilik memakai **printer thermal kasir**. Sekarang `@page { size: 58mm auto }` dan `body { width: 52mm }` → di kertas
80 mm (atau saat pratinjau) struk menempel di kiri. Perbaikan: halaman cetak tegak (portrait) mengikuti lebar kertas,
isi struk selebar kertas maksimal ±72 mm dan **di tengah** (rata tengah horizontal). Cocok untuk 58 mm dan 80 mm tanpa
pengaturan.

### 1. Paginasi semua daftar panjang + jumlah baris bisa diketik

Bilah paginasi bersama (satu komponen di `public/js`, dipakai semua halaman):

```
‹ Sebelumnya   [ 50 ] baris per halaman   Berikutnya ›
               Halaman 2 dari 31 · 1.523 data
```

- Kotak di tengah bisa diisi angka (1–500, keputusan Claude), Enter / keluar kotak → halaman 1 dimuat ulang.
- Angka diingat **per halaman** di browser (localStorage); bawaan 50.
- Bilah hanya tampil bila datanya lebih dari 1 halaman atau kotak sudah diubah (keputusan Claude).

**Dibagi di server** (pola yang sudah ada: `{ total, halaman, perHalaman, baris }`, `LIMIT ? OFFSET ?`):
Pesanan dan Video (sudah; tambah parameter `perHalaman`), **Stok Barang**, **Riwayat Keluar-Masuk**, **Kas**,
**Riwayat Penjualan** kasir, **Riwayat Perubahan** (sudah; tambah `perHalaman`).
- Stok Barang: saringan (kurang/menipis/minus/bundle/HPP kosong/nonaktif/kategori) pindah ke server bersama
  pembagian halaman; kartu ringkasan tetap dihitung dari semua barang. Pilih-semua di halaman tetap per halaman.
- Kas: ringkasan masuk/keluar tetap atas seluruh saringan, bukan hanya halaman tampil.

**Dibagi di layar** untuk daftar lain yang bisa >50 baris (mutasi di halaman lain, laporan rincian di layar, PO,
barang masuk, pengeluaran, pelanggan, dll.). Batas tetap 500 baris di server diganti batas lebih besar (5.000) bila
daftar itu dibagi di layar. Daftar di dialog kecil (mis. kartu stok di detail barang) tidak diubah.

### 5. Kotak pencarian terlalu lebar

Kotak cari dibatasi **maks. ±280 px** lewat satu aturan CSS bersama (kotak cari utama tiap halaman), tidak memenuhi
baris. Di layar sempit tetap penuh selebar layar.

### 6. Pengamanan saat input transaksi

Form transaksi yang punya isian belum disimpan: kasir (keranjang berisi), Stok Masuk/Keluar, Barang Masuk, Stok
Opname (hasil hitung belum disimpan), PO, Pengajuan, Pengeluaran, Transfer stok, Retur. Saat ada isian berubah dan
pengguna mengklik menu lain / pindah alamat `#/…` → konfirmasi **"Ada isian yang belum disimpan. Tinggalkan halaman
ini?"**; Batal = tetap di halaman. Menutup / memuat ulang tab → peringatan bawaan browser (`beforeunload`). Tanda
"ada perubahan" hilang setelah simpan berhasil. Satu mekanisme bersama di router (`inti.js`), halaman cukup
menandai form-nya.

## Pendekatan (paginasi)

- **A. Dibagi di layar saja**: cepat, tapi batas 500 tetap dan daftar besar tetap berat dimuat.
- **B. Dibagi di server untuk semua tabel**: paling ringan, tapi mengubah puluhan daftar di server; risiko besar.
- **C. Campuran** ← **dipilih pemilik**: bilah sama di mana-mana; daftar yang bisa sangat besar dibagi di server,
  sisanya di layar. Alasan: 7.800 pesanan & 2.500 barang terus bertambah, daftar kecil tidak perlu dibongkar.

## Batasan

- PostgreSQL saja (sudah produksi). Aturan proyek: semua kueri lewat `db.prepare`, kunci baris/urutan kunci tetap,
  `test/await-lengkap.test.js` harus hijau, tes dijalankan pada kontainer uji (`pantau-uji-pg`).
- Tidak menulis ke database produksi saat menguji; reproduksi memakai database `pantau_repro` (salinan data asli).
- Semua teks layar Bahasa Indonesia, gaya yang sudah ada.
- Setelah selesai: bangun ulang image Docker produksi (`docker compose up -d --build app`); data tidak tersentuh.

## Diserahkan ke pembangun

- Nama komponen paginasi dan cara halaman memakainya.
- Daftar persis halaman "dibagi di layar" dan form "dijaga" (pakai daftar di atas sebagai minimum).
- Bentuk SQL pengganti ORDER BY opname, dan SQL per-barang untuk laporan per toko.
