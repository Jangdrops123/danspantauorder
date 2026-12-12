// Riwayat Penjualan (gabungan dengan Laporan Kasir) lewat HTTP: izin lihat dan izin ubah/batal dicek di server,
// ringkasan dan giliran jaga ikut, laba hanya untuk yang boleh melihat HPP, dan penjualan perusahaan lain tidak tersentuh.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji } = require('./bantu');
const { buatAplikasi } = require('../server');
const auth = require('../src/auth');
const peran = require('../src/layanan-peran');
const kas = require('../src/layanan-kas');
const pos = require('../src/layanan-pos');
const stok = require('../src/layanan-stok');

/** Toko offline + barang + satu penjualan milik perusahaan `idP`. */
async function penjualan(db, idP, nama, idKasir) {
  const laci = await kas.simpanAkun(db, 0, { nama: `Laci ${nama}`, jenis: 'kas' }, { lingkup: idP });
  const toko = Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id, akun_kas_id) VALUES ('offline', ?, '2026-12-01', ?, ?)").run(nama, idP, laci)).lastInsertRowid);
  const brg = Number((await db.prepare("INSERT INTO barang (kode, nama, dibuat, perusahaan_id, harga_jual, modal) VALUES (?, 'Aulet', '2026-12-01', ?, 5000, 3000)").run(`K${nama}`, idP)).lastInsertRowid);
  await stok.catatMutasi(db, brg, 10, 'masuk', 'stok awal', 'uji');
  const kasir = { id: idKasir, nama: 'Kasir', lingkup: idP };
  const jaga = await pos.mulaiJaga(db, { toko_id: toko, uang_awal: 0 }, kasir);
  return await pos.jual(db, jaga, { items: [{ barang_id: brg, jumlah: 1 }], cara_bayar: 'tunai', dibayar: 5000 }, kasir);
}

test('riwayat penjualan: lihat-saja ditolak mengubah, izin ubah boleh, perusahaan lain 404', async () => {
  const { db, idP } = await dbUji();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-riwayat-'));
  const app = await buatAplikasi(db, { folderVideo: folder, folderLogo: folder, folderFoto: folder, folderLampiran: folder, folderFotoBarang: folder });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((selesai, gagal) => { server.once('listening', selesai); server.once('error', gagal); });
  const asal = `http://127.0.0.1:${server.address().port}`;
  try {
    await peran.buatPeran(db, { nama: 'Lihat', izin: ['kasir-laporan'] });
    await peran.buatPeran(db, { nama: 'Ubah', izin: ['kasir-laporan', 'kasir-riwayat-ubah'] });
    await auth.buatPengguna(db, { username: 'lihat', nama: 'Lihat Saja', sandi: 'rahasia123', peran: 'lihat' });
    await auth.buatPengguna(db, { username: 'ubah', nama: 'Boleh Ubah', sandi: 'rahasia123', peran: 'ubah' });
    await peran.buatPeran(db, { nama: 'Kasir Uji', izin: ['kasir'] });
    await auth.buatPengguna(db, { username: 'kasiruji', nama: 'Kasir Uji', sandi: 'rahasia123', peran: 'kasir-uji' });
    await auth.buatPengguna(db, { username: 'bos', nama: 'Bos', sandi: 'rahasia123', peran: 'admin' });
    const f = await penjualan(db, idP, 'Kios', 1);
    const idP2 = Number((await db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('Kedua', '2026-12-01')").run()).lastInsertRowid);
    const lain = await penjualan(db, idP2, 'Kios Kedua', 2);

    const masuk = async (username) => {
      const r = await fetch(`${asal}/api/masuk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, sandi: 'rahasia123' }) });
      assert.strictEqual(r.status, 200);
      return String(r.headers.get('set-cookie') || '').split(';')[0];
    };
    const minta = async (kuki, alamat, data) => {
      const r = await fetch(`${asal}/api${alamat}`, data === undefined ? { headers: { cookie: kuki } }
        : { method: 'POST', headers: { cookie: kuki, 'content-type': 'application/json' }, body: JSON.stringify(data) });
      return { status: r.status, isi: await r.json() };
    };

    const lihat = await masuk('lihat');
    const r1 = await minta(lihat, '/pos/riwayat');
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r1.isi.bolehUbah, false);
    assert.deepStrictEqual(r1.isi.jual.map((j) => j.id), [f.id]);
    assert.ok(!('hpp' in r1.isi.jual[0]));
    assert.deepStrictEqual([r1.isi.ringkas.transaksi, r1.isi.ringkas.nilai, r1.isi.ringkas.tunai, r1.isi.ringkas.qty], [1, 5000, 5000, 1]);
    assert.ok(!('hpp' in r1.isi.ringkas));
    assert.strictEqual(r1.isi.jaga.length, 1);
    assert.strictEqual(r1.isi.bolehHpp, false);
    assert.strictEqual((await minta(lihat, '/pos/riwayat?cari=tidak-ada')).isi.ringkas.transaksi, 0); // ringkasan ikut saringan
    assert.ok(!String((await fetch(`${asal}/api/pos/laporan`, { headers: { cookie: lihat } })).headers.get('content-type')).includes('json')); // Laporan Kasir sudah digabung
    const bos = await masuk('bos');
    const rb = await minta(bos, '/pos/riwayat');
    assert.deepStrictEqual([rb.isi.bolehHpp, rb.isi.ringkas.hpp, rb.isi.jual.find((j) => j.id === f.id).hpp], [true, 6000, 3000]); // admin melihat dua perusahaan
    assert.strictEqual((await minta(lihat, `/pos/jual/${f.id}`)).status, 200);
    assert.strictEqual((await minta(lihat, `/pos/jual/${f.id}/ubah`, { catatan: 'x' })).status, 403);
    assert.strictEqual((await minta(lihat, `/pos/jual/${f.id}/batal-riwayat`, { alasan: 'salah input' })).status, 403);

    const ubah = await masuk('ubah');
    assert.strictEqual((await minta(ubah, '/pos/riwayat')).isi.bolehUbah, true);
    assert.strictEqual((await minta(ubah, '/pelanggan')).status, 200);
    const u = await minta(ubah, `/pos/jual/${f.id}/ubah`, { catatan: 'titip' });
    assert.deepStrictEqual([u.status, u.isi.catatan], [200, 'titip']);
    assert.strictEqual((await minta(ubah, `/pos/jual/${lain.id}/ubah`, { catatan: 'x' })).status, 404);
    assert.strictEqual((await minta(ubah, `/pos/jual/${lain.id}/batal-riwayat`, { alasan: 'salah input' })).status, 404);
    // Batal dari layar kasir (dengan sandi admin) juga tidak menyentuh penjualan perusahaan lain.
    const kasirUji = await masuk('kasiruji');
    assert.strictEqual((await minta(kasirUji, `/pos/jual/${lain.id}/batal`, { pengelola: 'bos', sandi: 'rahasia123', alasan: 'salah input' })).status, 404);
    const b = await minta(ubah, `/pos/jual/${f.id}/batal-riwayat`, { alasan: 'salah input' });
    assert.strictEqual(b.status, 200);
    assert.ok(b.isi.batal_pada);
    assert.strictEqual(b.isi.batal_oleh, 'Boleh Ubah');

    // Riwayat ditulis sesudah jawaban terkirim: tunggu sebentar sampai keduanya tercatat.
    let aksi = [];
    for (let i = 0; i < 40 && aksi.filter((a) => a.startsWith('Kasir:')).length < 2; i++) {
      await new Promise((r) => setTimeout(r, 50));
      aksi = (await db.prepare('SELECT aksi FROM riwayat').all()).map((x) => x.aksi);
    }
    assert.ok(aksi.includes('Kasir: ubah pelanggan/catatan penjualan'), aksi.join(' | '));
    assert.ok(aksi.includes('Kasir: batalkan penjualan (riwayat)'), aksi.join(' | '));
  } finally {
    await new Promise((selesai) => server.close(selesai));
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
