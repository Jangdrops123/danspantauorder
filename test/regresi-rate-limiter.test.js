// Regresi pembatas percobaan masuk: tidak mempercayai X-Forwarded-For yang bisa dipalsukan,
// dan membatasi per alamat IP maupun per akun.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji } = require('./bantu');
const { buatAplikasi } = require('../server');
const auth = require('../src/auth');

async function aplikasiUji() {
  const { db, idP } = await dbUji();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-rl-'));
  const app = await buatAplikasi(db, { folderVideo: folder, folderLogo: folder, folderFoto: folder, folderLampiran: folder, folderFotoBarang: folder });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((selesai, gagal) => { server.once('listening', selesai); server.once('error', gagal); });
  const asal = `http://127.0.0.1:${server.address().port}`;
  await auth.buatPengguna(db, { username: 'ujirute', nama: 'Uji Rute', sandi: 'rahasia123', peran: 'admin' });
  return {
    db, idP, asal, folder,
    async tutup() {
      await new Promise((selesai) => server.close(selesai));
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}

const salah = (asal, kepala = {}) => fetch(`${asal}/api/masuk`, {
  method: 'POST', headers: { 'content-type': 'application/json', ...kepala },
  body: JSON.stringify({ username: 'ujirute', sandi: 'salah-total' }),
});

test('X-Forwarded-For yang dipalsukan tidak meloloskan pembatas', async () => {
  const u = await aplikasiUji();
  try {
    // Kirim X-Forwarded-For berbeda tiap permintaan: bila dipercaya, pembatas per-IP tidak pernah tercapai.
    let terakhir = 0;
    for (let i = 0; i < 9; i++) {
      const r = await salah(u.asal, { 'x-forwarded-for': `10.0.0.${i + 1}` });
      terakhir = r.status;
      if (r.status === 429) break;
    }
    assert.strictEqual(terakhir, 429, 'seharusnya terkunci setelah 8 percobaan walau XFF berubah-ubah');
  } finally {
    await u.tutup();
  }
});

test('pembatas per akun memblokir username yang sama walau sandi berbeda-beda', async () => {
  const u = await aplikasiUji();
  try {
    // 8 percobaan gagal untuk akun yang sama -> yang ke-9 harus 429.
    let terakhir = 0;
    for (let i = 0; i < 9; i++) {
      const r = await fetch(`${u.asal}/api/masuk`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'ujirute', sandi: `salah-${i}` }),
      });
      terakhir = r.status;
      if (r.status === 429) break;
    }
    assert.strictEqual(terakhir, 429);
  } finally {
    await u.tutup();
  }
});
test('username dengan huruf besar (keyboard HP) tetap bisa masuk', async () => {
  const { db } = await dbUji();
  await auth.buatPengguna(db, { username: 'kasir1', nama: 'Kasir', sandi: 'rahasia123', peran: 'admin' });
  assert.ok(await auth.masuk(db, ' Kasir1 ', 'rahasia123'));
});
