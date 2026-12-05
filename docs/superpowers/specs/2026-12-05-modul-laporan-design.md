# Rancangan: Modul Laporan (17 laporan, 4 sub-menu)

Tanggal: 5 Desember 2026 · Merevisi `2026-12-05-halaman-laporan-design.md` (branch `fitur/laporan`, belum digabung)
Sumber: dokumen pemilik "Struktur Modul Laporan Sistem".

## 1. Maksud
Menyusun laporan sesuai struktur pemilik — Inventaris & Gudang, Pembelian, Penjualan Marketplace, Penjualan Offline —
di atas halaman Laporan yang sudah dibangun (bentuk data seragam, Excel / PDF / gambar, izin per menu asal, HPP
tersembunyi). Pemakai tetap: admin harian, pemilik mingguan / bulanan.

## 2. Keputusan pemilik
| # | Keputusan |
|---|---|
| M1 | Dikerjakan sekarang **17 laporan** (tabel §4). Ditunda: **Retur Penjualan Offline** (kasir belum punya fitur retur), **Analisis Perputaran & Umur Stok** (angka perkiraan). |
| M2 | **Per Pelanggan hanya untuk penjualan offline (kasir)**. Nama dikelompokkan tanpa beda huruf besar/kecil dan spasi berlebih; tanpa nama → "Tanpa nama". |
| M3 | Cara A: menu **Laporan** jadi grup dengan **4 sub-menu**; tiap sub-menu = halaman laporan dengan tab untuk laporan kelompok itu. |
| M4 | "Per gudang" = per perusahaan + rak (aplikasi tidak punya gudang). "Gagal kirim" = paket sisa yang di-scan kembali; keterangan batasan ditulis di laporan. |
| M5 | Semua keputusan halaman Laporan sebelumnya tetap: periode cepat + rentang, ringkasan dari semua data, rincian layar 500 / Excel 20.000, marketplace menurut tanggal pesanan, batal & belum dibayar dipisah dari nilai bersih, Excel mengikuti perusahaan yang dibuka. |

## 3. Menu
```
Laporan ▾
  Inventaris             #/laporan?kelompok=inventaris
  Pembelian              #/laporan?kelompok=pembelian
  Penjualan Marketplace  #/laporan?kelompok=marketplace
  Penjualan Offline      #/laporan?kelompok=offline
```
Sub-menu tampil bila akun boleh `laporan` dan minimal satu tab kelompoknya. Izin per laporan = izin menu asal (§4).

## 4. Daftar laporan
Kolom "Periode": ya = mengikuti pilihan periode; snapshot = keadaan saat ini (pilihan periode disembunyikan).

| Kelompok | Kunci | Judul | Izin | Periode | Ringkasan | Rekap / rincian |
|---|---|---|---|---|---|---|
| Inventaris | `posisi-stok` | Posisi Stok | `stok` | snapshot | jenis barang, total pcs, nilai stok* | rincian per barang: barang, perusahaan, rak utama (+ lain), stok, HPP*, nilai* |
| Inventaris | `stok-menipis` | Stok Menipis | `stok` | snapshot | jumlah barang menipis | barang aktif dengan stok ≤ stok minimum (> 0): barang, stok, minimum, kurang |
| Inventaris | `mutasi` (= `stok` lama) | Kartu Stok & Mutasi | `mutasi` | ya | seperti sekarang | seperti sekarang (rekap per jenis, termasuk transfer antarperusahaan) |
| Inventaris | `opname` | Riwayat & Selisih Opname | `opname` | ya (`opname.tanggal`) | dokumen selesai, barang selisih, selisih pcs (+/−) | per dokumen: nomor, tanggal, barang dihitung, selisih +, selisih − |
| Pembelian | `beli-barang` | Pembelian per Barang | `purchase-order` | ya | PO, pcs dipesan, nilai dipesan | per barang: pcs dipesan, pcs datang, nilai dipesan |
| Pembelian | `beli-pemasok` | Pembelian per Pemasok | `purchase-order` | ya | sama | per pemasok: PO, nilai dipesan, nilai datang |
| Pembelian | `beli-perusahaan` | Pembelian per Perusahaan | `purchase-order` | ya | sama | per perusahaan: PO, nilai dipesan, nilai datang |
| Pembelian | `po` | Status PO & Penerimaan | `purchase-order` | ya | seperti sekarang | per PO seperti sekarang + kolom Penerimaan (jumlah kiriman, tanggal terakhir) |
| Marketplace | `mp-barang` | Penjualan per Barang | `pesanan` | ya | pesanan bersih, pcs, omzet | per SKU: pcs, omzet (pesanan bersih saja) |
| Marketplace | `marketplace` | Penjualan per Toko | `pesanan` | ya | seperti sekarang | rekap per marketplace & toko + rincian per pesanan (seperti sekarang) |
| Marketplace | `mp-perusahaan` | Penjualan per Perusahaan | `pesanan` | ya | pesanan bersih, omzet | per perusahaan pemilik toko |
| Marketplace | `mp-batal` | Pesanan Batal & Gagal Kirim | `pesanan` | ya | batal marketplace, paket sisa (gagal kirim), nilai | rincian: no. pesanan, tanggal, toko, jenis (Dibatalkan marketplace / Paket sisa), alasan, total |
| Marketplace | `mp-retur` | Retur Marketplace | `retur` | ya (`retur_sejak`) | retur, diterima kembali (baik / rijek), refund tanpa barang, belum kembali | rincian: no. pesanan, toko, total, mulai retur, diterima, kondisi |
| Offline | `pos-barang` | Penjualan per Barang | `kasir-laporan` | ya | pcs, omzet, laba kotor* | per barang: pcs, omzet, HPP* |
| Offline | `pos-pelanggan` | Penjualan per Pelanggan | `kasir-laporan` | ya | pelanggan, transaksi, omzet | per nama (M2): transaksi, pcs, omzet, terakhir belanja |
| Offline | `kasir` | Penjualan per Kasir & Shift | `kasir-laporan` | ya | seperti sekarang | rekap per giliran jaga: kasir, toko, buka, tutup, transaksi, total, selisih laci + rincian per faktur |
| Offline | `pos-kategori` | Penjualan per Kategori | `kasir-laporan` | ya | kategori, omzet | per kategori barang (kosong → "Tanpa kategori"): pcs, omzet, HPP* |

\* hanya untuk akun yang boleh melihat HPP. Penjualan offline yang dibatalkan tidak dihitung. Marketplace "bersih" =
bukan batal dan bukan belum dibayar (aturan halaman Laporan).

## 5. Pendekatan
| | Cara | Keputusan |
|---|---|---|
| A | Grup menu + 4 sub-menu, tab per kelompok, modul laporan yang ada ditambah fungsi per laporan | **Dipilih** |
| B | 16–17 sub-menu satu per satu | Ditolak: menu samping terlalu panjang |
| C | Satu halaman, dua tingkat tab | Ditolak: dua klik, tab penuh di HP |

## 6. Keputusan Claude (bisa dikoreksi)
- Kunci laporan lama tetap (`po`, `kasir`, `stok` → diganti nama tampilan; `stok` menjadi `mutasi`), agar tautan Excel lama tidak berubah arti.
- Laporan snapshot tetap bisa diekspor; periode di judulnya ditulis "per <tanggal dibuat>".
- Omzet marketplace per barang = `order_items.harga × jumlah` bila harga ada; bila kosong, total pesanan dibagi rata ke itemnya tidak dilakukan — barang tanpa harga dihitung pcs saja (ditulis di laporan).
- Izin Riwayat Opname = `opname`, Retur Marketplace = `retur`; migrasi izin `laporan` sebelumnya diperluas ke peran yang punya `stok`, `opname`, `retur`.

### Keputusan dari pemeriksaan rancangan
- **Batal & Gagal Kirim:** satu baris per pesanan. Jenis "Paket sisa (gagal kirim)" bila `batal_gudang_pada` terisi,
  selain itu "Dibatalkan marketplace" (`mp_batal`, status `batal`). Pesanan yang dibatalkan setelah dibawa kurir
  berstatus retur → masuk laporan Retur, tidak di sini. Aturan "bersih" tidak berubah: status `batal` sudah memuat
  paket sisa (`src/status.js`).
- **Retur Marketplace:** pesanan berstatus `retur`, periode menurut **tanggal mulai retur** (`retur_sejak`). Ringkasan:
  retur, sudah diterima kembali (`retur_diterima_pada`; baik / rijek), refund tanpa barang (`retur_tanpa_barang`),
  belum kembali (sisanya). `desty_retur` tidak dibaca.
- **Opname:** hanya dokumen **selesai**; barang yang tidak dihitung dianggap tanpa selisih; **nilai selisih tidak
  ditampilkan** (HPP saat opname tidak tersimpan, HPP sekarang akan menyesatkan) — selisih dalam pcs saja.
- **Pembelian per Barang / Pemasok / Perusahaan:** nilai = harga × jumlah di PO (**sebelum PPN tambahan**, label
  "Nilai barang"); PO dipilih menurut tanggal PO, barang datang kapan pun (sama dengan Status PO). Status PO tetap
  memakai total dengan PPN.
- **Marketplace per Barang:** per SKU **seperti tercatat di pesanan** (SKU gabungan "A+B" tetap satu baris);
  ditulis di laporan.

## 7. Diserahkan ke pembangun
SQL tiap laporan, urutan baris (nilai terbesar dulu untuk rekap, terbaru dulu untuk rincian), dan uji per laporan:
angka ringkasan = jumlah rekap, HPP tersembunyi, lingkup perusahaan, pengelompokan nama pelanggan, aturan bersih
marketplace, snapshot tanpa periode.
