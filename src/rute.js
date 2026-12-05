const os = require('node:os');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const auth = require('./auth');
const { ambilPengaturan, simpanPengaturan, DAFTAR_TEMA } = require('./db');
const { bacaOrder } = require('./parser-order');
const { bacaPencairan } = require('./parser-pencairan');
const order = require('./layanan-order');
const scan = require('./layanan-scan');
const { terapkanPencairan } = require('./layanan-pencairan');
const toko = require('./layanan-toko');
const peran = require('./layanan-peran');
const profil = require('./layanan-profil');
const { pasangPencatat } = require('./riwayat');
const { pasangRuteVideo } = require('./rute-video');
const { pasangRuteStok } = require('./rute-stok');
const { pasangRuteGudang } = require('./rute-gudang');
const { pasangRutePembelian } = require('./rute-pembelian');
const { pasangRuteKas } = require('./rute-kas');
const { pasangRuteBiaya } = require('./rute-biaya');
const { pasangRuteBuku } = require('./rute-buku');
const { pasangRutePegawai } = require('./rute-pegawai');
const { pasangRuteImpor } = require('./rute-impor');
const { pasangRuteLaporan } = require('./rute-laporan');
const cairKas = require('./layanan-pencairan-kas');
const { transaksi } = require('./db');
const { pasangRuteUmum, pasangRuteAdmin } = require('./rute-admin');
const { pasangRuteLanjutan } = require('./rute-lanjutan');
const { pasangRuteDesty } = require('./rute-desty');
const returDesty = require('./layanan-desty-retur');
const { pasangRutePos } = require('./rute-pos');
const { pasangRuteTransfer } = require('./rute-transfer');
const { pasangRuteAntar } = require('./rute-antar');
const perusahaan = require('./layanan-perusahaan');
const desty = require('./layanan-desty');
const { lapor } = require('./lapor');
const stok = require('./layanan-stok');
const { sekarang } = require('./waktu');

const unggah = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });

function buatRute(db, { folderVideo, folderLogo, folderFoto, folderLampiran, folderFotoBarang } = {}) {
  const r = express.Router();
  const pembatas = auth.buatPembatas();
  const tempatLogo = folderLogo || path.join(os.tmpdir(), 'dans-pantau-order-logo');
  // Kabar otomatis dari Desty (webhook). Tidak memakai akun: yang diperiksa adalah kunci akses Desty yang
  // dibawa kabar itu. Dipasang paling atas karena isi kabarnya bisa lebih besar dari batas 100 KB di bawah.
  // Nomor pesanan Desty 19 digit, lebih besar dari yang bisa disimpan utuh sebagai angka; kalau Desty
  // mengirimnya sebagai angka (bukan teks), digit belakangnya rusak saat dibaca. Jadi diambil dari teks mentahnya.
  const simpanMentah = (req, res, buf) => { req.mentah = buf.toString('utf8'); };
  // Kunci diperiksa dulu dari kepala permintaan; isi kabar dari pengirim tanpa kunci tidak dibaca sama sekali.
  const kunciDulu = (req, res, next) => (desty.kabarSah(db, req.headers) ? next() : res.status(401).json({ code: '401', msg: 'unauthorized' }));
  r.post('/kait/desty', kunciDulu, express.json({ limit: '2mb', verify: simpanMentah }), (req, res) => {
    const utuh = /"orderId"[ \t\r\n]*:[ \t\r\n]*"?([0-9]{1,40})"?/.exec(req.mentah || '');
    const badan = req.body && typeof req.body === 'object' ? req.body : {};
    const h = desty.terimaKabar(db, req.headers, utuh ? { ...badan, orderId: utuh[1] } : badan);
    if (!h.sah) return res.status(401).json({ code: '401', msg: 'unauthorized' });
    res.json({ code: '0', msg: 'ok' });
    if (h.antre) setImmediate(() => desty.prosesKabar(db).catch((e) => console.error('Proses kabar Desty gagal:', e.message)));
    return undefined;
  });
  // Lapisan kedua di samping kuki SameSite: perubahan data yang dikirim dari situs lain ditolak.
  r.use((req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['sec-fetch-site'] === 'cross-site') {
      return res.status(403).json({ pesan: 'Permintaan dari situs lain ditolak.' });
    }
    return next();
  });
  r.use(express.json({ limit: '100kb' }));
  r.use((req, res, next) => { if (!req.body) req.body = {}; next(); });

  /** Data akun + daftar menu yang boleh dibukanya ("*" = semua, untuk admin). */
  const denganIzin = (pengguna) => {
    if (!pengguna) return null;
    const izin = peran.izinUntuk(db, pengguna.peran);
    // Perusahaan yang boleh dibuka akun ini (untuk pilihan di atas layar).
    return { ...pengguna, izin: izin === null ? ['*'] : izin, perusahaan: perusahaan.aksesPengguna(db, pengguna),
      pengembang: require('./layanan-info').pengembang(db, pengguna.id) };
  };
  /** Yang boleh diketahui sebelum masuk: nama usaha dan logo untuk layar masuk. */
  const profilUmum = () => {
    const p = profil.ambilProfil(db);
    return { nama: p.nama, logo: p.logo };
  };

  // ---------- Akun ----------
  r.get('/saya', (req, res) => {
    const pengguna = auth.penggunaDariToken(db, auth.bacaKuki(req));
    // Tema dan profil ikut dikirim di sini (tanpa perlu masuk) supaya layar masuk pun memakainya.
    res.json({ pengguna: denganIzin(pengguna), perluSiapkan: auth.jumlahPengguna(db) === 0, tema: ambilPengaturan(db).tema, profil: profilUmum(),
      // Isian PPN ditampilkan kalau perusahaan yang sedang dibuka sudah menjalankan pajak (tampilan semua: kalau ada yang sudah).
      pajakAktif: pengguna ? ((l) => (l > 0 ? require('./pajak').ambilPajak(db, l).aktif : require('./pajak').adaYangAktif(db)))(perusahaan.lingkupUntuk(db, pengguna, req.headers['x-perusahaan']).aktif) : false });
  });
  pasangRuteUmum(r, db, tempatLogo);

  // Hanya bisa dipakai sekali, saat belum ada satu pun akun: membuat admin pertama.
  r.post('/siapkan', (req, res) => {
    if (auth.jumlahPengguna(db) > 0) return res.status(403).json({ pesan: 'Aplikasi sudah punya admin.' });
    auth.buatPengguna(db, { ...req.body, peran: 'admin' });
    const hasil = auth.masuk(db, req.body.username, req.body.sandi);
    auth.pasangKuki(req, res, hasil.token);
    res.json({ pengguna: denganIzin(hasil.pengguna) });
  });

  r.post('/masuk', (req, res) => {
    const kunci = req.ip || 'x';
    if (pembatas.diblokir(kunci)) return res.status(429).json({ pesan: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
    const hasil = auth.masuk(db, req.body.username, req.body.sandi);
    if (!hasil) { pembatas.gagal(kunci); return res.status(401).json({ pesan: 'Username atau kata sandi salah.' }); }
    pembatas.berhasil(kunci);
    auth.pasangKuki(req, res, hasil.token);
    res.json({ pengguna: denganIzin(hasil.pengguna) });
  });

  r.post('/keluar', (req, res) => {
    auth.keluar(db, auth.bacaKuki(req));
    auth.pasangKuki(req, res, '');
    res.json({ ok: true });
  });

  // ---------- Semua rute di bawah ini wajib sudah masuk ----------
  r.use((req, res, next) => {
    req.pengguna = auth.penggunaDariToken(db, auth.bacaKuki(req));
    if (!req.pengguna) return res.status(401).json({ pesan: 'Silakan masuk dulu.' });
    // null = boleh semuanya (admin); selain itu daftar menu yang dicentang untuk perannya.
    req.izin = peran.izinUntuk(db, req.pengguna.peran);
    // Perusahaan yang sedang dipilih di atas layar (0 = semua, hanya direktur / admin). Permintaan ke perusahaan
    // yang bukan haknya diganti perusahaan miliknya sendiri.
    // Unduhan lewat tautan biasa (Excel) tidak bisa membawa header, jadi perusahaannya boleh lewat ?perusahaan= (tetap diperiksa haknya).
    req.akses = perusahaan.lingkupUntuk(db, req.pengguna, req.headers['x-perusahaan'] || req.query.perusahaan);
    req.lingkup = req.akses.aktif;
    // Perusahaan yang boleh dipakai akun ini saat mencatat (null = semua).
    req.bolehP = req.akses.semua ? null : req.akses.daftar.map((p) => p.id);
    next();
  });
  pasangPencatat(r, db);

  const khususAdmin = (req, res, next) => (req.pengguna.peran === 'admin' ? next() : res.status(403).json({ pesan: 'Hanya admin yang boleh.' }));
  /**
   * Penjaga hak akses: lolos kalau akun punya SALAH SATU menu yang disebut.
   * Menyembunyikan menu di layar saja tidak cukup; penjagaan sebenarnya ada di sini.
   */
  const butuh = (...kunci) => (req, res, next) => (peran.boleh(req.izin, ...kunci)
    ? next() : res.status(403).json({ pesan: 'Akun ini tidak punya akses ke bagian itu.' }));
  const id = (req) => parseInt(req.params.id, 10) || 0;
  // Dokumen dan barang perusahaan lain diperlakukan seperti tidak ada (berlaku untuk semua alamat ber-:id di bawah).
  const TABEL_ALAMAT = [[/^\/terima\/\d+/, 'terima'], [/^\/opname\/\d+/, 'opname'], [/^\/po\/\d+/, 'po'], [/^\/pengajuan\/\d+/, 'pengajuan'],
    [/^\/retur-beli\/\d+/, 'retur_beli'], [/^\/rijek\/\d+/, 'rijek'], [/^\/transfer-stok\/\d+/, 'transfer_stok'],
    [/^\/tagihan\/\d+/, 'tagihan'], [/^\/hutang-piutang\/\d+/, 'hutang_piutang']];
  const bagiDok = require('./layanan-bagi');
  r.param('id', (req, res, next) => {
    // Akun pengembang tidak terlihat dan tidak bisa diubah akun lain (diperlakukan seperti tidak ada).
    if (/^\/pengguna\/\d+/.test(req.path)) {
      const sasaran = db.prepare('SELECT id, pengembang FROM pengguna WHERE id = ?').get(parseInt(req.params.id, 10) || 0);
      if (sasaran && sasaran.pengembang && sasaran.id !== req.pengguna.id) return res.status(404).json({ pesan: 'Pengguna tidak ditemukan.' });
    }
    const cocok = TABEL_ALAMAT.find(([pola]) => pola.test(req.path));
    if (cocok && !perusahaan.milikDokumen(db, cocok[1], req.params.id, req.lingkup)) return res.status(404).json({ pesan: 'Dokumen tidak ditemukan.' });
    if (/^\/lokasi\/barang\/\d+/.test(req.path) && !perusahaan.milikBarang(db, req.params.id, req.lingkup)) return res.status(404).json({ pesan: 'Barang tidak ditemukan.' });
    // Pengeluaran dan karyawan bisa dibagi beberapa perusahaan: terlihat kalau perusahaan yang dibuka ikut memilikinya.
    if (/^\/pengeluaran\/\d+/.test(req.path) && !bagiDok.ikut(db, 'pengeluaran', parseInt(req.params.id, 10) || 0, req.lingkup)) return res.status(404).json({ pesan: 'Pengeluaran tidak ditemukan.' });
    if (/^\/karyawan\/\d+/.test(req.path) && !bagiDok.ikut(db, 'karyawan', parseInt(req.params.id, 10) || 0, req.lingkup)) return res.status(404).json({ pesan: 'Karyawan tidak ditemukan.' });
    return next();
  });
  /** Pesanan perusahaan lain diperlakukan seperti tidak ada. */
  const milikSaya = (req, res, next) => (perusahaan.milikOrder(db, id(req), req.lingkup) ? next() : res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' }));

  // Angka ringkasan dipakai banyak halaman (lencana retur, saringan), jadi boleh untuk semua
  // yang sudah masuk; angka uangnya hanya untuk yang boleh membuka Beranda.
  r.get('/ringkasan', (req, res) => {
    const d = order.ringkasan(db, req.lingkup);
    if (!peran.boleh(req.izin, 'beranda')) { d.nilaiCair = null; d.nilaiBelumCair = null; }
    d.peringatanDesty = desty.peringatan(db);
    d.peringatanRetur = returDesty.peringatan(db, { lingkup: req.lingkup });
    res.json(d);
  });

  // Beranda direktur: angka pokok tiap perusahaan berdampingan (hanya direktur / admin, di tampilan semua perusahaan).
  r.get('/ringkasan-perusahaan', (req, res) => {
    if (!req.akses.semua) return res.status(403).json({ pesan: 'Ringkasan semua perusahaan hanya untuk direktur / admin.' });
    const { laporanKeuangan } = require('./layanan-keuangan');
    const kasP = require('./layanan-kas');
    const bulan = require('./waktu').hariIni().slice(0, 7);
    const uang = peran.boleh(req.izin, 'keuangan', 'laporan-keuangan', 'kas-bank');
    res.json({
      bulan,
      perusahaan: perusahaan.daftar(db).filter((p) => p.aktif).map((p) => {
        const s = order.ringkasan(db, p.id).status;
        const laba = uang ? laporanKeuangan(db, { bulan, perusahaan: p.id }).total : null;
        return {
          id: p.id, nama: p.nama, toko: p.jumlah_toko,
          belumBeres: s.masuk + s.ambil + s.packing + s.siap_kirim, dikirim: s.dikirim, retur: s.retur,
          penjualan: laba ? laba.nilaiJual : null, laba: laba ? laba.labaUsaha : null,
          nilaiStok: uang ? Math.round(require('./layanan-laporan-keuangan').nilaiStokGudang(db, p.id)) : null,
          kas: uang ? kasP.saldoPerusahaan(db, p.id) : null,
        };
      }),
      antar: uang ? require('./layanan-antar').ikhtisar(db).saldo.filter((s) => s.jumlah).map((s) => ({ debitur: s.nama_debitur, kreditur: s.nama_kreditur, jumlah: s.jumlah })) : [],
    });
  });

  // ---------- Upload file ----------
  r.post('/unggah/order', butuh('unggah'), unggah.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    const hasil = bacaOrder(req.file.buffer);
    if (hasil.errors.length) return res.status(400).json({ pesan: hasil.errors[0] });
    const t = toko.cocokkanToko(db, parseInt(req.body.toko_id, 10) || 0, hasil.marketplace);
    if (!perusahaan.milikToko(db, t.id, req.lingkup)) return res.status(403).json({ pesan: 'Toko itu milik perusahaan lain. Pilih toko perusahaan yang sedang dibuka.' });
    const d = order.simpanOrder(db, hasil, { oleh: req.pengguna.nama, namaFile: namaFile(req.file), toko: t });
    lapor(db, 'order_masuk', `${NAMA_MP[d.marketplace] || d.marketplace} · ${d.toko}: ${d.baru} pesanan baru, ${d.diperbarui} diperbarui (upload oleh ${req.pengguna.nama})`);
    // Sekalian periksa hal yang perlu segera ditangani setelah data baru masuk.
    const r0 = order.ringkasan(db);
    if (r0.perluTarikPaket) lapor(db, 'peringatan', `${r0.perluTarikPaket} pesanan BATAL padahal barangnya sudah diambil / dipacking. Tarik paketnya dan scan di tab Paket Sisa.`);
    const kurang = stok.daftarStok(db).ringkas.kurang;
    if (kurang) lapor(db, 'peringatan', `${kurang} barang stoknya tidak cukup untuk orderan masuk. Cek menu Stok Barang.`);
    res.json(d);
  });

  r.post('/unggah/pencairan', butuh('pencairan'), unggah.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    const hasil = bacaPencairan(req.file.buffer);
    if (hasil.errors.length) return res.status(400).json({ pesan: hasil.errors[0] });
    const d = terapkanPencairan(db, hasil, { oleh: req.pengguna.nama, namaFile: namaFile(req.file) });
    // Uang yang cair langsung masuk akun Kas & Bank toko masing-masing (kalau tokonya sudah ditautkan).
    d.kas = transaksi(db, () => cairKas.catatKeKas(db, req.pengguna.nama));
    if (d.kas.total) lapor(db, 'kas', `Pencairan marketplace masuk Kas & Bank: ${rupiah(d.kas.total)} (${d.kas.pesanan} pesanan)`);
    lapor(db, 'pencairan', `${NAMA_MP[d.marketplace] || d.marketplace}: ${d.jadiSelesai} pesanan cair, total ${rupiah(d.totalUang)}${d.takDikenal ? `; ${d.takDikenal} nomor pesanan tidak dikenal` : ''} (upload oleh ${req.pengguna.nama})`);
    res.json(d);
  });

  r.get('/unggahan/:jenis', (req, res, next) => {
    const jenis = req.params.jenis === 'pencairan' ? 'pencairan' : 'order';
    butuh(jenis === 'pencairan' ? 'pencairan' : 'unggah')(req, res, () => res.json(order.riwayatUnggahan(db, jenis)));
  });

  // ---------- Pesanan ----------
  // Daftar dan rincian pesanan dipakai beberapa menu (Beranda, Lacak Pesanan, Retur, Video, Scan).
  const lihatPesanan = butuh('pesanan', 'beranda', 'retur', 'video', 'scan');
  /** Staf gudang (Scan, Retur, Video) perlu tahu barang dan alamatnya, bukan nilai uangnya. */
  const tanpaUang = (req, o) => {
    if (o && typeof o === 'object' && !peran.boleh(req.izin, 'pesanan', 'beranda')) {
      if ('total' in o) o.total = null;
      if ('cair_jumlah' in o) o.cair_jumlah = null;
      for (const it of o.items || []) it.harga = null;
    }
    return o;
  };
  r.get('/order', lihatPesanan, (req, res) => {
    const q = req.query;
    const d = order.daftarOrder(db, {
      status: teks(q.status), marketplace: teks(q.marketplace), toko: teks(q.toko), cari: teks(q.cari), khusus: teks(q.khusus), halaman: q.halaman, lingkup: req.lingkup,
    });
    d.baris.forEach((o) => tanpaUang(req, o));
    res.json(d);
  });

  r.get('/order/:id', lihatPesanan, milikSaya, (req, res) => {
    const o = order.detailOrder(db, id(req));
    if (!o) return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    res.json(tanpaUang(req, o));
  });

  r.post('/order/:id/klaim', butuh('pesanan'), milikSaya, (req, res) => {
    if (!order.catatKlaim(db, id(req), teks(req.body.status), teks(req.body.catatan))) return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    res.json(order.detailOrder(db, id(req)));
  });

  // ---------- Scan gudang ----------
  // tahap: ambil (ambil barang) | packing (QC & packing) | siap (siap kirim) | batal (paket sisa)
  r.post('/scan/tahap', butuh('scan'), (req, res) => {
    const d = scan.scanTahap(db, req.body.kode, teks(req.body.tahap), req.pengguna.nama, req.lingkup);
    if (d.hasil === 'ok') lapor(db, d.tahap, `${jam()} ${d.order.resi || d.order.no_pesanan} · ${barangRingkas(d.order.items)} · ${d.order.toko || NAMA_MP[d.order.marketplace] || ''} · ${req.pengguna.nama}`);
    tanpaUang(req, d.order);
    res.json(d);
  });
  r.get('/scan/tahap/:tahap', butuh('scan'), (req, res) => res.json(scan.ringkasanTahap(db, req.params.tahap, req.lingkup)));
  r.post('/scan/tahap/:tahap/:id/batal', butuh('scan'), milikSaya, (req, res) => res.json({ ok: scan.batalScan(db, id(req), req.params.tahap, req.pengguna.nama) }));
  r.post('/scan/kurir-ambil', butuh('scan'), (req, res) => {
    const d = scan.kurirAmbil(db, teks(req.body.kurir).slice(0, 40), req.pengguna.nama, req.lingkup);
    if (d.jumlah) lapor(db, 'siap', `${jam()} Kurir ${d.kurir} mengambil ${d.jumlah} paket (dicatat ${req.pengguna.nama})`);
    res.json(d);
  });

  // ---------- Retur ----------
  r.post('/scan/retur', butuh('retur'), (req, res) => {
    const d = scan.cariRetur(db, req.body.kode, req.pengguna.nama, req.lingkup);
    tanpaUang(req, d.order);
    res.json(d);
  });
  // Keterangan retur dari Desty (jenis, alasan, resi retur, batas waktu) untuk pesanan dalam lingkup ini.
  r.get('/retur/desty', butuh('retur'), (req, res) => res.json({ baris: returDesty.daftarRetur(db, { lingkup: req.lingkup }).map((x) => (peran.boleh(req.izin, 'beranda') ? x : { ...x, nilai_refund: null, barang: x.barang.map((b) => ({ ...b, refund: null })) })) })); // tanpa-await: returDesty.daftarRetur sinkron (bukan desty-klien)
  r.post('/retur/:id', butuh('retur'), milikSaya, (req, res) => {
    const o = scan.catatRetur(db, id(req), { kondisi: teks(req.body.kondisi), catatan: teks(req.body.catatan) }, req.pengguna.nama);
    if (!o) return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    const rinci = order.detailOrder(db, o.id);
    lapor(db, o.retur_kondisi === 'baik' ? 'retur_baik' : 'retur_rijek',
      `${jam()} ${o.resi || o.no_pesanan} · ${barangRingkas(rinci.items)} · ${rinci.toko || ''}${o.retur_catatan ? ` · catatan: ${o.retur_catatan}` : ''} · ${req.pengguna.nama}`);
    res.json(tanpaUang(req, o));
  });
  r.post('/retur/:id/batal', khususAdmin, (req, res) => res.json({ ok: scan.batalRetur(db, id(req)) }));

  // ---------- Video bukti (QC & packing, retur) ----------
  pasangRuteVideo(r, db, folderVideo || path.join(os.tmpdir(), 'dans-pantau-order-video'), butuh);

  // ---------- Stok gudang & keuangan ----------
  pasangRuteStok(r, db, khususAdmin, butuh, folderFotoBarang || path.join(os.tmpdir(), 'dans-pantau-order-foto-barang'));
  pasangRutePembelian(r, db, khususAdmin, butuh, folderLampiran || path.join(os.tmpdir(), 'dans-pantau-order-lampiran'));
  pasangRuteKas(r, db, khususAdmin, butuh);
  pasangRuteBuku(r, db, khususAdmin, butuh);
  pasangRutePegawai(r, db, khususAdmin, butuh);
  pasangRuteImpor(r, db, folderFotoBarang || path.join(os.tmpdir(), 'dans-pantau-order-foto-barang'));
  pasangRuteLaporan(r, db);
  pasangRuteBiaya(r, db, khususAdmin, butuh, folderLampiran || path.join(os.tmpdir(), 'dans-pantau-order-lampiran'));
  pasangRuteGudang(r, db, khususAdmin, butuh, folderFoto || path.join(os.tmpdir(), 'dans-pantau-order-foto-rijek'));

  // ---------- Toko ----------
  // Daftar toko dipakai untuk memilih toko saat upload dan menyaring pesanan: boleh untuk semua yang sudah masuk.
  // Daftar toko mengikuti perusahaan yang sedang dibuka. Halaman Admin > Toko Marketplace meminta semuanya (?semua=1).
  r.get('/toko', (req, res) => res.json(toko.daftarToko(db).filter((t) => (req.query.semua === '1' && req.pengguna.peran === 'admin') || req.lingkup === 0 || t.perusahaan_id === req.lingkup)));
  // Akun Kas & Bank tempat pencairan toko ini masuk, dan mulai tanggal berapa dicatat.
  r.post('/toko/:id/akun-kas', khususAdmin, (req, res) => {
    cairKas.aturAkunToko(db, id(req), { akun_id: req.body.akun_id, mulai: req.body.mulai });
    // Pencairan yang sudah ada sejak tanggal mulai langsung ikut dicatat.
    const kas = transaksi(db, () => cairKas.catatKeKas(db, req.pengguna.nama));
    res.json({ toko: toko.daftarToko(db), kas });
  });
  r.post('/toko', khususAdmin, (req, res) => {
    toko.buatToko(db, { marketplace: teks(req.body.marketplace), nama: teks(req.body.nama), perusahaan_id: req.body.perusahaan_id });
    res.json(toko.daftarToko(db));
  });
  r.post('/toko/:id', khususAdmin, (req, res) => {
    toko.ubahToko(db, id(req), { nama: req.body.nama === undefined ? undefined : teks(req.body.nama), aktif: req.body.aktif, perusahaan_id: req.body.perusahaan_id });
    res.json(toko.daftarToko(db));
  });

  // ---------- Admin ----------
  /** Daftar akun beserta perusahaan yang boleh dibukanya. */
  const infoP = require('./layanan-info');
  // Akun pengembang hanya terlihat oleh pengembang sendiri.
  const daftarAkun = (req) => auth.daftarPengguna(db, { denganPengembang: infoP.pengembang(db, req.pengguna.id) }).map((p) => ({ ...p, perusahaan: perusahaan.aksesPengguna(db, p) }));
  r.get('/pengguna', khususAdmin, (req, res) => res.json(daftarAkun(req)));
  r.post('/pengguna/:id/perusahaan', khususAdmin, (req, res) => {
    perusahaan.aturAkses(db, id(req), { semua: req.body.semua === true, ids: req.body.ids });
    res.json(daftarAkun(req));
  });
  // Perusahaan: semua akun boleh membaca daftarnya (untuk pilihan); menambah dan mengubah hanya admin.
  r.get('/perusahaan', (req, res) => res.json(req.pengguna.peran === 'admin' ? perusahaan.daftar(db) : perusahaan.aksesPengguna(db, req.pengguna).daftar));
  r.post('/perusahaan', khususAdmin, (req, res) => { perusahaan.buat(db, req.body); res.json(perusahaan.daftar(db)); });
  r.post('/perusahaan/:id', khususAdmin, (req, res) => { perusahaan.ubah(db, id(req), req.body); res.json(perusahaan.daftar(db)); });
  // Logo tiap perusahaan untuk dokumen cetak. Melihat: akun yang boleh membuka perusahaan itu.
  const unggahLogoP = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });
  r.get('/perusahaan/:id/logo', (req, res) => {
    if (!req.akses.semua && !req.akses.daftar.some((p) => p.id === id(req))) return res.status(404).end();
    const lokasi = perusahaan.lokasiLogo(db, tempatLogo, id(req));
    if (!lokasi) return res.status(404).end();
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(lokasi);
  });
  r.post('/perusahaan/:id/logo', khususAdmin, unggahLogoP.single('file'), (req, res) => { perusahaan.simpanLogo(db, tempatLogo, id(req), req.file && req.file.buffer); res.json(perusahaan.daftar(db)); });
  r.post('/perusahaan/:id/logo/hapus', khususAdmin, (req, res) => { perusahaan.hapusLogo(db, tempatLogo, id(req)); res.json(perusahaan.daftar(db)); });
  r.post('/pengguna', khususAdmin, (req, res) => {
    // Akun baru langsung diberi perusahaan (dipilih di formulir); akun tanpa perusahaan tidak melihat data apa pun.
    transaksi(db, () => {
      const idBaru = auth.buatPengguna(db, req.body);
      const dipilih = req.body.semua_perusahaan === true || (Array.isArray(req.body.perusahaan_ids) && req.body.perusahaan_ids.length > 0);
      const banyak = perusahaan.daftar(db).filter((p) => p.aktif).length > 1;
      if (req.body.peran !== 'admin' && (dipilih || banyak)) perusahaan.aturAkses(db, idBaru, { semua: req.body.semua_perusahaan === true, ids: req.body.perusahaan_ids });
    });
    res.json(daftarAkun(req));
  });
  r.post('/pengguna/:id', khususAdmin, (req, res) => {
    auth.ubahPengguna(db, id(req), req.body, req.pengguna.id);
    res.json(daftarAkun(req));
  });
  r.get('/pengaturan', (req, res) => res.json(ambilPengaturan(db)));
  r.post('/pengaturan', khususAdmin, (req, res) => {
    for (const k of ['batas_hari_cair', 'batas_hari_retur']) {
      const n = parseInt(req.body[k], 10);
      if (n >= 1 && n <= 365) simpanPengaturan(db, k, n);
    }
    if (DAFTAR_TEMA.includes(req.body.tema)) simpanPengaturan(db, 'tema', req.body.tema);
    if (req.body.simpan_video_hari !== undefined) {
      const n = parseInt(req.body.simpan_video_hari, 10);
      if (n >= 0 && n <= 3650) simpanPengaturan(db, 'simpan_video_hari', n);
    }
    res.json(ambilPengaturan(db));
  });
  pasangRuteAdmin(r, db, khususAdmin, tempatLogo);
  pasangRuteLanjutan(r, db, khususAdmin);
  require('./rute-info').pasangRuteInfo(r, db, folderLampiran || path.join(os.tmpdir(), 'dans-pantau-order-lampiran'));
  pasangRuteDesty(r, db, khususAdmin, folderFotoBarang || path.join(os.tmpdir(), 'dans-pantau-order-foto-barang'));
  pasangRutePos(r, db, khususAdmin, butuh);
  pasangRuteTransfer(r, db, khususAdmin, butuh);
  pasangRuteAntar(r, db, khususAdmin, butuh);

  // Kesalahan isian (misalnya sandi terlalu pendek) dikembalikan sebagai pesan biasa.
  r.use((err, req, res, next) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ pesan: 'File terlalu besar.' });
    if (err && err.type && err.status >= 400 && err.status < 500) return res.status(err.status).json({ pesan: 'Isi permintaan tidak bisa dibaca.' });
    if (err && err.name === 'Error' && !err.code) return res.status(400).json({ pesan: err.message });
    console.error(err);
    res.status(500).json({ pesan: 'Terjadi kesalahan di server.' });
  });

  return r;
}

const teks = (v) => (typeof v === 'string' ? v : '');

// ---------- Pembantu untuk baris laporan Telegram ----------
const { NAMA_MP } = require('./marketplace');
const rupiah = (n) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
const jam = () => sekarang().slice(11, 16);
/** "Aulet Cream 40 + Bellina Black 40 x1": SKU kalau ada, kalau tidak variasinya. */
const barangRingkas = (items) => (items || []).map((it) => `${it.sku || it.variasi || it.nama_produk || '?'} x${it.jumlah}`).join(', ').slice(0, 160);

function namaFile(file) {
  // multer membaca nama file sebagai latin1; kembalikan ke utf8 supaya huruf khusus tidak rusak.
  return Buffer.from(file.originalname || '', 'latin1').toString('utf8').slice(0, 150);
}

module.exports = { buatRute };
