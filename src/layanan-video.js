// Rekaman video bukti: direkam di browser (webcam) saat QC & packing dan saat barang
// retur diperiksa, lalu disimpan di server dengan nama file = nomor resi.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { sekarang } = require('./waktu');
const { denganKunci } = require('./db');

const JENIS = ['packing', 'retur'];
const EKSTENSI = { 'video/mp4': 'mp4', 'video/webm': 'webm' };
const UKURAN_MAKS = 500 * 1024 * 1024; // 500 MB per rekaman
const VIDEO_PER_PESANAN = 5; // per jenis (packing / retur); rekam ulang secukupnya, bukan tanpa batas
const RUANG_SISA_MIN = 5 * 1024 * 1024 * 1024; // disk server dipakai bersama: sisakan minimal 5 GB

/** Awal file harus berupa video sungguhan (mp4/mov: "ftyp"; webm: tanda EBML), bukan file lain yang diberi label video. */
function awalVideo(buf) {
  if (buf.length < 12) return false;
  return buf.readUInt32BE(0) === 0x1a45dfa3 || buf.toString('latin1', 4, 8) === 'ftyp';
}

function ruangSisa(folder) {
  try { const s = fs.statfsSync(folder); return Number(s.bavail) * Number(s.bsize); } catch (e) { return Infinity; }
}

/** Nama file hanya boleh huruf, angka, titik, garis: aman untuk Windows maupun Linux. */
function namaAman(teks) {
  return String(teks || '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 60) || 'tanpa-resi';
}

/** Kalau RESI.mp4 sudah ada (rekam ulang), pakai RESI_2.mp4, RESI_3.mp4, dst. */
function namaBelumDipakai(folder, dasar, ekstensi) {
  let nama = `${dasar}.${ekstensi}`;
  for (let n = 2; fs.existsSync(path.join(folder, nama)); n++) nama = `${dasar}_${n}.${ekstensi}`;
  return nama;
}

/**
 * Simpan satu rekaman. `aliran` = isi video (stream), misalnya permintaan upload dari browser.
 * File disimpan di <folder>/<jenis>/<RESI>.<mp4|webm>.
 */
async function simpanVideo(db, folder, { orderId, jenis, tipe, aliran, durasi = 0, oleh = '', maks = UKURAN_MAKS, ruangMin = RUANG_SISA_MIN }) {
  if (!JENIS.includes(jenis)) throw new Error('Jenis video tidak dikenal.');
  const ekstensi = EKSTENSI[String(tipe || '').split(';')[0].trim().toLowerCase()];
  if (!ekstensi) throw new Error('Format video harus mp4 atau webm.');
  const order = await db.prepare('SELECT id, resi, no_pesanan FROM orders WHERE id = ?').get(orderId);
  if (!order) throw new Error('Pesanan tidak ditemukan.');

  const sudah = (await db.prepare('SELECT COUNT(*) AS n FROM video WHERE order_id = ? AND jenis = ?').get(order.id, jenis)).n;
  if (sudah >= VIDEO_PER_PESANAN) throw new Error(`Pesanan ini sudah punya ${sudah} video. Minta admin menghapus yang tidak dipakai kalau perlu merekam lagi.`);

  const tujuan = path.join(folder, jenis);
  fs.mkdirSync(tujuan, { recursive: true });
  if (ruangSisa(tujuan) < ruangMin) throw new Error('Penyimpanan server hampir penuh, video belum bisa disimpan. Hubungi admin.');
  const sementara = path.join(tujuan, `.sementara-${crypto.randomBytes(6).toString('hex')}`);

  let ukuran = 0;
  let awal = Buffer.alloc(0);
  const penghitung = new Transform({
    transform(potongan, _enc, lanjut) {
      if (awal.length < 12) {
        awal = Buffer.concat([awal, potongan.subarray(0, 12 - awal.length)]);
        if (awal.length >= 12 && !awalVideo(awal)) return lanjut(new Error('File itu bukan video mp4 atau webm.'));
      }
      ukuran += potongan.length;
      if (ukuran > maks) return lanjut(new Error('Rekaman terlalu besar.'));
      lanjut(null, potongan);
    },
  });

  let nama = null;
  try {
    await pipeline(aliran, penghitung, fs.createWriteStream(sementara));
    if (ukuran < 1000) throw new Error('Rekaman kosong.');
    nama = namaBelumDipakai(tujuan, namaAman(order.resi || order.no_pesanan), ekstensi);
    fs.renameSync(sementara, path.join(tujuan, nama)); // berkas selesai ditulis di luar transaksi
    // Hitungan video diperiksa ulang di bawah kunci pesanan, supaya dua rekaman bersamaan tidak melewati batas.
    return await denganKunci(db, 'orders', order.id, async () => {
      const n = (await db.prepare('SELECT COUNT(*) AS n FROM video WHERE order_id = ? AND jenis = ?').get(order.id, jenis)).n;
      if (n >= VIDEO_PER_PESANAN) throw new Error(`Pesanan ini sudah punya ${n} video. Minta admin menghapus yang tidak dipakai kalau perlu merekam lagi.`);
      const r = await db.prepare('INSERT INTO video (order_id, jenis, nama_file, ukuran, durasi, oleh, pada) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(order.id, jenis, nama, ukuran, Math.max(0, Math.round(Number(durasi) || 0)), oleh, sekarang());
      return await db.prepare('SELECT * FROM video WHERE id = ?').get(Number(r.lastInsertRowid));
    });
  } catch (e) {
    fs.rmSync(sementara, { force: true });
    if (nama) fs.rmSync(path.join(tujuan, nama), { force: true }); // ditolak sesudah berkasnya jadi: buang lagi
    // Pesan yang kita buat sendiri diteruskan apa adanya; kesalahan sistem dibungkus (kecuali "sedang dipakai": tetap 409).
    if (e && e.code && e.code !== '40P01' && e.code !== '55P03') throw new Error('Rekaman gagal disimpan di server.');
    throw e;
  }
}

async function videoOrder(db, orderId) {
  return db.prepare('SELECT id, jenis, nama_file, ukuran, durasi, oleh, pada FROM video WHERE order_id = ? ORDER BY id').all(orderId);
}

/**
 * Lokasi file di disk untuk satu video, atau null kalau catatan / filenya tidak ada atau videonya milik
 * pesanan perusahaan lain (disaring menurut lingkup, sama seperti daftarVideo).
 */
async function lokasiVideo(db, folder, id, lingkup = 0) {
  const S = require('./layanan-perusahaan').syaratLingkup(lingkup, 'o.');
  const v = await db.prepare(`SELECT v.* FROM video v JOIN orders o ON o.id = v.order_id WHERE v.id = ?${S ? ` AND ${S}` : ''}`).get(id);
  if (!v) return null;
  const lokasi = path.join(folder, v.jenis, namaAman(v.nama_file));
  return fs.existsSync(lokasi) ? { ...v, lokasi } : null;
}

/** Daftar semua video (terbaru dulu) untuk menu Video Bukti; bisa dicari lewat resi / nomor pesanan. */
async function daftarVideo(db, { cari = '', jenis = '', halaman = 1, perHalaman = 50, lingkup = 0 } = {}) {
  const syarat = [];
  const S = require('./layanan-perusahaan').syaratLingkup(lingkup, 'o.');
  if (S) syarat.push(S);
  const nilai = [];
  if (JENIS.includes(jenis)) { syarat.push('v.jenis = ?'); nilai.push(jenis); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) {
    syarat.push('(o.resi ILIKE ? ESCAPE \'\' OR o.no_pesanan ILIKE ? ESCAPE \'\' OR v.nama_file ILIKE ? ESCAPE \'\')');
    nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`);
  }
  const di = syarat.length ? `WHERE ${syarat.join(' AND ')}` : '';
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM video v JOIN orders o ON o.id = v.order_id ${di}`).get(...nilai)).n;
  const hal = Math.max(1, parseInt(halaman, 10) || 1);
  const baris = await db.prepare(`SELECT v.id, v.order_id, v.jenis, v.nama_file, v.ukuran, v.durasi, v.oleh, v.pada,
      o.no_pesanan, o.resi, o.marketplace, (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko
    FROM video v JOIN orders o ON o.id = v.order_id ${di} ORDER BY v.id DESC LIMIT ? OFFSET ?`)
    .all(...nilai, perHalaman, (hal - 1) * perHalaman);
  return { total, halaman: hal, perHalaman, baris };
}

/**
 * Hapus video yang lebih tua dari `hari` hari (file dan catatannya). `hari` = 0 berarti
 * tidak ada yang dihapus. Mengembalikan jumlah video yang dihapus.
 */
async function hapusVideoLama(db, folder, hari) {
  const n = parseInt(hari, 10) || 0;
  if (n <= 0) return 0;
  const { hariLalu } = require('./waktu');
  const lama = await db.prepare('SELECT id, jenis, nama_file FROM video WHERE pada < ?').all(hariLalu(n));
  const hapus = db.prepare('DELETE FROM video WHERE id = ?');
  for (const v of lama) {
    if (JENIS.includes(v.jenis)) fs.rmSync(path.join(folder, v.jenis, namaAman(v.nama_file)), { force: true });
    await hapus.run(v.id);
  }
  return lama.length;
}

/**
 * File video tanpa catatan (catatannya hilang karena pesanannya dihapus, atau data dikosongkan) dihapus dari disk,
 * termasuk sisa upload yang terputus (.sementara-*). Hanya dipanggil saat aplikasi mulai, sebelum ada upload berjalan.
 */
async function hapusVideoYatim(db, folder) {
  let n = 0;
  for (const jenis of JENIS) {
    const dir = path.join(folder, jenis);
    if (!fs.existsSync(dir)) continue;
    const tercatat = new Set((await db.prepare('SELECT nama_file FROM video WHERE jenis = ?').all(jenis)).map((v) => v.nama_file));
    for (const nama of fs.readdirSync(dir)) {
      if (tercatat.has(nama) || !fs.statSync(path.join(dir, nama)).isFile()) continue;
      fs.rmSync(path.join(dir, nama), { force: true });
      n++;
    }
  }
  return n;
}

async function ringkasanVideo(db) {
  const r = await db.prepare('SELECT COUNT(*) AS jumlah, COALESCE(SUM(ukuran), 0) AS ukuran FROM video').get();
  return { jumlah: r.jumlah, ukuran: r.ukuran };
}

module.exports = { JENIS, simpanVideo, videoOrder, daftarVideo, lokasiVideo, ringkasanVideo, hapusVideoLama, hapusVideoYatim, namaAman };
