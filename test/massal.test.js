const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');
const produk = require('../src/layanan-produk');
const master = require('../src/layanan-master-barang');

const buat = (db, idP, kode, isian = {}) => master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP }).id;

test('id asing ditolak', () => {
  const { db, idP } = dbUji();
  const a = buat(db, idP, 'A1');
  const idLain = Number(db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Lain', '2026-12-04')").run().lastInsertRowid);
  const b = buat(db, idLain, 'B1');
  assert.throws(() => master.aksiMassal(db, [a, b], 'nonaktifkan', idP, 'uji'), /bukan milik/);
  assert.throws(() => master.aksiMassal(db, [a, 999], 'nonaktifkan', idP, 'uji'), /bukan milik/);
  assert.strictEqual(stok.ambilBarang(db, a).aktif, 1);
});

test('hapus stok tidak nol ditolak', () => {
  const { db, idP } = dbUji();
  const a = buat(db, idP, 'A1', { stok: 2 });
  const b = buat(db, idP, 'B1');
  assert.throws(() => master.aksiMassal(db, [a, b], 'hapus', idP, 'uji'), /A1: stoknya masih 2/);
  assert.strictEqual(stok.ambilBarang(db, b).dihapus_pada, null);
});

test('hapus isi bundle ditolak', () => {
  const { db, idP } = dbUji();
  const a = buat(db, idP, 'A1');
  const p = buat(db, idP, 'Paket');
  produk.simpanRincian(db, p, { jenis: 'bundle', isi: 'A1 x2' });
  assert.throws(() => master.aksiMassal(db, [a], 'hapus', idP, 'uji'), /isi bundle/);
});

test('hapus lalu tidak tampil', () => {
  const { db, idP } = dbUji();
  const a = buat(db, idP, 'A1');
  assert.deepStrictEqual(master.aksiMassal(db, [a], 'hapus', idP, 'uji'), { jumlah: 1 });
  assert.strictEqual(stok.daftarStok(db, { perusahaan: idP }).baris.length, 0);
  assert.throws(() => stok.pastikanBarang(db, 'A1', idP), /sudah dihapus/);
});

test('duplikasi nama kembar ditolak', () => {
  const { db, idP } = dbUji();
  buat(db, idP, 'A1', { nama: 'DG001', barcode: '111' });
  assert.throws(() => master.periksaUnik(db, { kode: 'A2', nama: 'dg001' }, idP), /Kode Item "dg001" sudah dipakai A1/);
  assert.throws(() => master.periksaUnik(db, { kode: 'A2', barcode: '111' }, idP), /Barcode "111" sudah dipakai A1/);
  assert.throws(() => master.periksaUnik(db, { kode: 'a1' }, idP), /SKU "a1" sudah dipakai/);
  master.periksaUnik(db, { kode: 'A2', nama: 'DG002', barcode: '222' }, idP);
});

test('nonaktifkan massal', () => {
  const { db, idP } = dbUji();
  const ids = [buat(db, idP, 'A1'), buat(db, idP, 'B1')];
  const sebelum = db.prepare('SELECT COUNT(*) AS n FROM riwayat').get().n;
  master.aksiMassal(db, ids, 'nonaktifkan', idP, 'uji');
  assert.deepStrictEqual(ids.map((i) => stok.ambilBarang(db, i).aktif), [0, 0]);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM riwayat').get().n - sebelum, 1);
});
