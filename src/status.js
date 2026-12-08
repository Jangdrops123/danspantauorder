// Status internal sistem. Dihitung dari gabungan: status di file marketplace,
// scan resi oleh karyawan (3 tahap), file pencairan, dan scan barang retur.
//
// Alur gudang:
//   masuk  --scan 1-->  ambil (pengambilan barang)  --scan 2-->  packing (QC & packing)
//          --scan 3-->  siap_kirim (menunggu kurir)
//   siap_kirim  --kurir ambil-->  dikirim  --uang cair-->  selesai
//   paket sisa yang tidak diambil kurir  --scan 4-->  batal (cancel)
const STATUS = ['belum_bayar', 'masuk', 'ambil', 'packing', 'siap_kirim', 'dikirim', 'selesai', 'retur', 'batal'];

/**
 * Terjemahkan tulisan status dari marketplace menjadi 4 tanda sederhana.
 * @param {string} statusMp  isi kolom "Status Pesanan" / "Order Status"
 * @param {string} teksRetur isi kolom "Status Pembatalan/ Pengembalian" / "Cancelation/Return Type"
 * @param {number} qtyRetur  isi kolom "Returned quantity"
 */
async function bacaStatusMp(statusMp, teksRetur = '', qtyRetur = 0) {
  const s = String(statusMp || '').toLowerCase();
  const r = String(teksRetur || '').toLowerCase();

  const batal = /batal|cancel/.test(s);

  // "Pesanan diterima, namun pembeli masih dapat mengajukan pengembalian" BUKAN retur.
  const kalimatBiasa = /masih (dapat|bisa)|can still/.test(s);
  let retur = !kalimatBiasa && /(retur|pengembalian|dikembalikan|return|refund)/.test(s);
  if (/return|retur|pengembalian barang|dikembalikan/.test(r)) retur = true;
  if (!batal && r && !/^cancel|batal/.test(r)) retur = true;
  if (qtyRetur > 0) retur = true;

  const belumKirim = /perlu dikirim|to ship|awaiting|menunggu|siap dikirim|belum dikirim/.test(s);
  const kirim = !belumKirim && /dikirim|shipped|transit|delivered|diterima|terkirim|selesai|completed|dalam pengiriman/.test(s);
  const belumBayar = /belum bayar|belum dibayar|unpaid/.test(s);

  return { batal, retur, kirim, belumBayar };
}

/** Hitung status akhir satu order dari isi barisnya di database. */
function hitungStatus(o) {
  if (o.retur_diterima_pada) return 'retur';
  if (o.mp_retur || o.retur_desty) return 'retur'; // retur_desty = ada retur barang yang masih berlaku menurut Desty
  // Paket sisa yang di-scan sebagai cancel: barangnya masih di gudang.
  if (o.batal_gudang_pada) return 'batal';
  if (o.mp_batal) {
    // Dibatalkan setelah paketnya dibawa kurir -> barangnya akan balik (retur).
    return o.dikirim_pada ? 'retur' : 'batal';
  }
  if (o.cair_pada && Number(o.cair_jumlah) > 0) return 'selesai';
  // Uang sudah dikembalikan ke pembeli tanpa barang kembali, dan pesanannya tidak cair: tidak lagi "dikirim".
  if (o.retur_tanpa_barang && o.retur_tb_pada) return 'retur';
  if (o.dikirim_pada || o.mp_kirim) return 'dikirim';
  if (o.siap_pada) return 'siap_kirim';
  if (o.packing_pada) return 'packing';
  if (o.ambil_pada) return 'ambil';
  if (o.mp_belum_bayar) return 'belum_bayar';
  return 'masuk';
}

module.exports = { STATUS, bacaStatusMp, hitungStatus };
