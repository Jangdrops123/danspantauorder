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

test('kasir: laci per shift, harga diubah, dan laba per faktur (pindahan Laporan Kasir)', async () => {
  const u = await siap();
  const j = await u.jaga('Sari', -5000);
  await u.db.prepare('UPDATE pos_jaga SET uang_awal = 100000, uang_seharusnya = 250000, uang_hitung = 245000 WHERE id = ?').run(j);
  const buka = Number((await u.db.prepare("INSERT INTO pos_jaga (toko_id, kasir_id, kasir, buka_pada, uang_awal) VALUES (?, 1, 'Dewi', '2026-12-04 18:00:00', 50000)").run(u.toko)).lastInsertRowid);
  await u.jual(j, '', [['A', 2, 100, 60]]);
  await u.jual(buka, '', [['B', 1, 50, 20]]);
  await u.db.prepare("UPDATE pos_jual_item SET harga_master = 120 WHERE kode = 'A'").run(); // A dijual 100, harga master 120
  await u.jual(j, '', [['A', 1, 100, 60]], true); // batal: tidak dihitung
  await u.db.prepare("UPDATE pos_jual_item SET harga_master = 150 WHERE harga_master IS NULL AND kode = 'A'").run();
  const l = await lap.laporan(u.db, 'kasir', { ...HARI, denganHpp: true });
  const judul = l.rekap.kolom.map((k) => k.judul);
  const kol = (b, nama) => b[judul.indexOf(nama)];
  const sari = l.rekap.baris.find((b) => b[0] === 'Sari'); const dewi = l.rekap.baris.find((b) => b[0] === 'Dewi');
  assert.deepStrictEqual([kol(sari, 'Laci awal'), kol(sari, 'Seharusnya'), kol(sari, 'Dihitung'), kol(sari, 'Selisih laci')], [100000, 250000, 245000, -5000]);
  assert.deepStrictEqual([kol(dewi, 'Laci awal'), kol(dewi, 'Dihitung'), kol(dewi, 'Selisih laci')], [50000, null, null]);
  assert.strictEqual(angka(l, 'Penjualan dengan harga diubah'), 1);
  assert.strictEqual(angka(l, 'Selisih harga diubah'), -40);
  assert.deepStrictEqual(l.baris.map((b) => b.laba).sort(), [30, 80, null].sort());
  assert.ok(!(await lap.laporan(u.db, 'kasir', HARI)).baris.some((b) => 'laba' in b));
});
