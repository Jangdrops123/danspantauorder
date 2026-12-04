// Master barang: satu jalur simpan untuk impor Excel (barang & bundle), pendaftaran SKU dari daftar tunggu, dan form barang.
//   SKU = kolom `kode` (tampil sebagai "Nama Barang (SKU)"), `nama` = Kode Item.
//   Sel kosong tidak pernah menimpa isian yang sudah ada.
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
 * Barang yang dihapus (lunak) dengan SKU yang sama dihidupkan lagi.
 */
function simpanBarang(db, isian, { perusahaan: idP, oleh = '' } = {}) {
  const kode = rapikanSku(isian.kode);
  if (!kode) throw new Error('Nama Barang (SKU) wajib diisi.');
  const link = teks(isian.foto_link);
  if (link && !/^https:\/\/[^\s]+$/i.test(link)) throw new Error('Link Foto harus alamat yang diawali https://');
  if (kode.includes('+')) throw new Error('SKU tidak boleh memakai tanda + (itu pemisah SKU gabungan di marketplace).');
  if (kode.length > 80) throw new Error('SKU maksimal 80 karakter.');
  if (teks(isian.jenis).toLowerCase() === 'bundle' && ada(isian.stok)) throw new Error('Bundle tidak punya stok sendiri; kosongkan kolom Stok.');
  const p = idP || perusahaan.utama(db);
  // Termasuk barang yang sudah dihapus (lunak): SKU-nya didaftarkan lagi dengan menghidupkan baris lama.
  const lama = db.prepare('SELECT * FROM barang WHERE kode = ? AND perusahaan_id IS ?').get(kode, p) || null;
  const status = lama && !lama.dihapus_pada ? 'diperbarui' : 'baru';
  const id = lama ? lama.id : stok.pastikanBarang(db, kode, p);
  const sebelum = lama ? stok.ambilBarang(db, id) : {};
  if (lama && lama.dihapus_pada) {
    db.prepare('UPDATE barang SET aktif = 1, dihapus_pada = NULL, dihapus_oleh = NULL WHERE id = ?').run(id);
    riwayat.catat(db, oleh, 'Barang dihidupkan lagi', `${kode} (didaftarkan ulang)`);
  }

  const ubah = {};
  if (ada(isian.nama)) ubah.nama = teks(isian.nama);
  else if (!lama) ubah.nama = kode;
  if (ada(isian.modal)) ubah.modal = angkaSah(isian.modal, 'HPP');
  if (ada(isian.min)) ubah.stok_min = Math.round(angkaSah(isian.min, 'Stok minimum'));
  if (Object.keys(ubah).length) stok.ubahBarang(db, id, ubah);

  const rincian = {};
  for (const k of ['barcode', 'satuan', 'kategori']) if (ada(isian[k])) rincian[k] = teks(isian[k]);
  if (ada(isian.harga_jual)) rincian.harga_jual = angkaSah(isian.harga_jual, 'Harga jual');
  if (Object.keys(rincian).length) produk.simpanRincian(db, id, rincian);

  if (ada(isian.stok)) {
    if (stok.ambilBarang(db, id).jenis === 'bundle') throw new Error('Bundle tidak punya stok sendiri; kosongkan kolom Stok.');
    stok.stokOpname(db, id, { stok: Math.round(angkaSah(isian.stok, 'Stok')), catatan: 'Dari file upload' }, oleh);
  }

  const sesudah = stok.ambilBarang(db, id);
  const perubahan = status === 'baru' ? [] : PANTAU
    .filter(([k]) => (sebelum[k] ?? null) !== (sesudah[k] ?? null))
    .map(([k, label]) => ({ kolom: label, lama: sebelum[k] ?? null, baru: sesudah[k] ?? null }));
  // Foto dari link diunduh SETELAH transaksi selesai (oleh rutenya), bukan di sini.
  return { id, status, ubah: perubahan, ...(link ? { susulan: { foto: link } } : {}) };
}

/** Rincian yang menunjuk barang lain (jenis, dus, isi bundle). Dijalankan setelah semua barang di file terdaftar. */
function simpanRincianSilang(db, isian, { perusahaan: idP } = {}) {
  const b = stok.cariBarang(db, rapikanSku(isian.kode), idP || perusahaan.utama(db));
  if (!b) return;
  const r = {};
  if (ada(isian.jenis)) r.jenis = teks(isian.jenis);
  if (ada(isian.kemasan)) r.kemasan = teks(isian.kemasan);
  if (ada(isian.isi)) r.isi = teks(isian.isi);
  if (Object.keys(r).length) produk.simpanRincian(db, b.id, r);
}

/**
 * Simpan satu bundle (sudah dikelompokkan dari beberapa baris file): { sku, nama, harga_jual, isi:[{kode,jumlah}] }.
 * Isi bundle harus barang yang sudah terdaftar.
 */
function simpanBundle(db, k, { perusahaan: idP, oleh = '' } = {}) {
  const hasil = simpanBarang(db, { kode: k.sku, nama: k.nama, harga_jual: k.harga_jual }, { perusahaan: idP, oleh });
  produk.simpanRincian(db, hasil.id, { jenis: 'bundle', isi: k.isi });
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
function periksaZipFoto(db, buffer, idP) {
  const p = idP || perusahaan.utama(db);
  const rincian = bacaZip(buffer).map(({ nama, buf }) => {
    const b = stok.cariBarang(db, rapikanSku(nama.replace(/\.[^.]*$/, '')), p);
    const sku = b && !b.dihapus_pada ? b.kode : '';
    const status = !jenisGambar(buf) ? 'bukan_gambar' : sku ? 'cocok' : 'sku_tak_dikenal';
    return { nama, sku, status };
  });
  if (!rincian.length) throw new Error('ZIP ini tidak berisi file.');
  return { rincian };
}

/** Pasang foto dari ZIP ke barang yang SKU-nya cocok; foto lama diganti. */
function simpanZipFoto(db, folder, buffer, idP, oleh = '') {
  const p = idP || perusahaan.utama(db);
  let tersimpan = 0; let dilewati = 0;
  for (const { nama, buf } of bacaZip(buffer)) {
    const b = stok.cariBarang(db, rapikanSku(nama.replace(/\.[^.]*$/, '')), p);
    if (!b || b.dihapus_pada || !jenisGambar(buf)) { dilewati++; continue; }
    try { fotoBarang.simpanFoto(db, folder, b.id, buf); tersimpan++; } catch (e) { dilewati++; }
  }
  riwayat.catat(db, oleh, 'Upload foto barang (ZIP)', `${tersimpan} foto dipasang, ${dilewati} dilewati`);
  return { tersimpan, dilewati };
}

/**
 * Barang baru (form / duplikasi): SKU, Kode Item (bila diisi dan beda dari SKU), dan Barcode (bila diisi)
 * tidak boleh sama dengan barang lain di perusahaan yang sama yang belum dihapus.
 */
function periksaUnik(db, { kode, nama, barcode }, idP, kecualiId = 0) {
  const p = idP || perusahaan.utama(db);
  const cari = (kolom, nilai) => db.prepare(`SELECT kode FROM barang WHERE ${kolom} = ? COLLATE NOCASE AND perusahaan_id IS ? AND id <> ? AND dihapus_pada IS NULL`).get(nilai, p, kecualiId);
  const k = rapikanSku(kode);
  const n = teks(nama);
  const bc = teks(barcode);
  let x;
  if (k && (x = cari('kode', k))) throw new Error(`SKU "${k}" sudah dipakai barang lain.`);
  if (n && n.toLowerCase() !== k.toLowerCase() && (x = cari('nama', n))) throw new Error(`Kode Item "${n}" sudah dipakai ${x.kode}.`);
  if (bc && (x = cari('barcode', bc))) throw new Error(`Barcode "${bc}" sudah dipakai ${x.kode}.`);
}

const AKSI = { aktifkan: 'Aktifkan barang', nonaktifkan: 'Nonaktifkan barang', hapus: 'Hapus barang' };

/** Alasan satu barang tidak boleh dihapus, atau '' kalau boleh. */
function alasanTidakBolehHapus(db, b) {
  if (b.stok !== 0) return `stoknya masih ${b.stok} (nolkan dulu lewat Stok Opname)`;
  // Dokumen yang belum selesai akan menulis stok / HPP ke barang ini saat diposting.
  const DOKUMEN = [
    ['Barang Masuk', "SELECT 1 AS x FROM terima_item i JOIN terima t ON t.id = i.terima_id WHERE i.barang_id = ? AND t.status = 'draf' LIMIT 1"],
    ['Purchase Order', "SELECT 1 AS x FROM po_item i JOIN po t ON t.id = i.po_id WHERE i.barang_id = ? AND t.status IN ('draf', 'dipesan', 'sebagian') LIMIT 1"],
    ['Pengajuan', "SELECT 1 AS x FROM pengajuan_item i JOIN pengajuan t ON t.id = i.pengajuan_id WHERE i.barang_id = ? AND t.status IN ('diajukan', 'disetujui') LIMIT 1"],
    ['Retur ke Pemasok', "SELECT 1 AS x FROM retur_beli_item i JOIN retur_beli t ON t.id = i.retur_id WHERE i.barang_id = ? AND t.status = 'draf' LIMIT 1"],
  ];
  for (const [nama, sql] of DOKUMEN) if (db.prepare(sql).get(b.id)) return `masih ada di dokumen yang belum selesai (${nama})`;
  if (db.prepare('SELECT 1 AS x FROM bundle_isi WHERE barang_id = ? LIMIT 1').get(b.id)) return 'menjadi isi bundle lain';
  if (db.prepare('SELECT 1 AS x FROM barang WHERE kemasan_id = ? AND dihapus_pada IS NULL LIMIT 1').get(b.id)) return 'dipakai sebagai dus barang lain';
  for (const o of db.prepare("SELECT id FROM orders WHERE status = 'masuk'").all()) {
    if (stok.kebutuhanOrder(db, o.id).has(b.id)) return 'dibutuhkan pesanan yang belum diambil';
  }
  return '';
}

/**
 * Aksi massal Admin: aktifkan / nonaktifkan / hapus (lunak). Semua id harus barang milik perusahaan `idP`
 * (idP = 0: perusahaan mana saja) yang belum dihapus; satu saja yang tidak sah membatalkan seluruh aksi.
 */
function aksiMassal(db, ids, aksi, idP, oleh = '') {
  if (!Object.hasOwn(AKSI, aksi)) throw new Error('Aksi tidak dikenal.');
  const daftar = [...new Set((Array.isArray(ids) ? ids : []).map((i) => parseInt(i, 10)))];
  if (!daftar.length || daftar.length > 5000) throw new Error('Pilih barangnya dulu.');
  const lingkup = parseInt(idP, 10) || 0;
  const barang = daftar.map((id) => {
    const b = db.prepare('SELECT id, kode, perusahaan_id, dihapus_pada FROM barang WHERE id = ?').get(id || 0);
    if (!b || b.dihapus_pada || (lingkup && b.perusahaan_id !== lingkup)) throw new Error('Ada barang yang tidak ditemukan atau bukan milik perusahaan yang sedang dibuka. Muat ulang halaman.');
    return stok.ambilBarang(db, b.id);
  });
  if (aksi === 'hapus') {
    const ditolak = barang.map((b) => [b.kode, alasanTidakBolehHapus(db, b)]).filter(([, a]) => a);
    if (ditolak.length) throw new Error(`Tidak ada yang dihapus. ${ditolak.slice(0, 10).map(([k, a]) => `${k}: ${a}`).join('; ')}${ditolak.length > 10 ? `; dan ${ditolak.length - 10} lainnya` : ''}.`);
  }
  const kini = require('./waktu').sekarang();
  const ubah = {
    aktifkan: db.prepare('UPDATE barang SET aktif = 1 WHERE id = ?'),
    nonaktifkan: db.prepare('UPDATE barang SET aktif = 0 WHERE id = ?'),
    hapus: db.prepare('UPDATE barang SET aktif = 0, dihapus_pada = ?, dihapus_oleh = ? WHERE id = ?'),
  }[aksi];
  for (const b of barang) { if (aksi === 'hapus') ubah.run(kini, oleh, b.id); else ubah.run(b.id); }
  riwayat.catat(db, oleh, AKSI[aksi], `${barang.length} barang: ${barang.slice(0, 20).map((b) => b.kode).join(', ')}${barang.length > 20 ? ', …' : ''}`);
  return { jumlah: barang.length };
}

/**
 * Daftarkan SKU dari daftar tunggu memakai data Desty yang tersimpan. Bundle ikut mendaftarkan isinya yang belum ada.
 * Tiap SKU berdiri sendiri: yang gagal dilaporkan, yang lain tetap. Foto dikembalikan sebagai susulan untuk diunduh rutenya.
 * @returns {{ dibuat: string[], ditolak: {sku: string, alasan: string}[], foto: {id: number, baris: number, susulan: {foto: string}}[] }}
 */
function ambilDariDesty(db, skus, idP, oleh = '') {
  const p = idP || perusahaan.utama(db);
  const hasil = { dibuat: [], ditolak: [], foto: [] };
  for (const mentah of (Array.isArray(skus) ? skus : []).slice(0, 500)) {
    const sku = rapikanSku(mentah);
    const r = db.prepare('SELECT data FROM sku_tunggu WHERE sku = ? AND perusahaan_id IS ?').get(sku, p);
    if (!r) { hasil.ditolak.push({ sku, alasan: 'Tidak ada data Desty, daftarkan manual.' }); continue; }
    const d = JSON.parse(r.data);
    db.exec('SAVEPOINT ambil_desty');
    try {
      const tambah = (isian) => {
        const h = simpanBarang(db, isian, { perusahaan: p, oleh });
        if (isian.foto && !stok.ambilBarang(db, h.id).foto) hasil.foto.push({ id: h.id, baris: hasil.foto.length + 1, susulan: { foto: isian.foto } });
        return h;
      };
      if (d.bundle) {
        if (!d.isi || !d.isi.length) throw new Error('Data isi bundle dari Desty kosong, daftarkan manual.');
        for (const c of d.isi) if (!stok.cariBarang(db, c.kode, p)) tambah({ kode: c.kode, nama: c.nama });
      }
      const h = tambah({ kode: sku, nama: d.nama, harga_jual: d.harga || '', satuan: d.satuan, foto: d.foto });
      if (d.bundle) produk.simpanRincian(db, h.id, { jenis: 'bundle', isi: d.isi.map((c) => ({ kode: c.kode, jumlah: c.jumlah })) });
      db.prepare('DELETE FROM sku_tunggu WHERE sku = ? AND perusahaan_id IS ?').run(sku, p);
      db.exec('RELEASE ambil_desty');
      hasil.dibuat.push(sku);
    } catch (e) {
      db.exec('ROLLBACK TO ambil_desty'); db.exec('RELEASE ambil_desty');
      hasil.foto = hasil.foto.filter((f) => db.prepare('SELECT 1 AS x FROM barang WHERE id = ?').get(f.id));
      hasil.ditolak.push({ sku, alasan: e.message });
    }
  }
  if (hasil.dibuat.length) riwayat.catat(db, oleh, 'Daftarkan SKU dari Desty', hasil.dibuat.join(', '));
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
      fotoBarang.simpanFoto(db, folder, r.id, buf);
    } catch (e) { gagal.push({ baris: r.baris, alasan: e.message }); }
  }
  return gagal;
}

module.exports = { periksaUnik, aksiMassal, ambilDariDesty, unduhFotoSusulan, periksaZipFoto, simpanZipFoto, rapikanSku, simpanBarang, simpanRincianSilang, simpanBundle };
