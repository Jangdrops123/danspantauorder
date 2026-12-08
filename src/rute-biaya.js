const multer = require('multer');
const { transaksi } = require('./db');
const biaya = require('./layanan-pengeluaran');
const hp = require('./layanan-hutang-piutang');
const lampiran = require('./layanan-lampiran');
const bagi = require('./layanan-bagi');

const unggahLampiran = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024, files: 1 } });

/**
 * Alamat API menu Keuangan > Pengeluaran dan Keuangan > Hutang & Piutang.
 * Membatalkan dokumen, menghapus pembayaran, serta mengelola kategori dan biaya rutin hanya untuk admin.
 */
function pasangRuteBiaya(r, db, khususAdmin, butuh, folderLampiran) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const oleh = (req) => req.pengguna.nama;
  const q = (req, k) => String(req.query[k] || '');
  const tx = async (kerja) => await transaksi(db, kerja);
  const kosong = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  /**
   * Isian ditambah "untuk perusahaan mana": pilihan di layar (dibatasi perusahaan yang boleh dipakai akun ini);
   * kalau kosong, perusahaan yang sedang dibuka. `ikutRutin` = biarkan kosong supaya mengikuti biaya rutinnya.
   */
  const denganBagi = async (req, { ikutRutin = false } = {}) => {
    if (!kosong(req.body.bagi)) return { ...req.body, bagi: await bagi.rapikan(db, req.body.bagi, { boleh: req.bolehP }) };
    if (ikutRutin && parseInt(req.body.rutin_id, 10)) return { ...req.body, bagi: undefined };
    return { ...req.body, bagi: req.lingkup > 0 ? req.lingkup : undefined };
  };

  // ---------- Pengeluaran ----------
  r.get('/pengeluaran', butuh('pengeluaran'), async (req, res) => res.json({
    kategori: await biaya.daftarKategori(db), rutin: await biaya.rutinBelumDicatat(db, undefined, req.lingkup),
    ...await biaya.daftar(db, { bulan: q(req, 'bulan'), kategori: q(req, 'kategori'), status: q(req, 'status'), cari: q(req, 'cari'), perusahaan: req.lingkup }),
  }));
  r.post('/pengeluaran/kategori', khususAdmin, async (req, res) => res.json({ id: await biaya.simpanKategori(db, 0, req.body) }));
  r.post('/pengeluaran/kategori/:id', khususAdmin, async (req, res) => res.json({ id: await biaya.simpanKategori(db, id(req), req.body) }));
  r.get('/pengeluaran/rutin', butuh('pengeluaran'), async (req, res) => res.json(await biaya.daftarRutin(db, req.lingkup)));
  r.post('/pengeluaran/rutin', khususAdmin, async (req, res) => res.json({ id: await tx(async () => await biaya.simpanRutin(db, 0, await denganBagi(req))) }));
  r.post('/pengeluaran/rutin/:id', khususAdmin, async (req, res) => res.json({ id: await tx(async () => await biaya.simpanRutin(db, parseInt(req.params.id, 10) || 0, kosong(req.body.bagi) ? req.body : await denganBagi(req))) }));
  r.post('/pengeluaran/bayar/:id/hapus', khususAdmin, async (req, res) => res.json({ pengeluaran_id: await tx(async () => await biaya.hapusBayar(db, id(req))) }));
  r.get('/pengeluaran/:id', butuh('pengeluaran'), async (req, res) => res.json(await biaya.detail(db, id(req))));
  // Biaya dan pembayarannya (kalau dibayar langsung) tercatat bersama, atau tidak sama sekali.
  r.post('/pengeluaran', butuh('pengeluaran'), async (req, res) => res.json({ id: await tx(async () => await biaya.buat(db, await denganBagi(req, { ikutRutin: true }), oleh(req))) }));
  r.post('/pengeluaran/:id', butuh('pengeluaran'), async (req, res) => res.json({ id: await biaya.ubah(db, id(req), req.body) }));
  r.post('/pengeluaran/:id/bayar', butuh('pengeluaran'), async (req, res) => res.json({ id: await tx(async () => await biaya.bayar(db, id(req), req.body, oleh(req))) }));
  r.post('/pengeluaran/:id/batal', khususAdmin, async (req, res) => { await tx(async () => await biaya.batalkan(db, id(req))); res.json({ ok: true }); });

  // Lampiran pengeluaran (foto / scan nota). Melihat dan menghapus file-nya lewat /lampiran/:id di rute Pembelian.
  r.get('/pengeluaran/:id/lampiran', butuh('pengeluaran'), async (req, res) => res.json({ maks: lampiran.LAMPIRAN_MAKS, lampiran: await lampiran.daftar(db, 'pengeluaran', id(req)) }));
  r.post('/pengeluaran/:id/lampiran', butuh('pengeluaran'), unggahLampiran.single('file'), async (req, res) => {
    await biaya.detail(db, id(req)); // pastikan pengeluarannya ada
    // multer membaca nama file sebagai latin1; kembalikan ke utf8 supaya huruf khusus tidak rusak.
    const nama = req.file ? Buffer.from(req.file.originalname || '', 'latin1').toString('utf8') : '';
    res.json({ id: await lampiran.simpan(db, folderLampiran, 'pengeluaran', id(req), { buf: req.file && req.file.buffer, nama }, oleh(req)) });
  });

  // ---------- Hutang & Piutang ----------
  r.get('/hutang-piutang', butuh('hutang-piutang'), async (req, res) => res.json({
    jenis: hp.JENIS, kategori: hp.KATEGORI, ikhtisar: await hp.ikhtisar(db, undefined, req.lingkup),
    baris: await hp.daftar(db, { jenis: q(req, 'jenis'), status: q(req, 'status'), cari: q(req, 'cari'), perusahaan: req.lingkup }),
  }));
  r.post('/hutang-piutang/bayar/:id/hapus', khususAdmin, async (req, res) => res.json({ hp_id: await tx(async () => await hp.hapusBayar(db, id(req))) }));
  r.get('/hutang-piutang/:id', butuh('hutang-piutang'), async (req, res) => res.json(await hp.detail(db, id(req))));
  r.post('/hutang-piutang', butuh('hutang-piutang'), async (req, res) => res.json({ id: await tx(async () => await hp.buat(db, { ...req.body, perusahaan_id: req.lingkup > 0 ? req.lingkup : req.body.perusahaan_id }, oleh(req))) }));
  r.post('/hutang-piutang/:id/bayar', butuh('hutang-piutang'), async (req, res) => res.json({ id: await tx(async () => await hp.bayar(db, id(req), req.body, oleh(req))) }));
  r.post('/hutang-piutang/:id/batal', khususAdmin, async (req, res) => { await tx(async () => await hp.batalkan(db, id(req))); res.json({ ok: true }); });
}

module.exports = { pasangRuteBiaya };
