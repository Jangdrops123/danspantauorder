// Semua waktu disimpan sebagai teks "YYYY-MM-DD HH:mm:ss" dalam WIB (UTC+7),
// supaya hasilnya sama walaupun server-nya nanti berada di zona waktu lain.
const SELISIH_WIB = 7 * 60 * 60 * 1000;

function format(ms) {
  return new Date(ms + SELISIH_WIB).toISOString().slice(0, 19).replace('T', ' ');
}

function sekarang() {
  return format(Date.now());
}

function hariIni() {
  return sekarang().slice(0, 10);
}

/** Waktu n hari yang lalu, dipakai sebagai batas "sudah terlalu lama". */
function hariLalu(n) {
  return format(Date.now() - n * 24 * 60 * 60 * 1000);
}

/** Tanggal "YYYY-MM-DD" dari saringan layar; nilai lain dianggap kosong (tidak disaring). */
function tanggalSaring(v) {
  const s = String(v || '');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : '';
}

/** Tambahkan syarat rentang tanggal (dari / sampai, keduanya boleh kosong) ke daftar syarat SQL. `kolom` = ekspresi tanggal 10 karakter. */
function syaratTanggal(kolom, dari, sampai, syarat, nilai) {
  const d = tanggalSaring(dari); const s = tanggalSaring(sampai);
  if (d) { syarat.push(`${kolom} >= ?`); nilai.push(d); }
  if (s) { syarat.push(`${kolom} <= ?`); nilai.push(s); }
}

module.exports = { sekarang, hariIni, hariLalu, tanggalSaring, syaratTanggal };
