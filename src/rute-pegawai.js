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
async function pasangRutePegawai(r, db, khususAdmin, butuh) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const oleh = (req) => req.pengguna.nama;
  const q = (req, k) => String(req.query[k] || '');
  const tx = async (kerja) => await transaksi(db, kerja);
  const pengelola = (req) => req.izin === null || req.izin.includes('karyawan');
  const khususPengelola = async (req, res, next) => (pengelola(req) ? next() : res.status(403).json({ pesan: 'Hanya pengelola kepegawaian yang boleh.' }));
  const saya = async (req) => await karyawan.dariPengguna(db, req.pengguna.id);
  const ringkasSaya = (k) => (k ? { id: k.id, nama: k.nama, nip: k.nip, jabatan: k.jabatan } : null);
  /** Karyawan sasaran sebuah pengajuan: pengelola boleh memilih siapa pun, yang lain hanya dirinya. */
  const sasaran = async (req) => {
    if (pengelola(req) && parseInt(req.body.karyawan_id, 10)) return (await karyawan.ambil(db, req.body.karyawan_id)).id;
    const k = await saya(req);
    if (!k) throw new Error('Akun ini belum ditautkan ke data karyawan. Minta pengelola menautkannya di menu Data Karyawan.');
    return k.id;
  };
  /** Pemilik pengajuan boleh membatalkan miliknya selama masih menunggu; selebihnya hanya pengelola. */
  const bolehBatal = async (req, baris) => pengelola(req) || (baris.status === 'diajukan' && await saya(req) && (await saya(req)).id === baris.karyawan_id);
  const tolak = (res) => res.status(403).json({ pesan: 'Hanya pengelola kepegawaian yang boleh membatalkan pengajuan ini.' });

  const kosong = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  const bagi = require('./layanan-bagi');
  /** Karyawan baru tanpa pilihan perusahaan masuk perusahaan yang sedang dibuka. */
  const denganBagi = async (req, baru) => {
    if (!kosong(req.body.bagi)) return { ...req.body, bagi: await bagi.rapikan(db, req.body.bagi, { boleh: req.bolehP }) };
    return baru ? { ...req.body, bagi: req.lingkup > 0 ? req.lingkup : undefined } : req.body;
  };
  /** Penggajian memuat karyawan semua perusahaan, jadi dikelola dari tampilan "Semua perusahaan". */
  const semuaSaja = async (req, res, next) => (req.lingkup === 0 || (await db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get()).n < 2
    ? next() : res.status(400).json({ pesan: 'Penggajian memuat karyawan semua perusahaan. Buka "Semua perusahaan" di pilihan atas layar.' }));

  /** Saring baris (yang punya karyawan_id) ke karyawan perusahaan yang sedang dibuka. Di tampilan semua perusahaan tidak disaring. */
  const milikLingkup = async (req, baris) => {
    if (!(req.lingkup > 0) || !Array.isArray(baris)) return baris;
    const boleh = new Set((await karyawan.daftar(db, { perusahaan: req.lingkup })).map((x) => x.id));
    return baris.filter((b) => boleh.has(b.karyawan_id));
  };

  // ---------- Data Karyawan ----------
  r.get('/karyawan', butuh('karyawan'), async (req, res) => res.json({
    status: karyawan.STATUS, ptkp: karyawan.PTKP, aturan: await karyawan.ambilAturan(db), baris: await karyawan.daftar(db, { cari: q(req, 'cari'), perusahaan: req.lingkup }), akun: await karyawan.akunBebas(db, q(req, 'untuk')),
  }));
  r.get('/karyawan/pilihan', butuh('karyawan', 'absensi', 'cuti', 'lembur', 'kasbon', 'penggajian'), async (req, res) => res.json(pengelola(req) ? await karyawan.pilihan(db, req.lingkup) : []));
  r.post('/karyawan/aturan', khususAdmin, async (req, res) => res.json(await karyawan.simpanAturan(db, req.body)));
  r.post('/karyawan', butuh('karyawan'), async (req, res) => res.json ({ id: await tx(async () => await karyawan.simpan(db, 0, await denganBagi(req, true))) }));
  r.post('/karyawan/:id', butuh('karyawan'), async (req, res) => res.json ({ id: await tx(async () => await karyawan.simpan(db, id(req), await denganBagi(req, false))) }));

  // ---------- Absensi ----------
  r.get('/absensi', butuh('absensi'), async (req, res) => {
    const k = await saya(req);
    const p = pengelola(req);
    const _tanggalHadir = k ? (await hadir.harian(db)).tanggal : null;
    res.json({
      pengelola: p, saya: ringkasSaya(k), status: hadir.STATUS_ABSEN, aturan: await karyawan.ambilAturan(db),
      hariIni: k ? (await hadir.riwayat(db, k.id, '')).find((a) => a.tanggal === _tanggalHadir) || null : null,
      harian: p ? await (async (h) => ({ ...h, baris: await milikLingkup(req, h.baris) }))(await hadir.harian(db, q(req, 'tanggal'))) : null,
      rekap: p ? await (async (x) => ({ ...x, baris: await milikLingkup(req, x.baris) }))(await hadir.rekap(db, q(req, 'bulan'), p ? 0 : (k ? k.id : -1))) : await hadir.rekap(db, q(req, 'bulan'), p ? 0 : (k ? k.id : -1)),
      riwayat: k ? await hadir.riwayat(db, k.id, q(req, 'bulan')) : [],
    });
  });
  r.post('/absensi/masuk', butuh('absensi'), async (req, res) => res.json(await hadir.absenSendiri(db, await sasaran({ ...req, body: {} }), 'masuk')));
  r.post('/absensi/pulang', butuh('absensi'), async (req, res) => res.json(await hadir.absenSendiri(db, await sasaran({ ...req, body: {} }), 'pulang')));
  r.post('/absensi/atur', butuh('absensi'), khususPengelola, async (req, res) => res.json({ ok: await hadir.aturAbsen(db, req.body, oleh(req)) }));

  // ---------- Cuti & Izin ----------
  r.get('/cuti', butuh('cuti'), async (req, res) => {
    const k = await saya(req);
    const p = pengelola(req);
    res.json({ pengelola: p, saya: ringkasSaya(k), jenis: hadir.JENIS_CUTI, sisa: k ? await hadir.sisaCuti(db, k.id) : null,
      baris: p ? await milikLingkup(req, await hadir.daftarCuti(db, { status: q(req, 'status'), karyawanId: p ? 0 : (k ? k.id : -1) })) : await hadir.daftarCuti(db, { status: q(req, 'status'), karyawanId: p ? 0 : (k ? k.id : -1) }) });
  });
  r.post('/cuti', butuh('cuti'), async (req, res) => res.json({ id: await hadir.ajukanCuti(db, await sasaran(req), req.body, oleh(req)) }));
  r.post('/cuti/:id/putuskan', butuh('cuti'), khususPengelola, async (req, res) => res.json ({ ok: await tx(async () => await hadir.putuskanCuti(db, id(req), { setuju: !!req.body.setuju, catatan: req.body.catatan }, oleh(req))) }));
  r.post('/cuti/:id/batal', butuh('cuti'), async (req, res) => {
    if (!bolehBatal(req, await hadir.ambilCuti(db, id(req)))) return tolak(res);
    await tx (async () => await hadir.batalkanCuti(db, id(req)));
    res.json({ ok: true });
  });

  // ---------- Lembur ----------
  r.get('/lembur', butuh('lembur'), async (req, res) => {
    const k = await saya(req);
    const p = pengelola(req);
    res.json({ pengelola: p, saya: ringkasSaya(k), baris: p ? await milikLingkup(req, await hadir.daftarLembur(db, { status: q(req, 'status'), karyawanId: p ? 0 : (k ? k.id : -1) })) : await hadir.daftarLembur(db, { status: q(req, 'status'), karyawanId: p ? 0 : (k ? k.id : -1) }) });
  });
  r.post('/lembur', butuh('lembur'), async (req, res) => res.json({ id: await hadir.ajukanLembur(db, await sasaran(req), req.body, oleh(req)) }));
  r.post('/lembur/:id/putuskan', butuh('lembur'), khususPengelola, async (req, res) => res.json({ ok: await hadir.putuskanLembur(db, id(req), { setuju: !!req.body.setuju, catatan: req.body.catatan }, oleh(req)) }));
  r.post('/lembur/:id/batal', butuh('lembur'), async (req, res) => {
    if (!bolehBatal(req, await hadir.ambilLembur(db, id(req)))) return tolak(res);
    await hadir.batalkanLembur(db, id(req));
    res.json({ ok: true });
  });

  // ---------- Kasbon ----------
  r.get('/kasbon', butuh('kasbon'), async (req, res) => {
    const k = await saya(req);
    const p = pengelola(req);
    const kb = await gaji.daftarKasbon(db, { karyawanId: p ? 0 : (k ? k.id : -1) });
    const berjalan = p ? await milikLingkup(req, kb.berjalan) : kb.berjalan;
    res.json({ pengelola: p, saya: ringkasSaya(k), ajuan: p ? await milikLingkup(req, kb.ajuan) : kb.ajuan, berjalan, totalSisa: berjalan.reduce((s, h) => s + h.sisa, 0) });
  });
  r.post('/kasbon', butuh('kasbon'), async (req, res) => res.json({ id: await gaji.ajukanKasbon(db, await sasaran(req), req.body, oleh(req)) }));
  // Menyetujui kasbon mengeluarkan uang dari Kas & Bank: piutang dan mutasi kasnya tercatat bersama.
  r.post('/kasbon/:id/putuskan', butuh('kasbon'), khususPengelola, async (req, res) => res.json ({ hp_id: await tx(async () => await gaji.putuskanKasbon(db, id(req), { setuju: !!req.body.setuju, akun_id: req.body.akun_id, catatan: req.body.catatan }, oleh(req))) }));
  r.post('/kasbon/:id/batal', butuh('kasbon'), async (req, res) => {
    const a = await db.prepare('SELECT karyawan_id, status FROM kasbon_ajuan WHERE id = ?').get(id(req));
    if (!a) return res.status(404).json({ pesan: 'Pengajuan kasbon tidak ditemukan.' });
    if (!bolehBatal(req, a)) return tolak(res);
    await gaji.batalkanAjuanKasbon(db, id(req));
    res.json({ ok: true });
  });

  // ---------- Penggajian ----------
  r.get('/penggajian', butuh('penggajian'), async (req, res) => {
    const k = await saya(req);
    res.json({ pengelola: pengelola(req), saya: ringkasSaya(k), periode: pengelola(req) && (req.lingkup === 0 || (await db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get()).n < 2) ? await gaji.daftarPeriode(db) : [],
      perluSemua: pengelola(req) && req.lingkup !== 0 && (await db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get()).n > 1, slipSaya: k ? await gaji.slipKaryawan(db, k.id) : [] });
  });
  r.post('/penggajian/slip/:id', butuh('penggajian'), khususPengelola, semuaSaja, async (req, res) => res.json ({ id: await tx(async () => await gaji.ubahSlip(db, id(req), req.body)) }));
  r.get('/penggajian/:id', butuh('penggajian'), khususPengelola, semuaSaja, async (req, res) => res.json(await gaji.detail(db, id(req))));
  r.post('/penggajian', butuh('penggajian'), khususPengelola, semuaSaja, async (req, res) => res.json ({ id: await tx(async () => await gaji.siapkanPeriode(db, req.body.bulan, oleh(req))) }));
  // Memfinalkan gaji mengeluarkan uang, jadi hanya admin.
  r.post('/penggajian/:id/final', khususAdmin, semuaSaja, async (req, res) => res.json (await tx(async () => await gaji.finalkan(db, id(req), { akun_id: req.body.akun_id, tanggal: req.body.tanggal }, oleh(req)))));
  r.post('/penggajian/:id/buka', khususAdmin, semuaSaja, async (req, res) => res.json ({ ok: await tx(async () => await gaji.bukaLagi(db, id(req))) }));
  r.post('/penggajian/:id/hapus', butuh('penggajian'), khususPengelola, async (req, res) => res.json ({ ok: await tx(async () => await gaji.hapusDraf(db, id(req))) }));

  // ---------- Kinerja ----------
  r.get('/kinerja', butuh('kinerja'), async (req, res) => res.json(await karyawan.kinerja(db, { dari: q(req, 'dari'), sampai: q(req, 'sampai') })));

  // ---------- Rekonsiliasi Bank ----------
  // Rekening dan baris bank perusahaan lain diperlakukan seperti tidak ada (sama dengan menu Kas & Bank).
  const akunSaya = async (req, akun) => { if (!await kas.akunTerlihat(db, akun, req.lingkup)) throw new Error('Akun kas / bank tidak ditemukan.'); return akun; };
  const barisSaya = async (req, res, next) => {
    const b = await db.prepare('SELECT akun_id FROM bank_baris WHERE id = ?').get(id(req));
    return b && await kas.akunTerlihat(db, b.akun_id, req.lingkup) ? next() : res.status(404).json({ pesan: 'Baris mutasi bank tidak ditemukan.' });
  };
  r.get('/rekonsiliasi', butuh('rekonsiliasi'), async (req, res) => {
    const akun = (await kas.daftarAkun(db, { lingkup: req.lingkup })).filter((a) => a.aktif).map((a) => ({ id: a.id, nama: a.nama, saldo: a.saldo }));
    const diminta = parseInt(q(req, 'akun'), 10) || 0;
    const pilih = (akun.some((a) => a.id === diminta) ? diminta : 0) || (akun[0] && akun[0].id) || 0;
    res.json({ akun, rekon: pilih ? await rekon.ringkasan(db, pilih, q(req, 'bulan')) : null });
  });
  r.post('/rekonsiliasi/unggah', butuh('rekonsiliasi'), unggahFile.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file mutasi rekeningnya dulu.' });
    res.json (await tx(async () => await rekon.unggah(db, await akunSaya(req, req.body.akun), req.file.buffer, oleh(req))));
  });
  r.post('/rekonsiliasi/otomatis', butuh('rekonsiliasi'), async (req, res) => res.json ({ cocok: await tx(async () => await rekon.cocokkanOtomatis(db, (await kas.ambilAkun(db, await akunSaya(req, req.body.akun))).id)) }));
  r.post('/rekonsiliasi/kosongkan', khususAdmin, async (req, res) => res.json({ dihapus: await rekon.kosongkan(db, await akunSaya(req, req.body.akun), req.body.bulan) }));
  r.post('/rekonsiliasi/:id/cocok', butuh('rekonsiliasi'), barisSaya, async (req, res) => res.json({ ok: await rekon.cocokkan(db, id(req), req.body.mutasi_id) }));
  r.post('/rekonsiliasi/:id/lepas', butuh('rekonsiliasi'), barisSaya, async (req, res) => res.json({ ok: await rekon.lepas(db, id(req)) }));
  r.post('/rekonsiliasi/:id/abaikan', butuh('rekonsiliasi'), barisSaya, async (req, res) => res.json({ ok: await rekon.abaikan(db, id(req), !!req.body.ya) }));
  r.post('/rekonsiliasi/:id/catat', butuh('rekonsiliasi'), barisSaya, async (req, res) => res.json ({ id: await tx(async () => await rekon.catatDariBank(db, id(req), { ...req.body, untuk: kosong(req.body.untuk) ? undefined : await bagi.rapikan(db, req.body.untuk, { boleh: req.bolehP }) }, oleh(req), { lingkup: req.lingkup })) }));
}

module.exports = { pasangRutePegawai };
