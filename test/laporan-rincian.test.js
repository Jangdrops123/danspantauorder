// Rincian buka-tutup Laporan Penjualan Offline: pelanggan -> nota -> barang (satu baris per barang).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = {
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  rp: (n) => `Rp${n}`,
};
vm.runInNewContext(fs.readFileSync('public/js/laporan-rincian.js', 'utf8'), ctx);

const l = { jenis: 'pos-pelanggan', nota: [{ id: 7, nomor: 'KS/1', waktu: '2026-12-13 10:00', kasir: 'Sari', bayar: 'tunai', total: 250, kunci: 'budi', pelanggan: 'Budi',
  barang: [{ nama: 'Sepatu <A>', qty: 2, harga: 100, subtotal: 200 }, { nama: 'Kaos', qty: 1, harga: 50, subtotal: 50 }] }] };

test('tertutup: tidak ada baris anak', () => {
  assert.strictEqual(ctx.htmlAnakBaris(l, { kunci: 'budi' }, { terbuka: new Set(), kolom: 5 }), '');
});

test('pelanggan terbuka: nota tampil, barang belum', () => {
  const h = ctx.htmlAnakBaris(l, { kunci: 'budi' }, { terbuka: new Set(['pbudi']), kolom: 5 });
  assert.ok(h.includes('KS/1') && !h.includes('Kaos'));
});

test('cetak: semua terbuka, satu baris per barang, teks aman, tanpa tombol', () => {
  const h = ctx.htmlAnakBaris(l, { kunci: 'budi' }, { cetak: true, kolom: 5 });
  assert.ok(h.includes('Sepatu &lt;A&gt;') && h.includes('Kaos') && !h.includes('data-buka'));
  assert.strictEqual((h.match(/class="baris-barang"/g) || []).length, 2);
});

test('kasir: anak = barang nota itu', () => {
  assert.ok(ctx.htmlAnakBaris({ ...l, jenis: 'kasir' }, { id: 7 }, { terbuka: new Set(['n7']), kolom: 9 }).includes('Kaos'));
  assert.strictEqual(ctx.htmlAnakBaris({ ...l, jenis: 'kasir' }, { id: 99 }, { terbuka: new Set(['n99']), kolom: 9 }), '');
});
