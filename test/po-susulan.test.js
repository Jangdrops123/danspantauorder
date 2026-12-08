const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const po = require('../src/layanan-po');
const { buatPo, terimaBarang, idPemasok } = require('./bantu-po');

test('susulan ikut pemasok dan ppn induk', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }], { ppn_persen: 11 });
  const lain = await idPemasok(db, 'CV Lain');
  const s = await buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk, pemasok_id: lain, ppn_persen: 0 });
  const p = await po.ambilKepala(db, s);
  assert.strictEqual(p.induk_id, induk);
  assert.strictEqual(p.pemasok_id, (await (po.ambilKepala(db, induk))).pemasok_id);
  assert.strictEqual(p.ppn_persen, 11);
});

test('susulan tidak sah ditolak', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = await buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk });
  await assert.rejects(async () => buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: s }), /susulan tidak bisa/);
  const draf = await buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { draf: true });
  await assert.rejects(async () => buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: draf }), /belum diterbitkan atau sudah dibatalkan/);
});

test('simpan ulang draf susulan', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = await buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk, draf: true });
  await po.simpanDraf(db, s, { pemasok_id: await idPemasok(db, 'CV Lain'), tanggal: '2026-12-05', items: [{ kode: 'B', jumlah: 6, harga: 1000 }] }, 'uji');
  const p = await po.ambilKepala(db, s);
  assert.strictEqual(p.induk_id, induk);
  assert.strictEqual(p.pemasok_id, (await (po.ambilKepala(db, induk))).pemasok_id);
});

test('catatan per barang', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10, catatan: 'warna sesuai contoh' }]);
  assert.strictEqual((await (po.detail(db, id))).items[0].catatan, 'warna sesuai contoh');
});

test('detail menampilkan susulan', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = await buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk });
  assert.strictEqual((await (po.detail(db, induk))).susulan.length, 1);
  assert.strictEqual((await (po.detail(db, s))).induk.id, induk);
  assert.strictEqual((await (po.detail(db, s))).susulan.length, 0);
});

test('gabungan menjumlah', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 10, harga: 1000 }]);
  const s = await buatPo(db, idP, [{ kode: 'B', jumlah: 5, harga: 2000 }], { induk_id: induk });
  for (const id of [induk, s]) {
    const g = await po.gabungan(db, id);
    assert.deepStrictEqual(g.po.map((x) => x.id), [induk, s]);
    assert.strictEqual(g.total.pcs, 15);
    assert.strictEqual(g.total.nilai, 20000);
  }
});

test('daftar penerimaan', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 3 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 3 }]);
  const b = (await (po.daftar(db, {}))).baris.find((x) => x.id === id);
  assert.strictEqual(b.jumlah_terima, 2);
  assert.strictEqual(b.terima_terakhir, '2026-12-04');
});

test('susulan ikut perusahaan induk', async () => {
  const { db, idP } = await dbUji();
  ((await (db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Dua', '2026-12-04')").run())));
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = await po.simpanDraf(db, 0, { induk_id: induk, tanggal: '2026-12-04', items: [{ kode: 'B', jumlah: 1, harga: 1000 }] }, 'uji');
  assert.strictEqual((await (po.ambilKepala(db, s))).perusahaan_id, idP);
  const lain = Number(((await (db.prepare("SELECT id FROM perusahaan WHERE nama = 'PT Dua'").get()))).id);
  await assert.rejects(async () => await po.simpanDraf(db, 0, { induk_id: induk, perusahaan_id: lain, tanggal: '2026-12-04', items: [{ kode: 'B', jumlah: 1, harga: 1000 }] }, 'uji'), /perusahaan lain/);
});

test('gabungan satu tabel', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 10, catatan: 'a' }]);
  const s = await buatPo(db, idP, [{ kode: 'A', jumlah: 5, catatan: 'b' }, { kode: 'B', jumlah: 3 }], { induk_id: induk });
  await terimaBarang(db, induk, [{ kode: 'A', jumlah: 12 }]);
  await terimaBarang(db, s, [{ kode: 'C', jumlah: 1 }]);
  const g = await po.gabungan(db, induk);
  assert.deepStrictEqual(g.barang.map((b) => [b.kode, b.jumlah, b.diterima, b.sisa, b.lebih, b.catatan]), [['A', 15, 12, 5, 2, 'a; b'], ['B', 3, 0, 3, 0, '']]);
  assert.deepStrictEqual(g.luar_po.map((x) => [x.kode, x.diterima]), [['C', 1]]);
});

test('rincian penerimaan', async () => {
  const { db, idP } = await dbUji();
  const id = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }, { kode: 'B', jumlah: 4 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 3 }]);
  await terimaBarang(db, id, [{ kode: 'A', jumlah: 2 }, { kode: 'B', jumlah: 4 }]);
  const p = await po.detail(db, id);
  assert.deepStrictEqual(p.penerimaan.map((t) => t.items.map((i) => `${i.kode}:${i.jumlah}`).join(',')), ['A:3', 'A:2,B:4']);
});

test('susulan di bawah induk', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 1 }]);
  const lain = await buatPo(db, idP, [{ kode: 'B', jumlah: 1 }]);
  const s = await buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: induk });
  assert.deepStrictEqual((await (po.daftar(db, {}))).baris.map((b) => b.id), [lain, induk, s]);
  assert.strictEqual((await (po.terbuka(db, {}))).find((x) => x.id === s).induk_nomor, (await (po.ambilKepala(db, induk))).nomor);
});

test('susulan tanpa induk di hasil', async () => {
  const { db, idP } = await dbUji();
  const induk = await buatPo(db, idP, [{ kode: 'A', jumlah: 1 }]);
  const s = await buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: induk });
  await terimaBarang(db, s, [{ kode: 'C', jumlah: 1 }]); // susulan selesai, induk masih dipesan
  assert.deepStrictEqual((await (po.daftar(db, { status: 'selesai' }))).baris.map((b) => b.id), [s]);
});
