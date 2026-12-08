const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const { buatPo, terimaBarang, idPemasok } = require('./bantu-po');
const lap = require('../src/layanan-laporan');

const HARI = { dari: '2026-12-04', sampai: '2026-12-04' };
const angka = (l, label) => (l.ringkasan.find((r) => r.label === label) || {}).nilai;

async function siap() {
  const u = await dbUji();
  const p1 = await buatPo(u.db, u.idP, [{ kode: 'A', jumlah: 10, harga: 1000 }, { kode: 'B', jumlah: 2, harga: 500 }]);
  const p2 = await buatPo(u.db, u.idP, [{ kode: 'A', jumlah: 5, harga: 1000 }], { pemasok_id: await idPemasok(u.db, 'CV Dua') });
  await terimaBarang(u.db, p1, [{ kode: 'A', jumlah: 4 }]);
  await terimaBarang(u.db, p1, [{ kode: 'B', jumlah: 2 }]);
  return { ...u, p1, p2 };
}

test('beli per barang', async () => {
  const { db } = await siap();
  const l = (await lap.laporan(db, 'beli-barang', HARI));
  assert.deepStrictEqual(l.baris.map((b) => [b.barang, b.dipesan, b.datang, b.nilai]), [['A', 15, 4, 15000], ['B', 2, 2, 1000]]);
  assert.strictEqual(angka(l, 'PO'), 2);
  assert.strictEqual(angka(l, 'Nilai barang'), 16000);
});

test('beli per pemasok', async () => {
  const { db } = await siap();
  const l = (await lap.laporan(db, 'beli-pemasok', HARI));
  assert.deepStrictEqual(l.baris.map((b) => [b.pemasok, b.po, b.nilai, b.nilai_datang]), [['CV Uji', 1, 11000, 5000], ['CV Dua', 1, 5000, 0]]);
});

test('beli per perusahaan', async () => {
  const { db } = await siap();
  const l = (await lap.laporan(db, 'beli-perusahaan', HARI));
  assert.deepStrictEqual(l.baris.map((b) => [b.perusahaan, b.po, b.nilai]), [['Perusahaan Utama', 2, 16000]]);
});

test('po kolom penerimaan', async () => {
  const { db, p1 } = await siap();
  const l = (await lap.laporan(db, 'po', HARI));
  const nomorP1 = (((await (db.prepare('SELECT nomor FROM po WHERE id = ?').get(p1)))).nomor);
  const b = l.baris.find((x) => x.nomor === nomorP1);
  assert.strictEqual(b.penerimaan, '2× · 2026-12-04');
});
