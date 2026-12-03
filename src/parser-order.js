const { bacaFile, teks, angka, tanggal, cariJudul, ambil } = require('./baca-file');

// Nama kolom di file Shopee (bahasa Indonesia) dan TikTok Shop (bahasa Inggris).
// Kolom dicari lewat NAMA-nya, bukan posisinya, karena posisi suka berubah.
const ALIAS = {
  no_pesanan: ['no. pesanan', 'no pesanan', 'nomor pesanan', 'order id', 'id pesanan'],
  status: ['status pesanan', 'order status'],
  teks_retur: ['status pembatalan/pengembalian', 'cancelation/return type', 'cancellation/return type', 'jenis pembatalan/pengembalian'],
  resi: ['no. resi', 'no resi', 'nomor resi', 'tracking id'],
  kurir: ['opsi pengiriman', 'shipping provider name', 'delivery option', 'jasa kirim'],
  waktu: ['waktu pesanan dibuat', 'created time', 'waktu dibuat'],
  produk: ['nama produk', 'product name'],
  variasi: ['nama variasi', 'variation', 'variasi'],
  sku: ['nomor referensi sku', 'seller sku', 'sku induk', 'sku penjual'],
  jumlah: ['jumlah', 'quantity', 'kuantitas'],
  harga: ['harga setelah diskon'],
  subtotal: ['sku subtotal after discount', 'subtotal sku setelah diskon'],
  qty_retur: ['returned quantity', 'sku quantity of return', 'jumlah dikembalikan'],
  pembeli: ['username (pembeli)', 'buyer username', 'nama pengguna pembeli'],
  penerima: ['nama penerima', 'recipient', 'penerima'],
  alasan: ['alasan pembatalan', 'cancel reason'],
};

const WAJIB = ['no_pesanan', 'status'];

/**
 * @returns {{marketplace: string|null, orders: object[], baris: number, dilewati: number, errors: string[]}}
 */
function bacaOrder(buffer) {
  let tabel;
  try {
    tabel = bacaFile(buffer);
  } catch (e) {
    return gagal('File tidak bisa dibuka. Pastikan ini file asli hasil download dari Shopee / TikTok (xlsx, xls, atau csv).');
  }

  let ketemu = null;
  let lembar = null;
  for (const t of tabel) {
    ketemu = cariJudul(t.baris, ALIAS, WAJIB);
    if (ketemu) { lembar = t; break; }
  }
  if (!ketemu) {
    return gagal('Kolom "No. Pesanan / Order ID" dan "Status Pesanan / Order Status" tidak ditemukan. Sepertinya ini bukan file daftar orderan.');
  }
  const { peta, judul, indeks } = ketemu;
  if (!peta.produk && !peta.variasi) {
    return gagal('Kolom nama produk / variasi tidak ditemukan di file ini.');
  }

  const marketplace = judul.some((j) => ALIAS.no_pesanan.slice(0, 3).includes(j)) ? 'shopee' : 'tiktok';

  const perOrder = new Map();
  let baris = 0;
  let dilewati = 0;

  for (let i = indeks + 1; i < lembar.baris.length; i++) {
    const b = lembar.baris[i];
    const no = teks(ambil(b, peta, 'no_pesanan'));
    if (!no) continue;
    // File TikTok punya baris kedua berisi penjelasan kolom (kalimat), bukan data.
    if (/\s/.test(no) || no.length > 40) { dilewati++; continue; }
    baris++;

    let order = perOrder.get(no);
    if (!order) {
      order = {
        no_pesanan: no, resi: '', status_mp: '', teks_retur: '', alasan_batal: '',
        pembeli: '', penerima: '', kurir: '', waktu_pesanan: '', qty_retur: 0, items: [],
      };
      perOrder.set(no, order);
    }
    // Satu order bisa beberapa baris (satu baris per barang). Data order diambil
    // dari baris mana pun yang ada isinya.
    order.resi ||= teks(ambil(b, peta, 'resi'));
    order.status_mp ||= teks(ambil(b, peta, 'status'));
    order.teks_retur ||= teks(ambil(b, peta, 'teks_retur'));
    order.alasan_batal ||= teks(ambil(b, peta, 'alasan'));
    order.pembeli ||= teks(ambil(b, peta, 'pembeli'));
    order.penerima ||= teks(ambil(b, peta, 'penerima'));
    order.kurir ||= teks(ambil(b, peta, 'kurir'));
    order.waktu_pesanan ||= tanggal(ambil(b, peta, 'waktu'));
    order.qty_retur += Math.max(0, Math.round(angka(ambil(b, peta, 'qty_retur'))));

    let jumlah = Math.round(angka(ambil(b, peta, 'jumlah')));
    if (jumlah <= 0) jumlah = 1;
    let harga = angka(ambil(b, peta, 'harga'));
    if (!peta.harga && peta.subtotal) harga = angka(ambil(b, peta, 'subtotal')) / jumlah;

    order.items.push({
      nama_produk: teks(ambil(b, peta, 'produk')),
      variasi: teks(ambil(b, peta, 'variasi')),
      sku: teks(ambil(b, peta, 'sku')),
      jumlah,
      harga: Math.round(harga),
    });
  }

  const orders = [...perOrder.values()];
  if (!orders.length) return { ...gagal('File terbaca, tetapi tidak ada baris orderan di dalamnya.'), marketplace };
  return { marketplace, orders, baris, dilewati, errors: [] };
}

function gagal(pesan) {
  return { marketplace: null, orders: [], baris: 0, dilewati: 0, errors: [pesan] };
}

module.exports = { bacaOrder };
