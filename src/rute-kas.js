const { transaksi } = require('./db');
const { bacaHalaman, adaHalaman } = require('./halaman');
const kas = require('./layanan-kas');
const peran = require('./layanan-peran');
const bagi = require('./layanan-bagi');

/** Alamat API menu Keuangan > Kas & Bank. Mengelola akun dan menghapus mutasi hanya untuk admin. */
function pasangRuteKas(r, db, khususAdmin, butuh) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const oleh = (req) => req.pengguna.nama;
  const kosong = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  /** "Untuk perusahaan mana" dari layar, dibatasi perusahaan yang boleh dipakai akun ini. Kosong = bawaan akunnya. */
  const untuk = async (req) => (kosong(req.body.untuk) ? undefined : await bagi.rapikan(db, req.body.untuk, { boleh: req.bolehP }));
  const lihat = async (req, akunId) => { if (!await kas.akunTerlihat(db, akunId, req.lingkup)) throw new Error('Akun kas / bank tidak ditemukan.'); };

  r.get('/kas', butuh('kas-bank'), async (req, res) => res.json({
    jenis: kas.JENIS, kategori: kas.kategoriManual(), akun: await kas.daftarAkun(db, { lingkup: req.lingkup }),
    ...await kas.daftarMutasi(db, { akun: String(req.query.akun || ''), bulan: String(req.query.bulan || ''), cari: String(req.query.cari || ''), lingkup: req.lingkup, ...(adaHalaman(req.query) ? bacaHalaman(req.query) : {}) }),
  }));
  // Nama akun dan saldonya, untuk pilihan "dibayar dari" di menu Pembelian.
  r.get('/kas/pilihan', butuh('kas-bank', 'tagihan-pemasok', 'retur-pemasok', 'pengeluaran', 'hutang-piutang', 'kasbon', 'penggajian', 'rekonsiliasi'), async (req, res) => {
    // Saldo hanya untuk yang mengurus uang usaha. Menu swalayan karyawan (Kasbon, Penggajian) cukup nama akunnya.
    const lihatSaldo = peran.boleh(req.izin, 'kas-bank', 'tagihan-pemasok', 'retur-pemasok', 'pengeluaran', 'hutang-piutang', 'rekonsiliasi');
    // Hanya akun perusahaan yang sedang dibuka dan akun bersama.
    res.json((await kas.daftarAkun(db, { lingkup: req.lingkup })).filter((a) => a.aktif).map((a) => ({ id: a.id, nama: a.nama, saldo: lihatSaldo ? a.saldo : null, bersama: a.bersama, pemilik: a.pemilik, perusahaan_id: a.perusahaan_id })));
  });
  r.post('/kas/akun', khususAdmin, async (req, res) => res.json({ id: await transaksi(db, async () => await kas.simpanAkun(db, 0, req.body, { lingkup: req.lingkup })) }));
  r.post('/kas/akun/:id', khususAdmin, async (req, res) => res.json({ id: await transaksi(db, async () => await kas.simpanAkun(db, id(req), req.body, { lingkup: req.lingkup })) }));
  r.post('/kas', butuh('kas-bank'), async (req, res) => {
    // Catatan manual hanya untuk kategori yang tidak punya menu sendiri.
    if (!(kas.KATEGORI_MANUAL[req.body.arah] || []).includes(req.body.kategori)) {
      return res.status(400).json({ pesan: 'Kategori itu dicatat dari menunya sendiri (Pengeluaran, Hutang & Piutang, atau Tagihan Pemasok).' });
    }
    await lihat(req, req.body.akun_id);
    res.json({ id: await transaksi(db, async () => await kas.catat(db, req.body, oleh(req), { untuk: await untuk(req), lingkup: req.lingkup })) });
  });
  r.post('/kas/transfer', butuh('kas-bank'), async (req, res) => {
    await lihat(req, req.body.dari); await lihat(req, req.body.ke);
    // Akun satu perusahaan hanya bisa memindahkan uang perusahaannya sendiri dari rekening bersama.
    const isian = req.lingkup > 0 ? { ...req.body, untuk_dari: req.lingkup } : req.body;
    res.json({ id: await transaksi(db, async () => await kas.transfer(db, isian, oleh(req), { lingkup: req.lingkup })) });
  });
  r.post('/kas/:id/hapus', khususAdmin, async (req, res) => { await transaksi(db, async () => await kas.hapus(db, id(req))); res.json({ ok: true }); });
}

module.exports = { pasangRuteKas };
