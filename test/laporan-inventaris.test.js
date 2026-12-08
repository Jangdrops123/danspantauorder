const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const lap = require('../src/layanan-laporan');
const master = require('../src/layanan-master-barang');
const opname = require('../src/layanan-opname');

const angka = (l, label) => (l.ringkasan.find((r) => r.label === label) || {}).nilai;
const buat = async (db, idP, kode, isian = {}) => (await (master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP }))).id;

test('posisi stok', async () => {
  const { db, idP } = await dbUji();
  await buat(db, idP, 'A', { stok: 5, modal: 1000 }); await buat(db, idP, 'B');
  const c = await buat(db, idP, 'C'); await master.aksiMassal(db, [c], 'hapus', idP, 'uji');
  const l = (await lap.laporan(db, 'posisi-stok', {}));
  assert.strictEqual(l.baris.length, 2);
  assert.strictEqual(angka(l, 'Total stok (pcs)'), 5);
  assert.strictEqual(angka(l, 'Nilai stok'), undefined);
  assert.strictEqual(angka((await lap.laporan(db, 'posisi-stok', { denganHpp: true })), 'Nilai stok'), 5000);
  assert.ok(l.kolom.some((k) => k.judul === 'Rak'));
  assert.strictEqual(l.periode.dari, l.periode.sampai);
});

test('stok menipis', async () => {
  const { db, idP } = await dbUji();
  await buat(db, idP, 'A', { stok: 2, min: 5 }); await buat(db, idP, 'B', { stok: 0 }); await buat(db, idP, 'C', { stok: 9, min: 5 });
  const l = (await lap.laporan(db, 'stok-menipis', {}));
  assert.deepStrictEqual(l.baris.map((b) => [b.barang, b.kurang]), [['A', 3]]);
  assert.strictEqual(angka(l, 'Barang menipis'), 1);
});

test('opname hanya selesai', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A', { stok: 10 }); const b = await buat(db, idP, 'B', { stok: 10 });
  const id1 = await opname.buat(db, { tanggal: '2026-12-04', perusahaan_id: idP }, 'uji');
  await opname.isiHitung(db, id1, [{ barang_id: a, hitung: 12 }, { barang_id: b, hitung: 9 }], 'uji');
  await opname.ajukan(db, id1, 'uji'); await opname.setujui(db, id1, 'uji');
  const id2 = await opname.buat(db, { tanggal: '2026-12-04', perusahaan_id: idP }, 'uji');
  await opname.isiHitung(db, id2, [{ barang_id: a, hitung: 0 }], 'uji');
  const l = (await lap.laporan(db, 'opname', { dari: '2026-12-04', sampai: '2026-12-04' }));
  assert.strictEqual(angka(l, 'Dokumen selesai'), 1);
  assert.strictEqual(angka(l, 'Selisih lebih (pcs)'), 2);
  assert.strictEqual(angka(l, 'Selisih kurang (pcs)'), -1);
  assert.strictEqual(l.baris.length, 1);
});

test('alias stok', async () => {
  const { db } = await dbUji();
  const l = (await lap.laporan(db, 'stok', { dari: '2026-12-04', sampai: '2026-12-04' }));
  assert.strictEqual(l.jenis, 'mutasi');
  assert.strictEqual(l.judul, 'Kartu Stok & Mutasi');
});
