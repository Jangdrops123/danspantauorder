const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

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

test('stok pengirim transfer membawa barcode', () => {
  const { dbUji } = require('./bantu');
  const master = require('../src/layanan-master-barang');
  const transfer = require('../src/layanan-transfer');
  const { db, idP } = dbUji();
  master.simpanBarang(db, { kode: 'A1', barcode: '899001', stok: 3 }, { perusahaan: idP });
  assert.strictEqual(transfer.stokPerusahaan(db, idP)[0].barcode, '899001');
});
