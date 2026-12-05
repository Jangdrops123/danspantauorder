// Lapisan database PostgreSQL: antarmuka sama dengan src/db.js (prepare().get/all/run, exec), tetapi async sungguhan.
const { AsyncLocalStorage } = require('node:async_hooks');
const { Pool, types } = require('pg');

// int8 dan numeric kembali sebagai angka (seperti SQLite), boolean sebagai 1/0.
const tipe = {
  getTypeParser: (oid, format) => {
    if (oid === 20 || oid === 1700) return Number;
    if (oid === 16) return (v) => (v === 't' ? 1 : 0);
    return types.getTypeParser(oid, format);
  },
};

/** `?` -> `$1, $2, …`; teks '…', "…" dan komentar `-- …` dilewati. */
function terjemah(sql) {
  let hasil = '', n = 0, i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; } // '' di dalam teks
        j++;
      }
      hasil += sql.slice(i, j + 1); i = j + 1;
    } else if (c === '-' && sql[i + 1] === '-') {
      let j = sql.indexOf('\n', i); if (j < 0) j = sql.length;
      hasil += sql.slice(i, j); i = j;
    } else if (c === '?') { hasil += `$${++n}`; i++; } else { hasil += c; i++; }
  }
  return hasil;
}

// Promise hasil query. `then` dipanggil oleh await / .then / .catch / .finally; yang tidak pernah dipanggil = lupa await.
class Janji extends Promise {
  static get [Symbol.species]() { return Promise; }
  then(...a) { this.dipakai = true; return super.then(...a); }
}

/** Buka pool. `database` dari pemanggil (tidak jatuh ke PGDATABASE bila diisi). Host/port/user/sandi dari PG*. */
async function bukaPool({ database, schema } = {}) {
  if (schema && !/^[A-Za-z0-9_]+$/.test(schema)) throw new Error(`Nama skema tidak valid: ${schema}`);
  // Lewat parameter startup (bukan SET) supaya tidak ada query yang berebut dengan query pertama pemakai.
  const options = `-c lock_timeout=30s${schema ? ` -c search_path=${schema},public` : ''}`;
  const pool = new Pool({ max: 10, types: tipe, options, ...(database ? { database } : {}) });
  pool.on('error', () => {}); // koneksi menganggur putus: pool membuat yang baru saat dibutuhkan

  const als = new AsyncLocalStorage();
  const lupaAwait = [];
  const aktif = process.env.DETEKTOR_AWAIT === '1'; // dibaca sekali; stack per query itu mahal
  let periksa = [];
  const janji = (kerja) => {
    const p = new Janji((ok) => ok(kerja()));
    if (!aktif) return p;
    p.asal = new Error('Query tanpa await').stack;
    if (!periksa.length) {
      setImmediate(() => {
        for (const q of periksa) if (!q.dipakai) { console.error('Query tanpa await', q.asal); lupaAwait.push(q.asal); }
        if (lupaAwait.length > 100) lupaAwait.splice(0, lupaAwait.length - 100); // paling baru yang disimpan
        periksa = [];
      });
    }
    periksa.push(p);
    return p;
  };
  const exe = () => als.getStore()?.client ?? pool;

  return {
    lupaAwait,
    _pool: pool, _als: als,
    prepare(sql) {
      const teks = terjemah(sql);
      const sisip = /^\s*INSERT\b/i.test(teks) && !/\bRETURNING\b/i.test(teks);
      return {
        get: (...p) => janji(async () => (await exe().query({ text: teks, values: p })).rows[0]),
        all: (...p) => janji(async () => (await exe().query({ text: teks, values: p })).rows),
        run: (...p) => janji(async () => {
          const r = await exe().query({ text: sisip ? `${teks} RETURNING *` : teks, values: p });
          const b = sisip ? r.rows[0] : undefined;
          return { changes: r.rowCount, lastInsertRowid: b && 'id' in b ? Number(b.id) : 0 };
        }),
      };
    },
    exec: (sql) => janji(async () => { await exe().query(sql); }),
    tutup: () => pool.end(),
  };
}

/** Beberapa perubahan sekaligus: gagal satu, batal semua. Di dalam transaksi menjadi SAVEPOINT bersarang. */
async function transaksi(db, kerja) {
  const dalam = db._als.getStore();
  if (dalam) return titikSimpan(db, `sp_${++dalam.n}`, kerja);
  const client = await db._pool.connect();
  try {
    await client.query('BEGIN');
    let hasil;
    try {
      hasil = await db._als.run({ client, n: 0 }, kerja);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
    return hasil;
  } finally {
    client.release();
  }
}

/** Bagian transaksi yang bisa dibatalkan sendiri. Di luar transaksi = transaksi biasa. */
async function titikSimpan(db, nama, kerja) {
  if (!/^[a-z_]+$/.test(nama)) throw new Error(`Nama titik simpan tidak valid: ${nama}`);
  const dalam = db._als.getStore();
  if (!dalam) return transaksi(db, kerja);
  const q = (s) => dalam.client.query(s);
  await q(`SAVEPOINT ${nama}`);
  try {
    const hasil = await kerja();
    await q(`RELEASE ${nama}`);
    return hasil;
  } catch (e) {
    await q(`ROLLBACK TO ${nama}`);
    await q(`RELEASE ${nama}`);
    throw e;
  }
}

module.exports = { bukaPool, terjemah, transaksi, titikSimpan };
