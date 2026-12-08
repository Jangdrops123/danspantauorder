// Kasir > Pelanggan: satu daftar pelanggan toko offline untuk semua toko & perusahaan.
// Pelanggan tidak pernah dihapus (riwayat penjualan tetap utuh), hanya dinonaktifkan.
const { sekarang } = require('./waktu');

const teks = require('./teks');
const angkaHp = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 20);

/** Daftar pelanggan + jumlah transaksi, total belanja, dan terakhir belanja (penjualan sah saja). */
async function daftar(db, { cari = '' } = {}) {
  const kata = teks(cari, 80).replace(/[%_]/g, '');
  const hp = /^[\d\s+().-]+$/.test(kata) ? angkaHp(kata) : ''; // cari HP hanya bila yang diketik berupa nomor
  return db.prepare(`SELECT p.*, COUNT(j.id) AS transaksi, COALESCE(SUM(j.total), 0) AS total, substr(MAX(j.waktu), 1, 16) AS terakhir
    FROM pelanggan p LEFT JOIN pos_jual j ON j.pelanggan_id = p.id AND j.batal_pada IS NULL
    WHERE (? = '' OR p.nama ILIKE ? ESCAPE '' OR (? <> '' AND p.hp ILIKE ? ESCAPE '')) GROUP BY p.id ORDER BY p.aktif DESC, p.nama`)
    .all(kata, `%${kata}%`, hp, `%${hp}%`);
}

/** Tambah (id 0) atau ubah pelanggan. Mengembalikan id. */
async function simpan(db, id, isian) {
  const idP = parseInt(id, 10) || 0;
  const nama = teks(isian.nama, 80);
  if (nama.length < 2) throw new Error('Nama pelanggan minimal 2 karakter.');
  const hp = angkaHp(isian.hp);
  if (hp && await db.prepare('SELECT 1 AS x FROM pelanggan WHERE hp = ? AND id <> ?').get(hp, idP)) throw new Error(`Nomor HP ${hp} sudah dipakai pelanggan lain.`);
  const catatan = teks(isian.catatan, 200);
  if (idP) {
    const lama = await db.prepare('SELECT aktif FROM pelanggan WHERE id = ?').get(idP);
    if (!lama) throw new Error('Pelanggan tidak ditemukan.');
    await db.prepare('UPDATE pelanggan SET nama = ?, hp = ?, catatan = ?, aktif = ? WHERE id = ?')
      .run(nama, hp, catatan, isian.aktif === undefined ? lama.aktif : (isian.aktif ? 1 : 0), idP);
    return idP;
  }
  return Number((await db.prepare('INSERT INTO pelanggan (nama, hp, catatan, dibuat) VALUES (?, ?, ?, ?)').run(nama, hp, catatan, sekarang())).lastInsertRowid);
}

/** Pelanggan untuk penjualan kasir: null = penjualan umum; nonaktif ditolak. */
async function untukJual(db, id) {
  const idP = parseInt(id, 10) || 0;
  if (!idP) return null;
  const p = await db.prepare('SELECT id, nama, aktif FROM pelanggan WHERE id = ?').get(idP);
  if (!p) throw new Error('Pelanggan tidak ditemukan. Pilih lagi dari daftar.');
  if (!p.aktif) throw new Error(`Pelanggan "${p.nama}" sudah tidak aktif.`);
  return { id: p.id, nama: p.nama };
}

module.exports = { daftar, simpan, untukJual };
