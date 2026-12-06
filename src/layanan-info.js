// Info Terbaru dari pengembang: pengumuman pembaruan sistem dan kabar lain untuk semua pemakai aplikasi.
//   - Hanya akun PENGEMBANG (pengguna.pengembang = 1) yang bisa menulis, mengubah, dan menghapus info.
//   - Info yang sudah diterbitkan dan belum dibaca memunculkan jendela di layar tiap akun saat aplikasi dibuka;
//     jendela itu baru hilang setelah halaman Info dibuka (yang menandainya sudah dibaca).
//   - Tiap info boleh membawa satu lampiran (PDF atau gambar). File-nya disimpan di folder data aplikasi sendiri
//     dan hanya bisa diunduh akun yang sudah masuk.
const fs = require('node:fs');
const path = require('node:path');
const { sekarang } = require('./waktu');
const { transaksi } = require('./db');
const { jenisFile } = require('./layanan-lampiran');

const UKURAN_MAKS = 10 * 1024 * 1024;
const TIPE = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const POLA_FILE = /^info-\d+-\d+\.(pdf|png|jpg|webp)$/;
const teks = (v, maks) => String(v ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, maks);

const pengembang = async (db, idPengguna) => !!(await db.prepare('SELECT pengembang FROM pengguna WHERE id = ? AND aktif = 1').get(idPengguna) || {}).pengembang;

/** Jadikan (atau cabut) satu akun sebagai pengembang. Dipakai alat baris perintah, tidak ada di layar. */
async function aturPengembang(db, username, ya = true) {
  const p = await db.prepare('SELECT id, username FROM pengguna WHERE username = ?').get(String(username || '').trim());
  if (!p) throw new Error(`Akun "${username}" tidak ditemukan.`);
  await db.prepare('UPDATE pengguna SET pengembang = ? WHERE id = ?').run(ya ? 1 : 0, p.id);
  return p;
}

async function ambil(db, id) {
  const i = await db.prepare('SELECT * FROM info WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!i) throw new Error('Info tidak ditemukan.');
  return i;
}

/** Daftar info untuk satu akun, terbaru dulu. Pengembang juga melihat yang belum diterbitkan dan jumlah pembacanya. */
async function daftar(db, idPengguna, { semua = false } = {}) {
  return (await db.prepare(`SELECT i.id, i.judul, i.isi, i.terbit, i.terbit_pada, i.dibuat_oleh, i.lampiran_nama, i.lampiran_ukuran, i.lampiran_tipe,
      (i.lampiran_file IS NOT NULL) AS ada_lampiran,
      EXISTS (SELECT 1 FROM info_baca b WHERE b.info_id = i.id AND b.pengguna_id = ?) AS dibaca,
      (SELECT COUNT(*) FROM info_baca b WHERE b.info_id = i.id) AS pembaca
    FROM info i ${semua ? '' : 'WHERE i.terbit = 1'} ORDER BY COALESCE(i.terbit_pada, i.dibuat) DESC, i.id DESC LIMIT 200`).all(idPengguna))
    .map((i) => ({ ...i, pembaca: semua ? i.pembaca : undefined }));
}

/** Info terbit yang belum dibaca akun ini (untuk jendela pemberitahuan). */
async function belumDibaca(db, idPengguna) {
  return db.prepare(`SELECT i.id, i.judul, i.terbit_pada FROM info i WHERE i.terbit = 1
    AND NOT EXISTS (SELECT 1 FROM info_baca b WHERE b.info_id = i.id AND b.pengguna_id = ?) ORDER BY i.terbit_pada DESC, i.id DESC`).all(idPengguna);
}

/** Tandai semua info terbit sudah dibaca akun ini (dipanggil saat halaman Info dibuka). */
async function tandaiDibaca(db, idPengguna) {
  return Number((await db.prepare(`INSERT INTO info_baca (info_id, pengguna_id, pada) SELECT i.id, ?, ? FROM info i WHERE i.terbit = 1 ON CONFLICT DO NOTHING`).run(idPengguna, sekarang())).changes);
}

function hapusFile(folder, file) {
  if (file && POLA_FILE.test(file)) { try { fs.unlinkSync(path.join(folder, file)); } catch (e) { /* sudah tidak ada */ } }
}

/** Simpan file lampiran ke folder data. Jenis file dikenali dari ISI-nya, bukan dari namanya. */
function tulisLampiran(folder, id, { buf, nama }) {
  if (buf.length > UKURAN_MAKS) throw new Error('Lampiran terlalu besar (maksimal 10 MB).');
  const tipe = jenisFile(buf);
  if (!tipe) throw new Error('Lampiran harus berupa PDF atau gambar (JPG, PNG, WEBP).');
  fs.mkdirSync(folder, { recursive: true });
  const file = `info-${id}-${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}.${tipe}`;
  fs.writeFileSync(path.join(folder, file), buf);
  // Nama asli hanya untuk ditampilkan dan nama unduhan; tidak pernah dipakai sebagai nama file di disk.
  const tampil = String(nama || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || `lampiran.${tipe}`;
  return { file, nama: tampil, ukuran: buf.length, tipe };
}

/**
 * Tulis info baru (id kosong) atau ubah. `isian` = { judul, isi, terbit, hapus_lampiran, ulang }.
 * `lampiran` = { buf, nama } kalau ada file baru. `ulang` = munculkan lagi jendela pemberitahuan untuk semua akun.
 * Membuka transaksinya sendiri (jangan dibungkus transaksi lain): berkas baru ditulis sebelum transaksi dan dibuang
 * bila transaksinya gagal; berkas lama baru dihapus sesudah commit.
 */
async function simpan(db, folder, id, isian, lampiran, oleh = {}) {
  const judul = teks(isian.judul, 120);
  if (judul.length < 3) throw new Error('Judul info minimal 3 karakter.');
  const isi = String(isian.isi ?? '').replace(/\r\n/g, '\n').trim().slice(0, 10000);
  if (isi.length < 3) throw new Error('Isi info belum diisi.');
  const terbit = isian.terbit === true || isian.terbit === '1' || isian.terbit === 1 || isian.terbit === 'true' ? 1 : 0;
  const ya = (v) => v === true || v === '1' || v === 1 || v === 'true';
  // Lampiran diperiksa dulu, supaya info tidak tersimpan separuh kalau file-nya ditolak.
  if (lampiran && lampiran.buf && lampiran.buf.length) {
    if (lampiran.buf.length > UKURAN_MAKS) throw new Error('Lampiran terlalu besar (maksimal 10 MB).');
    if (!jenisFile(lampiran.buf)) throw new Error('Lampiran harus berupa PDF atau gambar (JPG, PNG, WEBP).');
  }
  const idI = parseInt(id, 10) || 0;
  const lama = idI ? await ambil(db, idI) : null;
  const f = lampiran && lampiran.buf && lampiran.buf.length ? tulisLampiran(folder, idI, lampiran) : null; // info baru: nomor 0 di nama berkas
  const buang = f || ya(isian.hapus_lampiran) ? lama && lama.lampiran_file : null;
  let idBaru;
  try {
    idBaru = await transaksi(db, async () => await simpanBaris(db, idI, lama, { judul, isi, terbit, ulang: ya(isian.ulang), hapus: !!lama && ya(isian.hapus_lampiran) }, f, oleh));
  } catch (e) {
    if (f) hapusFile(folder, f.file);
    throw e;
  }
  hapusFile(folder, buang);
  return idBaru;
}

async function simpanBaris(db, idI, lama, { judul, isi, terbit, ulang, hapus }, f, oleh) {
  const kini = sekarang();
  let idBaru = idI;
  if (lama) {
    await db.prepare('UPDATE info SET judul = ?, isi = ?, terbit = ?, terbit_pada = ?, diubah = ? WHERE id = ?')
      .run(judul, isi, terbit, terbit ? (lama.terbit && lama.terbit_pada && !ulang ? lama.terbit_pada : kini) : null, kini, idI);
  } else {
    idBaru = Number((await db.prepare('INSERT INTO info (judul, isi, terbit, terbit_pada, dibuat_oleh, dibuat) VALUES (?, ?, ?, ?, ?, ?)')
      .run(judul, isi, terbit, terbit ? kini : null, oleh.nama || '', kini)).lastInsertRowid);
  }
  if (f) {
    await db.prepare('UPDATE info SET lampiran_file = ?, lampiran_nama = ?, lampiran_ukuran = ?, lampiran_tipe = ? WHERE id = ?').run(f.file, f.nama, f.ukuran, f.tipe, idBaru);
  } else if (hapus) {
    await db.prepare('UPDATE info SET lampiran_file = NULL, lampiran_nama = NULL, lampiran_ukuran = NULL, lampiran_tipe = NULL WHERE id = ?').run(idBaru);
  }
  if (lama && ulang) await db.prepare('DELETE FROM info_baca WHERE info_id = ?').run(idBaru);
  // Penulisnya sendiri tidak perlu diberi tahu tentang info yang ia tulis.
  if (oleh.id) await db.prepare('INSERT INTO info_baca (info_id, pengguna_id, pada) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(idBaru, oleh.id, kini);
  return idBaru;
}

async function hapus(db, folder, id) {
  const i = await ambil(db, id);
  hapusFile(folder, i.lampiran_file);
  await db.prepare('DELETE FROM info_baca WHERE info_id = ?').run(i.id);
  await db.prepare('DELETE FROM info WHERE id = ?').run(i.id);
  return true;
}

/** Lokasi file lampiran di disk, atau null. Info yang belum terbit hanya bisa dibuka pengembang. */
async function lokasiLampiran(db, folder, id, { bolehDraf = false } = {}) {
  const i = await db.prepare('SELECT terbit, lampiran_file, lampiran_nama, lampiran_tipe FROM info WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!i || !i.lampiran_file || !POLA_FILE.test(i.lampiran_file) || (!i.terbit && !bolehDraf)) return null;
  const lokasi = path.join(folder, i.lampiran_file);
  if (!fs.existsSync(lokasi)) return null;
  return { lokasi, nama: i.lampiran_nama, tipe: TIPE[i.lampiran_tipe] || 'application/octet-stream' };
}

module.exports = { UKURAN_MAKS, pengembang, aturPengembang, ambil, daftar, belumDibaca, tandaiDibaca, simpan, hapus, lokasiLampiran };
