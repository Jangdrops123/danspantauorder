// Daftar yang dibagi di server: dengan `halaman` → satu halaman + total; tanpa `halaman` → jawaban lama (seluruh daftar).
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const kas = require('../src/layanan-kas');
const pos = require('../src/layanan-pos');
const stok = require('../src/layanan-stok');

test('semuaMutasi dibagi halaman', async () => {
  const { db, idP } = await dbUji();
  const b = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id) VALUES ('A', 'A', '2026-12-08', ?)").run(idP)).lastInsertRowid);
  for (const n of [1, 2, 3]) await stok.catatMutasi(db, b, n, 'masuk', `m${n}`, 'uji');
  const lama = await stok.semuaMutasi(db, { perusahaan: idP });
  assert.ok(Array.isArray(lama));
  assert.strictEqual(lama.length, 3);
  const h = await stok.semuaMutasi(db, { perusahaan: idP, halaman: 2, perHalaman: 2 });
  assert.deepStrictEqual([h.baris.map((m) => m.jumlah), h.total, h.halaman, h.perHalaman], [[1], 3, 2, 2]);
});

test('daftarJual dibagi halaman', async () => {
  const { db, idP } = await dbUji();
  const laci = await kas.simpanAkun(db, 0, { nama: 'Laci', jenis: 'kas' }, { lingkup: idP });
  const toko = Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', 'Kios', '2026-12-01', ?, ?)").run(idP, laci)).lastInsertRowid);
  const brg = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, harga_jual) VALUES ('A1', 'A1', '2026-12-01', ?, 5000)").run(idP)).lastInsertRowid);
  await stok.catatMutasi(db, brg, 10, 'masuk', 'awal', 'uji');
  const kasir = { id: 1, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);
  for (let i = 0; i < 3; i++) await pos.jual(db, jaga, { items: [{ barang_id: brg, jumlah: 1 }], cara_bayar: 'tunai', dibayar: 5000 }, kasir);
  assert.strictEqual((await pos.daftarJual(db, { lingkup: idP })).length, 3);
  const h = await pos.daftarJual(db, { lingkup: idP, halaman: 2, perHalaman: 2 });
  assert.deepStrictEqual([h.baris.length, h.total, h.halaman], [1, 3, 2]);
});

test('daftarMutasi kas dibagi halaman, ringkasan atas semua baris', async () => {
  const { db, idP } = await dbUji();
  const akun = await kas.simpanAkun(db, 0, { nama: 'Bank', jenis: 'bank' }, { lingkup: idP });
  for (const j of [100, 200, 300]) await kas.catat(db, { tanggal: '2026-12-08', akun_id: akun, arah: 'masuk', jumlah: j, kategori: 'lain_masuk' }, 'uji', { lingkup: idP });
  const lama = await kas.daftarMutasi(db, { lingkup: idP });
  assert.strictEqual(lama.baris.length, 3);
  assert.strictEqual(lama.total, undefined);
  const h = await kas.daftarMutasi(db, { lingkup: idP, halaman: 2, perHalaman: 2 });
  assert.deepStrictEqual([h.baris.length, h.total, h.halaman, h.masuk], [1, 3, 2, 600]);
});
