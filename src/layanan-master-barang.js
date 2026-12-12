// Master barang: satu jalur simpan untuk impor Excel (barang & bundle), pendaftaran SKU dari daftar tunggu, dan form barang.
//   SKU = kolom `kode` (tampil sebagai "Nama Barang (SKU)"), `nama` = Kode Item.
//   Sel kosong tidak pernah menimpa isian yang sudah ada.
const { titikSimpan, transaksi } = require('./db');
const stok = require('./layanan-stok');
const produk = require('./layanan-produk');
const perusahaan = require('./layanan-perusahaan');
const riwayat = require('./riwayat');
const path = require('node:path');
const XLSX = require('xlsx');
const { teks, angka } = require('./baca-file');
const fotoBarang = require('./layanan-foto-barang');
const { jenisGambar } = require('./layanan-profil');

/** SKU dirapikan seperti `cariBarang`: spasi ganda jadi satu, di-trim. */
const rapikanSku = (kode) => String(kode ?? '').replace(/\s+/g, ' ').trim();
const ada = (v) => teks(v) !== '';
const angkaSah = (v, nama) => { if (!/[0-9]/.test(teks(v))) throw new Error(`${nama} "${teks(v)}" bukan angka.`); return angka(v); };

// Kolom yang dibandingkan untuk pratinjau "lama → baru".
const PANTAU = [['nama', 'Kode Item'], ['barcode', 'Barcode'], ['modal', 'HPP'], ['stok_min', 'Stok minimum'], ['satuan', 'Satuan'], ['kategori', 'Kategori'], ['harga_jual', 'Harga jual'], ['stok', 'Stok']];

/**
 * Simpan satu barang dari isian impor / form. Kunci isian: kode, nama, stok, modal, min, barcode, satuan, kategori, harga_jual.
 * (jenis, kemasan, isi diurus `simpanRincianSilang` karena bisa menunjuk barang lain.)
 */
async function simpanBarang(db, isian, { perusahaan: idP, oleh = '' } = {}) {
  const kode = rapikanSku(isian.kode);
  if (!kode) throw new Error('Nama Barang (SKU) wajib diisi.');
  const link = teks(isian.foto_link);
  if (link && !/^https:\/\/[^\s]+$/i.test(link)) throw new Error('Link Foto harus alamat yang diawali https://');
  if (kode.includes('+')) throw new Error('SKU tidak boleh memakai tanda + (itu pemisah SKU gabungan di marketplace).');
  if (kode.length > 80) throw new Error('SKU maksimal 80 karakter.');
  if (teks(isian.jenis).toLowerCase() === 'bundle' && ada(isian.stok)) throw new Error('Bundle tidak punya stok sendiri; kosongkan kolom Stok.');
  const p = idP || await perusahaan.utama(db);
  const cariLama = async () => await db.prepare('SELECT * FROM barang WHERE kode = ? AND perusahaan_id IS NOT DISTINCT FROM ? AND dihapus_pada IS NULL').get(kode, p) || null;
  const lama0 = await cariLama();
  return stok.denganKunciBarang(db, lama0 ? lama0.id : [], async () => {
    const lama = lama0 && await cariLama(); // dibaca ulang sesudah dikunci
    const status = lama ? 'diperbarui' : 'baru';
    const id = lama ? lama.id : await stok.pastikanBarang(db, kode, p);
    const sebelum = lama ? await stok.ambilBarang(db, id) : {};

    const ubah = {};
    if (ada(isian.nama)) ubah.nama = teks(isian.nama);
    else if (!lama) ubah.nama = kode;
    if (ada(isian.modal)) ubah.modal = angkaSah(isian.modal, 'HPP');
    if (ada(isian.min)) ubah.stok_min = Math.round(angkaSah(isian.min, 'Stok minimum'));
    if (Object.keys(ubah).length) await stok.ubahBarang(db, id, ubah);

    const rincian = {};
    for (const k of ['barcode', 'satuan', 'kategori']) if (ada(isian[k])) rincian[k] = teks(isian[k]);
    if (ada(isian.harga_jual)) rincian.harga_jual = angkaSah(isian.harga_jual, 'Harga jual');
    if (Object.keys(rincian).length) await produk.simpanRincian(db, id, rincian);

    if (ada(isian.stok)) {
      if ((await stok.ambilBarang(db, id)).jenis === 'bundle') throw new Error('Bundle tidak punya stok sendiri; kosongkan kolom Stok.');
      await stok.stokOpname(db, id, { stok: Math.round(angkaSah(isian.stok, 'Stok')), catatan: 'Dari file upload' }, oleh);
    }

    const sesudah = await stok.ambilBarang(db, id);
    const perubahan = status === 'baru' ? [] : PANTAU
      .filter(([k]) => (sebelum[k] ?? null) !== (sesudah[k] ?? null))
      .map(([k, label]) => ({ kolom: label, lama: sebelum[k] ?? null, baru: sesudah[k] ?? null }));
    // Foto dari link diunduh SETELAH transaksi selesai (oleh rutenya), bukan di sini.
    return { id, status, ubah: perubahan, ...(link ? { susulan: { foto: link } } : {}) };
  });
}

/** Id barang berkode `kode` di perusahaan `idP`: barang lama yang akan disentuh, untuk dikunci sebelum loop. */
async function idBarangLama(db, kode, idP) {
  const p = idP || await perusahaan.utama(db);
  return (await db.prepare('SELECT id FROM barang WHERE kode = ANY(?::citext[]) AND perusahaan_id IS NOT DISTINCT FROM ?').all(kode.map(rapikanSku), p)).map((r) => r.id);
}

/** Rincian yang menunjuk barang lain (jenis, dus, isi bundle). Dijalankan setelah semua barang di file terdaftar. */
async function simpanRincianSilang(db, isian, { perusahaan: idP } = {}) {
  const b = await stok.cariBarang(db, rapikanSku(isian.kode), idP || await perusahaan.utama(db));
  if (!b) return;
  const r = {};
  if (ada(isian.jenis)) r.jenis = teks(isian.jenis);
  if (ada(isian.kemasan)) r.kemasan = teks(isian.kemasan);
  if (ada(isian.isi)) r.isi = teks(isian.isi);
  if (Object.keys(r).length) await produk.simpanRincian(db, b.id, r);
}

/**
 * Simpan satu bundle (sudah dikelompokkan dari beberapa baris file): { sku, nama, harga_jual, isi:[{kode,jumlah}] }.
 * Isi bundle harus barang yang sudah terdaftar.
 */
async function simpanBundle(db, k, { perusahaan: idP, oleh = '' } = {}) {
  const hasil = await simpanBarang(db, { kode: k.sku, nama: k.nama, harga_jual: k.harga_jual }, { perusahaan: idP, oleh });
  await produk.simpanRincian(db, hasil.id, { jenis: 'bundle', isi: k.isi });
  return hasil;
}

/** Isi file ZIP: [{ nama, buf }] untuk tiap file (folder di dalam ZIP diabaikan, nama = nama file saja). */
function bacaZip(buffer) {
  let z;
  try { z = XLSX.CFB.read(buffer, { type: 'buffer' }); } catch (e) { throw new Error('File ZIP tidak bisa dibuka.'); }
  return z.FileIndex.map((f, i) => ({ f, nama: path.posix.basename(z.FullPaths[i]) }))
    .filter(({ f, nama }) => f.type === 2 && nama && !nama.startsWith('\x01') && !nama.startsWith('.'))
    .map(({ f, nama }) => ({ nama, buf: Buffer.from(f.content || []) }));
}

/** Pratinjau ZIP foto: nama file tanpa ekstensi = SKU (tidak peka huruf besar/kecil). */
async function periksaZipFoto(db, buffer, idP) {
  const p = idP || await perusahaan.utama(db);
  const rincian = [];
  for (const { nama, buf } of bacaZip(buffer)) {
    const b = await stok.cariBarang(db, rapikanSku(nama.replace(/\.[^.]*$/, '')), p);
    const sku = b && !b.dihapus_pada ? b.kode : '';
    const status = !jenisGambar(buf) ? 'bukan_gambar' : sku ? 'cocok' : 'sku_tak_dikenal';
    rincian.push({ nama, sku, status });
  }
  if (!rincian.length) throw new Error('ZIP ini tidak berisi file.');
  return { rincian };
}

/** Pasang foto dari ZIP ke barang yang SKU-nya cocok; foto lama diganti. */
async function simpanZipFoto(db, folder, buffer, idP, oleh = '') {
  const p = idP || await perusahaan.utama(db);
  let tersimpan = 0; let dilewati = 0;
  for (const { nama, buf } of bacaZip(buffer)) {
    const b = await stok.cariBarang(db, rapikanSku(nama.replace(/\.[^.]*$/, '')), p);
    if (!b || b.dihapus_pada || !jenisGambar(buf)) { dilewati++; continue; }
    try { await fotoBarang.simpanFoto(db, folder, b.id, buf); tersimpan++; } catch (e) { dilewati++; }
  }
  await riwayat.catat(db, oleh, 'Upload foto barang (ZIP)', `${tersimpan} foto dipasang, ${dilewati} dilewati`);
  return { tersimpan, dilewati };
}

/**
 * Barang baru (form / duplikasi): SKU, Kode Item (bila diisi dan beda dari SKU), dan Barcode (bila diisi)
 * tidak boleh sama dengan barang lain di perusahaan yang sama yang belum dihapus.
 */
async function periksaUnik(db, { kode, nama, barcode }, idP, kecualiId = 0) {
  const p = idP || await perusahaan.utama(db);
  const cari = async (kolom, nilai) => await db.prepare(`SELECT kode FROM barang WHERE lower(${kolom}::text) = lower(?::text) AND perusahaan_id IS NOT DISTINCT FROM ? AND id <> ? AND dihapus_pada IS NULL`).get(nilai, p, kecualiId);
  const k = rapikanSku(kode);
  const n = teks(nama);
  const bc = teks(barcode);
  let x;
  if (k && (x = await cari('kode', k))) throw new Error(`SKU "${k}" sudah dipakai barang lain.`);
  if (n && n.toLowerCase() !== k.toLowerCase() && (x = await cari('nama', n))) throw new Error(`Kode Item "${n}" sudah dipakai ${x.kode}.`);
  if (bc && (x = await cari('barcode', bc))) throw new Error(`Barcode "${bc}" sudah dipakai ${x.kode}.`);
}

const AKSI = { aktifkan: 'Aktifkan barang', nonaktifkan: 'Nonaktifkan barang', hapus: 'Hapus barang' };

/** Alasan satu barang tidak boleh dihapus, atau '' kalau boleh. */
async function alasanTidakBolehHapus(db, b) {
  if (b.stok !== 0) return `stoknya masih ${b.stok} (nolkan dulu lewat Stok Opname)`;
  // Dokumen yang belum selesai akan menulis stok / HPP ke barang ini saat diposting.
  const DOKUMEN = [
    ['Barang Masuk', "SELECT 1 AS x FROM terima_item i JOIN terima t ON t.id = i.terima_id WHERE i.barang_id = ? AND t.status = 'draf' LIMIT 1"],
    ['Purchase Order', "SELECT 1 AS x FROM po_item i JOIN po t ON t.id = i.po_id WHERE i.barang_id = ? AND t.status IN ('draf', 'dipesan', 'sebagian') LIMIT 1"],
    ['Pengajuan', "SELECT 1 AS x FROM pengajuan_item i JOIN pengajuan t ON t.id = i.pengajuan_id WHERE i.barang_id = ? AND t.status IN ('diajukan', 'disetujui') LIMIT 1"],
    ['Retur ke Pemasok', "SELECT 1 AS x FROM retur_beli_item i JOIN retur_beli t ON t.id = i.retur_id WHERE i.barang_id = ? AND t.status = 'draf' LIMIT 1"],
  ];
  for (const [nama, sql] of DOKUMEN) if (await db.prepare(sql).get(b.id)) return `masih ada di dokumen yang belum selesai (${nama})`;
  // Bundle yang sudah dihapus (diarsip untuk riwayat) tidak dihitung: tersembunyi, jadi tak bisa dilepas pengguna.
  if (await db.prepare('SELECT 1 AS x FROM bundle_isi i JOIN barang x ON x.id = i.bundle_id AND x.dihapus_pada IS NULL WHERE i.barang_id = ? LIMIT 1').get(b.id)) return 'menjadi isi bundle lain';
  if (await db.prepare('SELECT 1 AS x FROM barang WHERE kemasan_id = ? AND dihapus_pada IS NULL LIMIT 1').get(b.id)) return 'dipakai sebagai dus barang lain';
  for (const o of await db.prepare("SELECT id FROM orders WHERE status = 'masuk'").all()) {
    if ((await stok.kebutuhanOrder(db, o.id)).has(b.id)) return 'dibutuhkan pesanan yang belum diambil';
  }
  return '';
}

/**
 * Hapus satu barang: dibuang permanen (beserta rak tambahan dan isi bundle miliknya) bila tidak dirujuk riwayat apa pun.
 * Bila database menolak karena masih dirujuk (mutasi stok, PO, penjualan, ...), baris tetap ada supaya laporan utuh,
 * tetapi SKU-nya diganti "KODE~dihapus-<id>" sehingga SKU aslinya bebas dipakai barang baru.
 */
async function buangAtauArsip(db, b, kini, oleh) {
  const { foto } = await db.prepare('SELECT foto FROM barang WHERE id = ?').get(b.id);
  try {
    await titikSimpan(db, 'hapus_barang', async () => {
      await db.prepare('DELETE FROM barang_lokasi_lain WHERE barang_id = ?').run(b.id);
      await db.prepare('DELETE FROM bundle_isi WHERE bundle_id = ?').run(b.id);
      await db.prepare('DELETE FROM barang WHERE id = ?').run(b.id);
    });
    return { dibuang: true, foto: foto || null };
  } catch (e) {
    if (e.code !== '23503') throw e; // 23503 = masih dirujuk tabel lain
    await db.prepare("UPDATE barang SET kode = kode || '~dihapus-' || id, aktif = 0, dihapus_pada = ?, dihapus_oleh = ? WHERE id = ?").run(kini, oleh, b.id);
    return { dibuang: false, foto: null };
  }
}

/** Jalankan `buangAtauArsip` untuk banyak barang; hasil dihitung, nama foto yang ikut terbuang dikumpulkan. */
async function buangBanyak(db, barang, kini, oleh) {
  const h = { dibuang: 0, diarsip: 0, foto: [] };
  for (const b of barang) {
    const x = await buangAtauArsip(db, b, kini ?? b.dihapus_pada, oleh ?? (b.dihapus_oleh || 'otomatis'));
    if (x.dibuang) h.dibuang++; else h.diarsip++;
    if (x.foto) h.foto.push(x.foto);
  }
  return h;
}

/** Barang "dihapus" dari cara lama (SKU belum diarsip) dibuang / diarsip sekali saat aplikasi mulai. Tanggal hapus aslinya dipertahankan. */
async function bersihkanBarangTerhapus(db, folderFoto) {
  const h = await transaksi(db, async () => {
    const barang = await db.prepare("SELECT id, kode, dihapus_pada, dihapus_oleh FROM barang WHERE dihapus_pada IS NOT NULL AND kode NOT LIKE '%~dihapus-%'").all();
    const hasil = await buangBanyak(db, barang);
    if (barang.length) await riwayat.catat(db, 'otomatis', 'Bersihkan barang terhapus', `${hasil.dibuang} permanen, ${hasil.diarsip} diarsip`);
    return hasil;
  });
  buangFoto(folderFoto, h.foto);
  return { dibuang: h.dibuang, diarsip: h.diarsip };
}

/** Hapus file foto barang dari disk (dipanggil sesudah transaksi berhasil). */
function buangFoto(folder, daftar) {
  for (const f of daftar || []) if (/^barang-\d+-\d+\.(png|jpg|webp)$/.test(f)) require('node:fs').rmSync(path.join(folder, f), { force: true });
}

/**
 * Aksi massal Admin: aktifkan / nonaktifkan / hapus. Semua id harus barang milik perusahaan `idP`
 * (idP = 0: perusahaan mana saja) yang belum dihapus; satu saja yang tidak sah membatalkan seluruh aksi.
 */
async function aksiMassal(db, ids, aksi, idP, oleh = '') {
  if (!Object.hasOwn(AKSI, aksi)) throw new Error('Aksi tidak dikenal.');
  const daftar = [...new Set((Array.isArray(ids) ? ids : []).map((i) => parseInt(i, 10)))];
  if (!daftar.length || daftar.length > 5000) throw new Error('Pilih barangnya dulu.');
  const lingkup = parseInt(idP, 10) || 0;
  return stok.denganKunciBarang(db, daftar.filter((i) => i > 0), async () => aksiMassalTerkunci(db, daftar, aksi, lingkup, oleh));
}

async function aksiMassalTerkunci(db, daftar, aksi, lingkup, oleh) {
  const barang = [];
  for (const id of daftar) {
    const b = await db.prepare('SELECT id, kode, perusahaan_id, dihapus_pada FROM barang WHERE id = ?').get(id || 0);
    if (!b || b.dihapus_pada || (lingkup && b.perusahaan_id !== lingkup)) throw new Error('Ada barang yang tidak ditemukan atau bukan milik perusahaan yang sedang dibuka. Muat ulang halaman.');
    barang.push(await stok.ambilBarang(db, b.id));
  }
  if (aksi === 'hapus') {
    const ditolak = [];
    for (const b of barang) { const a = await alasanTidakBolehHapus(db, b); if (a) ditolak.push([b.kode, a]); }
    if (ditolak.length) throw new Error(`Tidak ada yang dihapus. ${ditolak.slice(0, 10).map(([k, a]) => `${k}: ${a}`).join('; ')}${ditolak.length > 10 ? `; dan ${ditolak.length - 10} lainnya` : ''}.`);
  }
  const kini = require('./waktu').sekarang();
  const daftarKode = `${barang.slice(0, 20).map((b) => b.kode).join(', ')}${barang.length > 20 ? ', …' : ''}`;
  if (aksi === 'hapus') {
    const h = await buangBanyak(db, barang, kini, oleh);
    await riwayat.catat(db, oleh, AKSI[aksi], `${barang.length} barang (${h.dibuang} permanen, ${h.diarsip} diarsip): ${daftarKode}`);
    return { jumlah: barang.length, ...h };
  }
  const ubah = db.prepare(`UPDATE barang SET aktif = ${aksi === 'aktifkan' ? 1 : 0} WHERE id = ?`);
  for (const b of barang) await ubah.run(b.id);
  await riwayat.catat(db, oleh, AKSI[aksi], `${barang.length} barang: ${daftarKode}`);
  return { jumlah: barang.length };
}

/**
 * Daftarkan SKU dari daftar tunggu memakai data Desty yang tersimpan. Bundle ikut mendaftarkan isinya yang belum ada.
 * Tiap SKU berdiri sendiri: yang gagal dilaporkan, yang lain tetap. Foto dikembalikan sebagai susulan untuk diunduh rutenya.
 * @returns {{ dibuat: string[], ditolak: {sku: string, alasan: string}[], foto: {id: number, baris: number, susulan: {foto: string}}[] }}
 */
async function ambilDariDesty(db, skus, idP, oleh = '') {
  const p = idP || await perusahaan.utama(db);
  const daftar = (Array.isArray(skus) ? skus : []).slice(0, 500).map(rapikanSku);
  return stok.denganKunciBarang(db, await idBarangLama(db, daftar, p), async () => ambilDariDestyTerkunci(db, daftar, p, oleh));
}

async function ambilDariDestyTerkunci(db, daftar, p, oleh) {
  const hasil = { dibuat: [], ditolak: [], foto: [] };
  for (const sku of daftar) {
    const r = await db.prepare('SELECT data FROM sku_tunggu WHERE sku = ? AND perusahaan_id IS NOT DISTINCT FROM ?').get(sku, p);
    if (!r) { hasil.ditolak.push({ sku, alasan: 'Tidak ada data Desty, daftarkan manual.' }); continue; }
    const d = JSON.parse(r.data);
    try {
      await titikSimpan(db, 'ambil_desty', async () => {
        const tambah = async (isian) => {
          const h = await simpanBarang(db, isian, { perusahaan: p, oleh });
          if (isian.foto && !(await stok.ambilBarang(db, h.id)).foto) hasil.foto.push({ id: h.id, baris: hasil.foto.length + 1, susulan: { foto: isian.foto } });
          return h;
        };
        if (d.bundle) {
          if (!d.isi || !d.isi.length) throw new Error('Data isi bundle dari Desty kosong, daftarkan manual.');
          for (const c of d.isi) if (!await stok.cariBarang(db, c.kode, p)) await tambah({ kode: c.kode, nama: c.nama });
        }
        const h = await tambah({ kode: sku, nama: d.nama, harga_jual: d.harga || '', satuan: d.satuan, foto: d.foto });
        if (d.bundle) await produk.simpanRincian(db, h.id, { jenis: 'bundle', isi: d.isi.map((c) => ({ kode: c.kode, jumlah: c.jumlah })) });
        await db.prepare('DELETE FROM sku_tunggu WHERE sku = ? AND perusahaan_id IS NOT DISTINCT FROM ?').run(sku, p);
      });
      hasil.dibuat.push(sku);
    } catch (e) {
      const tetap = [];
      for (const f of hasil.foto) if (await db.prepare('SELECT 1 AS x FROM barang WHERE id = ?').get(f.id)) tetap.push(f);
      hasil.foto = tetap;
      hasil.ditolak.push({ sku, alasan: e.message });
    }
  }
  if (hasil.dibuat.length) await riwayat.catat(db, oleh, 'Daftarkan SKU dari Desty', hasil.dibuat.join(', '));
  return hasil;
}

/** Unduh foto dari kolom Link Foto untuk baris yang sudah tersimpan. Mengembalikan [{ baris, alasan }] yang gagal. */
async function unduhFotoSusulan(db, folder, rincian, ambilFoto = fetch) {
  const { unduhFoto } = require('./layanan-desty-produk'); // dimuat di sini: layanan Desty juga memakai modul ini
  const gagal = [];
  for (const r of rincian) {
    if (!r.susulan || !r.susulan.foto) continue;
    try {
      const buf = await unduhFoto(ambilFoto, r.susulan.foto);
      if (!buf) throw new Error('Foto tidak bisa diunduh dari alamat itu.');
      await fotoBarang.simpanFoto(db, folder, r.id, buf);
    } catch (e) { gagal.push({ baris: r.baris, alasan: e.message }); }
  }
  return gagal;
}

module.exports = { periksaUnik, aksiMassal, bersihkanBarangTerhapus, buangFoto, ambilDariDesty, idBarangLama, unduhFotoSusulan, periksaZipFoto, simpanZipFoto, rapikanSku, simpanBarang, simpanRincianSilang, simpanBundle };
