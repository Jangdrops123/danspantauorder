// Alat bantu uji PO: pemasok, PO terbit, dan Barang Masuk terposting.
const po = require('../src/layanan-po');
const terima = require('../src/layanan-terima');
const pemasok = require('../src/layanan-pemasok');

function idPemasok(db, nama = 'CV Uji') {
  const ada = db.prepare('SELECT id FROM pemasok WHERE nama = ?').get(nama);
  return ada ? ada.id : pemasok.simpan(db, 0, { nama });
}
/** PO terbit berisi items [{kode, jumlah, harga}]. */
function buatPo(db, idP, items, lain = {}) {
  const id = po.simpanDraf(db, 0, { pemasok_id: idPemasok(db), tanggal: '2026-12-04', items: items.map((i) => ({ harga: 1000, ...i })), perusahaan_id: idP, ...lain }, 'uji');
  if (!lain.draf) po.pesan(db, id, 'uji');
  return id;
}
/** Barang Masuk terposting untuk PO itu. */
function terimaBarang(db, idPo, items) {
  const id = terima.simpanDraf(db, 0, { po_id: idPo, tanggal: '2026-12-04', items }, 'uji', { bolehHarga: true });
  terima.posting(db, id, 'uji');
  return id;
}
module.exports = { buatPo, terimaBarang, idPemasok };
