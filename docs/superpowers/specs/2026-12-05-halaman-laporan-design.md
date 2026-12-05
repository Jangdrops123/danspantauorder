# Rancangan: Halaman Laporan (Pembelian PO, Penjualan Kasir, Stok Masuk & Keluar, Penjualan Marketplace)

Tanggal: 5 Desember 2026 · Versi aplikasi: 3.2.0 (lokal)

## 1. Maksud
Laporan yang sekarang tersebar (Laporan Kasir, Riwayat Keluar-Masuk, Laba Penjualan, Pantauan PO) dikumpulkan di
**satu halaman Laporan** yang bisa **diekspor ke Excel** dan **dijadikan PDF / gambar**. Pemakai:
**admin setiap hari** (mengecek rincian) dan **pemilik setiap minggu / bulan** (membaca ringkasan).

## 2. Keputusan pemilik
| # | Keputusan |
|---|---|
| K1 | Empat laporan di satu halaman: Pembelian PO, Penjualan Kasir, Stok Masuk & Keluar, Penjualan Marketplace. |
| K2 | Periode: Hari ini, Minggu ini (Senin–Minggu), Bulan ini, atau rentang tanggal bebas. |
| K3 | Tiap laporan: ringkasan di atas, rincian per transaksi di bawah. |
| K4 | Ekspor Excel (lembar "Ringkasan" + "Rincian"), PDF (jendela cetak), dan gambar PNG (cara faktur PO). |
| K5 | Penjualan marketplace dihitung menurut **tanggal pesanan masuk**; pesanan batal / retur tetap tampil dengan tanda. |
| K6 | Cara A: satu modul laporan di server dengan bentuk data seragam; satu tampilan umum di browser. |
| K7 | Marketplace: **batal** = dibatalkan di marketplace (`mp_batal`) atau paket sisa di-scan balik (`status = 'batal'`); tidak masuk nilai bersih. **Belum dibayar** (`mp_belum_bayar`) dihitung terpisah dan tidak masuk nilai. |
| K8 | Dibuang (ponytail ultra, disetujui): rekap per pemasok (PO) dan per toko (Kasir), jumlah PO susulan di ringkasan, menyimpan pilihan laporan di alamat halaman. |

## 3. Sasaran / bukan sasaran / anti-sasaran
**Sasaran:** satu tempat untuk melihat dan mengirim laporan harian, mingguan, bulanan; angka di layar, Excel, PDF,
dan gambar selalu sama.

**Bukan sasaran:** mengganti menu laporan yang sudah ada (tetap ada); grafik; laporan laba-rugi (tetap di Laporan
Keuangan); laporan terjadwal / dikirim otomatis.

**Anti-sasaran:** HPP / modal / laba terlihat oleh akun yang tidak boleh melihat HPP (di layar maupun Excel /
PDF); akun melihat laporan dari menu yang tidak boleh ia buka; data perusahaan lain ikut terhitung saat satu
perusahaan dibuka; angka ringkasan berbeda dari jumlah rinciannya.

## 4. Keadaan sekarang (sumber data)
- **PO:** tabel `po` (`tanggal`, `dipesan_pada`, `status`, `induk_id`, `perusahaan_id`), `po_item`; `po.detail` /
  `po.daftar` (`src/layanan-po.js`) menghitung dipesan, diterima, nilai (dengan PPN).
- **Kasir:** `pos.daftarJual(db, { dari, sampai, lingkup, denganHpp })` (`src/layanan-pos.js:204`), tanggal = `substr(j.waktu,1,10)`;
  ringkasan seperti `GET /pos/laporan` (`src/rute-pos.js:65`): transaksi, batal, nilai, qty, tunai, transfer, hpp.
- **Stok:** `stok.semuaMutasi(db, { dari, sampai, perusahaan })` (`src/layanan-stok.js:460`), `mutasi_stok.jenis`
  + `NAMA_MUTASI` di `public/js/hal-stok.js`.
- **Marketplace:** tabel `orders` (`waktu_pesanan` dari file / Desty, `marketplace`, `toko_id`, `total`, `status`,
  `mp_batal`, `mp_retur`), `order_items`.
- Tanggal: `syaratTanggal(kolom, dari, sampai, syarat, nilai)` (`src/waktu.js`). Lingkup perusahaan:
  `sqlLingkup` / `syaratLingkup` (`src/layanan-perusahaan.js`). Excel: SheetJS + `kirimExcel` (pola `src/rute-stok.js`).
- Cetak / gambar: `htmlDokumen`, `cetakDokumen`, `kirimGambarDokumen` (`public/js/gudang-bersama.js`).

## 5. Rancangan
### 5.1 Bentuk data seragam
Modul baru `src/layanan-laporan.js`: `laporan(db, jenis, { dari, sampai, perusahaan, denganHpp })` →
```
{ jenis, judul, periode: { dari, sampai },
  ringkasan: [{ label, nilai, format: 'angka'|'rupiah'|'teks' }],
  kelompok?: { judul, kolom: [...], baris: [[...]] },   // rekap per toko / per jenis / per pemasok
  kolom: [{ kunci, judul, format }], baris: [{...}], total_baris, terpotong }
```
`baris` di layar maks 500 (terbaru dulu) dengan `terpotong: true` bila lebih; Excel memuat semua (batas 20.000).

### 5.2 Isi tiap laporan
| Laporan | Tanggal yang dipakai | Ringkasan | Rekap | Rincian (kolom) |
|---|---|---|---|---|
| Pembelian PO | `po.tanggal` (PO non-draf) | PO terbit, nilai dipesan, nilai sudah datang, PO masih menunggu (status dan datang = keadaan saat laporan dibuat; tanggal cetak ditulis) | — | Nomor, Tanggal, Pemasok, Induk (bila susulan), Status, Dipesan (pcs), Datang (pcs), Nilai |
| Penjualan Kasir | `pos_jual.waktu` | Transaksi, dibatalkan, total penjualan, tunai, transfer, qty; HPP + laba kotor bila boleh | — | Nomor, Waktu, Toko, Kasir, Pelanggan, Qty, Total, Cara bayar, Status (batal), HPP* |
| Stok Masuk & Keluar | `mutasi_stok.pada` | Perubahan stok bersih (pcs) | per jenis mutasi: perubahan bersih (pcs); pembatalan tampil sebagai jenisnya sendiri, tidak menggelembungkan total | Waktu, Barang, Jenis, Jumlah, Catatan, Oleh |
| Penjualan Marketplace | `orders.waktu_pesanan` (kosong → `dibuat`) | Pesanan, nilai bersih (tanpa batal dan belum dibayar), batal, belum dibayar, retur | per marketplace dan per toko: pesanan, nilai bersih | No. pesanan, Tanggal, Marketplace, Toko, Barang (SKU × jumlah), Total, Status, Tanda batal/retur |

\* hanya untuk akun yang boleh melihat HPP (`bolehModal`), di semua keluaran.

### 5.3 Halaman `#/laporan`
- Menu baru **Laporan** (tingkat atas, di bawah Keuangan). Kunci izin `laporan`; tab tiap laporan tampil hanya bila
  akun juga punya izin menu asalnya: `purchase-order`, `kasir-laporan`, `mutasi`, `pesanan`. Peran yang sudah punya
  salah satu izin itu otomatis mendapat `laporan` (sekali, seperti migrasi `stok-masuk`).
- Tab laporan, pilihan periode (Hari ini · Minggu ini · Bulan ini · Rentang), tombol **Excel**, **PDF**, **Gambar**.
- Ringkasan sebagai kotak angka (`.kisi .angka`), rekap dan rincian sebagai tabel (kartu di HP otomatis).

### 5.4 Ekspor
- `GET /laporan/:jenis` (JSON) dan `GET /laporan/:jenis/excel` dari fungsi yang sama; Excel: lembar "Ringkasan"
  (judul, perusahaan, periode, angka ringkasan, rekap) dan "Rincian" (semua baris).
- PDF: `cetakDokumen` berisi judul + periode + ringkasan + rekap + rincian. Gambar: `kirimGambarDokumen`
  (rincian panjang otomatis diperkecil; terlalu panjang → pesan "pakai PDF"). Nama berkas
  `Laporan-<jenis>-<dari>_<sampai>.<ext>`.

## 6. Pendekatan
| | Cara | Keputusan |
|---|---|---|
| A | Satu modul laporan di server, bentuk seragam, satu tampilan umum, Excel dari server | **Dipilih pemilik** |
| B | Endpoint lama + tampilan / Excel di browser | Ditolak: bentuk data berbeda-beda, tanggal marketplace beda, Excel di browser butuh pustaka baru |
| C | Halaman terpisah per laporan | Ditolak: pemilik ingin satu halaman |

## 7. Keputusan Claude (bisa dikoreksi)
- Minggu = Senin–Minggu; "Bulan ini" = tanggal 1 sampai hari ini.
- PO draf dan PO batal tidak dihitung di ringkasan; PO batal tampil di rincian dengan statusnya.
- Penjualan kasir yang dibatalkan tidak masuk total, tampil di rincian bertanda "batal".
- Pesanan marketplace batal / retur tampil di rincian; "nilai bersih" = nilai tanpa pesanan batal (retur tetap
  dihitung karena baru diketahui belakangan).
- Rincian di layar maks 500 baris; Excel semua. Ringkasan selalu dihitung dari semua data periode (cocok dengan Excel).
- Menu laporan lama tetap ada.

## 8. Diserahkan ke pembangun
Susunan SQL tiap laporan, format tanggal `waktu_pesanan` (dicek terhadap data: bila tidak berbentuk `YYYY-MM-DD…`
dirapikan lewat fungsi yang sama dengan impor order), gaya tampilan, dan uji untuk: angka ringkasan = jumlah rincian,
HPP tersembunyi tanpa izin (JSON dan Excel), lingkup perusahaan, batas periode (hari pertama / terakhir ikut).
