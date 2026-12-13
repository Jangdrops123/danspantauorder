// Pengajuan ke marketplace kini dilakukan dari halaman Retur: izin "retur" boleh menandai, izin lain ditolak.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji } = require('./bantu');
const { buatAplikasi } = require('../server');
const auth = require('../src/auth');
const peran = require('../src/layanan-peran');

test('POST /api/order/:id/klaim: izin retur boleh, izin kasir ditolak', async () => {
  const { db } = await dbUji();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-klaim-'));
  const app = await buatAplikasi(db, { folderVideo: folder, folderLogo: folder, folderFoto: folder, folderLampiran: folder, folderFotoBarang: folder });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((selesai, gagal) => { server.once('listening', selesai); server.once('error', gagal); });
  const asal = `http://127.0.0.1:${server.address().port}`;
  try {
    await peran.buatPeran(db, { nama: 'Retur Saja', izin: ['retur'] });
    await peran.buatPeran(db, { nama: 'Kasir Uji', izin: ['kasir'] });
    await auth.buatPengguna(db, { username: 'retursaja', nama: 'Retur Saja', sandi: 'rahasia123', peran: 'retur-saja' });
    await auth.buatPengguna(db, { username: 'kasiruji', nama: 'Kasir Uji', sandi: 'rahasia123', peran: 'kasir-uji' });
    const o = Number((await db.prepare("INSERT INTO orders (marketplace, no_pesanan, status, dibuat, diubah) VALUES ('shopee', 'K1', 'retur', '2026-12-01', '2026-12-01')").run()).lastInsertRowid);

    const masuk = async (username) => {
      const r = await fetch(`${asal}/api/masuk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, sandi: 'rahasia123' }) });
      assert.strictEqual(r.status, 200);
      return String(r.headers.get('set-cookie') || '').split(';')[0];
    };
    const tandai = async (kuki) => (await fetch(`${asal}/api/order/${o}/klaim`, { method: 'POST', headers: { cookie: kuki, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'diajukan', catatan: 'tiket 77' }) })).status;

    assert.strictEqual(await tandai(await masuk('kasiruji')), 403);
    assert.strictEqual(await tandai(await masuk('retursaja')), 200);
    const baris = await db.prepare('SELECT klaim_status, klaim_catatan FROM orders WHERE id = ?').get(o);
    assert.deepStrictEqual({ ...baris }, { klaim_status: 'diajukan', klaim_catatan: 'tiket 77' });
  } finally {
    server.close();
  }
});
