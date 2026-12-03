// Kelompokkan tulisan jasa kirim dari marketplace menjadi nama kurir yang datang menjemput.
// Contoh: "Reguler (Cashless)-SPX Standard" dan "Hemat Kargo-SPX Hemat" sama-sama dijemput kurir SPX.
const POLA = [
  [/spx|shopee\s*express/i, 'SPX'],
  [/j\s*&\s*t|jnt/i, 'J&T'],
  [/jne/i, 'JNE'],
  [/sicepat/i, 'SiCepat'],
  [/anteraja/i, 'AnterAja'],
  [/ninja/i, 'Ninja'],
  [/id\s*express|idexpress/i, 'ID Express'],
  [/lion/i, 'Lion Parcel'],
  [/gosend|gojek/i, 'GoSend'],
  [/grab/i, 'Grab'],
  [/pos\s*indonesia|\bpos\b/i, 'Pos Indonesia'],
];

// Kalau jasa kirimnya tidak menyebut nama kurir (TikTok: "Hemat", "Pengiriman standar"),
// tebak dari awalan nomor resi.
const AWALAN_RESI = [
  [/^SPX/i, 'SPX'],
  [/^(JY|JX|JP|JD|JT|JO)\d/i, 'J&T'],
  [/^(CM|TLJ|JNE)/i, 'JNE'],
  [/^(00|SICEPAT)\d{8}/i, 'SiCepat'],
  [/^IDE|^IDS/i, 'ID Express'],
  [/^NLID|^NV/i, 'Ninja'],
];

function kelompokKurir(kurir, resi) {
  const k = String(kurir || '');
  for (const [pola, nama] of POLA) if (pola.test(k)) return nama;
  const r = String(resi || '');
  for (const [pola, nama] of AWALAN_RESI) if (pola.test(r)) return nama;
  return 'Lainnya';
}

module.exports = { kelompokKurir };
