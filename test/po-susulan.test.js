const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const po = require('../src/layanan-po');
const { buatPo, terimaBarang, idPemasok } = require('./bantu-po');

test('susulan ikut pemasok dan ppn induk', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }], { ppn_persen: 11 });
  const lain = idPemasok(db, 'CV Lain');
  const s = buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk, pemasok_id: lain, ppn_persen: 0 });
  const p = po.ambilKepala(db, s);
  assert.strictEqual(p.induk_id, induk);
  assert.strictEqual(p.pemasok_id, po.ambilKepala(db, induk).pemasok_id);
  assert.strictEqual(p.ppn_persen, 11);
});

test('susulan tidak sah ditolak', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk });
  assert.throws(() => buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: s }), /susulan tidak bisa/);
  const draf = buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { draf: true });
  assert.throws(() => buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: draf }), /belum diterbitkan atau sudah dibatalkan/);
});

test('simpan ulang draf susulan', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk, draf: true });
  po.simpanDraf(db, s, { pemasok_id: idPemasok(db, 'CV Lain'), tanggal: '2026-12-05', items: [{ kode: 'B', jumlah: 6, harga: 1000 }] }, 'uji');
  const p = po.ambilKepala(db, s);
  assert.strictEqual(p.induk_id, induk);
  assert.strictEqual(p.pemasok_id, po.ambilKepala(db, induk).pemasok_id);
});

test('catatan per barang', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10, catatan: 'warna sesuai contoh' }]);
  assert.strictEqual(po.detail(db, id).items[0].catatan, 'warna sesuai contoh');
});

test('detail menampilkan susulan', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = buatPo(db, idP, [{ kode: 'B', jumlah: 5 }], { induk_id: induk });
  assert.strictEqual(po.detail(db, induk).susulan.length, 1);
  assert.strictEqual(po.detail(db, s).induk.id, induk);
  assert.strictEqual(po.detail(db, s).susulan.length, 0);
});

test('gabungan menjumlah', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 10, harga: 1000 }]);
  const s = buatPo(db, idP, [{ kode: 'B', jumlah: 5, harga: 2000 }], { induk_id: induk });
  for (const id of [induk, s]) {
    const g = po.gabungan(db, id);
    assert.deepStrictEqual(g.po.map((x) => x.id), [induk, s]);
    assert.strictEqual(g.total.pcs, 15);
    assert.strictEqual(g.total.nilai, 20000);
  }
});

test('daftar penerimaan', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 3 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 3 }]);
  const b = po.daftar(db, {}).baris.find((x) => x.id === id);
  assert.strictEqual(b.jumlah_terima, 2);
  assert.strictEqual(b.terima_terakhir, '2026-12-04');
});

test('susulan ikut perusahaan induk', () => {
  const { db, idP } = dbUji();
  db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Dua', '2026-12-04')").run();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const s = po.simpanDraf(db, 0, { induk_id: induk, tanggal: '2026-12-04', items: [{ kode: 'B', jumlah: 1, harga: 1000 }] }, 'uji');
  assert.strictEqual(po.ambilKepala(db, s).perusahaan_id, idP);
  const lain = Number(db.prepare("SELECT id FROM perusahaan WHERE nama = 'PT Dua'").get().id);
  assert.throws(() => po.simpanDraf(db, 0, { induk_id: induk, perusahaan_id: lain, tanggal: '2026-12-04', items: [{ kode: 'B', jumlah: 1, harga: 1000 }] }, 'uji'), /perusahaan lain/);
});

test('gabungan satu tabel', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 10, catatan: 'a' }]);
  const s = buatPo(db, idP, [{ kode: 'A', jumlah: 5, catatan: 'b' }, { kode: 'B', jumlah: 3 }], { induk_id: induk });
  terimaBarang(db, induk, [{ kode: 'A', jumlah: 12 }]);
  terimaBarang(db, s, [{ kode: 'C', jumlah: 1 }]);
  const g = po.gabungan(db, induk);
  assert.deepStrictEqual(g.barang.map((b) => [b.kode, b.jumlah, b.diterima, b.sisa, b.lebih, b.catatan]), [['A', 15, 12, 5, 2, 'a; b'], ['B', 3, 0, 3, 0, '']]);
  assert.deepStrictEqual(g.luar_po.map((x) => [x.kode, x.diterima]), [['C', 1]]);
});

test('rincian penerimaan', () => {
  const { db, idP } = dbUji();
  const id = buatPo(db, idP, [{ kode: 'A', jumlah: 10 }, { kode: 'B', jumlah: 4 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 3 }]);
  terimaBarang(db, id, [{ kode: 'A', jumlah: 2 }, { kode: 'B', jumlah: 4 }]);
  const p = po.detail(db, id);
  assert.deepStrictEqual(p.penerimaan.map((t) => t.items.map((i) => `${i.kode}:${i.jumlah}`).join(',')), ['A:3', 'A:2,B:4']);
});

test('susulan di bawah induk', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 1 }]);
  const lain = buatPo(db, idP, [{ kode: 'B', jumlah: 1 }]);
  const s = buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: induk });
  assert.deepStrictEqual(po.daftar(db, {}).baris.map((b) => b.id), [lain, induk, s]);
  assert.strictEqual(po.terbuka(db, {}).find((x) => x.id === s).induk_nomor, po.ambilKepala(db, induk).nomor);
});

test('susulan tanpa induk di hasil', () => {
  const { db, idP } = dbUji();
  const induk = buatPo(db, idP, [{ kode: 'A', jumlah: 1 }]);
  const s = buatPo(db, idP, [{ kode: 'C', jumlah: 1 }], { induk_id: induk });
  terimaBarang(db, s, [{ kode: 'C', jumlah: 1 }]); // susulan selesai, induk masih dipesan
  assert.deepStrictEqual(po.daftar(db, { status: 'selesai' }).baris.map((b) => b.id), [s]);
});
