// Alat baris perintah untuk Info Terbaru (dijalankan di server oleh pengembang, tidak ada di layar):
//   node src/alat-info.js pengembang <username>            -> jadikan akun itu akun pengembang
//   node src/alat-info.js cabut <username>                 -> cabut tanda pengembang
//   node src/alat-info.js terbit <judul> <file-isi.txt> [file-lampiran]   -> terbitkan satu info
//   node src/alat-info.js daftar                           -> lihat akun pengembang dan info yang ada
// Memakai folder data (DATA_DIR) dan database (PGDATABASE_APLIKASI) yang sama dengan aplikasinya.
const fs = require('node:fs');
const path = require('node:path');
const { bukaDb } = require('./db');
const info = require('./layanan-info');

const folderData = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
(async () => {
  // Nama database aplikasi wajib disebut sendiri: PGDATABASE di .env menunjuk database cadangan.
  if (!process.env.PGDATABASE_APLIKASI) {
    console.error('PGDATABASE_APLIKASI belum diisi: isi dengan nama database aplikasi (bukan database cadangan).');
    process.exit(1);
  }
  const db = await bukaDb({ database: process.env.PGDATABASE_APLIKASI });
  const folderLampiran = path.join(folderData, 'lampiran');
  const [, , perintah, a, b, c] = process.argv;

  if (perintah === 'pengembang' || perintah === 'cabut') {
    const p = await info.aturPengembang(db, a, perintah === 'pengembang');
    console.log(`${p.username}: ${perintah === 'pengembang' ? 'sekarang akun pengembang' : 'bukan pengembang lagi'}`);
  } else if (perintah === 'terbit') {
    if (!a || !b) throw new Error('Pemakaian: terbit <judul> <file-isi.txt> [file-lampiran]');
    const penulis = await db.prepare('SELECT id, nama FROM pengguna WHERE pengembang = 1 AND aktif = 1 ORDER BY id LIMIT 1').get();
    if (!penulis) throw new Error('Belum ada akun pengembang. Jalankan dulu: pengembang <username>');
    if (await db.prepare('SELECT 1 AS x FROM info WHERE judul = ?').get(a)) throw new Error('Info dengan judul itu sudah ada (tidak dibuat dua kali).');
    const lampiran = c ? { buf: fs.readFileSync(c), nama: path.basename(c) } : null;
    const id = await info.simpan(db, folderLampiran, 0, { judul: a, isi: fs.readFileSync(b, 'utf8'), terbit: true }, lampiran, penulis); // membuka transaksinya sendiri; berkas di luar transaksi
    console.log(`Info nomor ${id} terbit${lampiran ? ' dengan lampiran' : ''}.`);
  } else if (perintah === 'daftar') {
    console.log('Pengembang:', (await db.prepare('SELECT username FROM pengguna WHERE pengembang = 1').all()).map((p) => p.username).join(', ') || '(belum ada)');
    for (const i of await db.prepare('SELECT id, judul, terbit, lampiran_nama FROM info ORDER BY id').all()) console.log(`#${i.id} ${i.terbit ? 'terbit' : 'draf'} · ${i.judul}${i.lampiran_nama ? ` · lampiran: ${i.lampiran_nama}` : ''}`);
  } else {
    console.log('Perintah: pengembang <username> | cabut <username> | terbit <judul> <file-isi.txt> [file-lampiran] | daftar');
  }
  await db.tutup(); // pool yang masih terbuka menahan proses
})();
