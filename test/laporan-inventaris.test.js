const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const lap = require('../src/layanan-laporan');
const master = require('../src/layanan-master-barang');
const opname = require('../src/layanan-opname');

const angka = (l, label) => (l.ringkasan.find((r) => r.label === label) || {}).nilai;
const buat = (db, idP, kode, isian = {}) => master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP }).id;

test('posisi stok', () => {
  const { db, idP } = dbUji();
  buat(db, idP, 'A', { stok: 5, modal: 1000 }); buat(db, idP, 'B');
  const c = buat(db, idP, 'C'); master.aksiMassal(db, [c], 'hapus', idP, 'uji');
  const l = lap.laporan(db, 'posisi-stok', {});
  assert.strictEqual(l.baris.length, 2);
  assert.strictEqual(angka(l, 'Total stok (pcs)'), 5);
  assert.strictEqual(angka(l, 'Nilai stok'), undefined);
  assert.strictEqual(angka(lap.laporan(db, 'posisi-stok', { denganHpp: true }), 'Nilai stok'), 5000);
  assert.ok(l.kolom.some((k) => k.judul === 'Rak'));
  assert.strictEqual(l.periode.dari, l.periode.sampai);
});

test('stok menipis', () => {
  const { db, idP } = dbUji();
  buat(db, idP, 'A', { stok: 2, min: 5 }); buat(db, idP, 'B', { stok: 0 }); buat(db, idP, 'C', { stok: 9, min: 5 });
  const l = lap.laporan(db, 'stok-menipis', {});
  assert.deepStrictEqual(l.baris.map((b) => [b.barang, b.kurang]), [['A', 3]]);
  assert.strictEqual(angka(l, 'Barang menipis'), 1);
});

test('opname hanya selesai', () => {
  const { db, idP } = dbUji();
  const a = buat(db, idP, 'A', { stok: 10 }); const b = buat(db, idP, 'B', { stok: 10 });
  const id1 = opname.buat(db, { tanggal: '2026-12-04', perusahaan_id: idP }, 'uji');
  opname.isiHitung(db, id1, [{ barang_id: a, hitung: 12 }, { barang_id: b, hitung: 9 }], 'uji');
  opname.ajukan(db, id1, 'uji'); opname.setujui(db, id1, 'uji'); // tanpa-await: opname.ajukan sinkron (bukan layanan-desty.ajukan)
  const id2 = opname.buat(db, { tanggal: '2026-12-04', perusahaan_id: idP }, 'uji');
  opname.isiHitung(db, id2, [{ barang_id: a, hitung: 0 }], 'uji');
  const l = lap.laporan(db, 'opname', { dari: '2026-12-04', sampai: '2026-12-04' });
  assert.strictEqual(angka(l, 'Dokumen selesai'), 1);
  assert.strictEqual(angka(l, 'Selisih lebih (pcs)'), 2);
  assert.strictEqual(angka(l, 'Selisih kurang (pcs)'), -1);
  assert.strictEqual(l.baris.length, 1);
});

test('alias stok', () => {
  const { db } = dbUji();
  const l = lap.laporan(db, 'stok', { dari: '2026-12-04', sampai: '2026-12-04' });
  assert.strictEqual(l.jenis, 'mutasi');
  assert.strictEqual(l.judul, 'Kartu Stok & Mutasi');
});
