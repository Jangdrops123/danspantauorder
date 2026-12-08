// Audit 5 Des 2026 no. 4: jalur uang dan stok yang sebelumnya tanpa uji.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji, fileExcel } = require('./bantu');
const kas = require('../src/layanan-kas');
const pos = require('../src/layanan-pos');
const { catatKeKas } = require('../src/layanan-pencairan-kas');
const { bacaOrder } = require('../src/parser-order');

const stok = require('../src/layanan-stok');
const stokDari = async (db, id) => (await (stok.ambilBarang(db, id))).stok;
const kasPos = async (db, id) => ((await (db.prepare("SELECT COALESCE(SUM(jumlah), 0) AS n FROM kas_mutasi WHERE sumber = 'pos' AND ref_id = ?").get(id)))).n;

test('kasir: jual mengurangi stok + mencatat kas, batal mengembalikan keduanya', async () => {
  const { db, idP } = await dbUji();
  const laci = await kas.simpanAkun(db, 0, { nama: 'Laci Kios', jenis: 'kas' }, { lingkup: idP });
  const toko = Number(((await (db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', 'Kios', '2026-12-01', ?, ?)").run(idP, laci)))).lastInsertRowid);
  const brg = Number(((await (db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, harga_jual, modal) VALUES ('A1', 'Aulet', '2026-12-01', ?, 5000, 3000)").run(idP)))).lastInsertRowid);
  await stok.catatMutasi(db, brg, 10, 'masuk', 'stok awal', 'uji');
  const kasir = { id: 1, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);

  const f = await pos.jual(db, jaga, { items: [{ barang_id: brg, jumlah: 1 }, { barang_id: brg, jumlah: 1 }], cara_bayar: 'tunai', dibayar: 20000 }, kasir);
  assert.deepStrictEqual([f.total, f.total_qty, f.kembali, f.items.length], [10000, 2, 10000, 1]); // baris kembar digabung
  assert.strictEqual(await stokDari(db, brg), 8);
  assert.strictEqual(await kasPos(db, f.id), 10000);
  assert.strictEqual((await (pos.detailJual(db, f.id, { denganHpp: true }))).hpp, 6000);
  await assert.rejects(async () => await pos.jual(db, jaga, { items: [{ barang_id: brg, jumlah: 1 }], cara_bayar: 'tunai', dibayar: 4000 }, kasir), /kurang/);

  await assert.rejects(async () => await pos.batalJual(db, f.id, { alasan: 'x' }, 'Admin'), /alasan/);
  const b = await pos.batalJual(db, f.id, { alasan: 'salah input' }, 'Admin');
  assert.ok(b.batal_pada);
  assert.strictEqual(await stokDari(db, brg), 10);
  assert.strictEqual(await kasPos(db, f.id), 0);
  await assert.rejects(async () => await pos.batalJual(db, f.id, { alasan: 'salah input' }, 'Admin'), /sudah dibatalkan/);
  assert.strictEqual(await stokDari(db, brg), 10); // batal dua kali tidak menambah stok dua kali
});

test('pencairan ke kas: diulang tidak dobel, koreksi dicatat selisihnya saja', async () => {
  const { db, idP } = await dbUji();
  const bank = await kas.simpanAkun(db, 0, { nama: 'BCA', jenis: 'bank' }, { lingkup: idP });
  const toko = Number(((await (db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id, kas_mulai) VALUES ('shopee', 'Toko S', '2026-12-01', ?, ?, '2026-12-02')").run(idP, bank)))).lastInsertRowid);
  const order = async (no, cair, jumlah) => Number(((await (db.prepare(`INSERT INTO orders (marketplace, no_pesanan, status, toko_id, cair_pada, cair_jumlah, dibuat, diubah)
    VALUES ('shopee', ?, 'selesai', ?, ?, ?, '2026-12-01', '2026-12-01')`).run(no, toko, cair, jumlah))).lastInsertRowid));
  const a = await order('S1', '2026-12-03 10:00:00', 90000);
  await order('S2', '2026-12-01 10:00:00', 50000); // sebelum tanggal mulai: sudah termasuk saldo awal
  const saldo = async () => ((await (db.prepare("SELECT COALESCE(SUM(jumlah), 0) AS n FROM kas_mutasi WHERE sumber = 'pencairan'").get()))).n;

  assert.deepStrictEqual([(await (catatKeKas(db))).total, await saldo()], [90000, 90000]);
  assert.deepStrictEqual([(await (catatKeKas(db))).mutasi, await saldo()], [0, 90000]); // upload ulang file yang sama
  ((await (db.prepare('UPDATE orders SET cair_jumlah = 85000 WHERE id = ?').run(a))));
  assert.deepStrictEqual([(await (catatKeKas(db))).total, await saldo()], [-5000, 85000]);
});

test('parser order: Shopee per pesanan, baris penjelasan TikTok dilewati, file lain ditolak', async () => {
  const shopee = bacaOrder(fileExcel([
    ['No. Pesanan', 'Status Pesanan', 'No. Resi', 'Nama Produk', 'Nomor Referensi SKU', 'Jumlah', 'Harga Setelah Diskon'],
    ['2612A', 'Perlu Dikirim', 'SPX1', 'Aulet', 'A1', 2, 5000],
    ['2612A', 'Perlu Dikirim', '', 'Botol', 'B1', 0, 3000],
    ['2612B', 'Selesai', 'SPX2', 'Aulet', 'A1', 1, 5000],
  ]));
  assert.deepStrictEqual([shopee.marketplace, shopee.orders.length, shopee.baris, shopee.errors.length], ['shopee', 2, 3, 0]);
  const [a] = shopee.orders;
  assert.deepStrictEqual([a.resi, a.items.length, a.items[1].jumlah, a.items[1].harga], ['SPX1', 2, 1, 3000]); // jumlah 0 dianggap 1

  const tiktok = bacaOrder(fileExcel([
    ['Order ID', 'Order Status', 'Product Name', 'Seller SKU', 'Quantity', 'SKU Subtotal After Discount'],
    ['Platform unique order ID.', 'Order status.', '', '', '', ''],
    ['5770001', 'Shipped', 'Aulet', 'A1', 2, 9000],
  ]));
  assert.deepStrictEqual([tiktok.marketplace, tiktok.dilewati, tiktok.orders[0].items[0].harga], ['tiktok', 1, 4500]);

  assert.match(bacaOrder(fileExcel([['Nama', 'Alamat'], ['Budi', 'Jl. A']])).errors[0], /bukan file daftar orderan/);
});
