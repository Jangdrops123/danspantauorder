// Grafik kecil yang digambar langsung sebagai SVG (tanpa pustaka tambahan, supaya ringan).
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

/** Garis melengkung halus melewati titik-titik [x, y]. */
function jalurHalus(titik) {
  let d = `M${titik[0][0]},${titik[0][1]}`;
  for (let i = 1; i < titik.length; i++) {
    const [x0, y0] = titik[i - 1];
    const [x1, y1] = titik[i];
    const tengah = (x0 + x1) / 2;
    d += ` C${tengah},${y0} ${tengah},${y1} ${x1},${y1}`;
  }
  return d;
}

/**
 * Grafik garis orderan per hari. `harian` = [{tanggal, shopee, tiktok}], urut dari yang paling lama.
 */
function grafikOrderan(harian) {
  const L = 600; const T = 180; const dasar = 170; const tinggi = 145;
  const total = harian.reduce((s, h) => s + h.shopee + h.tiktok, 0);
  if (!total) return '<p class="redup" style="padding:40px 0;text-align:center">Belum ada orderan dalam 7 hari terakhir.</p>';
  const maks = Math.max(1, ...harian.map((h) => Math.max(h.shopee, h.tiktok)));
  const langkah = L / (harian.length - 1);
  const titik = (kunci) => harian.map((h, i) => [Math.round(i * langkah), Math.round(dasar - (h[kunci] / maks) * tinggi)]);
  const seri = [['shopee', '#ffb86b', 'gs'], ['tiktok', '#22d3ee', 'gt']];
  const akhir = harian.length - 1;

  return `<svg class="grafik" role="img" viewBox="0 0 ${L} ${T + 30}"
      aria-label="Grafik orderan 7 hari terakhir. Shopee: ${harian.map((h) => h.shopee).join(', ')}. TikTok: ${harian.map((h) => h.tiktok).join(', ')}.">
    <defs>${seri.map(([, warna, id]) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${warna}" stop-opacity="0.34"/><stop offset="1" stop-color="${warna}" stop-opacity="0"/></linearGradient>`).join('')}</defs>
    <g stroke="rgba(255,255,255,0.08)" stroke-width="1"><path d="M0 25H${L}M0 73H${L}M0 121H${L}M0 ${dasar}H${L}"/></g>
    <text x="0" y="20" fill="#8f9bc0" font-size="11">${maks}</text>
    ${seri.map(([kunci, warna, id]) => {
    const t = titik(kunci);
    const garis = jalurHalus(t);
    return `<path d="${garis} L${L},${dasar} L0,${dasar} Z" fill="url(#${id})"/>
      <path d="${garis}" fill="none" stroke="${warna}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="${t[akhir][0] - 3}" cy="${t[akhir][1]}" r="5" fill="#070b16" stroke="${warna}" stroke-width="3"/>`;
  }).join('')}
    <g fill="#a3aed0" font-size="12">${harian.map((h, i) => {
    const x = Math.round(i * langkah);
    const jangkar = i === 0 ? 'start' : i === akhir ? 'end' : 'middle';
    return `<text x="${x}" y="${T + 24}" text-anchor="${jangkar}">${HARI[new Date(`${h.tanggal}T00:00:00`).getDay()]} ${Number(h.tanggal.slice(8))}</text>`;
  }).join('')}</g>
  </svg>`;
}

/** Garis kecil tanpa sumbu untuk kartu angka. */
function garisKecil(nilai, warna) {
  if (!nilai.some((n) => n > 0)) return '';
  const maks = Math.max(1, ...nilai);
  const langkah = 96 / (nilai.length - 1);
  const titik = nilai.map((n, i) => `${Math.round(i * langkah)},${Math.round(32 - (n / maks) * 28)}`).join(' ');
  return `<svg aria-hidden="true" width="96" height="36" viewBox="0 0 96 36" fill="none"><polyline points="${titik}" stroke="${warna}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

// Ikon garis untuk kartu angka di Beranda.
const IKON = {
  tas: '<path d="M4 7h16l-1.5 11a2 2 0 0 1-2 1.7h-9a2 2 0 0 1-2-1.7L4 7Z"/><path d="M8 7a4 4 0 0 1 8 0"/>',
  truk: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  uang: '<rect x="3" y="6" width="18" height="13" rx="3"/><circle cx="12" cy="12.5" r="2.5"/>',
  retur: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
};
function ikon(nama) {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IKON[nama] || ''}</svg>`;
}
