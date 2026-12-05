CREATE TABLE pengguna (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nama TEXT NOT NULL,
  sandi TEXT NOT NULL,
  peran TEXT NOT NULL DEFAULT 'karyawan',
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
, semua_perusahaan INTEGER NOT NULL DEFAULT 0, pengembang INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sesi (
  token TEXT PRIMARY KEY,
  pengguna_id INTEGER NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  kedaluwarsa INTEGER NOT NULL
);
CREATE TABLE orders (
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
  diubah TEXT NOT NULL, toko_id INTEGER, kas_cair REAL, packing_pada TEXT, packing_oleh TEXT, siap_pada TEXT, siap_oleh TEXT, dikirim_pada TEXT, dikirim_oleh TEXT, batal_gudang_pada TEXT, batal_gudang_oleh TEXT, ambil_pada TEXT, ambil_oleh TEXT, kemasan_dicatat INTEGER NOT NULL DEFAULT 0, barang_tanda TEXT, booking INTEGER NOT NULL DEFAULT 0, retur_desty INTEGER NOT NULL DEFAULT 0, retur_tanpa_barang INTEGER NOT NULL DEFAULT 0, retur_tb_pada TEXT,
  UNIQUE (marketplace, no_pesanan)
);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  nama_produk TEXT,
  variasi TEXT,
  sku TEXT,
  jumlah INTEGER NOT NULL DEFAULT 1,
  harga REAL NOT NULL DEFAULT 0
);
CREATE TABLE unggahan (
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
, toko TEXT);
CREATE TABLE log_scan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL,
  kode TEXT NOT NULL,
  hasil TEXT NOT NULL,
  order_id INTEGER,
  oleh TEXT,
  pada TEXT NOT NULL
);
CREATE TABLE toko (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  marketplace TEXT NOT NULL,
  nama TEXT NOT NULL COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL, akun_kas_id INTEGER, kas_mulai TEXT, perusahaan_id INTEGER,
  UNIQUE (marketplace, nama)
);
CREATE TABLE video (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  jenis TEXT NOT NULL,
  nama_file TEXT NOT NULL,
  ukuran INTEGER NOT NULL DEFAULT 0,
  durasi INTEGER NOT NULL DEFAULT 0,
  oleh TEXT,
  pada TEXT NOT NULL
);
CREATE TABLE barang (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode TEXT NOT NULL COLLATE NOCASE,
  nama TEXT,
  modal REAL NOT NULL DEFAULT 0,
  stok_min INTEGER NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL,
  perusahaan_id INTEGER, lokasi_id INTEGER, harga_beli_terakhir REAL, foto TEXT, barcode TEXT, jenis TEXT NOT NULL DEFAULT 'satuan', satuan TEXT NOT NULL DEFAULT 'pcs', kategori TEXT, harga_jual REAL NOT NULL DEFAULT 0, kemasan_id INTEGER, dihapus_pada TEXT, dihapus_oleh TEXT,
  UNIQUE (kode, perusahaan_id)
);
CREATE TABLE mutasi_stok (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  jenis TEXT NOT NULL,
  slot TEXT,
  order_id INTEGER,
  catatan TEXT,
  oleh TEXT,
  pada TEXT NOT NULL
, modal REAL, biaya INTEGER NOT NULL DEFAULT 0);
CREATE TABLE modal_pesanan (
  order_id INTEGER NOT NULL,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  modal REAL NOT NULL,
  pada TEXT NOT NULL,
  PRIMARY KEY (order_id, barang_id)
);
CREATE TABLE peran (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kunci TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  izin TEXT NOT NULL DEFAULT '[]',
  tetap INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE lokasi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nama TEXT,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE TABLE terima (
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
, catatan_harga TEXT, po_id INTEGER, perusahaan_id INTEGER);
CREATE TABLE terima_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  terima_id INTEGER NOT NULL REFERENCES terima(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  harga REAL
, modal_sesudah REAL, harga_terakhir_sebelum REAL, modal_sebelum REAL);
CREATE TABLE opname (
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
, perusahaan_id INTEGER);
CREATE TABLE opname_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opname_id INTEGER NOT NULL REFERENCES opname(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  stok_sistem INTEGER NOT NULL,
  hitung INTEGER,
  dihitung_oleh TEXT,
  UNIQUE (opname_id, barang_id)
);
CREATE TABLE rijek (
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
, hasil REAL, retur_beli_id INTEGER);
CREATE TABLE rijek_foto (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rijek_id INTEGER NOT NULL,
  file TEXT NOT NULL,
  dibuat_oleh TEXT,
  dibuat TEXT NOT NULL
);
CREATE TABLE bundle_isi (
  bundle_id INTEGER NOT NULL REFERENCES barang(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (bundle_id, barang_id)
);
CREATE TABLE kebutuhan_pesanan (
  order_id INTEGER NOT NULL,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  PRIMARY KEY (order_id, barang_id)
);
CREATE TABLE kemasan_pesanan (
  order_id INTEGER NOT NULL,
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  PRIMARY KEY (order_id, barang_id)
);
CREATE TABLE sku_tunggu (
  perusahaan_id INTEGER,
  sku TEXT NOT NULL COLLATE NOCASE,
  data TEXT NOT NULL,
  pada TEXT NOT NULL,
  UNIQUE (sku, perusahaan_id)
);
CREATE TABLE barang_lokasi_lain (
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  lokasi_id INTEGER NOT NULL REFERENCES lokasi(id),
  PRIMARY KEY (barang_id, lokasi_id)
);
CREATE TABLE pemasok (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kontak TEXT, telepon TEXT, email TEXT, alamat TEXT, rekening TEXT,
  termin_hari INTEGER NOT NULL DEFAULT 0,
  catatan TEXT,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE TABLE pengajuan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  catatan TEXT,
  status TEXT NOT NULL DEFAULT 'diajukan',
  dibuat_oleh TEXT, dibuat TEXT NOT NULL,
  diputus_oleh TEXT, diputus_pada TEXT, catatan_putus TEXT,
  po_id INTEGER
, perusahaan_id INTEGER);
CREATE TABLE pengajuan_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pengajuan_id INTEGER NOT NULL REFERENCES pengajuan(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  catatan TEXT
);
CREATE TABLE po (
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
, ppn_persen REAL NOT NULL DEFAULT 0, harga_termasuk_ppn INTEGER NOT NULL DEFAULT 0, induk_id INTEGER, perusahaan_id INTEGER);
CREATE TABLE po_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  po_id INTEGER NOT NULL REFERENCES po(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  harga REAL
, catatan TEXT);
CREATE TABLE tagihan (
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
, ppn REAL NOT NULL DEFAULT 0, no_faktur_pajak TEXT, perusahaan_id INTEGER);
CREATE TABLE tagihan_bayar (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tagihan_id INTEGER NOT NULL REFERENCES tagihan(id),
  tanggal TEXT NOT NULL,
  jumlah REAL NOT NULL,
  cara TEXT NOT NULL,
  catatan TEXT,
  oleh TEXT, dibuat TEXT NOT NULL,
  retur_beli_id INTEGER
);
CREATE TABLE retur_beli (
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
, perusahaan_id INTEGER);
CREATE TABLE retur_beli_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  retur_id INTEGER NOT NULL REFERENCES retur_beli(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  harga REAL,
  rijek_id INTEGER
);
CREATE TABLE transfer_stok (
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
CREATE TABLE transfer_stok_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transfer_id INTEGER NOT NULL REFERENCES transfer_stok(id),
  kode TEXT NOT NULL,
  barang_dari_id INTEGER NOT NULL REFERENCES barang(id),
  barang_ke_id INTEGER,
  jumlah INTEGER NOT NULL,
  dikirim INTEGER, harga REAL, hpp_pengirim REAL,
  diterima INTEGER
);
CREATE TABLE kas_akun (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  jenis TEXT NOT NULL,
  nomor TEXT,
  saldo_awal REAL NOT NULL DEFAULT 0,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
, perusahaan_id INTEGER, bersama INTEGER NOT NULL DEFAULT 0);
CREATE TABLE kas_mutasi (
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
CREATE TABLE bagian (
  jenis TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL REFERENCES perusahaan(id),
  persen REAL NOT NULL,
  PRIMARY KEY (jenis, ref_id, perusahaan_id)
);
CREATE TABLE pola_bagi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE kas_bagi (
  mutasi_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL,
  jumlah REAL NOT NULL,
  PRIMARY KEY (mutasi_id, perusahaan_id)
);
CREATE TABLE kas_awal (
  akun_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL,
  jumlah REAL NOT NULL,
  PRIMARY KEY (akun_id, perusahaan_id)
);
CREATE TABLE lampiran (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  file TEXT NOT NULL,
  nama_asli TEXT, ukuran INTEGER, tipe TEXT,
  oleh TEXT, dibuat TEXT NOT NULL
);
CREATE TABLE biaya_kategori (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE biaya_rutin (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  kategori_id INTEGER NOT NULL REFERENCES biaya_kategori(id),
  penerima TEXT,
  jumlah REAL NOT NULL,
  tanggal_hari INTEGER NOT NULL DEFAULT 1,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE TABLE pengeluaran (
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
, ppn REAL NOT NULL DEFAULT 0, no_faktur_pajak TEXT);
CREATE TABLE hutang_piutang (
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
, karyawan_id INTEGER, cicilan REAL NOT NULL DEFAULT 0, perusahaan_id INTEGER);
CREATE TABLE pelunasan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jenis TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  tanggal TEXT NOT NULL,
  jumlah REAL NOT NULL,
  catatan TEXT,
  oleh TEXT, dibuat TEXT NOT NULL
, bunga_id INTEGER);
CREATE TABLE jurnal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nomor TEXT NOT NULL UNIQUE,
  tanggal TEXT NOT NULL,
  keterangan TEXT NOT NULL,
  batal INTEGER NOT NULL DEFAULT 0,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL
, perusahaan_id INTEGER);
CREATE TABLE jurnal_baris (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jurnal_id INTEGER NOT NULL REFERENCES jurnal(id),
  akun TEXT NOT NULL,
  debit REAL NOT NULL DEFAULT 0,
  kredit REAL NOT NULL DEFAULT 0
);
CREATE TABLE akun_buku (
  kode TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  kelompok TEXT NOT NULL,
  aktif INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE bank_baris (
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
CREATE TABLE karyawan (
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
CREATE TABLE absensi (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  karyawan_id INTEGER NOT NULL REFERENCES karyawan(id),
  tanggal TEXT NOT NULL,
  masuk TEXT, pulang TEXT,
  status TEXT NOT NULL DEFAULT 'hadir',
  terlambat INTEGER NOT NULL DEFAULT 0,
  catatan TEXT, oleh TEXT,
  UNIQUE (karyawan_id, tanggal)
);
CREATE TABLE cuti (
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
CREATE TABLE lembur (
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
CREATE TABLE kasbon_ajuan (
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
CREATE TABLE gaji_periode (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bulan TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'draf',
  pengeluaran_id INTEGER, tanggal_bayar TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL,
  final_oleh TEXT, final_pada TEXT
);
CREATE TABLE gaji_slip (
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
CREATE TABLE gaji_potong (
  periode_id INTEGER NOT NULL,
  pelunasan_id INTEGER NOT NULL
);
CREATE TABLE perusahaan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL UNIQUE COLLATE NOCASE,
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
, alamat TEXT, telepon TEXT, email TEXT, npwp TEXT, logo TEXT, tutup_sampai TEXT, pajak TEXT);
CREATE TABLE pengguna_perusahaan (
  pengguna_id INTEGER NOT NULL,
  perusahaan_id INTEGER NOT NULL REFERENCES perusahaan(id),
  PRIMARY KEY (pengguna_id, perusahaan_id)
);
CREATE TABLE pos_jaga (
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
CREATE TABLE pos_jual (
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
, pelanggan_id INTEGER);
CREATE TABLE pelanggan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  hp TEXT NOT NULL DEFAULT '',
  catatan TEXT NOT NULL DEFAULT '',
  aktif INTEGER NOT NULL DEFAULT 1,
  dibuat TEXT NOT NULL
);
CREATE TABLE pos_jual_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jual_id INTEGER NOT NULL REFERENCES pos_jual(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  kode TEXT, nama TEXT, satuan TEXT,
  jumlah INTEGER NOT NULL,
  harga REAL NOT NULL,
  hpp REAL NOT NULL DEFAULT 0
, harga_master REAL);
CREATE TABLE pos_keluar (
  jual_id INTEGER NOT NULL REFERENCES pos_jual(id),
  barang_id INTEGER NOT NULL REFERENCES barang(id),
  jumlah INTEGER NOT NULL,
  PRIMARY KEY (jual_id, barang_id)
);
CREATE TABLE nomor_dokumen (
  jenis TEXT NOT NULL,
  periode TEXT NOT NULL,
  terakhir INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jenis, periode)
);
CREATE TABLE riwayat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pada TEXT NOT NULL,
  oleh TEXT,
  aksi TEXT NOT NULL,
  rincian TEXT
);
CREATE TABLE desty_toko (
  platform TEXT NOT NULL,
  store_id TEXT NOT NULL,
  nama TEXT NOT NULL,
  toko_id INTEGER,
  dilihat TEXT NOT NULL,
  PRIMARY KEY (platform, store_id)
);
CREATE TABLE desty_antre (
  id_desty TEXT PRIMARY KEY,
  diterima TEXT NOT NULL
);
CREATE TABLE desty_retur (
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
CREATE TABLE desty_pesanan (
  id_desty TEXT PRIMARY KEY,
  no_pesanan TEXT NOT NULL,
  marketplace TEXT NOT NULL,
  tanda TEXT NOT NULL,
  diambil TEXT NOT NULL
);
CREATE TABLE info (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  judul TEXT NOT NULL,
  isi TEXT NOT NULL,
  terbit INTEGER NOT NULL DEFAULT 0,
  terbit_pada TEXT,
  lampiran_file TEXT, lampiran_nama TEXT, lampiran_ukuran INTEGER, lampiran_tipe TEXT,
  dibuat_oleh TEXT, dibuat TEXT NOT NULL, diubah TEXT
);
CREATE TABLE info_baca (
  info_id INTEGER NOT NULL,
  pengguna_id INTEGER NOT NULL,
  pada TEXT NOT NULL,
  PRIMARY KEY (info_id, pengguna_id)
);
CREATE TABLE pengaturan (
  kunci TEXT PRIMARY KEY,
  nilai TEXT NOT NULL
);
CREATE INDEX idx_orders_resi ON orders(resi);
CREATE INDEX idx_orders_no ON orders(no_pesanan);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_items_order ON order_items(order_id);
CREATE INDEX idx_log_pada ON log_scan(pada);
CREATE INDEX idx_video_order ON video(order_id);
CREATE INDEX idx_mutasi_barang ON mutasi_stok(barang_id);
CREATE INDEX idx_mutasi_order ON mutasi_stok(order_id);
CREATE INDEX idx_terima_item ON terima_item(terima_id);
CREATE INDEX idx_rijek_order ON rijek(order_id);
CREATE INDEX idx_rijek_foto ON rijek_foto(rijek_id);
CREATE INDEX idx_po_item ON po_item(po_id);
CREATE INDEX idx_tagihan_bayar ON tagihan_bayar(tagihan_id);
CREATE INDEX idx_transfer_item ON transfer_stok_item(transfer_id);
CREATE INDEX idx_kas_mutasi_akun ON kas_mutasi(akun_id);
CREATE INDEX idx_kas_mutasi_sumber ON kas_mutasi(sumber, ref_id);
CREATE INDEX idx_kas_bagi_p ON kas_bagi(perusahaan_id);
CREATE INDEX idx_lampiran ON lampiran(jenis, ref_id);
CREATE INDEX idx_pengeluaran_tanggal ON pengeluaran(tanggal);
CREATE INDEX idx_pelunasan ON pelunasan(jenis, ref_id);
CREATE INDEX idx_jurnal_baris ON jurnal_baris(jurnal_id);
CREATE INDEX idx_bank_baris_mutasi ON bank_baris(kas_mutasi_id);
CREATE INDEX idx_pos_jual_jaga ON pos_jual(jaga_id);
CREATE INDEX idx_pos_jual_waktu ON pos_jual(waktu);
CREATE INDEX idx_pos_item_jual ON pos_jual_item(jual_id);
CREATE INDEX idx_riwayat_pada ON riwayat(pada);
CREATE INDEX idx_desty_retur_order ON desty_retur(order_id);
CREATE INDEX idx_desty_retur_resi ON desty_retur(resi_retur);
CREATE INDEX idx_orders_toko ON orders(toko_id);
