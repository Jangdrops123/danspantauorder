// Alamat API halaman Laporan. Tiap jenis laporan hanya untuk akun yang juga boleh membuka menu asalnya;
// HPP / laba hanya untuk akun yang boleh melihat modal (sama dengan menu lain).
const peran = require('./layanan-peran');
const lap = require('./layanan-laporan');

function pasangRuteLaporan(r, db) {
  const bolehModal = (req) => req.izin === null || req.izin.includes('keuangan');
  const bolehJenis = (req, diminta) => {
    const jenis = Object.hasOwn(lap.ALIAS, diminta) ? lap.ALIAS[diminta] : diminta;
    return peran.boleh(req.izin, 'laporan') && Object.hasOwn(lap.JENIS, jenis) && peran.boleh(req.izin, lap.JENIS[jenis].izin);
  };
  const ambil = (req, batas) => lap.laporan(db, req.params.jenis, { dari: String(req.query.dari || ''), sampai: String(req.query.sampai || ''), perusahaan: req.lingkup, denganHpp: bolehModal(req), batas });
  const jaga = (req, res, next) => (bolehJenis(req, req.params.jenis) ? next() : res.status(403).json({ pesan: 'Akun ini tidak punya akses ke laporan itu.' }));

  // Tab yang boleh dibuka; dengan ?kelompok= hanya tab kelompok itu (satu sub-menu Laporan).
  r.get('/laporan', (req, res) => res.json(Object.entries(lap.JENIS)
    .filter(([k, j]) => bolehJenis(req, k) && (!req.query.kelompok || j.kelompok === req.query.kelompok))
    .map(([kunci, j]) => ({ kunci, judul: j.judul, kelompok: j.kelompok, snapshot: !!j.snapshot }))));
  r.get('/laporan/:jenis', jaga, (req, res) => res.json(ambil(req, 500)));
  r.get('/laporan/:jenis/excel', jaga, (req, res) => {
    const l = ambil(req, 20000);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Laporan-${l.jenis}-${l.periode.dari}_${l.periode.sampai}.xlsx"`);
    const p = req.lingkup > 0 ? db.prepare('SELECT nama FROM perusahaan WHERE id = ?').get(req.lingkup) : null;
    res.send(lap.bukuExcel(l, { perusahaan: p ? p.nama : 'Semua perusahaan' }));
  });
}

module.exports = { pasangRuteLaporan };
