const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');
const stok = require('../src/layanan-stok');

const JUDUL = ['Nama Barang (SKU)', 'Kode Item', 'Barcode', 'Stok', 'Harga Beli (HPP)', 'Kemasan'];
const simpan = (db, idP, baris, judul = JUDUL) => impor.proses(db, 'barang', fileExcel([judul, ...baris]), { simulasi: false, lingkup: idP }, 'uji');
const jumlahBarang = (db) => db.prepare('SELECT COUNT(*) AS n FROM barang').get().n;

test('normalisasi sku', () => {
  const { db, idP } = dbUji();
  simpan(db, idP, [['Chx Merah 39', '', '', '', '', '']]);
  const h = simpan(db, idP, [['chx  merah 39', 'DG001', '', '', '', '']]);
  assert.strictEqual(h.diperbarui, 1);
  assert.strictEqual(jumlahBarang(db), 1);
});

test('sel kosong tidak menimpa', () => {
  const { db, idP } = dbUji();
  simpan(db, idP, [['A1', 'Kode A', '', '', 85000, '']]);
  simpan(db, idP, [['A1', '', '', '', '', '']]);
  const b = stok.cariBarang(db, 'A1', idP);
  assert.strictEqual(b.modal, 85000);
  assert.strictEqual(b.nama, 'Kode A');
});

test('stok lama baru', () => {
  const { db, idP } = dbUji();
  simpan(db, idP, [['A1', '', '', 3, '', '']]);
  const h = impor.proses(db, 'barang', fileExcel([JUDUL, ['A1', '', '', 10, '', '']]), { simulasi: true, lingkup: idP }, 'uji');
  assert.deepStrictEqual(h.rincian[0].ubah.find((u) => u.kolom === 'Stok'), { kolom: 'Stok', lama: 3, baru: 10 });
  assert.strictEqual(stok.ambilBarang(db, stok.cariBarang(db, 'A1', idP).id).stok, 3);
});

test('barcode bentrok dilewati', () => {
  const { db, idP } = dbUji();
  const h = simpan(db, idP, [['A1', '', '111', '', '', ''], ['B1', '', '111', '', '', ''], ['C1', '', '', '', '', '']]);
  assert.strictEqual(h.baru, 2);
  assert.strictEqual(h.galat[0].baris, 3);
  assert.strictEqual(stok.cariBarang(db, 'B1', idP), null);
});

test('sku ganda di file', () => {
  const { db, idP } = dbUji();
  const h = simpan(db, idP, [['A1', '', '', '', '', ''], ['a1', '', '', '', '', '']]);
  assert.strictEqual(h.baru, 1);
  assert.match(h.galat[0].pesan, /SKU ganda di file, baris 2/);
});

test('alias judul lama', () => {
  const { db, idP } = dbUji();
  const h = simpan(db, idP, [['A1', 'Nama A', 7]], ['Kode', 'Nama', 'Stok']);
  assert.strictEqual(h.baru, 1);
  const b = stok.cariBarang(db, 'A1', idP);
  assert.strictEqual(b.nama, 'Nama A');
  assert.strictEqual(stok.ambilBarang(db, b.id).stok, 7);
});

test('kemasan menunjuk baris berikut', () => {
  const { db, idP } = dbUji();
  const h = simpan(db, idP, [['A1', '', '', '', '', 'Dus A'], ['Dus A', '', '', '', '', '']]);
  assert.strictEqual(h.dilewati, 0);
  assert.strictEqual(stok.cariBarang(db, 'A1', idP).kemasan_id, stok.cariBarang(db, 'Dus A', idP).id);
});

test('kemasan tak dikenal', () => {
  const { db, idP } = dbUji();
  const h = simpan(db, idP, [['A1', '', '', '', '', 'Dus X']]);
  assert.match(h.galat[0].pesan, /^Rincian tidak disimpan: /);
});

test('hidup lagi', () => {
  const { db, idP } = dbUji();
  simpan(db, idP, [['A1', '', '', '', '', '']]);
  db.prepare("UPDATE barang SET aktif = 0, dihapus_pada = '2026-12-01', dihapus_oleh = 'x'").run();
  const h = simpan(db, idP, [['A1', '', '', '', '', '']]);
  assert.strictEqual(h.baru, 1);
  const b = stok.cariBarang(db, 'A1', idP);
  assert.strictEqual(b.dihapus_pada, null);
  assert.strictEqual(b.aktif, 1);
});

test('bundle dari beberapa baris', () => {
  const { db, idP } = dbUji();
  simpan(db, idP, [['A1', '', '', '', '', ''], ['B1', '', '', '', '', '']]);
  const h = impor.proses(db, 'bundle', fileExcel([['SKU Bundle', 'Nama Bundle', 'Harga Jual', 'Kode Isi', 'Jumlah Isi'],
    ['Paket AB', 'Paket', 100000, 'A1', 1], ['Paket AB', '', '', 'B1', 2], ['Paket X', '', '', 'Tidak Ada', 1]]), { simulasi: false, lingkup: idP }, 'uji');
  assert.strictEqual(h.baru, 1);
  assert.strictEqual(h.dilewati, 1);
  assert.strictEqual(stok.cariBarang(db, 'Paket AB', idP).jenis, 'bundle');
  assert.strictEqual(stok.cariBarang(db, 'Paket X', idP), null);
});
