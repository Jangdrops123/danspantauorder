// Stres isolasi withTransaction(): dua (dan banyak) transaksi paralel tidak boleh saling
// menimpa sesi/koneksi (bug lama sebelum AsyncLocalStorage). Verifikasi:
//   1. Baris yang belum di-commit transaksi A tidak terlihat transaksi B / query biasa.
//   2. Banyak withTransaction paralel semuanya berhasil commit (tidak ada sesi yang hilang).
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');

test('withTransaction: tulisan yang belum commit tidak terlihat dari luar', async () => {
  const { db } = await dbUji();
  await db.exec('CREATE TABLE IF NOT EXISTS uji_iso (v integer)');

  let insertedResolve;
  const inserted = new Promise((r) => { insertedResolve = r; });
  let gateResolve;
  const gate = new Promise((r) => { gateResolve = r; });

  const tx = db.withTransaction(async (t) => {
    await t.prepare('INSERT INTO uji_iso (v) VALUES (?)').run(42);
    insertedResolve();
    await gate;
    return 'ok';
  });

  await inserted;
  // Saat transaksi A masih berjalan, query biasa (koneksi pool lain) tidak boleh melihat barisnya.
  const sebelum = await db.prepare('SELECT COUNT(*) AS n FROM uji_iso').get();
  assert.strictEqual(Number(sebelum.n), 0, 'baris belum commit terlihat dari luar');

  gateResolve();
  assert.strictEqual(await tx, 'ok');

  const sesudah = await db.prepare('SELECT COUNT(*) AS n FROM uji_iso').get();
  assert.strictEqual(Number(sesudah.n), 1, 'baris tidak ter-commit');
  await db.close();
});

test('withTransaction: 50 transaksi paralel semuanya commit (tanpa kehilangan sesi)', async () => {
  const { db } = await dbUji();
  await db.exec('CREATE TABLE IF NOT EXISTS uji_iso2 (v integer)');

  const N = 50;
  const hasil = await Promise.all(Array.from({ length: N }, (_, i) =>
    db.withTransaction(async (t) => {
      await t.prepare('INSERT INTO uji_iso2 (v) VALUES (?)').run(i);
      // jeda kecil agar koneksi/transaksi saling tumpang tindih
      await new Promise((r) => setTimeout(r, Math.random() * 20));
      const c = await t.prepare('SELECT COUNT(*) AS n FROM uji_iso2').get();
      return Number(c.n);
    })
  ));

  assert.strictEqual(hasil.length, N);
  for (const h of hasil) assert.ok(h >= 1 && h <= N, `jumlah tidak masuk akal: ${h}`);

  const akhir = await db.prepare('SELECT COUNT(*) AS n FROM uji_iso2').get();
  assert.strictEqual(Number(akhir.n), N, `seharusnya ${N} baris, dapat ${akhir.n}`);
  await db.close();
});
