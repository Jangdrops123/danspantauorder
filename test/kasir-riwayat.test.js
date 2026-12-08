// Riwayat Penjualan kasir: ubah pelanggan/catatan dan pembatalan penjualan dari giliran yang sudah ditutup.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const kas = require('../src/layanan-kas');
const pos = require('../src/layanan-pos');
const pelanggan = require('../src/layanan-pelanggan');
const stok = require('../src/layanan-stok');

const stokDari = async (db, id) => (await stok.ambilBarang(db, id)).stok;
const kasPos = async (db, id) => (await db.prepare("SELECT COALESCE(SUM(jumlah), 0) AS n FROM kas_mutasi WHERE sumber = 'pos' AND ref_id = ?").get(id)).n;

async function siapkan() {
  const { db, idP } = await dbUji();
  const laci = await kas.simpanAkun(db, 0, { nama: 'Laci Kios', jenis: 'kas' }, { lingkup: idP });
  const toko = Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', 'Kios', '2026-12-01', ?, ?)").run(idP, laci)).lastInsertRowid);
  const brg = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, harga_jual, modal) VALUES ('A1', 'Aulet', '2026-12-01', ?, 5000, 3000)").run(idP)).lastInsertRowid);
  await stok.catatMutasi(db, brg, 10, 'masuk', 'stok awal', 'uji');
  const kasir = { id: 1, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);
  const jual = async (isian = {}) => await pos.jual(db, jaga, { items: [{ barang_id: brg, jumlah: 1 }], cara_bayar: 'tunai', dibayar: 5000, ...isian }, kasir);
  return { db, idP, brg, kasir, jaga, jual };
}

test('ubahJual: pelanggan dan catatan berubah, uang dan stok tidak', async () => {
  const { db, brg, jual } = await siapkan();
  const f = await jual();
  const j1 = await pos.ubahJual(db, f.id, { pelanggan: 'Bu Ani', catatan: 'titip' });
  assert.deepStrictEqual([j1.pelanggan, j1.pelanggan_id, j1.catatan, j1.total], ['Bu Ani', null, 'titip', 5000]);
  assert.strictEqual(await stokDari(db, brg), 9);
  assert.strictEqual(await kasPos(db, f.id), 5000);

  const idPlg = await pelanggan.simpan(db, 0, { nama: 'Pak Budi' });
  const j2 = await pos.ubahJual(db, f.id, { pelanggan_id: idPlg, catatan: 'titip' });
  assert.deepStrictEqual([j2.pelanggan, j2.pelanggan_id], ['Pak Budi', idPlg]);

  const j3 = await pos.ubahJual(db, f.id, { pelanggan: '', catatan: '' });
  assert.deepStrictEqual([j3.pelanggan || '', j3.pelanggan_id, j3.catatan || ''], ['', null, '']);

  await pelanggan.simpan(db, idPlg, { nama: 'Pak Budi', aktif: false });
  await assert.rejects(async () => await pos.ubahJual(db, f.id, { pelanggan_id: idPlg }), /tidak aktif/);
});

test('ubahJual ditolak untuk penjualan yang sudah dibatalkan', async () => {
  const { db, jual } = await siapkan();
  const f = await jual();
  await pos.batalJual(db, f.id, { alasan: 'salah input' }, 'Admin');
  await assert.rejects(async () => await pos.ubahJual(db, f.id, { catatan: 'x' }), /sudah dibatalkan/);
});

test('batalJual bolehTertutup: giliran tertutup bisa dibatalkan, stok dan kas kembali', async () => {
  const { db, brg, kasir, jaga, jual } = await siapkan();
  const f = await jual();
  await pos.selesaiJaga(db, jaga, { uang_hitung: 5000 }, kasir);
  await assert.rejects(async () => await pos.batalJual(db, f.id, { alasan: 'salah input' }, 'Admin'), /sudah ditutup/);
  const b = await pos.batalJual(db, f.id, { alasan: 'salah input' }, 'Admin', { bolehTertutup: true });
  assert.ok(b.batal_pada);
  assert.strictEqual(await stokDari(db, brg), 10);
  assert.strictEqual(await kasPos(db, f.id), 0);
  assert.strictEqual((await pos.ringkasanJaga(db, jaga)).batal_setelah_tutup, 1);
});

test('batalJual bolehTertutup tetap ditolak bila buku sudah ditutup', async () => {
  const { db, jual } = await siapkan();
  const f = await jual();
  await db.prepare("INSERT INTO pengaturan (kunci, nilai) VALUES ('buku_tutup_sampai', '2999-12-31') ON CONFLICT (kunci) DO UPDATE SET nilai = excluded.nilai").run();
  await assert.rejects(async () => await pos.batalJual(db, f.id, { alasan: 'salah input' }, 'Admin', { bolehTertutup: true }), /Buku sudah ditutup/);
});

test('daftarJual mencari catatan', async () => {
  const { db, jual } = await siapkan();
  const f = await jual({ catatan: 'titip ambil sore' });
  await jual();
  assert.deepStrictEqual((await pos.daftarJual(db, { cari: 'ambil sore' })).map((j) => j.id), [f.id]);
});
