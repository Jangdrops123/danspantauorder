const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');
const master = require('../src/layanan-master-barang');
const produk = require('../src/layanan-produk');

const buat = (db, idP, kode, isian = {}) => master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP }).id;
const lihat = (db, id) => stok.ambilBarang(db, id);

test('masuk banyak', () => {
  const { db, idP } = dbUji();
  const a = buat(db, idP, 'A'); const b = buat(db, idP, 'B', { modal: 700 });
  stok.stokMasukBanyak(db, { keterangan: 'produksi', items: [{ kode: 'a', jumlah: 5, harga: 1000, catatan: 'batch 1' }, { kode: 'B', jumlah: 3 }] }, 'uji', idP);
  assert.deepStrictEqual([lihat(db, a).stok, lihat(db, a).modal, lihat(db, b).stok, lihat(db, b).modal], [5, 1000, 3, 700]);
  assert.strictEqual(db.prepare('SELECT catatan FROM mutasi_stok WHERE barang_id = ?').get(a).catatan, 'produksi · batch 1');
});

test('keluar melebihi stok batal semua', () => {
  const { db, idP } = dbUji();
  const a = buat(db, idP, 'A', { stok: 5, modal: 1000 }); buat(db, idP, 'B', { stok: 1, modal: 1000 });
  assert.throws(() => stok.stokKeluarBanyak(db, { alasan: 'contoh foto', biaya: true, items: [{ kode: 'A', jumlah: 2 }, { kode: 'B', jumlah: 99 }] }, 'uji', idP), /Stok B hanya 1/);
  assert.strictEqual(lihat(db, a).stok, 5);
  stok.stokKeluarBanyak(db, { alasan: 'contoh foto', biaya: false, items: [{ kode: 'A', jumlah: 2 }] }, 'uji', idP);
  assert.strictEqual(lihat(db, a).stok, 3);
});

test('keluar butuh alasan', () => {
  const { db, idP } = dbUji();
  buat(db, idP, 'A', { stok: 5 });
  assert.throws(() => stok.stokKeluarBanyak(db, { alasan: '', biaya: false, items: [{ kode: 'A', jumlah: 1 }] }, 'uji', idP), /alasan/);
});

test('bundle ditolak', () => {
  const { db, idP } = dbUji();
  buat(db, idP, 'A'); const p = buat(db, idP, 'Paket');
  produk.simpanRincian(db, p, { jenis: 'bundle', isi: 'A x1' });
  assert.throws(() => stok.stokMasukBanyak(db, { items: [{ kode: 'Paket', jumlah: 1 }] }, 'uji', idP), /Bundle tidak punya stok/);
});

test('sku tak dikenal ditolak', () => {
  const { db, idP } = dbUji();
  assert.throws(() => stok.stokMasukBanyak(db, { items: [{ kode: 'Tidak Ada', jumlah: 1 }] }, 'uji', idP), /"Tidak Ada" tidak ada di daftar barang/);
  assert.throws(() => stok.stokMasukBanyak(db, { items: [] }, 'uji', idP), /minimal satu barang/);
});
