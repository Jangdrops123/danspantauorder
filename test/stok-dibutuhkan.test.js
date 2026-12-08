// Kolom "dibutuhkan" di daftar stok: barang (dan dus) yang diperlukan pesanan berstatus masuk.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');

async function siapkan() {
  const { db, idP } = await dbUji();
  const sisip = async (sql, ...p) => Number((await db.prepare(sql).run(...p)).lastInsertRowid);
  const barang = async (kode, p, jenis = 'barang', kemasan = null) =>
    await sisip("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, jenis, kemasan_id) VALUES (?, ?, '2026-12-01', ?, ?, ?)", kode, kode, p, jenis, kemasan);
  const idP2 = await sisip("INSERT INTO perusahaan (nama, dibuat) VALUES ('Kedua', '2026-12-01')");
  await sisip("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES ('shopee', 'Toko Kedua', '2026-12-01', ?)", idP2);
  const id = {};
  id.DUS = await barang('DUS', idP);
  id.A = await barang('A', idP, 'barang', id.DUS);
  id.B = await barang('B', idP);
  id.BND = await barang('BND', idP, 'bundle');
  id.A2 = await barang('A', idP2);
  await db.prepare('INSERT INTO bundle_isi (bundle_id, barang_id, jumlah) VALUES (?, ?, 2), (?, ?, 1)').run(id.BND, id.A, id.BND, id.B);
  let n = 0;
  const order = async (status, item, toko = null) => {
    const o = await sisip("INSERT INTO orders (marketplace, no_pesanan, status, toko_id, dibuat, diubah) VALUES ('shopee', ?, ?, ?, '2026-12-01', '2026-12-01')", `N${++n}`, status, toko);
    for (const [sku, jumlah] of item) await db.prepare('INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, ?, ?)').run(o, sku, jumlah);
    return o;
  };
  return { db, id, order };
}

test('dibutuhkan: bundle diurai, SKU gabungan, perusahaan toko, catatan saat keluar, dus', async () => {
  const { db, id, order } = await siapkan();
  await order('masuk', [['A', 3]]);
  await order('masuk', [['A + B', 1]]);
  await order('masuk', [['BND', 2]]);
  await order('masuk', [['XX', 5]]); // SKU belum terdaftar: tidak dihitung
  const toko2 = (await db.prepare("SELECT id FROM toko WHERE nama = 'Toko Kedua'").get()).id;
  await order('masuk', [['a', 2]], toko2); // barang perusahaan toko, kode tidak peka huruf
  const dicatat = await order('masuk', [['A', 100]]);
  await db.prepare('INSERT INTO kebutuhan_pesanan (order_id, barang_id, jumlah) VALUES (?, ?, 7)').run(dicatat, id.B); // catatan menang atas SKU
  await order('selesai', [['A', 50]]); // bukan status masuk
  const baris = new Map((await stok.daftarStok(db)).baris.map((b) => [b.id, b.dibutuhkan]));
  assert.deepStrictEqual(Object.fromEntries(Object.entries(id).map(([k, v]) => [k, baris.get(v)])), { DUS: 8, A: 8, B: 10, BND: 0, A2: 2 });
});

test('daftarStok tidak menjalankan query per pesanan', async () => {
  const { db, order } = await siapkan();
  for (let i = 0; i < 40; i++) await order('masuk', [['A', 1], ['BND', 1]]);
  let n = 0;
  const asli = db.prepare.bind(db); // tanpa-await: membungkus fungsi, bukan memanggil query
  db.prepare = (sql) => {
    const p = asli(sql);
    for (const k of ['get', 'all', 'run']) { const f = p[k].bind(p); p[k] = (...a) => { n++; return f(...a); }; }
    return p;
  };
  try {
    const r = await stok.daftarStok(db);
    assert.strictEqual(r.baris.find((b) => b.kode === 'A' && b.perusahaan === 'Perusahaan Utama').dibutuhkan, 120);
  } finally {
    db.prepare = asli;
  }
  assert.ok(n < 30, `${n} query`);
});
