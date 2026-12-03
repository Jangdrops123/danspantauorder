const multer = require('multer');
const stok = require('./layanan-stok');
const { transaksi } = require('./db');
const { laporanKeuangan } = require('./layanan-keuangan');
const { bacaFile, cariJudul, ambil, teks, angka } = require('./baca-file');
const fotoBarang = require('./layanan-foto-barang');
const produk = require('./layanan-produk');
const perusahaan = require('./layanan-perusahaan');

const unggah = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const unggahFoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });

const ALIAS = {
  kode: ['kode', 'kode barang', 'sku', 'kode sku'],
  nama: ['nama', 'nama barang'],
  stok: ['stok', 'stok fisik', 'stok awal', 'jumlah', 'qty'],
  modal: ['modal', 'hpp', 'harga modal', 'harga beli', 'harga beli (hpp)', 'harga beli/hpp'],
  min: ['stok minimum', 'stok min', 'min', 'minimum'],
  barcode: ['barcode', 'barcode/sku', 'kode barcode'],
  jenis: ['jenis', 'jenis barang'],
  satuan: ['satuan'],
  kategori: ['kategori'],
  harga_jual: ['harga jual'],
  kemasan: ['kemasan', 'dus', 'dus / kemasan'],
  isi: ['isi bundle', 'isi'],
};

const ALIAS_BUNDLE = {
  sku: ['sku bundle', 'kode bundle', 'bundle', 'sku'],
  nama: ['nama bundle', 'nama'],
  harga_jual: ['harga jual'],
  kode_isi: ['kode isi', 'isi produk', 'kode produk', 'produk isi', 'kode barang', 'produk'],
  jumlah_isi: ['jumlah isi', 'jumlah', 'qty'],
  isi_teks: ['isi bundle'],
};

/** Alamat API stok gudang dan keuangan. Dipasang setelah pemeriksaan "sudah masuk". */
function pasangRuteStok(r, db, khususAdmin, butuh, folderFotoBarang) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  // Modal (harga pokok) hanya dikirim ke admin dan ke akun yang boleh membuka Keuangan.
  const bolehModal = (req) => req.izin === null || req.izin.includes('keuangan');
  // Barang milik perusahaan lain diperlakukan seperti tidak ada.
  r.param('id', (req, res, next) => {
    if (/^\/stok\/barang\/\d+/.test(req.path) && !perusahaan.milikBarang(db, id(req), req.lingkup)) return res.status(404).json({ pesan: 'Barang tidak ditemukan.' });
    return next();
  });

  r.get('/stok', butuh('stok'), (req, res) => res.json(stok.daftarStok(db, { cari: String(req.query.cari || ''), denganModal: bolehModal(req), perusahaan: req.lingkup })));
  r.get('/stok/mutasi', butuh('mutasi'), (req, res) => res.json(stok.semuaMutasi(db, { cari: String(req.query.cari || ''), jenis: String(req.query.jenis || ''), dari: req.query.dari, sampai: req.query.sampai, perusahaan: req.lingkup })));
  r.get('/stok/barang/:id/mutasi', butuh('stok', 'mutasi'), (req, res) => {
    const m = stok.riwayatMutasi(db, id(req));
    if (!bolehModal(req)) for (const x of m) delete x.modal;
    res.json(m);
  });

  // Foto produk (opsional). Tampil di semua halaman yang memuat barang, jadi boleh dilihat semua akun yang sudah masuk;
  // dipasang dan dihapus oleh admin.
  r.get('/stok/foto-peta', (req, res) => res.json(fotoBarang.petaFoto(db, req.lingkup)));
  r.get('/stok/barang/:id/foto', (req, res) => {
    const f = fotoBarang.lokasiFoto(db, folderFotoBarang, id(req));
    if (!f) return res.status(404).json({ pesan: 'Barang ini belum punya foto.' });
    res.setHeader('Content-Type', { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[f.jenis]);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.sendFile(f.lokasi);
  });
  r.post('/stok/barang/:id/foto', khususAdmin, unggahFoto.single('file'), (req, res) => res.json({ foto: fotoBarang.simpanFoto(db, folderFotoBarang, id(req), req.file && req.file.buffer) }));
  r.post('/stok/barang/:id/foto/hapus', khususAdmin, (req, res) => { fotoBarang.hapusFoto(db, folderFotoBarang, id(req)); res.json({ ok: true }); });

  // Barang baru / ubah barang: data dasar (kode, nama, HPP, stok minimum) lalu rinciannya (barcode, jenis, dus, dan lainnya).
  r.post('/stok/barang', khususAdmin, (req, res) => res.json({ id: transaksi(db, () => {
    const idBaru = stok.buatBarang(db, { ...req.body, perusahaan_id: perusahaan.kerja(db, req.lingkup) });
    produk.simpanRincian(db, idBaru, req.body);
    return idBaru;
  }) }));
  r.post('/stok/barang/:id', khususAdmin, (req, res) => {
    transaksi(db, () => { stok.ubahBarang(db, id(req), req.body); produk.simpanRincian(db, id(req), req.body); });
    res.json({ ok: true });
  });
  r.post('/stok/barang/:id/masuk', butuh('stok'), (req, res) => {
    // Harga beli hanya boleh diisi oleh yang berhak melihat modal.
    const isian = { jumlah: req.body.jumlah, catatan: req.body.catatan, modal: bolehModal(req) ? req.body.modal : undefined };
    const b = transaksi(db, () => stok.stokMasuk(db, id(req), isian, req.pengguna.nama));
    res.json({ id: b.id, kode: b.kode, stok: b.stok });
  });
  // Barang keluar manual (di luar pesanan): alasannya wajib, tercatat di Riwayat Keluar-Masuk.
  r.post('/stok/barang/:id/keluar', butuh('stok'), (req, res) => {
    const b = transaksi(db, () => stok.stokKeluar(db, id(req), { jumlah: req.body.jumlah, alasan: req.body.alasan, biaya: req.body.biaya }, req.pengguna.nama));
    res.json({ id: b.id, kode: b.kode, stok: b.stok });
  });
  r.post('/stok/barang/:id/opname', khususAdmin, (req, res) => {
    const b = stok.stokOpname(db, id(req), req.body, req.pengguna.nama);
    res.json({ id: b.id, kode: b.kode, stok: b.stok });
  });

  // Seluruh daftar barang sebagai file Excel (bisa diisi lalu di-upload lagi), dan contoh file impornya.
  const kirimExcel = (res, nama, isi) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nama}"`);
    res.send(isi);
  };
  r.get('/stok/unduh', khususAdmin, (req, res) => kirimExcel(res, 'data-produk.xlsx', produk.eksporExcel(db, req.lingkup)));
  // Bundle: file Excel khusus (SKU bundle dan barang isinya), contoh filenya, dan ekspornya.
  r.get('/stok/bundle/contoh', khususAdmin, (req, res) => kirimExcel(res, 'contoh-impor-bundle.xlsx', produk.contohBundleExcel()));
  r.get('/stok/bundle/unduh', khususAdmin, (req, res) => kirimExcel(res, 'daftar-bundle.xlsx', produk.eksporBundleExcel(db, req.lingkup)));
  r.post('/stok/bundle/unggah', khususAdmin, unggah.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    let ketemu = null; let lembar = null;
    try {
      for (const t of bacaFile(req.file.buffer)) { ketemu = cariJudul(t.baris, ALIAS_BUNDLE, ['sku']); if (ketemu) { lembar = t; break; } }
    } catch (e) { /* ditangani di bawah */ }
    if (!ketemu) return res.status(400).json({ pesan: 'Kolom "SKU Bundle" tidak ditemukan. Pakai file dari tombol "Contoh file bundle".' });
    const isi = (b, k) => teks(ambil(b, ketemu.peta, k));
    const baris = lembar.baris.slice(ketemu.indeks + 1).map((b) => ({
      sku: isi(b, 'sku'), nama: isi(b, 'nama'), kodeIsi: isi(b, 'kode_isi'), isiTeks: isi(b, 'isi_teks'),
      harga_jual: isi(b, 'harga_jual') ? angka(ambil(b, ketemu.peta, 'harga_jual')) : '',
      jumlahIsi: isi(b, 'jumlah_isi') ? angka(ambil(b, ketemu.peta, 'jumlah_isi')) : '',
    }));
    return res.json(produk.imporBundle(db, baris, perusahaan.kerja(db, req.lingkup)));
  });
  r.get('/stok/contoh', khususAdmin, (req, res) => kirimExcel(res, 'contoh-impor-produk.xlsx', produk.contohExcel()));

  // Isi banyak barang sekaligus dari file: kolom Kode wajib; Stok, Modal, Stok Minimum, Nama opsional.
  r.post('/stok/unggah', khususAdmin, unggah.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    let ketemu = null;
    let lembar = null;
    try {
      for (const t of bacaFile(req.file.buffer)) {
        ketemu = cariJudul(t.baris, ALIAS, ['kode']);
        if (ketemu) { lembar = t; break; }
      }
    } catch (e) { /* ditangani di bawah */ }
    if (!ketemu) return res.status(400).json({ pesan: 'Kolom "Kode" tidak ditemukan. Pakai file dari tombol "Contoh file impor" sebagai contoh.' });

    const milik = perusahaan.kerja(db, req.lingkup); // semua barang di file ini dicatat atas perusahaan yang sedang dibuka
    const hasil = transaksi(db, () => {
      let barang = 0; let baru = 0; let stokDiubah = 0; const galat = [];
      const rincian = []; // diisi di putaran kedua, setelah semua barang (termasuk dus dan isi bundle) terdaftar
      for (let i = ketemu.indeks + 1; i < lembar.baris.length; i++) {
        const b = lembar.baris[i];
        const kode = teks(ambil(b, ketemu.peta, 'kode'));
        if (!kode) continue;
        try {
          if (kode.includes('+')) throw new Error('kode tidak boleh memakai tanda +');
          const lama = stok.cariBarang(db, kode, milik);
          const idBarang = lama ? lama.id : stok.pastikanBarang(db, kode.replace(/\s+/g, ' ').trim().slice(0, 80), milik);
          if (!lama) baru++;
          const isi = (k) => teks(ambil(b, ketemu.peta, k));
          const bundle = isi('jenis').toLowerCase() === 'bundle';
          const tambahan = {};
          for (const k of ['barcode', 'jenis', 'satuan', 'kategori', 'kemasan', 'isi']) if (isi(k)) tambahan[k] = isi(k);
          if (isi('harga_jual')) tambahan.harga_jual = angka(ambil(b, ketemu.peta, 'harga_jual'));
          if (Object.keys(tambahan).length) rincian.push({ kode, idBarang, tambahan });
          const ubah = {};
          if (isi('nama')) ubah.nama = isi('nama');
          if (isi('modal') && !bundle) ubah.modal = angka(ambil(b, ketemu.peta, 'modal'));
          if (isi('min')) ubah.stok_min = Math.round(angka(ambil(b, ketemu.peta, 'min')));
          if (Object.keys(ubah).length) stok.ubahBarang(db, idBarang, ubah);
          if (isi('stok') && !bundle) {
            const sebelum = stok.ambilBarang(db, idBarang).stok;
            const sesudah = stok.stokOpname(db, idBarang, { stok: Math.round(angka(ambil(b, ketemu.peta, 'stok'))), catatan: 'Dari file upload' }, req.pengguna.nama).stok;
            if (sebelum !== sesudah) stokDiubah++;
          }
          barang++;
        } catch (e) {
          if (galat.length < 10) galat.push(`${kode}: ${e.message}`);
        }
      }
      for (const x of rincian) {
        try { produk.simpanRincian(db, x.idBarang, x.tambahan); } catch (e) { if (galat.length < 10) galat.push(`${x.kode}: ${e.message}`); }
      }
      return { barang, baru, stokDiubah, galat };
    });
    res.json(hasil);
  });

  r.get('/keuangan', butuh('keuangan'), (req, res) => res.json(laporanKeuangan(db, { bulan: req.query.bulan, toko: req.query.toko, perusahaan: req.lingkup })));
}

module.exports = { pasangRuteStok };
