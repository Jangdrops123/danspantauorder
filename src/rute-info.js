const multer = require('multer');
const { transaksi } = require('./db');
const info = require('./layanan-info');

const unggah = multer({ storage: multer.memoryStorage(), limits: { fileSize: info.UKURAN_MAKS, files: 1 } });

/**
 * Alamat API Info Terbaru. Semua alamat di sini berada di belakang pemeriksaan masuk (lihat rute.js), jadi
 * info dan lampirannya hanya bisa dibuka akun yang sudah masuk. Menulis / mengubah / menghapus: akun pengembang saja.
 */
async function pasangRuteInfo(r, db, folder) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const pengembang = async (req) => await info.pengembang(db, req.pengguna.id);
  const khususPengembang = async (req, res, next) => (await pengembang(req) ? next() : res.status(403).json({ pesan: 'Hanya akun pengembang yang boleh mengisi Info.' }));
  // multer membaca nama file sebagai latin1; kembalikan ke utf8 supaya huruf khusus tidak rusak.
  const berkas = (req) => (req.file ? { buf: req.file.buffer, nama: Buffer.from(req.file.originalname || '', 'latin1').toString('utf8') } : null);

  r.get('/info', async (req, res) => res.json({ pengembang: await pengembang(req), baris: await info.daftar(db, req.pengguna.id, { semua: await pengembang(req) }) }));
  // Yang belum dibaca akun ini: untuk jendela pemberitahuan dan angka di menu.
  r.get('/info/baru', async (req, res) => res.json(await info.belumDibaca(db, req.pengguna.id)));
  r.post('/info/baca', async (req, res) => res.json({ ditandai: await info.tandaiDibaca(db, req.pengguna.id) }));
  r.get('/info/:id/lampiran', async (req, res) => {
    const f = await info.lokasiLampiran(db, folder, id(req), { bolehDraf: await pengembang(req) });
    if (!f) return res.status(404).json({ pesan: 'Lampiran tidak ditemukan.' });
    res.setHeader('Content-Type', f.tipe);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.nama)}`);
    return res.sendFile(f.lokasi);
  });
  r.post('/info', khususPengembang, unggah.single('file'), async (req, res) => res.json ({ id: await transaksi(db, async () => await info.simpan(db, folder, 0, req.body, berkas(req), req.pengguna)) }));
  r.post('/info/:id', khususPengembang, unggah.single('file'), async (req, res) => res.json ({ id: await transaksi(db, async () => await info.simpan(db, folder, id(req), req.body, berkas(req), req.pengguna)) }));
  r.post('/info/:id/hapus', khususPengembang, async (req, res) => res.json({ ok: await info.hapus(db, folder, id(req)) }));
}

module.exports = { pasangRuteInfo };
