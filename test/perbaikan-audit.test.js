// Audit 5 Des 2026: data satu perusahaan tidak boleh terbaca / berubah dari akun perusahaan lain.
const test = require('node:test');
const assert = require('node:assert');
const { dbUji } = require('./bantu');
const kas = require('../src/layanan-kas');
const peran = require('../src/layanan-peran');

/** Pasang rute ke router tiruan, lalu jalankan rantai middleware satu alamat seperti Express. */
async function ruteTiruan(pasang, db) {
  const rute = {};
  const r = { get: (a, ...h) => { rute[`GET ${a}`] = h; }, post: (a, ...h) => { rute[`POST ${a}`] = h; }, param() {} };
  const butuh = (...k) => (req, res, next) => (peran.boleh(req.izin, ...k) ? next() : res.status(403).json({}));
  pasang(r, db, (req, res, next) => next(), butuh);
  return async (kunci, req) => {
    const hasil = { kode: 200 };
    const res = { status(k) { hasil.kode = k; return res; }, json(d) { hasil.isi = d; return res; } };
    const susulan = []; // rantai berikutnya dijalankan lewat next(); ikut ditunggu
    const jalan = async (i) => { if (i < rute[kunci].length) await rute[kunci][i](req, res, () => { const p = jalan(i + 1); susulan.push(p); return p; }); }; // tanpa-await: promise next() ditampung di susulan lalu ditunggu di bawah
    try { await jalan(0); for (let i = 0; i < susulan.length; i++) await susulan[i]; } catch (e) { hasil.kode = 400; hasil.galat = e.message; }
    return hasil;
  };
}

async function duaPerusahaan() {
  const u = await dbUji();
  u.idB = Number((await u.db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Dua', '2026-12-01')").run()).lastInsertRowid);
  return u;
}

test('faktur kasir perusahaan lain tidak bisa dibuka', async () => {
  const { db, idP, idB } = await duaPerusahaan();
  const tokoB = Number((await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES ('offline', 'Kios B', '2026-12-01', ?)").run(idB)).lastInsertRowid);
  await db.prepare("INSERT INTO pos_jaga (toko_id, kasir_id, buka_pada) VALUES (?, 1, '2026-12-05 08:00:00')").run(tokoB);
  const idJual = Number((await db.prepare("INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, total, total_qty, cara_bayar, dibayar) VALUES ('KS-B', 1, ?, '2026-12-05 09:00:00', 100, 1, 'tunai', 100)").run(tokoB)).lastInsertRowid);
  const minta = await ruteTiruan(require('../src/rute-pos').pasangRutePos, db);
  const req = (lingkup) => ({ izin: ['kasir-laporan'], lingkup, params: { id: String(idJual) }, pengguna: { id: 9 } });
  assert.strictEqual((await minta('GET /pos/jual/:id', req(idP))).kode, 404);
  assert.strictEqual((await minta('GET /pos/jual/:id', req(idB))).isi.nomor, 'KS-B');
  assert.strictEqual((await minta('GET /pos/jual/:id', req(0))).isi.nomor, 'KS-B'); // tampilan semua perusahaan (direktur / admin)
});

test('rekonsiliasi rekening perusahaan lain ditolak', async () => {
  const { db, idP, idB } = await duaPerusahaan();
  const akunB = await kas.simpanAkun(db, 0, { nama: 'BCA PT Dua', jenis: 'bank' }, { lingkup: idB });
  const baris = Number((await db.prepare("INSERT INTO bank_baris (akun_id, tanggal, jumlah, kunci, dibuat) VALUES (?, '2026-12-05', 5000, 'k1', '2026-12-05')").run(akunB)).lastInsertRowid);
  const minta = await ruteTiruan(require('../src/rute-pegawai').pasangRutePegawai, db);
  const req = (lingkup, lain = {}) => ({ izin: ['rekonsiliasi'], lingkup, params: { id: String(baris) }, body: { ya: true, akun: akunB, bulan: '2026-12' }, query: {}, pengguna: { id: 9, nama: 'Uji', peran: 'karyawan' }, ...lain });
  assert.strictEqual((await minta('POST /rekonsiliasi/:id/abaikan', req(idP))).kode, 404);
  assert.strictEqual((await db.prepare('SELECT abaikan FROM bank_baris WHERE id = ?').get(baris)).abaikan, 0);
  assert.strictEqual((await minta('POST /rekonsiliasi/otomatis', req(idP))).kode, 400);
  assert.strictEqual((await minta('POST /rekonsiliasi/:id/abaikan', req(idB))).kode, 200);
  assert.strictEqual((await db.prepare('SELECT abaikan FROM bank_baris WHERE id = ?').get(baris)).abaikan, 1);
});

test('unduh foto berhenti begitu lewat 1,5 MB walau server tidak memberi ukuran', async () => {
  const { unduhFoto } = require('../src/layanan-desty-produk');
  let terkirim = 0;
  async function* tanpaUjung() { for (;;) { terkirim += 1; yield Buffer.alloc(512 * 1024); } }
  const ambil = async () => ({ ok: true, headers: new Map(), body: tanpaUjung() }); // tanpa-await: tanpaUjung() adalah async generator, hasilnya iterable untuk body, bukan promise
  assert.strictEqual(await unduhFoto(ambil, 'https://cdn.contoh.com/a.jpg'), null);
  assert.ok(terkirim <= 4, `berhenti setelah ${terkirim} potongan`);
  const kecil = async () => ({ ok: true, headers: new Map(), body: [Buffer.from('ab'), Buffer.from('cd')] });
  assert.strictEqual(String(await unduhFoto(kecil, 'https://cdn.contoh.com/b.jpg')), 'abcd');
});

test('/unggahan/:jenis meneruskan galat ke Express (promise ditolak, bukan dibuang)', async () => {
  const order = require('../src/layanan-order');
  const asli = order.riwayatUnggahan;
  order.riwayatUnggahan = async () => { throw new Error('gagal uji'); };
  try {
    const { db } = await dbUji();
    const router = await require('../src/rute').buatRute(db);
    const handler = router.stack.find((l) => l.route?.path === '/unggahan/:jenis').route.stack[0].handle;
    const res = { status() { return res; }, json() { return res; } };
    await assert.rejects(async () => await handler({ izin: null, params: { jenis: 'order' } }, res, () => {}), /gagal uji/);
  } finally { order.riwayatUnggahan = asli; }
});

test('tarikDiLatar tidak bisa berjalan dua kali bersamaan', async () => {
  const desty = require('../src/layanan-desty');
  const { simpanPengaturan } = require('../src/db');
  const { db } = await dbUji();
  await simpanPengaturan(db, 'desty_kunci', 'kunci-uji');
  let lepas; const gerbang = new Promise((_, tolak) => { lepas = tolak; });
  gerbang.catch(() => {}); // ditolak bisa sebelum fetch tiruan dipanggil (tarik masih membaca database): jangan jadi penolakan tanpa penangan
  const opsi = { ambil: () => gerbang, jedaMs: 0 }; // fetch tiruan yang menunggu sampai dilepas
  const [a, b] = await Promise.all([desty.tarikDiLatar(db, opsi), desty.tarikDiLatar(db, opsi)]); // tanpa-await: dua panggilan sengaja serentak, Promise.all menunggunya
  assert.deepStrictEqual([a.mulai, b.mulai], [true, false]);
  assert.strictEqual(b.sibuk, true);
  lepas(new Error('selesai uji'));
  while ((await desty.ambilSambungan(db)).berjalan) await new Promise((r) => setTimeout(r, 5));
  // tanpa kunci: galat dilempar dan tanda dilepas lagi
  await simpanPengaturan(db, 'desty_kunci', '');
  await assert.rejects(async () => await desty.tarikDiLatar(db, opsi), /kunci/);
  assert.strictEqual((await desty.ambilSambungan(db)).berjalan, false);
});

test('tarik: gagal menulis terakhir_coba tetap melepas tanda berjalan', async () => {
  const desty = require('../src/layanan-desty');
  const { simpanPengaturan } = require('../src/db');
  const { db } = await dbUji();
  await simpanPengaturan(db, 'desty_kunci', 'kunci-uji');
  // Tulisan desty_terakhir_coba gagal (mis. lock_timeout / koneksi putus); query lain berjalan biasa.
  const dbGagal = { ...db, prepare: (sql) => {
    const q = db.prepare(sql);
    return { ...q, run: (...p) => (p[0] === 'desty_terakhir_coba' ? Promise.reject(new Error('tulis gagal')) : q.run(...p)) };
  } };
  const hasil = await desty.tarik(dbGagal, { ambil: () => { throw new Error('tidak boleh sampai ke Desty'); }, jedaMs: 0 });
  assert.strictEqual(hasil.selesai, false);
  assert.match(hasil.pesan, /tulis gagal/);
  assert.strictEqual((await desty.ambilSambungan(db)).berjalan, false);
  assert.notStrictEqual((await desty.tarik(dbGagal, { ambil: () => { throw new Error('x'); }, jedaMs: 0 })).sibuk, true);
});
