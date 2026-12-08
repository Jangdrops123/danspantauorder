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
  const toko = await u.db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES ('offline', 'Toko', '2026-12-01', ?)").run(u.idP);
  u.toko = Number(toko.lastInsertRowid);
  u.a = (await (master.simpanBarang(u.db, { kode: 'A', kategori: 'Heels' }, { perusahaan: u.idP }))).id;
  u.b = (await (master.simpanBarang(u.db, { kode: 'B' }, { perusahaan: u.idP }))).id;
  u.jaga = async (kasir, selisih = 0) => {
    const jaga = await u.db.prepare("INSERT INTO pos_jaga (toko_id, kasir_id, kasir, buka_pada, tutup_pada, selisih) VALUES (?, 1, ?, '2026-12-04 08:00:00', '2026-12-04 17:00:00', ?)").run(u.toko, kasir, selisih);
    return Number(jaga.lastInsertRowid);
  };
  u.jual = async (jaga, pelanggan, items, batal = false) => {
    const total = items.reduce((s, [, j, h]) => s + j * h, 0);
    const qty = items.reduce((s, [, j]) => s + j, 0);
    const hpp = items.reduce((s, [, j, , h]) => s + j * h, 0);
    const jual = await u.db.prepare(`INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, pelanggan, total, total_qty, hpp, cara_bayar, dibayar, batal_pada)
      VALUES (?, ?, ?, '2026-12-04 10:00:00', ?, ?, ?, ?, 'tunai', ?, ?)`)
      .run(`J${n++}`, jaga, u.toko, pelanggan, total, qty, hpp, total, batal ? '2026-12-04 11:00:00' : null);
    const id = Number(jual.lastInsertRowid);
    for (const [barang, jumlah, harga, h] of items) {
      await u.db.prepare('INSERT INTO pos_jual_item (jual_id, barang_id, kode, jumlah, harga, hpp) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, barang === 'A' ? u.a : u.b, barang, jumlah, harga, jumlah * h); // hpp item = per baris, seperti layanan-pos
    }
  };
  return u;
}

test('pos per barang', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, 'Budi', [['A', 2, 100, 60], ['B', 1, 50, 20]]); await u.jual(j, 'Budi', [['A', 5, 100, 60]], true);
  const l = (await lap.laporan(u.db, 'pos-barang', HARI));
  assert.deepStrictEqual(l.baris.map((b) => [b.barang, b.pcs, b.omzet]), [['A', 2, 200], ['B', 1, 50]]);
  assert.strictEqual(angka(l, 'Laba kotor'), undefined);
  assert.strictEqual(angka((await lap.laporan(u.db, 'pos-barang', { ...HARI, denganHpp: true })), 'Laba kotor'), 250 - 140);
});

test('pelanggan dikelompokkan', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, ' Budi ', [['A', 1, 100, 0]]); await u.jual(j, 'budi', [['A', 1, 100, 0]]); await u.jual(j, '', [['B', 1, 50, 0]]); await u.jual(j, null, [['B', 1, 50, 0]]);
  const l = (await lap.laporan(u.db, 'pos-pelanggan', HARI));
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
  const l = (await lap.laporan(u.db, 'kasir', HARI));
  assert.strictEqual(l.rekap.baris.length, 2);
  assert.ok(l.rekap.baris.some((b) => b.includes('Sari') && b.includes(-5000)));
});
