const desty = require('./layanan-desty');
const produkDesty = require('./layanan-desty-produk');

/** Menu Admin > Sambungan Desty. Semuanya khusus admin. */
async function pasangRuteDesty(r, db, khususAdmin, folderFotoBarang = '') {
  // Daftar produk dari Desty: dijalankan di belakang layar atas perintah admin. Hanya membaca dari Desty.
  r.post('/sambungan/desty/produk', khususAdmin, async (req, res) => {
    const m = await produkDesty.tarikDiLatar(db, { folderFoto: folderFotoBarang, oleh: req.pengguna.nama });
    res.json({ ...m, sambungan: await desty.ambilSambungan(db) });
  });
  r.get('/sambungan/desty', khususAdmin, async (req, res) => res.json(await desty.ambilSambungan(db)));
  r.post('/sambungan/desty', khususAdmin, async (req, res) => res.json(await desty.simpanSambungan(db, req.body)));
  // Mengirim data akun utama Desty ke Desty: hanya lewat tombol yang ditekan admin, dengan centang persetujuan.
  r.post('/sambungan/desty/ajukan', khususAdmin, async (req, res) => {
    if (req.body.setuju !== true) return res.status(400).json({ pesan: 'Centang dulu pernyataan bahwa pemilik akun Desty sudah mengizinkan.' });
    res.json(await desty.ajukan(db));
  });
  // Data akses kiriman tim Desty (applyId, username, mobile) diketik admin sendiri di layar.
  r.post('/sambungan/desty/akses', khususAdmin, async (req, res) => res.json(await desty.pakaiAkses(db, { applyId: req.body.applyId, username: req.body.usernameDesty, mobile: req.body.mobile })));
  r.post('/sambungan/desty/kunci', khususAdmin, async (req, res) => res.json(await desty.ambilKunci(db)));
  r.post('/sambungan/desty/putuskan', khususAdmin, async (req, res) => res.json(await desty.putuskan(db)));
  r.post('/sambungan/desty/toko', khususAdmin, async (req, res) => res.json(await desty.pasangkanToko(db, String(req.body.platform || ''), String(req.body.storeId || ''), req.body.tokoId)));
  r.post('/sambungan/desty/tarik', khususAdmin, async (req, res) => {
    // Bawaan: dimulai di belakang layar dan langsung dijawab (satu giliran bisa beberapa menit).
    // { tunggu: true } menunggu sampai selesai; dipakai pengujian dan giliran yang pasti singkat.
    if (req.body.tunggu === true) {
      const hasil = await desty.tarik(db);
      return res.json({ hasil, sambungan: await desty.ambilSambungan(db) });
    }
    const m = desty.tarikDiLatar(db);
    return res.json({ ...m, sambungan: await desty.ambilSambungan(db) });
  });
}

module.exports = { pasangRuteDesty };
