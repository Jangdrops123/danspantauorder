// Perilaku SQLite yang harus tetap sama di PostgreSQL (temuan review Fase 2).
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const master = require('../src/layanan-master-barang');
const stok = require('../src/layanan-stok');
const karyawan = require('../src/layanan-karyawan');

// SQLite LIKE tidak punya karakter escape; PostgreSQL memakai \ kecuali ditulis ESCAPE ''.
test('LIKE tanpa escape: barang berisi \\ ketemu di pencarian', async () => {
  const { db, idP } = await dbUji();
  await master.simpanBarang(db, { kode: 'A\\B' }, { perusahaan: idP });
  assert.ok((await stok.daftarStok(db, { cari: 'a\\b', perusahaan: idP })).baris.some((x) => x.kode === 'A\\B'));
});

test('LIKE tanpa escape: kunci modal lama menemukan SKU berisi \\', async () => {
  const { db, idP } = await dbUji();
  await master.simpanBarang(db, { kode: 'A\\B', modal: 1000 }, { perusahaan: idP });
  const b = await db.prepare("SELECT id FROM barang WHERE kode = 'A\\B'").get();
  const o = Number((await db.prepare("INSERT INTO orders (marketplace, no_pesanan, status, dibuat, diubah) VALUES ('shopee', 'N1', 'selesai', '2026-12-01', '2026-12-01')").run()).lastInsertRowid);
  await db.prepare('INSERT INTO order_items (order_id, sku, jumlah, harga) VALUES (?, ?, 1, 5000)').run(o, 'A\\B');
  await stok.ubahBarang(db, b.id, { modal: 2000 }); // modal berganti: pesanan yang sudah keluar mengunci modal lama
  assert.deepStrictEqual(await db.prepare('SELECT order_id, modal FROM modal_pesanan WHERE barang_id = ?').all(b.id), [{ order_id: o, modal: 1000 }]);
});

test('NIP otomatis tetap jalan walau ada NIP K berakhiran huruf (CAST awalan angka seperti SQLite)', async () => {
  const { db } = await dbUji();
  await db.prepare("INSERT INTO karyawan (nip, nama, tanggal_masuk, dibuat) VALUES ('K01A', 'Lama', '2026-01-01', '2026-01-01')").run();
  await karyawan.simpan(db, 0, { nama: 'Budi' });
  assert.strictEqual((await db.prepare("SELECT nip FROM karyawan WHERE nama = 'Budi'").get()).nip, 'K002');
});

// Potongan SQL lingkup harus boolean (PostgreSQL menolak angka di posisi WHERE/AND).
test('akun kas: lingkup semua (0) dan tanpa akses (-1)', async () => {
  const kas = require('../src/layanan-kas');
  const { db, idP } = await dbUji();
  await db.prepare("INSERT INTO kas_akun (nama, jenis, perusahaan_id, dibuat) VALUES ('Kas Toko', 'kas', ?, '2026-12-01')").run(idP);
  assert.deepStrictEqual((await kas.daftarAkun(db, { lingkup: 0 })).map((a) => a.nama), ['Kas Toko']);
  assert.deepStrictEqual(await kas.daftarAkun(db, { lingkup: -1 }), []);
});

test('pesanan: lingkup tanpa akses (-1) lewat sqlLingkup dan syaratLingkup', async () => {
  const order = require('../src/layanan-order');
  const { db } = await dbUji();
  await db.prepare("INSERT INTO orders (marketplace, no_pesanan, status, dibuat, diubah) VALUES ('shopee', 'N1', 'masuk', '2026-12-01', '2026-12-01')").run();
  assert.strictEqual((await order.ringkasan(db, 0)).status.masuk, 1);
  assert.strictEqual((await order.ringkasan(db, -1)).status.masuk, 0); // sqlLingkup
  assert.strictEqual((await order.daftarOrder(db, { lingkup: -1 })).baris.length, 0); // syaratLingkup
});
