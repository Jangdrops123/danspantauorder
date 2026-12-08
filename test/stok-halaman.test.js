const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');

test('halamanStok: saringan, halaman, nonaktif, kode dus', async () => {
  const { db, idP } = await dbUji();
  const barang = async (kode, lain = '') => Number((await db.prepare(`INSERT INTO barang (kode, nama, dibuat, perusahaan_id${lain ? ', jenis' : ''}) VALUES (?, ?, '2026-12-08', ?${lain ? ', ?' : ''})`)
    .run(...[kode, kode, idP, ...(lain ? [lain] : [])])).lastInsertRowid);
  const a = await barang('A');
  const b = await barang('B');
  const c = await barang('C', 'bundle');
  await db.prepare('INSERT INTO bundle_isi (bundle_id, barang_id, jumlah, urut) VALUES (?, ?, 1, 0)').run(c, a);
  const d = await barang('D');
  await db.prepare('UPDATE barang SET aktif = 0 WHERE id = ?').run(d);
  await stok.catatMutasi(db, b, -1, 'keluar', 'uji', 'uji');
  const hasil = await stok.daftarStok(db, { perusahaan: idP });
  const h = (o) => stok.halamanStok(hasil, { halaman: 1, perHalaman: 2, ...o });
  assert.deepStrictEqual([h({}).total, h({}).baris.length], [3, 2]);
  assert.deepStrictEqual(h({ halaman: 2 }).baris.map((x) => x.kode), ['C']);
  assert.strictEqual(h({ halaman: 9 }).halaman, 2); // dijepit ke halaman terakhir
  assert.deepStrictEqual(h({ saring: 'nonaktif' }).baris.map((x) => x.kode), ['D']);
  assert.deepStrictEqual(h({ saring: 'minus' }).baris.map((x) => x.kode), ['B']);
  assert.deepStrictEqual(h({ saring: 'bundle' }).baris.map((x) => x.kode), ['C']);
  assert.deepStrictEqual([...h({}).kodeDus].sort(), ['A', 'B']); // aktif, bukan bundle
  assert.strictEqual(h({}).ringkas.jenis, 3);
  assert.strictEqual(h({}).perHalaman, 2);
});
