// Fase 3: status dokumen dibaca di bawah kunci barisnya, jadi dua pengguna tidak bisa memproses dokumen yang sama dua kali.
// Tiap transaksi() tingkat atas memakai koneksinya sendiri, jadi A dan B berjalan di dua koneksi (lihat bantu.bersamaan).
const { test } = require('node:test');
const assert = require('node:assert');
const { dbUji, bersamaan } = require('./bantu');
const { buatPo } = require('./bantu-po');
const terima = require('../src/layanan-terima');
const stok = require('../src/layanan-stok');
const kas = require('../src/layanan-kas');
const pos = require('../src/layanan-pos');
const transfer = require('../src/layanan-transfer');
const perusahaan = require('../src/layanan-perusahaan');
const order = require('../src/layanan-order');

const T = { timeout: 20000 };

async function drafTerima(db, idP) {
  const idPo = await buatPo(db, idP, [{ kode: 'A', jumlah: 10 }]);
  const id = await terima.simpanDraf(db, 0, { po_id: idPo, tanggal: '2026-12-04', items: [{ kode: 'A', jumlah: 10 }] }, 'uji', { bolehHarga: true });
  return { idPo, id, barang: (await stok.cariBarang(db, 'A', idP)).id };
}

test('dua penerimaan atas PO yang sama', T, async () => {
  const { db, idP } = await dbUji();
  const { id, barang } = await drafTerima(db, idP);
  const posting = async () => await terima.posting(db, id, 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db, posting, posting);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.strictEqual(b.reason.message, 'Dokumen ini sudah diposting atau dibatalkan.');
  assert.strictEqual((await stok.ambilBarang(db, barang)).stok, 10);
  assert.ok(tertahan);
});

test('dua pembatalan dokumen yang sama', T, async () => {
  const { db, idP } = await dbUji();
  const { id, barang } = await drafTerima(db, idP);
  await terima.posting(db, id, 'uji');
  const batal = async () => await terima.batalkan(db, id, 'salah input', 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db, batal, batal);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.strictEqual(b.reason.message, 'Dokumen ini sudah dibatalkan.');
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM mutasi_stok WHERE barang_id = ? AND jenis = 'batal_masuk'").get(barang)).n, 1);
  assert.strictEqual((await stok.ambilBarang(db, barang)).stok, 0);
  assert.ok(tertahan);
});

test('dua pembatalan penjualan kasir yang sama', T, async () => {
  const { db, idP } = await dbUji();
  const laci = await kas.simpanAkun(db, 0, { nama: 'Laci Kios', jenis: 'kas' }, { lingkup: idP });
  const toko = Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', 'Kios', '2026-12-01', ?, ?)").run(idP, laci)).lastInsertRowid);
  const barang = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, harga_jual) VALUES ('B1', 'B1', '2026-12-07', ?, 5000)").run(idP)).lastInsertRowid);
  await stok.catatMutasi(db, barang, 5, 'masuk', 'stok awal', 'uji');
  const kasir = { id: 1, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);
  const { id } = await pos.jual(db, jaga, { items: [{ barang_id: barang, jumlah: 2 }], cara_bayar: 'tunai', dibayar: 10000 }, kasir);
  const batal = async () => await pos.batalJual(db, id, { alasan: 'salah ketik' }, 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db, batal, batal);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.strictEqual(b.reason.message, 'Penjualan ini sudah dibatalkan.');
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM mutasi_stok WHERE barang_id = ? AND jenis = 'batal_pos'").get(barang)).n, 1);
  assert.strictEqual((await stok.ambilBarang(db, barang)).stok, 5);
  assert.ok(tertahan);
});

test('dua pembatalan transfer yang sudah dikirim', T, async () => {
  const { db, idP } = await dbUji();
  const ke = await perusahaan.buat(db, { nama: 'Perusahaan Dua' });
  const barang = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, modal) VALUES ('B1', 'B1', '2026-12-07', ?, 1000)").run(idP)).lastInsertRowid);
  await stok.catatMutasi(db, barang, 5, 'masuk', 'stok awal', 'uji');
  const id = await transfer.minta(db, { dari_id: idP, ke_id: ke, items: [{ kode: 'B1', jumlah: 3 }] }, 'uji');
  const [item] = (await transfer.detail(db, id)).items;
  await transfer.kirim(db, id, { items: [{ id: item.id, dikirim: 3, harga: 1500 }] }, 'uji');
  const batal = async () => await transfer.batalkan(db, id, 'tidak jadi', 'uji');
  const { hasil: [a, b], tertahan } = await bersamaan(db, batal, batal);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.strictEqual(b.reason.message, 'Transfer ini sudah dibatalkan.');
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM mutasi_stok WHERE barang_id = ? AND jenis = 'batal_transfer'").get(barang)).n, 1);
  assert.strictEqual((await stok.ambilBarang(db, barang)).stok, 5);
  assert.ok(tertahan);
});

test('dua unggahan order baru yang sama', T, async () => {
  const { db } = await dbUji();
  const hasil = {
    marketplace: 'shopee', baris: 1,
    orders: [{ no_pesanan: 'N1', resi: 'R1', status_mp: 'Perlu dikirim', alasan_batal: '', pembeli: 'P', penerima: 'P', kurir: 'J&T', waktu_pesanan: '2026-12-07 10:00',
      items: [{ nama_produk: 'Krim', variasi: '', sku: 'A', jumlah: 1, harga: 5000 }] }],
  };
  const unggah = async () => await order.simpanOrder(db, hasil, { oleh: 'uji', catatUnggahan: false });
  const { hasil: [a, b], tertahan } = await bersamaan(db, unggah, unggah);
  // Unggahan kedua menunggu sisipan pertama, lalu memperbarui order yang sama (bukan galat, bukan order ganda).
  assert.deepStrictEqual([a.status, b.status], ['fulfilled', 'fulfilled']);
  assert.deepStrictEqual([a.value.baru, b.value.baru, b.value.diperbarui], [1, 0, 1]);
  assert.strictEqual((await db.prepare("SELECT COUNT(*) AS n FROM orders WHERE no_pesanan = 'N1'").get()).n, 1);
  assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM order_items').get()).n, 1);
  assert.ok(tertahan);
});

test('tindak lanjut rijek memakai jumlah yang dibaca di bawah kunci', T, async () => {
  const { db, idP } = await dbUji();
  const rijek = require('../src/layanan-rijek');
  const barang = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id) VALUES ('B1', 'B1', '2026-12-07', ?)").run(idP)).lastInsertRowid);
  await stok.catatMutasi(db, barang, 5, 'masuk', 'stok awal', 'uji');
  const r = await rijek.catat(db, { barang_id: barang, jumlah: 5, sumber: 'gudang', alasan: 'pecah' }, 'uji');
  // A: tindak sebagian (5 -> 2, sisa 3 jadi catatan baru) lalu dibatalkan lagi; catatan kembali "baru" dengan jumlah 2.
  const a = async () => { await rijek.tindak(db, r, { status: 'dibuang', jumlah: 2 }, 'uji'); await rijek.batalTindak(db, r, 'uji'); };
  const b = async () => await rijek.tindak(db, r, { status: 'dibuang', jumlah: 4 }, 'uji');
  const { hasil: [ha, hb], tertahan } = await bersamaan(db, a, b);
  assert.strictEqual(ha.status, 'fulfilled');
  assert.strictEqual(hb.status, 'rejected');
  assert.strictEqual(hb.reason.message, 'Jumlah harus 1 sampai 2.');
  assert.strictEqual((await db.prepare('SELECT COALESCE(SUM(jumlah), 0) AS n FROM rijek WHERE barang_id = ?').get(barang)).n, 5);
  assert.ok(tertahan);
});

test('harga yang diubah bersamaan diperiksa ulang saat posting', T, async () => {
  const { db, idP } = await dbUji();
  const { idPo, id, barang } = await drafTerima(db, idP);
  const ubah = async () => await terima.simpanDraf(db, id, { po_id: idPo, tanggal: '2026-12-04', items: [{ kode: 'A', jumlah: 10, harga: 1500 }] }, 'uji', { bolehHarga: true });
  const posting = async () => await terima.posting(db, id, 'uji', { bolehHarga: false });
  const { hasil: [a, b], tertahan } = await bersamaan(db, ubah, posting);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.strictEqual(b.reason.message, 'Harga beli 1 barang di dokumen ini berbeda dari harga sebelumnya. Dokumen ini harus diposting oleh akun yang boleh melihat harga.');
  assert.strictEqual((await stok.ambilBarang(db, barang)).stok, 0);
  assert.ok(tertahan);
});
