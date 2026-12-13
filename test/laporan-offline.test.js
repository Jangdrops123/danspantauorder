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

test('nota offline: barang per baris, hanya sah, kunci pelanggan sama dengan rekap', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, ' Budi ', [['A', 2, 100, 60], ['B', 1, 50, 20]]); await u.jual(j, 'budi', [['A', 1, 100, 60]]); await u.jual(j, 'Ani', [['A', 5, 100, 60]], true);
  const l = await lap.laporan(u.db, 'pos-pelanggan', HARI);
  assert.strictEqual(l.nota.length, 2);
  assert.ok(l.nota.every((n) => n.kunci === 'budi'));
  assert.strictEqual(l.baris[0].kunci, 'budi');
  const n = l.nota.find((x) => x.barang.length === 2);
  assert.deepStrictEqual(n.barang.map((b) => [b.qty, b.harga, b.subtotal]), [[2, 100, 200], [1, 50, 50]]);
  const h = await lap.laporan(u.db, 'kasir', { ...HARI, denganHpp: true });
  assert.ok(h.baris.every((b) => typeof b.id === 'number'));
  assert.ok(h.nota.every((x) => x.barang.every((b) => !('hpp' in b) && !('laba' in b))), 'rincian barang tanpa HPP/laba, juga untuk akun boleh lihat modal');
  assert.strictEqual(h.nota_terpotong, false);
});

test('nota offline: batas baris barang', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, '', [['A', 1, 100, 0], ['B', 1, 50, 0]]); await u.jual(j, '', [['A', 1, 100, 0]]);
  const l = await lap.laporan(u.db, 'kasir', { ...HARI, batas: 2 });
  assert.strictEqual(l.nota_terpotong, true);
  assert.ok(l.nota.reduce((s, x) => s + x.barang.length, 0) <= 2);
});

test('nota offline: tab tanpa buka-tutup tidak memuat nota di layar', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, 'Budi', [['A', 2, 100, 60]]);
  for (const jenis of ['pos-barang', 'pos-kategori']) assert.strictEqual((await lap.laporan(u.db, jenis, HARI)).nota, undefined, jenis);
  assert.strictEqual((await lap.laporan(u.db, 'pos-barang', { ...HARI, denganNota: true })).nota.length, 1);
});

test('excel: lembar Rincian Barang berisi angka', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, 'Budi', [['A', 2, 100, 60]]);
  const XLSX = require('xlsx');
  const ws = XLSX.read(lap.bukuExcel(await lap.laporan(u.db, 'pos-kategori', { ...HARI, denganHpp: true, denganNota: true }))).Sheets['Rincian Barang'];
  assert.deepStrictEqual(XLSX.utils.sheet_to_json(ws, { header: 1 })[0], ['Pelanggan', 'No_Dokumen', 'Waktu', 'Nama_Barang', 'Qty', 'Harga_Satuan', 'Subtotal']);
  for (const sel of ['E2', 'F2', 'G2']) assert.strictEqual(ws[sel].t, 'n', sel);
  assert.deepStrictEqual([ws.A2.v, ws.E2.v, ws.F2.v, ws.G2.v], ['Budi (belum terdaftar)', 2, 100, 200]);
});

test('nama berkas: per Kasir & Shift', () => {
  assert.strictEqual(lap.namaBerkasLaporan({ judul: 'Penjualan per Kasir & Shift', periode: { dari: '2026-12-01', sampai: '2026-12-13' } }, 'xlsx'), 'Penjualan_per_Kasir_Shift_2026-12-01_sd_2026-12-13.xlsx');
});
