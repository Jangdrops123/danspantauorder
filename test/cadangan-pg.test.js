// Backup harian (alat/cadangan-pg.js): nama file, rotasi 14, dan pg_dump/pg_restore sungguhan ke database sementara.
const test = require('node:test');
const { after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const c = require('../alat/cadangan-pg');
const { bukaDb } = require('../src/db');
const { bukaPool } = require('../src/db-pg');

const adaPgDump = fs.existsSync(path.join(c.PG_BIN, 'pg_dump.exe')) || fs.existsSync(path.join(c.PG_BIN, 'pg_dump'));
const lewati = adaPgDump ? false : 'pg_dump tidak ditemukan';
const dbSementara = `pantau_uji_cadangan_${process.pid}`;
const folderSementara = fs.mkdtempSync(path.join(os.tmpdir(), 'cadangan-pg-'));
let admin;

after(async () => {
  fs.rmSync(folderSementara, { recursive: true, force: true });
  if (!admin) return;
  await admin.exec(`DROP DATABASE IF EXISTS ${dbSementara} WITH (FORCE)`);
  await admin.tutup();
});

test('namaBerkas', () => {
  assert.strictEqual(c.namaBerkas(new Date(2026, 11, 7, 23, 5)), 'pantau-20261207.dump');
});

test('pilihHapus simpan 14 terbaru, abaikan file lain', () => {
  const dump = Array.from({ length: 16 }, (_, i) => `pantau-202612${String(i + 1).padStart(2, '0')}.dump`);
  const hapus = c.pilihHapus([...dump, 'catatan.txt', 'pantau-20261201.dump.tmp'].reverse());
  assert.deepStrictEqual(hapus.sort(), ['pantau-20261201.dump', 'pantau-20261202.dump']);
  assert.deepStrictEqual(c.pilihHapus(dump.slice(0, 3)), []);
});

test('cadangkan lalu uji pulih: jumlah baris sama', { skip: lewati }, async () => {
  admin = await bukaPool({ database: process.env.PGDATABASE_UJI || 'pantau_uji' });
  await admin.exec(`CREATE DATABASE ${dbSementara}`);
  const db = await bukaDb({ database: dbSementara }); // berisi data awal
  await db.tutup();
  const berkas = await c.cadangkan({ database: dbSementara, folder: folderSementara });
  assert.match(path.basename(berkas), /^pantau-\d{8}\.dump$/);
  assert.deepStrictEqual(await c.ujiPulih({ berkas, database: dbSementara }), { sama: true, beda: [] });
});

test('cadangkan gagal tidak meninggalkan file', { skip: lewati }, async () => {
  fs.writeFileSync(path.join(folderSementara, 'pantau-20200101.dump'), 'lama');
  await assert.rejects(c.cadangkan({ database: 'pantau_uji_tidak_ada_xyz', folder: folderSementara })); // tanpa-await: assert.rejects menunggu
  assert.deepStrictEqual(fs.readdirSync(folderSementara).filter((f) => f.endsWith('.tmp')), []);
  assert.strictEqual(fs.readFileSync(path.join(folderSementara, 'pantau-20200101.dump'), 'utf8'), 'lama');
});
