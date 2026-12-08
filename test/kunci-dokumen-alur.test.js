// Fase 3: alur yang kini mengunci baris dokumennya tetap berjalan seperti biasa (satu pengguna, berurutan).
// Uji asap untuk alur yang sebelumnya tidak punya tes; bersamaan diuji di bersamaan-dokumen.test.js.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji } = require('./bantu');
const { transaksi } = require('../src/db');
const biaya = require('../src/layanan-pengeluaran');
const hp = require('../src/layanan-hutang-piutang');
const kas = require('../src/layanan-kas');
const karyawan = require('../src/layanan-karyawan');
const gaji = require('../src/layanan-gaji');
const hadir = require('../src/layanan-hadir');
const scan = require('../src/layanan-scan');
const lampiran = require('../src/layanan-lampiran');
const fotoRijek = require('../src/layanan-foto-rijek');
const rijek = require('../src/layanan-rijek');
const stok = require('../src/layanan-stok');

const T = { timeout: 30000 };
const PDF = Buffer.from('%PDF-1.4 contoh');

test('hutang dengan bunga: bayar, hapus bayar, batalkan', T, async () => {
  const { db, idP } = await dbUji();
  const akun = await kas.simpanAkun(db, 0, { nama: 'Bank', jenis: 'bank' }, { lingkup: idP });
  const tx = async (k) => await transaksi(db, k);
  const id = await tx(async () => await hp.buat(db, { jenis: 'hutang', kategori: 'pinjaman_bank', pihak: 'Bank X', tanggal: '2026-12-01', jumlah: 1000000, perusahaan_id: idP }, 'uji'));
  const l1 = await tx(async () => await hp.bayar(db, id, { tanggal: '2026-12-02', jumlah: 100000, bunga: 5000, akun_id: akun }, 'uji'));
  const bunga1 = (await db.prepare('SELECT bunga_id FROM pelunasan WHERE id = ?').get(l1)).bunga_id;
  assert.strictEqual(await tx(async () => await hp.hapusBayar(db, l1)), id);
  assert.strictEqual((await db.prepare('SELECT batal FROM pengeluaran WHERE id = ?').get(bunga1)).batal, 1);
  const l2 = await tx(async () => await hp.bayar(db, id, { tanggal: '2026-12-03', jumlah: 100000, bunga: 5000, akun_id: akun }, 'uji'));
  const bunga2 = (await db.prepare('SELECT bunga_id FROM pelunasan WHERE id = ?').get(l2)).bunga_id;
  await tx(async () => await hp.batalkan(db, id));
  assert.strictEqual((await db.prepare('SELECT batal FROM pengeluaran WHERE id = ?').get(bunga2)).batal, 1);
  await assert.rejects(async () => await tx(async () => await hp.batalkan(db, id)), { message: 'Catatan ini sudah dibatalkan.' });
  await assert.rejects(async () => await tx(async () => await hp.hapusBayar(db, 999999)), { message: 'Pembayaran tidak ditemukan.' });
});

test('pengeluaran: ubah, bayar, hapus bayar, lampiran, batalkan', T, async () => {
  const { db, idP } = await dbUji();
  const tx = async (k) => await transaksi(db, k);
  const kat = await biaya.kategoriBernama(db, 'Lain-lain');
  const id = await tx(async () => await biaya.buat(db, { tanggal: '2026-12-01', kategori_id: kat, keterangan: 'Listrik', jumlah: 50000, bayar: 'nanti', bagi: idP }, 'uji'));
  await biaya.ubah(db, id, { keterangan: 'Listrik Desember' });
  const l = await tx(async () => await biaya.bayar(db, id, { tanggal: '2026-12-02', jumlah: 20000 }, 'uji'));
  assert.strictEqual(await tx(async () => await biaya.hapusBayar(db, l)), id);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lampiran-'));
  for (let i = 0; i < lampiran.LAMPIRAN_MAKS; i++) await lampiran.simpan(db, folder, 'pengeluaran', id, { buf: PDF, nama: 'nota.pdf' }, 'uji');
  await assert.rejects(async () => await lampiran.simpan(db, folder, 'pengeluaran', id, { buf: PDF }, 'uji'), /Maksimal 5 lampiran/);
  assert.strictEqual(fs.readdirSync(folder).length, lampiran.LAMPIRAN_MAKS);
  await tx(async () => await biaya.batalkan(db, id));
  await assert.rejects(async () => await biaya.ubah(db, id, { keterangan: 'x y' }), { message: 'Pengeluaran ini sudah dibatalkan.' });
  fs.rmSync(folder, { recursive: true, force: true });
});

test('gaji dengan potongan kasbon: finalkan lalu buka lagi', T, async () => {
  const { db, idP } = await dbUji();
  const akun = await kas.simpanAkun(db, 0, { nama: 'Kas', jenis: 'kas' }, { lingkup: idP });
  const tx = async (k) => await transaksi(db, k);
  const k = await tx(async () => await karyawan.simpan(db, 0, { nama: 'Budi', tanggal_masuk: '2026-01-01', gaji_pokok: 3000000, tunjangan: 0, tarif_lembur: 0, bagi: idP }));
  const aju = await gaji.ajukanKasbon(db, k, { jumlah: 500000, cicilan: 100000, alasan: 'keperluan' }, 'uji');
  await assert.rejects(async () => await gaji.ajukanKasbon(db, k, { jumlah: 500000, cicilan: 100000, alasan: 'lagi' }, 'uji'), /masih ada pengajuan kasbon/i);
  const idHp = await tx(async () => await gaji.putuskanKasbon(db, aju, { setuju: true, akun_id: akun }, 'uji'));
  await assert.rejects(async () => await tx(async () => await gaji.putuskanKasbon(db, aju, { setuju: true }, 'uji')), { message: 'Pengajuan ini sudah diputuskan.' });
  const p = await tx(async () => await gaji.siapkanPeriode(db, '2026-11', 'uji'));
  await tx(async () => await gaji.finalkan(db, p, { akun_id: akun, tanggal: '2026-12-01' }, 'uji'));
  assert.strictEqual((await hp.detail(db, idHp)).dibayar, 100000);
  await tx(async () => await gaji.bukaLagi(db, p));
  assert.strictEqual((await hp.detail(db, idHp)).dibayar, 0);
  const slip = (await db.prepare('SELECT id FROM gaji_slip WHERE periode_id = ?').get(p)).id;
  await tx(async () => await gaji.ubahSlip(db, slip, { bonus: 1000 }));
  await tx(async () => await gaji.hapusDraf(db, p));
  const aju2 = await gaji.ajukanKasbon(db, k, { jumlah: 100000, cicilan: 50000, alasan: 'keperluan' }, 'uji');
  await gaji.batalkanAjuanKasbon(db, aju2);
});

test('absensi, cuti, dan lembur', T, async () => {
  const { db } = await dbUji();
  const tx = async (k) => await transaksi(db, k);
  const k = await tx(async () => await karyawan.simpan(db, 0, { nama: 'Sari', tanggal_masuk: '2026-01-01', gaji_pokok: 0, tunjangan: 0, tarif_lembur: 10000 }));
  await hadir.absenSendiri(db, k, 'masuk');
  await assert.rejects(async () => await hadir.absenSendiri(db, k, 'masuk'), /^Error: Sudah absen masuk/);
  await hadir.absenSendiri(db, k, 'pulang');
  const c = await hadir.ajukanCuti(db, k, { jenis: 'izin', dari: '2027-01-04', sampai: '2027-01-05', alasan: 'urusan keluarga' }, 'uji');
  await tx(async () => await hadir.putuskanCuti(db, c, { setuju: true }, 'uji'));
  await tx(async () => await hadir.batalkanCuti(db, c));
  await assert.rejects(async () => await tx(async () => await hadir.batalkanCuti(db, c)), { message: 'Pengajuan ini tidak bisa dibatalkan lagi.' });
  const l = await hadir.ajukanLembur(db, k, { tanggal: '2026-12-01', jam: 2, alasan: 'stok opname' }, 'uji');
  await hadir.putuskanLembur(db, l, { setuju: true }, 'uji');
  assert.strictEqual((await hadir.batalkanLembur(db, l)).id, l);
});

test('scan tahap, batal scan, kurir ambil, retur', T, async () => {
  const { db } = await dbUji();
  const order = async (no, resi) => Number((await db.prepare(`INSERT INTO orders (marketplace, no_pesanan, resi, kurir, status, dibuat, diubah)
    VALUES ('shopee', ?, ?, 'J&T', 'masuk', '2026-12-01', '2026-12-01')`).run(no, resi)).lastInsertRowid);
  const a = await order('N1', 'JT001'); const b = await order('N2', 'JT002');
  for (const id of [a, b]) for (const tahap of ['ambil', 'packing', 'siap']) {
    const r = await scan.scanTahap(db, id === a ? 'JT001' : 'JT002', tahap, 'uji');
    assert.strictEqual(r.hasil, 'ok', `${tahap} ${r.hasil}`);
  }
  assert.strictEqual((await scan.scanTahap(db, 'JT001', 'siap', 'uji')).hasil, 'sudah');
  assert.strictEqual(await scan.batalScan(db, b, 'siap', 'uji'), true);
  const kurir = (await scan.siapPerKurir(db))[0].kurir;
  assert.strictEqual((await scan.kurirAmbil(db, kurir, 'uji')).jumlah, 1);
  assert.strictEqual((await db.prepare('SELECT status FROM orders WHERE id = ?').get(a)).status, 'dikirim');
  await scan.catatRetur(db, a, { kondisi: 'baik' }, 'uji');
  assert.strictEqual(await scan.batalRetur(db, a), true);
  assert.strictEqual(await scan.batalRetur(db, a), false);
});

test('foto rijek dibatasi di bawah kunci catatannya', T, async () => {
  const { db, idP } = await dbUji();
  const b = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id) VALUES ('B1', 'B1', '2026-12-07', ?)").run(idP)).lastInsertRowid);
  await stok.catatMutasi(db, b, 5, 'masuk', 'stok awal', 'uji');
  const r = await rijek.catat(db, { barang_id: b, jumlah: 1, sumber: 'gudang', alasan: 'pecah' }, 'uji');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rijek-'));
  for (let i = 0; i < fotoRijek.FOTO_MAKS; i++) await fotoRijek.simpanFoto(db, folder, r, png, 'uji');
  await assert.rejects(async () => await fotoRijek.simpanFoto(db, folder, r, png, 'uji'), /Maksimal 4 foto/);
  assert.strictEqual(fs.readdirSync(folder).length, fotoRijek.FOTO_MAKS);
  await rijek.tindak(db, r, { status: 'diperbaiki' }, 'uji');
  await rijek.batalTindak(db, r, 'uji');
  await rijek.hapus(db, r, 'uji');
  fs.rmSync(folder, { recursive: true, force: true });
});

test('pembelian: pengajuan, PO, tagihan, retur ke pemasok', T, async () => {
  const { db, idP } = await dbUji();
  const pengajuan = require('../src/layanan-pengajuan');
  const po = require('../src/layanan-po');
  const tagihan = require('../src/layanan-tagihan');
  const retur = require('../src/layanan-retur-beli');
  const { buatPo, idPemasok } = require('./bantu-po');
  const tx = async (k) => await transaksi(db, k);
  const aju = await pengajuan.buat(db, { tanggal: '2026-12-01', items: [{ kode: 'A', jumlah: 5 }], perusahaan_id: idP }, 'uji');
  await pengajuan.putuskan(db, aju, { setuju: true }, 'uji');
  await assert.rejects(async () => await pengajuan.batalkan(db, aju), { message: 'Hanya pengajuan yang masih menunggu yang bisa dibatalkan.' });
  const idPo = await buatPo(db, idP, [{ kode: 'A', jumlah: 5 }], { pengajuan_id: aju });
  assert.strictEqual((await pengajuan.detail(db, aju)).status, 'jadi_po');
  await po.batalkan(db, idPo, 'tidak jadi', 'uji');
  assert.strictEqual((await pengajuan.detail(db, aju)).status, 'disetujui');
  const idPo2 = await buatPo(db, idP, [{ kode: 'A', jumlah: 5 }]);
  const s = await idPemasok(db);
  const t = await tagihan.buat(db, { pemasok_id: s, po_id: idPo2, tanggal: '2026-12-02', jumlah: 5000 }, 'uji');
  const bayar = await tx(async () => await tagihan.bayar(db, t, { tanggal: '2026-12-03', jumlah: 1000 }, 'uji'));
  assert.strictEqual(await tx(async () => await tagihan.hapusBayar(db, bayar)), t);
  await po.tutup(db, idPo2, { alasan: 'PO selesai' }, 'uji');
  const r = await retur.simpanDraf(db, 0, { pemasok_id: s, tanggal: '2026-12-04', alasan: 'cacat', items: [{ kode: 'A', jumlah: 1, harga: 1000 }], perusahaan_id: idP }, 'uji');
  await retur.kirim(db, r, 'uji');
  await assert.rejects(async () => await retur.kirim(db, r, 'uji'), { message: 'Retur ini sudah dikirim atau dibatalkan.' });
  await retur.selesaikan(db, r, { penyelesaian: 'potong_tagihan', nilai: 1000, tagihan_id: t }, 'uji');
  assert.strictEqual((await tagihan.detail(db, t)).dibayar, 1000);
  await retur.batalkan(db, r, 'uji');
  assert.strictEqual((await tagihan.detail(db, t)).dibayar, 0);
  await tagihan.batalkan(db, t);
});

test('opname, lokasi, jaga kasir, akun, peran, jurnal', T, async () => {
  const { db, idP } = await dbUji();
  const opname = require('../src/layanan-opname');
  const lokasi = require('../src/layanan-lokasi');
  const pos = require('../src/layanan-pos');
  const auth = require('../src/auth');
  const peran = require('../src/layanan-peran');
  const buku = require('../src/layanan-buku');
  const tx = async (k) => await transaksi(db, k);
  const b = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id) VALUES ('B1', 'B1', '2026-12-07', ?)").run(idP)).lastInsertRowid);
  await stok.catatMutasi(db, b, 5, 'masuk', 'stok awal', 'uji');
  const o = await opname.buat(db, { tanggal: '2026-12-07', perusahaan_id: idP }, 'uji');
  await opname.isiHitung(db, o, [{ barang_id: b, hitung: 4 }], 'uji');
  const d = await opname.detail(db, o, { lihatSistem: true });
  assert.deepStrictEqual(d.items.map((i) => [i.barang_id, i.hitung]), [[b, 4]]);
  await opname.ajukan(db, o, 'uji');
  await opname.kembalikan(db, o);
  await opname.ajukan(db, o, 'uji');
  assert.deepStrictEqual(await opname.setujui(db, o, 'uji'), { dikoreksi: 1 });
  await assert.rejects(async () => await opname.batalkan(db, o), { message: 'Opname yang sudah disetujui tidak bisa dibatalkan.' });
  await lokasi.hapusLokasi(db, await lokasi.buatLokasi(db, { kode: 'A-01' }));
  const laci = await kas.simpanAkun(db, 0, { nama: 'Laci', jenis: 'kas' }, { lingkup: idP });
  const toko = Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', 'Kios', '2026-12-01', ?, ?)").run(idP, laci)).lastInsertRowid);
  const kasir = { id: 1, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);
  await assert.rejects(async () => await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir), { message: 'Akun ini masih punya giliran jaga yang belum ditutup.' });
  await pos.selesaiJaga(db, jaga, { uang_hitung: 0 }, kasir);
  const idPeran = await peran.buatPeran(db, { nama: 'Gudang Uji', izin: [] });
  const u = await auth.buatPengguna(db, { username: 'uji1', sandi: 'rahasia123', peran: 'admin' });
  await auth.ubahPengguna(db, u, { nama: 'Uji Satu' }, 0);
  await peran.hapusPeran(db, idPeran);
  const akun = (await buku.daftarAkun(db)).filter((a) => a.aktif).slice(0, 2).map((a) => a.kode);
  const j = await tx(async () => await buku.buatJurnal(db, { tanggal: '2026-12-07', keterangan: 'koreksi', baris: [{ akun: akun[0], debit: 100 }, { akun: akun[1], kredit: 100 }], perusahaan_id: idP }, 'uji'));
  await buku.batalkanJurnal(db, j);
  await assert.rejects(async () => await buku.batalkanJurnal(db, j), { message: 'Jurnal ini sudah dibatalkan.' });
});

test('pencairan, retur Desty, dan video mengunci order', T, async () => {
  const { db } = await dbUji();
  const { Readable } = require('node:stream');
  const { terapkanPencairan } = require('../src/layanan-pencairan');
  const destyRetur = require('../src/layanan-desty-retur');
  const video = require('../src/layanan-video');
  const id = Number((await db.prepare(`INSERT INTO orders (marketplace, no_pesanan, resi, status, mp_kirim, dikirim_pada, retur_desty, dibuat, diubah)
    VALUES ('shopee', 'N1', 'R1', 'dikirim', 1, '2026-12-01', 1, '2026-12-01', '2026-12-01')`).run()).lastInsertRowid);
  const h = await terapkanPencairan(db, { marketplace: 'shopee', baris: 1, cair: [{ no_pesanan: 'N1', jumlah: 5000, tanggal: '2026-12-05 10:00' }, { no_pesanan: 'X', jumlah: 1 }] });
  assert.deepStrictEqual([h.cocok, h.takDikenal], [1, 1]);
  assert.strictEqual(await transaksi(db, async () => await destyRetur.terapkan(db)), 1); // tanpa retur di Desty: tanda retur dilepas
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'video-'));
  const isi = Buffer.concat([Buffer.from('00000018667479706d703432', 'hex'), Buffer.alloc(2000)]);
  const v = await video.simpanVideo(db, folder, { orderId: id, jenis: 'packing', tipe: 'video/mp4', aliran: Readable.from([isi]), ruangMin: 0 });
  assert.strictEqual(v.order_id, id);
  assert.ok(fs.existsSync(path.join(folder, 'packing', v.nama_file)));
  fs.rmSync(folder, { recursive: true, force: true });
});
