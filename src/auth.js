const crypto = require('node:crypto');
const { sekarang } = require('./waktu');
const { denganKunci } = require('./db');

const UMUR_SESI = 30 * 24 * 60 * 60 * 1000; // 30 hari
const NAMA_KUKI = 'dpo_sesi';
const PERAN = ['admin', 'karyawan'];
// Tabel sesi hanya menyimpan sidik token: isi database / cadangan harian tidak bisa dipakai sebagai kuki masuk.
const sidikToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function acakSandi(sandi) {
  const garam = crypto.randomBytes(16).toString('hex');
  const hasil = crypto.scryptSync(String(sandi), garam, 64).toString('hex');
  return `${garam}:${hasil}`;
}

/** scrypt async: tidak menahan permintaan lain selama ~50 ms hitungan sandi. */
async function cocokSandi(sandi, tersimpan) {
  const [garam, hasil] = String(tersimpan || '').split(':');
  if (!garam || !hasil) return false;
  const coba = await new Promise((selesai, tolak) => crypto.scrypt(String(sandi), garam, 64, (e, k) => (e ? tolak(e) : selesai(k))));
  const asli = Buffer.from(hasil, 'hex');
  return asli.length === coba.length && crypto.timingSafeEqual(asli, coba);
}

const SANDI_TIRUAN = acakSandi(crypto.randomBytes(16).toString('hex'));

async function periksaIsian(db, { username, nama, sandi, peran }, { sandiWajib = true } = {}) {
  username = String(username || '').trim().toLowerCase();
  nama = String(nama || '').trim() || username;
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('Username 3-30 karakter: huruf kecil, angka, titik, atau garis.');
  if (sandiWajib || sandi) {
    if (String(sandi || '').length < 8) throw new Error('Kata sandi minimal 8 karakter.');
  }
  // Peran harus salah satu yang terdaftar di menu Hak Akses.
  if (!await db.prepare('SELECT 1 AS x FROM peran WHERE kunci = ?').get(String(peran || ''))) throw new Error('Peran tidak dikenal.');
  return { username, nama: nama.slice(0, 60), sandi, peran };
}

async function jumlahPengguna(db) {
  return (await db.prepare('SELECT COUNT(*) AS n FROM pengguna').get()).n;
}

async function buatPengguna(db, isian) {
  const d = await periksaIsian(db, isian);
  if (await db.prepare('SELECT 1 AS x FROM pengguna WHERE username = ?').get(d.username)) throw new Error('Username itu sudah dipakai.');
  const r = await db.prepare('INSERT INTO pengguna (username, nama, sandi, peran, dibuat) VALUES (?, ?, ?, ?, ?)')
    .run(d.username, d.nama, acakSandi(d.sandi), d.peran, sekarang());
  const idBaru = Number(r.lastInsertRowid);
  // Selama hanya ada SATU perusahaan aktif, akun baru otomatis masuk perusahaan itu (tidak perlu dipilih).
  // Kalau perusahaannya lebih dari satu, admin memilihnya di formulir Akun Pengguna.
  const aktif = await db.prepare('SELECT id FROM perusahaan WHERE aktif = 1').all();
  if (aktif.length === 1) await db.prepare('INSERT INTO pengguna_perusahaan (pengguna_id, perusahaan_id) VALUES (?, ?) ON CONFLICT DO NOTHING').run(idBaru, aktif[0].id);
  return idBaru;
}

/**
 * Daftar akun. Akun PENGEMBANG tidak ikut ditampilkan kepada admin lain (`denganPengembang` = false):
 * bagi pemakai aplikasi, akun tertinggi yang terlihat adalah admin / direktur mereka sendiri.
 */
async function daftarPengguna(db, { denganPengembang = false } = {}) {
  return (await db.prepare(`SELECT id, username, nama, peran, aktif, dibuat, pengembang FROM pengguna ${denganPengembang ? '' : 'WHERE pengembang = 0'} ORDER BY id`).all())
    .map((p) => (denganPengembang ? p : { ...p, pengembang: undefined }));
}

async function ubahPengguna(db, id, { nama, sandi, peran, aktif }, idSendiri) {
  return denganKunci(db, 'pengguna', id, async () => {
    const p = await db.prepare('SELECT * FROM pengguna WHERE id = ?').get(id);
    if (!p) throw new Error('Pengguna tidak ditemukan.');
    const d = await periksaIsian(db, { username: p.username, nama: nama ?? p.nama, sandi, peran: peran ?? p.peran }, { sandiWajib: false });
    const aktifBaru = aktif === undefined ? p.aktif : (aktif ? 1 : 0);
    if (id === idSendiri && (d.peran !== 'admin' || !aktifBaru)) throw new Error('Tidak bisa menurunkan atau menonaktifkan akun sendiri.');
    await db.prepare('UPDATE pengguna SET nama = ?, peran = ?, aktif = ?, sandi = ? WHERE id = ?')
      .run(d.nama, d.peran, aktifBaru, sandi ? acakSandi(sandi) : p.sandi, id);
    // Ganti sandi / dinonaktifkan -> semua perangkat yang masih masuk dikeluarkan.
    if (sandi || !aktifBaru) await db.prepare('DELETE FROM sesi WHERE pengguna_id = ?').run(id);
  });
}

/**
 * Pengguna mengganti kata sandinya sendiri: wajib tahu sandi lama.
 * Perangkat lain yang masih masuk dengan akun ini dikeluarkan; perangkat ini tetap masuk.
 */
async function gantiSandiSendiri(db, idPengguna, lama, baru, tokenSekarang) {
  const p = await db.prepare('SELECT * FROM pengguna WHERE id = ?').get(idPengguna);
  if (!p || !await cocokSandi(lama, p.sandi)) throw new Error('Kata sandi lama salah.');
  if (String(baru || '').length < 8) throw new Error('Kata sandi baru minimal 8 karakter.');
  if (String(baru) === String(lama)) throw new Error('Kata sandi baru harus berbeda dari yang lama.');
  await db.prepare('UPDATE pengguna SET sandi = ? WHERE id = ?').run(acakSandi(baru), idPengguna);
  await db.prepare('DELETE FROM sesi WHERE pengguna_id = ? AND token <> ?').run(idPengguna, sidikToken(tokenSekarang || ''));
}

async function masuk(db, username, sandi) {
  const p = await db.prepare('SELECT * FROM pengguna WHERE username = ?').get(String(username || '').trim());
  // Username yang tidak ada tetap dihitung seperti biasa, supaya lama jawabannya tidak membocorkan username mana yang terdaftar.
  if (!p) { await cocokSandi(sandi, SANDI_TIRUAN); return null; }
  if (!p.aktif || !await cocokSandi(sandi, p.sandi)) return null;
  const token = crypto.randomBytes(32).toString('hex');
  await db.prepare('DELETE FROM sesi WHERE kedaluwarsa < ?').run(Date.now());
  await db.prepare('INSERT INTO sesi (token, pengguna_id, kedaluwarsa) VALUES (?, ?, ?)').run(sidikToken(token), p.id, Date.now() + UMUR_SESI);
  return { token, pengguna: { id: p.id, username: p.username, nama: p.nama, peran: p.peran } };
}

/**
 * Persetujuan pengelola (misalnya untuk membatalkan penjualan kasir): username dan kata sandi akun ADMIN yang aktif.
 * Tidak membuat sesi. Mengembalikan { id, nama } atau null.
 */
async function cekPengelola(db, username, sandi) {
  const p = await db.prepare('SELECT * FROM pengguna WHERE username = ?').get(String(username || '').trim().toLowerCase());
  if (!p) { await cocokSandi(sandi, SANDI_TIRUAN); return null; }
  if (!p.aktif || p.peran !== 'admin' || !await cocokSandi(sandi, p.sandi)) return null;
  return { id: p.id, nama: p.nama };
}

async function penggunaDariToken(db, token) {
  if (!token) return null;
  return await db.prepare(`SELECT p.id, p.username, p.nama, p.peran FROM sesi s JOIN pengguna p ON p.id = s.pengguna_id
    WHERE s.token = ? AND s.kedaluwarsa > ? AND p.aktif = 1`).get(sidikToken(token), Date.now()) || null;
}

async function keluar(db, token) {
  if (token) await db.prepare('DELETE FROM sesi WHERE token = ?').run(sidikToken(token));
}

function bacaKuki(req) {
  const mentah = req.headers.cookie || '';
  for (const bagian of mentah.split(';')) {
    const [k, ...v] = bagian.trim().split('=');
    if (k === NAMA_KUKI) return v.join('=');
  }
  return '';
}

function pasangKuki(req, res, token) {
  const aman = !!req.secure; // x-forwarded-proto mentah bisa dipalsukan; req.secure mengikuti TRUST_PROXY
  const umur = token ? Math.floor(UMUR_SESI / 1000) : 0;
  res.setHeader('Set-Cookie', `${NAMA_KUKI}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${umur}${aman ? '; Secure' : ''}`);
}

/** Pembatas percobaan masuk: maksimal 8 kali salah per 15 menit per alamat. */
function buatPembatas(maks = 8, jendela = 15 * 60 * 1000) {
  const catatan = new Map();
  const bersih = () => { const kini = Date.now(); for (const [k, c] of catatan) if (kini - c.mulai > jendela) catatan.delete(k); }; // kunci yang tak kembali tidak menumpuk
  return {
    diblokir(kunci) {
      bersih();
      const c = catatan.get(kunci);
      if (!c) return false;
      if (Date.now() - c.mulai > jendela) { catatan.delete(kunci); return false; }
      return c.gagal >= maks;
    },
    gagal(kunci) {
      bersih();
      const c = catatan.get(kunci);
      if (!c || Date.now() - c.mulai > jendela) catatan.set(kunci, { mulai: Date.now(), gagal: 1 });
      else c.gagal++;
    },
    berhasil(kunci) { catatan.delete(kunci); },
  };
}

module.exports = {
  PERAN, jumlahPengguna, buatPengguna, daftarPengguna, ubahPengguna, gantiSandiSendiri, masuk, penggunaDariToken, keluar,
  bacaKuki, pasangKuki, buatPembatas, cekPengelola,
};
