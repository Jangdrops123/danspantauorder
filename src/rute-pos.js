const { bolehModal } = require('./layanan-peran');
const pos = require('./layanan-pos');
const auth = require('./auth');
const pelanggan = require('./layanan-pelanggan');

/**
 * Alamat API POS toko offline. Menu "Kasir" untuk berjualan; menu "Laporan Kasir" untuk melihat semua
 * giliran jaga dan penjualan. Membatalkan penjualan butuh kata sandi pengelola (akun admin).
 */
async function pasangRutePos(r, db, khususAdmin, butuh) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const pembatasSetuju = auth.buatPembatas(5, 5 * 60 * 1000);

  // Keadaan kasir akun ini: giliran jaga yang sedang buka (kalau ada), toko yang bisa dipilih, dan rekening transfer.
  r.get('/pos/keadaan', butuh('kasir'), async (req, res) => res.json({
    jaga: await pos.jagaAktif(db, req.pengguna.id), toko: await pos.tokoOffline(db, req.lingkup), akun: await pos.akunTransfer(db), cara: pos.CARA,
  }));
  // Barang yang dijual kasir = barang milik perusahaan toko tempatnya berjaga.
  r.get('/pos/produk', butuh('kasir'), async (req, res) => {
    const j = await pos.jagaAktif(db, req.pengguna.id);
    const t = j ? await db.prepare('SELECT perusahaan_id FROM toko WHERE id = ?').get(j.toko_id) : null;
    res.json(await pos.daftarProduk(db, t ? t.perusahaan_id : req.lingkup));
  });
  r.post('/pos/jaga/mulai', butuh('kasir'), async (req, res) => {
    await pos.mulaiJaga(db, req.body, { ...req.pengguna, lingkup: req.lingkup });
    res.json({ jaga: await pos.jagaAktif(db, req.pengguna.id) });
  });
  r.post('/pos/jaga/selesai', butuh('kasir'), async (req, res) => {
    const j = await pos.jagaAktif(db, req.pengguna.id);
    if (!j) return res.status(400).json({ pesan: 'Tidak ada giliran jaga yang sedang buka.' });
    return res.json(await pos.selesaiJaga(db, j.id, req.body, req.pengguna));
  });

  r.post('/pos/jual', butuh('kasir'), async (req, res) => {
    const j = await pos.jagaAktif(db, req.pengguna.id);
    if (!j) return res.status(400).json({ pesan: 'Mulai jaga dulu sebelum menjual.' });
    const f = await pos.jual(db, j.id, req.body, req.pengguna);
    return res.json({ faktur: f, jaga: await pos.jagaAktif(db, req.pengguna.id) });
  });
  // Penjualan giliran jaga yang sedang buka (untuk dicetak ulang atau dibatalkan).
  r.get('/pos/jual', butuh('kasir'), async (req, res) => {
    const j = await pos.jagaAktif(db, req.pengguna.id);
    res.json(j ? await pos.daftarJual(db, { jaga_id: j.id, batas: 200 }) : []);
  });
  r.get('/pos/jual/:id', butuh('kasir', 'kasir-laporan'), async (req, res) => {
    const f = await pos.detailJual(db, id(req), { denganHpp: bolehModal(req) });
    // Faktur perusahaan lain diperlakukan seperti tidak ada.
    if (req.lingkup !== 0 && f.perusahaan_id !== req.lingkup) return res.status(404).json({ pesan: 'Penjualan tidak ditemukan.' });
    // Kasir hanya boleh membuka fakturnya sendiri pada giliran yang sedang berjalan.
    if (!(req.izin === null || req.izin.includes('kasir-laporan'))) {
      const j = await pos.jagaAktif(db, req.pengguna.id);
      if (!j || f.jaga_id !== j.id) return res.status(403).json({ pesan: 'Faktur ini bukan dari giliran jaga yang sedang berjalan.' });
    }
    return res.json(f);
  });
  // Pembatalan: kasir memasukkan username dan kata sandi pengelola (akun admin). Salah 5 kali ditahan 5 menit.
  r.post('/pos/jual/:id/batal', butuh('kasir'), async (req, res) => {
    const kunci = `batal-${req.pengguna.id}`;
    if (pembatasSetuju.diblokir(kunci)) return res.status(429).json({ pesan: 'Terlalu banyak percobaan kata sandi pengelola. Coba lagi 5 menit lagi.' });
    const pengelola = await auth.cekPengelola(db, req.body.pengelola, req.body.sandi);
    if (!pengelola) { pembatasSetuju.gagal(kunci); return res.status(403).json({ pesan: 'Username atau kata sandi pengelola salah. Pembatalan butuh persetujuan akun admin.' }); }
    pembatasSetuju.berhasil(kunci);
    const f = await pos.batalJual(db, id(req), { alasan: req.body.alasan }, `${req.pengguna.nama} (disetujui ${pengelola.nama})`);
    return res.json({ faktur: f, jaga: await pos.jagaAktif(db, req.pengguna.id) });
  });

  // Kasir > Pelanggan. Kasir juga boleh mencari & menambah dari layar kasir; ubah / nonaktifkan hanya menu Pelanggan.
  r.get('/pelanggan', butuh('pelanggan', 'kasir'), async (req, res) => res.json(await pelanggan.daftar(db, { cari: String(req.query.cari || '') })));
  r.post('/pelanggan', butuh('pelanggan', 'kasir'), async (req, res) => res.json({ id: await pelanggan.simpan(db, 0, req.body) }));
  r.post('/pelanggan/:id', butuh('pelanggan'), async (req, res) => res.json({ id: await pelanggan.simpan(db, id(req), req.body) }));

  // Laporan kasir: semua giliran jaga dan penjualan pada rentang tanggal.
  r.get('/pos/laporan', butuh('kasir-laporan'), async (req, res) => {
    const saring = { dari: req.query.dari, sampai: req.query.sampai, lingkup: req.lingkup };
    const jual = await pos.daftarJual(db, { ...saring, cari: String(req.query.cari || ''), denganHpp: bolehModal(req) });
    const sah = jual.filter((j) => !j.batal_pada);
    res.json({
      bolehHpp: bolehModal(req), jaga: await pos.daftarJaga(db, saring), jual,
      ringkas: {
        transaksi: sah.length, batal: jual.length - sah.length, hargaDiubah: sah.filter((j) => j.harga_diubah).length, selisihHarga: sah.reduce((s, j) => s + (j.selisih_harga || 0), 0), nilai: sah.reduce((s, j) => s + j.total, 0), qty: sah.reduce((s, j) => s + j.total_qty, 0),
        tunai: sah.filter((j) => j.cara_bayar === 'tunai').reduce((s, j) => s + j.total, 0), transfer: sah.filter((j) => j.cara_bayar === 'transfer').reduce((s, j) => s + j.total, 0),
        ...(bolehModal(req) ? { hpp: sah.reduce((s, j) => s + (j.hpp || 0), 0) } : {}),
      },
    });
  });
}

module.exports = { pasangRutePos };
