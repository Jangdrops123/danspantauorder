# Cetak Bukti Rincian Barang Masuk — Rancangan

Tanggal: 2026-12-12 · Disetujui pemilik ("Ya, tulis")

## Maksud

Setiap kedatangan barang untuk satu PO (baris ke-1, ke-2, … di kartu "Barang masuk untuk PO ini") bisa dicetak sebagai
satu lembar **Bukti Rincian Barang Masuk** A4. Lembar ini ditandatangani gudang dan pemeriksa, lalu diarsipkan bersama
surat jalan. Barang di luar PO harus terlihat jelas di cetakan, supaya ikut ditagih atau dikembalikan.

## Keadaan sekarang

- `cetakDokumen` / `htmlDokumen` (`public/js/gudang-bersama.js`) membuka jendela cetak tersendiri dengan kop dan logo
  perusahaan pemilik dokumen. Sidebar dan tombol tidak ikut.
- Halaman PO (`public/js/hal-po.js`): jendela "Barang datang ke-N" hanya berisi kode dan jumlah, tanpa tombol cetak.
- Halaman Barang Masuk (`public/js/hal-terima.js`, `tampilDokumen`): ada cetak "Bukti Barang Masuk", tetapi tanpa ke-N,
  status, tanda Sesuai PO, atau ringkasan jenis.
- `GET /api/terima/:id` hanya untuk izin `barang-masuk`; halaman PO dibuka izin `purchase-order` atau `tagihan-pemasok`.

## Tujuan

1. Satu pembuat isi dokumen, dipakai di dua tempat: halaman PO dan halaman Barang Masuk.
2. Halaman PO: tombol **Cetak** di jendela "Barang datang ke-N", dan menu **Cetak** mendapat pilihan
   "Bukti barang masuk ke-1, ke-2, …" (satu tombol per kedatangan).
3. Isi dokumen:
   - Judul **Bukti Rincian Barang Masuk**, kop dan logo perusahaan (sudah otomatis lewat `htmlDokumen`).
   - Nomor BM, nomor PO, kedatangan ke-N (hanya bila ada PO), tanggal datang, pemasok, surat jalan/nota, catatan,
     status ("Sudah diposting" / "Draf" / "Dibatalkan").
   - Tabel: No, Kode, Nama barang, Lokasi, Tanda (**Sesuai PO** / **Di Luar PO**; tanpa PO: kolom tidak ada), Jumlah;
     Harga beli dan Subtotal hanya bila server mengirim harga (aturan `bolehModal` yang sudah ada).
   - Bagian **Barang di Luar PO** (hanya bila ada): kode, nama, jumlah, harga bila boleh, dengan catatan
     "Tidak dipesan di PO. Pastikan ikut ditagih atau dikembalikan ke pemasok."
   - Ringkasan: total jenis dan total pcs, dipisah Sesuai PO · Di Luar PO bila ada barang di luar PO.
   - Tanda tangan: Penerima / Gudang, Pemeriksa.
4. Hak akses: `GET /api/terima/:id` juga boleh untuk izin `purchase-order` dan `tagihan-pemasok` (hanya baca).
5. A4 rapi untuk semua dokumen cetak (`htmlDokumen`): `@page { size: A4 }`, judul kolom tabel diulang tiap halaman
   (`thead`), baris tabel dan blok tanda tangan tidak terbelah.

## Bukan tujuan

- Tanda "lebih dari sisa PO" per kedatangan (bergantung urutan kiriman).
- Kolom baru di database, gambar PNG / kirim WA untuk dokumen ini.

## Pendekatan

- **Dipilih — satu fungsi bersama dari data `/api/terima/:id`.** Data lengkap (nama, lokasi, harga sesuai izin,
  `luar_po`) sudah ada di server; cukup tambah `ke` (urutan kedatangan) dan buka izin baca. Dua halaman memakai isi yang sama.
- Ditolak — susun dari data `/api/po/:id`. Data penerimaan di sana hanya kode dan jumlah; harus diperluas dan
  isi cetak terduplikasi dengan halaman Barang Masuk.

## Diserahkan ke pembangun

- `ke` dihitung di `layanan-terima.detail`: urutan dokumen tidak batal dengan `po_id` sama, menurut `id`
  (sama dengan urutan di halaman PO).
- Letak fungsi isi dokumen: file bersama gudang yang sudah dimuat kedua halaman.
