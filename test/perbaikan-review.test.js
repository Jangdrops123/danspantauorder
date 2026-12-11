// Uji untuk temuan review akhir: barang yang dihapus tidak boleh ikut dipakai diam-diam.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');
const stok = require('../src/layanan-stok');
const master = require('../src/layanan-master-barang');
const desty = require('../src/layanan-desty-produk');

const buat = async (db, idP, kode, isian = {}) => (await master.simpanBarang(db, { kode, ...isian }, { perusahaan: idP })).id;
const hapus = async (db, idP, id) => await master.aksiMassal(db, [id], 'hapus', idP, 'uji');

test('dus yang dihapus tidak bisa dipasang', async () => {
  const { db, idP } = await dbUji();
  await hapus(db, idP, await buat(db, idP, 'Dus A'));
  const h = await impor.proses(db, 'barang', fileExcel([['Nama Barang (SKU)', 'Kemasan'], ['Sepatu A', 'Dus A']]), { simulasi: false, lingkup: idP }, 'uji');
  assert.match(h.galat[0].pesan, /Dus \/ kemasan "Dus A" belum ada/);
  assert.strictEqual((await stok.cariBarang(db, 'Sepatu A', idP)).kemasan_id, null);
});

test('ambil dari desty mendaftarkan lagi isi bundle yang dihapus', async () => {
  const { db, idP } = await dbUji();
  const idIsi = await buat(db, idP, 'Isi A');
  await hapus(db, idP, idIsi);
  const h0 = { sku: 0, baru: 0, dilengkapi: 0, sama: 0, bundle: 0, bundleGagal: 0, gabungan: 0, tanpaToko: 0, tanpaKode: 0, gagal: 0, menunggu: 0, catatan: [] };
  await desty.olahSku(db, { productName: 'Paket' }, { skuNumber: 'Paket A', isBundleProduct: true, bundleChildSkuList: [{ skuNumber: 'Isi A', productName: 'Isi A', bundleQuantity: 1 }], bindingMarketplaceSkuList: [{ platformName: 'Shopee', platformShopId: '1' }] }, new Map([['shopee|1', idP]]), h0, []);
  assert.deepStrictEqual((await master.ambilDariDesty(db, ['Paket A'], idP, 'uji')).dibuat, ['Paket A']);
  const isi = await stok.cariBarang(db, 'Isi A', idP);
  assert.ok(isi && isi.id !== idIsi);
});

test('transfer dan rijek tidak memakai barang yang dihapus; SKU-nya bebas dipakai lagi', async () => {
  const { db, idP } = await dbUji();
  const lama = await buat(db, idP, 'A1');
  await hapus(db, idP, lama);
  assert.strictEqual(await stok.cariBarang(db, 'A1', idP), null);
  assert.notStrictEqual(await stok.pastikanBarang(db, 'A1', idP), lama);
});

test('hapus ditolak bila ada dokumen draf', async () => {
  const { db, idP } = await dbUji();
  const id = await buat(db, idP, 'A1');
  const t = Number((await db.prepare("INSERT INTO terima (tanggal, sumber, status, dibuat, perusahaan_id) VALUES ('2026-12-04', 'manual', 'draf', '2026-12-04', ?)").run(idP)).lastInsertRowid);
  await db.prepare('INSERT INTO terima_item (terima_id, barang_id, jumlah) VALUES (?, ?, 5)').run(t, id);
  await assert.rejects(async () => await hapus(db, idP, id), /A1: masih ada di dokumen yang belum selesai \(Barang Masuk\)/);
});

test('baris baru bundle dengan stok ditolak tanpa sisa', async () => {
  const { db, idP } = await dbUji();
  await buat(db, idP, 'Sepatu A');
  const h = await impor.proses(db, 'barang', fileExcel([['Nama Barang (SKU)', 'Jenis', 'Isi Bundle', 'Stok'], ['Paket X', 'Bundle', 'Sepatu A x1', 3]]), { simulasi: false, lingkup: idP }, 'uji');
  assert.match(h.galat[0].pesan, /Bundle tidak punya stok sendiri/);
  assert.strictEqual(await stok.cariBarang(db, 'Paket X', idP), null);
});
