// Master barang: satu jalur simpan untuk impor Excel (barang & bundle), pendaftaran SKU dari daftar tunggu, dan form barang.
//   SKU = kolom `kode` (tampil sebagai "Nama Barang (SKU)"), `nama` = Kode Item.
//   Sel kosong tidak pernah menimpa isian yang sudah ada.
const stok = require('./layanan-stok');
const produk = require('./layanan-produk');
const perusahaan = require('./layanan-perusahaan');
const riwayat = require('./riwayat');
const { teks, angka } = require('./baca-file');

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
  if (kode.includes('+')) throw new Error('SKU tidak boleh memakai tanda + (itu pemisah SKU gabungan di marketplace).');
  if (kode.length > 80) throw new Error('SKU maksimal 80 karakter.');
  const p = idP || perusahaan.utama(db);
  const lama = stok.cariBarang(db, kode, p);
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
  return { id, status, ubah: perubahan };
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

module.exports = { rapikanSku, simpanBarang, simpanRincianSilang, simpanBundle };
