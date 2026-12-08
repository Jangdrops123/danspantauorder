// Kebenaran batched stok: daftarStok() (kolom dibutuhkan) harus menghasilkan peta yang IDENTIK dengan
// algoritme per-pesanan lama (kebutuhanOrder() + kemasanUntuk() dijumlahkan per pesanan).
// Tes ini mengunci refactor N+1 di layanan-stok.js: kalau implementasi batched menyimpang
// (mis. lupa dus, bundle, atau potret), tes ini gagal.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');

function petaSama(a, b) {
  if (a.size !== b.size) return { ok: false, alasan: `ukuran beda: ${a.size} vs ${b.size}` };
  for (const [k, v] of a) {
    if (b.get(k) !== v) return { ok: false, alasan: `kunci ${k}: ${v} vs ${b.get(k)}` };
  }
  return { ok: true };
}

test('dibutuhkan di daftarStok identik dengan loop per-pesanan (bundle, dus, potret)', async () => {
  const { db, idP } = await dbUji();
  const P = idP;

  // Barang: normal, bundle (isi 2 barang), dan dus (kemasan).
  const idB1 = Number((await db.prepare('INSERT INTO barang (kode, nama, dibuat, perusahaan_id, aktif) VALUES (?, ?, CURRENT_TIMESTAMP, ?, 1)').run('B1', 'B1', P)).lastInsertRowid);
  const idB2 = Number((await db.prepare('INSERT INTO barang (kode, nama, dibuat, perusahaan_id, aktif) VALUES (?, ?, CURRENT_TIMESTAMP, ?, 1)').run('B2', 'B2', P)).lastInsertRowid);
  const idDus = Number((await db.prepare('INSERT INTO barang (kode, nama, dibuat, perusahaan_id, aktif) VALUES (?, ?, CURRENT_TIMESTAMP, ?, 1)').run('DUS', 'DUS', P)).lastInsertRowid);
  // B1 memakai DUS sebagai kemasannya.
  await db.prepare('UPDATE barang SET kemasan_id = ? WHERE id = ?').run(idDus, idB1);
  // Bundle = B1 + B2
  const idBundle = Number((await db.prepare('INSERT INTO barang (kode, nama, dibuat, perusahaan_id, aktif, jenis) VALUES (?, ?, CURRENT_TIMESTAMP, ?, 1, ?)').run('BNDL', 'BNDL', P, 'bundle')).lastInsertRowid);
  await db.prepare('INSERT INTO bundle_isi (bundle_id, barang_id, jumlah) VALUES (?, ?, ?)').run(idBundle, idB1, 1);
  await db.prepare('INSERT INTO bundle_isi (bundle_id, barang_id, jumlah) VALUES (?, ?, ?)').run(idBundle, idB2, 2);

  // Pesanan 1: SKU normal + bundle (belum punya potret).
  const r1 = await db.prepare("INSERT INTO orders (marketplace, no_pesanan, status, dibuat, diubah) VALUES ('', 'P1', 'masuk', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)").run();
  const oid1 = Number(r1.lastInsertRowid);
  await db.prepare('INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, ?, ?)').run(oid1, 'B1 + BNDL', 2);

  // Pesanan 2: hanya bundle.
  const r2 = await db.prepare("INSERT INTO orders (marketplace, no_pesanan, status, dibuat, diubah) VALUES ('', 'P2', 'masuk', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)").run();
  const oid2 = Number(r2.lastInsertRowid);
  await db.prepare('INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, ?, ?)').run(oid2, 'BNDL', 1);

  // Pesanan 3: potret sudah tercatat (barang_tanda terisi) -> kebutuhan_pesanan dipakai.
  const r3 = await db.prepare("INSERT INTO orders (marketplace, no_pesanan, status, dibuat, diubah, barang_tanda) VALUES ('', 'P3', 'masuk', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, '[[\"b1\",1]]')").run();
  const oid3 = Number(r3.lastInsertRowid);
  await db.prepare('INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, ?, ?)').run(oid3, 'B1', 999); // diabaikan karena potret
  await db.prepare('INSERT INTO kebutuhan_pesanan (order_id, barang_id, jumlah) VALUES (?, ?, ?)').run(oid3, idB2, 5);

  // Referensi: loop per pesanan (algoritme lama).
  const ids = (await db.prepare("SELECT id FROM orders WHERE status = 'masuk' ORDER BY id").all()).map((r) => r.id);
  const ref = new Map();
  const tambah = (m) => { for (const [id, n] of m) ref.set(id, (ref.get(id) || 0) + n); };
  for (const id of ids) {
    const butuh = await stok.kebutuhanOrder(db, id);
    const dus = await stok.kemasanUntuk(db, butuh);
    tambah(butuh);
    tambah(dus);
  }

  // daftarStok menjumlahkan kebutuhan semua pesanan masuk sekaligus
  const batched = new Map((await stok.daftarStok(db)).baris.filter((b) => b.dibutuhkan).map((b) => [b.id, b.dibutuhkan]));
  const hasil = petaSama(batched, ref);
  assert.ok(hasil.ok, hasil.alasan);

});
