const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const pel = require('../src/layanan-pelanggan');

test('simpan dan daftar', async () => {
  const { db } = await dbUji();
  const id = await pel.simpan(db, 0, { nama: '  Budi   Santoso ', hp: '0812-3456', catatan: 'langganan' });
  const idToko = (await db.prepare("INSERT INTO toko (marketplace, nama, dibuat) VALUES ('offline', 'T', '2026-12-01')").run()).lastInsertRowid;
  const idJaga = (await db.prepare("INSERT INTO pos_jaga (toko_id, kasir_id, buka_pada) VALUES (?, 1, '2026-12-01 08:00:00')").run(idToko)).lastInsertRowid;
  const jual = async (waktu, total, batal = null) => ((await (db.prepare(`INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, pelanggan, pelanggan_id, total, total_qty, cara_bayar, dibayar, batal_pada)
    VALUES (?, ?, ?, ?, 'Budi Santoso', ?, ?, 1, 'tunai', ?, ?)`).run(`J${waktu}`, idJaga, idToko, waktu, id, total, total, batal))));
  await jual('2026-12-01 10:00:00', 100); await jual('2026-12-03 10:00:00', 50); await jual('2026-12-04 10:00:00', 999, '2026-12-04 11:00:00');
  const [p] = await pel.daftar(db, { cari: '3456' });
  assert.deepStrictEqual([p.nama, p.hp, p.transaksi, p.total, p.terakhir], ['Budi Santoso', '08123456', 2, 150, '2026-12-03 10:00']);
  assert.strictEqual((await (pel.daftar(db, { cari: 'budi' }))).length, 1);
  assert.strictEqual((await (pel.daftar(db, { cari: 'siti' }))).length, 0);
  await assert.rejects(async () => await pel.simpan(db, 0, { nama: 'B' }), /minimal 2/);
});

test('hp kembar', async () => {
  const { db } = await dbUji();
  const a = await pel.simpan(db, 0, { nama: 'Budi', hp: '0812-3456' });
  await assert.rejects(async () => await pel.simpan(db, 0, { nama: 'Siti', hp: '08123456' }), /sudah dipakai/);
  await pel.simpan(db, 0, { nama: 'Tanpa HP' }); await pel.simpan(db, 0, { nama: 'Tanpa HP 2', hp: '' }); // HP kosong boleh banyak
  assert.strictEqual(await pel.simpan(db, a, { nama: 'Budi S', hp: '08123456' }), a); // ubah dirinya sendiri boleh
});

test('jual dengan pelanggan', async () => {
  const { db } = await dbUji();
  const a = await pel.simpan(db, 0, { nama: 'Budi' });
  assert.deepStrictEqual(await pel.untukJual(db, a), { id: a, nama: 'Budi' });
  assert.strictEqual(await pel.untukJual(db, ''), null); // penjualan umum
  await pel.simpan(db, a, { nama: 'Budi', aktif: false });
  await assert.rejects(async () => await pel.untukJual(db, a), /tidak aktif/);
  await assert.rejects(async () => await pel.untukJual(db, 999), /tidak ditemukan/);
});
