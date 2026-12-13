const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('jagaIsian: tanya hanya bila ada isian, lepas saat pindah halaman', async () => {
  let tanya = 0;
  let jawab = true;
  const ctx = { tanya: async () => { tanya++; return jawab; }, addEventListener: () => {} };
  vm.runInNewContext(fs.readFileSync('public/js/jaga-isian.js', 'utf8'), ctx);
  ctx.jagaIsian(() => false); assert.strictEqual(await ctx.bolehTinggalkan(), true); assert.strictEqual(tanya, 0);
  ctx.jagaIsian(() => true); jawab = false; assert.strictEqual(await ctx.bolehTinggalkan(), false); assert.strictEqual(tanya, 1);
  ctx.lepasJagaan(); assert.strictEqual(await ctx.bolehTinggalkan(), true);
});

test('jagaForm: kotor setelah input, bersih setelah disimpan', async () => {
  const ctx = { tanya: async () => false, addEventListener: () => {} };
  vm.runInNewContext(fs.readFileSync('public/js/jaga-isian.js', 'utf8'), ctx);
  const dengar = {};
  const form = { isConnected: true, addEventListener: (j, f) => { dengar[j] = f; } };
  const disimpan = ctx.jagaForm(form);
  assert.strictEqual(await ctx.bolehTinggalkan(), true);
  dengar.input();
  assert.strictEqual(await ctx.bolehTinggalkan(), false);
  disimpan();
  assert.strictEqual(await ctx.bolehTinggalkan(), true);
  dengar.change(); form.isConnected = false; // form sudah diganti → tidak dihitung
  assert.strictEqual(await ctx.bolehTinggalkan(), true);
});

test('kolomBerubah: hanya bila isinya beda dari nilai awal / terakhir disimpan', () => {
  const ctx = { tanya: async () => false, addEventListener: () => {} };
  vm.runInNewContext(fs.readFileSync('public/js/jaga-isian.js', 'utf8'), ctx);
  const teks = (value, defaultValue) => ({ type: 'text', value, defaultValue });
  assert.strictEqual(ctx.kolomBerubah(teks('', '')), false);
  assert.strictEqual(ctx.kolomBerubah(teks('50000', '')), true);
  assert.strictEqual(ctx.kolomBerubah(teks('', '')), false); // form scan yang dikosongkan sendiri sesudah scan
  assert.strictEqual(ctx.kolomBerubah({ ...teks('x', ''), disabled: true }), false);
  assert.strictEqual(ctx.kolomBerubah({ type: 'hidden', value: '5', defaultValue: '' }), false);
  assert.strictEqual(ctx.kolomBerubah({ type: 'checkbox', checked: true, defaultChecked: false }), true);
  const pilih = (terpilih, awal) => ({ type: 'select-one', selectedIndex: terpilih, options: [0, 1, 2].map((i) => ({ defaultSelected: i === awal })) });
  assert.strictEqual(ctx.kolomBerubah(pilih(0, -1)), false); // tanpa pilihan awal: yang pertama
  assert.strictEqual(ctx.kolomBerubah(pilih(2, -1)), true);
  assert.strictEqual(ctx.kolomBerubah(pilih(1, 1)), false);
  assert.strictEqual(ctx.kolomBerubah({ type: 'select-one', selectedIndex: -1, options: [] }), false);
});
