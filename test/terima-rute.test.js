// Rincian satu Barang Masuk boleh dibaca dari halaman PO (izin purchase-order / tagihan-pemasok), tidak untuk izin lain.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji } = require('./bantu');
const { buatAplikasi } = require('../server');
const auth = require('../src/auth');
const peran = require('../src/layanan-peran');
const { buatPo, terimaBarang } = require('./bantu-po');

test('GET /api/terima/:id: izin PO boleh, izin kasir ditolak', async () => {
  const { db, idP } = await dbUji();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-terima-'));
  const app = await buatAplikasi(db, { folderVideo: folder, folderLogo: folder, folderFoto: folder, folderLampiran: folder, folderFotoBarang: folder });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((selesai, gagal) => { server.once('listening', selesai); server.once('error', gagal); });
  const asal = `http://127.0.0.1:${server.address().port}`;
  try {
    await peran.buatPeran(db, { nama: 'PO Saja', izin: ['purchase-order'] });
    await peran.buatPeran(db, { nama: 'Kasir Uji', izin: ['kasir'] });
    await auth.buatPengguna(db, { username: 'posaja', nama: 'PO Saja', sandi: 'rahasia123', peran: 'po-saja' });
    await auth.buatPengguna(db, { username: 'kasiruji', nama: 'Kasir Uji', sandi: 'rahasia123', peran: 'kasir-uji' });
    const dok = await terimaBarang(db, await buatPo(db, idP, [{ kode: 'A1', jumlah: 2 }]), [{ kode: 'A1', jumlah: 2 }]);
    const nomor = (await db.prepare('SELECT nomor FROM terima WHERE id = ?').get(dok)).nomor;

    const masuk = async (username) => {
      const r = await fetch(`${asal}/api/masuk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, sandi: 'rahasia123' }) });
      assert.strictEqual(r.status, 200);
      return String(r.headers.get('set-cookie') || '').split(';')[0];
    };
    const ambil = async (kuki) => { const r = await fetch(`${asal}/api/terima/${dok}`, { headers: { cookie: kuki } }); return { status: r.status, isi: await r.json() }; };

    const po = await ambil(await masuk('posaja'));
    assert.strictEqual(po.status, 200);
    assert.strictEqual(po.isi.nomor, nomor);
    assert.strictEqual(po.isi.ke, 1);
    assert.strictEqual((await ambil(await masuk('kasiruji'))).status, 403);
  } finally {
    server.close();
  }
});
