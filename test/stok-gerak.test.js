const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');
const master = require('../src/layanan-master-barang');
const produk = require('../src/layanan-produk');

const buat = async (db, idP, kode, isian = {}) => (await (master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP }))).id;
const lihat = async (db, id) => await stok.ambilBarang(db, id);

test('masuk banyak', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A'); const b = await buat(db, idP, 'B', { modal: 700 });
  await stok.stokMasukBanyak(db, { keterangan: 'produksi', items: [{ kode: 'a', jumlah: 5, harga: 1000, catatan: 'batch 1' }, { kode: 'B', jumlah: 3 }] }, 'uji', idP);
  assert.deepStrictEqual([(await (lihat(db, a))).stok, (await (lihat(db, a))).modal, (await (lihat(db, b))).stok, (await (lihat(db, b))).modal], [5, 1000, 3, 700]);
  assert.strictEqual(((await (db.prepare('SELECT catatan FROM mutasi_stok WHERE barang_id = ?').get(a)))).catatan, 'produksi · batch 1');
});

test('keluar melebihi stok batal semua', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A', { stok: 5, modal: 1000 }); await buat(db, idP, 'B', { stok: 1, modal: 1000 });
  await assert.rejects(async () => await stok.stokKeluarBanyak(db, { alasan: 'contoh foto', biaya: true, items: [{ kode: 'A', jumlah: 2 }, { kode: 'B', jumlah: 99 }] }, 'uji', idP), /Stok B hanya 1/);
  assert.strictEqual((await (lihat(db, a))).stok, 5);
  await stok.stokKeluarBanyak(db, { alasan: 'contoh foto', biaya: false, items: [{ kode: 'A', jumlah: 2 }] }, 'uji', idP);
  assert.strictEqual((await (lihat(db, a))).stok, 3);
});

test('keluar butuh alasan', async () => {
  const { db, idP } = await dbUji();
  await buat(db, idP, 'A', { stok: 5 });
  await assert.rejects(async () => await stok.stokKeluarBanyak(db, { alasan: '', biaya: false, items: [{ kode: 'A', jumlah: 1 }] }, 'uji', idP), /alasan/);
});

test('bundle ditolak', async () => {
  const { db, idP } = await dbUji();
  await buat(db, idP, 'A'); const p = await buat(db, idP, 'Paket');
  await produk.simpanRincian(db, p, { jenis: 'bundle', isi: 'A x1' });
  await assert.rejects(async () => await stok.stokMasukBanyak(db, { items: [{ kode: 'Paket', jumlah: 1 }] }, 'uji', idP), /Bundle tidak punya stok/);
});

test('sku tak dikenal ditolak', async () => {
  const { db, idP } = await dbUji();
  await assert.rejects(async () => await stok.stokMasukBanyak(db, { items: [{ kode: 'Tidak Ada', jumlah: 1 }] }, 'uji', idP), /"Tidak Ada" tidak ada di daftar barang/);
  await assert.rejects(async () => await stok.stokMasukBanyak(db, { items: [] }, 'uji', idP), /minimal satu barang/);
});
