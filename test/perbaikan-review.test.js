// Uji untuk temuan review akhir: barang yang dihapus (lunak) tidak boleh ikut dipakai diam-diam.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');
const stok = require('../src/layanan-stok');
const master = require('../src/layanan-master-barang');
const desty = require('../src/layanan-desty-produk');

const buat = (db, idP, kode, isian = {}) => master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP }).id;
const hapus = (db, idP, id) => master.aksiMassal(db, [id], 'hapus', idP, 'uji');

test('dus yang dihapus tidak bisa dipasang', () => {
  const { db, idP } = dbUji();
  hapus(db, idP, buat(db, idP, 'Dus A'));
  const h = impor.proses(db, 'barang', fileExcel([['Nama Barang (SKU)', 'Kemasan'], ['Sepatu A', 'Dus A']]), { simulasi: false, lingkup: idP }, 'uji');
  assert.match(h.galat[0].pesan, /Dus \/ kemasan "Dus A" belum ada/);
  assert.strictEqual(stok.cariBarang(db, 'Sepatu A', idP).kemasan_id, null);
});

test('ambil dari desty menghidupkan isi bundle yang dihapus', () => {
  const { db, idP } = dbUji();
  const idIsi = buat(db, idP, 'Isi A');
  hapus(db, idP, idIsi);
  const h0 = { sku: 0, baru: 0, dilengkapi: 0, sama: 0, bundle: 0, bundleGagal: 0, gabungan: 0, tanpaToko: 0, tanpaKode: 0, gagal: 0, menunggu: 0, catatan: [] };
  desty.olahSku(db, { productName: 'Paket' }, { skuNumber: 'Paket A', isBundleProduct: true, bundleChildSkuList: [{ skuNumber: 'Isi A', productName: 'Isi A', bundleQuantity: 1 }], bindingMarketplaceSkuList: [{ platformName: 'Shopee', platformShopId: '1' }] }, new Map([['shopee|1', idP]]), h0, []);
  assert.deepStrictEqual(master.ambilDariDesty(db, ['Paket A'], idP, 'uji').dibuat, ['Paket A']);
  assert.strictEqual(stok.ambilBarang(db, idIsi).dihapus_pada, null);
});

test('transfer dan rijek tidak memakai barang yang dihapus', () => {
  const { db, idP } = dbUji();
  hapus(db, idP, buat(db, idP, 'A1'));
  assert.strictEqual(stok.cariBarang(db, 'A1', idP), null);
  assert.throws(() => stok.pastikanBarang(db, 'A1', idP), /sudah dihapus/);
});

test('hapus ditolak bila ada dokumen draf', () => {
  const { db, idP } = dbUji();
  const id = buat(db, idP, 'A1');
  const t = Number(db.prepare("INSERT INTO terima (tanggal, sumber, status, dibuat, perusahaan_id) VALUES ('2026-12-04', 'manual', 'draf', '2026-12-04', ?)").run(idP).lastInsertRowid);
  db.prepare('INSERT INTO terima_item (terima_id, barang_id, jumlah) VALUES (?, ?, 5)').run(t, id);
  assert.throws(() => hapus(db, idP, id), /A1: masih ada di dokumen yang belum selesai \(Barang Masuk\)/);
});

test('baris baru bundle dengan stok ditolak tanpa sisa', () => {
  const { db, idP } = dbUji();
  buat(db, idP, 'Sepatu A');
  const h = impor.proses(db, 'barang', fileExcel([['Nama Barang (SKU)', 'Jenis', 'Isi Bundle', 'Stok'], ['Paket X', 'Bundle', 'Sepatu A x1', 3]]), { simulasi: false, lingkup: idP }, 'uji');
  assert.match(h.galat[0].pesan, /Bundle tidak punya stok sendiri/);
  assert.strictEqual(stok.cariBarang(db, 'Paket X', idP), null);
});
