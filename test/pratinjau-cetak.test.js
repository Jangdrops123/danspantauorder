// Pratinjau cetak dokumen: nama berkas PNG yang aman dan ukuran kertas A4 tegak / mendatar.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { esc: (s) => String(s ?? '') };
vm.runInNewContext(fs.readFileSync('public/js/pratinjau-cetak.js', 'utf8'), ctx);

test('namaBerkasCetak: karakter terlarang dan spasi', () => {
  assert.strictEqual(ctx.namaBerkasCetak('Purchase Order PO/2026/12/0001'), 'Purchase_Order_PO-2026-12-0001.png');
  assert.strictEqual(ctx.namaBerkasCetak('A:B*C  D'), 'A-B-C_D.png');
  assert.strictEqual(ctx.namaBerkasCetak(''), 'Dokumen.png');
});

test('ukuranKertas: tegak bawaan, mendatar lebih lebar', () => {
  assert.deepStrictEqual({ ...ctx.ukuranKertas('mendatar') }, { lebarPx: 1200, page: 'A4 landscape' });
  assert.deepStrictEqual({ ...ctx.ukuranKertas('aneh') }, { lebarPx: 900, page: 'A4 portrait' });
});
