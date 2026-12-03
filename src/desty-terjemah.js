// Menerjemahkan satu pesanan dari Desty (jawaban "Get Order Detail") ke bentuk yang dipakai
// aplikasi ini, yaitu bentuk yang sama dengan hasil baca file orderan (lihat parser-order.js).
// File ini murni hitungan: tidak menyentuh database dan tidak memanggil internet.
const SELISIH_WIB = 7 * 60 * 60 * 1000;

// Nama kanal di Desty -> kunci kanal di aplikasi ini (src/marketplace.js).
const KANAL = {
  shopee: 'shopee', tiktok: 'tiktok', lazada: 'lazada', tokopedia: 'tokopedia',
  blibli: 'blibli', zalora: 'zalora', destystore: 'lainnya', destypos: 'offline',
};

// Status Desty, diurutkan dari yang paling awal. Tulisan kanannya sengaja memakai kata-kata
// yang sudah dikenali bacaStatusMp (src/status.js), supaya aturan status tetap satu sumber.
const URUTAN = ['Unpaid', 'New_Orders', 'Ready_To_Ship', 'Shipping', 'Completed'];
const TULISAN = {
  Unpaid: 'Belum Bayar', New_Orders: 'Perlu Dikirim', Ready_To_Ship: 'Siap Dikirim',
  Shipping: 'Dalam Pengiriman', Completed: 'Selesai', Cancellations: 'Batal', Returns: 'Pengembalian',
};

const teks = (v, maks = 200) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, maks));
const angka = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function kanalDari(platformName) {
  return KANAL[teks(platformName).toLowerCase()] || 'lainnya';
}

/** Waktu Desty (milidetik sejak 1970) -> teks "YYYY-MM-DD HH:mm:ss" WIB. Kosong kalau tidak sah. */
function waktuDari(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  return new Date(n + SELISIH_WIB).toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Satu pesanan bisa memuat beberapa status (Lazada dan TikTok memberi status per barang).
 * Aturannya: batal hanya kalau SEMUA barangnya batal; kalau ada yang diretur, pesanan ditandai
 * retur; sisanya diambil status yang paling awal (pesanan belum beres selama ada barang tertinggal).
 */
function ringkasStatus(daftar) {
  const s = [...new Set((Array.isArray(daftar) ? daftar : [daftar]).map((x) => teks(x)).filter(Boolean))];
  if (!s.length) return { status_mp: '', teks_retur: '', asli: '' };
  const asli = s.join(', ');
  if (s.every((x) => x === 'Cancellations')) return { status_mp: TULISAN.Cancellations, teks_retur: '', asli };
  const retur = s.includes('Returns');
  const jalan = s.filter((x) => URUTAN.includes(x)).sort((a, b) => URUTAN.indexOf(a) - URUTAN.indexOf(b));
  // Status yang belum dikenal ditulis apa adanya; bacaStatusMp akan menganggapnya pesanan masuk biasa.
  const utama = jalan.length ? TULISAN[jalan[0]] : (retur ? TULISAN.Completed : s.find((x) => x !== 'Cancellations') || '');
  return { status_mp: utama, teks_retur: retur ? TULISAN.Returns : '', asli };
}

/**
 * Desty tidak konsisten mengisi harga barang: kadang harga PER BUAH, kadang harga SEBARIS (sudah dikali
 * jumlah). Contoh resmi mereka memuat dua-duanya. Aplikasi ini menyimpan harga per buah, jadi dicocokkan
 * dengan subtotal pesanan: kalau jumlah harga apa adanya sama dengan subtotal, berarti itu harga sebaris
 * dan harus dibagi jumlahnya. Kalau tidak bisa dipastikan, dibiarkan sebagai harga per buah.
 */
function hargaPerBuah(items, subTotal) {
  if (!(subTotal > 0) || !items.some((it) => it.jumlah > 1)) return;
  const perBuah = items.reduce((s, it) => s + it.harga * it.jumlah, 0);
  const sebaris = items.reduce((s, it) => s + it.harga, 0);
  const dekat = (x) => Math.abs(x - subTotal) <= Math.max(2, items.length); // selisih pembulatan rupiah
  if (dekat(sebaris) && !dekat(perBuah)) for (const it of items) if (it.jumlah > 0) it.harga /= it.jumlah;
}

/** true kalau pesanan ini dikirim sendiri oleh marketplace (bukan dari gudang kita). */
function diurusMarketplace(d) {
  return teks(d && d.orderType) === 'MARKETPLACE_HANDLE_ORDER';
}

/**
 * @param {object} d  isi "data" dari jawaban Get Order Detail
 * @returns {{idDesty:string, marketplace:string, tokoId:string, tokoNama:string, diubah:number, order:object}|null}
 *          null kalau datanya tidak punya nomor pesanan.
 */
function terjemahkanPesanan(d) {
  if (!d || typeof d !== 'object') return null;
  // Pesanan "Booking" Shopee (barang dikirim lebih dulu, nomor pesanannya menyusul) belum punya orderSn:
  // dicatat dengan nomor booking-nya dan ditandai, supaya gudang tetap bisa memproses resinya.
  const noAsli = teks(d.orderSn, 80);
  const noPesanan = noAsli || teks(d.bookingSn, 80);
  if (!noPesanan) return null;
  const booking = !noAsli;
  const barang = Array.isArray(d.itemList) ? d.itemList : [];
  const kirim = barang.map((b) => (b && b.shippingDetail) || {});
  const pertama = (ambil) => { for (const k of kirim) { const v = teks(ambil(k)); if (v) return v; } return ''; };
  // Status per barang dipakai kalau ada; kalau tidak, status pesanan.
  const statusBarang = barang.map((b) => teks(b && b.orderStatus)).filter(Boolean);
  const st = ringkasStatus(statusBarang.length ? statusBarang : d.orderStatusList);
  const resiSemua = [...new Set(kirim.map((k) => teks(k.trackingNumber, 60)).filter(Boolean))];

  const items = barang.map((b) => ({
    nama_produk: teks(b.itemName, 300),
    variasi: '', // Desty tidak memisahkan nama variasi; biasanya sudah ikut di nama produk.
    // SKU marketplace didahulukan supaya sama dengan SKU di file orderan (kunci pencocokan stok).
    sku: teks(b.itemExternalCode, 80) || teks(b.itemCode, 80),
    jumlah: Math.max(0, Math.round(angka(b.quantity))),
    harga: angka(b.sellPrice) || angka(b.price) || angka(b.originalPrice),
  })).filter((it) => it.nama_produk || it.sku);
  hargaPerBuah(items, angka(d.subTotal));

  return {
    idDesty: teks(d.orderId, 80),
    marketplace: kanalDari(d.platformName),
    tokoId: teks(d.storeId, 80),
    tokoNama: teks(d.storeName, 80),
    diubah: angka(d.orderUpdateTime),
    resiLain: resiSemua.slice(1),
    order: {
      no_pesanan: noPesanan,
      booking,
      resi: resiSemua[0] || '',
      status_mp: st.status_mp,
      teks_retur: st.teks_retur,
      qty_retur: barang.reduce((s, b) => s + Math.max(0, angka(b && b.returnQuantity)), 0),
      alasan_batal: teks(d.cancelReason, 300),
      pembeli: teks(d.customerInfo && d.customerInfo.name, 120),
      penerima: pertama((k) => k.shippingFullName).slice(0, 120),
      kurir: pertama((k) => k.courier) || pertama((k) => k.shipper),
      waktu_pesanan: waktuDari(d.orderCreateTime),
      items,
    },
  };
}

module.exports = { terjemahkanPesanan, ringkasStatus, kanalDari, waktuDari, diurusMarketplace, TULISAN };
