const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');
const master = require('../src/layanan-master-barang');
const scan = require('../src/layanan-scan');
const desty = require('../src/layanan-desty-produk');

function pesanan(db, resi, sku) {
  const id = Number(db.prepare("INSERT INTO orders (marketplace, no_pesanan, resi, dibuat, diubah, status) VALUES ('shopee', ?, ?, '2026-12-04', '2026-12-04', 'masuk')").run(`NO-${resi}`, resi).lastInsertRowid);
  db.prepare('INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, ?, 1)').run(id, sku);
  return id;
}
const stokDari = (db, idP, kode) => stok.ambilBarang(db, stok.cariBarang(db, kode, idP).id).stok;
const skuDesty = (sku, lain = {}) => ({ skuNumber: sku, salesPrice: 150000, baseUnit: 'pasang', image: 'https://contoh.com/a.jpg', bindingMarketplaceSkuList: [{ platformName: 'Shopee', platformShopId: '1' }], ...lain });
function olahDesty(db, idP, s, p = { productName: 'Sepatu' }) {
  const hasil = { sku: 0, baru: 0, dilengkapi: 0, sama: 0, bundle: 0, bundleGagal: 0, gabungan: 0, tanpaToko: 0, tanpaKode: 0, gagal: 0, menunggu: 0, catatan: [] };
  desty.olahSku(db, p, s, new Map([['shopee|1', idP]]), hasil, []);
  return hasil;
}

test('pesanan tidak membuat barang', () => {
  const { db, idP } = dbUji();
  pesanan(db, 'R1', 'Baru 1');
  const d = stok.daftarStok(db, { perusahaan: idP });
  assert.strictEqual(stok.cariBarang(db, 'Baru 1', idP), null);
  assert.strictEqual(d.ringkas.menunggu, 1);
  assert.deepStrictEqual(stok.daftarTunggu(db, idP).map((t) => [t.sku, t.sumber, t.jumlah_pesanan]), [['Baru 1', 'pesanan', 1]]);
});

test('scan ditolak', () => {
  const { db, idP } = dbUji();
  pesanan(db, 'R1', 'Baru 1');
  const h = scan.scanTahap(db, 'R1', 'ambil', 'uji');
  assert.strictEqual(h.hasil, 'sku_belum_terdaftar');
  assert.deepStrictEqual(h.sku, ['Baru 1']);
  assert.strictEqual(db.prepare("SELECT ambil_pada FROM orders WHERE resi = 'R1'").get().ambil_pada, null);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM mutasi_stok').get().n, 0);
  assert.strictEqual(idP > 0, true);
});

test('sku gabungan', () => {
  const { db, idP } = dbUji();
  master.simpanBarang(db, { kode: 'Lama 1' }, { perusahaan: idP });
  pesanan(db, 'R1', 'Lama 1+Baru 1');
  assert.deepStrictEqual(scan.scanTahap(db, 'R1', 'ambil', 'uji').sku, ['Baru 1']);
});

test('scan setelah didaftarkan berhasil', () => {
  const { db, idP } = dbUji();
  pesanan(db, 'R1', 'Baru 1');
  master.simpanBarang(db, { kode: 'Baru 1', stok: 5 }, { perusahaan: idP });
  assert.strictEqual(scan.scanTahap(db, 'R1', 'ambil', 'uji').hasil, 'ok');
  assert.strictEqual(stokDari(db, idP, 'Baru 1'), 4);
  assert.deepStrictEqual(stok.daftarTunggu(db, idP), []);
});

test('desty masuk tunggu', () => {
  const { db, idP } = dbUji();
  const h = olahDesty(db, idP, skuDesty('Desty 1'));
  assert.strictEqual(h.menunggu, 1);
  assert.strictEqual(stok.cariBarang(db, 'Desty 1', idP), null);
  assert.deepStrictEqual(stok.daftarTunggu(db, idP).map((t) => [t.sku, t.sumber, t.ada_data_desty]), [['Desty 1', 'desty', true]]);
});

test('ambil dari desty satuan dan bundle', () => {
  const { db, idP } = dbUji();
  olahDesty(db, idP, skuDesty('Desty 1'));
  olahDesty(db, idP, skuDesty('Paket 1', { isBundleProduct: true, bundleChildSkuList: [{ skuNumber: 'Isi A', productName: 'Isi A', bundleQuantity: 1 }, { skuNumber: 'Isi B', productName: 'Isi B', bundleQuantity: 2 }] }));
  const h = master.ambilDariDesty(db, ['Desty 1', 'Paket 1'], idP, 'uji');
  assert.deepStrictEqual(h.dibuat, ['Desty 1', 'Paket 1']);
  assert.strictEqual(stok.cariBarang(db, 'Desty 1', idP).harga_jual, 150000);
  assert.strictEqual(stok.cariBarang(db, 'Paket 1', idP).jenis, 'bundle');
  assert.ok(stok.cariBarang(db, 'Isi B', idP));
  assert.deepStrictEqual(h.foto.map((f) => f.susulan.foto), ['https://contoh.com/a.jpg', 'https://contoh.com/a.jpg']);
  assert.deepStrictEqual(stok.daftarTunggu(db, idP), []);
});

test('tanpa data desty ditolak', () => {
  const { db, idP } = dbUji();
  pesanan(db, 'R1', 'Baru 1');
  const h = master.ambilDariDesty(db, ['Baru 1'], idP, 'uji');
  assert.deepStrictEqual(h.ditolak, [{ sku: 'Baru 1', alasan: 'Tidak ada data Desty, daftarkan manual.' }]);
});
