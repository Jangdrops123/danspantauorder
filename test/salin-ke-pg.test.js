const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { after } = require('node:test');
const pg = require('pg');
const s = require('../src/salin-ke-pg');
// Sumber salinan: skema SQLite beku (test/patokan), bukan src/db.js yang akan beralih ke PostgreSQL.
const dbPatokan = () => { const db = new DatabaseSync(':memory:'); db.exec(fs.readFileSync(path.join(__dirname, 'patokan', 'skema-sqlite.sql'), 'utf8')); return db; };

test('jenisPg ikut afinitas', () => {
  assert.strictEqual(s.jenisPg('INTEGER'), 'bigint');
  assert.strictEqual(s.jenisPg('REAL'), 'double precision');
  assert.strictEqual(s.jenisPg('TEXT'), 'text');
  assert.strictEqual(s.jenisPg(''), 'text');
});

test('klausaUrut pg pakai urutan byte dan NULL di depan', () => {
  assert.strictEqual(s.klausaUrut(['token'], { token: 'text' }, 'pg'), 'ORDER BY "token"::text COLLATE "C" NULLS FIRST');
  assert.strictEqual(s.klausaUrut(['token'], { token: 'text' }, 'sqlite'), 'ORDER BY "token" COLLATE BINARY');
});

test('samaSel', () => {
  assert.ok(s.samaSel(1733400000000, '1733400000000'));
  assert.ok(s.samaSel(0, 0.0));
  assert.ok(!s.samaSel(0.1 + 0.2, 0.3));
  assert.ok(s.samaSel(null, null));
  assert.ok(!s.samaSel(null, ''));
  assert.ok(!s.samaSel(0, null));
  assert.ok(s.samaSel(new Uint8Array([1, 2]), Buffer.from([1, 2])));
  assert.ok(!s.samaSel(new Uint8Array([1, 2]), Buffer.from([1, 3])));
});

test('cekTipe menemukan teks di kolom angka', async () => {
  const db = dbPatokan();
  db.exec("INSERT INTO unggahan (jenis, baris, pada) VALUES ('x', 'abc', '2026-12-05')");
  assert.deepStrictEqual(await s.cekTipe(db, 'unggahan'), [{ kolom: 'baris', jumlah: 1 }]);
});

test('urutan sqlite abaikan NOCASE kolom', () => {
  const db = dbPatokan();
  // sku unik tanpa beda huruf per perusahaan, jadi huruf besar/kecil yang sama ada di perusahaan berbeda
  for (const [k, p] of [['b', 1], ['A', 1], ['a', 2], ['B', 2]]) db.prepare("INSERT INTO sku_tunggu (sku, perusahaan_id, data, pada) VALUES (?, ?, '{}', 'x')").run(k, p);
  const jenis = { sku: 'text', perusahaan_id: 'bigint' };
  const urut = db.prepare('SELECT sku FROM sku_tunggu ' + s.klausaUrut(['sku'], jenis, 'sqlite')).all().map((r) => r.sku);
  assert.deepStrictEqual(urut, ['A', 'B', 'a', 'b']);
});

test('nomor urut ID ikut sqlite_sequence, bukan hanya MAX(id)', async () => {
  const db = dbPatokan();
  const tambah = () => db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('x', 'x')").run().lastInsertRowid;
  tambah(); const akhir = tambah();
  db.prepare('DELETE FROM unggahan WHERE id = ?').run(akhir);
  assert.strictEqual(await s.nomorAkhir(db, 'unggahan'), Number(akhir));
  db.exec('DELETE FROM unggahan');
  assert.strictEqual(await s.nomorAkhir(db, 'unggahan'), Number(akhir));
});

// Tujuan pindah: skema baru di database uji, dibuang setelah file tes selesai.
const klien = [];
let nSkema = 0;
async function klienUji() {
  const database = process.env.PGDATABASE_UJI || 'pantau_uji';
  const schema = `uji_pindah_${process.pid}_${++nSkema}`;
  const admin = new pg.Client({ database });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const c = new pg.Client({ database, options: `-c search_path=${schema},public` });
  await c.connect();
  klien.push({ admin, c, schema });
  return c;
}
after(async () => {
  for (const { admin, c, schema } of klien) {
    await c.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});

test('urutanTabel ikut skema, induk lebih dulu', () => {
  const urut = s.urutanTabel(fs.readFileSync(path.join(__dirname, '..', 'src', 'skema.sql'), 'utf8'));
  assert.strictEqual(urut.length, 75);
  assert.ok(urut.indexOf('orders') < urut.indexOf('order_items'));
  assert.ok(urut.indexOf('barang') < urut.indexOf('bundle_isi'));
});

test('pindahkan menyalin dan memvalidasi', async () => {
  const src = dbPatokan();
  src.exec(`INSERT INTO perusahaan (nama, dibuat) VALUES ('Utama', 'x'), ('kedua', 'x');
    INSERT INTO pengguna (username, nama, sandi, dibuat) VALUES ('Budi', 'B', 's', 'x');
    INSERT INTO orders (marketplace, no_pesanan, dibuat, diubah) VALUES ('shopee', 'AbC1', 'x', 'x');
    INSERT INTO order_items (order_id, sku) VALUES (1, 'K1');
    INSERT INTO barang (kode, dibuat) VALUES ('B1', 'x'), ('B2', 'x'), ('B3', 'x');
    INSERT INTO bundle_isi (bundle_id, barang_id, jumlah) VALUES (1, 3, 1), (1, 2, 2);`);
  for (const [k, p] of [['b', 1], ['A', 1], ['a', 2], ['B', 2]]) src.prepare("INSERT INTO sku_tunggu (sku, perusahaan_id, data, pada) VALUES (?, ?, '{}', 'x')").run(k, p);
  const client = await klienUji();
  const ringkas = await s.pindahkan(src, client);
  assert.strictEqual(ringkas.length, 75);
  assert.ok(ringkas.every((r) => r.isi === 'sama'));
  const urut = (await client.query('SELECT barang_id FROM bundle_isi ORDER BY urut')).rows.map((r) => Number(r.barang_id));
  assert.deepStrictEqual(urut, [3, 2]);
  assert.strictEqual((await client.query("SELECT COUNT(*) AS n FROM pengguna WHERE username = 'BUDI'")).rows[0].n, '1'); // citext
});

test('id lanjut setelah id terakhir', async () => {
  const src = dbPatokan();
  const tambah = () => src.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('x', 'x')").run().lastInsertRowid;
  tambah(); const akhir = Number(tambah());
  src.prepare('DELETE FROM unggahan WHERE id = ?').run(akhir);
  const client = await klienUji();
  await s.pindahkan(src, client);
  const baru = (await client.query("INSERT INTO unggahan (jenis, pada) VALUES ('y', 'y') RETURNING id")).rows[0].id;
  assert.strictEqual(Number(baru), akhir + 1);
});

const jumlahTabel = async (c) => (await c.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = current_schema()')).rows[0].n;

test('tujuan tidak kosong ditolak', async () => {
  const client = await klienUji();
  await client.query('CREATE TABLE sisa (x int)');
  await assert.rejects(s.pindahkan(dbPatokan(), client), /tidak kosong/); // tanpa-await: assert.rejects menunggu
  assert.strictEqual(await jumlahTabel(client), '1');
});

test('skema beda dibatalkan seluruhnya', async () => {
  const src = dbPatokan();
  src.exec('ALTER TABLE unggahan ADD COLUMN liar TEXT');
  const client = await klienUji();
  await assert.rejects(s.pindahkan(src, client), /Skema beda/); // tanpa-await: assert.rejects menunggu
  assert.strictEqual(await jumlahTabel(client), '0');
});
