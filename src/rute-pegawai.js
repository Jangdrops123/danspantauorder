const multer = require('multer');
const { transaksi } = require('./db');
const karyawan = require('./layanan-karyawan');
const hadir = require('./layanan-hadir');
const gaji = require('./layanan-gaji');
const rekon = require('./layanan-rekon');
const kas = require('./layanan-kas');

const unggahFile = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

/**
 * Alamat API menu Kepegawaian dan Keuangan > Rekonsiliasi Bank.
 *
 * Dua tingkat akses di Kepegawaian:
 *   - PENGELOLA = admin, atau akun yang boleh membuka menu Data Karyawan. Melihat semua karyawan dan memutuskan pengajuan.
 *   - Akun lain yang boleh membuka Absensi / Cuti / Lembur / Kasbon / Penggajian hanya melihat dan mengajukan
 *     untuk DIRINYA SENDIRI (karyawan yang ditautkan ke akunnya).
 */
function pasangRutePegawai(r, db, khususAdmin, butuh) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const oleh = (req) => req.pengguna.nama;
  const q = (req, k) => String(req.query[k] || '');
  const tx = (kerja) => transaksi(db, kerja);
  const pengelola = (req) => req.izin === null || req.izin.includes('karyawan');
  const khususPengelola = (req, res, next) => (pengelola(req) ? next() : res.status(403).json({ pesan: 'Hanya pengelola kepegawaian yang boleh.' }));
  const saya = (req) => karyawan.dariPengguna(db, req.pengguna.id);
  const ringkasSaya = (k) => (k ? { id: k.id, nama: k.nama, nip: k.nip, jabatan: k.jabatan } : null);
  /** Karyawan sasaran sebuah pengajuan: pengelola boleh memilih siapa pun, yang lain hanya dirinya. */
  const sasaran = (req) => {
    if (pengelola(req) && parseInt(req.body.karyawan_id, 10)) return karyawan.ambil(db, req.body.karyawan_id).id;
    const k = saya(req);
    if (!k) throw new Error('Akun ini belum ditautkan ke data karyawan. Minta pengelola menautkannya di menu Data Karyawan.');
    return k.id;
  };
  /** Pemilik pengajuan boleh membatalkan miliknya selama masih menunggu; selebihnya hanya pengelola. */
  const bolehBatal = (req, baris) => pengelola(req) || (baris.status === 'diajukan' && saya(req) && saya(req).id === baris.karyawan_id);
  const tolak = (res) => res.status(403).json({ pesan: 'Hanya pengelola kepegawaian yang boleh membatalkan pengajuan ini.' });

  const kosong = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  const bagi = require('./layanan-bagi');
  /** Karyawan baru tanpa pilihan perusahaan masuk perusahaan yang sedang dibuka. */
  const denganBagi = (req, baru) => {
    if (!kosong(req.body.bagi)) return { ...req.body, bagi: bagi.rapikan(db, req.body.bagi, { boleh: req.bolehP }) };
    return baru ? { ...req.body, bagi: req.lingkup > 0 ? req.lingkup : undefined } : req.body;
  };
  /** Penggajian memuat karyawan semua perusahaan, jadi dikelola dari tampilan "Semua perusahaan". */
  const semuaSaja = (req, res, next) => (req.lingkup === 0 || db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get().n < 2
    ? next() : res.status(400).json({ pesan: 'Penggajian memuat karyawan semua perusahaan. Buka "Semua perusahaan" di pilihan atas layar.' }));

  /** Saring baris (yang punya karyawan_id) ke karyawan perusahaan yang sedang dibuka. Di tampilan semua perusahaan tidak disaring. */
  const milikLingkup = (req, baris) => {
    if (!(req.lingkup > 0) || !Array.isArray(baris)) return baris;
    const boleh = new Set(karyawan.daftar(db, { perusahaan: req.lingkup }).map((x) => x.id));
    return baris.filter((b) => boleh.has(b.karyawan_id));
  };

  // ---------- Data Karyawan ----------
  r.get('/karyawan', butuh('karyawan'), (req, res) => res.json({
    status: karyawan.STATUS, ptkp: karyawan.PTKP, aturan: karyawan.ambilAturan(db), baris: karyawan.daftar(db, { cari: q(req, 'cari'), perusahaan: req.lingkup }), akun: karyawan.akunBebas(db, q(req, 'untuk')),
  }));
  r.get('/karyawan/pilihan', butuh('karyawan', 'absensi', 'cuti', 'lembur', 'kasbon', 'penggajian'), (req, res) => res.json(pengelola(req) ? karyawan.pilihan(db, req.lingkup) : []));
  r.post('/karyawan/aturan', khususAdmin, (req, res) => res.json(karyawan.simpanAturan(db, req.body)));
  r.post('/karyawan', butuh('karyawan'), (req, res) => res.json({ id: tx(() => karyawan.simpan(db, 0, denganBagi(req, true))) }));
  r.post('/karyawan/:id', butuh('karyawan'), (req, res) => res.json({ id: tx(() => karyawan.simpan(db, id(req), denganBagi(req, false))) }));

  // ---------- Absensi ----------
  r.get('/absensi', butuh('absensi'), (req, res) => {
    const k = saya(req);
    const p = pengelola(req);
    res.json({
      pengelola: p, saya: ringkasSaya(k), status: hadir.STATUS_ABSEN, aturan: karyawan.ambilAturan(db),
      hariIni: k ? hadir.riwayat(db, k.id, '').find((a) => a.tanggal === hadir.harian(db).tanggal) || null : null,
      harian: p ? ((h) => ({ ...h, baris: milikLingkup(req, h.baris) }))(hadir.harian(db, q(req, 'tanggal'))) : null,
      rekap: ((x) => (p ? { ...x, baris: milikLingkup(req, x.baris) } : x))(hadir.rekap(db, q(req, 'bulan'), p ? 0 : (k ? k.id : -1))),
      riwayat: k ? hadir.riwayat(db, k.id, q(req, 'bulan')) : [],
    });
  });
  r.post('/absensi/masuk', butuh('absensi'), (req, res) => res.json(hadir.absenSendiri(db, sasaran({ ...req, body: {} }), 'masuk')));
  r.post('/absensi/pulang', butuh('absensi'), (req, res) => res.json(hadir.absenSendiri(db, sasaran({ ...req, body: {} }), 'pulang')));
  r.post('/absensi/atur', butuh('absensi'), khususPengelola, (req, res) => res.json({ ok: hadir.aturAbsen(db, req.body, oleh(req)) }));

  // ---------- Cuti & Izin ----------
  r.get('/cuti', butuh('cuti'), (req, res) => {
    const k = saya(req);
    const p = pengelola(req);
    res.json({ pengelola: p, saya: ringkasSaya(k), jenis: hadir.JENIS_CUTI, sisa: k ? hadir.sisaCuti(db, k.id) : null,
      baris: ((b) => (p ? milikLingkup(req, b) : b))(hadir.daftarCuti(db, { status: q(req, 'status'), karyawanId: p ? 0 : (k ? k.id : -1) })) });
  });
  r.post('/cuti', butuh('cuti'), (req, res) => res.json({ id: hadir.ajukanCuti(db, sasaran(req), req.body, oleh(req)) }));
  r.post('/cuti/:id/putuskan', butuh('cuti'), khususPengelola, (req, res) => res.json({ ok: tx(() => hadir.putuskanCuti(db, id(req), { setuju: !!req.body.setuju, catatan: req.body.catatan }, oleh(req))) }));
  r.post('/cuti/:id/batal', butuh('cuti'), (req, res) => {
    if (!bolehBatal(req, hadir.ambilCuti(db, id(req)))) return tolak(res);
    tx(() => hadir.batalkanCuti(db, id(req)));
    res.json({ ok: true });
  });

  // ---------- Lembur ----------
  r.get('/lembur', butuh('lembur'), (req, res) => {
    const k = saya(req);
    const p = pengelola(req);
    res.json({ pengelola: p, saya: ringkasSaya(k), baris: ((b) => (p ? milikLingkup(req, b) : b))(hadir.daftarLembur(db, { status: q(req, 'status'), karyawanId: p ? 0 : (k ? k.id : -1) })) });
  });
  r.post('/lembur', butuh('lembur'), (req, res) => res.json({ id: hadir.ajukanLembur(db, sasaran(req), req.body, oleh(req)) }));
  r.post('/lembur/:id/putuskan', butuh('lembur'), khususPengelola, (req, res) => res.json({ ok: hadir.putuskanLembur(db, id(req), { setuju: !!req.body.setuju, catatan: req.body.catatan }, oleh(req)) }));
  r.post('/lembur/:id/batal', butuh('lembur'), (req, res) => {
    if (!bolehBatal(req, hadir.ambilLembur(db, id(req)))) return tolak(res);
    hadir.batalkanLembur(db, id(req));
    res.json({ ok: true });
  });

  // ---------- Kasbon ----------
  r.get('/kasbon', butuh('kasbon'), (req, res) => {
    const k = saya(req);
    const p = pengelola(req);
    const kb = gaji.daftarKasbon(db, { karyawanId: p ? 0 : (k ? k.id : -1) });
    const berjalan = p ? milikLingkup(req, kb.berjalan) : kb.berjalan;
    res.json({ pengelola: p, saya: ringkasSaya(k), ajuan: p ? milikLingkup(req, kb.ajuan) : kb.ajuan, berjalan, totalSisa: berjalan.reduce((s, h) => s + h.sisa, 0) });
  });
  r.post('/kasbon', butuh('kasbon'), (req, res) => res.json({ id: gaji.ajukanKasbon(db, sasaran(req), req.body, oleh(req)) }));
  // Menyetujui kasbon mengeluarkan uang dari Kas & Bank: piutang dan mutasi kasnya tercatat bersama.
  r.post('/kasbon/:id/putuskan', butuh('kasbon'), khususPengelola, (req, res) => res.json({ hp_id: tx(() => gaji.putuskanKasbon(db, id(req), { setuju: !!req.body.setuju, akun_id: req.body.akun_id, catatan: req.body.catatan }, oleh(req))) }));
  r.post('/kasbon/:id/batal', butuh('kasbon'), (req, res) => {
    const a = db.prepare('SELECT karyawan_id, status FROM kasbon_ajuan WHERE id = ?').get(id(req));
    if (!a) return res.status(404).json({ pesan: 'Pengajuan kasbon tidak ditemukan.' });
    if (!bolehBatal(req, a)) return tolak(res);
    gaji.batalkanAjuanKasbon(db, id(req));
    res.json({ ok: true });
  });

  // ---------- Penggajian ----------
  r.get('/penggajian', butuh('penggajian'), (req, res) => {
    const k = saya(req);
    res.json({ pengelola: pengelola(req), saya: ringkasSaya(k), periode: pengelola(req) && (req.lingkup === 0 || db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get().n < 2) ? gaji.daftarPeriode(db) : [],
      perluSemua: pengelola(req) && req.lingkup !== 0 && db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get().n > 1, slipSaya: k ? gaji.slipKaryawan(db, k.id) : [] });
  });
  r.post('/penggajian/slip/:id', butuh('penggajian'), khususPengelola, semuaSaja, (req, res) => res.json({ id: tx(() => gaji.ubahSlip(db, id(req), req.body)) }));
  r.get('/penggajian/:id', butuh('penggajian'), khususPengelola, semuaSaja, (req, res) => res.json(gaji.detail(db, id(req))));
  r.post('/penggajian', butuh('penggajian'), khususPengelola, semuaSaja, (req, res) => res.json({ id: tx(() => gaji.siapkanPeriode(db, req.body.bulan, oleh(req))) }));
  // Memfinalkan gaji mengeluarkan uang, jadi hanya admin.
  r.post('/penggajian/:id/final', khususAdmin, semuaSaja, (req, res) => res.json(tx(() => gaji.finalkan(db, id(req), { akun_id: req.body.akun_id, tanggal: req.body.tanggal }, oleh(req)))));
  r.post('/penggajian/:id/buka', khususAdmin, semuaSaja, (req, res) => res.json({ ok: tx(() => gaji.bukaLagi(db, id(req))) }));
  r.post('/penggajian/:id/hapus', butuh('penggajian'), khususPengelola, (req, res) => res.json({ ok: tx(() => gaji.hapusDraf(db, id(req))) }));

  // ---------- Kinerja ----------
  r.get('/kinerja', butuh('kinerja'), (req, res) => res.json(karyawan.kinerja(db, { dari: q(req, 'dari'), sampai: q(req, 'sampai') })));

  // ---------- Rekonsiliasi Bank ----------
  // Rekening dan baris bank perusahaan lain diperlakukan seperti tidak ada (sama dengan menu Kas & Bank).
  const akunSaya = (req, akun) => { if (!kas.akunTerlihat(db, akun, req.lingkup)) throw new Error('Akun kas / bank tidak ditemukan.'); return akun; };
  const barisSaya = (req, res, next) => {
    const b = db.prepare('SELECT akun_id FROM bank_baris WHERE id = ?').get(id(req));
    return b && kas.akunTerlihat(db, b.akun_id, req.lingkup) ? next() : res.status(404).json({ pesan: 'Baris mutasi bank tidak ditemukan.' });
  };
  r.get('/rekonsiliasi', butuh('rekonsiliasi'), (req, res) => {
    const akun = kas.daftarAkun(db, { lingkup: req.lingkup }).filter((a) => a.aktif).map((a) => ({ id: a.id, nama: a.nama, saldo: a.saldo }));
    const diminta = parseInt(q(req, 'akun'), 10) || 0;
    const pilih = (akun.some((a) => a.id === diminta) ? diminta : 0) || (akun[0] && akun[0].id) || 0;
    res.json({ akun, rekon: pilih ? rekon.ringkasan(db, pilih, q(req, 'bulan')) : null });
  });
  r.post('/rekonsiliasi/unggah', butuh('rekonsiliasi'), unggahFile.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file mutasi rekeningnya dulu.' });
    res.json(tx(() => rekon.unggah(db, akunSaya(req, req.body.akun), req.file.buffer, oleh(req))));
  });
  r.post('/rekonsiliasi/otomatis', butuh('rekonsiliasi'), (req, res) => res.json({ cocok: tx(() => rekon.cocokkanOtomatis(db, kas.ambilAkun(db, akunSaya(req, req.body.akun)).id)) }));
  r.post('/rekonsiliasi/kosongkan', khususAdmin, (req, res) => res.json({ dihapus: rekon.kosongkan(db, akunSaya(req, req.body.akun), req.body.bulan) }));
  r.post('/rekonsiliasi/:id/cocok', butuh('rekonsiliasi'), barisSaya, (req, res) => res.json({ ok: rekon.cocokkan(db, id(req), req.body.mutasi_id) }));
  r.post('/rekonsiliasi/:id/lepas', butuh('rekonsiliasi'), barisSaya, (req, res) => res.json({ ok: rekon.lepas(db, id(req)) }));
  r.post('/rekonsiliasi/:id/abaikan', butuh('rekonsiliasi'), barisSaya, (req, res) => res.json({ ok: rekon.abaikan(db, id(req), !!req.body.ya) }));
  r.post('/rekonsiliasi/:id/catat', butuh('rekonsiliasi'), barisSaya, (req, res) => res.json({ id: tx(() => rekon.catatDariBank(db, id(req), { ...req.body, untuk: kosong(req.body.untuk) ? undefined : bagi.rapikan(db, req.body.untuk, { boleh: req.bolehP }) }, oleh(req), { lingkup: req.lingkup })) }));
}

module.exports = { pasangRutePegawai };
