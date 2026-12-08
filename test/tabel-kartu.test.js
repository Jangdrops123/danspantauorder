const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = { document: { addEventListener() {}, readyState: 'loading' } };
vm.runInNewContext(fs.readFileSync('public/js/tabel-kartu.js', 'utf8'), ctx);

test('label ikut colspan', async () => {
  assert.deepStrictEqual([...ctx.labelKolom([{ teks: 'No', colspan: 1 }, { teks: 'Barang', colspan: 2 }, { teks: '', colspan: 1 }])], ['No', 'Barang', 'Barang', '']);
});

test('teks judul dirapikan', async () => {
  assert.deepStrictEqual([...ctx.labelKolom([{ teks: '  Harga beli\n / pcs ', colspan: 1 }])], ['Harga beli / pcs']);
});
