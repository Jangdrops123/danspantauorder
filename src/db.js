const { AsyncLocalStorage } = require('node:async_hooks');
const { Pool, types } = require('pg');
// Buat PG mengembalikan angka (bukan string) agar cocok dengan perilaku SQLite.
types.setTypeParser(20, (v) => (v === null ? null : Number(v))); // bigint
try { types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); } catch (e) {} // numeric
try { types.setTypeParser(23, (v) => (v === null ? null : Number(v))); } catch (e) {} // int4 (sudah number, aman)
const fs = require('node:fs');
const path = require('node:path');

function buatPool() {
  return new Pool({
    host: process.env.PGHOST || '127.0.0.1',
    port: parseInt(process.env.PGPORT, 10) || 5432,
    database: process.env.PGDATABASE || 'pantau_order',
    user: process.env.PGUSER || 'hanif',
    password: process.env.PGPASSWORD || '',
    max: parseInt(process.env.PG_POOL_MAX, 10) || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
}

function konversiSql(sql) {
  return konversiPlaceholder(sql);
}

// ----- converter functions (unchanged) -----
function konversiGroupConcat(sql) {
  const out = [];
  let i = 0;
  const lower = sql.toLowerCase();
  while (i < sql.length) {
    const idx = lower.indexOf('group_concat', i);
    if (idx === -1) { out.push(sql.slice(i)); break; }
    const prev = idx > 0 ? sql[idx - 1] : '';
    if (/[A-Za-z0-9_]/.test(prev)) { out.push(sql.slice(i, idx + 12)); i = idx + 12; continue; }
    out.push(sql.slice(i, idx));
    let j = idx + 12;
    while (j < sql.length && /\s/.test(sql[j])) j++;
    if (sql[j] !== '(') { out.push(sql.slice(idx, j)); i = j; continue; }
    let inStr = false;
    let topLevelComma = -1;
    const startInner = j + 1;
    let pos = j;
    let depth = 0;
    let closeIdx = -1;
    while (pos < sql.length) {
      const c = sql[pos];
      if (inStr) {
        if (c === "'") {
          if (sql[pos + 1] === "'") { pos++; }
          else inStr = false;
        }
        pos++;
        continue;
      }
      if (c === "'") { inStr = true; pos++; continue; }
      if (c === '(') { depth++; pos++; continue; }
      if (c === ')') {
        depth--;
        if (depth === 0) { closeIdx = pos; break; }
        pos++;
        continue;
      }
      if (c === ',' && depth === 1 && topLevelComma === -1) {
        topLevelComma = pos;
      }
      pos++;
    }
    if (closeIdx === -1) { out.push(sql.slice(idx)); break; }
    const inner = sql.slice(startInner, closeIdx);
    let expr, sep;
    if (topLevelComma !== -1 && topLevelComma > startInner && topLevelComma < closeIdx) {
      expr = sql.slice(startInner, topLevelComma).trim();
      sep = sql.slice(topLevelComma + 1, closeIdx).trim();
    } else {
      expr = inner.trim();
      sep = null;
    }
    const replacement = sep ? `string_agg((${expr})::text, ${sep})` : `string_agg((${expr})::text, ',')`;
    out.push(replacement);
    i = closeIdx + 1;
  }
  return out.join('');
}

function konversiLike(sql) {
  let out = '';
  let i = 0;
  let inStr = false;
  while (i < sql.length) {
    const c = sql[i];
    if (inStr) {
      out += c;
      if (c === "'") {
        if (sql[i + 1] === "'") { out += sql[++i]; }
        else inStr = false;
      }
      i++;
      continue;
    }
    if (c === "'") { inStr = true; out += c; i++; continue; }
    if (/[Ll]/.test(c) && sql.slice(i, i + 4).toUpperCase() === 'LIKE') {
      const prev = i > 0 ? sql[i - 1] : '';
      const next = sql[i + 4] || '';
      if (!/[A-Za-z0-9_]/.test(prev) && !/[A-Za-z0-9_]/.test(next)) {
        if (prev.toUpperCase() !== 'I') {
          out += 'ILIKE';
          i += 4;
          continue;
        }
      }
    }
    out += c; i++;
  }
  return out;
}

function konversiPlaceholder(sql) {
  let out = '';
  let i = 0;
  let n = 1;
  let inStr = false;
  while (i < sql.length) {
    const c = sql[i];
    if (inStr) {
      out += c;
      if (c === "'") {
        if (sql[i + 1] === "'") { out += sql[++i]; }
        else inStr = false;
      }
      i++;
      continue;
    }
    if (c === "'") { inStr = true; out += c; i++; continue; }
    if (c === '?') { out += `$${n++}`; i++; continue; }
    out += c; i++;
  }
  out = konversiGroupConcat(out);
  out = out.replace(/\s+COLLATE\s+NOCASE/gi, '');
  out = konversiLike(out);
  return out;
}

const _idCache = new Map();
async function hasIdColumn(pool, table) {
  if (_idCache.has(table)) return _idCache.get(table);
  const r = await pool.query("SELECT 1 AS x FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'id' LIMIT 1", [table]);
  const v = !!(r.rows && r.rows.length);
  _idCache.set(table, v);
  return v;
}

// ----- hasIdColumn async cache -----
// (moved into db object closure)

// ----- bukaDb async -----
async function bukaDb(lokasi) {
  const pool = buatPool();
  await pool.query('CREATE EXTENSION IF NOT EXISTS citext');
  const skema = fs.readFileSync(path.join(__dirname, 'skema.sql'), 'utf8');
  await pool.query(skema);
  await pool.query(`INSERT INTO peran (kunci, nama, izin, tetap)
    VALUES ('admin', 'Admin', '[]', 1)
    ON CONFLICT (kunci) DO NOTHING`);
  if (process.env.PANTAU_TEST === '1') {
    const pc = (await pool.query('SELECT count(*) AS n FROM perusahaan')).rows[0].n;
    if (pc === 0) await pool.query("INSERT INTO perusahaan (nama, aktif, dibuat) VALUES ('Perusahaan Utama', 1, CURRENT_TIMESTAMP)");
  }

  try { await pool.query('CREATE INDEX IF NOT EXISTS ix_orders_status ON orders(status)'); } catch (e) { /* abaikan */ }
  try { await pool.query('CREATE INDEX IF NOT EXISTS ix_mutasi_stok_barang_id ON mutasi_stok(barang_id)'); } catch (e) { /* abaikan */ }

  // Transaksi milik satu permintaan disimpan di async context (AsyncLocalStorage), bukan di
  // variabel bersama: dua permintaan paralel tidak boleh saling menimpa sesi dan tumpukan
  // transaksinya. Tumpukan ini juga dipakai db.exec (SAVEPOINT / RELEASE / ROLLBACK TO).
  const konteks = new AsyncLocalStorage();
  // Sesi manual (BEGIN / COMMIT / SAVEPOINT lewat db.exec di luar withTransaction).
  // Sebelumnya satu koneksi bersama (shared) yang tidak aman untuk permintaan paralel.
  // Sekarang tiap rantai async (satu permintaan) mendapat koneksi sendiri via AsyncLocalStorage,
  // sehingga dua impor massal bersamaan tidak saling menimpa transaksinya.
  const manualCtx = new AsyncLocalStorage();
  // Tumpukan transaksi/savepoint (SQLite membolehkan SAVEPOINT tanpa BEGIN;
  // PostgreSQL tidak, jadi SAVEPOINT terluar diterjemahkan menjadi BEGIN ... COMMIT).
  const tumpuk = () => {
    const k = konteks.getStore();
    if (k) return k.posisi;
    const m = manualCtx.getStore();
    return m ? m.posisi : [];
  };

  const ambilSesi = async () => {
    const k = konteks.getStore();
    if (k) return k.client;
    let m = manualCtx.getStore();
    if (!m) {
      m = { client: null, posisi: [] };
      manualCtx.enterWith(m);
    }
    if (!m.client) m.client = await pool.connect();
    return m.client;
  };
  const lepasSesi = async () => {
    if (konteks.getStore()) return; // koneksi milik withTransaction: biar pemiliknya yang melepas
    const m = manualCtx.getStore();
    if (!m || !m.client) return;
    const c = m.client;
    m.client = null;
    try { c.release(); } catch (e) { /* abaikan */ }
  };
  const dalamTransaksi = () => tumpuk().some((p) => !p.mati);
  // Satu-satunya pintu untuk query biasa: pool, kecuali sedang di dalam transaksi.
  const koneksi = async () => (dalamTransaksi() ? await ambilSesi() : pool);
  const pemeriksa = { query: async (sql, params) => (await koneksi()).query(sql, params || []) };

  const db = {
    _pool: pool,
    _pengaturanCache: null,
    _peranCache: null,
    async query(sql, params) {
      const c = await koneksi();
      return c.query(konversiSql(sql), params || []);
    },
    prepare(sql) {
      const text = konversiSql(sql);
      return {
        async get(...params) {
          const c = await koneksi();
          let t = text;
          const mtab = text.match(/INSERT\s+INTO\s+"?(\w+)"?/i);
          const hasId = mtab ? await hasIdColumn(pemeriksa, mtab[1]) : false;
          if (hasId && /^\s*insert\b/i.test(t) && !/returning\b/i.test(t)) {
            t = t.replace(/;\s*$/, '') + ' RETURNING id';
          }
          const r = await c.query(t, params);
          return r.rows && r.rows.length ? r.rows[0] : undefined;
        },
        async all(...params) {
          const c = await koneksi();
          const r = await c.query(text, params);
          return r.rows;
        },
        async run(...params) {
          const c = await koneksi();
          let t = text;
          const mtab = text.match(/INSERT\s+INTO\s+"?(\w+)"?/i);
          const hasId = mtab ? await hasIdColumn(pemeriksa, mtab[1]) : false;
          if (hasId && /^\s*insert\b/i.test(t) && !/returning\b/i.test(t)) {
            t = t.replace(/;\s*$/, '') + ' RETURNING id';
          }
          const r = await c.query(t, params);
          const res = { changes: r.rowCount || 0 };
          if (r.rows && r.rows.length && r.rows[0] && r.rows[0].id !== undefined) {
            res.lastInsertRowid = r.rows[0].id;
          }
          return res;
        },
      };
    },
    async exec(sql) {
      const t = String(sql).trim();
      let posisi = tumpuk(); // tumpukan milik transaksi yang sedang berjalan di async context ini
      const mS = /^savepoint\s+(?:"?(\w+)"?)$/i.exec(t);
      const mRel = /^release\s+(?:savepoint\s+)?"?(\w+)"?$/i.exec(t);
      const mRb = /^rollback\s+to\s+(?:savepoint\s+)?"?(\w+)"?$/i.exec(t);

      // SAVEPOINT terluar: SQLite membolehkannya tanpa BEGIN, PostgreSQL tidak,
      // jadi diterjemahkan menjadi transaksi sungguhan.
      if (mS) {
        if (!dalamTransaksi()) {
          posisi.length = 0;                    // buang sisa entri yang sudah mati
          const c = await ambilSesi();
          posisi = tumpuk();
          try { await c.query('BEGIN'); } catch (e) { await lepasSesi(); throw e; }
          posisi.push({ nama: mS[1], root: true });
          return;
        }
        const c = await ambilSesi();
        posisi = tumpuk();
        try { await c.query(`SAVEPOINT ${mS[1]}`); } catch (e) { await lepasSesi(); throw e; }
        posisi.push({ nama: mS[1], root: false });
        return;
      }

      if (mRel) {
        const top = posisi[posisi.length - 1];
        if (!top) return;                       // tidak ada transaksi: tidak ada yang dilepas
        posisi.pop();
        if (top.mati) return;                   // sudah di-ROLLBACK, sisa RELEASE diabaikan
        const c = await ambilSesi();
        posisi = tumpuk();
        try { await c.query(top.root ? 'COMMIT' : `RELEASE SAVEPOINT ${top.nama}`); } catch (e) { await lepasSesi(); throw e; }
        if (!dalamTransaksi()) await lepasSesi();
        return;
      }

      if (mRb) {
        const top = posisi[posisi.length - 1];
        if (!top) return;
        const c = await ambilSesi();
        posisi = tumpuk();
        if (top.root) {
          // Batalkan transaksi terluar; RELEASE berikutnya (kalau ada) jadi no-op.
          try { await c.query('ROLLBACK'); } catch (e) { posisi.length = 0; await lepasSesi(); throw e; }
          posisi.pop();
          posisi.push({ nama: mRb[1], root: true, mati: true });
          await lepasSesi();
          return;
        }
        try { await c.query(`ROLLBACK TO SAVEPOINT ${mRb[1]}`); } catch (e) { await lepasSesi(); throw e; }
        return;
      }

      if (/^begin\b/i.test(t)) {
        posisi.length = 0;                      // buang sisa entri yang sudah mati
        const c = await ambilSesi();
        posisi = tumpuk();
        try { await c.query('BEGIN'); } catch (e) { await lepasSesi(); throw e; }
        posisi.push({ nama: '__begin', root: true });
        return;
      }

      if (/^commit\b/i.test(t) || /^rollback$/i.test(t)) {
        if (!dalamTransaksi()) return;          // tidak ada transaksi milik db ini
        const c = await ambilSesi();
        posisi = tumpuk();
        try { await c.query(/^commit\b/i.test(t) ? 'COMMIT' : 'ROLLBACK'); } catch (e) { posisi.length = 0; await lepasSesi(); throw e; }
        posisi.length = 0;
        await lepasSesi();
        return;
      }

      // Statement biasa: pool (atau sesi kalau sedang di dalam transaksi).
      await (await koneksi()).query(sql);
    },
    async withTransaction(cb) {
      const client = await pool.connect();
      // Selama transaksi, db.exec / db.prepare ikut memakai koneksi transaksi ini
      // supaya BEGIN / SAVEPOINT / RELEASE dan semua tulisan berada di sesi yang sama.
      const k = { client, posisi: [{ nama: '__tx', root: true }] };
      try {
        await client.query('BEGIN');
        const tx = {
          _client: client,
          async query(sql, params) {
            const text = konversiSql(sql);
            return client.query(text, params || []);
          },
          prepare(sql) {
            const text = konversiSql(sql);
            return {
              async get(...params) {
                let t = text;
                const mtab = text.match(/INSERT\s+INTO\s+"?(\w+)"?/i);
                const hasId = mtab ? await hasIdColumn(tx, mtab[1]) : false;
                if (hasId && /^\s*insert\b/i.test(t) && !/returning\b/i.test(t)) {
                  t = t.replace(/;\s*$/, '') + ' RETURNING id';
                }
                const r = await client.query(t, params);
                return r.rows && r.rows.length ? r.rows[0] : undefined;
              },
              async all(...params) {
                const r = await client.query(text, params);
                return r.rows;
              },
              async run(...params) {
                let t = text;
                const mtab = text.match(/INSERT\s+INTO\s+"?(\w+)"?/i);
                const hasId = mtab ? await hasIdColumn(tx, mtab[1]) : false;
                if (hasId && /^\s*insert\b/i.test(t) && !/returning\b/i.test(t)) {
                  t = t.replace(/;\s*$/, '') + ' RETURNING id';
                }
                const r = await client.query(t, params);
                const res = { changes: r.rowCount || 0 };
                if (r.rows && r.rows.length && r.rows[0] && r.rows[0].id !== undefined) {
                  res.lastInsertRowid = r.rows[0].id;
                }
                return res;
              },
            };
          },
          async exec(sql) { await client.query(sql); },
        };
        const r = await konteks.run(k, () => cb(tx));
        await client.query('COMMIT');
        return r;
      } catch (e) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw e;
      } finally {
        client.release();
      }
    },
    // cache helpers
    _cachePengaturan() { return this._pengaturanCache; },
    async ambilPengaturan() {
      if (this._pengaturanCache) return this._pengaturanCache;
      const r = await this.query('SELECT kunci, nilai FROM pengaturan');
      const out = {};
      for (const row of r.rows) out[row.kunci] = row.nilai;
      this._pengaturanCache = out;
      return out;
    },
    async nilaiPengaturan(k) {
      const p = await this.ambilPengaturan();
      return p ? p[String(k)] : undefined;
    },
    async simpanPengaturan(k, v) {
      await this.query('INSERT INTO pengaturan (kunci, nilai) VALUES (?, ?) ON CONFLICT (kunci) DO UPDATE SET nilai = EXCLUDED.nilai', [k, String(v)]);
      if (this._pengaturanCache) this._pengaturanCache[String(k)] = String(v);
    },
    async close() {
      try { await lepasSesi(); } catch (e) { /* abaikan */ }
      await pool.end();
    },
  };

  // attach peran cache placeholder (layanan-peran uses db._peranCache)
  return db;
}

const DAFTAR_TEMA = ['aurora', 'kosmik'];

// Standalone helpers (backward compat, async)
async function ambilPengaturan(db) { return db.ambilPengaturan(); }
async function nilaiPengaturan(db, k) { return db.nilaiPengaturan(k); }
async function simpanPengaturan(db, k, v) { return db.simpanPengaturan(k, v); }
async function transaksi(db, fn) { return db.withTransaction(fn); }

function tambahKolom(db, tabel, kolom, tipe) { return false; }

module.exports = { bukaDb, tambahKolom, ambilPengaturan, nilaiPengaturan, simpanPengaturan, DAFTAR_TEMA, transaksi, withTransaction: (db, fn) => db.withTransaction(fn) };
