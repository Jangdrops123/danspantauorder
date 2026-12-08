// Lapisan database PostgreSQL: antarmuka sama dengan src/db.js (prepare().get/all/run, exec), tetapi async sungguhan.
const { AsyncLocalStorage } = require('node:async_hooks');
const { Pool, types } = require('pg');
const { NAMA_MP } = require('./marketplace');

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

/** Nama database wajib ada dan bukan cadangan; dipanggil sebelum koneksi apa pun dibuka. */
function cekNamaDb(nama) {
  if (!nama || typeof nama !== 'string') throw new Error('Nama database wajib diisi (tidak boleh jatuh ke PGDATABASE).');
  if (nama === 'pantau_cadangan') throw new Error('Database cadangan tidak boleh dipakai.');
}

/** Buka pool. `database` dari pemanggil (tidak jatuh ke PGDATABASE bila diisi). Host/port/user/sandi dari PG*. */
async function bukaPool({ database, schema } = {}) {
  cekNamaDb(database);
  if (schema && !/^[A-Za-z0-9_]+$/.test(schema)) throw new Error(`Nama skema tidak valid: ${schema}`);
  // Lewat parameter startup (bukan SET) supaya tidak ada query yang berebut dengan query pertama pemakai.
  const options = `-c lock_timeout=30s${schema ? ` -c search_path=${schema},public` : ''}`;
  const pool = new Pool({ max: 10, types: tipe, options, database, connectionTimeoutMillis: 30000 });
  pool.on('error', (e) => console.error('Koneksi database:', e.message)); // koneksi menganggur putus: pool membuat yang baru saat dibutuhkan

  const als = new AsyncLocalStorage();
  const lupaAwait = [];
  const aktif = process.env.DETEKTOR_AWAIT === '1'; // dibaca sekali; stack per query itu mahal
  let periksa = [];
  const janji = (kerja) => {
    const p = new Janji((ok) => ok(kerja().catch(rapikanGalat)));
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
  const exe = () => {
    const t = als.getStore();
    if (t?.selesai) throw new Error('Query dijalankan setelah transaksi sudah selesai (kerja tertunda dari dalam transaksi).');
    return t?.client ?? pool;
  };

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
          const b = sisip ? r.rows[r.rows.length - 1] : undefined; // seperti SQLite: baris terakhir yang disisipkan
          return { changes: r.rowCount, lastInsertRowid: b && 'id' in b ? Number(b.id) : 0 };
        }),
      };
    },
    exec: (sql) => janji(async () => { await exe().query(sql); }),
    tutup: () => pool.end(),
  };
}

const PESAN_SIBUK = 'Data sedang dipakai pengguna lain, silakan coba lagi.';

/**
 * Pelanggaran UNIQUE (23505) pada alur "cek belum dipakai lalu sisip" yang kalah balapan: pesannya sama dengan pesan
 * pengecekannya. Kunci = nama constraint; fungsi menerima nilai kunci dari `detail` galat ({ kolom: nilai }).
 */
const PESAN_UNIK = {
  pengguna_username_key: () => 'Username itu sudah dipakai.',
  kas_akun_nama_key: (k) => `Akun "${k.nama}" sudah ada.`,
  biaya_kategori_nama_key: (k) => `Kategori "${k.nama}" sudah ada.`,
  perusahaan_nama_key: (k) => `Perusahaan "${k.nama}" sudah ada.`,
  karyawan_nip_key: (k) => `Nomor karyawan ${k.nip} sudah dipakai.`,
  lokasi_kode_key: (k) => `Lokasi "${k.kode}" sudah ada.`,
  toko_marketplace_nama_key: (k) => `Toko ${NAMA_MP[k.marketplace]} bernama "${k.nama}" sudah ada.`,
  pemasok_nama_key: (k) => `Pemasok "${k.nama}" sudah ada.`,
  pola_bagi_nama_key: (k) => `Pembagian "${k.nama}" sudah ada.`,
};

/** `detail` 23505 berbentuk "Key (a, b)=(x, y) already exists." (teks di luar kurung mengikuti bahasa server). */
function nilaiKunci(detail) {
  const m = /\(([^)]*)\)=\((.*)\)/s.exec(detail || '');
  if (!m) return null;
  const kolom = m[1].split(', '), nilai = m[2].split(', ');
  // kolom terakhir (nama) boleh memuat ", ": sisanya digabung lagi
  return Object.fromEntries(kolom.map((k, i) => [k, i < kolom.length - 1 ? nilai[i] : nilai.slice(i).join(', ')]));
}

function rapikanGalat(e) {
  // Pool penuh sampai connectionTimeoutMillis: galat pg tanpa kode; diberi kode lock_timeout supaya keluar sebagai 409.
  if (e && !e.code && /timeout exceeded when trying to connect/.test(e.message)) e.code = '55P03';
  // Database tidak terjangkau / koneksi putus: tanpa kode akan dianggap galat isian (400); diberi kode koneksi supaya 500.
  if (e && !e.code && /^Connection terminated/.test(e.message)) e.code = '08006';
  const k = e && e.code === '23505' && PESAN_UNIK[e.constraint] && nilaiKunci(e.detail);
  if (k) { e.message = PESAN_UNIK[e.constraint](k); e.pesanUnik = true; } // kode dan constraint tetap; detail tak terbaca: tetap 500
  throw e;
}

/** Kunci baris `ids` di `tabel` (FOR UPDATE) sampai transaksi selesai. Urut id naik supaya dua pengunci tidak saling tunggu. */
async function kunciBaris(db, tabel, ids) {
  if (!/^[a-z_]+$/.test(tabel)) throw new Error(`Nama tabel tidak valid: ${tabel}`);
  const t = db._als.getStore();
  if (!t || t.selesai) throw new Error('kunciBaris harus di dalam transaksi');
  if (ids == null) throw new Error('kunciBaris: ids wajib diisi (pakai [] bila memang tidak ada yang dikunci).');
  const daftar = [].concat(ids);
  if (!daftar.length) return;
  await db.prepare(`SELECT id FROM ${tabel} WHERE id = ANY(?::bigint[]) ORDER BY id FOR UPDATE`).all(daftar);
}

/** Kunci baris dokumen `ids` di `tabel`, lalu jalankan `kerja`. Di luar transaksi: `kerja` dibungkus transaksi baru. */
async function denganKunci(db, tabel, ids, kerja) {
  if (!db._als.getStore()) return transaksi(db, async () => await denganKunci(db, tabel, ids, kerja));
  await kunciBaris(db, tabel, [].concat(ids).map((x) => parseInt(x, 10)).filter((x) => x > 0)); // id tak sah: tak ada yang dikunci, pesan "tidak ditemukan" tetap dari kerja
  return kerja();
}

/** Beberapa perubahan sekaligus: gagal satu, batal semua. Di dalam transaksi menjadi SAVEPOINT bersarang. */
async function transaksi(db, kerja) {
  const dalam = db._als.getStore();
  if (dalam) return titikSimpan(db, `sp_${++dalam.n}`, kerja);
  const client = await db._pool.connect().catch(rapikanGalat);
  const toko = { client, n: 0, selesai: false };
  let rusak; // bila BEGIN atau ROLLBACK gagal, client dibuang (release(galat)) supaya tidak kembali ke pool dalam keadaan tak menentu
  const abaikan = () => {}; // putus saat dipegang: ditangani lewat galat query berikutnya; dilepas lagi di finally
  client.on('error', abaikan);
  try {
    try { await client.query('BEGIN'); } catch (e) { rusak = e; rapikanGalat(e); }
    let hasil;
    try {
      hasil = await db._als.run(toko, kerja);
      await client.query('COMMIT').catch(rapikanGalat);
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch (e2) { rusak = e2; }
      throw e; // galat asli, bukan galat rollback
    }
    return hasil;
  } finally {
    toko.selesai = true;
    client.off('error', abaikan);
    client.release(rusak);
  }
}

/** Bagian transaksi yang bisa dibatalkan sendiri. Di luar transaksi = transaksi biasa. */
async function titikSimpan(db, nama, kerja) {
  if (!/^[a-z_][a-z0-9_]*$/.test(nama)) throw new Error(`Nama titik simpan tidak valid: ${nama}`);
  const dalam = db._als.getStore();
  if (!dalam) return transaksi(db, kerja);
  if (dalam.selesai) throw new Error('Titik simpan setelah transaksi sudah selesai.');
  const q = (s) => dalam.client.query(s);
  await q(`SAVEPOINT ${nama}`);
  try {
    const hasil = await kerja();
    await q(`RELEASE ${nama}`);
    return hasil;
  } catch (e) {
    try {
      await q(`ROLLBACK TO ${nama}`);
      await q(`RELEASE ${nama}`);
    } catch (e2) { /* transaksi luar sudah rusak dan akan dibatalkan; yang penting galat aslinya */ }
    throw e;
  }
}

module.exports = { bukaPool, cekNamaDb, terjemah, transaksi, titikSimpan, kunciBaris, denganKunci, PESAN_SIBUK, PESAN_UNIK };
