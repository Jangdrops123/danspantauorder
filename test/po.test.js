const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const po = require('../src/layanan-po');
const { buatPo, terimaBarang } = require('./bantu-po');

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

