const multer = require('multer');
const { transaksi } = require('./db');
const { bacaFile, cariJudul, ambil, teks, angka } = require('./baca-file');
const lokasi = require('./layanan-lokasi');
const terima = require('./layanan-terima');
const opname = require('./layanan-opname');
const rijek = require('./layanan-rijek');
const stok = require('./layanan-stok');
const foto = require('./layanan-foto-rijek');

const unggah = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const unggahFoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });

const ALIAS_LOKASI = { kode: ['kode', 'kode barang', 'sku', 'kode sku'], lokasi: ['lokasi', 'rak', 'lokasi rak', 'kode lokasi', 'kode rak'] };
const ALIAS_OPNAME = { kode: ['kode', 'kode barang', 'sku', 'kode sku'], hitung: ['hasil hitung', 'hitung', 'stok fisik', 'jumlah', 'qty'] };
const ALIAS_TERIMA = {
  kode: ['kode', 'kode barang', 'sku', 'kode sku'],
  jumlah: ['jumlah', 'qty', 'jumlah masuk', 'stok'],
  harga: ['harga', 'harga beli', 'modal', 'hpp', 'harga modal'],
};

/** Baca file tabel dan kembalikan baris datanya menurut alias kolom. */
function bacaTabel(buffer, alias, wajib) {
  let ketemu = null; let lembar = null;
  try {
    for (const t of bacaFile(buffer)) {
      ketemu = cariJudul(t.baris, alias, wajib);
      if (ketemu) { lembar = t; break; }
    }
  } catch (e) { /* ditangani di bawah */ }
  if (!ketemu) return null;
  const hasil = [];
  for (let i = ketemu.indeks + 1; i < lembar.baris.length; i++) {
    const b = lembar.baris[i];
    const kode = teks(ambil(b, ketemu.peta, 'kode'));
    if (kode) hasil.push({ kode, ambil: (k) => ambil(b, ketemu.peta, k) });
  }
  return hasil;
}

/**
 * Alamat API menu Gudang: Lokasi & Rak, Barang Masuk, Stok Opname, Barang Rijek.
 * Hak akses mengikuti menu yang dicentang; tindakan yang mengubah stok secara besar atau
 * membatalkan dokumen hanya untuk admin.
 */
function pasangRuteGudang(r, db, khususAdmin, butuh, folderFoto) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  /** Isian dari layar ditambah perusahaan yang sedang dibuka (tidak bisa dipalsukan dari layar). */
  const denganPerusahaan = (req) => ({ ...req.body, perusahaan_id: req.lingkup > 0 ? req.lingkup : undefined });
  // Harga beli / nilai rupiah hanya untuk admin dan akun yang boleh membuka Keuangan.
  const bolehModal = (req) => req.izin === null || req.izin.includes('keuangan');
  const admin = (req) => req.pengguna.peran === 'admin';
  const oleh = (req) => req.pengguna.nama;

  // ---------- Lokasi & Rak ----------
  r.get('/lokasi', butuh('lokasi', 'stok', 'opname', 'barang-masuk'), (req, res) => res.json(lokasi.daftarLokasi(db)));
  r.get('/lokasi/barang', butuh('lokasi'), (req, res) => res.json(lokasi.barangDenganLokasi(db, { cari: String(req.query.cari || ''), lokasi: String(req.query.lokasi || ''), perusahaan: req.lingkup })));
  r.post('/lokasi', butuh('lokasi'), (req, res) => res.json({ id: lokasi.buatLokasi(db, req.body) }));
  r.post('/lokasi/berurutan', butuh('lokasi'), (req, res) => res.json(transaksi(db, () => lokasi.buatBerurutan(db, req.body))));
  r.post('/lokasi/barang/:id', butuh('lokasi'), (req, res) => { transaksi(db, () => lokasi.aturLokasiBarang(db, id(req), req.body.lokasi_id)); res.json({ ok: true }); });
  r.post('/lokasi/barang/:id/lain', butuh('lokasi'), (req, res) => res.json({ jumlah: transaksi(db, () => lokasi.aturLokasiLain(db, id(req), req.body.lokasi_ids)) }));
  r.post('/lokasi/unggah', butuh('lokasi'), unggah.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    const baris = bacaTabel(req.file.buffer, ALIAS_LOKASI, ['kode', 'lokasi']);
    if (!baris) return res.status(400).json({ pesan: 'Kolom "Kode" dan "Lokasi" tidak ditemukan di file.' });
    res.json(transaksi(db, () => lokasi.aturDariDaftar(db, baris.map((b) => ({ kode: b.kode, lokasi: teks(b.ambil('lokasi')) })), require('./layanan-perusahaan').kerja(db, req.lingkup))));
  });
  r.post('/lokasi/:id', butuh('lokasi'), (req, res) => { lokasi.ubahLokasi(db, id(req), req.body); res.json({ ok: true }); });
  r.post('/lokasi/:id/hapus', khususAdmin, (req, res) => { lokasi.hapusLokasi(db, id(req)); res.json({ ok: true }); });

  // ---------- Barang Masuk ----------
  r.get('/terima', butuh('barang-masuk'), (req, res) => res.json({
    sumber: terima.SUMBER,
    baris: terima.daftar(db, { status: String(req.query.status || ''), cari: String(req.query.cari || ''), dari: req.query.dari, sampai: req.query.sampai, denganHarga: bolehModal(req), perusahaan: req.lingkup }),
    bolehHarga: bolehModal(req),
  }));
  r.get('/terima/po-terbuka', butuh('barang-masuk'), (req, res) => res.json(require('./layanan-po').terbuka(db, { denganHarga: bolehModal(req), perusahaan: req.lingkup })));
  r.get('/terima/barang', butuh('barang-masuk'), (req, res) => res.json(stok.daftarStok(db, { perusahaan: req.lingkup }).baris.filter((b) => b.aktif && b.jenis !== 'bundle').map((b) => ({ kode: b.kode, nama: b.nama, barcode: b.barcode || '' }))));
  r.get('/terima/:id', butuh('barang-masuk'), (req, res) => res.json(terima.detail(db, id(req), { denganHarga: bolehModal(req) })));
  // File hanya dibaca dan dikembalikan sebagai baris formulir; belum ada yang disimpan.
  r.post('/terima/baca-file', butuh('barang-masuk'), unggah.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    const baris = bacaTabel(req.file.buffer, ALIAS_TERIMA, ['kode', 'jumlah']);
    if (!baris) return res.status(400).json({ pesan: 'Kolom "Kode" dan "Jumlah" tidak ditemukan di file.' });
    res.json(baris.slice(0, 500).map((b) => ({
      kode: b.kode,
      jumlah: Math.round(angka(b.ambil('jumlah'))) || '',
      harga: bolehModal(req) && teks(b.ambil('harga')) ? Math.round(angka(b.ambil('harga'))) : '',
    })));
  });
  r.post('/terima', butuh('barang-masuk'), (req, res) => res.json({ id: terima.simpanDraf(db, 0, denganPerusahaan(req), oleh(req), { bolehHarga: bolehModal(req) }) }));
  r.post('/terima/:id', butuh('barang-masuk'), (req, res) => res.json({ id: terima.simpanDraf(db, id(req), denganPerusahaan(req), oleh(req), { bolehHarga: bolehModal(req) }) }));
  r.post('/terima/:id/posting', butuh('barang-masuk'), (req, res) => {
    // Harga beli yang berbeda dari PO / pembelian terakhir harus disetujui dulu (setujuHarga) sebelum stok dan HPP berubah.
    const d = terima.posting(db, id(req), oleh(req), { setujuHarga: req.body.setujuHarga === true, bolehHarga: bolehModal(req) });
    if (d.perluSetuju) return res.json(d);
    return res.json({ id: d.id, nomor: d.nomor, total_pcs: d.total_pcs });
  });
  r.post('/terima/:id/batal', butuh('barang-masuk'), (req, res) => {
    // Membuang draf boleh oleh pembuatnya; membatalkan dokumen yang sudah menambah stok hanya admin.
    if (terima.detail(db, id(req)).status === 'selesai' && !admin(req)) return res.status(403).json({ pesan: 'Hanya admin yang boleh membatalkan dokumen yang sudah diposting.' });
    const hasil = terima.batalkan(db, id(req), req.body.alasan, oleh(req));
    res.json({ ok: true, ...hasil });
  });

  // ---------- Stok Opname ----------
  r.get('/opname', butuh('opname'), (req, res) => res.json(opname.daftar(db, { dari: req.query.dari, sampai: req.query.sampai, status: String(req.query.status || ''), perusahaan: req.lingkup })));
  // Excel: contoh file, ekspor satu sesi (lembar hitung atau hasil), dan impor hasil hitung.
  const kirimExcel = (res, nama, isi) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nama}"`);
    res.send(isi);
  };
  r.get('/opname/contoh', butuh('opname'), (req, res) => kirimExcel(res, 'contoh-impor-opname.xlsx', opname.contohExcel()));
  r.get('/opname/:id/unduh', butuh('opname'), (req, res) => {
    const f = opname.eksporExcel(db, id(req), { lihatSistem: admin(req), denganNilai: false });
    kirimExcel(res, f.nama, f.isi);
  });
  r.post('/opname/:id/unggah', butuh('opname'), unggah.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    const baris = bacaTabel(req.file.buffer, ALIAS_OPNAME, ['kode', 'hitung']);
    if (!baris) return res.status(400).json({ pesan: 'Kolom "Kode" dan "Hasil Hitung" tidak ditemukan di file. Pakai file dari tombol "Export Excel" sesi ini.' });
    return res.json(opname.imporHitung(db, id(req), baris.map((b) => {
      const mentah = teks(b.ambil('hitung'));
      return { kode: b.kode, hitung: mentah === '' ? '' : angka(b.ambil('hitung')) };
    }), oleh(req)));
  });
  r.get('/opname/:id', butuh('opname'), (req, res) => res.json(opname.detail(db, id(req), { lihatSistem: admin(req), denganNilai: bolehModal(req) })));
  r.post('/opname', khususAdmin, (req, res) => res.json({ id: opname.buat(db, denganPerusahaan(req), oleh(req)) }));
  r.post('/opname/:id/hitung', butuh('opname'), (req, res) => res.json({ tersimpan: opname.isiHitung(db, id(req), req.body.baris, oleh(req)) }));
  r.post('/opname/:id/ajukan', butuh('opname'), (req, res) => { opname.ajukan(db, id(req), oleh(req)); res.json({ ok: true }); });
  r.post('/opname/:id/kembalikan', khususAdmin, (req, res) => { opname.kembalikan(db, id(req)); res.json({ ok: true }); });
  r.post('/opname/:id/setujui', khususAdmin, (req, res) => res.json(opname.setujui(db, id(req), oleh(req))));
  r.post('/opname/:id/batal', khususAdmin, (req, res) => { opname.batalkan(db, id(req)); res.json({ ok: true }); });

  // ---------- Barang Rijek ----------
  r.get('/rijek', butuh('rijek'), (req, res) => res.json({
    sumber: rijek.SUMBER, tindak: rijek.TINDAK, bolehNilai: bolehModal(req),
    ...rijek.daftar(db, { status: String(req.query.status || ''), sumber: String(req.query.sumber || ''), cari: String(req.query.cari || ''), dari: req.query.dari, sampai: req.query.sampai, denganNilai: bolehModal(req), perusahaan: req.lingkup }),
  }));
  r.get('/rijek/barang', butuh('rijek'), (req, res) => res.json(stok.daftarStok(db, { perusahaan: req.lingkup }).baris.filter((b) => b.aktif).map((b) => ({ kode: b.kode, stok: b.stok }))));
  r.post('/rijek', butuh('rijek'), (req, res) => res.json({ id: rijek.catat(db, denganPerusahaan(req), oleh(req)) }));
  r.post('/rijek/:id/tindak', butuh('rijek'), (req, res) => { rijek.tindak(db, id(req), req.body, oleh(req)); res.json({ ok: true }); });
  r.post('/rijek/:id/batal-tindak', khususAdmin, (req, res) => { rijek.batalTindak(db, id(req), oleh(req)); res.json({ ok: true }); });
  r.post('/rijek/:id/hapus', khususAdmin, (req, res) => {
    rijek.hapus(db, id(req), oleh(req));
    foto.bersihkanFotoYatim(db, folderFoto);
    res.json({ ok: true });
  });

  // Foto bukti barang rijek.
  r.get('/rijek/:id/foto', butuh('rijek'), (req, res) => res.json({ maks: foto.FOTO_MAKS, foto: foto.daftarFoto(db, id(req)) }));
  r.post('/rijek/:id/foto', butuh('rijek'), unggahFoto.single('file'), (req, res) => res.json({ id: foto.simpanFoto(db, folderFoto, id(req), req.file && req.file.buffer, oleh(req)) }));
  r.get('/rijek/foto/:id/file', butuh('rijek'), (req, res) => {
    const f = foto.lokasiFoto(db, folderFoto, id(req));
    if (!f) return res.status(404).json({ pesan: 'Foto tidak ditemukan.' });
    res.setHeader('Content-Type', { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[f.jenis]);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(f.lokasi);
  });
  r.post('/rijek/foto/:id/hapus', butuh('rijek'), (req, res) => { foto.hapusFoto(db, folderFoto, id(req)); res.json({ ok: true }); });
}

module.exports = { pasangRuteGudang };
