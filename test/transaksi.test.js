// transaksi() dan titikSimpan() menunggu kerja async sebelum COMMIT / RELEASE.
const test = require('node:test');
const assert = require('node:assert');
const { transaksi, titikSimpan } = require('../src/db');
const { dbUji } = require('./bantu');

test('transaksi menunggu kerja async', async () => {
  const { db } = await dbUji();
  await assert.rejects(transaksi(db, async () => { // tanpa-await: assert.rejects yang menunggu promise ini
    await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('x', 'x')").run();
    await Promise.resolve();
    throw new Error('gagal');
  }), /gagal/);
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM unggahan').get()).n, 0);
});

test('titikSimpan membatalkan hanya bagiannya', async () => {
  const { db } = await dbUji();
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
  const { db } = await dbUji();
  const hasil = db.prepare('SELECT 1 AS x').get();
  assert.ok(hasil instanceof Promise);
  await hasil; // ditunggu agar detektor lupa-await tidak mencatatnya
});

test('baris yang belum di-COMMIT tidak terlihat dari luar transaksi', async () => {
  // PostgreSQL: kerja lain memang boleh berjalan selama transaksi menunggu jawaban database; yang dijamin adalah
  // isolasi. Query dari luar transaksi tidak melihat baris yang belum di-COMMIT.
  const { db } = await dbUji();
  let masuk, lanjut;
  const sudahMasuk = new Promise((r) => { masuk = r; });
  const bolehLanjut = new Promise((r) => { lanjut = r; });
  const t = transaksi(db, async () => { // tanpa-await: ditunggu di bawah, setelah isi tabel dari luar diperiksa
    await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('a', 'x')").run();
    masuk();
    await bolehLanjut;
  });
  await sudahMasuk;
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM unggahan').get()).n, 0);
  lanjut();
  await t;
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM unggahan').get()).n, 1);
});

// Lupa-await di dua tes ini disengaja: catatan konsolnya dibungkam supaya keluaran npm test bersih.
const bungkam = (t) => { const asli = console.error; console.error = () => {}; t.after(() => { console.error = asli; }); };

test('query tanpa await terdeteksi', async (t) => {
  const { db } = await dbUji();
  bungkam(t);
  db.prepare('SELECT 1').get();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(db.lupaAwait.length, 1);
  db.lupaAwait.length = 0; // dikosongkan agar pemeriksaan saat exit tidak menggagalkan file ini
});

test('detektor dibatasi 100 catatan', async (t) => {
  const { db } = await dbUji();
  bungkam(t);
  for (let i = 0; i < 150; i++) db.prepare('SELECT 1').get();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(db.lupaAwait.length, 100);
  db.lupaAwait.length = 0;
});
