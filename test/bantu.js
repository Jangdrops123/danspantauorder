// Alat bantu uji: database kosong di memori (sudah berisi "Perusahaan Utama"), dan pembuat file Excel.
const XLSX = require('xlsx');
const { bukaDb } = require('../src/db');

function dbUji() {
  const db = bukaDb(':memory:');
  const idP = db.prepare('SELECT MIN(id) AS id FROM perusahaan').get().id; // perusahaan utama, pemilik pesanan tanpa toko
  return { db, idP };
}

/** File .xlsx dari array baris (baris pertama = judul). */
function fileExcel(baris) {
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(baris), 'Data');
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { dbUji, fileExcel };
