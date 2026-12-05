const multer = require('multer');
const XLSX = require('xlsx');
const impor = require('./layanan-impor');
const master = require('./layanan-master-barang');

const unggahFile = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const unggahZip = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 1 } });

/**
 * Alamat API Upload Massal. Hak akses tiap jenis data mengikuti menunya sendiri
 * (misalnya upload pemasok hanya untuk akun yang boleh membuka menu Pemasok).
 */
function pasangRuteImpor(r, db, folderFotoBarang, ambilFoto = fetch) {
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
  // Foto barang dari ZIP: nama file = SKU. Khusus admin. Dipasang sebelum rute /impor/:jenis/...
  const admin = (req, res, next) => (req.pengguna.peran === 'admin' ? next() : res.status(403).json({ pesan: 'Hanya admin yang boleh.' }));
  r.get('/impor/foto/contoh', admin, (req, res) => {
    const buku = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet([
      ['Upload foto barang (ZIP)'], [],
      ['1. Kumpulkan foto barang (JPG, PNG, atau WEBP, maksimal 3 MB per foto) dalam satu folder.'],
      ['2. Beri nama tiap file sama dengan Nama Barang (SKU)-nya. Huruf besar/kecil tidak berpengaruh.'],
      ['3. Jadikan satu file ZIP, lalu upload di Stok > Impor / Ekspor > Foto.'],
      ['4. Foto lama barang itu akan diganti.'], [],
      ['Contoh nama file'], ['Aulet Cream 40.jpg'], ['Bellina Black 39.png'],
    ]), 'Petunjuk');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="contoh-foto.xlsx"');
    res.send(XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' }));
  });
  r.post('/impor/foto/periksa', admin, unggahZip.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file ZIP-nya dulu.' });
    res.json(master.periksaZipFoto(db, req.file.buffer, impor.perusahaanKerja(db, req.lingkup)));
  });
  r.post('/impor/foto/simpan', admin, unggahZip.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file ZIP-nya dulu.' });
    res.json(master.simpanZipFoto(db, folderFotoBarang, req.file.buffer, impor.perusahaanKerja(db, req.lingkup), req.pengguna.nama));
  });

  r.get('/impor/:jenis/contoh', (req, res) => {
    if (!jenisSah(req, res, false)) return;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="contoh-${req.params.jenis}.xlsx"`);
    res.send(impor.fileContoh(req.params.jenis));
  });
  const jalankan = (simulasi) => async (req, res) => {
    if (!jenisSah(req, res, true)) return;
    if (!req.file) return res.status(400).json({ pesan: 'Pilih filenya dulu.' });
    const hasil = impor.proses(db, req.params.jenis, req.file.buffer, { simulasi, lingkup: req.lingkup }, req.pengguna.nama);
    // Link Foto diunduh setelah datanya tersimpan (di luar transaksi); yang gagal dilaporkan, datanya tetap.
    hasil.fotoGagal = simulasi ? [] : await master.unduhFotoSusulan(db, folderFotoBarang, hasil.rincian, ambilFoto);
    for (const r of hasil.rincian) { delete r.susulan; delete r.id; }
    res.json(hasil);
  };
  // Dua langkah: periksa dulu (tidak menyimpan), baru simpan.
  r.post('/impor/:jenis/periksa', unggahFile.single('file'), jalankan(true)); // tanpa-await: jalankan lokal = pembuat handler sinkron
  r.post('/impor/:jenis/simpan', unggahFile.single('file'), jalankan(false)); // tanpa-await: jalankan lokal = pembuat handler sinkron
}

module.exports = { pasangRuteImpor };
