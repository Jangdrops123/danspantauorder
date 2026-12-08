const { bolehModal } = require('./layanan-peran');
const transfer = require('./layanan-transfer');
const perusahaan = require('./layanan-perusahaan');

/**
 * Alamat API Gudang > Transfer Stok (antar perusahaan). Hak akses: menu "transfer-stok".
 *   - meminta   : atas nama perusahaan yang sedang dibuka (sebagai PENERIMA)
 *   - mengirim  : hanya akun yang sedang membuka perusahaan PENGIRIM (atau tampilan semua perusahaan)
 *   - menerima  : hanya akun yang sedang membuka perusahaan PENERIMA (atau tampilan semua perusahaan)
 * Dokumen yang tidak melibatkan perusahaan yang sedang dibuka sudah ditolak sebelum sampai di sini (lihat rute.js).
 */
async function pasangRuteTransfer(r, db, khususAdmin, butuh) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const oleh = (req) => req.pengguna.nama;
  /** Harus sedang membuka perusahaan itu (atau semua perusahaan). */
  const sebagai = (req, idPerusahaan, peranNya) => {
    if (req.lingkup !== 0 && req.lingkup !== idPerusahaan) throw new Error(`Hanya perusahaan ${peranNya} yang boleh melakukan ini. Buka perusahaan itu di pilihan atas layar.`);
  };

  r.get('/transfer-stok', butuh('transfer-stok'), async (req, res) => res.json({
    status: transfer.STATUS,
    baris: await transfer.daftar(db, { perusahaan: req.lingkup, status: String(req.query.status || ''), dari: req.query.dari, sampai: req.query.sampai }),
    // Perusahaan lain yang bisa dimintai barang, dan perusahaan yang sedang dibuka.
    perusahaan: (await perusahaan.daftar(db)).filter((p) => p.aktif).map((p) => ({ id: p.id, nama: p.nama })),
    aktif: req.lingkup,
    antar: (await transfer.nilaiAntarPerusahaan(db)).filter((x) => req.lingkup === 0 || x.dari_id === req.lingkup || x.ke_id === req.lingkup),
  }));
  // Jumlah stok perusahaan lain (tanpa HPP), supaya tahu apa yang bisa diminta.
  r.get('/transfer-stok/stok/:perusahaan', butuh('transfer-stok'), async (req, res) => res.json(await transfer.stokPerusahaan(db, parseInt(req.params.perusahaan, 10) || 0)));
  r.get('/transfer-stok/:id', butuh('transfer-stok'), async (req, res) => {
    const t = await transfer.ambilKepala(db, id(req));
    // HPP pengirim hanya untuk pihak pengirim yang boleh melihat modal.
    res.json({ ...await transfer.detail(db, t.id, { lihatHpp: bolehModal(req) && (req.lingkup === 0 || req.lingkup === t.dari_id) }), aktif: req.lingkup });
  });
  r.post('/transfer-stok', butuh('transfer-stok'), async (req, res) => {
    // Peminta = perusahaan yang sedang dibuka. Di tampilan semua perusahaan, penerimanya dipilih di formulir.
    const ke = req.lingkup > 0 ? req.lingkup : parseInt(req.body.ke_id, 10) || 0;
    res.json({ id: await transfer.minta(db, { ...req.body, ke_id: ke }, oleh(req)) });
  });
  r.post('/transfer-stok/:id/kirim', butuh('transfer-stok'), async (req, res) => {
    sebagai(req, (await transfer.ambilKepala(db, id(req))).dari_id, 'pengirim');
    res.json(await transfer.kirim(db, id(req), req.body, oleh(req)));
  });
  r.post('/transfer-stok/:id/terima', butuh('transfer-stok'), async (req, res) => {
    sebagai(req, (await transfer.ambilKepala(db, id(req))).ke_id, 'penerima');
    res.json(await transfer.terima(db, id(req), req.body, oleh(req)));
  });
  r.post('/transfer-stok/:id/batal', butuh('transfer-stok'), async (req, res) => {
    const t = await transfer.ambilKepala(db, id(req));
    // Permintaan boleh ditarik peminta atau ditolak pengirim; yang sudah dikirim hanya dibatalkan pengirim.
    if (t.status === 'dikirim') sebagai(req, t.dari_id, 'pengirim');
    await transfer.batalkan(db, id(req), req.body.alasan, oleh(req));
    res.json({ ok: true });
  });
}

module.exports = { pasangRuteTransfer };
