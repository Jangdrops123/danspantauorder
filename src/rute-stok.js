const { bolehModal } = require('./layanan-peran');
const { bacaHalaman, adaHalaman } = require('./halaman');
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
  // Barang milik perusahaan lain diperlakukan seperti tidak ada.
  r.param('id', async (req, res, next) => {
    if (/^\/stok\/barang\/\d+/.test(req.path) && !await perusahaan.milikBarang(db, id(req), req.lingkup)) return res.status(404).json({ pesan: 'Barang tidak ditemukan.' });
    return next();
  });

  // Dengan ?halaman= (halaman Stok Barang): satu halaman + saringan. Tanpa itu: seluruh daftar (Stok Masuk/Keluar, beranda).
  r.get('/stok', butuh('stok'), async (req, res) => {
    const hasil = await stok.daftarStok(db, { cari: String(req.query.cari || ''), denganModal: bolehModal(req), perusahaan: req.lingkup });
    res.json(adaHalaman(req.query) ? stok.halamanStok(hasil, { saring: String(req.query.saring || ''), kategori: String(req.query.kategori || ''), ...bacaHalaman(req.query) }) : hasil);
  });
  r.get('/stok/mutasi', butuh('mutasi'), async (req, res) => res.json(await stok.semuaMutasi(db, { cari: String(req.query.cari || ''), jenis: String(req.query.jenis || ''), dari: req.query.dari, sampai: req.query.sampai, perusahaan: req.lingkup, ...(adaHalaman(req.query) ? bacaHalaman(req.query) : {}) })));
  r.get('/stok/barang/:id/mutasi', butuh('stok', 'mutasi'), async (req, res) => {
    const m = await stok.riwayatMutasi(db, id(req));
    if (!bolehModal(req)) for (const x of m) delete x.modal;
    res.json(m);
  });

  // Foto produk (opsional). Tampil di semua halaman yang memuat barang, jadi boleh dilihat semua akun yang sudah masuk;
  // dipasang dan dihapus oleh admin.
  r.get('/stok/foto-peta', async (req, res) => res.json(await fotoBarang.petaFoto(db, req.lingkup)));
  r.get('/stok/barang/:id/foto', async (req, res) => {
    const f = await fotoBarang.lokasiFoto(db, folderFotoBarang, id(req));
    if (!f) return res.status(404).json({ pesan: 'Barang ini belum punya foto.' });
    res.setHeader('Content-Type', { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[f.jenis]);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.sendFile(f.lokasi);
  });
  r.post('/stok/barang/:id/foto', khususAdmin, unggahFoto.single('file'), async (req, res) => res.json({ foto: await fotoBarang.simpanFoto(db, folderFotoBarang, id(req), req.file && req.file.buffer) }));
  r.post('/stok/barang/:id/foto/hapus', khususAdmin, async (req, res) => { await fotoBarang.hapusFoto(db, folderFotoBarang, id(req)); res.json({ ok: true }); });

  // Daftar tunggu: SKU dari pesanan / Desty yang belum didaftarkan. Khusus admin.
  r.get('/stok/tunggu', khususAdmin, async (req, res) => res.json(await stok.daftarTunggu(db, req.lingkup)));
  r.post('/stok/tunggu/desty', khususAdmin, async (req, res) => {
    const hasil = await transaksi(db, async () => await master.ambilDariDesty(db, req.body.skus, await perusahaan.kerja(db, req.lingkup), req.pengguna.nama));
    const fotoGagal = await master.unduhFotoSusulan(db, folderFotoBarang, hasil.foto);
    res.json({ dibuat: hasil.dibuat, ditolak: hasil.ditolak, fotoGagal: fotoGagal.length });
  });

  // Barang baru / ubah barang: data dasar (kode, nama, HPP, stok minimum) lalu rinciannya (barcode, jenis, dus, dan lainnya).
  // Barang baru (juga dari Duplikasi dan "Daftarkan manual"): SKU, Kode Item, dan Barcode tidak boleh kembar.
  r.post('/stok/barang', khususAdmin, async (req, res) => res.json({ id: await transaksi(db, async () => {
    const idP = await perusahaan.kerja(db, req.lingkup);
    await master.periksaUnik(db, req.body, idP);
    const b = req.body;
    const idBaru = (await master.simpanBarang(db, { kode: b.kode, nama: b.nama, modal: b.modal, min: b.stok_min }, { perusahaan: idP, oleh: req.pengguna.nama })).id;
    await produk.simpanRincian(db, idBaru, b);
    return idBaru;
  }) }));
  r.post('/stok/barang/massal', khususAdmin, async (req, res) => {
    const { foto, ...h } = await transaksi(db, async () => await master.aksiMassal(db, req.body.ids, String(req.body.aksi || ''), req.lingkup, req.pengguna.nama));
    master.buangFoto(folderFotoBarang, foto); // sesudah transaksi berhasil
    res.json(h);
  });
  r.post('/stok/barang/:id', khususAdmin, async (req, res) => {
    await transaksi(db, async () => { await stok.ubahBarang(db, id(req), req.body); await produk.simpanRincian(db, id(req), req.body); });
    res.json({ ok: true });
  });
  // Menu Gudang > Stok Masuk / Stok Keluar: banyak barang sekaligus. Harga beli hanya dari akun yang boleh melihat HPP.
  r.post('/stok/masuk', butuh('stok-masuk'), async (req, res) => {
    const items = (Array.isArray(req.body.items) ? req.body.items : []).map((i) => ({ ...i, harga: bolehModal(req) ? i.harga : undefined }));
    res.json(await stok.stokMasukBanyak(db, { keterangan: req.body.keterangan, items }, req.pengguna.nama, await perusahaan.kerja(db, req.lingkup)));
  });
  r.post('/stok/keluar', butuh('stok-keluar'), async (req, res) => res.json(await stok.stokKeluarBanyak(db, { alasan: req.body.alasan, biaya: req.body.biaya, items: req.body.items }, req.pengguna.nama, await perusahaan.kerja(db, req.lingkup))));
  r.post('/stok/barang/:id/opname', khususAdmin, async (req, res) => {
    const b = await stok.stokOpname(db, id(req), req.body, req.pengguna.nama);
    res.json({ id: b.id, kode: b.kode, stok: b.stok });
  });

  // Seluruh daftar barang dan bundle sebagai file Excel (bisa diisi lalu di-upload lagi lewat Upload Massal).
  const kirimExcel = (res, nama, isi) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nama}"`);
    res.send(isi);
  };
  r.get('/stok/unduh', khususAdmin, async (req, res) => kirimExcel(res, 'data-produk.xlsx', await produk.eksporExcel(db, req.lingkup)));
  r.get('/stok/bundle/unduh', khususAdmin, async (req, res) => kirimExcel(res, 'daftar-bundle.xlsx', await produk.eksporBundleExcel(db, req.lingkup)));

  r.get('/keuangan', butuh('keuangan'), async (req, res) => res.json(await laporanKeuangan(db, { bulan: req.query.bulan, toko: req.query.toko, perusahaan: req.lingkup })));
}

module.exports = { pasangRuteStok };
