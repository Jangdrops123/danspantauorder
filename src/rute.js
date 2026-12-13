const os = require('node:os');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const auth = require('./auth');
const { bacaHalaman } = require('./halaman');
const { ambilPengaturan, simpanPengaturan, DAFTAR_TEMA, PESAN_SIBUK } = require('./db');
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

async function buatRute(db, { folderVideo, folderLogo, folderFoto, folderLampiran, folderFotoBarang } = {}) {
  const r = express.Router();
  const pembatas = auth.buatPembatas();
  const pembatasAkun = auth.buatPembatas(); // per username: menebak sandi satu akun dari banyak alamat tetap dibatasi
  const tempatLogo = folderLogo || path.join(os.tmpdir(), 'dans-pantau-order-logo');
  // Kabar otomatis dari Desty (webhook). Tidak memakai akun: yang diperiksa adalah kunci akses Desty yang
  // dibawa kabar itu. Dipasang paling atas karena isi kabarnya bisa lebih besar dari batas 100 KB di bawah.
  // Nomor pesanan Desty 19 digit, lebih besar dari yang bisa disimpan utuh sebagai angka; kalau Desty
  // mengirimnya sebagai angka (bukan teks), digit belakangnya rusak saat dibaca. Jadi diambil dari teks mentahnya.
  const simpanMentah = (req, res, buf) => { req.mentah = buf.toString('utf8'); };
  // Kunci diperiksa dulu dari kepala permintaan; isi kabar dari pengirim tanpa kunci tidak dibaca sama sekali.
  const kunciDulu = async (req, res, next) => (await desty.kabarSah(db, req.headers) ? next() : res.status(401).json({ code: '401', msg: 'unauthorized' }));
  r.post('/kait/desty', kunciDulu, express.json({ limit: '2mb', verify: simpanMentah }), async (req, res) => {
    const utuh = /"orderId"[ \t\r\n]*:[ \t\r\n]*"?([0-9]{1,40})"?/.exec(req.mentah || '');
    const badan = req.body && typeof req.body === 'object' ? req.body : {};
    const h = await desty.terimaKabar(db, req.headers, utuh ? { ...badan, orderId: utuh[1] } : badan);
    if (!h.sah) return res.status(401).json({ code: '401', msg: 'unauthorized' });
    res.json({ code: '0', msg: 'ok' });
    if (h.antre) setImmediate(async () => await desty.prosesKabar(db).catch((e) => console.error('Proses kabar Desty gagal:', e.message)));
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
  const denganIzin = async (pengguna) => {
    if (!pengguna) return null;
    const izin = await peran.izinUntuk(db, pengguna.peran);
    // Perusahaan yang boleh dibuka akun ini (untuk pilihan di atas layar).
    return { ...pengguna, izin: izin === null ? ['*'] : izin, perusahaan: await perusahaan.aksesPengguna(db, pengguna),
      pengembang: await require('./layanan-info').pengembang(db, pengguna.id) };
  };
  /** Yang boleh diketahui sebelum masuk: nama usaha dan logo untuk layar masuk. */
  const profilUmum = async () => {
    const p = await profil.ambilProfil(db);
    return { nama: p.nama, logo: p.logo };
  };

  // ---------- Akun ----------
  r.get('/saya', async (req, res) => {
    const pengguna = await auth.penggunaDariToken(db, auth.bacaKuki(req));
    // Tema dan profil ikut dikirim di sini (tanpa perlu masuk) supaya layar masuk pun memakainya.
    res.json({ pengguna: await denganIzin(pengguna), perluSiapkan: await auth.jumlahPengguna(db) === 0, tema: (await ambilPengaturan(db)).tema, profil: await profilUmum(),
      // Isian PPN ditampilkan kalau perusahaan yang sedang dibuka sudah menjalankan pajak (tampilan semua: kalau ada yang sudah).
      pajakAktif: pengguna ? await (async (l) => (l > 0 ? (await require('./pajak').ambilPajak(db, l)).aktif : await require('./pajak').adaYangAktif(db)))((await perusahaan.lingkupUntuk(db, pengguna, req.headers['x-perusahaan'])).aktif) : false });
  });
  pasangRuteUmum(r, db, tempatLogo);

  // Hanya bisa dipakai sekali, saat belum ada satu pun akun: membuat admin pertama.
  r.post('/siapkan', async (req, res) => {
    if (await auth.jumlahPengguna(db) > 0) return res.status(403).json({ pesan: 'Aplikasi sudah punya admin.' });
    await auth.buatPengguna(db, { ...req.body, peran: 'admin' });
    const hasil = await auth.masuk(db, req.body.username, req.body.sandi);
    auth.pasangKuki(req, res, hasil.token);
    res.json({ pengguna: await denganIzin(hasil.pengguna) });
  });

  r.post('/masuk', async (req, res) => {
    // req.ip mengikuti TRUST_PROXY; kepala X-Forwarded-For mentah tidak dipercaya (bisa dipalsukan).
    const kunci = req.ip || (req.socket && req.socket.remoteAddress) || 'x';
    const akun = `akun:${String(req.body.username || '').trim().toLowerCase()}`;
    if (pembatas.diblokir(kunci) || pembatasAkun.diblokir(akun)) return res.status(429).json({ pesan: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.' });
    const hasil = await auth.masuk(db, req.body.username, req.body.sandi);
    if (!hasil) { pembatas.gagal(kunci); pembatasAkun.gagal(akun); return res.status(401).json({ pesan: 'Username atau kata sandi salah.' }); }
    pembatas.berhasil(kunci);
    pembatasAkun.berhasil(akun);
    auth.pasangKuki(req, res, hasil.token);
    res.json({ pengguna: await denganIzin(hasil.pengguna) });
  });

  r.post('/keluar', async (req, res) => {
    await auth.keluar(db, auth.bacaKuki(req));
    auth.pasangKuki(req, res, '');
    res.json({ ok: true });
  });

  // ---------- Semua rute di bawah ini wajib sudah masuk ----------
  r.use(async (req, res, next) => {
    req.pengguna = await auth.penggunaDariToken(db, auth.bacaKuki(req));
    if (!req.pengguna) return res.status(401).json({ pesan: 'Silakan masuk dulu.' });
    // null = boleh semuanya (admin); selain itu daftar menu yang dicentang untuk perannya.
    req.izin = await peran.izinUntuk(db, req.pengguna.peran);
    // Perusahaan yang sedang dipilih di atas layar (0 = semua, hanya direktur / admin). Permintaan ke perusahaan
    // yang bukan haknya diganti perusahaan miliknya sendiri.
    // Unduhan lewat tautan biasa (Excel) tidak bisa membawa header, jadi perusahaannya boleh lewat ?perusahaan= (tetap diperiksa haknya).
    req.akses = await perusahaan.lingkupUntuk(db, req.pengguna, req.headers['x-perusahaan'] || req.query.perusahaan);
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
  r.param('id', async (req, res, next) => {
    // Akun pengembang tidak terlihat dan tidak bisa diubah akun lain (diperlakukan seperti tidak ada).
    if (/^\/pengguna\/\d+/.test(req.path)) {
      const sasaran = await db.prepare('SELECT id, pengembang FROM pengguna WHERE id = ?').get(parseInt(req.params.id, 10) || 0);
      if (sasaran && sasaran.pengembang && sasaran.id !== req.pengguna.id) return res.status(404).json({ pesan: 'Pengguna tidak ditemukan.' });
    }
    const cocok = TABEL_ALAMAT.find(([pola]) => pola.test(req.path));
    if (cocok && !await perusahaan.milikDokumen(db, cocok[1], req.params.id, req.lingkup)) return res.status(404).json({ pesan: 'Dokumen tidak ditemukan.' });
    if (/^\/lokasi\/barang\/\d+/.test(req.path) && !await perusahaan.milikBarang(db, req.params.id, req.lingkup)) return res.status(404).json({ pesan: 'Barang tidak ditemukan.' });
    // Pengeluaran dan karyawan bisa dibagi beberapa perusahaan: terlihat kalau perusahaan yang dibuka ikut memilikinya.
    if (/^\/pengeluaran\/\d+/.test(req.path) && !await bagiDok.ikut(db, 'pengeluaran', parseInt(req.params.id, 10) || 0, req.lingkup)) return res.status(404).json({ pesan: 'Pengeluaran tidak ditemukan.' });
    if (/^\/karyawan\/\d+/.test(req.path) && !await bagiDok.ikut(db, 'karyawan', parseInt(req.params.id, 10) || 0, req.lingkup)) return res.status(404).json({ pesan: 'Karyawan tidak ditemukan.' });
    return next();
  });
  /** Pesanan perusahaan lain diperlakukan seperti tidak ada. */
  const milikSaya = async (req, res, next) => (await perusahaan.milikOrder(db, id(req), req.lingkup) ? next() : res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' }));

  // Angka ringkasan dipakai banyak halaman (lencana retur, saringan), jadi boleh untuk semua
  // yang sudah masuk; angka uangnya hanya untuk yang boleh membuka Beranda.
  r.get('/ringkasan', async (req, res) => {
    const d = await order.ringkasan(db, req.lingkup);
    if (!peran.boleh(req.izin, 'beranda')) { d.nilaiCair = null; d.nilaiBelumCair = null; }
    d.peringatanDesty = await desty.peringatan(db);
    d.peringatanRetur = await returDesty.peringatan(db, { lingkup: req.lingkup });
    res.json(d);
  });

  // Beranda direktur: angka pokok tiap perusahaan berdampingan (hanya direktur / admin, di tampilan semua perusahaan).
  r.get('/ringkasan-perusahaan', async (req, res) => {
    if (!req.akses.semua) return res.status(403).json({ pesan: 'Ringkasan semua perusahaan hanya untuk direktur / admin.' });
    const { laporanKeuangan } = require('./layanan-keuangan');
    const kasP = require('./layanan-kas');
    const bulan = require('./waktu').hariIni().slice(0, 7);
    const uang = peran.boleh(req.izin, 'keuangan', 'laporan-keuangan', 'kas-bank');
    const perusahaanAktif = [];
    for (const p of (await perusahaan.daftar(db)).filter((p) => p.aktif)) {
      const s = (await order.ringkasan(db, p.id)).status;
      const laba = uang ? (await laporanKeuangan(db, { bulan, perusahaan: p.id })).total : null;
      perusahaanAktif.push({
        id: p.id, nama: p.nama, toko: p.jumlah_toko,
        belumBeres: s.masuk + s.ambil + s.packing + s.siap_kirim, dikirim: s.dikirim, retur: s.retur,
        penjualan: laba ? laba.nilaiJual : null, laba: laba ? laba.labaUsaha : null,
        nilaiStok: uang ? Math.round(await require('./layanan-laporan-keuangan').nilaiStokGudang(db, p.id)) : null,
        kas: uang ? await kasP.saldoPerusahaan(db, p.id) : null,
      });
    }
    res.json({
      bulan,
      perusahaan: perusahaanAktif,
      antar: uang ? (await require('./layanan-antar').ikhtisar(db)).saldo.filter((s) => s.jumlah).map((s) => ({ debitur: s.nama_debitur, kreditur: s.nama_kreditur, jumlah: s.jumlah })) : [],
    });
  });

  // ---------- Upload file ----------
  r.post('/unggah/order', butuh('unggah'), unggah.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    const hasil = bacaOrder(req.file.buffer);
    if (hasil.errors.length) return res.status(400).json({ pesan: hasil.errors[0] });
    const t = await toko.cocokkanToko(db, parseInt(req.body.toko_id, 10) || 0, hasil.marketplace);
    if (!await perusahaan.milikToko(db, t.id, req.lingkup)) return res.status(403).json({ pesan: 'Toko itu milik perusahaan lain. Pilih toko perusahaan yang sedang dibuka.' });
    const d = await order.simpanOrder(db, hasil, { oleh: req.pengguna.nama, namaFile: namaFile(req.file), toko: t });
    await lapor(db, 'order_masuk', `${NAMA_MP[d.marketplace] || d.marketplace} · ${d.toko}: ${d.baru} pesanan baru, ${d.diperbarui} diperbarui (upload oleh ${req.pengguna.nama})`);
    // Sekalian periksa hal yang perlu segera ditangani setelah data baru masuk.
    const r0 = await order.ringkasan(db);
    if (r0.perluTarikPaket) await lapor(db, 'peringatan', `${r0.perluTarikPaket} pesanan BATAL padahal barangnya sudah diambil / dipacking. Tarik paketnya dan scan di tab Paket Sisa.`);
    const kurang = (await stok.daftarStok(db)).ringkas.kurang;
    if (kurang) await lapor(db, 'peringatan', `${kurang} barang stoknya tidak cukup untuk orderan masuk. Cek menu Stok Barang.`);
    res.json(d);
  });

  r.post('/unggah/pencairan', butuh('pencairan'), unggah.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ pesan: 'Pilih file dulu.' });
    const hasil = bacaPencairan(req.file.buffer);
    if (hasil.errors.length) return res.status(400).json({ pesan: hasil.errors[0] });
    const d = await terapkanPencairan(db, hasil, { oleh: req.pengguna.nama, namaFile: namaFile(req.file) });
    // Uang yang cair langsung masuk akun Kas & Bank toko masing-masing (kalau tokonya sudah ditautkan).
    d.kas = await transaksi(db, async () => await cairKas.catatKeKas(db, req.pengguna.nama));
    if (d.kas.total) await lapor(db, 'kas', `Pencairan marketplace masuk Kas & Bank: ${rupiah(d.kas.total)} (${d.kas.pesanan} pesanan)`);
    await lapor(db, 'pencairan', `${NAMA_MP[d.marketplace] || d.marketplace}: ${d.jadiSelesai} pesanan cair, total ${rupiah(d.totalUang)}${d.takDikenal ? `; ${d.takDikenal} nomor pesanan tidak dikenal` : ''} (upload oleh ${req.pengguna.nama})`);
    res.json(d);
  });

  r.get('/unggahan/:jenis', (req, res, next) => {
    const jenis = req.params.jenis === 'pencairan' ? 'pencairan' : 'order';
    return butuh(jenis === 'pencairan' ? 'pencairan' : 'unggah')(req, res, async () => res.json(await order.riwayatUnggahan(db, jenis)));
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
  r.get('/order', lihatPesanan, async (req, res) => {
    const q = req.query;
    const d = await order.daftarOrder(db, {
      status: teks(q.status), marketplace: teks(q.marketplace), toko: teks(q.toko), cari: teks(q.cari), khusus: teks(q.khusus), ...bacaHalaman(q), lingkup: req.lingkup,
    });
    d.baris.forEach((o) => tanpaUang(req, o));
    res.json(d);
  });

  r.get('/order/:id', lihatPesanan, milikSaya, async (req, res) => {
    const o = await order.detailOrder(db, id(req));
    if (!o) return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    res.json(tanpaUang(req, o));
  });

  r.post('/order/:id/klaim', butuh('pesanan', 'retur'), milikSaya, async (req, res) => {
    if (!await order.catatKlaim(db, id(req), teks(req.body.status), teks(req.body.catatan))) return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    res.json(await order.detailOrder(db, id(req)));
  });

  // ---------- Scan gudang ----------
  // tahap: ambil (ambil barang) | packing (QC & packing) | siap (siap kirim) | batal (paket sisa)
  r.post('/scan/tahap', butuh('scan'), async (req, res) => {
    const d = await scan.scanTahap(db, req.body.kode, teks(req.body.tahap), req.pengguna.nama, req.lingkup);
    if (d.hasil === 'ok') await lapor(db, d.tahap, `${jam()} ${d.order.resi || d.order.no_pesanan} · ${barangRingkas(d.order.items)} · ${d.order.toko || NAMA_MP[d.order.marketplace] || ''} · ${req.pengguna.nama}`);
    tanpaUang(req, d.order);
    res.json(d);
  });
  r.get('/scan/tahap/:tahap', butuh('scan'), async (req, res) => res.json(await scan.ringkasanTahap(db, req.params.tahap, req.lingkup)));
  r.post('/scan/tahap/:tahap/:id/batal', butuh('scan'), milikSaya, async (req, res) => res.json({ ok: await scan.batalScan(db, id(req), req.params.tahap, req.pengguna.nama) }));
  r.post('/scan/kurir-ambil', butuh('scan'), async (req, res) => {
    const d = await scan.kurirAmbil(db, teks(req.body.kurir).slice(0, 40), req.pengguna.nama, req.lingkup);
    if (d.jumlah) await lapor(db, 'siap', `${jam()} Kurir ${d.kurir} mengambil ${d.jumlah} paket (dicatat ${req.pengguna.nama})`);
    res.json(d);
  });

  // ---------- Retur ----------
  r.post('/scan/retur', butuh('retur'), async (req, res) => {
    const d = await scan.cariRetur(db, req.body.kode, req.pengguna.nama, req.lingkup);
    tanpaUang(req, d.order);
    res.json(d);
  });
  // Keterangan retur dari Desty (jenis, alasan, resi retur, batas waktu) untuk pesanan dalam lingkup ini.
  r.get('/retur/desty', butuh('retur'), async (req, res) => res.json({ baris: (await returDesty.daftarRetur(db, { lingkup: req.lingkup })).map((x) => (peran.boleh(req.izin, 'beranda') ? x : { ...x, nilai_refund: null, barang: x.barang.map((b) => ({ ...b, refund: null })) })) }));
  r.post('/retur/:id', butuh('retur'), milikSaya, async (req, res) => {
    const o = await scan.catatRetur(db, id(req), { kondisi: teks(req.body.kondisi), catatan: teks(req.body.catatan) }, req.pengguna.nama);
    if (!o) return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    const rinci = await order.detailOrder(db, o.id);
    await lapor(db, o.retur_kondisi === 'baik' ? 'retur_baik' : 'retur_rijek',
      `${jam()} ${o.resi || o.no_pesanan} · ${barangRingkas(rinci.items)} · ${rinci.toko || ''}${o.retur_catatan ? ` · catatan: ${o.retur_catatan}` : ''} · ${req.pengguna.nama}`);
    res.json(tanpaUang(req, o));
  });
  r.post('/retur/:id/batal', khususAdmin, async (req, res) => res.json({ ok: await scan.batalRetur(db, id(req)) }));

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
  r.get('/toko', async (req, res) => res.json((await toko.daftarToko(db)).filter((t) => (req.query.semua === '1' && req.pengguna.peran === 'admin') || req.lingkup === 0 || t.perusahaan_id === req.lingkup)));
  // Akun Kas & Bank tempat pencairan toko ini masuk, dan mulai tanggal berapa dicatat.
  r.post('/toko/:id/akun-kas', khususAdmin, async (req, res) => {
    await cairKas.aturAkunToko(db, id(req), { akun_id: req.body.akun_id, mulai: req.body.mulai });
    // Pencairan yang sudah ada sejak tanggal mulai langsung ikut dicatat.
    const kas = await transaksi(db, async () => await cairKas.catatKeKas(db, req.pengguna.nama));
    res.json({ toko: await toko.daftarToko(db), kas });
  });
  r.post('/toko', khususAdmin, async (req, res) => {
    await toko.buatToko(db, { marketplace: teks(req.body.marketplace), nama: teks(req.body.nama), perusahaan_id: req.body.perusahaan_id });
    res.json(await toko.daftarToko(db));
  });
  r.post('/toko/:id', khususAdmin, async (req, res) => {
    await toko.ubahToko(db, id(req), { nama: req.body.nama === undefined ? undefined : teks(req.body.nama), aktif: req.body.aktif, perusahaan_id: req.body.perusahaan_id });
    res.json(await toko.daftarToko(db));
  });

  // ---------- Admin ----------
  /** Daftar akun beserta perusahaan yang boleh dibukanya. */
  const infoP = require('./layanan-info');
  // Akun pengembang hanya terlihat oleh pengembang sendiri.
  const daftarAkun = async (req) => {
    const hasil = [];
    for (const p of await auth.daftarPengguna(db, { denganPengembang: await infoP.pengembang(db, req.pengguna.id) })) hasil.push({ ...p, perusahaan: await perusahaan.aksesPengguna(db, p) });
    return hasil;
  };
  r.get('/pengguna', khususAdmin, async (req, res) => res.json(await daftarAkun(req)));
  r.post('/pengguna/:id/perusahaan', khususAdmin, async (req, res) => {
    await perusahaan.aturAkses(db, id(req), { semua: req.body.semua === true, ids: req.body.ids });
    res.json(await daftarAkun(req));
  });
  // Perusahaan: semua akun boleh membaca daftarnya (untuk pilihan); menambah dan mengubah hanya admin.
  r.get('/perusahaan', async (req, res) => res.json(req.pengguna.peran === 'admin' ? await perusahaan.daftar(db) : (await perusahaan.aksesPengguna(db, req.pengguna)).daftar));
  r.post('/perusahaan', khususAdmin, async (req, res) => { await perusahaan.buat(db, req.body); res.json(await perusahaan.daftar(db)); });
  r.post('/perusahaan/:id', khususAdmin, async (req, res) => { await perusahaan.ubah(db, id(req), req.body); res.json(await perusahaan.daftar(db)); });
  // Logo tiap perusahaan untuk dokumen cetak. Melihat: akun yang boleh membuka perusahaan itu.
  const unggahLogoP = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });
  r.get('/perusahaan/:id/logo', async (req, res) => {
    if (!req.akses.semua && !req.akses.daftar.some((p) => p.id === id(req))) return res.status(404).end();
    const lokasi = await perusahaan.lokasiLogo(db, tempatLogo, id(req));
    if (!lokasi) return res.status(404).end();
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(lokasi);
  });
  r.post('/perusahaan/:id/logo', khususAdmin, unggahLogoP.single('file'), async (req, res) => { await perusahaan.simpanLogo(db, tempatLogo, id(req), req.file && req.file.buffer); res.json(await perusahaan.daftar(db)); });
  r.post('/perusahaan/:id/logo/hapus', khususAdmin, async (req, res) => { await perusahaan.hapusLogo(db, tempatLogo, id(req)); res.json(await perusahaan.daftar(db)); });
  r.post('/pengguna', khususAdmin, async (req, res) => {
    // Akun baru langsung diberi perusahaan (dipilih di formulir); akun tanpa perusahaan tidak melihat data apa pun.
    await transaksi(db, async () => {
      const idBaru = await auth.buatPengguna(db, req.body);
      const dipilih = req.body.semua_perusahaan === true || (Array.isArray(req.body.perusahaan_ids) && req.body.perusahaan_ids.length > 0);
      const banyak = (await perusahaan.daftar(db)).filter((p) => p.aktif).length > 1;
      if (req.body.peran !== 'admin' && (dipilih || banyak)) await perusahaan.aturAkses(db, idBaru, { semua: req.body.semua_perusahaan === true, ids: req.body.perusahaan_ids });
    });
    res.json(await daftarAkun(req));
  });
  r.post('/pengguna/:id', khususAdmin, async (req, res) => {
    await auth.ubahPengguna(db, id(req), req.body, req.pengguna.id);
    res.json(await daftarAkun(req));
  });
  r.get('/pengaturan', async (req, res) => res.json(await ambilPengaturan(db)));
  r.post('/pengaturan', khususAdmin, async (req, res) => {
    for (const k of ['batas_hari_cair', 'batas_hari_retur']) {
      const n = parseInt(req.body[k], 10);
      if (n >= 1 && n <= 365) await simpanPengaturan(db, k, n);
    }
    if (DAFTAR_TEMA.includes(req.body.tema)) await simpanPengaturan(db, 'tema', req.body.tema);
    if (req.body.simpan_video_hari !== undefined) {
      const n = parseInt(req.body.simpan_video_hari, 10);
      if (n >= 0 && n <= 3650) await simpanPengaturan(db, 'simpan_video_hari', n);
    }
    res.json(await ambilPengaturan(db));
  });
  pasangRuteAdmin(r, db, khususAdmin, tempatLogo);
  pasangRuteLanjutan(r, db, khususAdmin);
  require('./rute-info').pasangRuteInfo(r, db, folderLampiran || path.join(os.tmpdir(), 'dans-pantau-order-lampiran'));
  pasangRuteDesty(r, db, khususAdmin, folderFotoBarang || path.join(os.tmpdir(), 'dans-pantau-order-foto-barang'));
  pasangRutePos(r, db, khususAdmin, butuh);
  pasangRuteTransfer(r, db, khususAdmin, butuh);
  pasangRuteAntar(r, db, khususAdmin, butuh);

  r.use(penanganGalat);

  return r;
}

// Kesalahan isian (misalnya sandi terlalu pendek) dikembalikan sebagai pesan biasa.
function penanganGalat(err, req, res, next) {
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ pesan: 'File terlalu besar.' });
  if (err && err.type && err.status >= 400 && err.status < 500) return res.status(err.status).json({ pesan: 'Isi permintaan tidak bisa dibaca.' });
  // Deadlock atau menunggu kunci terlalu lama: baris sedang dipakai transaksi lain.
  if (err && (err.code === '40P01' || err.code === '55P03')) return res.status(409).json({ pesan: PESAN_SIBUK });
  // Kalah balapan "cek belum dipakai lalu sisip": pesannya sudah diganti db-pg dengan pesan pengecekan biasa.
  if (err && err.code === '23505' && err.pesanUnik) return res.status(400).json({ pesan: err.message });
  if (err && err.name === 'Error' && !err.code) return res.status(400).json({ pesan: err.message });
  console.error(err);
  res.status(500).json({ pesan: 'Terjadi kesalahan di server.' });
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

module.exports = { buatRute, penanganGalat };
