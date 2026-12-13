const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const { buatPo, idPemasok } = require('./bantu-po');
const lap = require('../src/layanan-laporan');
const pel = require('../src/layanan-pelanggan');

const HARI = { dari: '2026-12-04', sampai: '2026-12-04' };
const angka = (l, label) => (l.ringkasan.find((r) => r.label === label) || {}).nilai;
const toko = async (db, mp, nama, idP) => Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES (?, ?, '2026-12-01', ?)").run(mp, nama, idP)).lastInsertRowid);
let n = 0;
const pesanan = async (db, idToko, total) => {
  const id = Number((await db.prepare(`INSERT INTO orders (marketplace, no_pesanan, waktu_pesanan, total, status, toko_id, dibuat, diubah)
    VALUES ('shopee', ?, '2026-12-04 10:00:00', ?, 'masuk', ?, '2026-12-04', '2026-12-04')`).run(`F${n++}`, total, idToko)).lastInsertRowid);
  await db.prepare("INSERT INTO order_items (order_id, sku, jumlah, harga) VALUES (?, 'A', 1, ?)").run(id, total);
};
const jaga = async (db, idToko) => Number((await db.prepare("INSERT INTO pos_jaga (toko_id, kasir_id, kasir, buka_pada) VALUES (?, 1, 'Sari', '2026-12-04 08:00:00')").run(idToko)).lastInsertRowid);
const jual = async (db, idJaga, idToko, total, pelanggan = null, pelangganId = null) => await db.prepare(`INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, pelanggan, pelanggan_id, total, total_qty, cara_bayar, dibayar)
  VALUES (?, ?, ?, '2026-12-04 10:00:00', ?, ?, ?, 1, 'tunai', ?)`).run(`J${n++}`, idJaga, idToko, pelanggan, pelangganId, total, total);

test('filter toko marketplace', async () => {
  const { db, idP } = await dbUji();
  const a = await toko(db, 'shopee', 'Toko A', idP); const b = await toko(db, 'shopee', 'Toko B', idP);
  await pesanan(db, a, 100); await pesanan(db, b, 30);
  for (const jenis of ['marketplace', 'mp-barang', 'mp-perusahaan']) assert.strictEqual(angka(await lap.laporan(db, jenis, { ...HARI, toko: b }), jenis === 'marketplace' ? 'Nilai bersih' : 'Omzet'), 30, jenis);
  assert.strictEqual(angka(await lap.laporan(db, 'marketplace', HARI), 'Nilai bersih'), 130);
  assert.strictEqual((await lap.laporan(db, 'marketplace', { ...HARI, toko: b })).saring, 'Toko: Toko B');
  assert.strictEqual((await lap.laporan(db, 'marketplace', { ...HARI, toko: 999 })).total_baris, 0); // id tak dikenal = kosong, tidak error
});

test('filter pemasok', async () => {
  const { db, idP } = await dbUji();
  await buatPo(db, idP, [{ kode: 'A', jumlah: 10, harga: 1000 }]);
  const dua = await idPemasok(db, 'CV Dua');
  await buatPo(db, idP, [{ kode: 'A', jumlah: 5, harga: 1000 }], { pemasok_id: dua });
  for (const jenis of ['beli-barang', 'beli-pemasok', 'beli-perusahaan']) assert.strictEqual(angka(await lap.laporan(db, jenis, { ...HARI, pemasok: dua }), 'Nilai barang'), 5000, jenis);
  const po = await lap.laporan(db, 'po', { ...HARI, pemasok: dua });
  assert.deepStrictEqual([po.total_baris, po.saring], [1, 'Pemasok: CV Dua']);
});

test('filter toko offline', async () => {
  const { db, idP } = await dbUji();
  const a = await toko(db, 'offline', 'Kios A', idP); const b = await toko(db, 'offline', 'Kios B', idP);
  await jual(db, await jaga(db, a), a, 100); await jual(db, await jaga(db, b), b, 30);
  const l = await lap.laporan(db, 'kasir', { ...HARI, toko: b });
  assert.strictEqual(angka(l, 'Total penjualan'), 30);
  assert.deepStrictEqual(l.rekap.baris.map((r) => r[1]), ['Kios B']); // rekap shift ikut filter toko
  assert.strictEqual(angka(await lap.laporan(db, 'pos-pelanggan', { ...HARI, toko: b }), 'Omzet'), 30);
});

test('filter pelanggan', async () => {
  const { db, idP } = await dbUji();
  const a = await toko(db, 'offline', 'Kios A', idP); const j = await jaga(db, a);
  const budi = await pel.simpan(db, 0, { nama: 'Budi' });
  await jual(db, j, a, 100, 'Budi', budi); await jual(db, j, a, 30, 'Siti');
  const l = await lap.laporan(db, 'kasir', { ...HARI, pelanggan: budi });
  assert.deepStrictEqual([angka(l, 'Total penjualan'), l.rekap.baris[0][5], l.saring], [100, 100, 'Pelanggan: Budi']);
  assert.strictEqual(angka(await lap.laporan(db, 'pos-barang', { ...HARI, pelanggan: budi }), 'Omzet'), 0); // tanpa item di uji ini
});

test('pelanggan terdaftar dan lama', async () => {
  const { db, idP } = await dbUji();
  const a = await toko(db, 'offline', 'Kios A', idP); const j = await jaga(db, a);
  const budi = await pel.simpan(db, 0, { nama: 'Budi' });
  await jual(db, j, a, 100, 'Budi', budi); await jual(db, j, a, 50, 'Budi', budi); await jual(db, j, a, 30, ' budi '); await jual(db, j, a, 10, '');
  const l = await lap.laporan(db, 'pos-pelanggan', HARI);
  assert.deepStrictEqual(l.baris.map((b) => [b.pelanggan, b.transaksi, b.omzet]), [['Budi', 2, 150], ['budi (belum terdaftar)', 1, 30], ['Tanpa nama', 1, 10]]);
  assert.strictEqual(angka(l, 'Pelanggan'), 2);
});

test('saring ditulis di excel', async () => {
  const XLSX = require('xlsx');
  const { db, idP } = await dbUji();
  const b = await toko(db, 'shopee', 'Toko B', idP);
  const buku = XLSX.read(lap.bukuExcel(await lap.laporan(db, 'marketplace', { ...HARI, toko: b })));
  assert.ok(XLSX.utils.sheet_to_json(buku.Sheets.Ringkasan, { header: 1 }).some((r) => r[0] === 'Toko: Toko B'));
  assert.strictEqual((await lap.laporan(db, 'marketplace', HARI)).saring, '');
});

test('pilihan filter mengikuti izin dan perusahaan', async () => {
  const { pasangRuteLaporan } = require('../src/rute-laporan');
  const { db, idP } = await dbUji();
  const lain = Number((await db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Dua', '2026-12-01')").run()).lastInsertRowid);
  await toko(db, 'shopee', 'Toko A', idP); await toko(db, 'shopee', 'Toko Lain', lain); await toko(db, 'offline', 'Kios A', idP);
  const rute = {};
  pasangRuteLaporan({ get: (alamat, ...h) => { rute[alamat] = h; } }, db);
  const minta = async (izin, kelompok, lingkup = 0) => { const r = { kode: 200 }; await rute['/laporan/pilihan'][0]({ izin, lingkup, query: { kelompok } }, { status: (k) => { r.kode = k; return { json: () => r } } , json: (d) => { r.isi = d; return r; } }); return r; };
  assert.deepStrictEqual((await minta(null, 'marketplace', idP)).isi.toko.map((t) => t.nama), ['Toko A']);
  assert.deepStrictEqual((await minta(null, 'offline')).isi.toko.map((t) => t.nama), ['Kios A']);
  assert.strictEqual((await minta(['laporan', 'stok'], 'marketplace')).kode, 403);
});

test('perbaikan review filter', async () => {
  const { db, idP } = await dbUji();
  const lain = Number((await db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Dua', '2026-12-01')").run()).lastInsertRowid);
  const t2 = await toko(db, 'shopee', 'Toko Rahasia', lain);
  assert.strictEqual((await lap.laporan(db, 'marketplace', { ...HARI, perusahaan: idP, toko: t2 })).saring, 'Toko: (tidak ditemukan)');
  const a = await toko(db, 'offline', 'Kios A', idP);
  const budi = await pel.simpan(db, 0, { nama: 'Budi 2', hp: '0899' }); await pel.simpan(db, 0, { nama: 'Siti', hp: '0822' });
  assert.deepStrictEqual((await pel.daftar(db, { cari: 'Budi 2' })).map((p) => p.nama), ['Budi 2']); // nama berangka tidak melebar ke HP
  await jual(db, await jaga(db, a), a, 100, 'Budi 2', budi); await jaga(db, a); // shift kedua tanpa transaksi Budi
  assert.strictEqual((await lap.laporan(db, 'kasir', { ...HARI, pelanggan: budi })).rekap.baris.length, 1);
});

test('filter pelanggan: detail penjualan', async () => {
  const { db, idP } = await dbUji();
  const a = await toko(db, 'offline', 'Kios A', idP); const j = await jaga(db, a);
  const budi = await pel.simpan(db, 0, { nama: 'Budi' });
  await jual(db, j, a, 100, 'Budi', budi); await jual(db, j, a, 30, 'Siti');
  const l = await lap.laporan(db, 'pos-detail', { ...HARI, pelanggan: budi });
  assert.deepStrictEqual(l.baris.map((b) => [b.pelanggan, b.omzet]), [['Budi', 100]]);
  assert.strictEqual(angka(l, 'Omzet'), 100);
});
