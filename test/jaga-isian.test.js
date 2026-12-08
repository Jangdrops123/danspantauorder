const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('jagaIsian: tanya hanya bila ada isian, lepas saat pindah halaman', () => {
  let tanya = 0;
  let jawab = true;
  const ctx = { confirm: () => { tanya++; return jawab; }, addEventListener: () => {} };
  vm.runInNewContext(fs.readFileSync('public/js/jaga-isian.js', 'utf8'), ctx);
  ctx.jagaIsian(() => false); assert.strictEqual(ctx.bolehTinggalkan(), true); assert.strictEqual(tanya, 0);
  ctx.jagaIsian(() => true); jawab = false; assert.strictEqual(ctx.bolehTinggalkan(), false); assert.strictEqual(tanya, 1);
  ctx.lepasJagaan(); assert.strictEqual(ctx.bolehTinggalkan(), true);
});

test('jagaForm: kotor setelah input, bersih setelah disimpan', () => {
  const ctx = { confirm: () => false, addEventListener: () => {} };
  vm.runInNewContext(fs.readFileSync('public/js/jaga-isian.js', 'utf8'), ctx);
  const dengar = {};
  const form = { isConnected: true, addEventListener: (j, f) => { dengar[j] = f; } };
  const disimpan = ctx.jagaForm(form);
  assert.strictEqual(ctx.bolehTinggalkan(), true);
  dengar.input();
  assert.strictEqual(ctx.bolehTinggalkan(), false);
  disimpan();
  assert.strictEqual(ctx.bolehTinggalkan(), true);
  dengar.change(); form.isConnected = false; // form sudah diganti → tidak dihitung
  assert.strictEqual(ctx.bolehTinggalkan(), true);
});
