// Alat bantu uji: database kosong di memori + satu perusahaan, dan pembuat file Excel.
const XLSX = require('xlsx');
const { bukaDb } = require('../src/db');

function dbUji() {
  const db = bukaDb(':memory:');
  const idP = Number(db.prepare("INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Uji', '2026-12-04')").run().lastInsertRowid);
  return { db, idP };
}

/** File .xlsx dari array baris (baris pertama = judul). */
function fileExcel(baris) {
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(baris), 'Data');
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { dbUji, fileExcel };
