// Tutup buku SATU perusahaan (tanpa tutup buku bersama): menghapus / mengubah catatan bertanggal di periode itu ditolak.
const { test } = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const { transaksi } = require('../src/db');
const biaya = require('../src/layanan-pengeluaran');
const hp = require('../src/layanan-hutang-piutang');
const kas = require('../src/layanan-kas');
const tagihan = require('../src/layanan-tagihan');
const { buatPo, idPemasok } = require('./bantu-po');

const T = { timeout: 30000 };
const DITUTUP = /sudah ditutup sampai/;

test('tutup buku per perusahaan menahan hapus pembayaran, ubah biaya, dan hapus mutasi kas', T, async () => {
  const { db, idP } = await dbUji();
  const tx = async (k) => await transaksi(db, k);
  const akun = await kas.simpanAkun(db, 0, { nama: 'Bank', jenis: 'bank' }, { lingkup: idP });

  // Tagihan pemasok dibayar lewat bank.
  const t = await tagihan.buat(db, { pemasok_id: await idPemasok(db), po_id: await buatPo(db, idP, [{ kode: 'A', jumlah: 5 }]), tanggal: '2026-11-10', jumlah: 5000 }, 'uji');
  const bayarT = await tx(async () => await tagihan.bayar(db, t, { tanggal: '2026-11-15', jumlah: 1000, akun_id: akun }, 'uji'));
  // Pengeluaran dibayar tanpa akun (tanpa mutasi kas) dan dibayar lewat bank.
  const kat = await biaya.kategoriBernama(db, 'Lain-lain');
  const b = await tx(async () => await biaya.buat(db, { tanggal: '2026-11-10', kategori_id: kat, keterangan: 'Listrik', jumlah: 50000, bayar: 'nanti', bagi: idP }, 'uji'));
  const lunasTanpaAkun = await tx(async () => await biaya.bayar(db, b, { tanggal: '2026-11-15', jumlah: 10000 }, 'uji'));
  const lunasBank = await tx(async () => await biaya.bayar(db, b, { tanggal: '2026-11-16', jumlah: 10000, akun_id: akun }, 'uji'));
  // Hutang dibayar tanpa akun.
  const h = await tx(async () => await hp.buat(db, { jenis: 'hutang', kategori: 'pinjaman_bank', pihak: 'Bank X', tanggal: '2026-11-01', jumlah: 100000, perusahaan_id: idP }, 'uji'));
  const lunasH = await tx(async () => await hp.bayar(db, h, { tanggal: '2026-11-15', jumlah: 10000 }, 'uji'));

  await db.prepare('UPDATE perusahaan SET tutup_sampai = ? WHERE id = ?').run('2026-11-30', idP);

  await assert.rejects(async () => await tx(async () => await tagihan.hapusBayar(db, bayarT)), DITUTUP);
  await assert.rejects(async () => await biaya.ubah(db, b, { keterangan: 'Listrik November' }), DITUTUP);
  await assert.rejects(async () => await tx(async () => await biaya.hapusBayar(db, lunasTanpaAkun)), DITUTUP);
  await assert.rejects(async () => await tx(async () => await kas.hapusDariSumber(db, 'pengeluaran', lunasBank)), DITUTUP);
  await assert.rejects(async () => await tx(async () => await hp.hapusBayar(db, lunasH)), DITUTUP);
  await assert.rejects(async () => await tx(async () => await biaya.bayar(db, b, { tanggal: '2026-11-20', jumlah: 1000 }, 'uji')), DITUTUP);

  // Setelah periode itu tetap boleh.
  const baru = await tx(async () => await biaya.bayar(db, b, { tanggal: '2026-12-01', jumlah: 1000 }, 'uji'));
  assert.strictEqual(await tx(async () => await biaya.hapusBayar(db, baru)), b);
});
