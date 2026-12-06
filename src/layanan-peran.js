// Hak akses. Setiap akun punya satu peran; setiap peran punya daftar "izin" =
// menu yang boleh dibuka (sistem ceklis). Kunci izin = alamat halaman tanpa "#/",
// misalnya "scan", "stok", "segera/absensi".
//
// Peran "admin" selalu boleh semuanya dan tidak bisa diubah atau dihapus,
// supaya aplikasi tidak pernah terkunci tanpa admin.

const { denganKunci } = require('./db');
const POLA_IZIN = /^[a-z0-9][a-z0-9/-]{0,59}$/;

function rapikanIzin(izin) {
  if (!Array.isArray(izin)) throw new Error('Daftar menu tidak sah.');
  const bersih = [...new Set(izin.filter((k) => typeof k === 'string' && POLA_IZIN.test(k)))];
  if (bersih.length > 200) throw new Error('Daftar menu terlalu panjang.');
  return bersih;
}

function rapikanNama(nama) {
  const n = String(nama || '').replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 30) throw new Error('Nama peran 2 sampai 30 karakter.');
  return n;
}

function bacaIzin(teks) {
  try { return rapikanIzin(JSON.parse(teks || '[]')); } catch (e) { return []; }
}

async function daftarPeran(db) {
  return (await db.prepare(`SELECT p.id, p.kunci, p.nama, p.izin, p.tetap,
      (SELECT COUNT(*) FROM pengguna u WHERE u.peran = p.kunci AND u.pengembang = 0) AS jumlah_pengguna
    FROM peran p ORDER BY p.tetap DESC, p.id`).all()).map((p) => ({ ...p, izin: bacaIzin(p.izin) }));
}

async function adaPeran(db, kunci) {
  return !!await db.prepare('SELECT 1 AS x FROM peran WHERE kunci = ?').get(String(kunci || ''));
}

/**
 * Izin untuk satu peran: null = boleh semuanya (admin), selain itu daftar kunci menu.
 * Peran yang sudah dihapus dianggap tidak punya izin apa pun.
 */
async function izinUntuk(db, kunciPeran) {
  if (kunciPeran === 'admin') return null;
  const p = await db.prepare('SELECT izin FROM peran WHERE kunci = ?').get(String(kunciPeran || ''));
  return p ? bacaIzin(p.izin) : [];
}

/** Boleh kalau punya salah satu dari kunci yang diminta. */
function boleh(izin, ...kunci) {
  return izin === null || kunci.some((k) => izin.includes(k));
}

/** Boleh melihat harga modal / HPP: admin atau pemegang izin Keuangan. */
const bolehModal = (req) => boleh(req.izin, 'keuangan');

async function buatPeran(db, { nama, izin = [] }) {
  const n = rapikanNama(nama);
  let dasar = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'peran';
  if (dasar === 'admin') dasar = 'admin-2';
  let kunci = dasar;
  for (let i = 2; await adaPeran(db, kunci); i++) kunci = `${dasar}-${i}`;
  if (await db.prepare('SELECT 1 AS x FROM peran WHERE lower(nama) = lower(?::text)').get(n)) throw new Error(`Peran "${n}" sudah ada.`);
  const r = await db.prepare('INSERT INTO peran (kunci, nama, izin) VALUES (?, ?, ?)').run(kunci, n, JSON.stringify(rapikanIzin(izin)));
  return Number(r.lastInsertRowid);
}

async function ubahPeran(db, id, { nama, izin }) {
  // Isian yang tidak dikirim diambil dari baris lama: dibaca di bawah kunci barisnya supaya ubahan lain tidak tertimpa.
  return denganKunci(db, 'peran', id, async () => {
    const p = await db.prepare('SELECT * FROM peran WHERE id = ?').get(id);
    if (!p) throw new Error('Peran tidak ditemukan.');
    if (p.tetap) throw new Error('Peran Admin selalu boleh membuka semua menu dan tidak bisa diubah.');
    const n = nama === undefined ? p.nama : rapikanNama(nama);
    if (await db.prepare('SELECT 1 AS x FROM peran WHERE lower(nama) = lower(?::text) AND id <> ?').get(n, id)) throw new Error(`Peran "${n}" sudah ada.`);
    await db.prepare('UPDATE peran SET nama = ?, izin = ? WHERE id = ?')
      .run(n, izin === undefined ? p.izin : JSON.stringify(rapikanIzin(izin)), id);
  });
}

async function hapusPeran(db, id) {
  return denganKunci(db, 'peran', id, async () => {
    const p = await db.prepare('SELECT * FROM peran WHERE id = ?').get(id);
    if (!p) throw new Error('Peran tidak ditemukan.');
    if (p.tetap) throw new Error('Peran Admin tidak bisa dihapus.');
    const dipakai = (await db.prepare('SELECT COUNT(*) AS n FROM pengguna WHERE peran = ?').get(p.kunci)).n;
    if (dipakai) throw new Error(`Peran ini masih dipakai ${dipakai} akun. Pindahkan dulu akun itu ke peran lain.`);
    await db.prepare('DELETE FROM peran WHERE id = ?').run(id);
  });
}

module.exports = { daftarPeran, adaPeran, izinUntuk, boleh, bolehModal, buatPeran, ubahPeran, hapusPeran };
