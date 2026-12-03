// Foto produk di Stok Barang (opsional, satu foto per barang). File disimpan di folder data, bukan di database.
// Layar mengecilkan foto dulu sebelum mengirim, jadi batas ukuran di sini hanyalah pengaman.
const fs = require('node:fs');
const path = require('node:path');
const { jenisGambar } = require('./layanan-profil');

const UKURAN_MAKS = 3 * 1024 * 1024;
const POLA_FILE = /^barang-\d+-\d+\.(png|jpg|webp)$/;

function ambil(db, barangId) {
  const b = db.prepare('SELECT id, foto FROM barang WHERE id = ?').get(barangId);
  if (!b) throw new Error('Barang tidak ditemukan.');
  return b;
}

/** Pasang (atau ganti) foto satu barang. Foto lama dihapus dari disk. Mengembalikan nama berkasnya. */
function simpanFoto(db, folder, barangId, buf) {
  const b = ambil(db, barangId);
  if (!buf || !buf.length) throw new Error('Pilih foto dulu.');
  if (buf.length > UKURAN_MAKS) throw new Error('Foto terlalu besar (maksimal 3 MB).');
  const jenis = jenisGambar(buf);
  if (!jenis) throw new Error('Foto harus berupa gambar JPG, PNG, atau WEBP.');
  fs.mkdirSync(folder, { recursive: true });
  const nama = `barang-${b.id}-${Date.now()}.${jenis}`;
  fs.writeFileSync(path.join(folder, nama), buf);
  db.prepare('UPDATE barang SET foto = ? WHERE id = ?').run(nama, b.id);
  if (b.foto && b.foto !== nama && POLA_FILE.test(b.foto)) fs.rmSync(path.join(folder, b.foto), { force: true });
  return nama;
}

/** Lokasi file foto di disk beserta jenisnya, atau null kalau barang itu tidak punya foto. */
function lokasiFoto(db, folder, barangId) {
  const b = db.prepare('SELECT foto FROM barang WHERE id = ?').get(barangId);
  if (!b || !b.foto || !POLA_FILE.test(b.foto)) return null;
  const lokasi = path.join(folder, b.foto);
  return fs.existsSync(lokasi) ? { lokasi, jenis: b.foto.split('.').pop() } : null;
}

function hapusFoto(db, folder, barangId) {
  const b = ambil(db, barangId);
  if (b.foto && POLA_FILE.test(b.foto)) fs.rmSync(path.join(folder, b.foto), { force: true });
  db.prepare('UPDATE barang SET foto = NULL WHERE id = ?').run(b.id);
}

/** Peta { "kode huruf kecil": [idBarang, namaBerkas] } untuk barang yang punya foto. Dipakai layar untuk menampilkan foto di samping kode barang. */
function petaFoto(db, idPerusahaan = 0) {
  const hasil = {};
  const p = parseInt(idPerusahaan, 10) || 0;
  // Tampilan semua perusahaan: kode yang sama di dua perusahaan memakai foto perusahaan yang lebih dulu.
  for (const b of db.prepare("SELECT id, kode, foto FROM barang WHERE foto IS NOT NULL AND foto <> '' AND (? = 0 OR perusahaan_id = ?) ORDER BY perusahaan_id DESC").all(p, p)) {
    if (POLA_FILE.test(b.foto)) hasil[b.kode.toLowerCase()] = [b.id, b.foto];
  }
  return hasil;
}

module.exports = { simpanFoto, lokasiFoto, hapusFoto, petaFoto };
