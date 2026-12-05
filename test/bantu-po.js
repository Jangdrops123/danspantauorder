// Alat bantu uji PO: pemasok, PO terbit, dan Barang Masuk terposting.
const po = require('../src/layanan-po');
const terima = require('../src/layanan-terima');
const pemasok = require('../src/layanan-pemasok');

async function idPemasok(db, nama = 'CV Uji') {
  const ada = await db.prepare('SELECT id FROM pemasok WHERE nama = ?').get(nama);
  return ada ? ada.id : await pemasok.simpan(db, 0, { nama });
}
/** PO terbit berisi items [{kode, jumlah, harga}]. */
async function buatPo(db, idP, items, lain = {}) {
  const id = await po.simpanDraf(db, 0, { pemasok_id: await idPemasok(db), tanggal: '2026-12-04', items: items.map((i) => ({ harga: 1000, ...i })), perusahaan_id: idP, ...lain }, 'uji');
  if (!lain.draf) await po.pesan(db, id, 'uji');
  return id;
}
/** Barang Masuk terposting untuk PO itu. */
async function terimaBarang(db, idPo, items) {
  const id = await terima.simpanDraf(db, 0, { po_id: idPo, tanggal: '2026-12-04', items }, 'uji', { bolehHarga: true });
  await terima.posting(db, id, 'uji');
  return id;
}
module.exports = { buatPo, terimaBarang, idPemasok };
