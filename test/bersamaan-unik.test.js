// Fase 3 (Task 6): "cek belum dipakai lalu sisip" yang berbarengan, pengaturan yang dibaca-ubah-tulis, dan I/O di luar transaksi.
// B dimulai saat A masih memegang transaksinya (lihat bantu.bersamaan). Tanpa penanganan, B jatuh dengan galat 23505 mentah.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji, bersamaan } = require('./bantu');
const { transaksi, kunciBaris, simpanPengaturan, nilaiPengaturan } = require('../src/db');
const { PESAN_UNIK } = require('../src/db-pg');
const { penanganGalat } = require('../src/rute');
const auth = require('../src/auth');
const kas = require('../src/layanan-kas');
const biaya = require('../src/layanan-pengeluaran');
const perusahaan = require('../src/layanan-perusahaan');
const karyawan = require('../src/layanan-karyawan');
const lokasi = require('../src/layanan-lokasi');
const toko = require('../src/layanan-toko');
const pemasok = require('../src/layanan-pemasok');
const bagi = require('../src/layanan-bagi');
const buku = require('../src/layanan-buku');
const stok = require('../src/layanan-stok');
const gaji = require('../src/layanan-gaji');
const desty = require('../src/layanan-desty');
const peran = require('../src/layanan-peran');
const lapor = require('../src/lapor');
const penomoran = require('../src/penomoran');
const pajak = require('../src/pajak');
const info = require('../src/layanan-info');
const hadir = require('../src/layanan-hadir');
const { hariIni } = require('../src/waktu');

const T = { timeout: 20000 };

function lewatPenangan(err) {
  const res = { status(k) { this.kode = k; return this; }, json(b) { this.badan = b; return this; } };
  const asli = console.error; console.error = () => {};
  try { penanganGalat(err, {}, res, () => {}); } finally { console.error = asli; }
  return res;
}

/** A dan B menjalankan hal yang sama bersamaan: satu berhasil, satu ditolak dengan pesan pengecekan biasa (400 lewat penangan). */
async function satuDitolak(db, kerjaA, kerjaB, pesan) {
  const { hasil: [a, b], tertahan } = await bersamaan(db, kerjaA, kerjaB);
  assert.strictEqual(a.status, 'fulfilled');
  assert.strictEqual(b.status, 'rejected');
  assert.strictEqual(b.reason.message, pesan);
  const res = lewatPenangan(b.reason);
  assert.deepStrictEqual([res.kode, res.badan], [400, { pesan }]);
  return tertahan;
}

/** A dan B "sisip atau pakai yang ada" bersamaan: keduanya berhasil dengan id yang sama. */
async function idSama(db, kerja) {
  const { hasil: [a, b] } = await bersamaan(db, kerja, kerja);
  assert.deepStrictEqual([a.status, b.status], ['fulfilled', 'fulfilled'], b.reason && b.reason.message);
  assert.strictEqual(b.value, a.value);
  return a.value;
}

// ---------- (a) cek unik lalu sisip: galat ----------

test('dua pengguna username sama bersamaan', T, async () => {
  const { db } = await dbUji();
  const isian = (u) => ({ username: u, nama: u, sandi: 'rahasia123', peran: 'karyawan' });
  await satuDitolak(db, async () => await auth.buatPengguna(db, isian('Budi')), async () => await auth.buatPengguna(db, isian('budi')), 'Username itu sudah dipakai.');
});

test('dua akun kas bernama sama bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  const buat = async () => await kas.simpanAkun(db, 0, { nama: 'Laci', jenis: 'kas' }, { lingkup: idP });
  await satuDitolak(db, buat, buat, 'Akun "Laci" sudah ada.');
});

test('dua kategori biaya bernama sama bersamaan', T, async () => {
  const { db } = await dbUji();
  const buat = async () => await biaya.simpanKategori(db, 0, { nama: 'Parkir' });
  await satuDitolak(db, buat, buat, 'Kategori "Parkir" sudah ada.');
});

test('dua perusahaan bernama sama bersamaan (buat dan ubah)', T, async () => {
  const { db } = await dbUji();
  const lain = await perusahaan.buat(db, { nama: 'PT Lain' });
  await satuDitolak(db, async () => await perusahaan.buat(db, { nama: 'PT Baru' }), async () => await perusahaan.ubah(db, lain, { nama: 'PT Baru' }), 'Perusahaan "PT Baru" sudah ada.');
});

test('dua karyawan nomor sama bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  const buat = async () => await karyawan.simpan(db, 0, { nama: 'Budi', nip: 'K777', bagi: idP });
  await satuDitolak(db, buat, buat, 'Nomor karyawan K777 sudah dipakai.');
});

test('dua lokasi kode sama bersamaan (buat dan ubah)', T, async () => {
  const { db } = await dbUji();
  const l = await lokasi.buatLokasi(db, { kode: 'B-01' });
  await satuDitolak(db, async () => await lokasi.buatLokasi(db, { kode: 'a-01' }), async () => await lokasi.ubahLokasi(db, l, { kode: 'A-01' }), 'Lokasi "A-01" sudah ada.');
});

test('dua toko bernama sama bersamaan', T, async () => {
  const { db } = await dbUji();
  const buat = async () => await toko.buatToko(db, { marketplace: 'shopee', nama: 'Toko, Satu' });
  await satuDitolak(db, buat, buat, 'Toko Shopee bernama "Toko, Satu" sudah ada.');
});

test('dua pemasok bernama sama bersamaan', T, async () => {
  const { db } = await dbUji();
  const buat = async () => await pemasok.simpan(db, 0, { nama: 'CV Sol' });
  await satuDitolak(db, buat, buat, 'Pemasok "CV Sol" sudah ada.');
});

test('dua pola pembagian bernama sama bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  const p2 = await perusahaan.buat(db, { nama: 'PT Dua' });
  const buat = async () => await bagi.simpanPola(db, 0, { nama: 'Sewa 60/40', bagi: [{ perusahaan_id: idP, persen: 60 }, { perusahaan_id: p2, persen: 40 }] });
  await satuDitolak(db, buat, buat, 'Pembagian "Sewa 60/40" sudah ada.');
});

test('satu akun masuk ditautkan ke dua karyawan bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  const u = await auth.buatPengguna(db, { username: 'sari', nama: 'Sari', sandi: 'rahasia123', peran: 'karyawan' });
  const tautkan = (nip) => async () => await karyawan.simpan(db, 0, { nama: 'Sari', nip, pengguna_id: u, bagi: idP });
  await satuDitolak(db, tautkan('K1'), tautkan('K2'), 'Akun masuk itu sudah ditautkan ke karyawan lain.');
});

// ---------- (a) sisip atau pakai yang ada ----------

test('akun buku tambahan kode sama bersamaan: yang kedua menjadi ubah', T, async () => {
  const { db } = await dbUji();
  await idSama(db, async () => await buku.simpanAkun(db, { kode: '1510', nama: 'Kendaraan', kelompok: 'aset' }));
});

test('barang kode sama dibuat bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  await idSama(db, async () => await stok.pastikanBarang(db, 'SKU-X', idP));
});

test('kategori bernama dibuat bersamaan', T, async () => {
  const { db } = await dbUji();
  await idSama(db, async () => await biaya.kategoriBernama(db, 'Gaji Uji'));
});

test('lokasi otomatis dibuat bersamaan', T, async () => {
  const { db } = await dbUji();
  await idSama(db, async () => await lokasi.pastikanLokasi(db, 'Z-9'));
});

test('lokasi berurutan bersamaan: yang sudah ada dilewati', T, async () => {
  const { db } = await dbUji();
  const buat = async () => await lokasi.buatBerurutan(db, { awalan: 'C-', dari: 1, sampai: 3 });
  const { hasil: [a, b] } = await bersamaan(db, buat, buat);
  assert.deepStrictEqual([a.status, b.status], ['fulfilled', 'fulfilled'], b.reason && b.reason.message);
  assert.deepStrictEqual([a.value, b.value], [{ baru: 3, dilewati: 0 }, { baru: 0, dilewati: 3 }]);
});

test('toko Desty dikenali bersamaan', T, async () => {
  const { db } = await dbUji();
  await toko.buatToko(db, { marketplace: 'shopee', nama: 'Toko Desty' });
  await idSama(db, async () => await desty.kenaliToko(db, 'shopee', 'S1', 'Toko Desty'));
});

test('periode gaji bulan sama disiapkan bersamaan', T, async () => {
  const { db, idP } = await dbUji();
  await karyawan.simpan(db, 0, { nama: 'Budi', tanggal_masuk: '2026-01-01', gaji_pokok: 3000000, bagi: idP });
  await idSama(db, async () => await gaji.siapkanPeriode(db, '2026-11', 'uji'));
});

// ---------- dokumen tingkat dokumen tanpa UNIQUE ----------

test('dua perusahaan terakhir dinonaktifkan bersamaan: satu ditolak', T, async () => {
  const { db, idP } = await dbUji();
  const p2 = await perusahaan.buat(db, { nama: 'PT Dua' });
  await satuDitolak(db, async () => await perusahaan.ubah(db, idP, { aktif: false }), async () => await perusahaan.ubah(db, p2, { aktif: false }), 'Harus ada minimal satu perusahaan yang aktif.');
});

test('peran diubah bersamaan: nama dan izin tidak saling menimpa', T, async () => {
  const { db } = await dbUji();
  const id = await peran.buatPeran(db, { nama: 'Gudang', izin: ['scan'] });
  const { hasil } = await bersamaan(db, async () => await peran.ubahPeran(db, id, { nama: 'Gudang Utama' }), async () => await peran.ubahPeran(db, id, { izin: ['stok'] }));
  assert.deepStrictEqual(hasil.map((h) => h.status), ['fulfilled', 'fulfilled']);
  const p = await db.prepare('SELECT nama, izin FROM peran WHERE id = ?').get(id);
  assert.deepStrictEqual([p.nama, JSON.parse(p.izin)], ['Gudang Utama', ['stok']]);
});

// ---------- pengaturan dibaca-ubah-tulis ----------

test('topik Telegram diubah bersamaan: keduanya tersimpan', T, async () => {
  const { db } = await dbUji();
  const [k1, k2] = (await lapor.daftarTopik(db)).map((t) => t.kunci);
  await bersamaan(db, async () => await lapor.simpanTopik(db, { [k1]: { nomor: 11 } }), async () => await lapor.simpanTopik(db, { [k2]: { nomor: 22 } }));
  assert.deepStrictEqual(JSON.parse(await nilaiPengaturan(db, 'telegram_topik')), { [k1]: 11, [k2]: 22 });
});

test('aturan penomoran dua jenis diubah bersamaan: keduanya tersimpan', T, async () => {
  const { db } = await dbUji();
  const [j1, j2] = Object.keys(await penomoran.ambilAturan(db));
  await bersamaan(db,
    async () => await penomoran.simpanAturan(db, j1, { format: 'A-{NOMOR}', digit: 3, reset: 'tidak' }),
    async () => await penomoran.simpanAturan(db, j2, { format: 'B-{NOMOR}', digit: 3, reset: 'tidak' }));
  const a = await penomoran.ambilAturan(db);
  assert.deepStrictEqual([a[j1].format, a[j2].format], ['A-{NOMOR}', 'B-{NOMOR}']);
});

test('pajak satu perusahaan diubah bersamaan: keduanya tersimpan', T, async () => {
  const { db, idP } = await dbUji();
  await bersamaan(db, async () => await pajak.simpanPajak(db, { ppn: 12 }, idP), async () => await pajak.simpanPajak(db, { pph_final: 1 }, idP));
  const p = await pajak.ambilPajak(db, idP);
  assert.deepStrictEqual([p.ppn, p.pph_final], [12, 1]);
});

test('hitungan kabar Desty dibaca di bawah kunci', T, async () => {
  const { db } = await dbUji();
  await simpanPengaturan(db, 'desty_kunci', 'kunci-uji');
  // A menulis hitungan dan menahan transaksinya; B harus menunggu lalu membaca nilai A, bukan nilai lama.
  await bersamaan(db, async () => await simpanPengaturan(db, 'desty_kait_jumlah', '1'), async () => await desty.terimaKabar(db, { accesstoken: 'kunci-uji' }, {}));
  assert.strictEqual(await nilaiPengaturan(db, 'desty_kait_jumlah'), '2');
});

test('absen sendiri bersamaan dengan pengelola mengisi absensi: pesan biasa, bukan 23505', T, async () => {
  const { db, idP } = await dbUji();
  const k = await karyawan.simpan(db, 0, { nama: 'Budi', tanggal_masuk: '2026-01-01', bagi: idP });
  // B (absen sendiri) harus menunggu kunci karyawan sampai catatan pengelola tersimpan, lalu membacanya.
  assert.ok(await satuDitolak(db,
    async () => await hadir.aturAbsen(db, { karyawan_id: k, tanggal: hariIni(), status: 'hadir', masuk: '07:55' }, 'admin'),
    async () => await hadir.absenSendiri(db, k, 'masuk'), 'Sudah absen masuk hari ini pukul 07:55.'));
});

// ---------- PESAN_UNIK dan penangan galat ----------

test('PESAN_UNIK: nama constraint ada di skema; 23505 lain tetap 500', async () => {
  const { db } = await dbUji();
  const ada = new Set((await db.prepare("SELECT conname FROM pg_constraint WHERE connamespace = current_schema()::regnamespace AND contype IN ('u', 'p')").all()).map((r) => r.conname));
  for (const c of Object.keys(PESAN_UNIK)) assert.ok(ada.has(c), c);
  const lain = await db.prepare("INSERT INTO pengaturan (kunci, nilai) VALUES ('tema', 'x')").run().catch((e) => e);
  assert.strictEqual(lain.code, '23505');
  assert.strictEqual(lewatPenangan(lain).kode, 500);
});

test('23505 dengan detail yang tidak terbaca: 500, teks database tidak bocor', async () => {
  const { db } = await dbUji();
  const rusak = () => Promise.reject(Object.assign(new Error('nilai kunci ganda melanggar batasan unik « pengguna_username_key »'), { code: '23505', constraint: 'pengguna_username_key', detail: 'rusak' }));
  const query = db._pool.query;
  db._pool.query = rusak;
  try {
    const e = await db.prepare('SELECT 1 AS x').get().catch((x) => x);
    assert.strictEqual(e.code, '23505');
    const r = lewatPenangan(e);
    assert.deepStrictEqual([r.kode, r.badan], [500, { pesan: 'Terjadi kesalahan di server.' }]);
  } finally { db._pool.query = query; }
});

test('database tidak terjangkau: 500, bukan 400 berbahasa Inggris', async () => {
  const { db } = await dbUji();
  const putus = () => Promise.reject(new Error('Connection terminated due to connection timeout'));
  const [connect, query] = [db._pool.connect, db._pool.query];
  db._pool.connect = putus; db._pool.query = putus;
  try {
    const e1 = await transaksi(db, async () => 1).catch((e) => e);
    const e2 = await db.prepare('SELECT 1 AS x').get().catch((e) => e);
    for (const e of [e1, e2]) { const r = lewatPenangan(e); assert.deepStrictEqual([r.kode, r.badan], [500, { pesan: 'Terjadi kesalahan di server.' }]); }
  } finally { db._pool.connect = connect; db._pool.query = query; }
});

test('kunciBaris menolak ids null dan transaksi yang sudah selesai', async () => {
  const { db } = await dbUji();
  await assert.rejects(async () => await transaksi(db, async () => await kunciBaris(db, 'barang', null)), /ids wajib/);
  let tertunda; let lepas;
  const sudah = new Promise((ok) => { lepas = ok; });
  await transaksi(db, async () => { tertunda = sudah.then(async () => await kunciBaris(db, 'barang', [])); });
  lepas(); // dijalankan sesudah transaksinya selesai, masih dalam konteksnya
  await assert.rejects(tertunda, /di dalam transaksi/); // tanpa-await: dibungkus assert.rejects
});

// ---------- (b) berkas info ditulis di luar transaksi ----------

const PDF = Buffer.from('%PDF-1.4\n%uji\n');

test('info dengan lampiran: berkas lama dihapus sesudah commit, berkas baru dibuang bila gagal', async () => {
  const { db } = await dbUji();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'info-'));
  try {
    const id = await info.simpan(db, folder, 0, { judul: 'Rilis', isi: 'Isi rilis' }, { buf: PDF, nama: 'a.pdf' });
    const f1 = (await info.ambil(db, id)).lampiran_file;
    assert.deepStrictEqual(fs.readdirSync(folder), [f1]);
    await info.simpan(db, folder, id, { judul: 'Rilis', isi: 'Isi rilis' }, { buf: PDF, nama: 'b.pdf' });
    const f2 = (await info.ambil(db, id)).lampiran_file;
    assert.deepStrictEqual(fs.readdirSync(folder), [f2]);
    // Penulisan kolom lampiran ditolak pemicu (sesudah berkas ditulis/dihapus): berkas baru dibuang, berkas lama tetap.
    await db.exec("CREATE FUNCTION tolak() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ditolak'; END $$");
    await db.exec('CREATE TRIGGER tolak BEFORE UPDATE ON info FOR EACH ROW WHEN (NEW.lampiran_file IS DISTINCT FROM OLD.lampiran_file) EXECUTE FUNCTION tolak()');
    await assert.rejects(async () => await info.simpan(db, folder, id, { judul: 'Rilis', isi: 'Isi rilis' }, { buf: PDF, nama: 'c.pdf' }), /ditolak/);
    assert.deepStrictEqual(fs.readdirSync(folder), [f2]);
    await assert.rejects(async () => await info.simpan(db, folder, id, { judul: 'Rilis', isi: 'Isi rilis', hapus_lampiran: true }), /ditolak/);
    assert.deepStrictEqual(fs.readdirSync(folder), [f2]);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
