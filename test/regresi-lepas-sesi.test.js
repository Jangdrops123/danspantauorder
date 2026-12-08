// Regresi: db.exec harus melepas koneksi ke pool walau query transaksi (COMMIT) gagal.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');

const jeda = () => new Promise((r) => setTimeout(r, 50));
const keadaanPool = (db) => ({ total: db._pool.totalCount, idle: db._pool.idleCount, menunggu: db._pool.waitingCount });

async function awalPool(db) {
  await db.query('SELECT 1');
  await jeda();
  return keadaanPool(db);
}

function pastikanKembali(db, awal, nama) {
  assert.deepStrictEqual(keadaanPool(db), awal, `koneksi sesi tidak dilepas sesudah ${nama}`);
}

test('COMMIT yang gagal mengembalikan koneksi ke pool', async () => {
  const { db } = await dbUji();
  const awal = await awalPool(db);

  // Kendala unik yang ditunda: pelanggaran baru muncul saat COMMIT, bukan saat INSERT.
  await db.query('CREATE TABLE t (v int UNIQUE DEFERRABLE INITIALLY DEFERRED)');

  await db.exec('BEGIN');
  await db.query('INSERT INTO t VALUES (1)');
  await db.query('INSERT INTO t VALUES (1)'); // tidak error sekarang (deferred)
  await assert.rejects(async () => await db.exec('COMMIT'), /duplicate key/);

  await jeda();
  pastikanKembali(db, awal, 'COMMIT gagal');
});