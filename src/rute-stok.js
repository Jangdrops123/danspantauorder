const multer = require('multer');
const stok = require('./layanan-stok');
const { transaksi } = require('./db');
const { laporanKeuangan } = require('./layanan-keuangan');
const fotoBarang = require('./layanan-foto-barang');
const produk = require('./layanan-produk');
const perusahaan = require('./layanan-perusahaan');
const master = require('./layanan-master-barang');

const unggahFoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });

/** Alamat API stok gudang dan keuangan. Dipasang setelah pemeriksaan "sudah masuk". */
function pasangRuteStok(r, db, khususAdmin, butuh, folderFotoBarang) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  // Modal (harga pokok) hanya dikirim ke admin dan ke akun yang boleh membuka Keuangan.
  const bolehModal = (req) => req.izin === null || req.izin.includes('keuangan');
  // Barang milik perusahaan lain diperlakukan seperti tidak ada.
  r.param('id', (req, res, next) => {
    if (/^\/stok\/barang\/\d+/.test(req.path) && !perusahaan.milikBarang(db, id(req), req.lingkup)) return res.status(404).json({ pesan: 'Barang tidak ditemukan.' });
    return next();
  });

  r.get('/stok', butuh('stok'), (req, res) => res.json(stok.daftarStok(db, { cari: String(req.query.cari || ''), denganModal: bolehModal(req), perusahaan: req.lingkup })));
  r.get('/stok/mutasi', butuh('mutasi'), (req, res) => res.json(stok.semuaMutasi(db, { cari: String(req.query.cari || ''), jenis: String(req.query.jenis || ''), dari: req.query.dari, sampai: req.query.sampai, perusahaan: req.lingkup })));
  r.get('/stok/barang/:id/mutasi', butuh('stok', 'mutasi'), (req, res) => {
    const m = stok.riwayatMutasi(db, id(req));
    if (!bolehModal(req)) for (const x of m) delete x.modal;
    res.json(m);
  });

  // Foto produk (opsional). Tampil di semua halaman yang memuat barang, jadi boleh dilihat semua akun yang sudah masuk;
  // dipasang dan dihapus oleh admin.
  r.get('/stok/foto-peta', (req, res) => res.json(fotoBarang.petaFoto(db, req.lingkup)));
  r.get('/stok/barang/:id/foto', (req, res) => {
    const f = fotoBarang.lokasiFoto(db, folderFotoBarang, id(req));
    if (!f) return res.status(404).json({ pesan: 'Barang ini belum punya foto.' });
    res.setHeader('Content-Type', { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[f.jenis]);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.sendFile(f.lokasi);
  });
  r.post('/stok/barang/:id/foto', khususAdmin, unggahFoto.single('file'), (req, res) => res.json({ foto: fotoBarang.simpanFoto(db, folderFotoBarang, id(req), req.file && req.file.buffer) }));
  r.post('/stok/barang/:id/foto/hapus', khususAdmin, (req, res) => { fotoBarang.hapusFoto(db, folderFotoBarang, id(req)); res.json({ ok: true }); });

  // Daftar tunggu: SKU dari pesanan / Desty yang belum didaftarkan. Khusus admin.
  r.get('/stok/tunggu', khususAdmin, (req, res) => res.json(stok.daftarTunggu(db, req.lingkup)));
  r.post('/stok/tunggu/desty', khususAdmin, async (req, res) => {
    const hasil = transaksi(db, () => master.ambilDariDesty(db, req.body.skus, perusahaan.kerja(db, req.lingkup), req.pengguna.nama));
    const fotoGagal = await master.unduhFotoSusulan(db, folderFotoBarang, hasil.foto);
    res.json({ dibuat: hasil.dibuat, ditolak: hasil.ditolak, fotoGagal: fotoGagal.length });
  });

  // Barang baru / ubah barang: data dasar (kode, nama, HPP, stok minimum) lalu rinciannya (barcode, jenis, dus, dan lainnya).
  // Barang baru (juga dari Duplikasi dan "Daftarkan manual"): SKU, Kode Item, dan Barcode tidak boleh kembar.
  // SKU barang yang pernah dihapus dihidupkan lagi (riwayat stoknya tetap).
  r.post('/stok/barang', khususAdmin, (req, res) => res.json({ id: transaksi(db, () => {
    const idP = perusahaan.kerja(db, req.lingkup);
    master.periksaUnik(db, req.body, idP);
    const b = req.body;
    const idBaru = master.simpanBarang(db, { kode: b.kode, nama: b.nama, modal: b.modal, min: b.stok_min }, { perusahaan: idP, oleh: req.pengguna.nama }).id;
    produk.simpanRincian(db, idBaru, b);
    return idBaru;
  }) }));
  r.post('/stok/barang/massal', khususAdmin, (req, res) => res.json(transaksi(db, () => master.aksiMassal(db, req.body.ids, String(req.body.aksi || ''), req.lingkup, req.pengguna.nama))));
  r.post('/stok/barang/:id', khususAdmin, (req, res) => {
    transaksi(db, () => { stok.ubahBarang(db, id(req), req.body); produk.simpanRincian(db, id(req), req.body); });
    res.json({ ok: true });
  });
  // Menu Gudang > Stok Masuk / Stok Keluar: banyak barang sekaligus. Harga beli hanya dari akun yang boleh melihat HPP.
  r.post('/stok/masuk', butuh('stok-masuk'), (req, res) => {
    const items = (Array.isArray(req.body.items) ? req.body.items : []).map((i) => ({ ...i, harga: bolehModal(req) ? i.harga : undefined }));
    res.json(stok.stokMasukBanyak(db, { keterangan: req.body.keterangan, items }, req.pengguna.nama, perusahaan.kerja(db, req.lingkup)));
  });
  r.post('/stok/keluar', butuh('stok-keluar'), (req, res) => res.json(stok.stokKeluarBanyak(db, { alasan: req.body.alasan, biaya: req.body.biaya, items: req.body.items }, req.pengguna.nama, perusahaan.kerja(db, req.lingkup))));
  r.post('/stok/barang/:id/masuk', butuh('stok'), (req, res) => {
    // Harga beli hanya boleh diisi oleh yang berhak melihat modal.
    const isian = { jumlah: req.body.jumlah, catatan: req.body.catatan, modal: bolehModal(req) ? req.body.modal : undefined };
    const b = transaksi(db, () => stok.stokMasuk(db, id(req), isian, req.pengguna.nama));
    res.json({ id: b.id, kode: b.kode, stok: b.stok });
  });
  // Barang keluar manual (di luar pesanan): alasannya wajib, tercatat di Riwayat Keluar-Masuk.
  r.post('/stok/barang/:id/keluar', butuh('stok'), (req, res) => {
    const b = transaksi(db, () => stok.stokKeluar(db, id(req), { jumlah: req.body.jumlah, alasan: req.body.alasan, biaya: req.body.biaya }, req.pengguna.nama));
    res.json({ id: b.id, kode: b.kode, stok: b.stok });
  });
  r.post('/stok/barang/:id/opname', khususAdmin, (req, res) => {
    const b = stok.stokOpname(db, id(req), req.body, req.pengguna.nama);
    res.json({ id: b.id, kode: b.kode, stok: b.stok });
  });

  // Seluruh daftar barang dan bundle sebagai file Excel (bisa diisi lalu di-upload lagi lewat Upload Massal).
  const kirimExcel = (res, nama, isi) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nama}"`);
    res.send(isi);
  };
  r.get('/stok/unduh', khususAdmin, (req, res) => kirimExcel(res, 'data-produk.xlsx', produk.eksporExcel(db, req.lingkup)));
  r.get('/stok/bundle/unduh', khususAdmin, (req, res) => kirimExcel(res, 'daftar-bundle.xlsx', produk.eksporBundleExcel(db, req.lingkup)));

  r.get('/keuangan', butuh('keuangan'), (req, res) => res.json(laporanKeuangan(db, { bulan: req.query.bulan, toko: req.query.toko, perusahaan: req.lingkup })));
}

module.exports = { pasangRuteStok };
