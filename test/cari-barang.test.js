const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const { dbUji } = require('./bantu'); // di tingkat atas: hook penutup pool di bantu harus terpasang di akar, bukan di dalam satu tes

const ctx = {};
vm.runInNewContext(fs.readFileSync('public/js/cari-barang.js', 'utf8'), ctx);

test('persis dari barcode', () => {
  assert.strictEqual(ctx.saringBarang([{ kode: 'Aulet Cream 40', barcode: '899001' }], ' 899001 ').persis.kode, 'Aulet Cream 40');
});

test('tidak peka huruf dan spasi', () => {
  const h = ctx.saringBarang([{ kode: 'Aulet Cream 40' }, { kode: 'Bellina 39' }], 'AULET  40');
  assert.strictEqual(h.saran.length, 1);
  assert.strictEqual(h.persis, null);
});

test('beberapa kata di kode dan nama', () => {
  assert.strictEqual(ctx.saringBarang([{ kode: 'Chx Merah 39', nama: 'DG001' }, { kode: 'Chx Biru 39', nama: 'DG002' }], 'merah dg001').saran.length, 1);
});

test('maks 50', () => {
  const daftar = Array.from({ length: 60 }, (_, i) => ({ kode: `A ${i}` }));
  assert.strictEqual(ctx.saringBarang(daftar, 'a').saran.length, 50);
});

test('stok pengirim transfer membawa barcode', async () => {
  const { dbUji } = require('./bantu');
  const master = require('../src/layanan-master-barang');
  const transfer = require('../src/layanan-transfer');
  const { db, idP } = await dbUji();
  await master.simpanBarang(db, { kode: 'A1', barcode: '899001', stok: 3 }, { perusahaan: idP });
  assert.strictEqual((await transfer.stokPerusahaan(db, idP))[0].barcode, '899001');
});

test('tampilan pilihan seperti kasir: nama tebal, kode · barcode di bawah', () => {
  assert.deepStrictEqual({ ...ctx.labelSaran({ kode: 'DG001', nama: 'Sepatu Aulet', barcode: '899' }) }, { judul: 'Sepatu Aulet', bawah: 'DG001 · 899' });
  assert.deepStrictEqual({ ...ctx.labelSaran({ kode: 'Budi', nama: '', barcode: '0812' }) }, { judul: 'Budi', bawah: '0812' }); // pelanggan
  assert.deepStrictEqual({ ...ctx.labelSaran({ kode: 'A1', nama: 'A1' }) }, { judul: 'A1', bawah: '' });
});

test('barang yang sama lagi = jumlah +1', () => {
  const kejadian = [];
  const isian = { value: '4', dispatchEvent: (e) => kejadian.push(e.type) };
  vm.runInNewContext('tambahSatu(isian)', Object.assign(ctx, { isian, Event: class { constructor(t) { this.type = t; } } }));
  assert.deepStrictEqual([isian.value, kejadian], ['5', ['input']]);
  isian.value = '';
  vm.runInNewContext('tambahSatu(isian)', ctx);
  assert.strictEqual(isian.value, '1');
});

test('cari barang tidak peka huruf', async () => {
  const master = require('../src/layanan-master-barang');
  const stok = require('../src/layanan-stok');
  const { db, idP } = await dbUji();
  await master.simpanBarang(db, { kode: 'ABC-1', nama: 'Kaos Merah' }, { perusahaan: idP });
  assert.ok((await stok.daftarStok(db, { cari: 'abc', perusahaan: idP })).baris.some((b) => b.kode === 'ABC-1'));
  assert.ok((await stok.daftarStok(db, { cari: 'kaos merah', perusahaan: idP })).baris.some((b) => b.kode === 'ABC-1'));
});

test('nama peran dan barcode unik tanpa peka huruf (bekas COLLATE NOCASE)', async () => {
  const peran = require('../src/layanan-peran');
  const master = require('../src/layanan-master-barang');
  const produk = require('../src/layanan-produk');
  const { db, idP } = await dbUji();
  const id = await peran.buatPeran(db, { nama: 'Gudang Pusat' });
  await assert.rejects(async () => await peran.buatPeran(db, { nama: 'GUDANG pusat' }), /sudah ada/);
  const lain = await peran.buatPeran(db, { nama: 'Kasir' });
  await assert.rejects(async () => await peran.ubahPeran(db, lain, { nama: 'gudang PUSAT' }), /sudah ada/);
  await peran.ubahPeran(db, id, { nama: 'gudang pusat' }); // dirinya sendiri boleh
  await master.simpanBarang(db, { kode: 'A1', barcode: 'BC-X' }, { perusahaan: idP });
  await master.simpanBarang(db, { kode: 'A2' }, { perusahaan: idP });
  const a2 = (await db.prepare("SELECT id FROM barang WHERE kode = 'A2'").get()).id;
  await assert.rejects(async () => await produk.simpanRincian(db, a2, { barcode: 'bc-x' }), /sudah dipakai/);
});
