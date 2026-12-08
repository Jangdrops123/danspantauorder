const { bolehModal } = require('./layanan-peran');
// Alamat API halaman Laporan. Tiap jenis laporan hanya untuk akun yang juga boleh membuka menu asalnya;
// HPP / laba hanya untuk akun yang boleh melihat modal (sama dengan menu lain).
const peran = require('./layanan-peran');
const lap = require('./layanan-laporan');

async function pasangRuteLaporan(r, db) {
  const bolehJenis = (req, diminta) => {
    const jenis = Object.hasOwn(lap.ALIAS, diminta) ? lap.ALIAS[diminta] : diminta;
    return peran.boleh(req.izin, 'laporan') && Object.hasOwn(lap.JENIS, jenis) && peran.boleh(req.izin, lap.JENIS[jenis].izin);
  };
  const ambil = (req, batas) => lap.laporan(db, req.params.jenis, { dari: String(req.query.dari || ''), sampai: String(req.query.sampai || ''), perusahaan: req.lingkup, denganHpp: bolehModal(req), batas,
    toko: req.query.toko, pemasok: req.query.pemasok, pelanggan: req.query.pelanggan });
  const jaga = async (req, res, next) => (bolehJenis(req, req.params.jenis) ? next() : res.status(403).json({ pesan: 'Akun ini tidak punya akses ke laporan itu.' }));

  // Tab yang boleh dibuka; dengan ?kelompok= hanya tab kelompok itu (satu sub-menu Laporan).
  r.get('/laporan', async (req, res) => res.json(Object.entries(lap.JENIS)
    .filter(([k, j]) => bolehJenis(req, k) && (!req.query.kelompok || j.kelompok === req.query.kelompok))
    .map(([kunci, j]) => ({ kunci, judul: j.judul, kelompok: j.kelompok, snapshot: !!j.snapshot }))));
  // Isi pilihan filter satu kelompok: await toko (menurut perusahaan yang dibuka), pemasok, pelanggan.
  r.get('/laporan/pilihan', async (req, res) => {
    const kelompok = String(req.query.kelompok || '');
    if (!Object.keys(lap.JENIS).some((k) => lap.JENIS[k].kelompok === kelompok && bolehJenis(req, k))) return res.status(403).json({ pesan: 'Akun ini tidak punya akses ke laporan itu.' });
    const p = req.lingkup;
    const toko = async (offline) => await db.prepare(`SELECT id, nama, marketplace FROM toko WHERE (marketplace = 'offline') = ? AND (? = 0 OR perusahaan_id = ?) ORDER BY marketplace, nama`).all(offline ? 1 : 0, p, p);
    if (kelompok === 'marketplace') return res.json({ toko: await toko(false) });
    if (kelompok === 'offline') return res.json({ toko: await toko(true), pelanggan: await db.prepare('SELECT id, nama, hp FROM pelanggan ORDER BY nama').all() });
    if (kelompok === 'pembelian') return res.json({ pemasok: await db.prepare('SELECT id, nama FROM pemasok ORDER BY nama').all() });
    return res.json({});
  });
  r.get('/laporan/:jenis', jaga, async (req, res) => res.json(await ambil(req, 500)));
  r.get('/laporan/:jenis/excel', jaga, async (req, res) => {
    const l = await ambil(req, 20000);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Laporan-${l.jenis}-${l.periode.dari}_${l.periode.sampai}.xlsx"`);
    const p = req.lingkup > 0 ? await db.prepare('SELECT nama FROM perusahaan WHERE id = ?').get(req.lingkup) : null;
    res.send(lap.bukuExcel(l, { perusahaan: p ? p.nama : 'Semua perusahaan' }));
  });
}

module.exports = { pasangRuteLaporan };
