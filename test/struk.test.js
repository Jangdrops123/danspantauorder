// Struk kasir 80 / 58 mm: isi lengkap, tunai vs non-tunai, batal, teks apa adanya, nama file PNG.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = {
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  tgl: (x) => x,
  rp: (n) => `Rp${n}`,
};
vm.runInNewContext(fs.readFileSync('public/js/struk.js', 'utf8'), ctx);

const dasar = { nomor: 'POS/2026/12/0012', waktu: '2026-12-13 10:00', kasir: 'Bos', toko: 'Toko A', pelanggan: '', batal_pada: null,
  items: [{ nama: 'Aulet', jumlah: 2, harga: 15000 }], total_qty: 2, total: 30000, nama_cara: 'Tunai', cara_bayar: 'tunai', dibayar: 35000, kembali: 5000, catatan: '' };

test('htmlStruk: isi lengkap, tunai', () => {
  const h = ctx.htmlStruk(dasar, 80, 'Dans Group');
  for (const t of ['POS/2026/12/0012', 'Dans Group', 'Toko A', 'Aulet', '2 x Rp15000', 'Rp30000', 'TOTAL', 'Kembali', 'Rp5000', 'Terima kasih', 'lebar-80'])
    assert.ok(h.includes(t), t);
});

test('htmlStruk: non-tunai tanpa Kembali, batal tampil, lebar 58', () => {
  const h = ctx.htmlStruk({ ...dasar, cara_bayar: 'qris', nama_cara: 'QRIS', batal_pada: '2026-12-13' }, 58, 'X');
  assert.ok(!h.includes('Kembali'));
  assert.ok(h.includes('DIBATALKAN'));
  assert.ok(h.includes('lebar-58'));
});

test('htmlStruk: nama barang dan catatan di-esc', () => {
  const h = ctx.htmlStruk({ ...dasar, items: [{ nama: '<b>A&B</b>', jumlah: 1, harga: 1 }], catatan: '<i>x</i>' }, 80, 'X');
  assert.ok(h.includes('&lt;b&gt;A&amp;B'));
  assert.ok(!h.includes('<b>A&B'));
  assert.ok(h.includes('&lt;i&gt;x'));
});

test('namaFileStruk: karakter tidak sah jadi tanda hubung', () => {
  assert.strictEqual(ctx.namaFileStruk('POS/2026/12/0012'), 'Struk_POS-2026-12-0012.png');
  assert.strictEqual(ctx.namaFileStruk('A:B*C'), 'Struk_A-B-C.png');
});
