// Lampiran dokumen (misalnya scan / foto faktur pemasok). File disimpan di folder data, bukan di database.
// Jenis file dikenali dari ISI-nya, bukan dari namanya: hanya PDF, JPG, PNG, dan WEBP yang diterima.
const fs = require('node:fs');
const path = require('node:path');
const { sekarang } = require('./waktu');
const { jenisGambar } = require('./layanan-profil');
const { denganKunci } = require('./db');


const LAMPIRAN_MAKS = 5;
const UKURAN_MAKS = 5 * 1024 * 1024;
const JENIS_DOK = ['tagihan', 'pengeluaran']; // dokumen yang boleh diberi lampiran
const POLA_FILE = /^[a-z]+-\d+-\d+\.(pdf|png|jpg|webp)$/;
const TIPE = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

function jenisFile(buf) {
  if (buf && buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  return jenisGambar(buf);
}

async function daftar(db, jenis, refId) {
  return db.prepare('SELECT id, nama_asli, ukuran, tipe, oleh, dibuat FROM lampiran WHERE jenis = ? AND ref_id = ? ORDER BY id').all(jenis, refId);
}

async function simpan(db, folder, jenis, refId, { buf, nama = '' }, oleh = '') {
  if (!JENIS_DOK.includes(jenis)) throw new Error('Dokumen ini tidak bisa diberi lampiran.');
  if (!buf || !buf.length) throw new Error('Pilih file dulu.');
  if (buf.length > UKURAN_MAKS) throw new Error('File terlalu besar (maksimal 5 MB).');
  const tipe = jenisFile(buf);
  if (!tipe) throw new Error('Lampiran harus berupa PDF atau gambar (JPG, PNG, WEBP).');
  if ((await daftar(db, jenis, refId)).length >= LAMPIRAN_MAKS) throw new Error(`Maksimal ${LAMPIRAN_MAKS} lampiran per dokumen. Hapus salah satu dulu.`);
  fs.mkdirSync(folder, { recursive: true });
  const file = `${jenis}-${refId}-${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}.${tipe}`;
  fs.writeFileSync(path.join(folder, file), buf); // berkas ditulis di luar transaksi; dibuang lagi bila ternyata ditolak
  // Nama asli hanya untuk ditampilkan; tidak pernah dipakai sebagai nama file di disk.
  const namaTampil = String(nama || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || `lampiran.${tipe}`;
  try {
    // Hitungan lampiran diperiksa ulang di bawah kunci dokumen induk (tagihan / pengeluaran).
    return await denganKunci(db, jenis, refId, async () => {
      if ((await daftar(db, jenis, refId)).length >= LAMPIRAN_MAKS) throw new Error(`Maksimal ${LAMPIRAN_MAKS} lampiran per dokumen. Hapus salah satu dulu.`);
      return Number((await db.prepare('INSERT INTO lampiran (jenis, ref_id, file, nama_asli, ukuran, tipe, oleh, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(jenis, refId, file, namaTampil, buf.length, tipe, oleh, sekarang())).lastInsertRowid);
    });
  } catch (e) {
    fs.rmSync(path.join(folder, file), { force: true });
    throw e;
  }
}

/** Lokasi file di disk beserta keterangannya, atau null. */
async function lokasi(db, folder, id) {
  const l = await db.prepare('SELECT * FROM lampiran WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!l || !POLA_FILE.test(l.file)) return null;
  const tempat = path.join(folder, l.file);
  return fs.existsSync(tempat) ? { lokasi: tempat, tipe: l.tipe, mime: TIPE[l.tipe], nama: l.nama_asli, jenis: l.jenis, ref_id: l.ref_id } : null;
}

/** Jenis dokumen pemilik lampiran ini (untuk memeriksa hak akses), atau null. */
async function jenisDari(db, id) {
  const l = await db.prepare('SELECT jenis FROM lampiran WHERE id = ?').get(parseInt(id, 10) || 0);
  return l ? l.jenis : null;
}

async function hapus(db, folder, id) {
  const l = await db.prepare('SELECT * FROM lampiran WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!l) throw new Error('Lampiran tidak ditemukan.');
  if (POLA_FILE.test(l.file)) fs.rmSync(path.join(folder, l.file), { force: true });
  await db.prepare('DELETE FROM lampiran WHERE id = ?').run(l.id);
  return true;
}

module.exports = { jenisDari, LAMPIRAN_MAKS, daftar, simpan, lokasi, hapus, jenisFile };
