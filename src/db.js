const { DatabaseSync } = require('node:sqlite');
const { hitungStatus } = require('./status');

const SKEMA = `
CREATE TABLE IF NOT EXISTS pengguna (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nama TEXT NOT NULL,
  sandi TEXT NOT NULL,
  peran TEXT NOT NULL DEFAULT 'karyawan',
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sesi (
  token TEXT PRIMARY KEY,
  pengguna_id INTEGER NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  kedaluwarsa INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  marketplace TEXT NOT NULL,
  no_pesanan TEXT NOT NULL COLLATE NOCASE,
  resi TEXT COLLATE NOCASE,
  status_mp TEXT,
  alasan_batal TEXT,
  pembeli TEXT,
  penerima TEXT,
  kurir TEXT,
  waktu_pesanan TEXT,
  total REAL NOT NULL DEFAULT 0,
  mp_batal INTEGER NOT NULL DEFAULT 0,
  mp_retur INTEGER NOT NULL DEFAULT 0,
  mp_kirim INTEGER NOT NULL DEFAULT 0,
  mp_belum_bayar INTEGER NOT NULL DEFAULT 0,
  discan_kirim_pada TEXT,
  discan_kirim_oleh TEXT,
  cair_pada TEXT,
  cair_jumlah REAL,
  retur_sejak TEXT,
  retur_diterima_pada TEXT,
  retur_kondisi TEXT,
  retur_catatan TEXT,
  retur_oleh TEXT,
  klaim_status TEXT NOT NULL DEFAULT '',
  klaim_catatan TEXT,
  status TEXT NOT NULL DEFAULT 'masuk',
  dibuat TEXT NOT NULL,
  diubah TEXT NOT NULL,
  UNIQUE (marketplace, no_pesanan)
);
CREATE INDEX IF NOT EXISTS idx_orders_resi ON orders(resi);
CREATE INDEX IF NOT EXISTS idx_orders_no ON orders(no_pesanan);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  nama_produk TEXT,
  variasi TEXT,
  sku TEXT,
  jumlah INTEGER NOT NULL DEFAULT 1,
  harga REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS unggahan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL,
  marketplace TEXT,
  nama_file TEXT,
  baris INTEGER NOT NULL DEFAULT 0,
  baru INTEGER NOT NULL DEFAULT 0,
  diperbarui INTEGER NOT NULL DEFAULT 0,
  tak_dikenal INTEGER NOT NULL DEFAULT 0,
  oleh TEXT,
  pada TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS log_scan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL,
  kode TEXT NOT NULL,
  hasil TEXT NOT NULL,
  order_id INTEGER,
  oleh TEXT,
  pada TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_log_pada ON log_scan(pada);

CREATE TABLE IF NOT EXISTS toko (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  marketplace TEXT NOT NULL,
  nama TEXT NOT NULL COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL,
  UNIQUE (marketplace, nama)
);

CREATE TABLE IF NOT EXISTS video (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  jenis TEXT NOT NULL,
  nama_file TEXT NOT NULL,
  ukuran INTEGER NOT NULL DEFAULT 0,
  durasi INTEGER NOT NULL DEFAULT 0,
  oleh TEXT,
  pada TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_order ON video(order_id);

-- Tiap PERUSAHAAN punya daftar barangnya sendiri: kode yang sama boleh ada di dua perusahaan, dengan stok dan HPP
-- masing-masing (lihat src/layanan-perusahaan.js). Karena itu yang unik adalah pasangan (kode, perusahaan).
CREATE TABLE IF NOT EXISTS barang (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode TEXT NOT NULL COLLATE NOCASE,
  nama TEXT,
  modal REAL NOT NULL DEFAULT 0,
  stok_min INTEGER NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL,
  perusahaan_id INTEGER,
  UNIQUE (kode, perusahaan_id)
);

CREATE TABLE IF NOT EXISTS mutasi_stok (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  jenis TEXT NOT NULL,
  slot TEXT,
  order_id INTEGER,
  catatan TEXT,
  oleh TEXT,
  pada TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mutasi_barang ON mutasi_stok(barang_id);
CREATE INDEX IF NOT EXISTS idx_mutasi_order ON mutasi_stok(order_id);

-- Modal (HPP) yang sudah DIKUNCI untuk satu pesanan. Diisi saat harga modal barang diganti,
-- supaya laba pesanan lama tidak ikut berubah. Pesanan tanpa baris di sini memakai modal sekarang.
CREATE TABLE IF NOT EXISTS modal_pesanan (
  order_id INTEGER NOT NULL,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  modal REAL NOT NULL,
  pada TEXT NOT NULL,
  PRIMARY KEY (order_id, barang_id)
);

-- Peran = kumpulan hak akses. "izin" = daftar menu yang boleh dibuka (JSON).
CREATE TABLE IF NOT EXISTS peran (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kunci TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  izin TEXT NOT NULL DEFAULT '[]',
  tetap INTEGER NOT NULL DEFAULT 0
);

-- Lokasi / rak penyimpanan di gudang (lihat src/layanan-lokasi.js).
CREATE TABLE IF NOT EXISTS lokasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nama TEXT,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);

-- Dokumen Barang Masuk (lihat src/layanan-terima.js). Nomor baru diisi saat diposting.
CREATE TABLE IF NOT EXISTS terima (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT UNIQUE,
  tanggal TEXT NOT NULL,
  sumber TEXT NOT NULL,
  pemasok TEXT,
  referensi TEXT,
  catatan TEXT,
  status TEXT NOT NULL DEFAULT 'draf',
  dibuat_oleh TEXT,
  dibuat TEXT NOT NULL,
  diposting_oleh TEXT,
  diposting_pada TEXT,
  dibatalkan_oleh TEXT,
  dibatalkan_pada TEXT,
  alasan_batal TEXT
);
CREATE TABLE IF NOT EXISTS terima_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  terima_id INTEGER NOT NULL REFERENCES terima(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  harga REAL
);
CREATE INDEX IF NOT EXISTS idx_terima_item ON terima_item(terima_id);

-- Sesi Stok Opname (lihat src/layanan-opname.js). stok_sistem = potret stok saat sesi dibuat.
CREATE TABLE IF NOT EXISTS opname (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  cakupan TEXT,
  catatan TEXT,
  status TEXT NOT NULL DEFAULT 'hitung',
  dibuat_oleh TEXT,
  dibuat TEXT NOT NULL,
  diajukan_oleh TEXT,
  diajukan_pada TEXT,
  disetujui_oleh TEXT,
  disetujui_pada TEXT
);
CREATE TABLE IF NOT EXISTS opname_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opname_id INTEGER NOT NULL REFERENCES opname(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  stok_sistem INTEGER NOT NULL,
  hitung INTEGER,
  dihitung_oleh TEXT,
  UNIQUE (opname_id, barang_id)
);

-- Barang rijek dan tindak lanjutnya (lihat src/layanan-rijek.js). nilai = modal per pcs saat dicatat.
CREATE TABLE IF NOT EXISTS rijek (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  sumber TEXT NOT NULL,
  order_id INTEGER,
  referensi TEXT,
  alasan TEXT,
  nilai REAL,
  status TEXT NOT NULL DEFAULT 'baru',
  tindak_catatan TEXT,
  tindak_oleh TEXT,
  tindak_pada TEXT,
  dibuat_oleh TEXT,
  dibuat TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rijek_order ON rijek(order_id);
CREATE TABLE IF NOT EXISTS rijek_foto (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rijek_id INTEGER NOT NULL,
  file TEXT NOT NULL,
  dibuat_oleh TEXT,
  dibuat TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rijek_foto ON rijek_foto(rijek_id);

-- Rak tambahan sebuah barang (rak utamanya ada di barang.lokasi_id).
-- Isi bundle: satu kode jual yang terdiri dari beberapa barang. Bundle tidak punya stok sendiri.
CREATE TABLE IF NOT EXISTS bundle_isi (
  bundle_id INTEGER NOT NULL REFERENCES barang(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (bundle_id, barang_id)
);
-- Barang fisik yang keluar untuk satu pesanan, dicatat saat barangnya diambil dari gudang (bundle sudah diurai).
-- Dengan catatan ini, menjadikan sebuah SKU bundle atau mengubah isi bundle tidak mengubah stok dan laba pesanan
-- yang sudah keluar; aturan baru hanya berlaku untuk pesanan berikutnya.
CREATE TABLE IF NOT EXISTS kebutuhan_pesanan (
  order_id INTEGER NOT NULL,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  PRIMARY KEY (order_id, barang_id)
);
-- Dus / kemasan yang dipakai satu pesanan, dicatat SEKALI saat barangnya diambil dari gudang.
-- Dicatat per pesanan supaya mengganti dus sebuah barang tidak mengubah hitungan pesanan lama.
CREATE TABLE IF NOT EXISTS kemasan_pesanan (
  order_id INTEGER NOT NULL,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  PRIMARY KEY (order_id, barang_id)
);

-- SKU dari Desty yang belum didaftarkan Admin, beserta data produknya (dipakai tombol "Ambil dari Desty").
-- SKU dari pesanan yang belum terdaftar tidak dicatat di sini: daftarnya dihitung langsung dari order_items.
CREATE TABLE IF NOT EXISTS sku_tunggu (
  perusahaan_id INTEGER,
  sku TEXT NOT NULL COLLATE NOCASE,
  data TEXT NOT NULL,
  pada TEXT NOT NULL,
  UNIQUE (sku, perusahaan_id)
);

CREATE TABLE IF NOT EXISTS barang_lokasi_lain (
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  lokasi_id INTEGER NOT NULL REFERENCES lokasi(id),
  PRIMARY KEY (barang_id, lokasi_id)
);

-- ===== Pembelian =====
CREATE TABLE IF NOT EXISTS pemasok (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kontak TEXT, telepon TEXT, email TEXT, alamat TEXT, rekening TEXT,
  termin_hari INTEGER NOT NULL DEFAULT 0,
  catatan TEXT,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);

-- Pengajuan pembelian (lihat src/layanan-pengajuan.js).
CREATE TABLE IF NOT EXISTS pengajuan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  catatan TEXT,
  status TEXT NOT NULL DEFAULT 'diajukan',
  dibuat_oleh TEXT, dibuat TEXT NOT NULL,
  diputus_oleh TEXT, diputus_pada TEXT, catatan_putus TEXT,
  po_id INTEGER
);
CREATE TABLE IF NOT EXISTS pengajuan_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pengajuan_id INTEGER NOT NULL REFERENCES pengajuan(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  catatan TEXT
);

-- Purchase Order (lihat src/layanan-po.js). Nomor baru diisi saat PO dipesan.
CREATE TABLE IF NOT EXISTS po (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT UNIQUE,
  tanggal TEXT NOT NULL,
  pemasok_id INTEGER NOT NULL REFERENCES pemasok(id),
  pengajuan_id INTEGER,
  tanggal_kirim TEXT,
  termin_hari INTEGER NOT NULL DEFAULT 0,
  catatan TEXT,
  status TEXT NOT NULL DEFAULT 'draf',
  dibuat_oleh TEXT, dibuat TEXT NOT NULL,
  dipesan_oleh TEXT, dipesan_pada TEXT,
  ditutup_oleh TEXT, ditutup_pada TEXT, alasan_tutup TEXT
);
CREATE TABLE IF NOT EXISTS po_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  po_id INTEGER NOT NULL REFERENCES po(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  harga REAL
);
CREATE INDEX IF NOT EXISTS idx_po_item ON po_item(po_id);

-- Tagihan pemasok dan pembayarannya (lihat src/layanan-tagihan.js).
CREATE TABLE IF NOT EXISTS tagihan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  no_faktur TEXT,
  pemasok_id INTEGER NOT NULL REFERENCES pemasok(id),
  po_id INTEGER,
  tanggal TEXT NOT NULL,
  jatuh_tempo TEXT NOT NULL,
  jumlah REAL NOT NULL,
  catatan TEXT,
  batal INTEGER NOT NULL DEFAULT 0,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tagihan_bayar (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tagihan_id INTEGER NOT NULL REFERENCES tagihan(id),
  tanggal TEXT NOT NULL,
  jumlah REAL NOT NULL,
  cara TEXT NOT NULL,
  catatan TEXT,
  oleh TEXT, dibuat TEXT NOT NULL,
  retur_beli_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tagihan_bayar ON tagihan_bayar(tagihan_id);

-- Retur ke pemasok (lihat src/layanan-retur-beli.js). Nomor baru diisi saat barang dikirim.
CREATE TABLE IF NOT EXISTS retur_beli (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT UNIQUE,
  tanggal TEXT NOT NULL,
  pemasok_id INTEGER NOT NULL REFERENCES pemasok(id),
  po_id INTEGER,
  alasan TEXT,
  status TEXT NOT NULL DEFAULT 'draf',
  penyelesaian TEXT, nilai_selesai REAL, tagihan_id INTEGER, catatan_selesai TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL,
  dikirim_oleh TEXT, dikirim_pada TEXT,
  selesai_oleh TEXT, selesai_pada TEXT
);
CREATE TABLE IF NOT EXISTS retur_beli_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  retur_id INTEGER NOT NULL REFERENCES retur_beli(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  harga REAL,
  rijek_id INTEGER
);

-- Transfer stok antar perusahaan (lihat src/layanan-transfer.js): diminta -> dikirim -> diterima, dengan harga.
CREATE TABLE IF NOT EXISTS transfer_stok (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT UNIQUE,
  tanggal TEXT NOT NULL,
  dari_id INTEGER NOT NULL REFERENCES perusahaan(id),
  ke_id INTEGER NOT NULL REFERENCES perusahaan(id),
  status TEXT NOT NULL DEFAULT 'diminta',
  catatan TEXT,
  diminta_oleh TEXT, diminta_pada TEXT NOT NULL,
  dikirim_oleh TEXT, dikirim_pada TEXT,
  diterima_oleh TEXT, diterima_pada TEXT,
  batal_oleh TEXT, batal_pada TEXT, batal_alasan TEXT
);
CREATE TABLE IF NOT EXISTS transfer_stok_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transfer_id INTEGER NOT NULL REFERENCES transfer_stok(id),
  kode TEXT NOT NULL,
  barang_dari_id INTEGER NOT NULL REFERENCES barang(id),
  barang_ke_id INTEGER,
  jumlah INTEGER NOT NULL,
  dikirim INTEGER, harga REAL, hpp_pengirim REAL,
  diterima INTEGER
);
CREATE INDEX IF NOT EXISTS idx_transfer_item ON transfer_stok_item(transfer_id);

-- ===== Kas & Bank (lihat src/layanan-kas.js). Saldo = saldo_awal + jumlah semua mutasi. =====
CREATE TABLE IF NOT EXISTS kas_akun (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  jenis TEXT NOT NULL,
  nomor TEXT,
  saldo_awal REAL NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kas_mutasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tanggal TEXT NOT NULL,
  akun_id INTEGER NOT NULL REFERENCES kas_akun(id),
  jumlah REAL NOT NULL,
  kategori TEXT NOT NULL,
  keterangan TEXT,
  sumber TEXT NOT NULL DEFAULT 'manual',
  ref_id INTEGER,
  pasangan_id INTEGER,
  oleh TEXT, dibuat TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kas_mutasi_akun ON kas_mutasi(akun_id);
CREATE INDEX IF NOT EXISTS idx_kas_mutasi_sumber ON kas_mutasi(sumber, ref_id);

-- Multi-perusahaan, keuangan (lihat src/layanan-bagi.js dan src/layanan-kas.js).
-- bagian    : pembagian persentase satu dokumen (pengeluaran, biaya rutin, karyawan, pola tersimpan) ke perusahaan.
-- kas_bagi  : untuk perusahaan mana satu mutasi kas (jumlah bertanda; totalnya = jumlah mutasinya).
-- kas_awal  : bagian tiap perusahaan di saldo awal rekening bersama.
CREATE TABLE IF NOT EXISTS bagian (
  jenis TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL REFERENCES perusahaan(id),
  persen REAL NOT NULL,
  PRIMARY KEY (jenis, ref_id, perusahaan_id)
);
CREATE TABLE IF NOT EXISTS pola_bagi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS kas_bagi (
  mutasi_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL,
  jumlah REAL NOT NULL,
  PRIMARY KEY (mutasi_id, perusahaan_id)
);
CREATE INDEX IF NOT EXISTS idx_kas_bagi_p ON kas_bagi(perusahaan_id);
CREATE TABLE IF NOT EXISTS kas_awal (
  akun_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL,
  jumlah REAL NOT NULL,
  PRIMARY KEY (akun_id, perusahaan_id)
);

-- Lampiran dokumen, misalnya faktur pemasok (lihat src/layanan-lampiran.js).
CREATE TABLE IF NOT EXISTS lampiran (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  file TEXT NOT NULL,
  nama_asli TEXT, ukuran INTEGER, tipe TEXT,
  oleh TEXT, dibuat TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lampiran ON lampiran(jenis, ref_id);

-- ===== Pengeluaran / biaya usaha (lihat src/layanan-pengeluaran.js) =====
CREATE TABLE IF NOT EXISTS biaya_kategori (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1
);
-- Pola biaya bulanan (sewa, internet, ...): tiap bulan tinggal dikonfirmasi.
CREATE TABLE IF NOT EXISTS biaya_rutin (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  kategori_id INTEGER NOT NULL REFERENCES biaya_kategori(id),
  penerima TEXT,
  jumlah REAL NOT NULL,
  tanggal_hari INTEGER NOT NULL DEFAULT 1,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pengeluaran (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  kategori_id INTEGER NOT NULL REFERENCES biaya_kategori(id),
  keterangan TEXT,
  penerima TEXT,
  jumlah REAL NOT NULL,
  jatuh_tempo TEXT,
  rutin_id INTEGER,
  batal INTEGER NOT NULL DEFAULT 0,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pengeluaran_tanggal ON pengeluaran(tanggal);

-- Hutang & piutang yang dicatat sendiri (lihat src/layanan-hutang-piutang.js). jenis = hutang / piutang.
CREATE TABLE IF NOT EXISTS hutang_piutang (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  jenis TEXT NOT NULL,
  kategori TEXT NOT NULL,
  pihak TEXT NOT NULL,
  tanggal TEXT NOT NULL,
  jatuh_tempo TEXT,
  jumlah REAL NOT NULL,
  keterangan TEXT,
  batal INTEGER NOT NULL DEFAULT 0,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
);
-- Pelunasan (boleh dicicil) untuk pengeluaran dan hutang / piutang (lihat src/layanan-pelunasan.js).
CREATE TABLE IF NOT EXISTS pelunasan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  tanggal TEXT NOT NULL,
  jumlah REAL NOT NULL,
  catatan TEXT,
  oleh TEXT, dibuat TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pelunasan ON pelunasan(jenis, ref_id);

-- ===== Buku Besar (lihat src/layanan-buku.js) =====
-- Jurnal dari menu lain TIDAK disimpan: disusun ulang dari dokumennya setiap kali dibuka.
-- Yang disimpan hanya jurnal manual (penyesuaian) dan akun tambahan buatan sendiri.
CREATE TABLE IF NOT EXISTS jurnal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  keterangan TEXT NOT NULL,
  batal INTEGER NOT NULL DEFAULT 0,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jurnal_baris (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jurnal_id INTEGER NOT NULL REFERENCES jurnal(id),
  akun TEXT NOT NULL,
  debit REAL NOT NULL DEFAULT 0,
  kredit REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_jurnal_baris ON jurnal_baris(jurnal_id);
CREATE TABLE IF NOT EXISTS akun_buku (
  kode TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  kelompok TEXT NOT NULL,
  aktif INTEGER NOT NULL DEFAULT 1
);

-- Rekonsiliasi bank: baris dari file mutasi rekening (lihat src/layanan-rekon.js). jumlah positif = uang masuk.
CREATE TABLE IF NOT EXISTS bank_baris (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  akun_id INTEGER NOT NULL REFERENCES kas_akun(id),
  tanggal TEXT NOT NULL,
  jumlah REAL NOT NULL,
  keterangan TEXT,
  saldo REAL,
  kunci TEXT NOT NULL,
  kas_mutasi_id INTEGER,
  abaikan INTEGER NOT NULL DEFAULT 0,
  oleh TEXT, dibuat TEXT NOT NULL,
  UNIQUE (akun_id, kunci)
);
CREATE INDEX IF NOT EXISTS idx_bank_baris_mutasi ON bank_baris(kas_mutasi_id);

-- ===== Kepegawaian (lihat src/layanan-karyawan.js, layanan-hadir.js, layanan-gaji.js) =====
CREATE TABLE IF NOT EXISTS karyawan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nip TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  jabatan TEXT,
  status TEXT NOT NULL DEFAULT 'tetap',
  tanggal_masuk TEXT NOT NULL,
  tanggal_keluar TEXT,
  gaji_pokok REAL NOT NULL DEFAULT 0,
  tunjangan REAL NOT NULL DEFAULT 0,
  tarif_lembur REAL NOT NULL DEFAULT 0,
  bpjs INTEGER NOT NULL DEFAULT 0,
  ptkp TEXT NOT NULL DEFAULT 'TK/0',
  jatah_cuti INTEGER NOT NULL DEFAULT 12,
  nik TEXT, npwp TEXT, telepon TEXT, alamat TEXT, rekening TEXT,
  pengguna_id INTEGER,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS absensi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  karyawan_id INTEGER NOT NULL REFERENCES karyawan(id),
  tanggal TEXT NOT NULL,
  masuk TEXT, pulang TEXT,
  status TEXT NOT NULL DEFAULT 'hadir',
  terlambat INTEGER NOT NULL DEFAULT 0,
  catatan TEXT, oleh TEXT,
  UNIQUE (karyawan_id, tanggal)
);
CREATE TABLE IF NOT EXISTS cuti (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  karyawan_id INTEGER NOT NULL REFERENCES karyawan(id),
  jenis TEXT NOT NULL,
  dari TEXT NOT NULL, sampai TEXT NOT NULL,
  hari INTEGER NOT NULL,
  alasan TEXT,
  status TEXT NOT NULL DEFAULT 'diajukan',
  diputus_oleh TEXT, diputus_pada TEXT, catatan_putus TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lembur (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  karyawan_id INTEGER NOT NULL REFERENCES karyawan(id),
  tanggal TEXT NOT NULL,
  jam REAL NOT NULL,
  alasan TEXT,
  upah REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'diajukan',
  diputus_oleh TEXT, diputus_pada TEXT, catatan_putus TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
);
-- Pengajuan kasbon. Setelah disetujui menjadi piutang kategori "kasbon" di tabel hutang_piutang.
CREATE TABLE IF NOT EXISTS kasbon_ajuan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  karyawan_id INTEGER NOT NULL REFERENCES karyawan(id),
  tanggal TEXT NOT NULL,
  jumlah REAL NOT NULL,
  cicilan REAL NOT NULL DEFAULT 0,
  alasan TEXT,
  status TEXT NOT NULL DEFAULT 'diajukan',
  hp_id INTEGER,
  diputus_oleh TEXT, diputus_pada TEXT, catatan_putus TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
);
-- Penggajian: satu periode per bulan, satu slip per karyawan.
CREATE TABLE IF NOT EXISTS gaji_periode (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bulan TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draf',
  pengeluaran_id INTEGER, tanggal_bayar TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL,
  final_oleh TEXT, final_pada TEXT
);
CREATE TABLE IF NOT EXISTS gaji_slip (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  periode_id INTEGER NOT NULL REFERENCES gaji_periode(id),
  karyawan_id INTEGER NOT NULL REFERENCES karyawan(id),
  hadir INTEGER NOT NULL DEFAULT 0, alpha INTEGER NOT NULL DEFAULT 0, jam_lembur REAL NOT NULL DEFAULT 0,
  gaji_pokok REAL NOT NULL DEFAULT 0, tunjangan REAL NOT NULL DEFAULT 0, lembur REAL NOT NULL DEFAULT 0, bonus REAL NOT NULL DEFAULT 0,
  pot_absen REAL NOT NULL DEFAULT 0, pot_lain REAL NOT NULL DEFAULT 0,
  pot_kasbon REAL NOT NULL DEFAULT 0, pot_bpjs REAL NOT NULL DEFAULT 0, pph21 REAL NOT NULL DEFAULT 0,
  pph21_manual INTEGER NOT NULL DEFAULT 0,
  catatan TEXT,
  UNIQUE (periode_id, karyawan_id)
);
-- Pelunasan kasbon yang dibuat oleh satu periode gaji (untuk dibatalkan kalau periodenya dibuka lagi).
CREATE TABLE IF NOT EXISTS gaji_potong (
  periode_id INTEGER NOT NULL,
  pelunasan_id INTEGER NOT NULL
);

-- ===== Beberapa perusahaan dalam satu aplikasi (lihat src/layanan-perusahaan.js) =====
CREATE TABLE IF NOT EXISTS perusahaan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
-- Perusahaan yang boleh dibuka tiap akun. Akun direktur (pengguna.semua_perusahaan = 1) dan admin melihat semuanya.
CREATE TABLE IF NOT EXISTS pengguna_perusahaan (
  pengguna_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL REFERENCES perusahaan(id),
  PRIMARY KEY (pengguna_id, perusahaan_id)
);

-- ===== POS toko offline (lihat src/layanan-pos.js) =====
-- Giliran jaga kasir: uang laci dihitung saat mulai dan saat selesai.
CREATE TABLE IF NOT EXISTS pos_jaga (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  toko_id INTEGER NOT NULL REFERENCES toko(id),
  kasir_id INTEGER NOT NULL,
  kasir TEXT,
  buka_pada TEXT NOT NULL,
  uang_awal REAL NOT NULL DEFAULT 0,
  tutup_pada TEXT,
  uang_hitung REAL,
  uang_seharusnya REAL,
  selisih REAL,
  catatan TEXT
);
CREATE TABLE IF NOT EXISTS pos_jual (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  jaga_id INTEGER NOT NULL REFERENCES pos_jaga(id),
  toko_id INTEGER NOT NULL REFERENCES toko(id),
  waktu TEXT NOT NULL,
  kasir TEXT,
  pelanggan TEXT,
  catatan TEXT,
  total REAL NOT NULL,
  total_qty INTEGER NOT NULL,
  hpp REAL NOT NULL DEFAULT 0,
  cara_bayar TEXT NOT NULL,
  akun_id INTEGER,
  dibayar REAL NOT NULL,
  kembali REAL NOT NULL DEFAULT 0,
  batal_pada TEXT, batal_oleh TEXT, batal_alasan TEXT
);
CREATE INDEX IF NOT EXISTS idx_pos_jual_jaga ON pos_jual(jaga_id);
-- Kasir > Pelanggan: satu daftar untuk semua toko; tidak dihapus, hanya dinonaktifkan. hp = angka saja ('' = kosong).
CREATE TABLE IF NOT EXISTS pelanggan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  hp TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pos_jual_waktu ON pos_jual(waktu);
CREATE TABLE IF NOT EXISTS pos_jual_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jual_id INTEGER NOT NULL REFERENCES pos_jual(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  kode TEXT, nama TEXT, satuan TEXT,
  jumlah INTEGER NOT NULL,
  harga REAL NOT NULL,
  hpp REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pos_item_jual ON pos_jual_item(jual_id);
-- Barang fisik (dan dus) yang keluar dari stok untuk satu penjualan, supaya pembatalan mengembalikan persis itu.
CREATE TABLE IF NOT EXISTS pos_keluar (
  jual_id INTEGER NOT NULL REFERENCES pos_jual(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  PRIMARY KEY (jual_id, barang_id)
);

-- Nomor urut terakhir tiap jenis dokumen per periode (lihat src/penomoran.js).
CREATE TABLE IF NOT EXISTS nomor_dokumen (
  jenis TEXT NOT NULL,
  periode TEXT NOT NULL,
  terakhir INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jenis, periode)
);

-- Riwayat perubahan: siapa mengubah apa, dan kapan.
CREATE TABLE IF NOT EXISTS riwayat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pada TEXT NOT NULL,
  oleh TEXT,
  aksi TEXT NOT NULL,
  rincian TEXT
);
CREATE INDEX IF NOT EXISTS idx_riwayat_pada ON riwayat(pada);

-- Sambungan Desty (Versi 2): toko di Desty dan pasangannya di aplikasi, serta pesanan yang sudah ditarik.
CREATE TABLE IF NOT EXISTS desty_toko (
  platform TEXT NOT NULL,
  store_id TEXT NOT NULL,
  nama TEXT NOT NULL,
  toko_id INTEGER,
  dilihat TEXT NOT NULL,
  PRIMARY KEY (platform, store_id)
);
-- Kabar dari Desty (webhook) yang menunggu diambil rinciannya.
CREATE TABLE IF NOT EXISTS desty_antre (
  id_desty TEXT PRIMARY KEY,
  diterima TEXT NOT NULL
);
-- Retur pembeli yang dibaca dari Desty (lihat src/layanan-desty-retur.js). Nama pembeli sengaja tidak disimpan.
CREATE TABLE IF NOT EXISTS desty_retur (
  id_retur TEXT PRIMARY KEY,
  no_retur TEXT,
  jenis TEXT NOT NULL,          -- barang | uang | tukar
  status TEXT NOT NULL,         -- Pending | Processing | InDispute | Completed | Cancelled
  id_pesanan TEXT,              -- nomor pesanan milik Desty
  no_pesanan TEXT COLLATE NOCASE,
  marketplace TEXT NOT NULL,
  alasan TEXT,
  kurir TEXT,
  resi_retur TEXT COLLATE NOCASE,
  nilai_refund REAL NOT NULL DEFAULT 0,
  batas_tindak TEXT,
  batas_tutup TEXT,
  barang TEXT,                  -- JSON [{ kode, nama, jumlah, refund }], dari rincian retur
  order_id INTEGER,
  coba_pesanan INTEGER NOT NULL DEFAULT 0,
  tanda TEXT NOT NULL,
  selesai_pada TEXT,
  dilihat TEXT NOT NULL,
  diubah TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_desty_retur_order ON desty_retur(order_id);
CREATE INDEX IF NOT EXISTS idx_desty_retur_resi ON desty_retur(resi_retur);
CREATE TABLE IF NOT EXISTS desty_pesanan (
  id_desty TEXT PRIMARY KEY,
  no_pesanan TEXT NOT NULL,
  marketplace TEXT NOT NULL,
  tanda TEXT NOT NULL,
  diambil TEXT NOT NULL
);

-- Info Terbaru dari pengembang (lihat src/layanan-info.js). info_baca = akun yang sudah membuka infonya.
CREATE TABLE IF NOT EXISTS info (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judul TEXT NOT NULL,
  isi TEXT NOT NULL,
  terbit INTEGER NOT NULL DEFAULT 0,
  terbit_pada TEXT,
  lampiran_file TEXT, lampiran_nama TEXT, lampiran_ukuran INTEGER, lampiran_tipe TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL, diubah TEXT
);
CREATE TABLE IF NOT EXISTS info_baca (
  info_id INTEGER NOT NULL,
  pengguna_id INTEGER NOT NULL,
  pada TEXT NOT NULL,
  PRIMARY KEY (info_id, pengguna_id)
);

CREATE TABLE IF NOT EXISTS pengaturan (
  kunci TEXT PRIMARY KEY,
  nilai TEXT NOT NULL
);
`;

const BAWAAN = {
  // Sudah dikirim lebih dari sekian hari tapi uangnya belum cair -> sarankan ajukan ke marketplace.
  batas_hari_cair: '30',
  // Sudah berstatus retur lebih dari sekian hari tapi barangnya belum datang -> sarankan ajukan.
  batas_hari_retur: '21',
  // Tema tampilan yang berlaku untuk semua pengguna (dipilih admin di menu Pengaturan).
  tema: 'aurora',
  // Video bukti yang lebih tua dari sekian hari dihapus otomatis. 0 = disimpan selamanya.
  simpan_video_hari: '0',
  // Profil perusahaan (menu Admin > Profil Perusahaan).
  perusahaan_nama: '',
  perusahaan_alamat: '',
  perusahaan_telepon: '',
  perusahaan_email: '',
  perusahaan_npwp: '',
  perusahaan_logo: '',
  // Pajak (menu Admin > Pengaturan Pajak).
  // 1 = usaha sudah menjalankan kewajiban pajak. Selama 0, semua hitungan dan isian pajak disembunyikan.
  pajak_aktif: '0',
  pajak_pkp: '0', // 1 = Pengusaha Kena Pajak (memungut PPN)
  pajak_ppn: '11', // tarif PPN dalam persen
  pajak_harga_termasuk: '1', // 1 = harga jual sudah termasuk PPN
  pajak_pph_final: '0.5', // tarif PPh final UMKM dalam persen dari omzet
  // Sambungan Telegram (menu Admin > Sambungan). Token bot adalah rahasia: tidak pernah dikirim balik ke layar.
  telegram_token: '',
  telegram_chat: '',
  telegram_harian: '0', // 1 = kirim ringkasan harian
  telegram_jam: '20', // jam kirim (WIB)
  telegram_terakhir: '', // tanggal ringkasan terakhir terkirim
  telegram_topik: '', // JSON: nomor topik grup untuk tiap jenis laporan (lihat src/lapor.js)
  telegram_lapor_mati: '', // JSON: daftar jenis laporan yang dimatikan
  // Tutup buku: dokumen keuangan bertanggal ini atau sebelumnya terkunci (lihat src/kunci-buku.js).
  buku_tutup_sampai: '',
  // Sambungan Desty (menu Admin > Sambungan Desty). Kunci akses adalah rahasia: tidak pernah dikirim ke layar.
  desty_aktif: '0', // 1 = pesanan ditarik otomatis
  desty_nama_pihak: '', desty_email_pihak: '', // pihak kita, dicantumkan di pengajuan izin
  desty_nama_akun: '', desty_email_akun: '', desty_hp_akun: '', // akun utama Desty milik pemilik toko
  desty_pengajuan: '', // nomor pengajuan izin dari Desty
  desty_kunci: '', desty_kunci_habis: '', // kunci akses dan waktu habisnya (milidetik)
  desty_hari: '14', // pesanan yang dibuat sekian hari terakhir ikut dipantau
  desty_selang: '10', // menit antara dua giliran tarik
  desty_terakhir: '', desty_terakhir_coba: '', desty_hasil: '', desty_galat: '',
  // Kabar otomatis dari Desty (webhook). Kunci lama masih diterima sebentar setelah kunci diganti.
  desty_kunci_lama: '', desty_kunci_lama_sampai: '', desty_kait_terakhir: '', desty_kait_jumlah: '0',
  desty_retur_hasil: '', desty_produk_hasil: '', // hasil tarikan retur dan daftar produk yang terakhir (JSON)
  // Kepegawaian (menu Kepegawaian > Data Karyawan > Aturan).
  pegawai_jam_masuk: '08:00',
  pegawai_toleransi: '10', // menit terlambat yang masih dimaafkan
  pegawai_hari_kerja: '26', // hari kerja sebulan, pembagi potongan tidak hadir
  pegawai_bpjs_kes: '1', // persen potongan BPJS Kesehatan dari karyawan
  pegawai_bpjs_jht: '2', // persen potongan JHT dari karyawan
  pegawai_bpjs_jp: '1', // persen potongan Jaminan Pensiun dari karyawan
  // Penomoran dokumen (menu Admin > Penomoran Dokumen). Isinya JSON; kosong = pakai bawaan.
  nomor_aturan: '',
};

// Menu yang boleh dibuka peran "Karyawan" saat pertama dipasang (bisa diubah di menu Hak Akses).
const IZIN_KARYAWAN = ['beranda', 'unggah', 'scan', 'pesanan', 'pencairan', 'retur', 'video', 'stok', 'mutasi', 'stok-masuk', 'stok-keluar', 'laporan'];

// Tema yang tersedia. Menghapus satu tema: hapus dari daftar ini, dari public/js/tema.js, dan file CSS-nya.
const DAFTAR_TEMA = ['aurora', 'kosmik'];

function bukaDb(lokasi) {
  const db = new DatabaseSync(lokasi);
  db.exec('PRAGMA foreign_keys = ON;');
  if (lokasi !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SKEMA);
  // Kolom yang ditambahkan setelah versi pertama (database lama ikut disesuaikan).
  tambahKolom(db, 'orders', 'toko_id', 'INTEGER');
  tambahKolom(db, 'unggahan', 'toko', 'TEXT');
  tambahKolom(db, 'mutasi_stok', 'modal', 'REAL'); // harga beli per pcs saat barang masuk (atau HPP saat keluar manual)
  tambahKolom(db, 'pos_jual', 'pelanggan_id', 'INTEGER'); // pelanggan terdaftar (kosong = umum / nama lama diketik bebas)
  tambahKolom(db, 'pos_jual_item', 'harga_master', 'REAL'); // harga jual di master data saat itu; beda dari `harga` = harga diubah kasir
  tambahKolom(db, 'mutasi_stok', 'biaya', 'INTEGER NOT NULL DEFAULT 0'); // 1 = barang keluar manual yang nilainya dicatat sebagai biaya
  tambahKolom(db, 'barang', 'lokasi_id', 'INTEGER'); // lokasi / rak utama barang
  tambahKolom(db, 'barang', 'harga_beli_terakhir', 'REAL'); // harga beli per pcs pada kedatangan terakhir (modal = rata-ratanya)
  tambahKolom(db, 'barang', 'foto', 'TEXT'); // nama berkas foto produk (opsional)
  // Master data produk (Versi 3).
  tambahKolom(db, 'barang', 'barcode', 'TEXT'); // barcode kemasan pabrik, untuk di-scan kasir (boleh kosong)
  tambahKolom(db, 'barang', 'jenis', "TEXT NOT NULL DEFAULT 'satuan'"); // satuan | bundle
  tambahKolom(db, 'barang', 'satuan', "TEXT NOT NULL DEFAULT 'pcs'");
  tambahKolom(db, 'barang', 'kategori', 'TEXT');
  tambahKolom(db, 'barang', 'harga_jual', 'REAL NOT NULL DEFAULT 0');
  tambahKolom(db, 'barang', 'kemasan_id', 'INTEGER'); // dus / kemasan (barang lain) yang ikut berkurang tiap barang ini keluar
  tambahKolom(db, 'barang', 'dihapus_pada', 'TEXT'); // hapus lunak: barang tidak tampil lagi, riwayatnya tetap
  tambahKolom(db, 'barang', 'dihapus_oleh', 'TEXT');

  tambahKolom(db, 'terima_item', 'modal_sesudah', 'REAL'); // HPP rata-rata sesudah dokumen diposting (untuk pembatalan)
  tambahKolom(db, 'terima_item', 'harga_terakhir_sebelum', 'REAL'); // harga beli terakhir sebelum dokumen ini (untuk pembatalan)
  tambahKolom(db, 'terima', 'catatan_harga', 'TEXT'); // perubahan harga beli yang disetujui saat posting
  tambahKolom(db, 'terima_item', 'modal_sebelum', 'REAL'); // modal barang sebelum dokumen diposting (untuk pembatalan)
  tambahKolom(db, 'rijek', 'hasil', 'REAL'); // uang yang didapat kalau dijual murah
  tambahKolom(db, 'rijek', 'retur_beli_id', 'INTEGER'); // dokumen Retur ke Pemasok yang membawa barang ini
  tambahKolom(db, 'terima', 'po_id', 'INTEGER'); // PO yang dipenuhi dokumen Barang Masuk ini
  tambahKolom(db, 'toko', 'akun_kas_id', 'INTEGER'); // akun Kas & Bank tempat pencairan toko ini masuk
  tambahKolom(db, 'toko', 'kas_mulai', 'TEXT'); // pencairan mulai tanggal ini dicatat ke kas
  tambahKolom(db, 'orders', 'kas_cair', 'REAL'); // rupiah pencairan pesanan ini yang sudah masuk kas
  tambahKolom(db, 'po', 'ppn_persen', 'REAL NOT NULL DEFAULT 0'); // tarif PPN yang dipungut pemasok (0 = tanpa PPN)
  tambahKolom(db, 'po', 'harga_termasuk_ppn', 'INTEGER NOT NULL DEFAULT 0');
  tambahKolom(db, 'po', 'induk_id', 'INTEGER'); // PO susulan: id PO induknya (kosong = PO biasa / induk)
  tambahKolom(db, 'po_item', 'catatan', 'TEXT'); // catatan per barang, tampil di faktur
  tambahKolom(db, 'tagihan', 'ppn', 'REAL NOT NULL DEFAULT 0'); // bagian PPN di dalam nilai tagihan (PPN masukan)
  tambahKolom(db, 'tagihan', 'no_faktur_pajak', 'TEXT');
  tambahKolom(db, 'pengeluaran', 'ppn', 'REAL NOT NULL DEFAULT 0'); // bagian PPN di dalam jumlah biaya (PPN masukan)
  tambahKolom(db, 'pengeluaran', 'no_faktur_pajak', 'TEXT');
  tambahKolom(db, 'pelunasan', 'bunga_id', 'INTEGER');
  tambahKolom(db, 'hutang_piutang', 'karyawan_id', 'INTEGER'); // kasbon: karyawan yang berhutang
  tambahKolom(db, 'hutang_piutang', 'cicilan', 'REAL NOT NULL DEFAULT 0'); // kasbon: potongan per gajian // pengeluaran bunga yang dibayar bersama cicilan ini
  db.exec('CREATE INDEX IF NOT EXISTS idx_orders_toko ON orders(toko_id)');
  // Alur 3 tahap scan (QC & packing -> siap kirim -> kurir ambil / cancel paket sisa).
  let alurBaru = false;
  for (const k of ['packing', 'siap', 'dikirim', 'batal_gudang']) {
    if (tambahKolom(db, 'orders', `${k}_pada`, 'TEXT')) alurBaru = true;
    tambahKolom(db, 'orders', `${k}_oleh`, 'TEXT');
  }
  if (alurBaru) {
    // Scan versi lama ("scan kirim") dianggap sudah sampai tahap QC & packing.
    db.exec('UPDATE orders SET packing_pada = discan_kirim_pada, packing_oleh = discan_kirim_oleh WHERE discan_kirim_pada IS NOT NULL');
  }
  // Tahap "ambil barang" ditambahkan belakangan, sebelum QC & packing.
  const adaAmbilBaru = tambahKolom(db, 'orders', 'ambil_pada', 'TEXT');
  tambahKolom(db, 'orders', 'ambil_oleh', 'TEXT');
  if (adaAmbilBaru) {
    // Paket yang sudah dipacking pasti barangnya sudah diambil.
    db.exec('UPDATE orders SET ambil_pada = packing_pada, ambil_oleh = packing_oleh WHERE packing_pada IS NOT NULL');
  }
  if (alurBaru || adaAmbilBaru) {
    const ubah = db.prepare('UPDATE orders SET status = ? WHERE id = ?');
    for (const o of db.prepare('SELECT * FROM orders').all()) ubah.run(hitungStatus(o), o.id);
  }
  // (Harus sebelum pencatatan pesanan lama di bawah: barang tiap pesanan dicari menurut perusahaan tokonya.)
  // Multi-perusahaan: database lama mendapat SATU perusahaan (bernama seperti Profil Perusahaan); semua toko dan
  // semua akun yang sudah ada dimasukkan ke perusahaan itu, jadi tidak ada yang berubah sampai perusahaan kedua dibuat.
  tambahKolom(db, 'toko', 'perusahaan_id', 'INTEGER');
  tambahKolom(db, 'pengguna', 'semua_perusahaan', 'INTEGER NOT NULL DEFAULT 0'); // 1 = direktur: melihat semua perusahaan
  if (!db.prepare('SELECT 1 AS x FROM perusahaan LIMIT 1').get()) {
    const namaUsaha = String((db.prepare("SELECT nilai FROM pengaturan WHERE kunci = 'perusahaan_nama'").get() || {}).nilai || '').replace(/[ \t\r\n]+/g, ' ').trim().slice(0, 60);
    const idP = Number(db.prepare('INSERT INTO perusahaan (nama, dibuat) VALUES (?, ?)').run(namaUsaha.length >= 2 ? namaUsaha : 'Perusahaan Utama', require('./waktu').sekarang()).lastInsertRowid);
    db.prepare('INSERT OR IGNORE INTO pengguna_perusahaan (pengguna_id, perusahaan_id) SELECT id, ? FROM pengguna').run(idP);
  }
  db.exec('UPDATE toko SET perusahaan_id = (SELECT id FROM perusahaan ORDER BY id LIMIT 1) WHERE perusahaan_id IS NULL');
  // Database lama: kode barang unik untuk seluruh aplikasi. Tabelnya disusun ulang supaya uniknya per perusahaan, dan
  // semua barang yang ada menjadi milik perusahaan pertama. Nomor barang (id) tidak berubah, jadi stok, pesanan, dan
  // dokumen yang merujuknya tetap utuh.
  pisahBarangPerPerusahaan(db);
  // Dokumen gudang dan pembelian dicatat atas satu perusahaan; dokumen lama menjadi milik perusahaan pertama.
  for (const tabel of ['terima', 'opname', 'po', 'pengajuan', 'retur_beli']) {
    tambahKolom(db, tabel, 'perusahaan_id', 'INTEGER');
    db.exec(`UPDATE ${tabel} SET perusahaan_id = (SELECT MIN(id) FROM perusahaan) WHERE perusahaan_id IS NULL`);
  }
  db.exec('UPDATE barang SET perusahaan_id = (SELECT MIN(id) FROM perusahaan) WHERE perusahaan_id IS NULL');
  // Keuangan per perusahaan. Rekening: milik satu perusahaan, atau bersama (bersama = 1, perusahaan_id kosong).
  // Data keuangan yang sudah ada menjadi milik perusahaan pertama.
  tambahKolom(db, 'kas_akun', 'perusahaan_id', 'INTEGER');
  tambahKolom(db, 'kas_akun', 'bersama', 'INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE kas_akun SET perusahaan_id = (SELECT MIN(id) FROM perusahaan) WHERE perusahaan_id IS NULL AND bersama = 0');
  for (const tabel of ['hutang_piutang', 'tagihan']) tambahKolom(db, tabel, 'perusahaan_id', 'INTEGER');
  db.exec('UPDATE tagihan SET perusahaan_id = (SELECT p.perusahaan_id FROM po p WHERE p.id = tagihan.po_id) WHERE perusahaan_id IS NULL AND po_id IS NOT NULL');
  for (const tabel of ['hutang_piutang', 'tagihan']) db.exec(`UPDATE ${tabel} SET perusahaan_id = (SELECT MIN(id) FROM perusahaan) WHERE perusahaan_id IS NULL`);
  // Tahap 4: profil tiap perusahaan (untuk dokumen cetak dan pajak), tutup buku per perusahaan, jurnal manual per perusahaan.
  // "pajak" = pengaturan pajak milik perusahaan itu sendiri (JSON); kosong = ikut pengaturan bawaan.
  for (const k of ['alamat', 'telepon', 'email', 'npwp', 'logo', 'tutup_sampai', 'pajak']) tambahKolom(db, 'perusahaan', k, 'TEXT');
  for (const k of ['alamat', 'telepon', 'email', 'npwp']) {
    db.prepare(`UPDATE perusahaan SET ${k} = (SELECT nilai FROM pengaturan WHERE kunci = ?) WHERE ${k} IS NULL AND id = (SELECT MIN(id) FROM perusahaan)`).run(`perusahaan_${k}`);
  }
  tambahKolom(db, 'jurnal', 'perusahaan_id', 'INTEGER');
  db.exec('UPDATE jurnal SET perusahaan_id = (SELECT MIN(id) FROM perusahaan) WHERE perusahaan_id IS NULL');
  for (const [jenis, tabel] of [['pengeluaran', 'pengeluaran'], ['rutin', 'biaya_rutin'], ['karyawan', 'karyawan']]) {
    db.exec(`INSERT INTO bagian (jenis, ref_id, perusahaan_id, persen) SELECT '${jenis}', t.id, (SELECT MIN(id) FROM perusahaan), 100 FROM ${tabel} t
      WHERE NOT EXISTS (SELECT 1 FROM bagian g WHERE g.jenis = '${jenis}' AND g.ref_id = t.id)`);
  }
  // Pesanan yang barangnya sudah keluar SEBELUM fitur dus ada ditandai "sudah dicatat" tanpa dus,
  // supaya stok dus tidak tiba-tiba terpotong mundur untuk pesanan lama.
  if (tambahKolom(db, 'orders', 'kemasan_dicatat', 'INTEGER NOT NULL DEFAULT 0')) db.exec('UPDATE orders SET kemasan_dicatat = 1 WHERE ambil_pada IS NOT NULL');
  // Tanda isi pesanan saat barangnya dicatat keluar (lihat kebutuhan_pesanan). Pesanan yang sudah keluar sebelum
  // fitur ini ada dipotret sekarang, sekali saja, dengan aturan SKU yang berlaku saat ini.
  // potretPesananLama async (memakai layanan stok) sedangkan bukaDb sinkron: ia berjalan atas pegangan sinkron mentah dan
  // selesai sesudah bukaDb kembali. Pemanggil yang memakai database lama menunggu `db.siap` dulu (server.js, alat-info.js).
  const siap = tambahKolom(db, 'orders', 'barang_tanda', 'TEXT') ? require('./layanan-stok').potretPesananLama(db) : Promise.resolve();
  // Pesanan "Booking" Shopee (lewat Desty): belum punya nomor pesanan, dicatat dengan nomor booking-nya.
  tambahKolom(db, 'orders', 'booking', 'INTEGER NOT NULL DEFAULT 0');
  // Retur dari Desty: ada retur barang / tukar yang masih berlaku; atau hanya uang kembali (tidak ada barang yang ditunggu).
  tambahKolom(db, 'orders', 'retur_desty', 'INTEGER NOT NULL DEFAULT 0');
  tambahKolom(db, 'orders', 'retur_tanpa_barang', 'INTEGER NOT NULL DEFAULT 0');
  tambahKolom(db, 'orders', 'retur_tb_pada', 'TEXT'); // kapan uang kembali tanpa barang itu selesai (dasar tanggal ruginya)
  // Akun pengembang: yang boleh mengisi menu Info Terbaru. Ditetapkan lewat alat baris perintah (src/alat-info.js).
  tambahKolom(db, 'pengguna', 'pengembang', 'INTEGER NOT NULL DEFAULT 0');
  // Database lama yang sudah ditandai PKP dianggap sudah menjalankan pajak.
  if (!db.prepare("SELECT 1 AS x FROM pengaturan WHERE kunci = 'pajak_aktif'").get()
    && db.prepare("SELECT 1 AS x FROM pengaturan WHERE kunci = 'pajak_pkp' AND nilai = '1'").get()) {
    db.prepare("INSERT INTO pengaturan (kunci, nilai) VALUES ('pajak_aktif', '1')").run();
  }
  const isi = db.prepare('INSERT OR IGNORE INTO pengaturan (kunci, nilai) VALUES (?, ?)');
  for (const [k, v] of Object.entries(BAWAAN)) isi.run(k, v);
  // Dua peran bawaan. Admin selalu boleh semuanya dan tidak bisa diubah (supaya tidak terkunci dari luar).
  const peran = db.prepare('INSERT OR IGNORE INTO peran (kunci, nama, izin, tetap) VALUES (?, ?, ?, ?)');
  require('./layanan-pengeluaran').siapkanKategori(db);
  peran.run('admin', 'Admin', '[]', 1);
  peran.run('karyawan', 'Karyawan', JSON.stringify(IZIN_KARYAWAN), 0);
  // Menu Gudang dan Pembelian yang dulu bertanda "segera" kini sudah ada: centang lamanya dipindahkan ke kunci baru.
  const GANTI_IZIN = {
    'segera/barang-masuk': 'barang-masuk', 'segera/stok-opname': 'opname', 'segera/lokasi-rak': 'lokasi', 'segera/barang-rijek': 'rijek',
    'segera/pemasok': 'pemasok', 'segera/pengajuan-pembelian': 'pengajuan', 'segera/purchase-order': 'purchase-order',
    'segera/tagihan-pemasok': 'tagihan-pemasok', 'segera/retur-pemasok': 'retur-pemasok', 'segera/kas-bank': 'kas-bank',
    'segera/pengeluaran': 'pengeluaran', 'segera/hutang-piutang': 'hutang-piutang',
    'segera/jurnal': 'buku-besar', 'segera/laporan-keuangan': 'laporan-keuangan', 'segera/pajak': 'pajak',
    'segera/karyawan': 'karyawan', 'segera/absensi': 'absensi', 'segera/cuti': 'cuti', 'segera/lembur': 'lembur',
    'segera/penggajian': 'penggajian', 'segera/kasbon': 'kasbon', 'segera/kinerja': 'kinerja',
  };
  for (const p of db.prepare("SELECT id, izin FROM peran WHERE izin LIKE '%segera/%'").all()) {
    let izin; try { izin = JSON.parse(p.izin); } catch (e) { continue; }
    if (!Array.isArray(izin) || !izin.some((k) => GANTI_IZIN[k])) continue;
    db.prepare('UPDATE peran SET izin = ? WHERE id = ?').run(JSON.stringify([...new Set(izin.map((k) => GANTI_IZIN[k] || k))]), p.id);
  }
  // Sekali saja: tombol Masuk/Keluar di Stok Barang pindah ke menu Stok Masuk / Stok Keluar, jadi peran yang boleh
  // membuka Stok Barang ikut boleh membuka keduanya. Penanda di pengaturan supaya centang yang dilepas admin tidak kembali.
  if (!db.prepare("SELECT 1 AS x FROM pengaturan WHERE kunci = 'migrasi_izin_stok_gerak'").get()) {
    for (const p of db.prepare('SELECT id, izin FROM peran').all()) {
      let izin; try { izin = JSON.parse(p.izin); } catch (e) { continue; }
      if (Array.isArray(izin) && izin.includes('stok')) db.prepare('UPDATE peran SET izin = ? WHERE id = ?').run(JSON.stringify([...new Set([...izin, 'stok-masuk', 'stok-keluar'])]), p.id);
    }
    db.prepare("INSERT INTO pengaturan (kunci, nilai) VALUES ('migrasi_izin_stok_gerak', '1')").run();
  }
  // Sekali saja: menu Laporan untuk peran yang sudah boleh membuka salah satu laporan asalnya.
  if (!db.prepare("SELECT 1 AS x FROM pengaturan WHERE kunci = 'migrasi_izin_laporan'").get()) {
    for (const p of db.prepare('SELECT id, izin FROM peran').all()) {
      let izin; try { izin = JSON.parse(p.izin); } catch (e) { continue; }
      if (Array.isArray(izin) && izin.some((k) => ['purchase-order', 'kasir-laporan', 'mutasi', 'pesanan'].includes(k))) db.prepare('UPDATE peran SET izin = ? WHERE id = ?').run(JSON.stringify([...new Set([...izin, 'laporan'])]), p.id);
    }
    db.prepare("INSERT INTO pengaturan (kunci, nilai) VALUES ('migrasi_izin_laporan', '1')").run();
  }
  // Modul Laporan 4 kelompok: Inventaris (stok, opname) dan Retur Marketplace (retur) juga memakai menu Laporan.
  if (!db.prepare("SELECT 1 AS x FROM pengaturan WHERE kunci = 'migrasi_izin_laporan_2'").get()) {
    for (const p of db.prepare('SELECT id, izin FROM peran').all()) {
      let izin; try { izin = JSON.parse(p.izin); } catch (e) { continue; }
      if (Array.isArray(izin) && izin.some((k) => ['stok', 'opname', 'retur'].includes(k))) db.prepare('UPDATE peran SET izin = ? WHERE id = ?').run(JSON.stringify([...new Set([...izin, 'laporan'])]), p.id);
    }
    db.prepare("INSERT INTO pengaturan (kunci, nilai) VALUES ('migrasi_izin_laporan_2', '1')").run();
  }
  // Menu baru Kasir > Pelanggan: peran yang sudah memakai kasir ikut mendapatkannya.
  if (!db.prepare("SELECT 1 AS x FROM pengaturan WHERE kunci = 'migrasi_izin_pelanggan'").get()) {
    for (const p of db.prepare('SELECT id, izin FROM peran').all()) {
      let izin; try { izin = JSON.parse(p.izin); } catch (e) { continue; }
      if (Array.isArray(izin) && izin.some((k) => ['kasir', 'kasir-laporan'].includes(k))) db.prepare('UPDATE peran SET izin = ? WHERE id = ?').run(JSON.stringify([...new Set([...izin, 'pelanggan'])]), p.id);
    }
    db.prepare("INSERT INTO pengaturan (kunci, nilai) VALUES ('migrasi_izin_pelanggan', '1')").run();
  }
  return bungkusAsync(db, siap);
}

// Promise hasil query. `then` dipanggil oleh await / .then / .catch / .finally; yang tidak pernah dipanggil = lupa await.
class Janji extends Promise {
  static get [Symbol.species]() { return Promise; }
  then(...a) { this.dipakai = true; return super.then(...a); }
}

/**
 * Wajah async di atas DatabaseSync yang sama: get/all/run/exec mengembalikan Promise yang langsung selesai (SQLite tetap
 * sinkron, jadi tidak ada permintaan lain yang bisa menyela di tengah transaksi). Promise yang tidak ditunggu sampai
 * setImmediate berikutnya dicetak dan dicatat di `lupaAwait`. `mentah` = pegangan sinkron (untuk salin-ke-pg dan uji).
 */
function bungkusAsync(mentah, siap) {
  const lupaAwait = [];
  let periksa = [];
  const janji = (kerja) => {
    const p = new Janji((ok) => ok(kerja())); // galat SQL menjadi penolakan
    if (process.env.DETEKTOR_AWAIT !== '1') return p; // detektor hanya untuk uji: stack per query itu mahal
    p.asal = new Error('Query tanpa await').stack;
    if (!periksa.length) {
      setImmediate(() => {
        for (const q of periksa) if (!q.dipakai) { console.error('Query tanpa await', q.asal); lupaAwait.push(q.asal); }
        if (lupaAwait.length > 100) lupaAwait.splice(0, lupaAwait.length - 100); // paling baru yang disimpan
        periksa = [];
      });
    }
    periksa.push(p);
    return p;
  };
  return {
    mentah, siap, lupaAwait,
    prepare(sql) {
      const s = mentah.prepare(sql);
      return { get: (...p) => janji(() => s.get(...p)), all: (...p) => janji(() => s.all(...p)), run: (...p) => janji(() => s.run(...p)) };
    },
    exec: (sql) => janji(() => mentah.exec(sql)),
  };
}

function pisahBarangPerPerusahaan(db) {
  const kolom = db.prepare('PRAGMA table_info(barang)').all();
  if (kolom.some((k) => k.name === 'perusahaan_id')) return false;
  const definisi = kolom.map((k) => {
    if (k.name === 'id') return 'id INTEGER PRIMARY KEY AUTOINCREMENT';
    if (k.name === 'kode') return 'kode TEXT NOT NULL COLLATE NOCASE';
    return `${k.name} ${k.type || ''}${k.notnull ? ' NOT NULL' : ''}${k.dflt_value !== null ? ` DEFAULT ${k.dflt_value}` : ''}`;
  });
  const nama = kolom.map((k) => k.name).join(', ');
  // Kunci asing dimatikan sebentar: tabel lama dibuang dan tabel baru memakai nama yang sama, jadi rujukan dari
  // tabel lain (mutasi stok, dokumen) kembali menunjuk ke tabel barang yang baru.
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE barang_baru (${definisi.join(', ')}, perusahaan_id INTEGER, UNIQUE (kode, perusahaan_id))`);
    db.exec(`INSERT INTO barang_baru (${nama}, perusahaan_id) SELECT ${nama}, (SELECT MIN(id) FROM perusahaan) FROM barang`);
    db.exec('DROP TABLE barang');
    db.exec('ALTER TABLE barang_baru RENAME TO barang');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
  const rusak = db.prepare('PRAGMA foreign_key_check').all();
  if (rusak.length) throw new Error(`Penyusunan ulang tabel barang meninggalkan ${rusak.length} rujukan yang putus.`);
  return true;
}

function tambahKolom(db, tabel, kolom, jenis) {
  const ada = db.prepare(`PRAGMA table_info(${tabel})`).all().some((k) => k.name === kolom);
  if (!ada) db.exec(`ALTER TABLE ${tabel} ADD COLUMN ${kolom} ${jenis}`);
  return !ada;
}

/** Jalankan beberapa perubahan sekaligus: kalau satu gagal, semuanya dibatalkan. */
async function transaksi(db, kerja) {
  await db.exec('BEGIN');
  let hasil;
  try {
    hasil = await kerja();
    await db.exec('COMMIT');
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
  return hasil;
}

/** Bagian dari transaksi yang bisa dibatalkan sendiri tanpa membatalkan sisanya. */
async function titikSimpan(db, nama, kerja) {
  await db.exec(`SAVEPOINT ${nama}`);
  try {
    const hasil = await kerja();
    await db.exec(`RELEASE ${nama}`);
    return hasil;
  } catch (e) {
    await db.exec(`ROLLBACK TO ${nama}`);
    await db.exec(`RELEASE ${nama}`);
    throw e;
  }
}

async function ambilPengaturan(db) {
  const hasil = { ...BAWAAN };
  for (const r of await db.prepare('SELECT kunci, nilai FROM pengaturan').all()) hasil[r.kunci] = r.nilai;
  return {
    batas_hari_cair: Math.max(1, parseInt(hasil.batas_hari_cair, 10) || 30),
    batas_hari_retur: Math.max(1, parseInt(hasil.batas_hari_retur, 10) || 21),
    tema: DAFTAR_TEMA.includes(hasil.tema) ? hasil.tema : DAFTAR_TEMA[0],
    simpan_video_hari: Math.max(0, parseInt(hasil.simpan_video_hari, 10) || 0),
  };
}

/** Nilai mentah satu pengaturan (teks), misalnya untuk profil perusahaan. */
async function nilaiPengaturan(db, kunci) {
  const r = await db.prepare('SELECT nilai FROM pengaturan WHERE kunci = ?').get(kunci);
  return r ? r.nilai : (BAWAAN[kunci] ?? '');
}

async function simpanPengaturan(db, kunci, nilai) {
  if (!(kunci in BAWAAN)) throw new Error('Pengaturan tidak dikenal.');
  await db.prepare('INSERT INTO pengaturan (kunci, nilai) VALUES (?, ?) ON CONFLICT(kunci) DO UPDATE SET nilai = excluded.nilai')
    .run(kunci, String(nilai));
}

module.exports = { bukaDb, transaksi, titikSimpan, ambilPengaturan, simpanPengaturan, nilaiPengaturan, DAFTAR_TEMA };
