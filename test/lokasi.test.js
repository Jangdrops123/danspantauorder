const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');
const stok = require('../src/layanan-stok');

const unggah = async (db, idP, baris) => await impor.proses(db, 'lokasi', fileExcel([['Kode', 'Lokasi'], ...baris]), { simulasi: false, lingkup: idP }, 'uji');

test('sku tak dikenal salah', async () => {
  const { db, idP } = await dbUji();
  const h = await unggah(db, idP, [['Tidak Ada', 'A-01']]);
  assert.match(h.galat[0].pesan, /SKU "Tidak Ada" belum terdaftar/);
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM barang').get()).n, 0);
});

test('rak utama dan lain', async () => {
  const { db, idP } = await dbUji();
  await stok.pastikanBarang(db, 'A1', idP);
  const h = await unggah(db, idP, [['a1', 'A-01-1, B-03-1']]);
  assert.strictEqual(h.diperbarui, 1);
  const b = await stok.cariBarang(db, 'A1', idP);
  assert.strictEqual(((await (db.prepare('SELECT kode FROM lokasi WHERE id = ?').get(b.lokasi_id)))).kode, 'A-01-1');
  assert.deepStrictEqual((await db.prepare('SELECT l.kode FROM barang_lokasi_lain x JOIN lokasi l ON l.id = x.lokasi_id WHERE x.barang_id = ?').all(b.id)).map((r) => r.kode), ['B-03-1']);
});
