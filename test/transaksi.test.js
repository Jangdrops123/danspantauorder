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
