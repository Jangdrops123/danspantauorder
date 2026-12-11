const video = require('./layanan-video');
const perusahaan = require('./layanan-perusahaan');
const { bacaHalaman } = require('./halaman');

/**
 * Alamat API untuk video bukti. Dipasang setelah pemeriksaan "sudah masuk".
 * `butuh(...)` = penjaga hak akses: lolos kalau akun punya salah satu menu yang disebut.
 */
function pasangRuteVideo(r, db, folder, butuh) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  // Merekam saat QC & packing perlu menu Scan Gudang; merekam retur perlu menu Retur.
  const bolehRekam = (req, res, next) => butuh(req.params.jenis === 'retur' ? 'retur' : 'scan')(req, res, next);
  const bolehLihat = butuh('video', 'pesanan', 'beranda', 'retur', 'scan');

  // Isi permintaan = file videonya langsung (bukan formulir), supaya rekaman besar
  // ditulis ke disk sedikit demi sedikit dan tidak memenuhi memori.
  r.post('/video/:jenis/:id', bolehRekam, async (req, res) => {
    const v = await video.simpanVideo(db, folder, {
      orderId: id(req),
      jenis: req.params.jenis,
      tipe: req.headers['content-type'],
      aliran: req,
      durasi: req.query.durasi,
      oleh: req.pengguna.nama,
    });
    res.json(v);
  });

  r.get('/order/:id/video', bolehLihat, async (req, res) => {
    // Pesanan perusahaan lain diperlakukan seperti tidak ada.
    if (!await perusahaan.milikOrder(db, id(req), req.lingkup)) return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    res.json(await video.videoOrder(db, id(req)));
  });
  r.get('/video-ringkasan', butuh('video'), async (req, res) => res.json(await video.ringkasanVideo(db)));
  r.get('/video-daftar', butuh('video'), async (req, res) => res.json(await video.daftarVideo(db, {
    cari: String(req.query.cari || ''), jenis: String(req.query.jenis || ''), ...bacaHalaman(req.query), lingkup: req.lingkup,
  })));

  r.get('/video/:id/file', bolehLihat, async (req, res) => {
    // Video milik pesanan perusahaan lain diperlakukan seperti tidak ada (disaring di lokasiVideo).
    const v = await video.lokasiVideo(db, folder, id(req), req.lingkup);
    if (!v) return res.status(404).json({ pesan: 'Video tidak ditemukan.' });
    const unduh = req.query.unduh === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${unduh}; filename="${v.nama_file}"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(v.lokasi);
  });
}

module.exports = { pasangRuteVideo };
