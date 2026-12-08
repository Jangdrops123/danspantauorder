const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const { bacaHalaman, adaHalaman } = require('../src/halaman');

const simpan = new Map();
const ctx = { localStorage: { getItem: (k) => (simpan.has(k) ? simpan.get(k) : null), setItem: (k, v) => simpan.set(k, String(v)) } };
vm.runInNewContext(fs.readFileSync('public/js/paginasi.js', 'utf8'), ctx);

test('bacaHalaman menjepit', () => {
  assert.deepStrictEqual(bacaHalaman({}), { halaman: 1, perHalaman: 50 });
  assert.deepStrictEqual(bacaHalaman({ halaman: '3', perHalaman: '20' }), { halaman: 3, perHalaman: 20 });
  for (const x of ['0', '-5', 'abc']) assert.strictEqual(bacaHalaman({ perHalaman: x }).perHalaman, 50);
  assert.strictEqual(bacaHalaman({ perHalaman: '99999' }).perHalaman, 500);
  assert.strictEqual(bacaHalaman({ halaman: '-2' }).halaman, 1);
  assert.strictEqual(adaHalaman({}), false);
  assert.strictEqual(adaHalaman({ halaman: '1' }), true);
});

test('potongHalaman dan perHalaman tersimpan', () => {
  const r = ctx.potongHalaman([1, 2, 3, 4, 5], 9, 2);
  assert.deepStrictEqual([[...r.baris], r.total, r.halaman, r.jumlahHalaman], [[5], 5, 3, 3]);
  assert.strictEqual(ctx.potongHalaman([], 1, 50).jumlahHalaman, 1);
  assert.strictEqual(ctx.simpanPerHalaman('x', 0), 50);
  assert.strictEqual(ctx.perHalamanTersimpan('x'), 50);
  assert.strictEqual(ctx.simpanPerHalaman('x', 25), 25);
  assert.strictEqual(ctx.perHalamanTersimpan('x'), 25);
  assert.strictEqual(ctx.simpanPerHalaman('x', 9999), 500);
  assert.strictEqual(ctx.perHalamanTersimpan('belum-ada'), 50);
});

test('potongLayar mengingat halaman, kembali ke 1 bila jumlah baris berubah', () => {
  ctx.document = { getElementById: () => null };
  ctx.simpanPerHalaman('uji', 2);
  const data = [1, 2, 3, 4, 5];
  assert.deepStrictEqual([...ctx.potongLayar('uji', data, () => {}).baris], [1, 2]);
  ctx.keadaanLayar.uji.halaman = 3;
  assert.deepStrictEqual([...ctx.potongLayar('uji', [...data], () => {}).baris], [5]); // jumlah sama: tetap halaman 3
  assert.deepStrictEqual([...ctx.potongLayar('uji', [1, 2, 3], () => {}).baris], [1, 2]); // jumlah berubah: halaman 1
});
