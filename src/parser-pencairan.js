const { bacaFile, teks, angka, tanggal, cariJudul, ambil, rapikanJudul } = require('./baca-file');

// File pencairan yang dikenali:
// - Shopee "Laporan Transaksi Saldo"  : No. Pesanan + Jumlah
// - Shopee "Penghasilan Saya" (Income): No. Pesanan + Total Penghasilan
// - TikTok "Settlement / Penyelesaian": Order/adjustment ID + Total settlement amount
const ALIAS = {
  no_pesanan: ['related order id', 'no. pesanan', 'no pesanan', 'nomor pesanan', 'order/adjustment id', 'order id', 'id pesanan', 'id pesanan/penyesuaian'],
  jumlah: ['jumlah', 'total penghasilan', 'total settlement amount', 'jumlah dana dilepaskan', 'settlement amount', 'total pencairan', 'jumlah penyelesaian total'],
  tanggal: ['tanggal transaksi', 'tanggal dana dilepaskan', 'waktu dana dilepaskan', 'order settled time', 'settled time', 'waktu penyelesaian', 'tanggal'],
};

const TANDA_FILE_ORDER = ['status pesanan', 'order status'];

/**
 * @returns {{marketplace: string|null, cair: {no_pesanan: string, jumlah: number, tanggal: string}[], baris: number, errors: string[]}}
 */
function bacaPencairan(buffer) {
  let tabel;
  try {
    tabel = bacaFile(buffer);
  } catch (e) {
    return gagal('File tidak bisa dibuka. Pastikan ini file asli hasil download dari Shopee / TikTok (xlsx, xls, atau csv).');
  }

  let ketemu = null;
  let lembar = null;
  for (const t of tabel) {
    ketemu = cariJudul(t.baris, ALIAS, ['no_pesanan', 'jumlah']);
    if (ketemu) { lembar = t; break; }
  }
  if (!ketemu) {
    return gagal('Kolom nomor pesanan dan jumlah uang tidak ditemukan. Pastikan ini file laporan pencairan / saldo dari marketplace.');
  }
  // Pengaman: file daftar orderan Shopee juga punya kolom "Jumlah" (jumlah barang).
  // Kalau salah upload ke menu ini, order bisa keliru dianggap sudah cair.
  if (ketemu.judul.some((j) => TANDA_FILE_ORDER.includes(j))) {
    return gagal('Ini sepertinya file daftar ORDERAN, bukan file pencairan. Upload file ini di menu "Upload Order".');
  }

  const marketplace = ketemu.judul.some((j) => rapikanJudul(j).includes('pesanan')) ? 'shopee' : 'tiktok';
  const { peta, indeks } = ketemu;

  // Dijumlah per nomor pesanan: kalau ada baris potongan/koreksi (bernilai minus)
  // untuk order yang sama, hasilnya otomatis jadi uang bersih yang benar-benar cair.
  const perOrder = new Map();
  let baris = 0;
  for (let i = indeks + 1; i < lembar.baris.length; i++) {
    const b = lembar.baris[i];
    const no = teks(ambil(b, peta, 'no_pesanan'));
    if (!no || no === '-' || /\s/.test(no) || no.length > 40) continue;
    baris++;
    const lama = perOrder.get(no) || { no_pesanan: no, jumlah: 0, tanggal: '' };
    lama.jumlah += angka(ambil(b, peta, 'jumlah'));
    const tgl = tanggal(ambil(b, peta, 'tanggal'));
    if (tgl > lama.tanggal) lama.tanggal = tgl;
    perOrder.set(no, lama);
  }

  const cair = [...perOrder.values()];
  if (!cair.length) return { ...gagal('File terbaca, tetapi tidak ada baris pencairan per pesanan di dalamnya.'), marketplace };
  return { marketplace, cair, baris, errors: [] };
}

function gagal(pesan) {
  return { marketplace: null, cair: [], baris: 0, errors: [pesan] };
}

module.exports = { bacaPencairan };
