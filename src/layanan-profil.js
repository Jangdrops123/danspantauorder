// Profil perusahaan: nama, alamat, kontak, NPWP, dan logo. Dipakai di menu samping dan
// layar masuk; nanti juga untuk kop PO, slip gaji, dan laporan.
const fs = require('node:fs');
const path = require('node:path');
const { simpanPengaturan, nilaiPengaturan } = require('./db');

const ISIAN = { nama: 60, alamat: 200, telepon: 30, email: 80, npwp: 30 };
const UKURAN_LOGO_MAKS = 1024 * 1024; // 1 MB

async function ambilProfil(db) {
  const p = {};
  for (const k of Object.keys(ISIAN)) p[k] = await nilaiPengaturan(db, `perusahaan_${k}`);
  p.logo = await nilaiPengaturan(db, 'perusahaan_logo'); // nama file logo, atau '' kalau belum ada
  return p;
}

async function simpanProfil(db, isian) {
  for (const [k, maks] of Object.entries(ISIAN)) {
    if (isian[k] === undefined) continue;
    await simpanPengaturan(db, `perusahaan_${k}`, String(isian[k] || '').replace(/\s+/g, ' ').trim().slice(0, maks));
  }
  return ambilProfil(db);
}

/** Kenali jenis gambar dari isi filenya (bukan dari namanya). SVG sengaja ditolak karena bisa berisi skrip. */
function jenisGambar(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

async function hapusFileLogo(db, folder) {
  const lama = await nilaiPengaturan(db, 'perusahaan_logo');
  if (lama && /^logo-\d+\.(png|jpg|webp)$/.test(lama)) fs.rmSync(path.join(folder, lama), { force: true });
}

async function simpanLogo(db, folder, buf) {
  if (!buf || !buf.length) throw new Error('Pilih file logo dulu.');
  if (buf.length > UKURAN_LOGO_MAKS) throw new Error('Logo terlalu besar (maksimal 1 MB).');
  const jenis = jenisGambar(buf);
  if (!jenis) throw new Error('Logo harus berupa gambar PNG, JPG, atau WEBP.');
  fs.mkdirSync(folder, { recursive: true });
  await hapusFileLogo(db, folder);
  // Nama file baru setiap ganti logo, supaya browser tidak menampilkan logo lama dari ingatannya.
  const nama = `logo-${Date.now()}.${jenis}`;
  fs.writeFileSync(path.join(folder, nama), buf);
  await simpanPengaturan(db, 'perusahaan_logo', nama);
  return nama;
}

async function hapusLogo(db, folder) {
  await hapusFileLogo(db, folder);
  await simpanPengaturan(db, 'perusahaan_logo', '');
}

/** Lokasi file logo di disk, atau null kalau belum ada. */
async function lokasiLogo(db, folder) {
  const nama = await nilaiPengaturan(db, 'perusahaan_logo');
  if (!nama || !/^logo-\d+\.(png|jpg|webp)$/.test(nama)) return null;
  const lokasi = path.join(folder, nama);
  return fs.existsSync(lokasi) ? lokasi : null;
}

module.exports = { ambilProfil, simpanProfil, simpanLogo, hapusLogo, lokasiLogo, jenisGambar };
