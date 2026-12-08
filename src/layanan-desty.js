// Sambungan Desty (Versi 2, tahap 1: BACA SAJA). Pesanan dari semua toko yang tersambung di
// Desty ditarik berkala lalu disimpan lewat jalur yang sama dengan Upload Order, sehingga
// pesanan yang sudah ada hanya diperbarui dan tidak menjadi dobel.
//
// Aplikasi ini tidak mengubah apa pun di Desty: tidak menerima pesanan, tidak mengatur
// pengiriman, tidak mengubah stok. Upload Order dari file tetap ada sebagai cadangan.
const crypto = require('node:crypto');
const { simpanPengaturan, nilaiPengaturan, denganKunciPengaturan } = require('./db');
const { sekarang } = require('./waktu');
const { NAMA_MP, namaMp } = require('./marketplace');
const klien = require('./desty-klien');
const { terjemahkanPesanan, kanalDari, waktuDari, diurusMarketplace } = require('./desty-terjemah');
const { simpanOrder } = require('./layanan-order');
const toko = require('./layanan-toko');
const { lapor } = require('./lapor');
const returDesty = require('./layanan-desty-retur');
const produkDesty = require('./layanan-desty-produk');

const HARI_MS = 24 * 60 * 60 * 1000;
const MENIT_MS = 60 * 1000;
const POLA_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,20}$/;
const POLA_HP = /^\+?[0-9]{8,16}$/;
// Kunci diperbarui kalau sisa umurnya tinggal sekian hari (umur penuhnya 30 hari).
const PERBARUI_SEBELUM_MS = 3 * HARI_MS;
const KUNCI_LAMA_BERLAKU_MS = 2 * 60 * 60 * 1000; // Desty menyarankan kunci lama tetap diterima sekitar 1 jam
const JALUR_KAIT = '/api/kait/desty';
const BATAS_HALAMAN = 80; // 80 x 500 = 40.000 pesanan per giliran, pagar pengaman

const p = async (db, k) => await nilaiPengaturan(db, `desty_${k}`);
const s = async (db, k, v) => await simpanPengaturan(db, `desty_${k}`, v);
const bilangan = (v, bawaan, min, maks) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(maks, Math.max(min, n)) : bawaan; };
const samar = (hp) => (hp.length > 6 ? `${hp.slice(0, 4)}••••${hp.slice(-3)}` : hp);

async function aturan(db) {
  return { hari: bilangan(await p(db, 'hari'), 14, 1, 60), selang: bilangan(await p(db, 'selang'), 10, 5, 720) };
}

async function bacaHasil(db) {
  try { return JSON.parse(await p(db, 'hasil') || 'null'); } catch (e) { return null; }
}

async function daftarTokoDesty(db) {
  return (await db.prepare(`SELECT d.platform, d.store_id, d.nama, d.toko_id, d.dilihat,
      (SELECT t.nama FROM toko t WHERE t.id = d.toko_id) AS toko
    FROM desty_toko d ORDER BY d.platform, d.nama`).all()).map((r) => ({ ...r, kanal: namaMp(r.platform) }));
}

/** Keadaan sambungan untuk layar. Kunci akses tidak pernah ikut dikirim. */
async function ambilSambungan(db) {
  const habis = Number(await p(db, 'kunci_habis')) || 0;
  const a = await aturan(db);
  const hp = await p(db, 'hp_akun');
  return {
    aktif: await p(db, 'aktif') === '1',
    namaPihak: await p(db, 'nama_pihak'),
    emailPihak: await p(db, 'email_pihak'),
    namaAkun: await p(db, 'nama_akun'),
    emailAkun: await p(db, 'email_akun'),
    hpAkunSamar: hp ? samar(hp) : '',
    adaPengajuan: !!await p(db, 'pengajuan'),
    adaKunci: !!await p(db, 'kunci'),
    kunciHabis: habis ? waktuDari(habis) : '',
    kunciSisaHari: habis ? Math.max(0, Math.floor((habis - Date.now()) / HARI_MS)) : null,
    hari: a.hari,
    selang: a.selang,
    terakhirBerhasil: await p(db, 'terakhir'),
    terakhirCoba: await p(db, 'terakhir_coba'),
    hasil: await bacaHasil(db),
    galat: await p(db, 'galat'),
    toko: await daftarTokoDesty(db),
    pilihanToko: (await toko.daftarToko(db)).filter((t) => t.aktif).map((t) => ({ id: t.id, marketplace: t.marketplace, nama: t.nama })),
    jumlahPesanan: (await db.prepare('SELECT COUNT(*) AS n FROM desty_pesanan').get()).n,
    retur: { hasil: await returDesty.hasilTerakhir(db), jumlah: (await db.prepare("SELECT COUNT(*) AS n FROM desty_retur WHERE status <> 'Cancelled'").get()).n, tertaut: (await db.prepare("SELECT COUNT(*) AS n FROM desty_retur WHERE status <> 'Cancelled' AND order_id IS NOT NULL").get()).n, rentangHari: returDesty.RENTANG_HARI },
    produk: await produkDesty.keadaan(db),
    kait: { jalur: JALUR_KAIT, terakhir: await p(db, 'kait_terakhir'), jumlah: parseInt(await p(db, 'kait_jumlah'), 10) || 0, antre: (await db.prepare('SELECT COUNT(*) AS n FROM desty_antre').get()).n },
    alamat: klien.alamatDasar(),
    berjalan: sedangJalan,
    kemajuan: sedangJalan && kemajuan ? { ...kemajuan } : null,
  };
}

/** Simpan data pengajuan dan aturan tarik. Data akun hanya bisa diganti selama belum ada izin. */
async function simpanSambungan(db, isian) {
  const wajib = (v, nama, min, maks) => {
    const t = String(v || '').replace(/\s+/g, ' ').trim();
    if (t.length < min || t.length > maks) throw new Error(`${nama} ${min} sampai ${maks} karakter.`);
    return t;
  };
  const ubahAkun = ['namaAkun', 'emailAkun', 'hpAkun'].some((k) => isian[k] !== undefined && isian[k] !== '');
  if (ubahAkun) {
    if (await p(db, 'pengajuan')) throw new Error('Izin sudah diajukan dengan data ini. Putuskan sambungan dulu kalau datanya mau diganti.');
    const namaAkun = wajib(isian.namaAkun, 'Nama akun utama Desty', 2, 80);
    const emailAkun = String(isian.emailAkun || '').trim();
    if (!POLA_EMAIL.test(emailAkun)) throw new Error('Email akun utama Desty tidak sah.');
    const hp = String(isian.hpAkun || '').replace(/[\s-]/g, '');
    // Nomor HP boleh dikosongkan saat mengubah data lain, asal sudah pernah diisi.
    if (hp || !await p(db, 'hp_akun')) {
      if (!POLA_HP.test(hp)) throw new Error('Nomor HP akun utama Desty hanya angka, 8 sampai 16 digit (boleh diawali +).');
      await s(db, 'hp_akun', hp);
    }
    // Desty juga meminta nama dan email "pihak ketiga". Aplikasi ini sistem milik usaha itu sendiri,
    // jadi diisi otomatis: nama usaha dari Profil Perusahaan (kalau kosong, nama akunnya) dan email akunnya.
    const namaUsaha = String(await nilaiPengaturan(db, 'perusahaan_nama') || '').replace(/[ \t\r\n]+/g, ' ').trim().slice(0, 80);
    await s(db, 'nama_pihak', namaUsaha.length >= 2 ? namaUsaha : namaAkun); await s(db, 'email_pihak', emailAkun);
    await s(db, 'nama_akun', namaAkun); await s(db, 'email_akun', emailAkun);
  }
  if (isian.hari !== undefined) {
    const n = parseInt(isian.hari, 10);
    if (!(n >= 1 && n <= 60)) throw new Error('Rentang hari pesanan yang dipantau: 1 sampai 60.');
    await s(db, 'hari', n);
  }
  if (isian.selang !== undefined) {
    const n = parseInt(isian.selang, 10);
    if (!(n >= 5 && n <= 720)) throw new Error('Selang waktu tarik: 5 sampai 720 menit.');
    await s(db, 'selang', n);
  }
  if (isian.aktif !== undefined) {
    if (isian.aktif && !await p(db, 'kunci')) throw new Error('Belum ada kunci akses. Ajukan izin dan ambil kunci dulu.');
    await s(db, 'aktif', isian.aktif ? '1' : '0');
  }
  return ambilSambungan(db);
}

/** Semua cara tulis yang wajar untuk satu nomor HP Indonesia; yang diketik admin dicoba paling dulu. */
function caraTulisHp(hp) {
  const asli = String(hp || '');
  const angka = asli.replace(/[^0-9]/g, '');
  const inti = angka.startsWith('62') ? angka.slice(2) : angka.startsWith('0') ? angka.slice(1) : angka;
  return [...new Set([asli, `62${inti}`, `0${inti}`, inti, `+62${inti}`])].filter((x) => x.replace(/[^0-9]/g, '').length >= 8);
}

async function ambilKunciBaru(db, ambil) {
  const nomorPengajuan = await p(db, 'pengajuan');
  if (!nomorPengajuan) throw new Error('Izin belum diajukan.');
  const k = await klien.mintaKunci(ambil, { nomorPengajuan, namaAkun: await p(db, 'nama_akun'), hpAkun: await p(db, 'hp_akun') });
  // Kabar dari Desty masih bisa datang membawa kunci lama sesaat setelah kunci diganti.
  const lama = await p(db, 'kunci');
  if (lama && lama !== k.kunci) { await s(db, 'kunci_lama', lama); await s(db, 'kunci_lama_sampai', Date.now() + KUNCI_LAMA_BERLAKU_MS); }
  await s(db, 'kunci', k.kunci);
  await s(db, 'kunci_habis', k.habis || (Date.now() + 30 * HARI_MS));
  return k.kunci;
}

/**
 * Ajukan izin ke Desty dengan data yang tersimpan, lalu langsung coba ambil kuncinya.
 * Mengirim nama, email, dan nomor HP akun utama Desty ke Desty: hanya dijalankan atas perintah admin.
 */
async function ajukan(db, ambil = fetch) {
  if (!await p(db, 'nama_akun') || !await p(db, 'hp_akun')) throw new Error('Isi dan simpan dulu data pengajuannya.');
  if (!await p(db, 'pengajuan')) {
    // Nama usaha diambil ulang dari Profil Perusahaan, supaya perubahan profil ikut tanpa menyimpan ulang.
    const namaUsaha = String(await nilaiPengaturan(db, 'perusahaan_nama') || '').replace(/[ \t\r\n]+/g, ' ').trim().slice(0, 80);
    if (namaUsaha.length >= 2) await s(db, 'nama_pihak', namaUsaha);
    // Desty mencocokkan nomor HP persis seperti yang tersimpan di sana, dan cara tulisnya tidak
    // diketahui dari luar (+62…, 62…, 0…, atau tanpa awalan). Jadi dicoba satu per satu; yang
    // diterima Desty disimpan supaya permintaan kunci berikutnya memakai tulisan yang sama.
    let nomor = ''; let galatTerakhir = null;
    for (const hp of caraTulisHp(await p(db, 'hp_akun'))) {
      try {
        nomor = await klien.ajukanIzin(ambil, {
          namaPihak: await p(db, 'nama_pihak'), emailPihak: await p(db, 'email_pihak'),
          namaAkun: await p(db, 'nama_akun'), emailAkun: await p(db, 'email_akun'), hpAkun: hp,
        });
        await s(db, 'hp_akun', hp);
        break;
      } catch (e) {
        galatTerakhir = e;
        // Hanya penolakan "akun tidak ditemukan" yang layak dicoba dengan cara tulis lain.
        if (!/not exist|not found|tidak ditemukan/i.test(e.message)) break;
      }
    }
    if (!nomor) {
      if (galatTerakhir && /not exist|not found/i.test(galatTerakhir.message)) {
        throw new Error(`${galatTerakhir.message} Nomor HP sudah dicoba dengan beberapa cara tulis. Kemungkinan akun ini belum dibukakan Open API oleh Desty, atau nama dan nomor HP-nya bukan milik akun utama.`);
      }
      throw galatTerakhir || new Error('Pengajuan izin gagal.');
    }
    await s(db, 'pengajuan', nomor);
  }
  let catatan = '';
  try { await ambilKunciBaru(db, ambil); } catch (e) {
    catatan = `Izin sudah diajukan, tetapi kunci belum bisa diambil: ${e.message} Coba tombol "Ambil kunci" beberapa saat lagi.`;
  }
  return { sambungan: await ambilSambungan(db), catatan };
}

/**
 * Pakai data akses yang DIBERIKAN tim Desty (applyId, username, mobile), tanpa mengajukan lewat aplikasi.
 * Begini cara Desty membuka Open API: mereka yang mendaftarkan, lalu mengirim tiga data ini ke pemilik akun.
 * applyId adalah rahasia: disimpan, tidak pernah dikirim balik ke layar.
 */
async function pakaiAkses(db, { applyId, username, mobile } = {}, ambil = fetch) {
  if (await p(db, 'kunci')) throw new Error('Sambungan sudah punya kunci akses. Putuskan sambungan dulu kalau datanya mau diganti.');
  const id = String(applyId || '').trim();
  const nama = String(username || '').trim();
  const hp = String(mobile || '').replace(/[ \t-]/g, '');
  if (id.length < 4 || id.length > 200 || /[ \t\r\n]/.test(id)) throw new Error('applyId tidak sah. Salin persis seperti yang dikirim Desty, tanpa spasi.');
  if (nama.length < 2 || nama.length > 80) throw new Error('Username 2 sampai 80 karakter, persis seperti yang dikirim Desty.');
  if (!POLA_HP.test(hp)) throw new Error('Mobile hanya angka, 8 sampai 16 digit (boleh diawali +), persis seperti yang dikirim Desty.');
  const sebelum = { nama: await p(db, 'nama_akun'), hp: await p(db, 'hp_akun') };
  await s(db, 'nama_akun', nama); await s(db, 'hp_akun', hp); await s(db, 'pengajuan', id);
  const namaUsaha = String(await nilaiPengaturan(db, 'perusahaan_nama') || '').replace(/[ \t\r\n]+/g, ' ').trim().slice(0, 80);
  if (namaUsaha.length >= 2) await s(db, 'nama_pihak', namaUsaha);
  try {
    await ambilKunciBaru(db, ambil);
  } catch (e) {
    // Gagal: jangan tinggalkan data setengah jadi, supaya bisa diisi ulang dengan benar.
    await s(db, 'pengajuan', ''); await s(db, 'nama_akun', sebelum.nama); await s(db, 'hp_akun', sebelum.hp);
    throw new Error(`Kunci belum bisa diambil: ${e.message} Periksa lagi applyId, username, dan mobile-nya.`);
  }
  await s(db, 'galat', '');
  return ambilSambungan(db);
}

async function ambilKunci(db, ambil = fetch) {
  await ambilKunciBaru(db, ambil);
  await s(db, 'galat', '');
  return ambilSambungan(db);
}

/** Lepas sambungan: kunci dan nomor pengajuan dibuang. Pesanan yang sudah masuk tidak dihapus. */
async function putuskan(db) {
  for (const k of ['kunci', 'kunci_habis', 'pengajuan', 'galat', 'kunci_lama', 'kunci_lama_sampai']) await s(db, k, '');
  await s(db, 'aktif', '0');
  await db.prepare('DELETE FROM desty_antre').run();
  return ambilSambungan(db);
}

/** Catat toko Desty yang baru terlihat; kalau ada toko bernama sama di kanal yang sama, langsung dipasangkan. */
async function kenaliToko(db, platform, storeId, nama) {
  const ada = await db.prepare('SELECT toko_id FROM desty_toko WHERE platform = ? AND store_id = ?').get(platform, storeId);
  if (ada) return ada.toko_id;
  const sama = await db.prepare('SELECT id FROM toko WHERE marketplace = ? AND lower(nama) = lower(?) AND aktif = 1').get(platform, nama);
  const r = await db.prepare('INSERT INTO desty_toko (platform, store_id, nama, toko_id, dilihat) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .run(platform, storeId, nama, sama ? sama.id : null, sekarang());
  // Tarikan lain baru saja mencatat toko ini: pakai pasangannya.
  if (!r.changes) return (await db.prepare('SELECT toko_id FROM desty_toko WHERE platform = ? AND store_id = ?').get(platform, storeId)).toko_id;
  return sama ? sama.id : null;
}

/** Pasangkan satu toko Desty ke toko di aplikasi. tokoId = angka, 'baru' (buat toko bernama sama), atau '' (lepas). */
async function pasangkanToko(db, platform, storeId, tokoId) {
  const d = await db.prepare('SELECT * FROM desty_toko WHERE platform = ? AND store_id = ?').get(platform, storeId);
  if (!d) throw new Error('Toko Desty tidak ditemukan.');
  let id = null;
  if (tokoId === 'baru') {
    id = await toko.buatToko(db, { marketplace: d.platform, nama: d.nama.slice(0, 40) });
  } else if (tokoId !== '' && tokoId !== null && tokoId !== undefined) {
    const t = await toko.ambilToko(db, parseInt(tokoId, 10) || 0);
    if (!t || !t.aktif) throw new Error('Toko di aplikasi tidak ditemukan.');
    if (t.marketplace !== d.platform) throw new Error(`Toko "${t.nama}" adalah toko ${namaMp(t.marketplace)}, sedangkan toko Desty ini dari ${namaMp(d.platform)}.`);
    id = t.id;
  }
  await db.prepare('UPDATE desty_toko SET toko_id = ? WHERE platform = ? AND store_id = ?').run(id, platform, storeId);
  return ambilSambungan(db);
}

const tandaBaris = (r) => [r.orderUpdateTime, (r.orderStatusList || []).join(','), (r.trackingNumberList || []).join(','), r.shippedStatus || ''].join('|');
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
let sedangJalan = false;
// Kemajuan giliran yang sedang berjalan, untuk ditampilkan di layar. null = tidak ada yang berjalan.
let kemajuan = null;
const SIMPAN_TIAP = 50; // pesanan disimpan per 50 rincian, supaya langsung terlihat dan tidak hilang kalau terputus

/**
 * Satu giliran tarik: baca daftar pesanan beberapa hari terakhir, ambil rincian yang baru atau
 * berubah, lalu simpan. Aman dijalankan berulang-ulang.
 * @param {object} opsi ambil = fetch; jedaMs = jeda antar-rincian; batasRincian = jatah rincian per giliran
 */
// Jeda 1 detik antar-rincian = paling banyak sekitar 60 permintaan per menit ke Desty.
async function tarik(db, opsi = {}) {
  if (sedangJalan) return { sibuk: true };
  sedangJalan = true;
  return jalankanTarik(db, opsi);
}

// Tanda sedangJalan sudah dipasang pemanggil; dilepas di finally.
async function jalankanTarik(db, opsi) {
  kemajuan = { tahap: 'daftar', selesai: 0, dari: 0, baru: 0, diperbarui: 0 };
  const hasil = { mulai: sekarang(), dilihat: 0, baru: 0, diperbarui: 0, sama: 0, dilewatiMarketplace: 0, menungguToko: 0, tertunda: 0, gagal: 0, tokoBaru: 0, selesai: true, pesan: '' };
  try {
    const { ambil = fetch, jedaMs = 1000, batasRincian = 400, kini = Date.now() } = opsi || {}; // di dalam try: opsi null pun melepas tanda
    await s(db, 'terakhir_coba', hasil.mulai); // di dalam try: bila gagal, tanda sedangJalan tetap dilepas di finally
    let kunci = await p(db, 'kunci');
    const habis = Number(await p(db, 'kunci_habis')) || 0;
    if (!kunci) throw new Error('Belum ada kunci akses Desty.');
    if (habis && habis - kini < PERBARUI_SEBELUM_MS) kunci = await ambilKunciBaru(db, ambil);

    const a = await aturan(db);
    const rentang = { dari: kini - a.hari * HARI_MS, sampai: kini };
    const kenal = db.prepare('SELECT tanda FROM desty_pesanan WHERE id_desty = ?');
    const antre = [];
    const tokoAwal = (await db.prepare('SELECT COUNT(*) AS n FROM desty_toko').get()).n;

    // 1. Daftar pesanan (murah): pilih mana yang baru atau berubah.
    let halaman = 1; let jumlahHalaman = 1; let sudahUlang = false;
    while (halaman <= jumlahHalaman && halaman <= BATAS_HALAMAN) {
      let hal;
      try { hal = await klien.daftarPesanan(ambil, kunci, { ...rentang, halaman }); } catch (e) {
        // Kunci ditolak di tengah jalan: ambil kunci baru sekali, lalu ulangi halaman ini.
        if (e.kunciDitolak && !sudahUlang) { sudahUlang = true; kunci = await ambilKunciBaru(db, ambil); continue; }
        throw e;
      }
      jumlahHalaman = hal.jumlahHalaman;
      kemajuan = { ...kemajuan, tahap: 'daftar', selesai: halaman, dari: jumlahHalaman };
      for (const r of hal.baris) {
        if (!r || !r.orderId) continue;
        hasil.dilihat++;
        if (diurusMarketplace(r)) { hasil.dilewatiMarketplace++; continue; }
        const platform = kanalDari(r.platformName);
        const tokoId = await kenaliToko(db, platform, String(r.storeId || ''), String(r.storeName || '').slice(0, 80) || '(tanpa nama)');
        if (!tokoId) { hasil.menungguToko++; continue; }
        const lama = await kenal.get(String(r.orderId));
        if (lama && lama.tanda === tandaBaris(r)) { hasil.sama++; continue; }
        antre.push({ id: String(r.orderId), tanda: tandaBaris(r), tokoId });
      }
      halaman++;
    }
    hasil.tokoBaru = (await db.prepare('SELECT COUNT(*) AS n FROM desty_toko').get()).n - tokoAwal;

    // Kabar otomatis yang belum sempat diambil didahulukan (yang sudah ada di antrean tidak diulang).
    const sudah = new Set(antre.map((x) => x.id));
    const dariKabar = (await db.prepare('SELECT id_desty FROM desty_antre ORDER BY diterima').all()).filter((x) => !sudah.has(x.id_desty)).map((x) => ({ id: x.id_desty, tanda: 'kait' }));
    antre.unshift(...dariKabar);

    // 2 dan 3. Rincian (mahal) dibatasi per giliran supaya tidak membebani Desty; sisanya giliran berikutnya.
    const kerja = antre.slice(0, batasRincian);
    hasil.tertunda = antre.length - kerja.length;
    await ambilDanSimpan(db, ambil, kunci, kerja, hasil, jedaMs);

    // 4. Retur pembeli (baca saja). Dilewati kalau Desty sedang meminta kita memperlambat.
    if (hasil.selesai) {
      kemajuan = { ...kemajuan, tahap: 'retur' };
      hasil.retur = await returDesty.tarikRetur(db, { ambil, kunci, kini, jedaMs });
    }

    if (hasil.selesai) { await s(db, 'terakhir', sekarang()); await s(db, 'galat', ''); } else await s(db, 'galat', hasil.pesan);
  } catch (e) {
    hasil.selesai = false;
    hasil.pesan = e.message || 'Tarik data Desty gagal.';
    await s(db, 'galat', hasil.pesan);
  } finally {
    hasil.akhir = sekarang();
    // hasil ditulis dulu supaya tarik berikutnya tidak menimpanya; tulis yang gagal tetap melepas tanda.
    try { await s(db, 'hasil', JSON.stringify(hasil)); } finally { sedangJalan = false; kemajuan = null; }
  }
  return hasil;
}

/**
 * Ambil rincian tiap pesanan di `kerja` lalu simpan per toko lewat jalur Upload Order.
 * Butir kerja: { id, tanda, tokoId? }. Tanpa tokoId (pesanan dari kabar otomatis), tokonya dibaca dari rinciannya.
 * Angka di `hasil` ditambah di tempat. Pesanan yang sudah tuntas dihapus dari antrean kabar.
 */
async function ambilDanSimpan(db, ambil, kunci, kerja, hasil, jedaMs) {
  const perToko = new Map();
  let tuntas = [];
  let menunggu = 0;
  const catat = db.prepare(`INSERT INTO desty_pesanan (id_desty, no_pesanan, marketplace, tanda, diambil) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id_desty) DO UPDATE SET no_pesanan = excluded.no_pesanan, marketplace = excluded.marketplace, tanda = excluded.tanda, diambil = excluded.diambil`);
  const hapus = db.prepare('DELETE FROM desty_antre WHERE id_desty = ?');
  const nomorLama = db.prepare('SELECT no_pesanan FROM desty_pesanan WHERE id_desty = ?');
  /** Simpan yang sudah terkumpul per toko lewat jalur Upload Order, lalu kosongkan penampungnya. */
  const simpan = async () => {
    for (const [tokoId, daftar] of perToko) {
      const t = await toko.ambilToko(db, tokoId);
      if (!t) { hasil.gagal += daftar.length; continue; }
      try {
        const r = await simpanOrder(db, { marketplace: t.marketplace, orders: daftar.map((x) => x.order), baris: daftar.length },
          { oleh: 'Desty', namaFile: 'Sambungan Desty', toko: t, catatUnggahan: false });
        hasil.baru += r.baru; hasil.diperbarui += r.diperbarui;
        const kiniTeks = sekarang();
        for (const x of daftar) await catat.run(x.idDesty, x.order.no_pesanan, t.marketplace, x.tanda, kiniTeks);
        if (r.baru) await lapor(db, 'order_masuk', `${NAMA_MP[t.marketplace] || t.marketplace} · ${t.nama}: ${r.baru} pesanan baru, ${r.diperbarui} diperbarui (lewat Desty)`);
      } catch (e) { hasil.gagal += daftar.length; hasil.pesan = hasil.pesan || `Sebagian pesanan gagal disimpan: ${e.message}`; }
    }
    perToko.clear(); menunggu = 0;
    for (const id of tuntas) await hapus.run(id);
    tuntas = [];
    if (kemajuan) kemajuan = { ...kemajuan, baru: hasil.baru, diperbarui: hasil.diperbarui };
  };
  let ke = 0;
  for (const item of kerja) {
    if (kemajuan) kemajuan = { ...kemajuan, tahap: 'rincian', selesai: ke, dari: kerja.length };
    ke++;
    let d;
    try { d = await klien.rincianPesanan(ambil, kunci, item.id); } catch (e) {
      if (e.batasLaju || e.kunciDitolak) { hasil.selesai = false; hasil.pesan = e.message; hasil.tertunda += kerja.length - kerja.indexOf(item); break; }
      hasil.gagal++; tuntas.push(item.id); continue;
    }
    tuntas.push(item.id);
    if (diurusMarketplace(d)) { hasil.dilewatiMarketplace++; continue; }
    const t = terjemahkanPesanan(d);
    if (!t || !t.order.items.length) { hasil.gagal++; continue; }
    const tokoId = item.tokoId || await kenaliToko(db, t.marketplace, t.tokoId, t.tokoNama || '(tanpa nama)');
    if (!tokoId) { hasil.menungguToko++; continue; }
    // Pesanan yang dulu masuk dengan nomor booking dan sekarang sudah punya nomor pesanan: perbarui catatan yang sama.
    const dulu = await nomorLama.get(item.id);
    if (dulu && dulu.no_pesanan && dulu.no_pesanan !== t.order.no_pesanan) t.order.ganti_dari = dulu.no_pesanan;
    if (!perToko.has(tokoId)) perToko.set(tokoId, []);
    perToko.get(tokoId).push({ ...t, tanda: item.tanda, idDesty: item.id });
    if (++menunggu >= SIMPAN_TIAP) await simpan();
    if (jedaMs) await tidur(jedaMs);
  }
  await simpan();
}

const sidik = (v) => crypto.createHash('sha256').update(String(v)).digest();
const samaRahasia = (a, b) => !!a && !!b && crypto.timingSafeEqual(sidik(a), sidik(b));

/**
 * Terima satu kabar dari Desty (webhook "order callback"). Kabar hanya dipakai sebagai TANDA bahwa
 * sebuah pesanan berubah: isinya tidak dipercaya begitu saja, rinciannya diambil sendiri dari Desty.
 * Kabar sah kalau membawa kunci akses yang sama dengan milik kita (kepala "accessToken").
 * @returns {{sah:boolean, antre:boolean}}
 */
/** Apakah kabar ini membawa kunci akses kita? Hanya melihat kepala permintaan, jadi bisa dicek SEBELUM isinya dibaca. */
async function kabarSah(db, kepala = {}, kini = Date.now()) {
  const dibawa = String(kepala.accesstoken || kepala.accessToken || '').trim() || String(kepala.authorization || '').replace(/^Bearer[ \t]+/i, '').trim();
  const lamaBerlaku = (Number(await p(db, 'kunci_lama_sampai')) || 0) > kini;
  return samaRahasia(dibawa, await p(db, 'kunci')) || (lamaBerlaku && samaRahasia(dibawa, await p(db, 'kunci_lama')));
}

async function terimaKabar(db, kepala = {}, badan = {}, kini = Date.now()) {
  if (!await kabarSah(db, kepala, kini)) return { sah: false, antre: false };
  await denganKunciPengaturan(db, ['desty_kait_jumlah', 'desty_kait_terakhir'], async () => {
    await s(db, 'kait_terakhir', sekarang());
    await s(db, 'kait_jumlah', (parseInt(await p(db, 'kait_jumlah'), 10) || 0) + 1); // dibaca di bawah kunci: kabar serentak tidak hilang hitungan
  });
  const id = badan && typeof badan.orderId === 'string' ? badan.orderId.trim() : (badan && Number.isFinite(badan.orderId) ? String(badan.orderId) : '');
  // Sambungan dimatikan admin: kabar tetap dijawab "diterima" supaya Desty tidak mengulang-ulang, tapi tidak diproses.
  if (!id || id.length > 80 || await p(db, 'aktif') !== '1') return { sah: true, antre: false };
  await db.prepare('INSERT INTO desty_antre (id_desty, diterima) VALUES (?, ?) ON CONFLICT(id_desty) DO UPDATE SET diterima = excluded.diterima').run(id, sekarang());
  return { sah: true, antre: true };
}

/** Ambil rincian pesanan-pesanan yang dikabarkan Desty. Ringan: tidak membaca daftar pesanan. */
async function prosesKabar(db, { ambil = fetch, jedaMs = 1000, batas = 100 } = {}) {
  if (sedangJalan) return { sibuk: true };
  const kunci = await p(db, 'kunci');
  const kerja = (await db.prepare('SELECT id_desty FROM desty_antre ORDER BY diterima LIMIT ?').all(batas)).map((x) => ({ id: x.id_desty, tanda: 'kait' }));
  if (!kunci || !kerja.length) return { baru: 0, diperbarui: 0, kosong: true };
  sedangJalan = true;
  kemajuan = { tahap: 'rincian', selesai: 0, dari: kerja.length, baru: 0, diperbarui: 0 };
  const hasil = { baru: 0, diperbarui: 0, dilewatiMarketplace: 0, menungguToko: 0, tertunda: 0, gagal: 0, selesai: true, pesan: '' };
  try { await ambilDanSimpan(db, ambil, kunci, kerja, hasil, jedaMs); } catch (e) { hasil.selesai = false; hasil.pesan = e.message; } finally { sedangJalan = false; kemajuan = null; }
  return hasil;
}

/**
 * Mulai satu giliran tarik di BELAKANG LAYAR dan langsung kembali. Dipakai tombol "Tarik pesanan sekarang":
 * satu giliran bisa berjalan beberapa menit, jadi layar tidak boleh menunggunya. Kemajuannya dibaca lewat ambilSambungan.
 * @returns {{mulai:boolean, sibuk:boolean}}
 */
async function tarikDiLatar(db, opsi = {}) {
  if (sedangJalan) return { mulai: false, sibuk: true };
  sedangJalan = true; // dipasang sebelum await pertama, supaya panggilan kedua tidak ikut lolos
  try {
    if (!await p(db, 'kunci')) throw new Error('Belum ada kunci akses Desty.');
  } catch (e) { sedangJalan = false; throw e; }
  jalankanTarik(db, opsi).catch((e) => console.error('Tarik Desty gagal:', e.message));
  return { mulai: true, sibuk: false };
}

/** Dipanggil tiap menit oleh server: menarik hanya kalau sambungan aktif dan selangnya sudah lewat. */
async function tarikBilaWaktunya(db, opsi = {}) {
  if (await p(db, 'aktif') !== '1' || !await p(db, 'kunci')) return null;
  const terakhir = await p(db, 'terakhir_coba');
  const kini = opsi.kini || Date.now();
  // Waktu tersimpan sebagai teks WIB; ubah balik ke milidetik untuk dibandingkan.
  const lalu = terakhir ? Date.parse(`${terakhir.replace(' ', 'T')}+07:00`) : 0;
  // Belum waktunya tarik penuh: cukup bereskan kabar otomatis yang masih mengantre (kalau ada).
  if (lalu && kini - lalu < (await aturan(db)).selang * MENIT_MS) {
    if (await db.prepare('SELECT 1 AS x FROM desty_antre LIMIT 1').get()) await prosesKabar(db, opsi);
    return null;
  }
  return tarik(db, opsi);
}

/** Kalimat peringatan untuk Beranda (kosong kalau semua beres atau sambungan tidak dipakai). */
async function peringatan(db, kini = Date.now()) {
  if (await p(db, 'aktif') !== '1') return [];
  const daftar = [];
  const a = await aturan(db);
  const terakhir = await p(db, 'terakhir');
  const lalu = terakhir ? Date.parse(`${terakhir.replace(' ', 'T')}+07:00`) : 0;
  const batas = Math.max(60, a.selang * 3) * MENIT_MS;
  if (!lalu || kini - lalu > batas) {
    daftar.push(`Sambungan Desty tidak berhasil menarik pesanan sejak ${terakhir || 'dinyalakan'}.${await p(db, 'galat') ? ` Sebabnya: ${await p(db, 'galat')}` : ''} Sementara itu pesanan bisa dimasukkan lewat Upload Order.`);
  }
  const lepas = (await db.prepare('SELECT COUNT(*) AS n FROM desty_toko WHERE toko_id IS NULL').get()).n;
  if (lepas) daftar.push(`${lepas} toko di Desty belum dipasangkan, jadi pesanannya belum ikut masuk.`);
  return daftar;
}

module.exports = { ambilSambungan, simpanSambungan, ajukan, pakaiAkses, ambilKunci, putuskan, pasangkanToko, tarik, tarikBilaWaktunya, peringatan, terimaKabar, kabarSah, prosesKabar, tarikDiLatar, kenaliToko, JALUR_KAIT };
