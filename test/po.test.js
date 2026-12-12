const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const po = require('../src/layanan-po');
const terima = require('../src/layanan-terima');
const { buatPo, terimaBarang } = require('./bantu-po');

const status = async (db, id) => (await po.ambilKepala(db, id)).status;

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


test('kode_po memuat barang yang sisanya 0; luar_po per baris dokumen', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A1', jumlah: 2 }, { kode: 'B1', jumlah: 1 }]);
  const dok = await terimaBarang(db, id, [{ kode: 'A1', jumlah: 2 }, { kode: 'C1', jumlah: 1 }]);
  const p = (await po.terbuka(db)).find((x) => x.id === id);
  assert.deepStrictEqual(p.kode_po.sort(), ['A1', 'B1']);
  assert.deepStrictEqual(p.items.map((i) => i.kode), ['B1']); // A1 sudah lengkap: tidak ditawarkan, tapi tetap barang PO
  assert.strictEqual(p.items[0].dipesan, 1);
  assert.strictEqual(p.items[0].diterima, 0);
  const d = await terima.detail(db, dok);
  assert.deepStrictEqual(d.items.map((i) => [i.kode, i.luar_po]), [['A1', false], ['C1', true]]);
  const tanpaPo = await terima.simpanDraf(db, 0, { sumber: 'lainnya', tanggal: '2026-12-04', items: [{ kode: 'C1', jumlah: 1 }], perusahaan_id: idP }, 'uji');
  assert.deepStrictEqual((await terima.detail(db, tanpaPo)).items.map((i) => i.luar_po), [false]);
});

test('ke: urutan kedatangan per PO, dokumen batal tidak dihitung', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A1', jumlah: 3 }]);
  const d1 = await terimaBarang(db, id, [{ kode: 'A1', jumlah: 1 }]);
  const d2 = await terimaBarang(db, id, [{ kode: 'A1', jumlah: 1 }]);
  await terima.batalkan(db, d1, 'salah', 'uji');
  const d3 = await terimaBarang(db, id, [{ kode: 'A1', jumlah: 1 }]);
  assert.strictEqual((await terima.detail(db, d2)).ke, 1);
  assert.strictEqual((await terima.detail(db, d3)).ke, 2);
  assert.strictEqual((await terima.detail(db, d1)).ke, null);
  const tanpaPo = await terima.simpanDraf(db, 0, { sumber: 'lainnya', tanggal: '2026-12-04', items: [{ kode: 'A1', jumlah: 1 }], perusahaan_id: idP }, 'uji');
  assert.strictEqual((await terima.detail(db, tanpaPo)).ke, null);
});
