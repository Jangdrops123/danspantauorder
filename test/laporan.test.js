const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const { buatPo, terimaBarang } = require('./bantu-po');
const lap = require('../src/layanan-laporan');
const master = require('../src/layanan-master-barang');
const stok = require('../src/layanan-stok');

const HARI = { dari: '2026-12-04', sampai: '2026-12-04' };
const angka = (l, label) => (l.ringkasan.find((r) => r.label === label) || {}).nilai;

async function toko(db, nama, idP, marketplace = 'shopee') {
  return Number(((await (db.prepare('INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES (?, ?, ?, ?)').run(marketplace, nama, '2026-12-01', idP)))).lastInsertRowid);
}
async function pesanan(db, idToko, total, lain = {}) {
  const o = { marketplace: 'shopee', waktu_pesanan: '2026-12-04 10:00:00', dibuat: '2026-12-04 11:00:00', status: 'masuk', mp_batal: 0, mp_belum_bayar: 0, ...lain };
  const id = Number(((await (db.prepare(`INSERT INTO orders (marketplace, no_pesanan, waktu_pesanan, total, status, mp_batal, mp_belum_bayar, toko_id, dibuat, diubah)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(o.marketplace, `NO${Math.random()}`, o.waktu_pesanan, total, o.status, o.mp_batal, o.mp_belum_bayar, idToko, o.dibuat, o.dibuat))).lastInsertRowid));
  ((await (db.prepare("INSERT INTO order_items (order_id, sku, jumlah) VALUES (?, 'A', 1)").run(id))));
  return id;
}
async function jualKasir(db, idToko, total, { batal = false, hpp = 0, waktu = '2026-12-04 09:00:00' } = {}) {
  const jaga = Number(((await (db.prepare('INSERT INTO pos_jaga (toko_id, kasir_id, buka_pada) VALUES (?, 1, ?)').run(idToko, waktu)))).lastInsertRowid);
  ((await (db.prepare(`INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, total, total_qty, hpp, cara_bayar, dibayar, batal_pada)
    VALUES (?, ?, ?, ?, ?, 1, ?, 'tunai', ?, ?)`).run(`J${Math.random()}`, jaga, idToko, waktu, total, hpp, total, batal ? waktu : null))));
}

test('po ringkasan', async () => {
  const { db, idP } = await dbUji();
  const a = await buatPo(db, idP, [{ kode: 'A', jumlah: 10, harga: 1000 }]);
  await buatPo(db, idP, [{ kode: 'B', jumlah: 5, harga: 2000 }]);
  await buatPo(db, idP, [{ kode: 'C', jumlah: 1, harga: 1 }], { draf: true });
  await terimaBarang(db, a, [{ kode: 'A', jumlah: 4 }]);
  const l = (await lap.laporan(db, 'po', HARI));
  assert.strictEqual(angka(l, 'PO terbit'), 2);
  assert.strictEqual(angka(l, 'Nilai dipesan'), 20000);
  assert.strictEqual(angka(l, 'Nilai sudah datang'), 4000);
  assert.strictEqual(angka(l, 'PO masih menunggu'), 2);
  assert.strictEqual(l.baris.length, 2);
});

test('kasir batal tidak dihitung', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'Toko Offline', idP, 'offline');
  await jualKasir(db, t, 100000, { hpp: 60000 }); await jualKasir(db, t, 50000, { batal: true });
  const l = (await lap.laporan(db, 'kasir', HARI));
  assert.strictEqual(angka(l, 'Transaksi'), 1);
  assert.strictEqual(angka(l, 'Dibatalkan'), 1);
  assert.strictEqual(angka(l, 'Total penjualan'), 100000);
  assert.strictEqual(angka(l, 'HPP'), undefined);
  assert.strictEqual(angka((await lap.laporan(db, 'kasir', { ...HARI, denganHpp: true })), 'Laba kotor'), 40000);
  assert.ok(!l.kolom.some((k) => k.kunci === 'hpp'));
});

test('stok per jenis', async () => {
  const { db, idP } = await dbUji();
  await master.simpanBarang(db, { kode: 'A' }, { perusahaan: idP });
  await stok.stokMasukBanyak(db, { items: [{ kode: 'A', jumlah: 10 }] }, 'uji', idP);
  await stok.stokKeluarBanyak(db, { alasan: 'contoh foto', biaya: false, items: [{ kode: 'A', jumlah: 3 }] }, 'uji', idP);
  const hari = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  const l = (await lap.laporan(db, 'stok', { dari: hari, sampai: hari }));
  assert.strictEqual(angka(l, 'Perubahan stok bersih (pcs)'), 7);
  assert.deepStrictEqual(l.rekap.baris.map((b) => [b[0], b[1]]).sort(), [['Barang masuk', 10], ['Keluar manual', -3]].sort());
});

test('marketplace batal dan belum bayar', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'Toko A', idP);
  await pesanan(db, t, 100); await pesanan(db, t, 50, { mp_batal: 1 }); await pesanan(db, t, 30, { status: 'batal' }); await pesanan(db, t, 20, { mp_belum_bayar: 1 });
  const l = (await lap.laporan(db, 'marketplace', HARI));
  assert.strictEqual(angka(l, 'Pesanan'), 4);
  assert.strictEqual(angka(l, 'Nilai bersih'), 100);
  assert.strictEqual(angka(l, 'Batal'), 2);
  assert.strictEqual(angka(l, 'Belum dibayar'), 1);
  assert.deepStrictEqual(l.rekap.baris, [['shopee', 'Toko A', 1, 100]]);
});

test('marketplace tanpa waktu pesanan', async () => {
  const { db, idP } = await dbUji();
  await pesanan(db, await toko(db, 'T', idP), 70, { waktu_pesanan: '' });
  assert.strictEqual(angka((await lap.laporan(db, 'marketplace', HARI)), 'Nilai bersih'), 70);
});

test('lingkup perusahaan', async () => {
  const { db, idP } = await dbUji();
  const lain = Number(((await (db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Lain', '2026-12-01')").run()))).lastInsertRowid);
  await pesanan(db, await toko(db, 'Milik', idP), 100); await pesanan(db, await toko(db, 'Lain', lain), 999);
  assert.strictEqual(angka((await lap.laporan(db, 'marketplace', { ...HARI, perusahaan: idP })), 'Nilai bersih'), 100);
  assert.strictEqual(angka((await lap.laporan(db, 'marketplace', { ...HARI, perusahaan: 0 })), 'Nilai bersih'), 1099);
});

test('batas periode', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP);
  await pesanan(db, t, 1, { waktu_pesanan: '2026-12-04 00:00:00' }); await pesanan(db, t, 2, { waktu_pesanan: '2026-12-04 23:59:59' });
  await pesanan(db, t, 4, { waktu_pesanan: '2026-12-03 23:59:59' }); await pesanan(db, t, 8, { waktu_pesanan: '2026-12-05 00:00:00' });
  assert.strictEqual(angka((await lap.laporan(db, 'marketplace', HARI)), 'Nilai bersih'), 3);
  await assert.rejects(async () => (await lap.laporan(db, 'marketplace', { dari: '', sampai: '' })), /Pilih periode/);
  await assert.rejects(async () => (await lap.laporan(db, 'lain', HARI)), /tidak dikenal/);
});

test('ringkasan semua baris', async () => {
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP);
  await pesanan(db, t, 1); await pesanan(db, t, 2); await pesanan(db, t, 3);
  const l = (await lap.laporan(db, 'marketplace', { ...HARI, batas: 2 }));
  assert.deepStrictEqual([l.baris.length, l.total_baris, l.terpotong, angka(l, 'Nilai bersih')], [2, 3, true, 6]);
});

test('excel dua lembar', async () => {
  const XLSX = require('xlsx');
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP); await pesanan(db, t, 10); await pesanan(db, t, 20);
  const buku = XLSX.read((await lap.bukuExcel(await lap.laporan(db, 'marketplace', { ...HARI, batas: 20000 }))));
  assert.deepStrictEqual(buku.SheetNames, ['Ringkasan', 'Rincian']);
  assert.strictEqual(XLSX.utils.sheet_to_json(buku.Sheets.Rincian, { header: 1 }).length, 3);
});

test('excel tanpa hpp', async () => {
  const XLSX = require('xlsx');
  const { db, idP } = await dbUji();
  await jualKasir(db, await toko(db, 'Offline', idP, 'offline'), 1000, { hpp: 600 });
  const buku = XLSX.read((await lap.bukuExcel(await lap.laporan(db, 'kasir', HARI))));
  const teks = buku.SheetNames.map((n) => XLSX.utils.sheet_to_csv(buku.Sheets[n])).join('\n');
  assert.ok(!/HPP|Laba/i.test(teks));
  assert.ok(!teks.includes('600'));
});

test('akses laporan mengikuti izin menu asal', async () => {
  const { pasangRuteLaporan } = require('../src/rute-laporan');
  const { db } = await dbUji();
  const rute = {};
  const r = { get: (alamat, ...h) => { rute[alamat] = h; } };
  await pasangRuteLaporan(r, db);
  const panggil = async (alamat, izin, params = {}, query = HARI) => {
    const hasil = {};
    const res = { status(k) { hasil.status = k; return this; }, json(d) { hasil.json = d; return this; }, setHeader() {}, send(d) { hasil.send = d; } };
    const req = { izin, params, query, lingkup: 0 };
    const [pertama, kedua] = rute[alamat];
    if (kedua) await pertama(req, res, () => kedua(req, res)); else await pertama(req, res);
    return hasil;
  };
  const karyawan = ['laporan', 'mutasi', 'pesanan'];
  assert.deepStrictEqual((await panggil('/laporan', karyawan)).json.map((t) => t.kunci), ['mutasi', 'mp-barang', 'marketplace', 'mp-perusahaan', 'mp-batal']);
  assert.strictEqual((await panggil('/laporan/:jenis', karyawan, { jenis: 'kasir' })).status, 403);
  assert.strictEqual((await panggil('/laporan/:jenis', ['kasir-laporan'], { jenis: 'kasir' })).status, 403); // tanpa izin menu Laporan
  assert.ok((await panggil('/laporan/:jenis', karyawan, { jenis: 'stok' })).json.ringkasan);
  assert.ok(!JSON.stringify((await panggil('/laporan/:jenis', ['laporan', 'kasir-laporan'], { jenis: 'kasir' })).json).includes('HPP'));
  assert.ok(JSON.stringify((await panggil('/laporan/:jenis', null, { jenis: 'kasir' })).json).includes('HPP')); // admin
});

test('excel menyebut perusahaan dan rincian terpotong', async () => {
  const XLSX = require('xlsx');
  const { db, idP } = await dbUji();
  const t = await toko(db, 'T', idP); await pesanan(db, t, 1); await pesanan(db, t, 2); await pesanan(db, t, 3);
  const buku = XLSX.read((await lap.bukuExcel(await lap.laporan(db, 'marketplace', { ...HARI, batas: 2 }), { perusahaan: 'PT Uji' })));
  const teks = XLSX.utils.sheet_to_csv(buku.Sheets.Ringkasan);
  assert.match(teks, /PT Uji/);
  assert.match(teks, /Rincian terpotong: 2 dari 3 baris/);
});

test('tab per kelompok mengikuti izin', async () => {
  const { pasangRuteLaporan } = require('../src/rute-laporan');
  const { db } = await dbUji();
  const rute = {};
  await pasangRuteLaporan({ get: (alamat, ...h) => { rute[alamat] = h; } }, db);
  const tab = (izin, kelompok) => { let hasil; rute['/laporan'][0]({ izin, query: { kelompok } }, { json: (d) => { hasil = d; } }); return hasil.map((t) => t.kunci); };
  assert.deepStrictEqual(tab(['laporan', 'retur'], 'marketplace'), ['mp-retur']);
  assert.deepStrictEqual(tab(['laporan', 'stok'], 'inventaris'), ['posisi-stok', 'stok-menipis']);
  assert.deepStrictEqual(tab(null, 'offline'), ['pos-barang', 'pos-pelanggan', 'kasir', 'pos-kategori']);
});

test('catatan batasan di laporan dan excel', async () => {
  const XLSX = require('xlsx');
  const { db } = await dbUji();
  const l = (await lap.laporan(db, 'mp-barang', HARI));
  assert.match(l.catatan, /SKU gabungan/);
  assert.match((await lap.laporan(db, 'mp-batal', HARI)).catatan, /Gagal kirim/);
  assert.match(XLSX.utils.sheet_to_csv(XLSX.read((await lap.bukuExcel(l))).Sheets.Ringkasan), /SKU gabungan/);
});

test('lingkup perusahaan di laporan baru', async () => {
  const { buatPo: po2 } = require('./bantu-po');
  const { db, idP } = await dbUji();
  const lain = Number(((await (db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Lain', '2026-12-01')").run()))).lastInsertRowid);
  await master.simpanBarang(db, { kode: 'A', stok: 3 }, { perusahaan: idP });
  await master.simpanBarang(db, { kode: 'A', stok: 7 }, { perusahaan: lain });
  await po2(db, idP, [{ kode: 'A', jumlah: 1, harga: 100 }]); await po2(db, lain, [{ kode: 'A', jumlah: 9, harga: 100 }]);
  await pesanan(db, await toko(db, 'Milik', idP), 100); await pesanan(db, await toko(db, 'Lain', lain), 999);
  await jualKasir(db, await toko(db, 'Off Milik', idP, 'offline'), 50); await jualKasir(db, await toko(db, 'Off Lain', lain, 'offline'), 500);
  const satu = { ...HARI, perusahaan: idP };
  assert.strictEqual(angka((await lap.laporan(db, 'posisi-stok', satu)), 'Total stok (pcs)'), 3);
  assert.strictEqual(angka((await lap.laporan(db, 'beli-barang', satu)), 'Dipesan (pcs)'), 1);
  assert.strictEqual(angka((await lap.laporan(db, 'mp-perusahaan', satu)), 'Omzet'), 100);
  assert.strictEqual(angka((await lap.laporan(db, 'pos-pelanggan', satu)), 'Omzet'), 50);
  assert.strictEqual((await lap.laporan(db, 'kasir', satu)).rekap.baris.length, 1);
});
