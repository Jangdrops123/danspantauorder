const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');
const stok = require('../src/layanan-stok');

const unggah = (db, idP, baris) => impor.proses(db, 'lokasi', fileExcel([['Kode', 'Lokasi'], ...baris]), { simulasi: false, lingkup: idP }, 'uji');

test('sku tak dikenal salah', () => {
  const { db, idP } = dbUji();
  const h = unggah(db, idP, [['Tidak Ada', 'A-01']]);
  assert.match(h.galat[0].pesan, /SKU "Tidak Ada" belum terdaftar/);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM barang').get().n, 0);
});

test('rak utama dan lain', () => {
  const { db, idP } = dbUji();
  stok.pastikanBarang(db, 'A1', idP);
  const h = unggah(db, idP, [['a1', 'A-01-1, B-03-1']]);
  assert.strictEqual(h.diperbarui, 1);
  const b = stok.cariBarang(db, 'A1', idP);
  assert.strictEqual(db.prepare('SELECT kode FROM lokasi WHERE id = ?').get(b.lokasi_id).kode, 'A-01-1');
  assert.deepStrictEqual(db.prepare('SELECT l.kode FROM barang_lokasi_lain x JOIN lokasi l ON l.id = x.lokasi_id WHERE x.barang_id = ?').all(b.id).map((r) => r.kode), ['B-03-1']);
});
