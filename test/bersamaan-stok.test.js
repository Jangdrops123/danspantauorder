// Fase 3: stok dan HPP tetap benar bila dua pengguna menulis barang yang sama bersamaan.
// Tiap transaksi() tingkat atas memakai koneksinya sendiri, jadi A dan B berjalan di dua koneksi.
const { test } = require('node:test');
const assert = require('node:assert');
const { dbUji, gerbang, tungguTertahan } = require('./bantu');
const { transaksi } = require('../src/db');
const stok = require('../src/layanan-stok');
const kas = require('../src/layanan-kas');
const pos = require('../src/layanan-pos');

const T = { timeout: 20000 };

/**
 * A berjalan lebih dulu lalu menahan transaksinya; B dimulai sesudahnya di koneksi lain.
 * A dilepas begitu B tertahan kunci, atau begitu B selesai (tanpa kunci, B tidak menunggu).
 * Hasil: allSettled [A, B] dan apakah B sempat tertahan.
 */
async function bersamaan(db, kerjaA, kerjaB) {
  const aSiap = gerbang(), lepasA = gerbang();
  const a = transaksi(db, async () => { // tanpa-await: ditunggu belakangan
    try { return await kerjaA(); } finally { aSiap.buka(); await lepasA.p; }
  });
  await aSiap.p;
  let pidB; let bSelesai = false;
  const b = transaksi(db, async () => { // tanpa-await: ditunggu belakangan
    pidB = (await db.prepare('SELECT pg_backend_pid() AS pid').get()).pid;
    return kerjaB();
  });
  b.then(() => {}, () => {}).finally(() => { bSelesai = true; }); // tanpa-await: hanya menandai B selesai
  while (!pidB && !bSelesai) await new Promise((ok) => setImmediate(ok));
  const tertahan = pidB ? await tungguTertahan(db, pidB, () => bSelesai) : false;
  lepasA.buka();
  return { hasil: await Promise.allSettled([a, b]), tertahan };
}

async function barangBaru(db, idP, kode, stokAwal, modal = 0) {
  const id = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, harga_jual, modal) VALUES (?, ?, '2026-12-07', ?, 5000, ?)").run(kode, kode, idP, modal)).lastInsertRowid);
  if (stokAwal) await stok.catatMutasi(db, id, stokAwal, 'masuk', 'stok awal', 'uji');
  return id;
}

test('dua stok keluar manual atas stok terakhir', T, async () => {
  const { db, idP } = await dbUji();
  const id = await barangBaru(db, idP, 'B1', 5);
  const keluar = async () => await stok.stokKeluar(db, id, { jumlah: 3, alasan: 'contoh foto', biaya: false }, 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db, keluar, keluar);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.match(b.reason.message, /^Stok B1 hanya 2\./);
  assert.strictEqual((await stok.ambilBarang(db, id)).stok, 2);
  assert.ok(tertahan);
});

test('dua perubahan HPP bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  const id = await barangBaru(db, idP, 'B1', 0);
  await stok.stokMasuk(db, id, { jumlah: 10, modal: 1000 }, 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db,
    async () => await stok.stokMasuk(db, id, { jumlah: 10, modal: 2000 }, 'uji'),
    async () => await stok.stokMasuk(db, id, { jumlah: 20, modal: 3000 }, 'uji'));
  assert.deepStrictEqual([a.status, b.status], ['fulfilled', 'fulfilled']);
  // Berurutan: 10 @1000 + 10 @2000 -> 1500; lalu 20 @1500 + 20 @3000 -> 2250.
  const urut = stok.rataRata(20, stok.rataRata(10, 1000, 10, 2000), 20, 3000);
  assert.strictEqual(urut, 2250);
  const akhir = await stok.ambilBarang(db, id);
  assert.deepStrictEqual([akhir.modal, akhir.stok], [urut, 40]);
  assert.ok(tertahan);
});

test('dua penjualan kasir atas stok terakhir', T, async () => {
  const { db, idP } = await dbUji();
  const laci = await kas.simpanAkun(db, 0, { nama: 'Laci Kios', jenis: 'kas' }, { lingkup: idP });
  const toko = Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', 'Kios', '2026-12-01', ?, ?)").run(idP, laci)).lastInsertRowid);
  const id = await barangBaru(db, idP, 'B1', 1, 3000);
  const kasir = { id: 1, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);
  const jual = async () => await pos.jual(db, jaga, { items: [{ barang_id: id, jumlah: 1 }], cara_bayar: 'tunai', dibayar: 5000 }, kasir);
  const { hasil: [a, b], tertahan } = await bersamaan(db, jual, jual);
  // Kasir tidak menolak stok kurang (hanya peringatan): keduanya berhasil, stok -1, dua mutasi,
  // dan peringatan muncul tepat di penjualan kedua, seperti bila dijalankan berurutan.
  assert.deepStrictEqual([a.status, b.status], ['fulfilled', 'fulfilled']);
  assert.deepStrictEqual([a.value.peringatan, b.value.peringatan], [[], ['B1']]);
  assert.strictEqual((await stok.ambilBarang(db, id)).stok, -1);
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM mutasi_stok WHERE barang_id = ? AND jenis = 'pos'").get(id)).n, 2);
  assert.ok(tertahan);
});
