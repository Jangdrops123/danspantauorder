// Regresi balapan nomor dokumen: dengan pg.Pool beberapa permintaan bisa berjalan
// bersamaan, dan dulu urutan "baca terakhir lalu tulis terakhir + 1" membuat dua
// dokumen mendapat nomor yang sama (SQLite mengunci penulis sehingga tidak terlihat).
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const kas = require('../src/layanan-kas');
const pos = require('../src/layanan-pos');
const po = require('../src/layanan-po');
const stok = require('../src/layanan-stok');
const { idPemasok } = require('./bantu-po');

async function tokoUji(db, idP) {
  const laci = await kas.simpanAkun(db, 0, { nama: 'Laci Balap', jenis: 'kas' }, { lingkup: idP });
  return Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', 'Kios Balap', '2026-12-01', ?, ?)").run(idP, laci)).lastInsertRowid);
}

async function barangUji(db, idP, kode, stokAwal = 100) {
  const id = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, harga_jual, modal) VALUES (?, ?, '2026-12-01', ?, 5000, 3000)").run(kode, `Barang ${kode}`, idP)).lastInsertRowid);
  await stok.catatMutasi(db, id, stokAwal, 'masuk', 'stok awal', 'uji');
  return id;
}

test('kasir: 15 penjualan bersamaan mendapat nomor yang berbeda', async () => {
  const { db, idP } = await dbUji();
  const toko = await tokoUji(db, idP);
  const brg = await barangUji(db, idP, 'BLP1');
  const kasir = { id: 1, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);

  const hasil = await Promise.all(Array.from({ length: 15 }, async () =>
    await pos.jual(db, jaga, { items: [{ barang_id: brg, jumlah: 1 }], cara_bayar: 'tunai', dibayar: 5000 }, kasir)));

  const nomor = hasil.map((f) => f.nomor);
  assert.strictEqual(new Set(nomor).size, nomor.length, `nomor kembar: ${nomor.sort().join(', ')}`);
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM pos_jual WHERE nomor LIKE 'KS/%'").get()).n, 15);
  // Format dan urutan tetap: KS/<tahun>/<bulan>/0001..0015 tanpa lubang.
  const awalan = nomor[0].slice(0, nomor[0].lastIndexOf('/') + 1);
  assert.match(awalan, /^KS\/\d{4}\/\d{2}\/$/);
  assert.deepStrictEqual(nomor.map((n) => n.slice(awalan.length)).sort(),
    Array.from({ length: 15 }, (_, i) => String(i + 1).padStart(4, '0')));
  assert.strictEqual(await (async () => (await stok.ambilBarang(db, brg)).stok)(), 85);
});

test('PO: 12 PO diterbitkan bersamaan mendapat nomor yang berbeda', async () => {
  const { db, idP } = await dbUji();
  const pemasok = await idPemasok(db);
  await barangUji(db, idP, 'BLP2', 0);

  const draf = [];
  for (let i = 0; i < 12; i++) {
    draf.push(await po.simpanDraf(db, 0, {
      pemasok_id: pemasok, tanggal: '2026-12-04', items: [{ kode: 'BLP2', jumlah: 1, harga: 1000 }], perusahaan_id: idP,
    }, 'uji'));
  }
  const nomor = await Promise.all(draf.map(async (id) => await po.pesan(db, id, 'uji')));
  assert.strictEqual(new Set(nomor).size, nomor.length, `nomor kembar: ${nomor.sort().join(', ')}`);
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM po WHERE nomor IS NOT NULL").get()).n, 12);
  const awalan = nomor[0].slice(0, nomor[0].lastIndexOf('/') + 1);
  assert.match(awalan, /^PO\/\d{4}\/\d{2}\/$/);
  assert.deepStrictEqual(nomor.map((n) => n.slice(awalan.length)).sort(),
    Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(4, '0')));
});
