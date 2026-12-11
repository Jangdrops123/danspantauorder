// Skema PostgreSQL (src/skema.sql) dibandingkan dengan patokan skema SQLite sebelum Fase 2.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const auth = require('../src/auth');
/** Tipe SQLite (patokan) -> tipe PostgreSQL yang dipakai saat pindah. */
function jenisPg(tipe) {
  const t = String(tipe || '').toUpperCase();
  if (t.includes('INT')) return 'bigint';
  if (/CHAR|CLOB|TEXT/.test(t)) return 'text';
  if (t.includes('BLOB')) return 'bytea';
  if (/REAL|FLOA|DOUB/.test(t)) return 'double precision';
  return 'text';
}

const NOCASE = ['pengguna.username', 'orders.no_pesanan', 'orders.resi', 'toko.nama', 'lokasi.kode', 'pemasok.nama', 'kas_akun.nama',
  'biaya_kategori.nama', 'pola_bagi.nama', 'perusahaan.nama', 'barang.kode', 'desty_retur.no_pesanan', 'desty_retur.resi_retur', 'sku_tunggu.sku'];

test('kolom sama dengan patokan SQLite', async () => {
  const { db } = await dbUji();
  const patokan = require('./patokan/kolom-sqlite.json');
  const pg = await db.prepare(`SELECT table_name AS t, column_name AS c, data_type AS d, udt_name AS u FROM information_schema.columns WHERE table_schema = current_schema() ORDER BY 1, ordinal_position`).all();
  const harap = Object.entries(patokan).flatMap(([t, kolom]) => kolom.map((k) => `${t}.${k.name} ${NOCASE.includes(`${t}.${k.name}`) ? 'citext' : jenisPg(k.type)}`));
  harap.push('bundle_isi.urut bigint');
  const ada = pg.map((r) => `${r.t}.${r.c} ${r.d === 'USER-DEFINED' ? r.u : r.d}`);
  assert.deepStrictEqual(ada.sort(), harap.sort());
});

test('username citext unik', async () => {
  const { db } = await dbUji();
  await auth.buatPengguna(db, { username: 'Budi', nama: 'B', sandi: 'rahasia123', peran: 'karyawan' });
  await assert.rejects(auth.buatPengguna(db, { username: 'budi', nama: 'B', sandi: 'rahasia123', peran: 'karyawan' }), /sudah dipakai/); // tanpa-await: assert.rejects yang menunggu promise ini
});

test('data awal sama dengan SQLite', async () => {
  const { db } = await dbUji();
  // angka dari bukaDb(':memory:') SQLite pada 2026-12-06; tabel lain kosong
  for (const [t, n] of Object.entries({ peran: 2, biaya_kategori: 13, perusahaan: 1, pengaturan: 55 }))
    assert.strictEqual((await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).n, n, t);
});

test('NOT NULL dan kunci primer sama dengan patokan SQLite', async () => {
  const { db } = await dbUji();
  const patokan = require('./patokan/kolom-sqlite.json');
  const kolom = await db.prepare('SELECT table_name AS t, column_name AS c, is_nullable AS n FROM information_schema.columns WHERE table_schema = current_schema()').all();
  const pk = await db.prepare("SELECT k.table_name AS t, k.column_name AS c FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage k USING (constraint_schema, constraint_name) WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = current_schema()").all();
  const harapWajib = Object.entries(patokan).flatMap(([t, ks]) => ks.filter((k) => k.notnull || k.pk > 0).map((k) => `${t}.${k.name}`));
  const harapPk = Object.entries(patokan).flatMap(([t, ks]) => ks.filter((k) => k.pk > 0).map((k) => `${t}.${k.name}`));
  assert.deepStrictEqual(kolom.filter((r) => r.n === 'NO' && !(r.t === 'bundle_isi' && r.c === 'urut')).map((r) => `${r.t}.${r.c}`).sort(), harapWajib.sort());
  assert.deepStrictEqual(pk.map((r) => `${r.t}.${r.c}`).sort(), harapPk.sort());
});
