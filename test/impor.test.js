const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');

const filePemasok = () => fileExcel([['Nama Pemasok', 'Telepon'], ['CV Satu', '0811'], ['', '0812'], ['CV Tiga', '0813']]);

test('lewati baris salah', async () => {
  const { db, idP } = await dbUji();
  const h = await impor.proses(db, 'pemasok', filePemasok(), { simulasi: false, lingkup: idP }, 'uji');
  assert.strictEqual(h.tersimpan, true);
  assert.strictEqual(h.baru, 2);
  assert.strictEqual(h.dilewati, 1);
  assert.strictEqual(h.galat[0].baris, 3);
  assert.strictEqual(((await (db.prepare('SELECT COUNT(*) AS n FROM pemasok').get()))).n, 2);
  assert.deepStrictEqual(h.rincian.map((r) => r.status), ['baru', 'baru']);
});

test('simulasi tidak menyimpan', async () => {
  const { db, idP } = await dbUji();
  const h = await impor.proses(db, 'pemasok', filePemasok(), { simulasi: true, lingkup: idP }, 'uji');
  assert.strictEqual(h.tersimpan, false);
  assert.strictEqual(h.baru, 2);
  assert.strictEqual(((await (db.prepare('SELECT COUNT(*) AS n FROM pemasok').get()))).n, 0);
});
