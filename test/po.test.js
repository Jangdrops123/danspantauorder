const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const po = require('../src/layanan-po');
const terima = require('../src/layanan-terima');
const pemasok = require('../src/layanan-pemasok');

function idPemasok(db, nama = 'CV Uji') {
  const ada = db.prepare('SELECT id FROM pemasok WHERE nama = ?').get(nama);
  return ada ? ada.id : pemasok.simpan(db, 0, { nama });
}
/** PO terbit berisi items [{kode, jumlah, harga}]. */
function buatPo(db, idP, items, lain = {}) {
  const id = po.simpanDraf(db, 0, { pemasok_id: idPemasok(db), tanggal: '2026-12-04', items: items.map((i) => ({ harga: 1000, ...i })), perusahaan_id: idP, ...lain }, 'uji');
  if (!lain.draf) po.pesan(db, id, 'uji');
  return id;
}
/** Barang Masuk terposting untuk PO itu. */
function terimaBarang(db, idPo, items) {
  const id = terima.simpanDraf(db, 0, { po_id: idPo, tanggal: '2026-12-04', items }, 'uji', { bolehHarga: true });
  terima.posting(db, id, 'uji');
  return id;
}
const status = (db, id) => po.ambilKepala(db, id).status;

test('pas selesai', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 10 }]);
  assert.strictEqual(status(db, id), 'selesai');
});

test('lebih tidak selesai', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 12 }]);
  assert.strictEqual(status(db, id), 'sebagian');
});

test('kurang tidak selesai', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 7 }]);
  assert.strictEqual(status(db, id), 'sebagian');
});

test('luar po tidak selesai', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 10 }, { kode: 'B', jumlah: 2 }]);
  assert.strictEqual(status(db, id), 'sebagian');
});

test('tutup dengan alasan', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  po.tutup(db, id, { alasan: 'PO selesai', catatan: 'sisa tidak dikirim' }, 'uji');
  const p = po.ambilKepala(db, id);
  assert.strictEqual(p.status, 'selesai');
  assert.strictEqual(p.alasan_tutup, 'PO selesai: sisa tidak dikirim');
});

test('alasan bebas ditolak', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  assert.throws(() => po.tutup(db, id, { alasan: 'lain' }, 'uji'), /Pilih alasan/);
});

module.exports = { buatPo, terimaBarang, idPemasok };
