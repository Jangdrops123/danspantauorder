const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const lap = require('../src/layanan-laporan');

const HARI = { dari: '2026-12-04', sampai: '2026-12-04' };
const angka = (l, label) => (l.ringkasan.find((r) => r.label === label) || {}).nilai;
const toko = async (db, nama, idP) => Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES ('shopee', ?, '2026-12-01', ?)").run(nama, idP)).lastInsertRowid);
let n = 0;
async function pesanan(db, idToko, total, lain = {}, items = [['A', 1, total]]) {
  const o = { waktu_pesanan: '2026-12-04 10:00:00', status: 'masuk', mp_batal: 0, mp_belum_bayar: 0, batal_gudang_pada: null, dikirim_pada: null, retur_sejak: null, retur_diterima_pada: null, retur_kondisi: null, retur_tanpa_barang: 0, ...lain };
  const id = Number((await db.prepare(`INSERT INTO orders (marketplace, no_pesanan, waktu_pesanan, total, status, mp_batal, mp_belum_bayar, batal_gudang_pada, dikirim_pada,
      retur_sejak, retur_diterima_pada, retur_kondisi, retur_tanpa_barang, toko_id, dibuat, diubah) VALUES ('shopee', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-12-04', '2026-12-04')`)
    .run(`N${n++}`, o.waktu_pesanan, total, o.status, o.mp_batal, o.mp_belum_bayar, o.batal_gudang_pada, o.dikirim_pada, o.retur_sejak, o.retur_diterima_pada, o.retur_kondisi, o.retur_tanpa_barang, idToko)).lastInsertRowid);
  for (const [sku, jumlah, harga] of items) await db.prepare('INSERT INTO order_items (order_id, sku, jumlah, harga) VALUES (?, ?, ?, ?)').run(id, sku, jumlah, harga);
  return id;
}

test('mp barang sku gabungan', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP);
  await pesanan(db, t, 200, {}, [['A+B', 2, 100]]); await pesanan(db, t, 50, {}, [['A', 1, 50]]); await pesanan(db, t, 99, { mp_batal: 1 }, [['A', 1, 99]]);
  const l = await lap.laporan(db, 'mp-barang', HARI);
  assert.deepStrictEqual(l.baris.map((b) => [b.barang, b.pcs, b.omzet]), [['A+B', 2, 200], ['A', 1, 50]]);
  assert.strictEqual(angka(l, 'Omzet'), 250);
});

test('marketplace satu baris per barang', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP);
  await pesanan(db, t, 300, {}, [['A', 2, 100], ['B', 1, 100]]);
  await pesanan(db, t, 50, {}, []); // tanpa item
  const l = await lap.laporan(db, 'marketplace', HARI);
  assert.deepStrictEqual(l.kolom.map((k) => k.judul), ['No. pesanan', 'Tanggal', 'Marketplace', 'Toko', 'Barang', 'Qty', 'Total', 'Status', 'Tanda']);
  const rows = l.baris.map((b) => [b.barang ?? null, b.qty ?? null, b.total ?? null]);
  assert.deepStrictEqual(rows.sort((x, y) => String(x[0]).localeCompare(String(y[0]))), [['A', 2, 300], ['B', 1, null], [null, null, 50]]);
  assert.strictEqual(l.total_baris, 3);
  assert.strictEqual(angka(l, 'Nilai bersih'), 350); // ringkasan tidak berubah
});

test('mp per perusahaan', async () => {
  const { db, idP } = await dbUji();
  const lain = Number((await db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Dua', '2026-12-01')").run()).lastInsertRowid);
  await pesanan(db, await toko(db, 'T1', idP), 100); await pesanan(db, await toko(db, 'T1b', idP), 40); await pesanan(db, await toko(db, 'T2', lain), 300);
  const l = await lap.laporan(db, 'mp-perusahaan', HARI);
  assert.deepStrictEqual(l.rekap.baris, [['PT Dua', 1, 300], ['Perusahaan Utama', 2, 140]]);
  assert.deepStrictEqual(l.baris.map((b) => [b.perusahaan, b.toko, b.pesanan, b.omzet]), [['PT Dua', 'T2', 1, 300], ['Perusahaan Utama', 'T1', 1, 100], ['Perusahaan Utama', 'T1b', 1, 40]]);
});

test('mp batal jenis', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP);
  await pesanan(db, t, 10, { status: 'batal', batal_gudang_pada: '2026-12-04 15:00' });
  await pesanan(db, t, 20, { status: 'batal', mp_batal: 1 });
  await pesanan(db, t, 30, { status: 'retur', mp_batal: 1, dikirim_pada: '2026-12-04 12:00' });
  const l = await lap.laporan(db, 'mp-batal', HARI);
  assert.deepStrictEqual(l.baris.map((b) => b.jenis).sort(), ['Dibatalkan marketplace', 'Paket sisa (gagal kirim)']);
  assert.strictEqual(angka(l, 'Paket sisa (gagal kirim)'), 1);
  assert.strictEqual(angka(l, 'Nilai'), 30);
});

test('mp retur', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP);
  const r = { status: 'retur', waktu_pesanan: '2026-11-20 10:00:00', retur_sejak: '2026-12-04 08:00:00' };
  await pesanan(db, t, 10, { ...r, retur_diterima_pada: '2026-12-04 09:00', retur_kondisi: 'baik' });
  await pesanan(db, t, 20, { ...r, retur_tanpa_barang: 1 });
  await pesanan(db, t, 30, r);
  await pesanan(db, t, 40, { ...r, retur_sejak: '2026-11-25 08:00:00' });
  const l = await lap.laporan(db, 'mp-retur', HARI);
  assert.deepStrictEqual([angka(l, 'Retur'), angka(l, 'Sudah kembali'), angka(l, 'Refund tanpa barang'), angka(l, 'Belum kembali')], [3, 1, 1, 1]);
});
