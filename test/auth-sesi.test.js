// Masuk tidak peka huruf besar/kecil, dan token sesi tidak pernah tersimpan apa adanya (cadangan database ikut memuat tabel sesi).
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const auth = require('../src/auth');

test('masuk: username huruf besar tetap diterima', async () => {
  const { db } = await dbUji();
  await auth.buatPengguna(db, { username: 'kasirhp', nama: 'Kasir HP', sandi: 'rahasia123', peran: 'karyawan' });
  const h = await auth.masuk(db, ' KasirHP ', 'rahasia123');
  assert.ok(h, 'masuk dengan "KasirHP" harus berhasil');
  assert.strictEqual(h.pengguna.username, 'kasirhp');
});

test('sesi: token asli tidak tersimpan, tetapi tetap bisa dipakai dan keluar', async () => {
  const { db } = await dbUji();
  await auth.buatPengguna(db, { username: 'tokenuji', nama: 'Token Uji', sandi: 'rahasia123', peran: 'karyawan' });
  const { token, pengguna } = await auth.masuk(db, 'tokenuji', 'rahasia123');
  const tersimpan = (await db.prepare('SELECT token FROM sesi WHERE pengguna_id = ?').all(pengguna.id)).map((s) => s.token);
  assert.strictEqual(tersimpan.length, 1);
  assert.notStrictEqual(tersimpan[0], token);
  assert.strictEqual((await auth.penggunaDariToken(db, token)).id, pengguna.id);
  assert.strictEqual(await auth.penggunaDariToken(db, tersimpan[0]), null, 'isi tabel sesi tidak boleh bisa dipakai sebagai kuki');
  await auth.keluar(db, token);
  assert.strictEqual(await auth.penggunaDariToken(db, token), null);
});

test('ganti sandi sendiri: perangkat ini tetap masuk, perangkat lain keluar', async () => {
  const { db } = await dbUji();
  await auth.buatPengguna(db, { username: 'gantiuji', nama: 'Ganti Uji', sandi: 'rahasia123', peran: 'karyawan' });
  const ini = await auth.masuk(db, 'gantiuji', 'rahasia123');
  const lain = await auth.masuk(db, 'gantiuji', 'rahasia123');
  await auth.gantiSandiSendiri(db, ini.pengguna.id, 'rahasia123', 'sandibaru456', ini.token);
  assert.ok(await auth.penggunaDariToken(db, ini.token));
  assert.strictEqual(await auth.penggunaDariToken(db, lain.token), null);
});
