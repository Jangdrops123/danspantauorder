// Foto bukti barang rijek. File disimpan di folder data (bukan di database), paling banyak
// FOTO_MAKS foto per catatan. Layar mengecilkan foto dulu sebelum mengirim, jadi batas ukuran di sini
// hanyalah pengaman.
const fs = require('node:fs');
const path = require('node:path');
const { sekarang } = require('./waktu');
const { jenisGambar } = require('./layanan-profil');
const { denganKunci } = require('./db');

const FOTO_MAKS = 4;
const UKURAN_MAKS = 3 * 1024 * 1024;
const POLA_FILE = /^rijek-\d+-\d+\.(png|jpg|webp)$/;

async function daftarFoto(db, rijekId) {
  return db.prepare('SELECT id, dibuat_oleh, dibuat FROM rijek_foto WHERE rijek_id = ? ORDER BY id').all(rijekId);
}

async function simpanFoto(db, folder, rijekId, buf, oleh = '') {
  if (!await db.prepare('SELECT 1 AS x FROM rijek WHERE id = ?').get(rijekId)) throw new Error('Catatan rijek tidak ditemukan.');
  if (!buf || !buf.length) throw new Error('Pilih foto dulu.');
  if (buf.length > UKURAN_MAKS) throw new Error('Foto terlalu besar (maksimal 3 MB).');
  const jenis = jenisGambar(buf);
  if (!jenis) throw new Error('Foto harus berupa gambar JPG, PNG, atau WEBP.');
  if ((await daftarFoto(db, rijekId)).length >= FOTO_MAKS) throw new Error(`Maksimal ${FOTO_MAKS} foto per catatan. Hapus salah satu dulu.`);
  fs.mkdirSync(folder, { recursive: true });
  const nama = `rijek-${rijekId}-${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}.${jenis}`;
  fs.writeFileSync(path.join(folder, nama), buf); // berkas ditulis di luar transaksi; dibuang lagi bila ternyata ditolak
  try {
    // Hitungan foto diperiksa ulang di bawah kunci catatan rijek, supaya dua unggahan bersamaan tidak melewati batas.
    return await denganKunci(db, 'rijek', rijekId, async () => {
      if (!await db.prepare('SELECT 1 AS x FROM rijek WHERE id = ?').get(rijekId)) throw new Error('Catatan rijek tidak ditemukan.');
      if ((await daftarFoto(db, rijekId)).length >= FOTO_MAKS) throw new Error(`Maksimal ${FOTO_MAKS} foto per catatan. Hapus salah satu dulu.`);
      return Number((await db.prepare('INSERT INTO rijek_foto (rijek_id, file, dibuat_oleh, dibuat) VALUES (?, ?, ?, ?)').run(rijekId, nama, oleh, sekarang())).lastInsertRowid);
    });
  } catch (e) {
    fs.rmSync(path.join(folder, nama), { force: true });
    throw e;
  }
}

/** Lokasi file foto di disk beserta jenisnya, atau null kalau tidak ada. */
async function lokasiFoto(db, folder, fotoId) {
  const f = await db.prepare('SELECT file FROM rijek_foto WHERE id = ?').get(fotoId);
  if (!f || !POLA_FILE.test(f.file)) return null;
  const lokasi = path.join(folder, f.file);
  return fs.existsSync(lokasi) ? { lokasi, jenis: f.file.split('.').pop() } : null;
}

async function hapusFoto(db, folder, fotoId) {
  const f = await db.prepare('SELECT file FROM rijek_foto WHERE id = ?').get(fotoId);
  if (!f) throw new Error('Foto tidak ditemukan.');
  if (POLA_FILE.test(f.file)) fs.rmSync(path.join(folder, f.file), { force: true });
  await db.prepare('DELETE FROM rijek_foto WHERE id = ?').run(fotoId);
}

/**
 * Buang foto yang catatannya sudah tidak ada (catatan dihapus, atau retur rijek dibatalkan),
 * berikut file di folder yang tidak lagi tercatat. Aman dipanggil kapan saja.
 */
async function bersihkanFotoYatim(db, folder) {
  await db.prepare('DELETE FROM rijek_foto WHERE rijek_id NOT IN (SELECT id FROM rijek)').run();
  if (!fs.existsSync(folder)) return 0;
  const tercatat = new Set((await db.prepare('SELECT file FROM rijek_foto').all()).map((f) => f.file));
  let n = 0;
  for (const nama of fs.readdirSync(folder)) {
    if (POLA_FILE.test(nama) && !tercatat.has(nama)) { fs.rmSync(path.join(folder, nama), { force: true }); n++; }
  }
  return n;
}

module.exports = { FOTO_MAKS, daftarFoto, simpanFoto, lokasiFoto, hapusFoto, bersihkanFotoYatim };
