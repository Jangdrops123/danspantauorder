// Alat bantu uji: database kosong di PostgreSQL (sudah berisi "Perusahaan Utama"), dan pembuat file Excel.
// Tiap dbUji() mendapat skema sendiri di database uji (PGDATABASE_UJI, bawaan pantau_uji); dibuang setelah tes file selesai.
const { after } = require('node:test');
const XLSX = require('xlsx');
process.env.DETEKTOR_AWAIT = '1'; // harus sebelum pool dibuka
const { bukaDb } = require('../src/db');
const { bukaPool } = require('../src/db-pg');

const DB_UJI = process.env.PGDATABASE_UJI || 'pantau_uji';

// Query yang lupa ditunggu, dari semua dbUji() di file tes ini. Tiap file tes berjalan di prosesnya sendiri, jadi
// daftar yang tidak kosong saat proses selesai menggagalkan file itu.
const semuaLupa = [];
process.on('exit', () => {
  const lupa = semuaLupa.flat();
  if (!lupa.length) return;
  console.error(`${lupa.length} query tanpa await:\n${lupa.join('\n\n')}`);
  process.exitCode = 1;
});

let admin; // Promise pool tanpa skema, untuk membuat dan membuang skema uji
let n = 0;
const skema = [];
const tutup = []; // fungsi penutup pool tiap dbUji

async function dbUji() {
  admin ??= bukaPool({ database: DB_UJI }); // tanpa-await: Promise-nya disimpan supaya dbUji serentak berbagi satu pool; ditunggu di bawah
  const schema = `uji_${process.pid}_${++n}`;
  skema.push(schema);
  await (await admin).exec(`CREATE SCHEMA ${schema}`);
  const db = await bukaDb({ database: DB_UJI, schema });
  tutup.push(db.tutup);
  semuaLupa.push(db.lupaAwait);
  const idP = (await db.prepare('SELECT MIN(id) AS id FROM perusahaan').get()).id; // perusahaan utama, pemilik pesanan tanpa toko
  return { db, idP };
}

// Hook `after` di tingkat akar, bukan beforeExit: koneksi menganggur di pool menahan proses ~10 detik sebelum beforeExit.
after(async () => {
  for (const t of tutup) await t();
  if (!admin) return;
  const a = await admin;
  for (const s of skema) await a.exec(`DROP SCHEMA IF EXISTS ${s} CASCADE`);
  await a.tutup();
});

/** File .xlsx dari array baris (baris pertama = judul). */
function fileExcel(baris) {
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(baris), 'Data');
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { dbUji, fileExcel };
