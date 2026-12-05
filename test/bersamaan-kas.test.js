// Fase 3: saldo kas dan keadaan "akun sudah punya mutasi" tetap benar bila dua pengguna menulis akun yang sama bersamaan.
// Tiap transaksi() tingkat atas memakai koneksinya sendiri, jadi A dan B berjalan di dua koneksi (lihat bantu.bersamaan).
const { test } = require('node:test');
const assert = require('node:assert');
const { dbUji, bersamaan } = require('./bantu');
const kas = require('../src/layanan-kas');
const rekon = require('../src/layanan-rekon');
const antar = require('../src/layanan-antar');
const perusahaan = require('../src/layanan-perusahaan');

const T = { timeout: 20000 };
const TGL = '2026-12-07';

const akunBaru = async (db, idP, nama, saldoAwal = 0) => await kas.simpanAkun(db, 0, { nama, jenis: 'kas', saldo_awal: saldoAwal }, { lingkup: idP });
const saldo = async (db, id) => (await kas.daftarAkun(db)).find((a) => a.id === id).saldo;
const keluar = async (db, akun, jumlah) => await kas.catat(db, { tanggal: TGL, akun_id: akun, arah: 'keluar', jumlah, kategori: 'lain_keluar' }, 'uji');
async function barisBank(db, akun, jumlah, kunci) {
  return Number((await db.prepare("INSERT INTO bank_baris (akun_id, tanggal, jumlah, keterangan, kunci, dibuat) VALUES (?, ?, ?, 'bank', ?, ?)").run(akun, TGL, jumlah, kunci, TGL)).lastInsertRowid);
}
const barisById = async (db, id) => await db.prepare('SELECT * FROM bank_baris WHERE id = ?').get(id);

test('dua pengeluaran kas atas akun yang sama', T, async () => {
  const { db, idP } = await dbUji();
  const akun = await akunBaru(db, idP, 'Laci', 10000);
  const { hasil: [a, b] } = await bersamaan(db, async () => await keluar(db, akun, 3000), async () => await keluar(db, akun, 4000));
  assert.deepStrictEqual([a.status, b.status], ['fulfilled', 'fulfilled']);
  assert.strictEqual(await saldo(db, akun), 3000);
});

test('saldo awal tidak bisa diubah bila mutasi baru dicatat bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  const akun = await akunBaru(db, idP, 'Laci', 1000);
  const { hasil: [a, b], tertahan } = await bersamaan(db,
    async () => await keluar(db, akun, 100),
    async () => await kas.simpanAkun(db, akun, { nama: 'Laci', jenis: 'kas', saldo_awal: 5000 }, { lingkup: idP }));
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.match(b.reason.message, /^Saldo awal tidak bisa diubah/);
  assert.strictEqual((await db.prepare('SELECT saldo_awal FROM kas_akun WHERE id = ?').get(akun)).saldo_awal, 1000);
  assert.ok(tertahan);
});

// Satu mutasi (m) dan dua baris bank (b1, b2) sejumlah sama pada akun yang sama.
async function siapRekon() {
  const { db, idP } = await dbUji();
  const akun = await akunBaru(db, idP, 'Rek BCA');
  const m = await keluar(db, akun, 500);
  return { db, akun, m, b1: await barisBank(db, akun, -500, 'k1'), b2: await barisBank(db, akun, -500, 'k2') };
}

test('dua baris bank dicocokkan ke satu mutasi bersamaan', T, async () => {
  const { db, m, b1, b2 } = await siapRekon();
  const { hasil: [a, b], tertahan } = await bersamaan(db, async () => await rekon.cocokkan(db, b1, m), async () => await rekon.cocokkan(db, b2, m));
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.match(b.reason.message, /sudah dicocokkan dengan baris bank lain/);
  assert.strictEqual((await barisById(db, b2)).kas_mutasi_id, null);
  assert.ok(tertahan);
});

test('cocok otomatis dan cocok manual ke mutasi yang sama bersamaan', T, async () => {
  const { db, akun, m, b2 } = await siapRekon();
  const { hasil: [a, b], tertahan } = await bersamaan(db, async () => await rekon.cocokkanOtomatis(db, akun), async () => await rekon.cocokkan(db, b2, m));
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(a.value, 1); // baris pertama (b1) mendapat m
  assert.strictEqual(b.status, 'rejected');
  assert.match(b.reason.message, /sudah dicocokkan dengan baris bank lain/);
  assert.ok(tertahan);
});

test('baris bank dicocokkan dan diabaikan bersamaan', T, async () => {
  const { db, m, b1 } = await siapRekon();
  const { hasil: [a, b], tertahan } = await bersamaan(db, async () => await rekon.cocokkan(db, b1, m), async () => await rekon.abaikan(db, b1, true));
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.match(b.reason.message, /sudah punya pasangan/);
  const akhir = await barisById(db, b1);
  assert.deepStrictEqual([akhir.kas_mutasi_id, akhir.abaikan], [m, 0]);
  assert.ok(tertahan);
});

test('dua pencatatan dari baris bank yang sama bersamaan', T, async () => {
  const { db, akun, b1 } = await siapRekon();
  const catat = async () => await rekon.catatDariBank(db, b1, { kategori: 'lain_keluar', keterangan: 'dari bank' }, 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db, catat, catat);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.match(b.reason.message, /sudah punya pasangan/);
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM kas_mutasi WHERE akun_id = ? AND keterangan = 'dari bank'").get(akun)).n, 1);
  assert.ok(tertahan);
});

test('dua pembayaran hutang antar perusahaan yang jumlahnya melebihi hutang', T, async () => {
  const { db, idP } = await dbUji();
  const p2 = await perusahaan.buat(db, { nama: 'Perusahaan Dua' });
  const akun1 = await akunBaru(db, idP, 'Rek Satu');
  const akun2 = await akunBaru(db, p2, 'Rek Dua');
  // Perusahaan Dua memakai uang Rek Satu Rp1.000: berhutang ke Perusahaan Utama.
  await kas.catat(db, { tanggal: TGL, akun_id: akun1, arah: 'keluar', jumlah: 1000, kategori: 'biaya' }, 'uji', { untuk: p2 });
  assert.strictEqual(await antar.hutangBersih(db, p2, idP), 1000);
  const bayar = async () => await antar.bayar(db, { dari_perusahaan: p2, ke_perusahaan: idP, akun_dari: akun2, akun_ke: akun1, jumlah: 700, tanggal: TGL }, 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db, bayar, bayar);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.match(b.reason.message, /^Pembayaran melebihi hutangnya/);
  assert.strictEqual(await antar.hutangBersih(db, p2, idP), 300);
  assert.ok(tertahan);
});
