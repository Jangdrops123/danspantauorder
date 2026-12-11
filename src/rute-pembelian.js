const pemasok = require('./layanan-pemasok');
const pengajuan = require('./layanan-pengajuan');
const po = require('./layanan-po');
const tagihan = require('./layanan-tagihan');
const returBeli = require('./layanan-retur-beli');
const stok = require('./layanan-stok');
const perusahaan = require('./layanan-perusahaan');
const multer = require('multer');
const lampiran = require('./layanan-lampiran');
const { transaksi } = require('./db');

const unggahLampiran = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

/**
 * Alamat API menu Pembelian: Pemasok, Pengajuan, Purchase Order, Tagihan Pemasok, Retur ke Pemasok.
 * Hak akses mengikuti menu yang dicentang. Memberi akses PO / Tagihan / Retur berarti memberi akses
 * melihat harga beli. Menyetujui pengajuan dan membatalkan dokumen yang sudah berjalan hanya untuk admin.
 */
function pasangRutePembelian(r, db, khususAdmin, butuh, folderLampiran) {
  const id = (req) => parseInt(req.params.id, 10) || 0;
  const oleh = (req) => req.pengguna.nama;
  const admin = (req) => req.pengguna.peran === 'admin';
  const q = (req, k) => String(req.query[k] || '');
  const BELI = ['pemasok', 'pengajuan', 'purchase-order', 'tagihan-pemasok', 'retur-pemasok'];
  const kodeBarang = async (req) => (await stok.daftarStok(db, { perusahaan: req.lingkup })).baris.filter((b) => b.aktif).map((b) => ({ kode: b.kode, nama: b.nama, barcode: b.barcode || '', stok: b.stok }));
  /** Isian dari layar ditambah perusahaan yang sedang dibuka (tidak bisa dipalsukan dari layar). */
  const denganPerusahaan = (req) => ({ ...req.body, perusahaan_id: req.lingkup > 0 ? req.lingkup : undefined });

  // Daftar kode barang untuk isian formulir (tanpa harga).
  r.get('/beli/barang', butuh(...BELI), async (req, res) => res.json(await kodeBarang(req)));
  // Nama pemasok untuk pilihan di formulir (tanpa angka hutang).
  r.get('/beli/pemasok', butuh(...BELI, 'barang-masuk'), async (req, res) => res.json((await pemasok.daftar(db)).filter((p) => p.aktif).map((p) => ({ id: p.id, nama: p.nama, termin_hari: p.termin_hari }))));

  // ---------- Pemasok ----------
  r.get('/pemasok', butuh('pemasok'), async (req, res) => res.json(await pemasok.daftar(db, { cari: q(req, 'cari') })));
  r.post('/pemasok', butuh('pemasok'), async (req, res) => res.json({ id: await pemasok.simpan(db, 0, req.body) }));
  r.post('/pemasok/:id', butuh('pemasok'), async (req, res) => res.json({ id: await pemasok.simpan(db, id(req), req.body) }));

  // ---------- Pengajuan ----------
  r.get('/pengajuan', butuh('pengajuan', 'purchase-order'), async (req, res) => res.json({ status: pengajuan.STATUS, ...await pengajuan.daftar(db, { status: q(req, 'status'), perusahaan: req.lingkup }) }));
  r.get('/pengajuan/saran', butuh('pengajuan'), async (req, res) => res.json(await pengajuan.saran(db, req.lingkup)));
  r.get('/pengajuan/:id', butuh('pengajuan', 'purchase-order'), async (req, res) => res.json(await pengajuan.detail(db, id(req))));
  r.post('/pengajuan', butuh('pengajuan'), async (req, res) => res.json({ id: await pengajuan.buat(db, denganPerusahaan(req), oleh(req)) }));
  r.post('/pengajuan/:id/putuskan', khususAdmin, async (req, res) => { await pengajuan.putuskan(db, id(req), { setuju: !!req.body.setuju, catatan: req.body.catatan }, oleh(req)); res.json({ ok: true }); });
  r.post('/pengajuan/:id/batal', butuh('pengajuan'), async (req, res) => {
    // Menarik pengajuan: pembuatnya sendiri atau admin.
    if (!admin(req) && (await pengajuan.detail(db, id(req))).dibuat_oleh !== oleh(req)) return res.status(403).json({ pesan: 'Hanya pembuat pengajuan atau admin yang boleh membatalkannya.' });
    await pengajuan.batalkan(db, id(req));
    res.json({ ok: true });
  });

  // ---------- Purchase Order ----------
  r.get('/po', butuh('purchase-order'), async (req, res) => res.json({ status: po.STATUS, ...await po.daftar(db, { status: q(req, 'status'), cari: q(req, 'cari'), perusahaan: req.lingkup }) }));
  r.get('/po/pantauan', butuh('purchase-order'), async (req, res) => res.json(await po.pantauan(db, req.lingkup)));
  r.get('/po/saran-harga', butuh('purchase-order'), async (req, res) => res.json(await po.saranHarga(db, req.lingkup)));
  r.get('/po/:id', butuh('purchase-order', 'tagihan-pemasok'), async (req, res) => res.json(await po.detail(db, id(req))));
  r.get('/po/:id/gabungan', butuh('purchase-order', 'tagihan-pemasok'), async (req, res) => res.json(await po.gabungan(db, id(req))));
  r.post('/po', butuh('purchase-order'), async (req, res) => res.json({ id: await po.simpanDraf(db, 0, denganPerusahaan(req), oleh(req)) }));
  r.post('/po/:id', butuh('purchase-order'), async (req, res) => res.json({ id: await po.simpanDraf(db, id(req), denganPerusahaan(req), oleh(req)) }));
  r.post('/po/:id/pesan', butuh('purchase-order'), async (req, res) => res.json({ nomor: await po.pesan(db, id(req), oleh(req)) }));
  r.post('/po/:id/tutup', butuh('purchase-order'), async (req, res) => { await po.tutup(db, id(req), { alasan: req.body.alasan, catatan: req.body.catatan }, oleh(req)); res.json({ ok: true }); });
  r.post('/po/:id/batal', butuh('purchase-order'), async (req, res) => {
    if ((await po.ambilKepala(db, id(req))).status !== 'draf' && !admin(req)) return res.status(403).json({ pesan: 'Hanya admin yang boleh membatalkan PO yang sudah dipesan.' });
    await po.batalkan(db, id(req), req.body.alasan, oleh(req));
    res.json({ ok: true });
  });

  // ---------- Tagihan Pemasok ----------
  r.get('/tagihan', butuh('tagihan-pemasok'), async (req, res) => res.json({ cara: tagihan.CARA, ...await tagihan.daftar(db, { status: q(req, 'status'), cari: q(req, 'cari'), perusahaan: req.lingkup }) }));
  r.get('/tagihan/po-bisa-ditagih', butuh('tagihan-pemasok'), async (req, res) => res.json(
    (await po.daftar(db, { perusahaan: req.lingkup })).baris.filter((p) => !['draf', 'batal'].includes(p.status)).map((p) => ({ id: p.id, nomor: p.nomor, pemasok: p.pemasok })),
  ));
  r.get('/tagihan/saran-po/:id', butuh('tagihan-pemasok'), async (req, res) => {
    // PO perusahaan lain diperlakukan seperti tidak ada.
    if (!await perusahaan.milikDokumen(db, 'po', id(req), req.lingkup)) return res.status(404).json({ pesan: 'PO tidak ditemukan.' });
    res.json(await tagihan.saranDariPo(db, id(req)));
  });
  r.get('/tagihan/:id', butuh('tagihan-pemasok', 'retur-pemasok'), async (req, res) => res.json(await tagihan.detail(db, id(req))));
  r.post('/tagihan', butuh('tagihan-pemasok'), async (req, res) => res.json({ id: await tagihan.buat(db, denganPerusahaan(req), oleh(req)) }));
  r.post('/tagihan/:id/bayar', butuh('tagihan-pemasok'), async (req, res) => {
    const cara = String(req.body.cara || 'transfer');
    if (cara === 'retur') return res.status(400).json({ pesan: 'Potongan retur dicatat lewat menu Retur ke Pemasok.' });
    // Pembayaran dan mutasi kasnya tercatat bersama, atau tidak sama sekali.
    res.json({ id: await transaksi(db, async () => await tagihan.bayar(db, id(req), { tanggal: req.body.tanggal, jumlah: req.body.jumlah, cara, catatan: req.body.catatan, akun_id: req.body.akun_id }, oleh(req))) });
  });
  r.post('/tagihan/bayar/:id/hapus', khususAdmin, async (req, res) => res.json({ tagihan_id: await transaksi(db, async () => await tagihan.hapusBayar(db, id(req))) }));

  // Lampiran tagihan (scan / foto faktur pemasok).
  r.get('/tagihan/:id/lampiran', butuh('tagihan-pemasok'), async (req, res) => res.json({ maks: lampiran.LAMPIRAN_MAKS, lampiran: await lampiran.daftar(db, 'tagihan', id(req)) }));
  r.post('/tagihan/:id/lampiran', butuh('tagihan-pemasok'), unggahLampiran.single('file'), async (req, res) => {
    await tagihan.detail(db, id(req)); // pastikan tagihannya ada
    // multer membaca nama file sebagai latin1; kembalikan ke utf8 supaya huruf khusus tidak rusak.
    const nama = req.file ? Buffer.from(req.file.originalname || '', 'latin1').toString('utf8') : '';
    res.json({ id: await lampiran.simpan(db, folderLampiran, 'tagihan', id(req), { buf: req.file && req.file.buffer, nama }, oleh(req)) });
  });
  // Lampiran dipakai beberapa menu: hak aksesnya mengikuti menu pemilik dokumennya.
  const IZIN_LAMPIRAN = { tagihan: 'tagihan-pemasok', pengeluaran: 'pengeluaran' };
  const bolehLampiran = async (req, res, next) => {
    const kunci = IZIN_LAMPIRAN[await lampiran.jenisDari(db, id(req))];
    if (!kunci) return res.status(404).json({ pesan: 'Lampiran tidak ditemukan.' });
    return butuh(kunci)(req, res, next);
  };
  r.get('/lampiran/:id/file', bolehLampiran, async (req, res) => {
    const f = await lampiran.lokasi(db, folderLampiran, id(req));
    if (!f) return res.status(404).json({ pesan: 'Lampiran tidak ditemukan.' });
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    // PDF selalu diunduh (tidak dibuka di dalam halaman aplikasi) dan dijalankan tanpa hak apa pun.
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Disposition', `${f.tipe === 'pdf' ? 'attachment' : 'inline'}; filename="lampiran-${id(req)}.${f.tipe}"`);
    res.sendFile(f.lokasi);
  });
  r.post('/lampiran/:id/hapus', bolehLampiran, async (req, res) => { await lampiran.hapus(db, folderLampiran, id(req)); res.json({ ok: true }); });
  r.post('/tagihan/:id/batal', khususAdmin, async (req, res) => { await tagihan.batalkan(db, id(req)); res.json({ ok: true }); });

  // ---------- Retur ke Pemasok ----------
  r.get('/retur-beli', butuh('retur-pemasok'), async (req, res) => res.json({ status: returBeli.STATUS, penyelesaian: returBeli.PENYELESAIAN, ...await returBeli.daftar(db, { status: q(req, 'status'), cari: q(req, 'cari'), perusahaan: req.lingkup }) }));
  r.get('/retur-beli/rijek-siap', butuh('retur-pemasok'), async (req, res) => res.json(await returBeli.rijekSiapRetur(db, req.lingkup)));
  r.get('/retur-beli/tagihan-terbuka/:id', butuh('retur-pemasok'), async (req, res) => {
    const nama = (await pemasok.ambil(db, id(req))).nama;
    res.json((await tagihan.daftar(db, { status: 'terbuka' })).baris.filter((t) => t.pemasok === nama).map((t) => ({ id: t.id, nomor: t.nomor, no_faktur: t.no_faktur, sisa: t.sisa })));
  });
  r.get('/retur-beli/:id', butuh('retur-pemasok'), async (req, res) => res.json(await returBeli.detail(db, id(req))));
  r.post('/retur-beli', butuh('retur-pemasok'), async (req, res) => res.json({ id: await returBeli.simpanDraf(db, 0, denganPerusahaan(req), oleh(req)) }));
  r.post('/retur-beli/:id', butuh('retur-pemasok'), async (req, res) => res.json({ id: await returBeli.simpanDraf(db, id(req), denganPerusahaan(req), oleh(req)) }));
  r.post('/retur-beli/:id/kirim', butuh('retur-pemasok'), async (req, res) => res.json({ nomor: await returBeli.kirim(db, id(req), oleh(req)) }));
  r.post('/retur-beli/:id/selesai', butuh('retur-pemasok'), async (req, res) => { await returBeli.selesaikan(db, id(req), req.body, oleh(req)); res.json({ ok: true }); });
  r.post('/retur-beli/:id/batal', butuh('retur-pemasok'), async (req, res) => {
    if ((await returBeli.detail(db, id(req))).status !== 'draf' && !admin(req)) return res.status(403).json({ pesan: 'Hanya admin yang boleh membatalkan retur yang sudah dikirim.' });
    await returBeli.batalkan(db, id(req), oleh(req));
    res.json({ ok: true });
  });
}

module.exports = { pasangRutePembelian };
