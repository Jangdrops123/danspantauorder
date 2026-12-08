const multer = require('multer');
const auth = require('./auth');
const { bacaHalaman } = require('./halaman');
const peran = require('./layanan-peran');
const profil = require('./layanan-profil');
const { daftarRiwayat } = require('./riwayat');

const unggahLogo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });

/** Bagian yang boleh dibuka tanpa masuk: logo perusahaan (tampil di layar masuk). */
function pasangRuteUmum(r, db, folderLogo) {
  r.get('/logo', async (req, res) => {
    const lokasi = await profil.lokasiLogo(db, folderLogo);
    if (!lokasi) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(lokasi);
  });
}

/** Menu Admin: hak akses (peran), profil perusahaan, riwayat perubahan; plus ganti sandi sendiri. */
function pasangRuteAdmin(r, db, khususAdmin, folderLogo) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const pembatasSandi = auth.buatPembatas();

  // Setiap pengguna boleh mengganti kata sandinya sendiri.
  // Sandi lama yang salah dibatasi 8 kali per 15 menit per akun, sama seperti layar masuk.
  r.post('/sandi-saya', async (req, res) => {
    const kunci = `akun-${req.pengguna.id}`;
    if (pembatasSandi.diblokir(kunci)) return res.status(429).json({ pesan: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
    try {
      await auth.gantiSandiSendiri(db, req.pengguna.id, req.body.lama, req.body.baru, auth.bacaKuki(req));
    } catch (e) {
      if (/lama salah/.test(e.message)) pembatasSandi.gagal(kunci);
      throw e;
    }
    pembatasSandi.berhasil(kunci);
    res.json({ ok: true });
  });

  // ---------- Hak akses ----------
  r.get('/peran', khususAdmin, async (req, res) => res.json(await peran.daftarPeran(db)));
  r.post('/peran', khususAdmin, async (req, res) => {
    await peran.buatPeran(db, { nama: req.body.nama, izin: req.body.izin || [] });
    res.json(await peran.daftarPeran(db));
  });
  r.post('/peran/:id', khususAdmin, async (req, res) => {
    await peran.ubahPeran(db, id(req), { nama: req.body.nama, izin: req.body.izin });
    res.json(await peran.daftarPeran(db));
  });
  r.post('/peran/:id/hapus', khususAdmin, async (req, res) => {
    await peran.hapusPeran(db, id(req));
    res.json(await peran.daftarPeran(db));
  });

  // ---------- Profil perusahaan ----------
  r.get('/profil', khususAdmin, async (req, res) => res.json(await profil.ambilProfil(db)));
  r.post('/profil', khususAdmin, async (req, res) => res.json(await profil.simpanProfil(db, req.body)));
  r.post('/profil/logo', khususAdmin, unggahLogo.single('file'), async (req, res) => {
    await profil.simpanLogo(db, folderLogo, req.file && req.file.buffer);
    res.json(await profil.ambilProfil(db));
  });
  r.post('/profil/logo/hapus', khususAdmin, async (req, res) => {
    await profil.hapusLogo(db, folderLogo);
    res.json(await profil.ambilProfil(db));
  });

  // ---------- Riwayat perubahan ----------
  r.get('/riwayat', khususAdmin, async (req, res) => res.json(await daftarRiwayat(db, { cari: String(req.query.cari || ''), ...bacaHalaman(req.query), lihatNama: await require('./layanan-info').pengembang(db, req.pengguna.id) })));
}

module.exports = { pasangRuteUmum, pasangRuteAdmin };
