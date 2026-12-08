// Penghubung ke Desty Omni Open API (dokumen: https://api.desty.app). Hanya berisi panggilan
// internetnya; aturan kapan memanggil ada di layanan-desty.js.
//
// Yang dipakai di Versi 2 tahap 1 seluruhnya BACA SAJA, kecuali dua panggilan izin:
//   POST /api/auth/apply   mengajukan izin (mengirim data akun utama Desty)
//   POST /api/auth/token   menukar nomor pengajuan dengan kunci akses (berlaku 30 hari)
//   POST /api/order/page   daftar pesanan
//   GET  /api/order/detail rincian satu pesanan
//
// Kunci akses adalah rahasia: tidak pernah ditulis ke pesan kesalahan maupun catatan.
const ALAMAT_BAWAAN = 'https://api.desty.app';
const BATAS_TUNGGU_MS = 20000;

class GalatDesty extends Error {
  constructor(pesan, { kode = '', batasLaju = false, kunciDitolak = false } = {}) {
    super(pesan);
    // Nama dibiarkan "Error" supaya penangan kesalahan rute mengirimnya sebagai pesan biasa (400), bukan galat server.
    this.kode = kode;
    this.batasLaju = batasLaju; // Desty meminta kita memperlambat
    this.kunciDitolak = kunciDitolak; // kunci akses tidak berlaku lagi
  }
}

const alamatDasar = () => String(process.env.DESTY_URL || ALAMAT_BAWAAN).replace(/\/+$/, '');

// Kode jawaban yang berarti berhasil. Dokumen Desty hanya menyebut "0"; yang lain dijaga-jaga.
const KODE_BERHASIL = new Set(['0', '00', '200', '00000', 'success', 'ok', '']);

/**
 * Satu panggilan ke Desty. `ambil` = fungsi fetch (diganti saat pengujian).
 * Mengembalikan isi "data" dari jawabannya, atau melempar GalatDesty berbahasa awam.
 */
async function panggil(ambil, cara, jalur, { kunci = '', isi, tanya } = {}) {
  let url = alamatDasar() + jalur;
  if (tanya) url += `?${new URLSearchParams(tanya).toString()}`;
  const kepala = { Accept: 'application/json' };
  if (kunci) kepala.Authorization = `Bearer ${kunci}`;
  if (isi !== undefined) kepala['Content-Type'] = 'application/json';

  let jawab;
  try {
    jawab = await ambil(url, {
      method: cara,
      headers: kepala,
      body: isi === undefined ? undefined : JSON.stringify(isi),
      signal: AbortSignal.timeout(BATAS_TUNGGU_MS),
    });
  } catch (e) {
    throw new GalatDesty('Tidak bisa menghubungi Desty. Periksa internet server, lalu coba lagi.');
  }
  const badan = await (jawab.json()).catch(() => null);
  const kode = badan && badan.code !== undefined && badan.code !== null ? String(badan.code) : '';
  const pesanDesty = badan && badan.msg && badan.msg !== 'null' ? String(badan.msg).slice(0, 200) : '';
  const tanda = `${kode} ${pesanDesty}`.toUpperCase();

  if (jawab.status === 429 || /LIMIT_REQUEST|RATE.?LIMIT|TOO MANY/.test(tanda)) {
    throw new GalatDesty('Desty meminta aplikasi memperlambat pengambilan data. Akan dicoba lagi pada giliran berikutnya.', { kode, batasLaju: true });
  }
  if (jawab.status === 401 || jawab.status === 403 || /INVALID_TOKEN|TOKEN.*(EXPIRE|INVALID)|UNAUTHORI/.test(tanda)) {
    throw new GalatDesty('Kunci akses Desty tidak berlaku lagi. Ambil kunci baru di menu Sambungan Desty.', { kode, kunciDitolak: true });
  }
  const berhasil = jawab.ok && badan && (KODE_BERHASIL.has(kode.toLowerCase()) || (badan.data !== null && badan.data !== undefined && !/ERROR|FAIL|INVALID/.test(tanda)));
  if (!berhasil) {
    throw new GalatDesty(`Desty menolak permintaan${pesanDesty ? `: ${pesanDesty}` : ` (kode ${kode || jawab.status})`}.`, { kode });
  }
  return badan.data === undefined || badan.data === null ? {} : badan.data;
}

/** Ajukan izin sambungan. Mengembalikan nomor pengajuan (applyId). */
async function ajukanIzin(ambil, { namaPihak, emailPihak, namaAkun, emailAkun, hpAkun }) {
  const d = await panggil(ambil, 'POST', '/api/auth/apply', {
    isi: { companyName: namaPihak, companyEmail: emailPihak, username: namaAkun, email: emailAkun, mobile: hpAkun },
  });
  if (!d.applyId) throw new GalatDesty('Desty tidak memberi nomor pengajuan. Periksa lagi data akun utama Desty.');
  return String(d.applyId);
}

/** Tukar nomor pengajuan dengan kunci akses. Mengembalikan { kunci, habis } (habis = milidetik). */
async function mintaKunci(ambil, { nomorPengajuan, namaAkun, hpAkun }) {
  const d = await panggil(ambil, 'POST', '/api/auth/token', { isi: { applyId: nomorPengajuan, username: namaAkun, mobile: hpAkun } });
  if (!d.accessToken) throw new GalatDesty('Desty belum memberi kunci akses. Kemungkinan pengajuan izinnya belum disetujui.');
  let habis = Number(d.expireTime) || 0;
  if (habis && habis < 1e11) habis *= 1000; // jaga-jaga kalau Desty mengirim detik, bukan milidetik
  return { kunci: String(d.accessToken), habis };
}

/** Satu halaman daftar pesanan (paling banyak 500) yang DIBUAT di antara dua waktu (milidetik). */
async function daftarPesanan(ambil, kunci, { dari, sampai, halaman = 1 }) {
  const d = await panggil(ambil, 'POST', '/api/order/page', { kunci, isi: { startDate: dari, endDate: sampai, pageNumber: halaman, pageSize: 500 } });
  return {
    baris: Array.isArray(d.results) ? d.results : [],
    jumlahHalaman: Math.max(1, parseInt(d.totalPages, 10) || 1),
    jumlahSemua: parseInt(d.totalCount, 10) || 0,
  };
}

/** Rincian satu pesanan menurut nomor pesanan milik Desty (bukan nomor marketplace). */
async function rincianPesanan(ambil, kunci, idDesty) {
  return await panggil(ambil, 'GET', '/api/order/detail', { kunci, tanya: { orderId: idDesty } });
}

const halamanDari = (d) => ({
  baris: Array.isArray(d.results) ? d.results : [],
  jumlahHalaman: Math.max(1, parseInt(d.totalPages, 10) || 1),
  jumlahSemua: parseInt(d.totalCount, 10) || 0,
});

/** Satu halaman daftar retur yang DIBUAT di antara dua waktu (milidetik). Baca saja. */
async function daftarRetur(ambil, kunci, { dari, sampai, halaman = 1, ukuran = 100 }) {
  return halamanDari(await panggil(ambil, 'POST', '/api/return-order/page', { kunci, isi: { startDate: dari, endDate: sampai, pageNumber: halaman, pageSize: ukuran } }));
}

/** Rincian satu retur (memuat barang yang diretur) menurut nomor retur milik Desty. Baca saja. */
async function rincianRetur(ambil, kunci, idRetur) {
  return await panggil(ambil, 'GET', '/api/return-order/detail', { kunci, tanya: { returnOrderId: idRetur } });
}

/** Satu halaman daftar produk beserta semua SKU-nya. Baca saja. Desty menolak halaman yang SKU-nya terlalu banyak, jadi ukurannya kecil. */
async function daftarProduk(ambil, kunci, { halaman = 1, ukuran = 10 }) {
  return halamanDari(await panggil(ambil, 'POST', '/api/product/page', { kunci, isi: { pageNumber: halaman, pageSize: ukuran } }));
}

module.exports = { GalatDesty, ajukanIzin, mintaKunci, daftarPesanan, rincianPesanan, daftarRetur, rincianRetur, daftarProduk, alamatDasar };
