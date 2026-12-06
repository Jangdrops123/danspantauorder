// Penomoran dokumen: format nomor untuk Pengajuan Pembelian, PO, Barang Masuk, dan Faktur.
// Aturannya diatur di menu Admin > Penomoran Dokumen dan dipakai setiap kali dokumen baru dibuat.
//
// Kode yang bisa dipakai di dalam format:
//   {NOMOR}  nomor urut (wajib ada)        {TAHUN} 2026     {TH} 26
//   {BULAN}  11                            {ROMAWI} XI
const { simpanPengaturan, nilaiPengaturan, denganKunciPengaturan } = require('./db');
const { hariIni } = require('./waktu');

const JENIS = {
  pengajuan: { nama: 'Pengajuan Pembelian', format: 'PP/{TAHUN}/{BULAN}/{NOMOR}' },
  po: { nama: 'Purchase Order (PO)', format: 'PO/{TAHUN}/{BULAN}/{NOMOR}' },
  penerimaan: { nama: 'Barang Masuk', format: 'BM/{TAHUN}/{BULAN}/{NOMOR}' },
  opname: { nama: 'Stok Opname', format: 'SO/{TAHUN}/{BULAN}/{NOMOR}' },
  rijek: { nama: 'Barang Rijek', format: 'RJ/{TAHUN}/{BULAN}/{NOMOR}' },
  tagihan: { nama: 'Tagihan Pemasok', format: 'TG/{TAHUN}/{BULAN}/{NOMOR}' },
  retur_beli: { nama: 'Retur ke Pemasok', format: 'RB/{TAHUN}/{BULAN}/{NOMOR}' },
  transfer: { nama: 'Transfer Stok', format: 'TS/{TAHUN}/{BULAN}/{NOMOR}' },
  pengeluaran: { nama: 'Pengeluaran / Biaya', format: 'BY/{TAHUN}/{BULAN}/{NOMOR}' },
  hutang: { nama: 'Hutang', format: 'HT/{TAHUN}/{BULAN}/{NOMOR}' },
  piutang: { nama: 'Piutang', format: 'PT/{TAHUN}/{BULAN}/{NOMOR}' },
  jurnal: { nama: 'Jurnal Umum', format: 'JU/{TAHUN}/{BULAN}/{NOMOR}' },
  faktur: { nama: 'Faktur / Invoice', format: 'INV/{TAHUN}/{BULAN}/{NOMOR}' },
  kasir: { nama: 'Penjualan Kasir', format: 'KS/{TAHUN}/{BULAN}/{NOMOR}' },
};
const RESET = { bulan: 'setiap bulan', tahun: 'setiap tahun', tidak: 'tidak pernah' };
const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const BAWAAN = { digit: 4, reset: 'bulan' };

function periksa({ format, digit, reset }) {
  const f = String(format || '').trim();
  if (!f.includes('{NOMOR}')) throw new Error('Format harus memuat {NOMOR}.');
  if (f.length > 40 || !/^[A-Za-z0-9/._\-{} ]+$/.test(f)) throw new Error('Format hanya boleh huruf, angka, / . - _ dan kode dalam kurung kurawal (maksimal 40 karakter).');
  const asing = (f.match(/\{[^}]*\}/g) || []).filter((k) => !['{NOMOR}', '{TAHUN}', '{TH}', '{BULAN}', '{ROMAWI}'].includes(k));
  if (asing.length) throw new Error(`Kode tidak dikenal: ${asing.join(' ')}`);
  const d = parseInt(digit, 10);
  if (!(d >= 1 && d <= 8)) throw new Error('Jumlah angka nomor urut harus 1 sampai 8.');
  if (!RESET[reset]) throw new Error('Pilihan "mulai lagi dari 1" tidak dikenal.');
  return { format: f, digit: d, reset };
}

async function ambilAturan(db) {
  let tersimpan = {};
  try { tersimpan = JSON.parse(await nilaiPengaturan(db, 'nomor_aturan') || '{}') || {}; } catch (e) { tersimpan = {}; }
  const hasil = {};
  for (const [kunci, j] of Object.entries(JENIS)) {
    let aturan = { format: j.format, ...BAWAAN };
    try { if (tersimpan[kunci]) aturan = periksa(tersimpan[kunci]); } catch (e) { /* aturan rusak -> pakai bawaan */ }
    hasil[kunci] = { nama: j.nama, ...aturan };
  }
  return hasil;
}

async function simpanAturan(db, jenis, isian) {
  if (!JENIS[jenis]) throw new Error('Jenis dokumen tidak dikenal.');
  const bersih = periksa(isian);
  return denganKunciPengaturan(db, 'nomor_aturan', async () => {
    const semua = await ambilAturan(db); // dibaca di bawah kunci: jenis lain yang baru disimpan pengguna lain tidak tertimpa
    const simpan = {};
    for (const k of Object.keys(JENIS)) {
      const a = k === jenis ? bersih : semua[k];
      simpan[k] = { format: a.format, digit: a.digit, reset: a.reset };
    }
    await simpanPengaturan(db, 'nomor_aturan', JSON.stringify(simpan));
    return await ambilAturan(db);
  });
}

/** Periode penghitung: nomor urut mulai lagi dari 1 saat periodenya berganti. */
function periodeUntuk(reset, tanggal) {
  if (reset === 'bulan') return tanggal.slice(0, 7);
  if (reset === 'tahun') return tanggal.slice(0, 4);
  return 'semua';
}

function bentuk(aturan, nomor, tanggal) {
  const bulan = parseInt(tanggal.slice(5, 7), 10);
  return aturan.format
    .replace(/\{NOMOR\}/g, String(nomor).padStart(aturan.digit, '0'))
    .replace(/\{TAHUN\}/g, tanggal.slice(0, 4))
    .replace(/\{TH\}/g, tanggal.slice(2, 4))
    .replace(/\{BULAN\}/g, tanggal.slice(5, 7))
    .replace(/\{ROMAWI\}/g, ROMAWI[bulan - 1] || '');
}

async function terakhir(db, jenis, periode) {
  const r = await db.prepare('SELECT terakhir FROM nomor_dokumen WHERE jenis = ? AND periode = ?').get(jenis, periode);
  return r ? r.terakhir : 0;
}

/** Contoh nomor berikutnya, TANPA memakainya (untuk pratinjau di layar). */
async function contohNomor(db, jenis, tanggal = hariIni()) {
  const aturan = (await ambilAturan(db))[jenis];
  if (!aturan) throw new Error('Jenis dokumen tidak dikenal.');
  return bentuk(aturan, await terakhir(db, jenis, periodeUntuk(aturan.reset, tanggal)) + 1, tanggal);
}

/**
 * Ambil nomor berikutnya dan catat sebagai terpakai. Dipanggil saat dokumen benar-benar dibuat.
 * Satu pernyataan atomik: baris penghitung terkunci sampai transaksi pemanggil selesai, jadi dua pemanggil
 * serentak tidak pernah mendapat nomor yang sama. Opsi `{ dalamTransaksi }` masih diterima, tidak lagi diperlukan.
 */
async function nomorBerikut(db, jenis, tanggal = hariIni()) {
  const aturan = (await ambilAturan(db))[jenis];
  if (!aturan) throw new Error('Jenis dokumen tidak dikenal.');
  const periode = periodeUntuk(aturan.reset, tanggal);
  const { terakhir: nomor } = await db.prepare(`INSERT INTO nomor_dokumen (jenis, periode, terakhir) VALUES (?, ?, 1)
    ON CONFLICT (jenis, periode) DO UPDATE SET terakhir = nomor_dokumen.terakhir + 1 RETURNING terakhir`).get(jenis, periode);
  return bentuk(aturan, nomor, tanggal);
}

module.exports = { JENIS, RESET, ambilAturan, simpanAturan, contohNomor, nomorBerikut, periksa, bentuk };
