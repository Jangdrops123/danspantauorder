# Hapus permanen Master Barang — rancangan singkat

Disetujui pemilik: pendekatan A (11 Des 2026).

## Masalah
Barang yang dihapus hanya ditandai (`dihapus_pada`). Barisnya tetap memegang SKU, sehingga
`pastikanBarang` (Pengajuan, Barang Masuk, Transfer Stok) menolak SKU itu: "Barang … sudah dihapus".

## Tujuan
- SKU barang yang dihapus langsung bisa dipakai lagi, di semua jalur.
- Barang tanpa riwayat benar-benar hilang dari database.
- Kartu stok, HPP, laporan, dan buku besar tidak berubah.

Bukan tujuan: mengubah syarat boleh-hapus (stok 0, bukan isi bundle, dll.), tampilan, atau tombol baru.

## Pendekatan (dipilih: A)
- **A.** Hapus permanen bila tidak ada riwayat; bila ada riwayat, SKU lama diganti `KODE~dihapus-<id>`
  supaya SKU bebas dan riwayat tetap utuh. Barang "dihapus" yang sudah ada dibersihkan dengan aturan sama.
- B. Hapus permanen hanya tanpa riwayat — SKU barang berriwayat tetap terkunci (masalah muncul lagi).
- C. Tetap lunak, jalur lain menghidupkan baris lama — data lama ikut hidup, bukan hapus permanen.

## Rancangan
1. Di aksi massal `hapus` (`layanan-master-barang.js`), sesudah syarat lolos, per barang di dalam SAVEPOINT:
   hapus `barang_lokasi_lain` dan `bundle_isi` milik barang itu (sebagai bundle), lalu `DELETE FROM barang`.
   Kalau database menolak karena barang masih dirujuk (riwayat), batalkan ke SAVEPOINT lalu:
   `kode = kode || '~dihapus-' || id`, `aktif = 0`, `dihapus_pada`, `dihapus_oleh` diisi.
   Pemeriksaan riwayat memakai aturan rujukan (foreign key) di database, jadi tabel baru otomatis ikut.
2. Foto barang yang dibuang permanen ikut dihapus dari folder (sesudah transaksi berhasil).
3. Pembersihan sekali jalan saat aplikasi mulai (idempoten): barang `dihapus_pada IS NOT NULL` yang SKU-nya
   belum berakhiran `~dihapus-<id>` diproses dengan aturan yang sama. Jadi server lain juga ikut bersih.
4. Kode yang jadi tidak terpakai dibuang: lemparan "sudah dihapus" di `pastikanBarang` dan cabang
   "hidupkan lagi" di `simpanBarang`.
5. Riwayat aktivitas mencatat berapa yang dibuang permanen dan berapa yang diarsipkan.

## Tes
- Barang tanpa riwayat dihapus → barisnya tidak ada; SKU sama bisa dipakai di Barang Masuk.
- Barang berriwayat (mutasi stok 0 bersih) dihapus → baris tetap dengan SKU `~dihapus-<id>`, kartu stok
  lama masih bisa dibaca; SKU sama bisa dipakai di Pengajuan/Barang Masuk sebagai barang baru.
- Pembersihan awal mengubah barang "dihapus" lama, dan menjalankannya dua kali tidak mengubah apa pun.
- Seluruh tes lama tetap lulus.
