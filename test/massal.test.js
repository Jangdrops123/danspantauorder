const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');
const produk = require('../src/layanan-produk');
const master = require('../src/layanan-master-barang');

const buat = async (db, idP, kode, isian = {}) => (await master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP })).id;

test('id asing ditolak', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  const idLain = Number((await db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Lain', '2026-12-04')").run()).lastInsertRowid);
  const b = await buat(db, idLain, 'B1');
  await assert.rejects(async () => await master.aksiMassal(db, [a, b], 'nonaktifkan', idP, 'uji'), /bukan milik/);
  await assert.rejects(async () => await master.aksiMassal(db, [a, 999], 'nonaktifkan', idP, 'uji'), /bukan milik/);
  assert.strictEqual((await stok.ambilBarang(db, a)).aktif, 1);
});

test('hapus stok tidak nol ditolak', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1', { stok: 2 });
  const b = await buat(db, idP, 'B1');
  await assert.rejects(async () => await master.aksiMassal(db, [a, b], 'hapus', idP, 'uji'), /A1: stoknya masih 2/);
  assert.strictEqual((await stok.ambilBarang(db, b)).dihapus_pada, null);
});

test('hapus isi bundle ditolak', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  const p = await buat(db, idP, 'Paket');
  await produk.simpanRincian(db, p, { jenis: 'bundle', isi: 'A1 x2' });
  await assert.rejects(async () => await master.aksiMassal(db, [a], 'hapus', idP, 'uji'), /isi bundle/);
});

test('hapus lalu tidak tampil', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  assert.deepStrictEqual(await master.aksiMassal(db, [a], 'hapus', idP, 'uji'), { jumlah: 1 });
  assert.strictEqual((await stok.daftarStok(db, { perusahaan: idP })).baris.length, 0);
  await assert.rejects(async () => await stok.pastikanBarang(db, 'A1', idP), /sudah dihapus/);
});

test('duplikasi nama kembar ditolak', async () => {
  const { db, idP } = await dbUji();
  await buat(db, idP, 'A1', { nama: 'DG001', barcode: '111' });
  await assert.rejects(async () => await master.periksaUnik(db, { kode: 'A2', nama: 'dg001' }, idP), /Kode Item "dg001" sudah dipakai A1/);
  await assert.rejects(async () => await master.periksaUnik(db, { kode: 'A2', barcode: '111' }, idP), /Barcode "111" sudah dipakai A1/);
  await assert.rejects(async () => await master.periksaUnik(db, { kode: 'a1' }, idP), /SKU "a1" sudah dipakai/);
  await master.periksaUnik(db, { kode: 'A2', nama: 'DG002', barcode: '222' }, idP);
});

test('nonaktifkan massal', async () => {
  const { db, idP } = await dbUji();
  const ids = [await buat(db, idP, 'A1'), await buat(db, idP, 'B1')];
  const sebelum = (await db.prepare('SELECT COUNT(*) AS n FROM riwayat').get()).n;
  await master.aksiMassal(db, ids, 'nonaktifkan', idP, 'uji');
  const aktif = [];
  for (const i of ids) aktif.push((await stok.ambilBarang(db, i)).aktif);
  assert.deepStrictEqual(aktif, [0, 0]);
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM riwayat').get()).n - sebelum, 1);
});
