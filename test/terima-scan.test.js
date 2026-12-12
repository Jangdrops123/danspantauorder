// Tanda barang di formulir Barang Masuk (Di Luar PO / lebih dari sisa) dan penahan scan ganda.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = {};
vm.runInNewContext(fs.readFileSync('public/js/terima-scan.js', 'utf8'), ctx);

test('tandaPo: di luar PO, lebih / kurang dari sisa, sesuai PO, atau tanpa tanda', () => {
  const p = { items: [{ kode: 'B1', jumlah: 1 }], kode_po: ['A1', 'B1'] };
  const t = (po, kode, jumlah) => ({ ...ctx.tandaPo(po, kode, jumlah) });
  const kosong = { luar: false, lebih: 0, kurang: 0, sesuai: false };
  assert.deepStrictEqual(t(null, 'X', 5), kosong);
  assert.deepStrictEqual(t(p, 'C1', 1), { ...kosong, luar: true });
  assert.deepStrictEqual(t(p, ' a1 ', 1), { ...kosong, lebih: 1 }); // sudah lengkap: sisa 0
  assert.deepStrictEqual(t(p, 'B1', 3), { ...kosong, lebih: 2 });
  assert.deepStrictEqual(t(p, 'B1', 1), { ...kosong, sesuai: true });
  assert.deepStrictEqual(t(p, 'B1', 0), kosong); // belum datang: tanpa tanda
  const p3 = { items: [{ kode: 'B1', jumlah: 3 }], kode_po: ['B1'] };
  assert.deepStrictEqual(t(p3, 'B1', 1), { ...kosong, kurang: 2 });
  assert.match(ctx.lencanaPo({ sesuai: true }), /s-selesai">Sesuai PO</);
  assert.match(ctx.lencanaPo({ kurang: 2 }), /s-packing">kurang 2</);
  assert.match(ctx.lencanaPo({ luar: true, lebih: 0 }), /s-batal">Di Luar PO</);
  assert.match(ctx.lencanaPo({ luar: false, lebih: 2 }), /s-retur">lebih 2 dari sisa PO</);
  assert.strictEqual(ctx.lencanaPo({ luar: false, lebih: 0 }), '');
});

test('penahanScanGanda: kode sama dalam 400 ms diabaikan', () => {
  let jam = 0;
  const boleh = ctx.penahanScanGanda(400, () => jam);
  const coba = (kode, t) => { jam = t; return boleh(kode); };
  assert.deepStrictEqual([coba('A', 0), coba('A', 300), coba('A', 450), coba('B', 500), coba('A', 600)], [true, false, true, true, true]);
});
