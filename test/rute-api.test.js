// Regresi rute API: bug middleware (mis. `perusahaan.lingkupUntuk()` yang lupa di-await
// sehingga semua jawaban jadi 500) hanya muncul lewat HTTP. Tes lain memanggil layanan
// langsung, jadi rute sungguhan diuji di sini: masuk, kuki sesi, dan lingkup perusahaan.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji } = require('./bantu');
const { buatAplikasi } = require('../server');
const auth = require('../src/auth');

/** Satu aplikasi uji yang benar-benar mendengarkan di port acak, plus akun admin yang sudah masuk. */
async function aplikasiUji() {
  const { db, idP } = await dbUji();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-rute-'));
  const app = await buatAplikasi(db, {
    folderVideo: folder, folderLogo: folder, folderFoto: folder, folderLampiran: folder, folderFotoBarang: folder,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((selesai, gagal) => { server.once('listening', selesai); server.once('error', gagal); });
  const asal = `http://127.0.0.1:${server.address().port}`;
  await auth.buatPengguna(db, { username: 'ujirute', nama: 'Uji Rute', sandi: 'rahasia123', peran: 'admin' });
  const masuk = await fetch(`${asal}/api/masuk`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'ujirute', sandi: 'rahasia123' }),
  });
  assert.strictEqual(masuk.status, 200, 'masuk harus berhasil');
  const kuki = String(masuk.headers.get('set-cookie') || '').split(';')[0];
  assert.match(kuki, /^dpo_sesi=[0-9a-f]{16,}$/);
  return {
    db,
    idP,
    asal,
    kuki,
    async tutup() {
      await new Promise((selesai) => server.close(selesai));
      await db.close();
      fs.rmSync(folder, { recursive: true, force: true });
    },
  };
}

const ambil = async (u, alamat, { kuki = u.kuki, kepala = {} } = {}) => {
  const r = await fetch(`${u.asal}${alamat}`, { headers: { ...(kuki ? { cookie: kuki } : {}), ...kepala } });
  return { status: r.status, badan: await r.text() };
};

test('rute API modul inti menjawab 200 dengan lingkup perusahaan', async () => {
  const u = await aplikasiUji();
  try {
    // Sengaja memakai kepala X-Perusahaan: di sinilah middleware memanggil lingkupUntuk().
    const kepala = { 'x-perusahaan': String(u.idP) };
    const daftar = ['saya', 'ringkasan', 'ringkasan-perusahaan', 'toko', 'pengaturan', 'profil', 'kas',
      'po', 'tagihan', 'terima', 'pengeluaran', 'opname', 'hutang-piutang', 'pajak', 'karyawan', 'lokasi',
      'antar-perusahaan', 'riwayat', 'retur/desty'];
    for (const alamat of daftar) {
      const r = await ambil(u, `/api/${alamat}`, { kepala });
      assert.strictEqual(r.status, 200, `/api/${alamat} -> ${r.status}: ${r.badan.slice(0, 200)}`);
      assert.doesNotMatch(r.badan, /Terjadi kesalahan di server/, `/api/${alamat} balas galat server`);
    }
  } finally {
    await u.tutup();
  }
});

test('rute API tanpa sesi menjawab 401, /saya tetap boleh dibuka', async () => {
  const u = await aplikasiUji();
  try {
    const tanpa = await ambil(u, '/api/ringkasan', { kuki: '' });
    assert.strictEqual(tanpa.status, 401);
    assert.match(tanpa.badan, /masuk/);

    // /saya dipanggil layar masuk: harus jalan tanpa kuki dan mengenali sesi kalau ada.
    const umum = await ambil(u, '/api/saya', { kuki: '' });
    assert.strictEqual(umum.status, 200);
    assert.strictEqual(JSON.parse(umum.badan).pengguna, null);

    const dikenal = await ambil(u, '/api/saya');
    assert.strictEqual(dikenal.status, 200);
    assert.strictEqual(JSON.parse(dikenal.badan).pengguna.username, 'ujirute');
  } finally {
    await u.tutup();
  }
});

test('rute khusus admin menolak akun biasa, bukan galat server', async () => {
  const u = await aplikasiUji();
  try {
    const idKaryawan = await auth.buatPengguna(u.db, { username: 'ujikaryawan', nama: 'Uji Karyawan', sandi: 'rahasia123', peran: 'karyawan' });
    assert.ok(idKaryawan);
    await u.db.prepare("INSERT INTO sesi (token, pengguna_id, kedaluwarsa) VALUES ('tokkaryawanuji', ?, ?)")
      .run(idKaryawan, Date.now() + 60000);

    const r = await ambil(u, '/api/pengguna', { kuki: 'dpo_sesi=tokkaryawanuji' });
    assert.strictEqual(r.status, 403);
    assert.match(r.badan, /Hanya admin/);
  } finally {
    await u.tutup();
  }
});
