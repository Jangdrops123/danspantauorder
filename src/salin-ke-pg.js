// Hari pindah: backup SQLite, lalu salin ke database aplikasi PostgreSQL yang kosong. Tabel dibuat dari src/skema.sql,
// data disalin dan dibuktikan identik sel per sel dalam satu transaksi.
// Jalankan: node --env-file=.env src/salin-ke-pg.js   (tujuan PGDATABASE_APLIKASI; koneksi dari PGHOST PGPORT PGUSER PGPASSWORD)

const q = (n) => `"${String(n).replace(/"/g, '""')}"`;

/** Tipe PostgreSQL menurut aturan afinitas SQLite. */
function jenisPg(tipe) {
  const t = String(tipe || '').toUpperCase();
  if (t.includes('INT')) return 'bigint';
  if (/CHAR|CLOB|TEXT/.test(t)) return 'text';
  if (t.includes('BLOB')) return 'bytea';
  if (/REAL|FLOA|DOUB/.test(t)) return 'double precision';
  return 'text';
}

const kolom = (db, tabel) => db.prepare(`PRAGMA table_info(${q(tabel)})`).all();
const kolomPk = (db, tabel) => kolom(db, tabel).filter((k) => k.pk > 0).sort((a, b) => a.pk - b.pk).map((k) => k.name);
const kolomIndeks = (db, nama) => db.prepare(`PRAGMA index_info(${q(nama)})`).all().sort((a, b) => a.seqno - b.seqno).map((k) => k.name);
const daftar = (nama) => nama.map(q).join(', ');

const kolomUrut = (db, tabel) => {
  const pk = kolomPk(db, tabel);
  return pk.length ? pk : kolom(db, tabel).map((k) => k.name);
};

/** Urutan yang sama di dua sisi: urut byte (SQLite BINARY = PostgreSQL "C", mengabaikan NOCASE kolom) dan NULL di depan. */
function klausaUrut(nama, jenis, sisi) {
  return 'ORDER BY ' + nama.map((n) => {
    if (sisi === 'pg') return `${q(n)}${jenis[n] === 'text' ? '::text COLLATE "C"' : ''} NULLS FIRST`; // ::text: citext mengabaikan COLLATE
    return `${q(n)}${jenis[n] === 'text' ? ' COLLATE BINARY' : ''}`;
  }).join(', ');
}

/** ID terakhir yang pernah dipakai: AUTOINCREMENT tidak memakai ulang ID baris yang sudah dihapus. */
function nomorAkhir(db, tabel) {
  const max = db.prepare(`SELECT MAX("id") AS n FROM ${q(tabel)}`).get().n || 0;
  const ada = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_sequence'").get();
  const seq = ada ? db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(tabel)?.seq || 0 : 0;
  return Math.max(max, seq);
}

const bytes = (v) => v instanceof Uint8Array;

function samaSel(a, b) {
  if (a === null || b === null) return a === b;
  if (bytes(a) || bytes(b)) return bytes(a) && bytes(b) && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
  const angka = (v) => typeof v === 'number' || typeof v === 'bigint';
  if (angka(a) !== angka(b)) return String(a) === String(b); // bigint dari pg datang sebagai teks
  return a === b || (angka(a) && String(a) === String(b));
}

const IZIN = { bigint: ['integer'], 'double precision': ['integer', 'real'], text: ['text'], bytea: ['blob'] };

function cekTipe(db, tabel) {
  return kolom(db, tabel).map((k) => {
    const izin = [...IZIN[jenisPg(k.type)], 'null'].map((t) => `'${t}'`).join(', ');
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM ${q(tabel)} WHERE typeof(${q(k.name)}) NOT IN (${izin})`).get();
    return { kolom: k.name, jumlah: n };
  }).filter((r) => r.jumlah > 0);
}

/** Nama tabel menurut urutan CREATE TABLE di skema aplikasi (tabel induk kunci asing lebih dulu). */
function urutanTabel(skemaSql) {
  return [...skemaSql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
}

const tambahan = { bundle_isi: ['urut'] }; // kolom yang hanya ada di PostgreSQL; urut = rowid SQLite
const pilihSqlite = (t) => `SELECT *${tambahan[t] ? ', rowid AS urut' : ''} FROM ${q(t)}`;

/**
 * Salin semua tabel dari src (SQLite) ke skema aktif client (current_schema), yang harus kosong.
 * Satu transaksi: galat apa pun (termasuk validasi) membatalkan semuanya, juga pembuatan tabel.
 */
async function pindahkan(src, client) {
  const fs = require('node:fs');
  const path = require('node:path');
  const skemaSql = fs.readFileSync(path.join(__dirname, 'skema.sql'), 'utf8');
  const tabelDi = async () => (await client.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'")).rows.map((r) => r.t);
  const ada = await tabelDi();
  if (ada.length) throw new Error(`Database tujuan tidak kosong (${ada.length} tabel). Pindah hanya ke database baru yang kosong.`);
  const tabel = src.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);

  await client.query('BEGIN');
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS citext SCHEMA public');
    await client.query(skemaSql);

    // Bentuk harus sama persis (selain kolom tambahan), sebelum satu baris pun disalin.
    const kolomPg = new Map();
    for (const r of (await client.query('SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = current_schema()')).rows) {
      if (!kolomPg.has(r.t)) kolomPg.set(r.t, []);
      kolomPg.get(r.t).push(r.c);
    }
    const beda = [];
    for (const t of new Set([...tabel, ...kolomPg.keys()])) {
      const a = tabel.includes(t) ? [...kolom(src, t).map((k) => k.name), ...(tambahan[t] || [])] : [];
      const b = kolomPg.get(t) || [];
      const hanyaA = a.filter((k) => !b.includes(k));
      const hanyaB = b.filter((k) => !a.includes(k));
      if (hanyaA.length || hanyaB.length) beda.push(`${t}: hanya di SQLite [${hanyaA.join(', ')}], hanya di PostgreSQL [${hanyaB.join(', ')}]`);
    }
    if (beda.length) throw new Error(`Skema beda, tidak ada yang disalin:\n${beda.join('\n')}`);

    // Data, nilai apa adanya, induk lebih dulu.
    for (const t of urutanTabel(skemaSql)) {
      const nama = [...kolom(src, t).map((k) => k.name), ...(tambahan[t] || [])];
      const ukuran = Math.min(500, Math.floor(60000 / nama.length)); // batas 65535 parameter per query
      const baris = src.prepare(pilihSqlite(t)).all();
      for (let i = 0; i < baris.length; i += ukuran) {
        const potong = baris.slice(i, i + ukuran);
        const nilai = potong.flatMap((r) => nama.map((n) => (bytes(r[n]) ? Buffer.from(r[n]) : r[n])));
        const tempat = potong.map((_, b) => `(${nama.map((__, k) => `$${b * nama.length + k + 1}`).join(', ')})`).join(', ');
        await client.query(`INSERT INTO ${q(t)} (${daftar(nama)}) VALUES ${tempat}`, nilai);
      }
    }

    // Nomor urut identity melanjutkan nilai terakhir SQLite (termasuk ID yang sudah dihapus).
    const identity = (await client.query("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND is_identity = 'YES'")).rows;
    for (const { t, c } of identity) {
      const akhir = c === 'id' ? nomorAkhir(src, t) : (src.prepare(`SELECT MAX(rowid) AS n FROM ${q(t)}`).get().n || 0);
      if (akhir > 0) await client.query('SELECT setval(pg_get_serial_sequence(quote_ident(current_schema()) || \'.\' || quote_ident($1), $2), $3)', [t, c, akhir]);
    }

    // Validasi: daftar tabel, jumlah baris, isi per sel.
    const tabelPg = await tabelDi();
    const lebih = tabelPg.filter((t) => !tabel.includes(t));
    const kurang = tabel.filter((t) => !tabelPg.includes(t));
    if (lebih.length || kurang.length) beda.push(`Daftar tabel beda. Hanya di PostgreSQL: ${lebih.join(', ') || '-'}; hanya di SQLite: ${kurang.join(', ') || '-'}`);
    const ringkas = [];
    for (const t of tabel) {
      const nSqlite = src.prepare(`SELECT COUNT(*) AS n FROM ${q(t)}`).get().n;
      const nPg = Number((await client.query(`SELECT COUNT(*) AS n FROM ${q(t)}`)).rows[0].n);
      if (nSqlite !== nPg) beda.push(`${t}: jumlah baris SQLite ${nSqlite}, PostgreSQL ${nPg}`);
      const nama = [...kolom(src, t).map((k) => k.name), ...(tambahan[t] || [])];
      const jenis = Object.fromEntries(kolom(src, t).map((k) => [k.name, jenisPg(k.type)]));
      const urut = kolomUrut(src, t);
      const a = src.prepare(`${pilihSqlite(t)} ${klausaUrut(urut, jenis, 'sqlite')}`).all();
      const b = (await client.query(`SELECT * FROM ${q(t)} ${klausaUrut(urut, jenis, 'pg')}`)).rows;
      let selBeda = 0;
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        for (const n of nama) {
          if (samaSel(a[i][n], b[i][n])) continue;
          selBeda++;
          beda.push(`${t} [${urut.map((u) => `${u}=${a[i][u]}`).join(', ')}] kolom ${n}: SQLite ${JSON.stringify(a[i][n])}, PostgreSQL ${JSON.stringify(b[i][n])}`);
        }
      }
      ringkas.push({ tabel: t, 'baris SQLite': nSqlite, 'baris PostgreSQL': nPg, isi: nSqlite === nPg && !selBeda ? 'sama' : 'BEDA' });
    }
    if (beda.length) {
      console.table(ringkas);
      throw new Error(`Validasi gagal (${beda.length} beda), semua dibatalkan. Contoh:\n${beda.slice(0, 20).join('\n')}`);
    }
    await client.query('COMMIT');
    return ringkas;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

async function jalankan() {
  const fs = require('node:fs');
  const path = require('node:path');
  const { DatabaseSync } = require('node:sqlite');
  const pg = require('pg');
  const { cekNamaDb } = require('./db-pg');
  const database = process.env.PGDATABASE_APLIKASI;
  cekNamaDb(database);

  // 1. Backup dari database yang sedang dipakai (read-only, ikut isi WAL), lalu semua dibaca dari backup itu.
  const folderData = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const folderCadangan = path.join(folderData, 'cadangan');
  fs.mkdirSync(folderCadangan, { recursive: true });
  const w = new Date();
  const dua = (n) => String(n).padStart(2, '0');
  const lokasiBackup = path.join(folderCadangan, `pantau-order-${w.getFullYear()}${dua(w.getMonth() + 1)}${dua(w.getDate())}-${dua(w.getHours())}${dua(w.getMinutes())}${dua(w.getSeconds())}.db`);
  const asal = new DatabaseSync(path.join(folderData, 'pantau-order.db'), { readOnly: true });
  asal.exec(`VACUUM INTO '${lokasiBackup.replace(/'/g, "''")}'`);
  asal.close();
  console.log(`Backup: ${lokasiBackup}`);
  const src = new DatabaseSync(lokasiBackup, { readOnly: true });
  const client = new pg.Client({ database });
  try {
    // 2. Data yang tidak cocok tipe kolomnya akan ditolak PostgreSQL: berhenti sebelum menulis apa pun.
    const tabel = src.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
    const salahTipe = tabel.flatMap((t) => cekTipe(src, t).map((r) => `${t}.${r.kolom}: ${r.jumlah} baris`));
    if (salahTipe.length) throw new Error(`Isi tidak cocok dengan tipe kolom, tidak ada yang disalin:\n${salahTipe.join('\n')}`);
    await client.connect();
    const ringkas = await pindahkan(src, client);
    console.table(ringkas);
    console.log(`Berhasil: ${ringkas.length} tabel ke database ${database}, semua jumlah baris dan isi per sel sama.`);
  } finally {
    await client.end();
    src.close();
  }
}

module.exports = { jalankan, pindahkan, urutanTabel, nomorAkhir, jenisPg, kolomUrut, klausaUrut, samaSel, cekTipe };

if (require.main === module) jalankan().catch((e) => {
  // Gagal konek (mis. ECONNREFUSED) datang sebagai AggregateError tanpa pesan.
  console.error(e.message || `Tidak bisa terhubung ke PostgreSQL (${e.code || e}). Cek PostgreSQL berjalan dan isi .env.`);
  process.exitCode = 1;
});
