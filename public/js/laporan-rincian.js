// Rincian buka-tutup Laporan Penjualan Offline: Penjualan per Pelanggan (pelanggan -> nota -> barang) dan
// per Kasir & Shift (nota -> barang). Data dari `l.nota` (server); layar, PDF, dan gambar memakai fungsi yang sama.

/** Tab yang barisnya bisa dibuka. */
const BUKA_RINCI = { 'pos-pelanggan': 'pelanggan', kasir: 'nota' };

/** Kunci buka-tutup satu baris induk: 'p<kunci pelanggan>' atau 'n<id nota>'. */
const kunciInduk = (l, b) => (l.jenis === 'kasir' ? `n${b.id}` : `p${b.kunci}`);

/** Baris induk punya rincian? (nota batal di Kasir & Shift tidak punya). */
const punyaRincian = (l, b) => !!(l.nota && (l.jenis === 'kasir' ? l.nota.some((n) => n.id === b.id) : l.nota.some((n) => n.kunci === b.kunci)));

/** Tombol ▸ / ▾ untuk membuka / menutup satu rincian. */
const tombolBuka = (kunci, buka) => `<button type="button" class="buka-rinci" data-buka="${esc(kunci)}" aria-expanded="${buka}" aria-label="${buka ? 'Tutup' : 'Buka'} rincian">${buka ? '▾' : '▸'}</button>`;

/** Semua kunci yang bisa dibuka di laporan ini (untuk "Buka Semua"). */
function semuaKunciRincian(l) {
  if (!l.nota || !BUKA_RINCI[l.jenis]) return [];
  const nota = l.nota.map((n) => `n${n.id}`);
  return l.jenis === 'kasir' ? nota : [...new Set(l.nota.map((n) => `p${n.kunci}`)), ...nota];
}

/** Barang satu nota, satu baris per barang; HPP dan laba hanya bila server mengirimnya. */
function tabelBarangNota(barang) {
  const hpp = barang.some((b) => b.hpp !== undefined);
  return `<table class="tabel-anak"><tr><th>Nama Barang</th><th class="kanan">Qty</th><th class="kanan">Harga Satuan</th><th class="kanan">Subtotal</th>${hpp ? '<th class="kanan">HPP</th><th class="kanan">Laba Kotor</th>' : ''}</tr>
    ${barang.map((b) => `<tr class="baris-barang"><td>${esc(b.nama)}</td><td class="kanan">${Number(b.qty).toLocaleString('id-ID')}</td><td class="kanan">${rp(b.harga)}</td><td class="kanan">${rp(b.subtotal)}</td>${hpp ? `<td class="kanan">${rp(b.hpp)}</td><td class="kanan">${rp(b.laba)}</td>` : ''}</tr>`).join('')}</table>`;
}

/**
 * Baris anak di bawah satu baris rincian (kosong bila tertutup / tidak ada rincian).
 * `cetak` = semua terbuka tanpa tombol (PDF / gambar); `terbuka` = Set kunci yang dibuka di layar.
 */
function htmlAnakBaris(l, b, { cetak = false, terbuka = new Set(), kolom = 1 } = {}) {
  const buka = (k) => cetak || terbuka.has(k);
  if (!BUKA_RINCI[l.jenis] || !l.nota || !buka(kunciInduk(l, b))) return '';
  const bungkus = (isi) => `<tr class="baris-anak"><td colspan="${kolom}">${isi}</td></tr>`;
  if (l.jenis === 'kasir') {
    const n = l.nota.find((x) => x.id === b.id);
    return n ? bungkus(tabelBarangNota(n.barang)) : '';
  }
  const nota = l.nota.filter((n) => n.kunci === b.kunci);
  if (!nota.length) return '';
  return bungkus(`<table class="tabel-anak"><tr><th>No. Dokumen</th><th>Waktu</th><th>Kasir · Bayar</th><th class="kanan">Total</th></tr>
    ${nota.map((n) => `<tr class="baris-nota"><td>${cetak ? '' : tombolBuka(`n${n.id}`, buka(`n${n.id}`))} ${esc(n.nomor)}</td><td>${esc(n.waktu)}</td><td>${esc(n.kasir || '-')} · ${esc(n.bayar)}</td><td class="kanan">${rp(n.total)}</td></tr>
      ${buka(`n${n.id}`) ? `<tr class="baris-anak"><td colspan="4">${tabelBarangNota(n.barang)}</td></tr>` : ''}`).join('')}</table>`);
}
