const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = {};
vm.runInNewContext(fs.readFileSync('public/js/gudang-bersama.js', 'utf8'), ctx);

test('skala gambar normal tetap 2', async () => {
  assert.strictEqual(ctx.skalaGambar(900, 1000), 2);
});

test('faktur panjang diperkecil di bawah batas kanvas', async () => {
  const s = ctx.skalaGambar(900, 20000); // ±500 baris barang
  assert.ok(s > 0 && s < 2);
  assert.ok(20000 * s <= 16000);
  assert.ok(900 * s * 20000 * s <= 16e6);
});

test('faktur terlalu panjang ditolak', async () => {
  assert.strictEqual(ctx.skalaGambar(900, 200000), 0);
});
