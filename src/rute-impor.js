const multer = require('multer');
const impor = require('./layanan-impor');

const unggahFile = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

/**
 * Alamat API Upload Massal. Hak akses tiap jenis data mengikuti menunya sendiri
 * (misalnya upload pemasok hanya untuk akun yang boleh membuka menu Pemasok).
 */
function pasangRuteImpor(r, db) {
  const boleh = (req, kunci) => !kunci || req.izin === null || req.izin.includes(kunci);
  /** Pastikan jenisnya ada dan akun ini berhak; kalau tidak, jawab sendiri dan kembalikan null. */
  const jenisSah = (req, res, bisaSimpan) => {
    let j;
    try { j = impor.ambilJenis(req.params.jenis, { bisaSimpan }); } catch (e) { res.status(404).json({ pesan: e.message }); return null; }
    if (!boleh(req, j.izin) || (j.khususAdmin && req.pengguna.peran !== 'admin')) { res.status(403).json({ pesan: 'Akun ini tidak punya akses ke bagian itu.' }); return null; }
    return j;
  };

  r.get('/impor', (req, res) => res.json(impor.daftarJenis((k) => boleh(req, k), req.pengguna.peran === 'admin')));
  // Daftar barang dari file untuk mengisi formulir dokumen (tidak menyimpan apa pun).
  // Dipakai formulir dokumen di Gudang dan Pembelian, jadi hanya untuk akun yang boleh membuka salah satunya.
  const MENU_DOKUMEN = ['pengajuan', 'purchase-order', 'barang-masuk', 'retur-pemasok', 'tagihan-pemasok', 'opname', 'stok'];
  const bolehDokumen = (req, res, next) => (MENU_DOKUMEN.some((k) => boleh(req, k)) ? next() : res.status(403).json({ pesan: 'Akun ini tidak punya akses ke bagian itu.' }));
  r.post('/impor/daftar-barang/baca', bolehDokumen, unggahFile.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih filenya dulu.' });
    res.json(impor.bacaDaftarBarang(req.file.buffer));
  });
  r.get('/impor/:jenis/contoh', (req, res) => {
    if (!jenisSah(req, res, false)) return;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="contoh-${req.params.jenis}.xlsx"`);
    res.send(impor.fileContoh(req.params.jenis));
  });
  const jalankan = (simulasi) => (req, res) => {
    if (!jenisSah(req, res, true)) return;
    if (!req.file) return res.status(400).json({ pesan: 'Pilih filenya dulu.' });
    res.json(impor.proses(db, req.params.jenis, req.file.buffer, { simulasi, lingkup: req.lingkup }, req.pengguna.nama));
  };
  // Dua langkah: periksa dulu (tidak menyimpan), baru simpan.
  r.post('/impor/:jenis/periksa', unggahFile.single('file'), jalankan(true));
  r.post('/impor/:jenis/simpan', unggahFile.single('file'), jalankan(false));
}

module.exports = { pasangRuteImpor };
