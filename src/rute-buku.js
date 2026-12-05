const { transaksi } = require('./db');
const buku = require('./layanan-buku');
const laporan = require('./layanan-laporan-keuangan');
const pajakRekap = require('./layanan-pajak-rekap');
const kunci = require('./kunci-buku');

/**
 * Alamat API menu Keuangan > Buku Besar, Laporan Keuangan, dan Pajak.
 * Membatalkan jurnal manual, menambah akun, dan tutup buku hanya untuk admin.
 */
function pasangRuteBuku(r, db, khususAdmin, butuh) {
  const q = (req, k) => String(req.query[k] || '');
  const oleh = (req) => req.pengguna.nama;

  // Buku besar, laporan keuangan, dan rekap pajak masih GABUNGAN semua perusahaan (per perusahaan: tahap berikutnya),
  // jadi hanya dibuka dari tampilan "Semua perusahaan" supaya akun satu perusahaan tidak melihat angka perusahaan lain.
  const semuaSaja = async (req, res, next) => (req.lingkup === 0 || (await db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get()).n < 2
    ? next() : res.status(400).json({ pesan: 'Laporan ini masih gabungan semua perusahaan. Buka "Semua perusahaan" di pilihan atas layar (khusus direktur / admin).' }));
  // Sejak Tahap 4 buku besar, laporan keuangan, dan rekap pajak sudah per perusahaan, jadi boleh dibuka akun satu perusahaan.
  void semuaSaja;
  const direktur = (req, res, next) => (req.akses.semua ? next() : res.status(403).json({ pesan: 'Laporan gabungan hanya untuk direktur / admin.' }));
  /** Akun satu perusahaan hanya mengurus bukunya sendiri; direktur / admin memilih di formulir. */
  const denganPerusahaan = (req) => ({ ...req.body, perusahaan_id: req.lingkup > 0 ? req.lingkup : req.body.perusahaan_id });

  r.get('/buku-besar', butuh('buku-besar'), async (req, res) => {
    const entri = await buku.susunJurnal(db, { perusahaan: req.lingkup }); // disusun sekali, dipakai untuk jurnal dan neraca saldo
    res.json({
      akun: await buku.daftarAkun(db), kelompok: buku.KELOMPOK, sumber: buku.SUMBER,
      // Tanggal tutup buku yang berlaku untuk tampilan ini, dan rinciannya (bersama dan tiap perusahaan).
      tutupSampai: req.lingkup > 0 ? (await kunci.tutupPerusahaan(db, req.lingkup)).berlaku : await kunci.tutupSampai(db), tutup: await kunci.daftarTutup(db), lingkup: req.lingkup,
      jurnal: await buku.daftarJurnal(db, { bulan: q(req, 'bulan'), sumber: q(req, 'sumber'), cari: q(req, 'cari'), entri }),
      neracaSaldo: await buku.neracaSaldo(db, { entri }),
    });
  });
  r.get('/buku-besar/akun/:kode', butuh('buku-besar'), async (req, res) => res.json(await buku.bukuBesar(db, { akun: req.params.kode, dari: q(req, 'dari'), sampai: q(req, 'sampai'), perusahaan: req.lingkup })));
  r.post('/buku-besar/jurnal', butuh('buku-besar'), async (req, res) => res.json({ id: await transaksi(db, async () => await buku.buatJurnal(db, denganPerusahaan(req), oleh(req))) }));
  r.post('/buku-besar/jurnal/:id/batal', khususAdmin, async (req, res) => {
    const j = await db.prepare('SELECT perusahaan_id FROM jurnal WHERE id = ?').get(parseInt(req.params.id, 10) || 0);
    if (j && req.lingkup > 0 && j.perusahaan_id !== req.lingkup) return res.status(404).json({ pesan: 'Jurnal tidak ditemukan.' });
    await buku.batalkanJurnal(db, req.params.id);
    return res.json({ ok: true });
  });
  r.post('/buku-besar/akun', khususAdmin, async (req, res) => res.json({ kode: await buku.simpanAkun(db, req.body) }));
  // Tutup buku: untuk satu perusahaan (yang sedang dibuka atau yang dipilih), atau untuk semua perusahaan sekaligus (direktur / admin).
  r.post('/buku-besar/tutup', khususAdmin, async (req, res) => {
    const sasaran = req.lingkup > 0 ? req.lingkup : (parseInt(req.body.perusahaan_id, 10) || 0);
    res.json({ tutupSampai: await kunci.aturTutup(db, req.body.tanggal, sasaran), tutup: await kunci.daftarTutup(db) });
  });

  r.get('/laporan-keuangan', butuh('laporan-keuangan'), async (req, res) => res.json(await laporan.laporan(db, q(req, 'periode'), { perusahaan: req.lingkup })));
  r.get('/laporan-gabungan', butuh('laporan-keuangan'), direktur, async (req, res) => res.json(await laporan.gabungan(db, q(req, 'periode'))));
  r.get('/pajak-rekap', butuh('pajak'), async (req, res) => res.json(await pajakRekap.rekap(db, q(req, 'tahun'), { perusahaan: req.lingkup })));
}

module.exports = { pasangRuteBuku };
