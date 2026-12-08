const antar = require('./layanan-antar');
const bagi = require('./layanan-bagi');
const kas = require('./layanan-kas');
const perusahaan = require('./layanan-perusahaan');

/**
 * Alamat API Keuangan > Hutang Antar Perusahaan, dan pembagian persentase tersimpan.
 * Melihat: akun yang punya menu "antar-perusahaan" (hanya pasangan yang melibatkan perusahaannya).
 * Membayar: admin atau direktur saja, karena menyentuh rekening dua perusahaan.
 */
async function pasangRuteAntar(r, db, khususAdmin, butuh) {
  const oleh = (req) => req.pengguna.nama;
  const direktur = async (req, res, next) => (req.akses.semua ? next() : res.status(403).json({ pesan: 'Pembayaran antar perusahaan hanya boleh dicatat admin atau direktur.' }));

  r.get('/antar-perusahaan', butuh('antar-perusahaan'), async (req, res) => res.json({
    ...await antar.ikhtisar(db, req.lingkup),
    bolehBayar: !!req.akses.semua,
    akun: req.akses.semua ? (await kas.daftarAkun(db)).filter((a) => a.aktif).map((a) => ({ id: a.id, nama: a.nama, saldo: a.saldo, bersama: a.bersama, perusahaan_id: a.perusahaan_id, pemilik: a.pemilik })) : [],
  }));
  r.post('/antar-perusahaan/bayar', butuh('antar-perusahaan'), direktur, async (req, res) => res.json({ id: await antar.bayar(db, req.body, oleh(req)) }));

  // Pilihan "untuk perusahaan mana" di formulir: perusahaan yang boleh dipakai akun ini dan pembagian tersimpan.
  r.get('/bagi', async (req, res) => res.json({
    aktif: req.lingkup,
    perusahaan: (await perusahaan.daftar(db)).filter((p) => p.aktif && (req.akses.semua || req.akses.daftar.some((x) => x.id === p.id))).map((p) => ({ id: p.id, nama: p.nama })),
    pola: req.akses.semua || req.akses.daftar.length > 1 ? (await bagi.daftarPola(db)).filter((p) => req.akses.semua || p.bagi.every((b) => req.akses.daftar.some((x) => x.id === b.perusahaan_id))) : [],
  }));
  r.get('/bagi/pola', khususAdmin, async (req, res) => res.json(await bagi.daftarPola(db, { semua: true })));
  r.post('/bagi/pola', khususAdmin, async (req, res) => res.json({ id: await bagi.simpanPola(db, 0, req.body) }));
  r.post('/bagi/pola/:id', khususAdmin, async (req, res) => res.json({ id: await bagi.simpanPola(db, parseInt(req.params.id, 10) || 0, req.body) }));
}

module.exports = { pasangRuteAntar };
