# Rancangan: Filter Laporan + Halaman Pelanggan Kasir

Tanggal: 5 Desember 2026 · Melanjutkan `2026-12-05-modul-laporan-design.md` (branch `fitur/laporan`, belum digabung)

## 1. Maksud
Pemilik ingin melihat laporan penjualan / pembelian **per toko, per perusahaan, per pelanggan, per pemasok** dan
periode tanggal. Nama pelanggan kasir yang selama ini diketik bebas membuat "Budi" dan "Pak Budi" terpisah, jadi
kasir butuh **daftar pelanggan yang mudah dicari**, bukan diketik.

## 2. Keputusan pemilik
| # | Keputusan |
|---|---|
| F1 | Filter: Penjualan Marketplace → **Toko**; Penjualan Offline → **Toko + Pelanggan**; Pembelian → **Pemasok**; Perusahaan → pemilih perusahaan di atas layar (sudah ada); periode tetap. |
| F2 | Halaman **Kasir › Pelanggan**: cari (nama / HP), jumlah transaksi, total belanja, terakhir belanja; tambah / ubah; nama wajib, HP tidak boleh kembar, catatan; nonaktif, tidak dihapus. Satu daftar untuk semua toko & perusahaan. |
| F3 | **Kasir boleh menambah pelanggan** langsung dari layar kasir (tombol "+ Pelanggan baru"). Pelanggan boleh kosong (penjualan umum). |
| F4 | Penjualan lama (nama diketik bebas) tidak diubah. Laporan per Pelanggan: pelanggan terdaftar dikelompokkan per pelanggan; nama lama per nama (tanpa beda huruf / spasi) dengan tanda "(belum terdaftar)". |

## 3. Pendekatan
| | Cara | Keputusan |
|---|---|---|
| A | Satu tabel `pelanggan` dipakai halaman Pelanggan, layar kasir, dan laporan; penjualan menyimpan `pelanggan_id` | **Dipilih** |
| B | Tetap teks bebas + saran nama lama | Ditolak: nama kembar / salah ketik tetap pecah |

## 4. Rincian
- DB (tambahan saja): tabel `pelanggan (id, nama, hp, catatan, aktif, dibuat)`; kolom `pos_jual.pelanggan_id`.
  Penjualan dengan pelanggan juga menyimpan namanya di `pos_jual.pelanggan` (struk & layar lama tetap jalan).
- Izin menu baru `pelanggan` (Kasir › Pelanggan). Migrasi sekali (penanda `migrasi_izin_pelanggan`): peran yang punya
  `kasir` atau `kasir-laporan` mendapat `pelanggan`. Daftar & tambah juga boleh untuk izin `kasir` (layar kasir); ubah /
  nonaktifkan hanya `pelanggan`.
- Kasir: kolom pelanggan = pencarian (Enter → pilih, nama / HP persis langsung terpilih). Teks yang tidak dipilih dari
  daftar ditolak saat bayar ("pilih dari daftar atau tambah pelanggan baru").
- Filter laporan berlaku untuk semua tab di kelompoknya, layar / Excel / PDF / gambar; filter yang dipakai ditulis di
  bawah periode ("Toko: X · Pelanggan: Y") dan di lembar Ringkasan Excel. Toko yang bisa dipilih mengikuti perusahaan
  yang dibuka. Shift di rekap Kasir & Shift ikut filter toko; angka per shift ikut filter pelanggan.

## 5. Keputusan Claude (bisa dikoreksi)
- HP dirapikan ke angka saja sebelum dicek kembar (`0812-3456` = `08123456`); HP boleh kosong.
- Pelanggan nonaktif tidak muncul di pencarian kasir, tetap muncul di halaman Pelanggan dan laporan.
- Filter pelanggan di laporan memakai pencarian yang sama dengan kasir.

## 6. Diserahkan ke pembangun
SQL filter per laporan, tampilan filter, uji: filter toko / pemasok / pelanggan, HP kembar, pengelompokan lama vs terdaftar.
