const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');
const produk = require('../src/layanan-produk');
const master = require('../src/layanan-master-barang');

const buat = async (db, idP, kode, isian = {}) => (await master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP })).id;

test('id asing ditolak', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  const idLain = Number((await db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Lain', '2026-12-04')").run()).lastInsertRowid);
  const b = await buat(db, idLain, 'B1');
  await assert.rejects(async () => await master.aksiMassal(db, [a, b], 'nonaktifkan', idP, 'uji'), /bukan milik/);
  await assert.rejects(async () => await master.aksiMassal(db, [a, 999], 'nonaktifkan', idP, 'uji'), /bukan milik/);
  assert.strictEqual((await stok.ambilBarang(db, a)).aktif, 1);
});

test('hapus stok tidak nol ditolak', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1', { stok: 2 });
  const b = await buat(db, idP, 'B1');
  await assert.rejects(async () => await master.aksiMassal(db, [a, b], 'hapus', idP, 'uji'), /A1: stoknya masih 2/);
  assert.strictEqual((await stok.ambilBarang(db, b)).dihapus_pada, null);
});

test('hapus isi bundle ditolak', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  const p = await buat(db, idP, 'Paket');
  await produk.simpanRincian(db, p, { jenis: 'bundle', isi: 'A1 x2' });
  await assert.rejects(async () => await master.aksiMassal(db, [a], 'hapus', idP, 'uji'), /isi bundle/);
});

test('hapus tanpa riwayat: baris hilang, SKU bisa dipakai lagi', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1', { barcode: '111' });
  const h = await master.aksiMassal(db, [a], 'hapus', idP, 'uji');
  assert.strictEqual(h.jumlah, 1); assert.strictEqual(h.dibuang, 1); assert.strictEqual(h.diarsip, 0);
  assert.strictEqual(await db.prepare('SELECT id FROM barang WHERE id = ?').get(a), undefined);
  assert.strictEqual((await stok.daftarStok(db, { perusahaan: idP })).baris.length, 0);
  const baru = await stok.pastikanBarang(db, 'A1', idP);
  assert.notStrictEqual(baru, a);
  assert.strictEqual((await stok.ambilBarang(db, baru)).barcode ?? null, null);
});

test('hapus berriwayat: SKU diarsip, riwayat utuh, SKU bebas', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1', { stok: 3 });
  await stok.stokOpname(db, a, { stok: 0, catatan: 'nol' }, 'uji');
  const h = await master.aksiMassal(db, [a], 'hapus', idP, 'uji');
  assert.strictEqual(h.diarsip, 1); assert.strictEqual(h.dibuang, 0);
  assert.strictEqual(String((await db.prepare('SELECT kode FROM barang WHERE id = ?').get(a)).kode), `A1~dihapus-${a}`);
  assert.ok(Number((await db.prepare('SELECT count(*) AS n FROM mutasi_stok WHERE barang_id = ?').get(a)).n) >= 2);
  const baru = (await master.simpanBarang(db, { kode: 'A1', stok: 1 }, { perusahaan: idP })).id;
  assert.notStrictEqual(baru, a);
  await stok.stokOpname(db, baru, { stok: 0, catatan: 'nol' }, 'uji');
  assert.strictEqual((await master.aksiMassal(db, [baru], 'hapus', idP, 'uji')).diarsip, 1); // hapus dua kali, tidak bentrok
  assert.ok(await stok.pastikanBarang(db, 'A1', idP));
});

test('hapus bundle: isi bundle miliknya ikut terbuang, isinya tetap', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  const p = await buat(db, idP, 'Paket');
  await produk.simpanRincian(db, p, { jenis: 'bundle', isi: 'A1 x2' });
  assert.strictEqual((await master.aksiMassal(db, [p], 'hapus', idP, 'uji')).dibuang, 1);
  assert.strictEqual(Number((await db.prepare('SELECT count(*) AS n FROM bundle_isi WHERE bundle_id = ?').get(p)).n), 0);
  assert.strictEqual((await stok.ambilBarang(db, a)).kode, 'A1');
});

test('isi bundle yang bundlenya sudah dihapus bisa dihapus', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  const p = await buat(db, idP, 'Paket');
  await produk.simpanRincian(db, p, { jenis: 'bundle', isi: 'A1 x2' });
  await db.prepare("INSERT INTO mutasi_stok (barang_id, jumlah, jenis, pada) VALUES (?, 0, 'masuk', '2026-12-01 00:00:00')").run(p); // bundle punya riwayat
  assert.strictEqual((await master.aksiMassal(db, [p], 'hapus', idP, 'uji')).diarsip, 1);
  assert.strictEqual((await master.aksiMassal(db, [a], 'hapus', idP, 'uji')).diarsip, 1); // masih dirujuk isi bundle arsip
  assert.ok(await stok.pastikanBarang(db, 'A1', idP));
});

test('galat selain foreign key saat hapus membatalkan aksi, bukan mengarsip', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1');
  const asli = db.prepare;
  db.prepare = (sql) => (sql.startsWith('DELETE FROM barang WHERE') ? { run: async () => { const e = new Error('koneksi putus'); e.code = '08006'; throw e; } } : Reflect.apply(asli, db, [sql]));
  try {
    await assert.rejects(async () => await master.aksiMassal(db, [a], 'hapus', idP, 'uji'), /koneksi putus/);
  } finally { db.prepare = asli; }
  const b = await stok.ambilBarang(db, a);
  assert.strictEqual(String(b.kode), 'A1');
  assert.strictEqual(b.dihapus_pada, null);
});

test('pembersihan awal: barang dihapus lama dibuang/diarsip, jalan kedua tidak mengubah apa pun', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1'); const b = await buat(db, idP, 'B1', { stok: 1 });
  await stok.stokOpname(db, b, { stok: 0, catatan: 'nol' }, 'uji');
  await db.prepare("UPDATE barang SET aktif = 0, dihapus_pada = '2026-12-01 10:00:00' WHERE id IN (?, ?)").run(a, b); // cara lama
  assert.deepStrictEqual(await master.bersihkanBarangTerhapus(db, require('node:os').tmpdir()), { dibuang: 1, diarsip: 1 });
  assert.deepStrictEqual(await master.bersihkanBarangTerhapus(db, require('node:os').tmpdir()), { dibuang: 0, diarsip: 0 });
  const arsip = await db.prepare('SELECT kode, dihapus_pada FROM barang WHERE id = ?').get(b);
  assert.strictEqual(String(arsip.kode), `B1~dihapus-${b}`); assert.strictEqual(arsip.dihapus_pada, '2026-12-01 10:00:00');
});

test('duplikasi nama kembar ditolak', async () => {
  const { db, idP } = await dbUji();
  await buat(db, idP, 'A1', { nama: 'DG001', barcode: '111' });
  await assert.rejects(async () => await master.periksaUnik(db, { kode: 'A2', nama: 'dg001' }, idP), /Kode Item "dg001" sudah dipakai A1/);
  await assert.rejects(async () => await master.periksaUnik(db, { kode: 'A2', barcode: '111' }, idP), /Barcode "111" sudah dipakai A1/);
  await assert.rejects(async () => await master.periksaUnik(db, { kode: 'a1' }, idP), /SKU "a1" sudah dipakai/);
  await master.periksaUnik(db, { kode: 'A2', nama: 'DG002', barcode: '222' }, idP);
});

test('nonaktifkan massal', async () => {
  const { db, idP } = await dbUji();
  const ids = [await buat(db, idP, 'A1'), await buat(db, idP, 'B1')];
  const sebelum = (await db.prepare('SELECT COUNT(*) AS n FROM riwayat').get()).n;
  await master.aksiMassal(db, ids, 'nonaktifkan', idP, 'uji');
  const aktif = [];
  for (const i of ids) aktif.push((await stok.ambilBarang(db, i)).aktif);
  assert.deepStrictEqual(aktif, [0, 0]);
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM riwayat').get()).n - sebelum, 1);
});
