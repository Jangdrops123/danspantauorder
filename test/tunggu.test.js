const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');
const master = require('../src/layanan-master-barang');
const scan = require('../src/layanan-scan');
const desty = require('../src/layanan-desty-produk');

async function pesanan(db, resi, sku) {
  const id = Number(((await (db.prepare("INSERT INTO orders (marketplace, no_pesanan, resi, dibuat, diubah, status) VALUES ('shopee', ?, ?, '2026-12-04', '2026-12-04', 'masuk')").run(`NO-${resi}`, resi)))).lastInsertRowid);
  ((await (db.prepare('INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, ?, 1)').run(id, sku))));
  return id;
}
const stokDari = async (db, idP, kode) => (await stok.ambilBarang(db, (await stok.cariBarang(db, kode, idP)).id)).stok;
const skuDesty = (sku, lain = {}) => ({ skuNumber: sku, salesPrice: 150000, baseUnit: 'pasang', image: 'https://contoh.com/a.jpg', bindingMarketplaceSkuList: [{ platformName: 'Shopee', platformShopId: '1' }], ...lain });
async function olahDesty(db, idP, s, p = { productName: 'Sepatu' }) {
  const hasil = { sku: 0, baru: 0, dilengkapi: 0, sama: 0, bundle: 0, bundleGagal: 0, gabungan: 0, tanpaToko: 0, tanpaKode: 0, gagal: 0, menunggu: 0, catatan: [] };
  await desty.olahSku(db, p, s, new Map([['shopee|1', idP]]), hasil, []);
  return hasil;
}

test('pesanan tidak membuat barang', async () => {
  const { db, idP } = await dbUji();
  await pesanan(db, 'R1', 'Baru 1');
  const d = await stok.daftarStok(db, { perusahaan: idP });
  assert.strictEqual(await stok.cariBarang(db, 'Baru 1', idP), null);
  assert.strictEqual(d.ringkas.menunggu, 1);
  assert.deepStrictEqual((await (stok.daftarTunggu(db, idP))).map((t) => [t.sku, t.sumber, t.jumlah_pesanan]), [['Baru 1', 'pesanan', 1]]);
});

test('scan ditolak', async () => {
  const { db, idP } = await dbUji();
  await pesanan(db, 'R1', 'Baru 1');
  const h = await scan.scanTahap(db, 'R1', 'ambil', 'uji');
  assert.strictEqual(h.hasil, 'sku_belum_terdaftar');
  assert.deepStrictEqual(h.sku, ['Baru 1']);
  assert.strictEqual(((await (db.prepare("SELECT ambil_pada FROM orders WHERE resi = 'R1'").get()))).ambil_pada, null);
  assert.strictEqual(((await (db.prepare('SELECT COUNT(*) AS n FROM mutasi_stok').get()))).n, 0);
  assert.strictEqual(idP > 0, true);
});

test('sku gabungan', async () => {
  const { db, idP } = await dbUji();
  await master.simpanBarang(db, { kode: 'Lama 1' }, { perusahaan: idP });
  await pesanan(db, 'R1', 'Lama 1+Baru 1');
  assert.deepStrictEqual((await (scan.scanTahap(db, 'R1', 'ambil', 'uji'))).sku, ['Baru 1']);
});

test('scan setelah didaftarkan berhasil', async () => {
  const { db, idP } = await dbUji();
  await pesanan(db, 'R1', 'Baru 1');
  await master.simpanBarang(db, { kode: 'Baru 1', stok: 5 }, { perusahaan: idP });
  assert.strictEqual((await (scan.scanTahap(db, 'R1', 'ambil', 'uji'))).hasil, 'ok');
  assert.strictEqual(await stokDari(db, idP, 'Baru 1'), 4);
  assert.deepStrictEqual(await stok.daftarTunggu(db, idP), []);
});

test('desty masuk tunggu', async () => {
  const { db, idP } = await dbUji();
  const h = await olahDesty(db, idP, skuDesty('Desty 1'));
  assert.strictEqual(h.menunggu, 1);
  assert.strictEqual(await stok.cariBarang(db, 'Desty 1', idP), null);
  assert.deepStrictEqual((await (stok.daftarTunggu(db, idP))).map((t) => [t.sku, t.sumber, t.ada_data_desty]), [['Desty 1', 'desty', true]]);
});

test('ambil dari desty satuan dan bundle', async () => {
  const { db, idP } = await dbUji();
  await olahDesty(db, idP, skuDesty('Desty 1'));
  await olahDesty(db, idP, skuDesty('Paket 1', { isBundleProduct: true, bundleChildSkuList: [{ skuNumber: 'Isi A', productName: 'Isi A', bundleQuantity: 1 }, { skuNumber: 'Isi B', productName: 'Isi B', bundleQuantity: 2 }] }));
  const h = await master.ambilDariDesty(db, ['Desty 1', 'Paket 1'], idP, 'uji');
  assert.deepStrictEqual(h.dibuat, ['Desty 1', 'Paket 1']);
  assert.strictEqual((await (stok.cariBarang(db, 'Desty 1', idP))).harga_jual, 150000);
  assert.strictEqual((await (stok.cariBarang(db, 'Paket 1', idP))).jenis, 'bundle');
  assert.ok(await stok.cariBarang(db, 'Isi B', idP));
  assert.deepStrictEqual(h.foto.map((f) => f.susulan.foto), ['https://contoh.com/a.jpg', 'https://contoh.com/a.jpg']);
  assert.deepStrictEqual(await stok.daftarTunggu(db, idP), []);
});

test('tanpa data desty ditolak', async () => {
  const { db, idP } = await dbUji();
  await pesanan(db, 'R1', 'Baru 1');
  const h = await master.ambilDariDesty(db, ['Baru 1'], idP, 'uji');
  assert.deepStrictEqual(h.ditolak, [{ sku: 'Baru 1', alasan: 'Tidak ada data Desty, daftarkan manual.' }]);
});
