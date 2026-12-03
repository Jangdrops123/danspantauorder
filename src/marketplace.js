// Daftar kanal penjualan. Tambah kanal baru di sini DAN di DAFTAR_MP (public/js/inti.js),
// lalu beri warna lencananya di public/gaya.css (.mp-<kunci>).
//
// bisaFile = aplikasi sudah bisa membaca file orderan dari kanal itu. Kanal lain baru bisa
// didaftarkan sebagai toko; pembaca filenya dibuat setelah ada contoh file aslinya.
const DAFTAR_MP = [
  { kunci: 'shopee', nama: 'Shopee', bisaFile: true },
  { kunci: 'tiktok', nama: 'TikTok', bisaFile: true },
  { kunci: 'tokopedia', nama: 'Tokopedia', bisaFile: false },
  { kunci: 'lazada', nama: 'Lazada', bisaFile: false },
  { kunci: 'blibli', nama: 'Blibli', bisaFile: false },
  { kunci: 'zalora', nama: 'Zalora', bisaFile: false },
  { kunci: 'bukalapak', nama: 'Bukalapak', bisaFile: false },
  { kunci: 'offline', nama: 'Toko Offline', bisaFile: false },
  { kunci: 'lainnya', nama: 'Lainnya', bisaFile: false },
];

const MARKETPLACE = DAFTAR_MP.map((m) => m.kunci);
const NAMA_MP = Object.fromEntries(DAFTAR_MP.map((m) => [m.kunci, m.nama]));
const namaMp = (kunci) => NAMA_MP[kunci] || kunci;

module.exports = { DAFTAR_MP, MARKETPLACE, NAMA_MP, namaMp };
