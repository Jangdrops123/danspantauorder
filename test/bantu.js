// Alat bantu uji: database kosong di memori (sudah berisi "Perusahaan Utama"), dan pembuat file Excel.
const XLSX = require('xlsx');
process.env.DETEKTOR_AWAIT = '1'; // harus sebelum src/db dimuat dipakai
const { bukaDb } = require('../src/db');

// Query yang lupa ditunggu, dari semua dbUji() di file tes ini. Tiap file tes berjalan di prosesnya sendiri, jadi
// daftar yang tidak kosong saat proses selesai menggagalkan file itu.
const semuaLupa = [];
process.on('exit', () => {
  const lupa = semuaLupa.flat();
  if (!lupa.length) return;
  console.error(`${lupa.length} query tanpa await:\n${lupa.join('\n\n')}`);
  process.exitCode = 1;
});

function dbUji() {
  // Database kosong: potretPesananLama tidak menemukan pesanan lama, jadi `db.siap` tidak perlu ditunggu.
  const db = bukaDb(':memory:');
  semuaLupa.push(db.lupaAwait);
  const idP = db.mentah.prepare('SELECT MIN(id) AS id FROM perusahaan').get().id; // perusahaan utama, pemilik pesanan tanpa toko
  return { db, idP };
}

/** File .xlsx dari array baris (baris pertama = judul). */
function fileExcel(baris) {
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(baris), 'Data');
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { dbUji, fileExcel };
