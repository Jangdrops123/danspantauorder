// Guard performa: daftarStok (dan kebutuhanMasuk di dalamnya) harus tetap di bawah 2 detik
// pada katalog yang representatif. Data uji dibuat di sini sendiri, supaya tes tidak bergantung
// pada isi database produksi dan bisa jalan di mesin mana pun.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const stok = require('../src/layanan-stok');

const N_BARANG = 2500;
const N_PESANAN = 200;

test('daftarStok tetap di bawah 2 detik pada katalog representatif', async () => {
  const { db } = await dbUji();

  // Barang + satu mutasi masuk per barang.
  const CHUNK = 500;
  for (let i = 0; i < N_BARANG; i += CHUNK) {
    const potong = Math.min(CHUNK, N_BARANG - i);
    const nilaiBarang = [];
    const tempatBarang = [];
    for (let j = 0; j < potong; j++) {
      const n = i + j + 1;
      const kode = `B${String(n).padStart(4, '0')}`;
      nilaiBarang.push(kode, kode, 1, 1);
      tempatBarang.push(`($${j * 4 + 1}, $${j * 4 + 2}, CURRENT_TIMESTAMP, $${j * 4 + 3}, $${j * 4 + 4})`);
    }
    await db.query(`INSERT INTO barang (kode, nama, dibuat, perusahaan_id, aktif) VALUES ${tempatBarang.join(', ')}`, nilaiBarang);

    const ids = (await db.prepare(`SELECT id FROM barang ORDER BY id DESC LIMIT ${potong}`).all()).map((r) => r.id).reverse();
    const nilaiMutasi = [];
    const tempatMutasi = [];
    for (let j = 0; j < potong; j++) {
      nilaiMutasi.push(ids[j], `masuk batch ${i + j}`);
      tempatMutasi.push(`($${j * 2 + 1}, 100, 'masuk', NULL, NULL, $${j * 2 + 2}, '', CURRENT_TIMESTAMP, NULL)`);
    }
    await db.query(`INSERT INTO mutasi_stok (barang_id, jumlah, jenis, slot, order_id, catatan, oleh, pada, modal) VALUES ${tempatMutasi.join(', ')}`, nilaiMutasi);
  }

  // Pesanan masuk + item (SKU gabungan) agar kebutuhanMasuk ikut bekerja.
  for (let i = 0; i < N_PESANAN; i++) {
    const r = await db.prepare(`INSERT INTO orders (marketplace, no_pesanan, status, dibuat, diubah) VALUES ('', 'P${i}', 'masuk', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`).run();
    const oid = r.lastInsertRowid;
    const a = (i * 3) % N_BARANG + 1;
    const b = (i * 3 + 1) % N_BARANG + 1;
    const c = (i * 3 + 2) % N_BARANG + 1;
    const sku = `B${String(a).padStart(4, '0')} + B${String(b).padStart(4, '0')} + B${String(c).padStart(4, '0')}`;
    await db.prepare('INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, ?, ?)').run(oid, sku, 2);
  }

  const t = Date.now();
  const hasil = await stok.daftarStok(db, {});
  const durasi = Date.now() - t;

  assert.ok(hasil.baris.length >= N_BARANG, `baris=${hasil.baris.length}`);
  assert.ok(durasi < 2000, `daftarStok butuh ${durasi} ms (batas 2000 ms)`);

  await db.close();
});