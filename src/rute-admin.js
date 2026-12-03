const multer = require('multer');
const auth = require('./auth');
const peran = require('./layanan-peran');
const profil = require('./layanan-profil');
const { daftarRiwayat } = require('./riwayat');

const unggahLogo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });

/** Bagian yang boleh dibuka tanpa masuk: logo perusahaan (tampil di layar masuk). */
function pasangRuteUmum(r, db, folderLogo) {
  r.get('/logo', (req, res) => {
    const lokasi = profil.lokasiLogo(db, folderLogo);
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
  r.post('/sandi-saya', (req, res) => {
    const kunci = `akun-${req.pengguna.id}`;
    if (pembatasSandi.diblokir(kunci)) return res.status(429).json({ pesan: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
    try {
      auth.gantiSandiSendiri(db, req.pengguna.id, req.body.lama, req.body.baru, auth.bacaKuki(req));
    } catch (e) {
      if (/lama salah/.test(e.message)) pembatasSandi.gagal(kunci);
      throw e;
    }
    pembatasSandi.berhasil(kunci);
    res.json({ ok: true });
  });

  // ---------- Hak akses ----------
  r.get('/peran', khususAdmin, (req, res) => res.json(peran.daftarPeran(db)));
  r.post('/peran', khususAdmin, (req, res) => {
    peran.buatPeran(db, { nama: req.body.nama, izin: req.body.izin || [] });
    res.json(peran.daftarPeran(db));
  });
  r.post('/peran/:id', khususAdmin, (req, res) => {
    peran.ubahPeran(db, id(req), { nama: req.body.nama, izin: req.body.izin });
    res.json(peran.daftarPeran(db));
  });
  r.post('/peran/:id/hapus', khususAdmin, (req, res) => {
    peran.hapusPeran(db, id(req));
    res.json(peran.daftarPeran(db));
  });

  // ---------- Profil perusahaan ----------
  r.get('/profil', khususAdmin, (req, res) => res.json(profil.ambilProfil(db)));
  r.post('/profil', khususAdmin, (req, res) => res.json(profil.simpanProfil(db, req.body)));
  r.post('/profil/logo', khususAdmin, unggahLogo.single('file'), (req, res) => {
    profil.simpanLogo(db, folderLogo, req.file && req.file.buffer);
    res.json(profil.ambilProfil(db));
  });
  r.post('/profil/logo/hapus', khususAdmin, (req, res) => {
    profil.hapusLogo(db, folderLogo);
    res.json(profil.ambilProfil(db));
  });

  // ---------- Riwayat perubahan ----------
  r.get('/riwayat', khususAdmin, (req, res) => res.json(daftarRiwayat(db, { cari: String(req.query.cari || ''), halaman: req.query.halaman, lihatNama: require('./layanan-info').pengembang(db, req.pengguna.id) })));
}

module.exports = { pasangRuteUmum, pasangRuteAdmin };
