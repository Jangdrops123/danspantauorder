// Daftar produk dari Desty (BACA SAJA). Dijalankan lewat tombol "Tarik produk", bukan tiap beberapa menit.
// Yang diisi ke Stok Barang: nama, harga jual, satuan, foto, dan isi bundle. Aturannya:
//   - Desty hanya MENGISI YANG KOSONG. Nama, harga jual, dan foto yang sudah diisi di aplikasi tidak ditimpa.
//   - SKU yang belum terdaftar TIDAK dibuat: disimpan di daftar tunggu (sku_tunggu) untuk diproses Admin di Stok > SKU Menunggu.
//   - HPP, stok, lokasi rak, dan dus tidak pernah disentuh. Stok Desty tidak diambil.
//   - Perusahaan pemilik barang ditentukan dari toko tempat SKU itu dijual (toko harus sudah dipasangkan).
//   - Kode bundle yang memakai tanda "+" tidak dibuat: aplikasi sudah memecahnya sendiri saat pesanan masuk.
const { transaksi, simpanPengaturan, nilaiPengaturan } = require('./db');
const { sekarang } = require('./waktu');
const klien = require('./desty-klien');
const { kanalDari } = require('./desty-terjemah');
const stok = require('./layanan-stok');
const produk = require('./layanan-produk');
const fotoBarang = require('./layanan-foto-barang');
const perusahaan = require('./layanan-perusahaan');

const UKURAN_HALAMAN = 10; // Desty menolak halaman yang SKU-nya terlalu banyak
const BATAS_HALAMAN = 400;
const FOTO_MAKS = 1.5 * 1024 * 1024; // per foto
const FOTO_JATAH = 400 * 1024 * 1024; // jumlah unduhan foto per sekali tarik, supaya disk server tidak penuh
const CATATAN_MAKS = 12;

const teks = (v, maks = 200) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, maks));
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
let berjalan = false;
let kemajuan = null;

async function hasilTerakhir(db) {
  try { return JSON.parse(await nilaiPengaturan(db, 'desty_produk_hasil') || 'null'); } catch (e) { return null; }
}

/** Keadaan untuk layar Sambungan Desty. */
async function keadaan(db) {
  return { berjalan, kemajuan: berjalan && kemajuan ? { ...kemajuan } : null, hasil: await hasilTerakhir(db) };
}

/** Peta "kanal|id toko Desty" -> id perusahaan pemilik toko pasangannya. */
async function petaPerusahaan(db) {
  const utama = await perusahaan.utama(db);
  const peta = new Map();
  for (const r of await db.prepare('SELECT d.platform, d.store_id, t.perusahaan_id FROM desty_toko d JOIN toko t ON t.id = d.toko_id').all()) {
    peta.set(`${r.platform}|${r.store_id}`, r.perusahaan_id || utama);
  }
  return peta;
}

const namaSku = (p, s) => {
  const opsi = (Array.isArray(s.variantNameOptionList) ? s.variantNameOptionList : []).map((v) => teks(v && v.option, 60)).filter(Boolean).join(' / ');
  const nama = teks(p.productName, 160);
  return teks(opsi && !nama.toLowerCase().includes(opsi.toLowerCase()) ? `${nama} - ${opsi}` : nama, 200);
};
const hargaSah = (v) => { const n = Math.round(Number(v)); return n > 0 && n <= 1e10 ? n : 0; };

/** Isi yang masih kosong di satu barang. Mengembalikan true kalau ada yang diisi. */
async function lengkapi(db, b, { nama, harga }) {
  const ubah = [];
  const nilai = [];
  if (nama && (!b.nama || b.nama === b.kode)) { ubah.push('nama = ?'); nilai.push(nama); }
  if (harga && !(b.harga_jual > 0)) { ubah.push('harga_jual = ?'); nilai.push(harga); }
  if (!ubah.length) return false;
  await db.prepare(`UPDATE barang SET ${ubah.join(', ')} WHERE id = ?`).run(...nilai, b.id);
  return true;
}

/** SKU Desty yang belum terdaftar disimpan di daftar tunggu Admin beserta datanya; barangnya tidak dibuat. */
async function simpanTunggu(db, kode, idP, data) {
  await db.prepare(`INSERT INTO sku_tunggu (perusahaan_id, sku, data, pada) VALUES (?, ?, ?, ?)
    ON CONFLICT (sku, perusahaan_id) DO UPDATE SET data = excluded.data, pada = excluded.pada`).run(idP, kode, JSON.stringify(data), sekarang());
}

/**
 * Olah satu SKU. Angka di `hasil` ditambah di tempat; barang yang perlu foto dicatat di `perluFoto`.
 * Dipanggil di dalam transaksi satu halaman.
 */
async function olahSku(db, p, s, peta, hasil, perluFoto) {
  const kode = teks(s.skuNumber, 200);
  hasil.sku++;
  if (!kode) { hasil.tanpaKode++; return; }
  if (kode.includes('+')) { hasil.gabungan++; return; }
  if (kode.length > 80) { hasil.gagal++; catat(hasil, `Kode "${kode.slice(0, 40)}…" lebih dari 80 karakter.`); return; }
  const milik = new Set();
  for (const b of (Array.isArray(s.bindingMarketplaceSkuList) ? s.bindingMarketplaceSkuList : [])) {
    const idP = peta.get(`${kanalDari(b && b.platformName)}|${teks(b && b.platformShopId, 80)}`);
    if (idP) milik.add(idP);
  }
  if (!milik.size) { hasil.tanpaToko++; return; }
  const bundle = s.isBundleProduct === undefined || s.isBundleProduct === null ? !!p.isBundleProduct : !!s.isBundleProduct;
  const isian = { nama: namaSku(p, s), harga: hargaSah(s.salesPrice), satuan: teks(s.baseUnit, 20).toLowerCase() };
  const gambar = teks(s.image, 500);

  const isi = bundle ? (Array.isArray(s.bundleChildSkuList) ? s.bundleChildSkuList : []).map((c) => ({ kode: teks(c && c.skuNumber, 200), nama: teks(c && c.productName, 200), jumlah: Math.round(Number(c && c.bundleQuantity)) || 1 })) : [];

  for (const idP of milik) {
    const lama = await stok.cariBarang(db, kode, idP);
    if (!lama || lama.dihapus_pada) {
      // Barang baru tidak dibuat otomatis: Admin memprosesnya di Stok > SKU Menunggu.
      await simpanTunggu(db, kode, idP, { ...isian, foto: gambar, bundle, isi });
      hasil.menunggu++;
      continue;
    }
    if (!bundle) {
      if (await lengkapi(db, lama, isian)) hasil.dilengkapi++; else hasil.sama++;
      if (gambar && !lama.foto) perluFoto.push({ id: lama.id, url: gambar });
      continue;
    }
    // Bundle berkode biasa: isinya diambil dari Desty. Bundle yang isinya sudah diatur di aplikasi tidak diubah.
    if (lama.jenis === 'bundle' && (await produk.isiBundle(db, lama.id)).length) {
      if (await lengkapi(db, lama, isian)) hasil.dilengkapi++; else hasil.sama++;
      continue;
    }
    await db.exec('SAVEPOINT bundle_desty');
    try {
      if (!isi.length) throw new Error('Desty tidak memberi isi bundle-nya.');
      for (const c of isi) {
        if (!c.kode || c.kode.includes('+') || c.kode.length > 80) throw new Error(`kode isi "${c.kode.slice(0, 40)}" tidak bisa dipakai`);
        if (!await stok.cariBarang(db, c.kode, idP)) throw new Error(`isi "${c.kode}" belum terdaftar`);
      }
      await produk.simpanRincian(db, lama.id, { jenis: 'bundle', isi: isi.map((c) => ({ kode: c.kode, jumlah: c.jumlah })) });
      await lengkapi(db, await db.prepare('SELECT * FROM barang WHERE id = ?').get(lama.id), isian);
      await db.exec('RELEASE bundle_desty');
      hasil.bundle++;
    } catch (e) {
      await db.exec('ROLLBACK TO bundle_desty');
      await db.exec('RELEASE bundle_desty');
      hasil.bundleGagal++;
      catat(hasil, `Bundle "${kode}": ${e.message}`);
    }
  }
}

function catat(hasil, kalimat) {
  if (hasil.catatan.length < CATATAN_MAKS) hasil.catatan.push(String(kalimat).slice(0, 200));
}

/** Unduh satu foto dari alamat yang diberi Desty. Hanya https ke nama situs biasa; null kalau tidak layak. */
async function unduhFoto(ambilFoto, alamat) {
  let u;
  try { u = new URL(alamat); } catch (e) { return null; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || !host.includes('.') || /^[0-9.]+$/.test(host) || host.includes(':') || /(^|\.)(localhost|local|internal|lan|home)$/.test(host)) return null;
  try {
    const r = await ambilFoto(u.href, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const panjang = Number(r.headers && r.headers.get && r.headers.get('content-length')) || 0;
    if (panjang > FOTO_MAKS) return null;
    // Dibaca per potongan: server yang tidak jujur soal ukuran dihentikan begitu lewat batas (keluar loop = unduhan batal).
    const bagian = []; let n = 0;
    for await (const c of r.body) { n += c.length; if (n > FOTO_MAKS) return null; bagian.push(c); }
    return n ? Buffer.concat(bagian) : null;
  } catch (e) { return null; }
}

/**
 * Tarik semua produk dari Desty lalu lengkapi Stok Barang. Aman diulang: yang sudah terisi tidak ditimpa.
 * @param {object} opsi ambil / ambilFoto = fetch; folderFoto = folder foto barang (tanpa ini foto tidak diunduh); jedaMs = jeda antar-halaman
 */
async function tarikProduk(db, { ambil = fetch, ambilFoto = fetch, folderFoto = '', jedaMs = 1300, jedaFotoMs = 150, oleh = '' } = {}) {
  if (berjalan) return { sibuk: true };
  berjalan = true;
  kemajuan = { tahap: 'produk', selesai: 0, dari: 0 };
  const hasil = { mulai: sekarang(), oleh, produk: 0, sku: 0, baru: 0, menunggu: 0, dilengkapi: 0, sama: 0, bundle: 0, bundleGagal: 0, gabungan: 0, tanpaToko: 0, tanpaKode: 0,
    gagal: 0, produkGagal: 0, foto: 0, fotoGagal: 0, fotoDilewati: 0, catatan: [], selesai: true, pesan: '' };
  try {
    const kunci = await nilaiPengaturan(db, 'desty_kunci');
    if (!kunci) throw new Error('Belum ada kunci akses Desty.');
    const peta = await petaPerusahaan(db);
    if (!peta.size) throw new Error('Belum ada toko Desty yang dipasangkan, jadi belum bisa ditentukan produk itu milik perusahaan mana. Pasangkan tokonya dulu.');
    const perluFoto = [];
    const olah = async (daftar) => await transaksi(db, async () => { for (const p of daftar) { if (!p || typeof p !== 'object') continue; hasil.produk++; for (const s of (Array.isArray(p.skuInfoList) ? p.skuInfoList : [])) if (s && typeof s === 'object') await olahSku(db, p, s, peta, hasil, perluFoto); } });
    const fatal = (e) => e.batasLaju || e.kunciDitolak;

    let halaman = 1; let jumlahHalaman = 1;
    while (halaman <= jumlahHalaman && halaman <= BATAS_HALAMAN) {
      try {
        const hal = await klien.daftarProduk(ambil, kunci, { halaman, ukuran: UKURAN_HALAMAN });
        jumlahHalaman = hal.jumlahHalaman;
        await olah(hal.baris);
      } catch (e) {
        if (fatal(e)) throw e;
        // Halaman yang ditolak Desty (biasanya karena satu produk punya terlalu banyak SKU) diulang satu produk demi satu.
        let terbaca = 0;
        for (let i = (halaman - 1) * UKURAN_HALAMAN + 1; i <= halaman * UKURAN_HALAMAN; i++) {
          if (jedaMs) await tidur(jedaMs);
          try {
            const satu = await klien.daftarProduk(ambil, kunci, { halaman: i, ukuran: 1 });
            terbaca++;
            jumlahHalaman = Math.max(jumlahHalaman, Math.ceil(satu.jumlahSemua / UKURAN_HALAMAN));
            await olah(satu.baris);
            if (i >= satu.jumlahSemua) break;
          } catch (e2) {
            if (fatal(e2)) throw e2;
            hasil.produkGagal++;
          }
        }
        if (halaman === 1 && !terbaca) throw e; // tidak ada satu pun yang terbaca = bukan soal satu produk
      }
      kemajuan = { tahap: 'produk', selesai: halaman, dari: jumlahHalaman, baru: hasil.baru, dilengkapi: hasil.dilengkapi };
      halaman++;
      if (halaman <= jumlahHalaman && jedaMs) await tidur(jedaMs);
    }
    if (hasil.produkGagal) catat(hasil, `${hasil.produkGagal} produk tidak bisa dibaca dari Desty (SKU-nya terlalu banyak untuk satu permintaan).`);

    // Foto: hanya untuk barang yang belum punya foto. Satu alamat diunduh sekali walau dipakai beberapa barang.
    if (folderFoto && perluFoto.length) {
      const tembolok = new Map();
      let terpakai = 0; let ke = 0;
      for (const f of perluFoto) {
        kemajuan = { tahap: 'foto', selesai: ke++, dari: perluFoto.length };
        if (terpakai > FOTO_JATAH) { hasil.fotoDilewati++; continue; }
        if (!tembolok.has(f.url)) { tembolok.set(f.url, await unduhFoto(ambilFoto, f.url)); if (jedaFotoMs) await tidur(jedaFotoMs); }
        const buf = tembolok.get(f.url);
        if (!buf) { hasil.fotoGagal++; continue; }
        try {
          if (await db.prepare("SELECT 1 AS x FROM barang WHERE id = ? AND (foto IS NULL OR foto = '')").get(f.id)) { await fotoBarang.simpanFoto(db, folderFoto, f.id, buf); hasil.foto++; terpakai += buf.length; }
        } catch (e) { hasil.fotoGagal++; }
      }
    } else if (!folderFoto) hasil.fotoDilewati = perluFoto.length;
  } catch (e) {
    hasil.selesai = false;
    hasil.pesan = e.message || 'Tarik produk dari Desty gagal.';
  } finally {
    hasil.akhir = sekarang();
    await simpanPengaturan(db, 'desty_produk_hasil', JSON.stringify(hasil));
    berjalan = false;
    kemajuan = null;
  }
  return hasil;
}

/** Mulai di belakang layar dan langsung kembali (satu tarikan bisa beberapa menit). */
async function tarikDiLatar(db, opsi = {}) {
  if (berjalan) return { mulai: false, sibuk: true };
  if (!await nilaiPengaturan(db, 'desty_kunci')) throw new Error('Belum ada kunci akses Desty.');
  await (tarikProduk(db, opsi)).catch((e) => console.error('Tarik produk Desty gagal:', e.message));
  return { mulai: true, sibuk: false };
}

module.exports = { tarikProduk, tarikDiLatar, keadaan, unduhFoto, olahSku };
