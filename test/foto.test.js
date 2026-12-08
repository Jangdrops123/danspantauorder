const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const XLSX = require('xlsx');
const { dbUji, fileExcel } = require('./bantu');
const impor = require('../src/layanan-impor');
const master = require('../src/layanan-master-barang');
const stok = require('../src/layanan-stok');

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0]);
function zip(isi) {
  const c = XLSX.CFB.utils.cfb_new();
  for (const [nama, buf] of Object.entries(isi)) XLSX.CFB.utils.cfb_add(c, nama, buf);
  return XLSX.CFB.write(c, { type: 'buffer', fileType: 'zip' });
}
async function siap() {
  const u = await dbUji();
  await impor.proses(u.db, 'barang', fileExcel([['Nama Barang (SKU)'], ['Chx Merah 39']]), { simulasi: false, lingkup: u.idP }, 'uji');
  return u;
}

test('cocok tanpa peka huruf', async () => {
  const { db, idP } = await siap();
  const h = await master.periksaZipFoto(db, zip({ 'chx merah 39.JPG': JPG }), idP);
  assert.deepStrictEqual(h.rincian, [{ nama: 'chx merah 39.JPG', sku: 'Chx Merah 39', status: 'cocok' }]);
});

test('sku tak dikenal dan bukan gambar', async () => {
  const { db, idP } = await siap();
  const h = await master.periksaZipFoto(db, zip({ 'Tidak Ada.jpg': JPG, 'Chx Merah 39.txt': Buffer.from('halo dunia 123') }), idP);
  assert.deepStrictEqual(h.rincian.map((r) => r.status).sort(), ['bukan_gambar', 'sku_tak_dikenal']);
});

test('simpan menimpa foto lama', async () => {
  const { db, idP } = await siap();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'foto-uji-'));
  const id = (await (stok.cariBarang(db, 'Chx Merah 39', idP))).id;
  assert.deepStrictEqual(await master.simpanZipFoto(db, folder, zip({ 'Chx Merah 39.jpg': JPG }), idP, 'uji'), { tersimpan: 1, dilewati: 0 });
  const pertama = (await (stok.cariBarang(db, 'Chx Merah 39', idP))).foto;
  await master.simpanZipFoto(db, folder, zip({ 'Chx Merah 39.jpg': JPG }), idP, 'uji');
  const kedua = ((await (db.prepare('SELECT foto FROM barang WHERE id = ?').get(id)))).foto;
  assert.ok(kedua);
  assert.ok(fs.existsSync(path.join(folder, kedua)));
  assert.ok(pertama === kedua || !fs.existsSync(path.join(folder, pertama)));
});

test('link foto: bentuk alamat diperiksa, unduhan jadi susulan', async () => {
  const { db, idP } = await dbUji();
  const h = await impor.proses(db, 'barang', fileExcel([['Nama Barang (SKU)', 'Link Foto'], ['A1', 'https://contoh.com/a.jpg'], ['B1', 'bukan alamat']]), { simulasi: true, lingkup: idP }, 'uji');
  assert.strictEqual(h.baru, 1);
  assert.match(h.galat[0].pesan, /Link Foto/);
  assert.deepStrictEqual(h.rincian[0].susulan, { foto: 'https://contoh.com/a.jpg' });
});

test('unduh foto susulan: berhasil dan gagal', async () => {
  const { db, idP } = await siap();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'foto-uji-'));
  const id = (await (stok.cariBarang(db, 'Chx Merah 39', idP))).id;
  const ambilFoto = async (url) => (url.includes('ada') ? { ok: true, headers: new Map(), body: [JPG] } : { ok: false });
  const gagal = await master.unduhFotoSusulan(db, folder, [
    { baris: 2, id, susulan: { foto: 'https://contoh.com/ada.jpg' } },
    { baris: 3, id, susulan: { foto: 'https://contoh.com/hilang.jpg' } },
    { baris: 4, status: 'baru' },
  ], ambilFoto);
  assert.deepStrictEqual(gagal, [{ baris: 3, alasan: 'Foto tidak bisa diunduh dari alamat itu.' }]);
  assert.ok(((await (db.prepare('SELECT foto FROM barang WHERE id = ?').get(id)))).foto);
});
