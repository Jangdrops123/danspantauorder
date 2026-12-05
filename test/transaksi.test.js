// transaksi() dan titikSimpan() menunggu kerja async sebelum COMMIT / RELEASE.
const test = require('node:test');
const assert = require('node:assert');
const { transaksi, titikSimpan } = require('../src/db');
const { dbUji } = require('./bantu');

test('transaksi menunggu kerja async', async () => {
  const { db } = dbUji();
  await assert.rejects(transaksi(db, async () => { // tanpa-await: assert.rejects yang menunggu promise ini
    await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('x', 'x')").run();
    await Promise.resolve();
    throw new Error('gagal');
  }), /gagal/);
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM unggahan').get()).n, 0);
});

test('titikSimpan membatalkan hanya bagiannya', async () => {
  const { db } = dbUji();
  await transaksi(db, async () => {
    await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('a', 'x')").run();
    await assert.rejects(titikSimpan(db, 'uji', async () => { // tanpa-await: assert.rejects yang menunggu promise ini
      await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('b', 'x')").run();
      throw new Error('batal');
    }));
  });
  assert.deepStrictEqual((await db.prepare('SELECT jenis FROM unggahan').all()).map((r) => r.jenis), ['a']);
});

test('hasil db adalah Promise', async () => {
  const { db } = dbUji();
  const hasil = db.prepare('SELECT 1 AS x').get();
  assert.ok(hasil instanceof Promise);
  await hasil; // ditunggu agar detektor lupa-await tidak mencatatnya
});

test('setImmediate tidak berjalan di dalam transaksi', async () => {
  const { db } = dbUji();
  let sela = false;
  await transaksi(db, async () => {
    setImmediate(() => { sela = true; });
    for (let i = 0; i < 50; i++) await db.prepare('SELECT 1').get();
    assert.strictEqual(sela, false);
  });
});

test('query tanpa await terdeteksi', async () => {
  const { db } = dbUji();
  db.prepare('SELECT 1').get();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(db.lupaAwait.length, 1);
  db.lupaAwait.length = 0; // dikosongkan agar pemeriksaan saat exit tidak menggagalkan file ini
});

test('detektor dibatasi 100 catatan', async () => {
  const { db } = dbUji();
  for (let i = 0; i < 150; i++) db.prepare('SELECT 1').get();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(db.lupaAwait.length, 100);
  db.lupaAwait.length = 0;
});
