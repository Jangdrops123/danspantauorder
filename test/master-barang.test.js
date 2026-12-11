const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');
const stok = require('../src/layanan-stok');

const JUDUL = ['Nama Barang (SKU)', 'Kode Item', 'Barcode', 'Stok', 'Harga Beli (HPP)', 'Kemasan'];
const simpan = async (db, idP, baris, judul = JUDUL) => await impor.proses(db, 'barang', fileExcel([judul, ...baris]), { simulasi: false, lingkup: idP }, 'uji');
const jumlahBarang = async (db) => (await db.prepare('SELECT COUNT(*) AS n FROM barang').get()).n;

test('normalisasi sku', async () => {
  const { db, idP } = await dbUji();
  await simpan(db, idP, [['Chx Merah 39', '', '', '', '', '']]);
  const h = await simpan(db, idP, [['chx  merah 39', 'DG001', '', '', '', '']]);
  assert.strictEqual(h.diperbarui, 1);
  assert.strictEqual(await jumlahBarang(db), 1);
});

test('sel kosong tidak menimpa', async () => {
  const { db, idP } = await dbUji();
  await simpan(db, idP, [['A1', 'Kode A', '', '', 85000, '']]);
  await simpan(db, idP, [['A1', '', '', '', '', '']]);
  const b = await stok.cariBarang(db, 'A1', idP);
  assert.strictEqual(b.modal, 85000);
  assert.strictEqual(b.nama, 'Kode A');
});

test('stok lama baru', async () => {
  const { db, idP } = await dbUji();
  await simpan(db, idP, [['A1', '', '', 3, '', '']]);
  const h = await impor.proses(db, 'barang', fileExcel([JUDUL, ['A1', '', '', 10, '', '']]), { simulasi: true, lingkup: idP }, 'uji');
  assert.deepStrictEqual(h.rincian[0].ubah.find((u) => u.kolom === 'Stok'), { kolom: 'Stok', lama: 3, baru: 10 });
  assert.strictEqual((await stok.ambilBarang(db, (await stok.cariBarang(db, 'A1', idP)).id)).stok, 3);
});

test('barcode bentrok dilewati', async () => {
  const { db, idP } = await dbUji();
  const h = await simpan(db, idP, [['A1', '', '111', '', '', ''], ['B1', '', '111', '', '', ''], ['C1', '', '', '', '', '']]);
  assert.strictEqual(h.baru, 2);
  assert.strictEqual(h.galat[0].baris, 3);
  assert.strictEqual(await stok.cariBarang(db, 'B1', idP), null);
});

test('sku ganda di file', async () => {
  const { db, idP } = await dbUji();
  const h = await simpan(db, idP, [['A1', '', '', '', '', ''], ['a1', '', '', '', '', '']]);
  assert.strictEqual(h.baru, 1);
  assert.match(h.galat[0].pesan, /SKU ganda di file, baris 2/);
});

test('alias judul lama', async () => {
  const { db, idP } = await dbUji();
  const h = await simpan(db, idP, [['A1', 'Nama A', 7]], ['Kode', 'Nama', 'Stok']);
  assert.strictEqual(h.baru, 1);
  const b = await stok.cariBarang(db, 'A1', idP);
  assert.strictEqual(b.nama, 'Nama A');
  assert.strictEqual((await stok.ambilBarang(db, b.id)).stok, 7);
});

test('kemasan menunjuk baris berikut', async () => {
  const { db, idP } = await dbUji();
  const h = await simpan(db, idP, [['A1', '', '', '', '', 'Dus A'], ['Dus A', '', '', '', '', '']]);
  assert.strictEqual(h.dilewati, 0);
  assert.strictEqual((await stok.cariBarang(db, 'A1', idP)).kemasan_id, (await stok.cariBarang(db, 'Dus A', idP)).id);
});

test('kemasan tak dikenal', async () => {
  const { db, idP } = await dbUji();
  const h = await simpan(db, idP, [['A1', '', '', '', '', 'Dus X']]);
  assert.match(h.galat[0].pesan, /^Rincian tidak disimpan: /);
});

test('SKU barang yang dihapus cara lama bisa didaftarkan lagi sesudah pembersihan', async () => {
  const { db, idP } = await dbUji();
  await simpan(db, idP, [['A1', '', '', '', '', '']]);
  const lama = (await stok.cariBarang(db, 'A1', idP)).id;
  await db.prepare("UPDATE barang SET aktif = 0, dihapus_pada = '2026-12-01', dihapus_oleh = 'x'").run();
  await require('../src/layanan-master-barang').bersihkanBarangTerhapus(db, require('node:os').tmpdir());
  const h = await simpan(db, idP, [['A1', '', '', '', '', '']]);
  assert.strictEqual(h.baru, 1);
  const b = await stok.cariBarang(db, 'A1', idP);
  assert.notStrictEqual(b.id, lama);
  assert.strictEqual(b.dihapus_pada, null);
  assert.strictEqual(b.aktif, 1);
});

test('bundle dari beberapa baris', async () => {
  const { db, idP } = await dbUji();
  await simpan(db, idP, [['A1', '', '', '', '', ''], ['B1', '', '', '', '', '']]);
  const h = await impor.proses(db, 'bundle', fileExcel([['SKU Bundle', 'Nama Bundle', 'Harga Jual', 'Kode Isi', 'Jumlah Isi'],
    ['Paket AB', 'Paket', 100000, 'A1', 1], ['Paket AB', '', '', 'B1', 2], ['Paket X', '', '', 'Tidak Ada', 1]]), { simulasi: false, lingkup: idP }, 'uji');
  assert.strictEqual(h.baru, 1);
  assert.strictEqual(h.dilewati, 1);
  assert.strictEqual((await stok.cariBarang(db, 'Paket AB', idP)).jenis, 'bundle');
  assert.strictEqual(await stok.cariBarang(db, 'Paket X', idP), null);
});
