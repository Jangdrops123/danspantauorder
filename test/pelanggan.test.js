const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const pel = require('../src/layanan-pelanggan');

test('simpan dan daftar', () => {
  const { db } = dbUji();
  const id = pel.simpan(db, 0, { nama: '  Budi   Santoso ', hp: '0812-3456', catatan: 'langganan' });
  db.prepare("INSERT INTO toko (marketplace, nama, dibuat) VALUES ('offline', 'T', '2026-12-01')").run();
  db.prepare("INSERT INTO pos_jaga (toko_id, kasir_id, buka_pada) VALUES (1, 1, '2026-12-01 08:00:00')").run();
  const jual = (waktu, total, batal = null) => db.prepare(`INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, pelanggan, pelanggan_id, total, total_qty, cara_bayar, dibayar, batal_pada)
    VALUES (?, 1, 1, ?, 'Budi Santoso', ?, ?, 1, 'tunai', ?, ?)`).run(`J${waktu}`, waktu, id, total, total, batal);
  jual('2026-12-01 10:00:00', 100); jual('2026-12-03 10:00:00', 50); jual('2026-12-04 10:00:00', 999, '2026-12-04 11:00:00');
  const [p] = pel.daftar(db, { cari: '3456' });
  assert.deepStrictEqual([p.nama, p.hp, p.transaksi, p.total, p.terakhir], ['Budi Santoso', '08123456', 2, 150, '2026-12-03 10:00']);
  assert.strictEqual(pel.daftar(db, { cari: 'budi' }).length, 1);
  assert.strictEqual(pel.daftar(db, { cari: 'siti' }).length, 0);
  assert.throws(() => pel.simpan(db, 0, { nama: 'B' }), /minimal 2/);
});

test('hp kembar', () => {
  const { db } = dbUji();
  const a = pel.simpan(db, 0, { nama: 'Budi', hp: '0812-3456' });
  assert.throws(() => pel.simpan(db, 0, { nama: 'Siti', hp: '08123456' }), /sudah dipakai/);
  pel.simpan(db, 0, { nama: 'Tanpa HP' }); pel.simpan(db, 0, { nama: 'Tanpa HP 2', hp: '' }); // HP kosong boleh banyak
  assert.strictEqual(pel.simpan(db, a, { nama: 'Budi S', hp: '08123456' }), a); // ubah dirinya sendiri boleh
});

test('jual dengan pelanggan', () => {
  const { db } = dbUji();
  const a = pel.simpan(db, 0, { nama: 'Budi' });
  assert.deepStrictEqual(pel.untukJual(db, a), { id: a, nama: 'Budi' });
  assert.strictEqual(pel.untukJual(db, ''), null); // penjualan umum
  pel.simpan(db, a, { nama: 'Budi', aktif: false });
  assert.throws(() => pel.untukJual(db, a), /tidak aktif/);
  assert.throws(() => pel.untukJual(db, 999), /tidak ditemukan/);
});
