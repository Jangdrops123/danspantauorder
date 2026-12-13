const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const lap = require('../src/layanan-laporan');
const master = require('../src/layanan-master-barang');

const HARI = { dari: '2026-12-04', sampai: '2026-12-04' };
const angka = (l, label) => (l.ringkasan.find((r) => r.label === label) || {}).nilai;
let n = 0;
async function siap() {
  const u = await dbUji();
  u.toko = Number((await u.db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES ('offline', 'Toko', '2026-12-01', ?)").run(u.idP)).lastInsertRowid);
  u.a = (await master.simpanBarang(u.db, { kode: 'A', kategori: 'Heels' }, { perusahaan: u.idP })).id;
  u.b = (await master.simpanBarang(u.db, { kode: 'B' }, { perusahaan: u.idP })).id;
  u.jaga = async (kasir, selisih = 0) => Number((await u.db.prepare("INSERT INTO pos_jaga (toko_id, kasir_id, kasir, buka_pada, tutup_pada, selisih) VALUES (?, 1, ?, '2026-12-04 08:00:00', '2026-12-04 17:00:00', ?)").run(u.toko, kasir, selisih)).lastInsertRowid);
  u.jual = async (jaga, pelanggan, items, batal = false) => {
    const total = items.reduce((s, [, j, h]) => s + j * h, 0);
    const id = Number((await u.db.prepare(`INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, pelanggan, total, total_qty, hpp, cara_bayar, dibayar, batal_pada)
      VALUES (?, ?, ?, '2026-12-04 10:00:00', ?, ?, ?, ?, 'tunai', ?, ?)`).run(`J${n++}`, jaga, u.toko, pelanggan, total, items.reduce((s, [, j]) => s + j, 0), items.reduce((s, [, j, , hpp]) => s + j * hpp, 0), total, batal ? '2026-12-04 11:00:00' : null)).lastInsertRowid);
    for (const [barang, jumlah, harga, hpp] of items) await u.db.prepare('INSERT INTO pos_jual_item (jual_id, barang_id, kode, jumlah, harga, hpp) VALUES (?, ?, ?, ?, ?, ?)').run(id, barang === 'A' ? u.a : u.b, barang, jumlah, harga, jumlah * hpp); // hpp item = per baris, seperti layanan-pos
  };
  return u;
}

test('pos per barang', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, 'Budi', [['A', 2, 100, 60], ['B', 1, 50, 20]]); await u.jual(j, 'Budi', [['A', 5, 100, 60]], true);
  const l = await lap.laporan(u.db, 'pos-barang', HARI);
  assert.deepStrictEqual(l.baris.map((b) => [b.barang, b.pcs, b.omzet]), [['A', 2, 200], ['B', 1, 50]]);
  assert.strictEqual(angka(l, 'Laba kotor'), undefined);
  assert.strictEqual(angka(await lap.laporan(u.db, 'pos-barang', { ...HARI, denganHpp: true }), 'Laba kotor'), 250 - 140);
});

test('pelanggan dikelompokkan', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, ' Budi ', [['A', 1, 100, 0]]); await u.jual(j, 'budi', [['A', 1, 100, 0]]); await u.jual(j, '', [['B', 1, 50, 0]]); await u.jual(j, null, [['B', 1, 50, 0]]);
  const l = await lap.laporan(u.db, 'pos-pelanggan', HARI);
  assert.deepStrictEqual(l.baris.map((b) => [b.pelanggan, b.transaksi, b.omzet]), [['Budi (belum terdaftar)', 2, 200], ['Tanpa nama', 2, 100]]);
});

test('pos per kategori', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, '', [['A', 2, 100, 0], ['B', 1, 50, 0]]);
  assert.deepStrictEqual((await lap.laporan(u.db, 'pos-kategori', HARI)).baris.map((b) => [b.kategori, b.omzet]), [['Heels', 200], ['Tanpa kategori', 50]]);
});

test('kasir rekap per shift', async () => {
  const u = await siap();
  await u.jual(await u.jaga('Sari', -5000), '', [['A', 1, 100, 0]]); await u.jual(await u.jaga('Dewi', 0), '', [['B', 1, 50, 0]]);
  const l = await lap.laporan(u.db, 'kasir', HARI);
  assert.strictEqual(l.rekap.baris.length, 2);
  assert.ok(l.rekap.baris.some((b) => b.includes('Sari') && b.includes(-5000)));
});

test('detail penjualan: per nota, tanpa batal, HPP hanya dengan izin', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, 'Budi', [['A', 2, 100, 60], ['B', 1, 50, 20]]); await u.jual(j, 'Ani', [['A', 5, 100, 60]], true);
  const l = await lap.laporan(u.db, 'pos-detail', HARI);
  assert.deepStrictEqual(l.baris.map((b) => [b.pelanggan, b.barang, b.qty, b.omzet]), [['Budi', 'A ×2, B ×1', 3, 250]]);
  assert.strictEqual(l.baris[0].hpp, undefined); assert.strictEqual(angka(l, 'HPP'), undefined);
  assert.strictEqual(angka(l, 'Transaksi'), 1); assert.strictEqual(angka(l, 'Omzet'), 250);
  const h = await lap.laporan(u.db, 'pos-detail', { ...HARI, denganHpp: true });
  assert.deepStrictEqual([h.baris[0].hpp, h.baris[0].laba, angka(h, 'Laba kotor')], [140, 110, 110]);
  assert.strictEqual(h.nama_berkas, 'Detail_Penjualan_2026-12-04_sd_2026-12-04');
  assert.ok(typeof h.baris[0].id === 'number');
});

test('nama berkas: per Kasir & Shift', () => {
  assert.strictEqual(lap.namaBerkasLaporan({ judul: 'Penjualan per Kasir & Shift', periode: { dari: '2026-12-01', sampai: '2026-12-13' } }, 'xlsx'), 'Penjualan_per_Kasir_Shift_2026-12-01_sd_2026-12-13.xlsx');
});
