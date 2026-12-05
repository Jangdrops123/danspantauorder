// Tes penguncian baris (Fase 3): kunciBaris, galat sibuk 409, nomor dokumen atomik, dan sisa Fase 2.
// Tiap transaksi() tingkat atas memakai koneksinya sendiri dari pool, jadi dua transaksi = dua koneksi.
const { test } = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const { transaksi, titikSimpan, kunciBaris, PESAN_SIBUK } = require('../src/db');
const { penanganGalat } = require('../src/rute');
const { nomorBerikut, contohNomor } = require('../src/penomoran');
const desty = require('../src/layanan-desty');

const T = { timeout: 20000 }; // tes dengan gerbang: gagal cepat, jangan menggantung
const gerbang = () => { let buka; const p = new Promise((r) => { buka = r; }); return { p, buka }; };

async function siapBarang(db, n = 2) {
  for (let i = 1; i <= n; i++) await db.prepare("INSERT INTO barang (id, kode, dibuat) VALUES (?, ?, '2026-12-07')").run(i, `B${i}`);
}

/** Tunggu sampai koneksi `pid` menunggu kunci (bukan tidur dengan waktu tebakan). */
async function tungguTertahan(db, pid) {
  for (;;) {
    const r = await db.prepare('SELECT COUNT(*) AS n FROM pg_locks WHERE pid = ? AND NOT granted').get(pid);
    if (r.n > 0) return;
    await new Promise((ok) => setImmediate(ok));
  }
}

/** Jalankan penangan galat Express dengan res tiruan. */
function lewatPenangan(err) {
  const res = { status(k) { this.kode = k; return this; }, json(b) { this.badan = b; return this; } };
  const asli = console.error; console.error = () => {}; // galat 500 dicatat; di sini tidak perlu tampil
  try { penanganGalat(err, {}, res, () => {}); } finally { console.error = asli; }
  return res;
}

test('kunciBaris di luar transaksi ditolak', async () => {
  const { db } = await dbUji();
  await assert.rejects(kunciBaris(db, 'barang', 1), /di dalam transaksi/); // tanpa-await: dibungkus assert.rejects
  await assert.rejects(transaksi(db, () => kunciBaris(db, 'barang; DROP', [1])), /tabel tidak valid/); // tanpa-await: dibungkus assert.rejects
  await transaksi(db, () => kunciBaris(db, 'barang', [])); // tanpa-await: dikembalikan ke transaksi; ids kosong = tidak melakukan apa-apa
});

test('kunci menahan transaksi kedua', T, async () => {
  const { db } = await dbUji();
  await siapBarang(db);
  const urutan = [];
  const aPegang = gerbang(), lepasA = gerbang();
  const a = transaksi(db, async () => { // tanpa-await: ditunggu belakangan
    await kunciBaris(db, 'barang', 1);
    aPegang.buka();
    await lepasA.p;
    urutan.push('A selesai');
  });
  let pidB;
  const bMulai = gerbang();
  const b = transaksi(db, async () => { // tanpa-await: ditunggu belakangan
    pidB = (await db.prepare('SELECT pg_backend_pid() AS pid').get()).pid;
    await aPegang.p;
    bMulai.buka();
    await kunciBaris(db, 'barang', [1]);
    urutan.push('B dapat');
  });
  await bMulai.p;
  await tungguTertahan(db, pidB);
  lepasA.buka();
  await Promise.all([a, b]);
  assert.deepStrictEqual(urutan, ['A selesai', 'B dapat']);
});

test('lock_timeout jadi 409', T, async () => {
  const { db } = await dbUji();
  await siapBarang(db);
  const aPegang = gerbang(), lepasA = gerbang();
  const a = transaksi(db, async () => { // tanpa-await: ditunggu belakangan
    await kunciBaris(db, 'barang', 1);
    aPegang.buka();
    await lepasA.p;
  });
  await aPegang.p;
  const galat = await transaksi(db, async () => {
    await db.exec("SET LOCAL lock_timeout = '200ms'");
    await kunciBaris(db, 'barang', 1);
  }).catch((e) => e);
  lepasA.buka();
  await a;
  assert.strictEqual(galat.code, '55P03');
  const res = lewatPenangan(galat);
  assert.deepStrictEqual([res.kode, res.badan], [409, { pesan: PESAN_SIBUK }]);
});

test('deadlock jadi 409', T, async () => {
  const { db } = await dbUji();
  await siapBarang(db);
  const aPunya1 = gerbang(), bPunya2 = gerbang();
  const hasil = await Promise.allSettled([
    transaksi(db, async () => { await kunciBaris(db, 'barang', 1); aPunya1.buka(); await bPunya2.p; await kunciBaris(db, 'barang', 2); }), // tanpa-await: ditunggu belakangan
    transaksi(db, async () => { await kunciBaris(db, 'barang', 2); bPunya2.buka(); await aPunya1.p; await kunciBaris(db, 'barang', 1); }), // tanpa-await: ditunggu belakangan
  ]);
  const gagal = hasil.filter((h) => h.status === 'rejected');
  assert.strictEqual(gagal.length, 1);
  assert.strictEqual(gagal[0].reason.code, '40P01');
  const res = lewatPenangan(gagal[0].reason);
  assert.deepStrictEqual([res.kode, res.badan], [409, { pesan: PESAN_SIBUK }]);
});

test('dua nomor bersamaan berurutan', T, async () => {
  const { db } = await dbUji();
  const tgl = '2026-12-07';
  const isi = async () => db.prepare('SELECT jenis, periode, terakhir FROM nomor_dokumen ORDER BY jenis, periode').all();
  // A mengambil nomor lalu menahan transaksinya; B meminta nomor selama A belum commit.
  const aPunya = gerbang(), lepasA = gerbang();
  let pidB;
  const a = transaksi(db, async () => { // tanpa-await: ditunggu belakangan
    const n = await nomorBerikut(db, 'po', tgl, { dalamTransaksi: true });
    aPunya.buka();
    await lepasA.p;
    return n;
  });
  const b = transaksi(db, async () => { // tanpa-await: ditunggu belakangan
    pidB = (await db.prepare('SELECT pg_backend_pid() AS pid').get()).pid;
    await aPunya.p;
    return nomorBerikut(db, 'po', tgl, { dalamTransaksi: true });
  });
  await aPunya.p;
  while (!pidB) await new Promise((ok) => setImmediate(ok));
  await tungguTertahan(db, pidB);
  lepasA.buka();
  const [n1, n2] = await Promise.all([a, b]);
  assert.notStrictEqual(n1, n2);
  const urut = [n1, n2].map((n) => Number(n.split('/').pop())).sort();
  assert.deepStrictEqual(urut, [1, 2]);
  assert.strictEqual(await nomorBerikut(db, 'po', tgl), 'PO/2026/12/0003'); // di luar transaksi tetap jalan

  const sebelum = await isi();
  assert.strictEqual(await contohNomor(db, 'po', tgl), 'PO/2026/12/0004');
  assert.strictEqual(await contohNomor(db, 'po', tgl), 'PO/2026/12/0004');
  assert.deepStrictEqual(await isi(), sebelum);
});

test('titik simpan: ROLLBACK TO gagal -> galat asli dilempar', async () => {
  const { db } = await dbUji();
  await assert.rejects(transaksi(db, () => titikSimpan(db, 'sp_uji', async () => { // tanpa-await: dibungkus assert.rejects
    await db.exec('RELEASE sp_uji'); // titik simpan hilang, ROLLBACK TO pasti gagal
    throw new Error('galat asli');
  })), /^Error: galat asli$/);
});

test('tarik dengan opsi null tidak meninggalkan tanda sedangJalan', async () => {
  const { db } = await dbUji();
  await desty.tarik(db, null).catch(() => {}); // tanpa kunci akses: gagal sebelum menghubungi Desty
  const kedua = await desty.tarik(db, null);
  assert.notStrictEqual(kedua.sibuk, true);
  assert.strictEqual((await desty.ambilSambungan(db)).berjalan, false);
});

test('Desty: hasil ditulis sebelum tanda dilepas; tulis gagal tetap melepas', async () => {
  const { db } = await dbUji();
  let berjalanSaatTulis;
  const dbRusak = {
    ...db,
    prepare(sql) {
      const st = db.prepare(sql);
      return {
        ...st,
        run: async (...p) => {
          if (p[0] !== 'desty_hasil') return st.run(...p);
          berjalanSaatTulis = (await desty.ambilSambungan(db)).berjalan;
          throw new Error('tulis hasil gagal');
        },
      };
    },
  };
  await assert.rejects(desty.tarik(dbRusak, {}), /tulis hasil gagal/); // tanpa-await: dibungkus assert.rejects
  assert.strictEqual(berjalanSaatTulis, true);
  assert.strictEqual((await desty.ambilSambungan(db)).berjalan, false);
});
