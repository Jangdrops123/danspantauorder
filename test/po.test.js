const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const po = require('../src/layanan-po');
const { buatPo, terimaBarang } = require('./bantu-po');

const status = async (db, id) => (await (po.ambilKepala(db, id))).status;

test('pas selesai', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 10 }]);
  assert.strictEqual(await status(db, id), 'selesai');
});

test('lebih tidak selesai', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 12 }]);
  assert.strictEqual(await status(db, id), 'sebagian');
});

test('kurang tidak selesai', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 7 }]);
  assert.strictEqual(await status(db, id), 'sebagian');
});

test('luar po tidak selesai', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 10 }, { kode: 'B', jumlah: 2 }]);
  assert.strictEqual(await status(db, id), 'sebagian');
});

test('tutup dengan alasan', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  await po.tutup(db, id, { alasan: 'PO selesai', catatan: 'sisa tidak dikirim' }, 'uji');
  const p = await po.ambilKepala(db, id);
  assert.strictEqual(p.status, 'selesai');
  assert.strictEqual(p.alasan_tutup, 'PO selesai: sisa tidak dikirim');
});

test('alasan bebas ditolak', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  await assert.rejects(async () => await po.tutup(db, id, { alasan: 'lain' }, 'uji'), /Pilih alasan/);
});

