// Foto produk di samping kode barang, di semua halaman. Daftar barang yang punya foto diambil sekali
// saat aplikasi dibuka (dan lagi setelah foto diganti), supaya tiap halaman bisa menampilkannya tanpa menunggu.
let PETA_FOTO = {};

/** Ambil ulang daftar foto. Tidak pernah gagal: kalau tidak bisa diambil, halaman tetap jalan tanpa foto. */
async function muatPetaFoto() {
  try { PETA_FOTO = await api('/stok/foto-peta'); } catch (e) { PETA_FOTO = {}; }
}

const kunciKode = (kode) => String(kode || '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Gambar kecil satu barang (kosong kalau barang itu tidak punya foto). Klik untuk ukuran penuh. */
function fotoKode(kode, kelas = 'foto-kecil') {
  const f = PETA_FOTO[kunciKode(kode)];
  if (!f) return '';
  const url = `/api/stok/barang/${f[0]}/foto?v=${encodeURIComponent(f[1])}`;
  return `<a class="tautan-foto" href="${url}" target="_blank" rel="noopener"><img class="${kelas}" src="${url}" alt="Foto ${esc(kode)}" loading="lazy" width="44" height="44"></a>`;
}

/** Kode barang tebal dengan fotonya di depan (untuk sel tabel). */
function kodeBerfoto(kode) {
  const foto = fotoKode(kode);
  return foto ? `<span class="kode-foto">${foto}<b>${esc(kode)}</b></span>` : `<b>${esc(kode)}</b>`;
}

/** Foto untuk SKU pesanan. SKU gabungan ("A + B") menampilkan foto tiap barangnya. */
function fotoSku(sku) {
  return String(sku || '').split('+').map((k) => fotoKode(k, 'foto-sedang')).join('');
}
