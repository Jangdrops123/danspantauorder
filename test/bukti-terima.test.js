// Isi dokumen cetak "Bukti Rincian Barang Masuk": tanda Sesuai PO / Di Luar PO, ringkasan, tanpa PO, tanpa harga.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const ctx = {
  esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  tgl: (x) => x,
  rp: (n) => `Rp${n}`,
};
vm.runInNewContext(fs.readFileSync('public/js/bukti-terima.js', 'utf8'), ctx);

const dasar = { nomor: 'BM/2026/12/0001', tanggal: '2026-12-12', pemasok: 'CV Maju', referensi: 'SJ-9', catatan: '', status: 'selesai', perusahaan_id: 1 };

test('dengan PO dan harga: tanda, bagian luar PO, ringkasan terpisah, tanda tangan', () => {
  const h = ctx.isiBuktiTerima({ ...dasar, nomor_po: 'PO/2026/12/0003', ke: 1, total_pcs: 40, total_nilai: 6000 + 340000,
    items: [{ kode: 'A1', nama: 'Aulet', lokasi: 'R1', jumlah: 34, harga: 10000, luar_po: false },
      { kode: 'X9', nama: 'Ekstra', lokasi: null, jumlah: 6, harga: 1000, luar_po: true }] });
  for (const teks of ['ke-1', 'PO/2026/12/0003', 'Sudah diposting', 'Sesuai PO', 'Di Luar PO', 'Barang di Luar PO',
    'Tidak dipesan di PO. Pastikan ikut ditagih atau dikembalikan ke pemasok.', 'Sesuai PO 1 · Di Luar PO 1', 'Sesuai PO 34 · Di Luar PO 6',
    'Harga', 'Penerima / Gudang', 'Pemeriksa', '<thead>', 'SJ-9', 'Aulet']) assert.ok(h.includes(teks), teks);
});

test('tanpa PO dan tanpa harga: tidak ada kolom tanda, kedatangan, bagian luar PO, harga', () => {
  const h = ctx.isiBuktiTerima({ ...dasar, status: 'draf', nomor_po: null, ke: null, total_pcs: 2,
    items: [{ kode: 'A1', nama: 'Aulet', lokasi: 'R1', jumlah: 2, luar_po: false }] });
  for (const teks of ['Sesuai PO', 'Barang di Luar PO', 'Kedatangan', 'Harga']) assert.ok(!h.includes(teks), teks);
  assert.ok(h.includes('Draf'));
  assert.ok(h.includes('1 jenis'));
});

test('isian pengguna di-escape', () => {
  const h = ctx.isiBuktiTerima({ ...dasar, catatan: '<b>x</b>', nomor_po: null, ke: null, total_pcs: 1, items: [{ kode: 'A<1', nama: 'N', jumlah: 1, luar_po: false }] });
  assert.ok(h.includes('&lt;b&gt;x'));
  assert.ok(!h.includes('<b>x'));
  assert.ok(h.includes('A&lt;1'));
});
