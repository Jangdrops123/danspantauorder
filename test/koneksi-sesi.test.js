// Regresi untuk src/db.js: koneksi "sesi" yang dipinjam selama transaksi / savepoint
// harus selalu kembali ke pool, apa pun jalannya (commit, rollback, rollback to,
// transaksi gagal, statement gagal). Kalau ada jalur yang lupa melepas, jumlah koneksi
// pool tidak kembali ke angka semula dan tes ini gagal.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');

const jeda = () => new Promise((r) => setTimeout(r, 50));
const keadaanPool = (db) => ({ total: db._pool.totalCount, idle: db._pool.idleCount, menunggu: db._pool.waitingCount });

/** Kondisi awal pool: satu koneksi dipakai lalu dikembalikan, jadi total = idle. */
async function awalPool(db) {
  await db.query('SELECT 1');
  await jeda();
  return keadaanPool(db);
}

function pastikanKembali(db, awal, nama) {
  assert.deepStrictEqual(keadaanPool(db), awal, `koneksi sesi tidak dilepas sesudah ${nama}`);
}

test('BEGIN/COMMIT mengembalikan koneksi ke pool', async () => {
  const { db } = await dbUji();
  const awal = await awalPool(db);

  await db.exec('BEGIN');
  await db.query('SELECT 1 AS x');
  assert.strictEqual(keadaanPool(db).idle, awal.idle - 1, 'koneksi seharusnya dipinjam selama transaksi');
  await db.exec('COMMIT');

  await jeda();
  pastikanKembali(db, awal, 'BEGIN/COMMIT');
});

test('SAVEPOINT terluar dengan RELEASE mengembalikan koneksi ke pool', async () => {
  const { db } = await dbUji();
  const awal = await awalPool(db);

  await db.exec('SAVEPOINT luar');
  await db.query('SELECT 1 AS x');
  await db.exec('RELEASE luar');

  await jeda();
  pastikanKembali(db, awal, 'SAVEPOINT terluar + RELEASE');
});

test('ROLLBACK TO savepoint terluar mengembalikan koneksi ke pool', async () => {
  const { db } = await dbUji();
  const awal = await awalPool(db);

  await db.exec('SAVEPOINT luar');
  await db.exec('ROLLBACK TO luar');
  await db.exec('RELEASE luar'); // sisa RELEASE sesudah rollback: tidak boleh meminjam koneksi lagi

  await jeda();
  pastikanKembali(db, awal, 'ROLLBACK TO savepoint terluar');
});

test('withTransaction yang gagal mengembalikan koneksi ke pool', async () => {
  const { db } = await dbUji();
  const awal = await awalPool(db);

  await assert.rejects(
    async () => await db.withTransaction(async () => {
      await db.query('SELECT 1 AS x');
      throw new Error('batal di tengah transaksi');
    }),
    /batal di tengah transaksi/,
  );

  await jeda();
  pastikanKembali(db, awal, 'withTransaction gagal');
});

test('statement gagal lalu ROLLBACK mengembalikan koneksi ke pool', async () => {
  const { db } = await dbUji();
  const awal = await awalPool(db);

  await db.exec('BEGIN');
  await assert.rejects(async () => await db.query('SELECT * FROM tabel_yang_tidak_ada'), /tabel_yang_tidak_ada/);
  await db.exec('ROLLBACK');

  await jeda();
  pastikanKembali(db, awal, 'statement gagal + ROLLBACK');
});
