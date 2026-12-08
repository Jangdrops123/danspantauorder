const zlib = require('node:zlib');
const XLSX = require('xlsx');

const BARIS_MAKS = 100000; // baris yang dibaca per sheet
const ISI_MAKS = 80 * 1024 * 1024; // ukuran isi .xlsx sesudah dibuka (file aslinya dimampatkan)

/**
 * File .xlsx adalah arsip zip. File kecil bisa mengembang sangat besar saat dibuka ("bom zip") dan
 * menghabiskan memori server. Jadi isinya dibuka dulu satu per satu dengan batas ukuran; yang
 * melampaui batas atau susunannya tidak wajar ditolak sebelum sampai ke pembaca Excel.
 */
async function periksaZip(buffer) {
  const tolak = async () => { throw new Error('File Excel terlalu besar atau tidak bisa dibaca. Pecah menjadi beberapa file yang lebih kecil.'); };
  let akhir = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { akhir = i; break; }
  }
  if (akhir < 0) await tolak();
  const jumlah = buffer.readUInt16LE(akhir + 10);
  let pos = buffer.readUInt32LE(akhir + 16);
  if (jumlah === 0xffff || pos === 0xffffffff || jumlah > 5000) await tolak();
  let sisa = ISI_MAKS;
  for (let n = 0; n < jumlah; n++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) await tolak();
    const cara = buffer.readUInt16LE(pos + 10);
    const mampat = buffer.readUInt32LE(pos + 20);
    const lokal = buffer.readUInt32LE(pos + 42);
    if (mampat === 0xffffffff || lokal + 30 > buffer.length || buffer.readUInt32LE(lokal) !== 0x04034b50) await tolak();
    const mulai = lokal + 30 + buffer.readUInt16LE(lokal + 26) + buffer.readUInt16LE(lokal + 28);
    if (mulai + mampat > buffer.length) await tolak();
    if (cara === 0) sisa -= mampat;
    else if (cara === 8) {
      try { sisa -= zlib.inflateRawSync(buffer.subarray(mulai, mulai + mampat), { maxOutputLength: Math.max(1, sisa) }).length; } catch (e) { await tolak(); }
    } else await tolak();
    if (sisa < 0) await tolak();
    pos += 46 + buffer.readUInt16LE(pos + 28) + buffer.readUInt16LE(pos + 30) + buffer.readUInt16LE(pos + 32);
  }
}

/**
 * Baca file hasil download marketplace (.xlsx, .xls, .csv) menjadi daftar tabel
 * (satu tabel per sheet). Setiap tabel = daftar baris, setiap baris = daftar sel.
 */
function bacaFile(buffer) {
  if (!buffer || buffer.length === 0) return [];

  const excel = (buffer[0] === 0x50 && buffer[1] === 0x4b) // .xlsx (zip)
    || (buffer[0] === 0xd0 && buffer[1] === 0xcf); // .xls lama

  let buku;
  if (excel) {
    if (buffer[0] === 0x50) periksaZip(buffer);
    buku = XLSX.read(buffer, { type: 'buffer', cellDates: true, sheetRows: BARIS_MAKS });
  } else {
    // CSV: dibaca sebagai teks apa adanya, supaya nomor pesanan yang panjang
    // (18 angka) tidak rusak karena dianggap angka.
    let teks = buffer.toString('utf8');
    if (teks.charCodeAt(0) === 0xfeff) teks = teks.slice(1);
    buku = XLSX.read(teks, { type: 'string', raw: true, sheetRows: BARIS_MAKS });
  }

  return buku.SheetNames.map((nama) => ({
    nama,
    baris: XLSX.utils.sheet_to_json(buku.Sheets[nama], { header: 1, raw: true, defval: '', blankrows: false }),
  }));
}

/** Samakan penulisan judul kolom supaya beda spasi / huruf besar tidak jadi masalah. */
function rapikanJudul(nilai) {
  return String(nilai ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .trim()
    .toLowerCase();
}

function teks(nilai) {
  if (nilai === null || nilai === undefined) return '';
  if (nilai instanceof Date) return tanggal(nilai);
  return String(nilai).trim();
}

/**
 * Angka dari marketplace bisa "149.500", "Rp149.500", "149,500.00", "IDR 149500", -12500.
 */
function angka(nilai) {
  if (typeof nilai === 'number') return Number.isFinite(nilai) ? nilai : 0;
  let s = String(nilai ?? '').trim();
  if (!s || s === '-') return 0;
  const negatif = /^\(.*\)$/.test(s) || /^[^0-9]*-/.test(s);
  s = s.replace(/[^0-9.,]/g, '');
  if (!s) return 0;

  const titik = (s.match(/\./g) || []).length;
  const koma = (s.match(/,/g) || []).length;
  if (titik && koma) {
    // Tanda yang muncul paling akhir adalah pemisah desimal.
    const desimal = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const ribuan = desimal === '.' ? ',' : '.';
    s = s.split(ribuan).join('').replace(desimal, '.');
  } else if (titik || koma) {
    const tanda = titik ? '.' : ',';
    const jumlah = titik || koma;
    const ekor = s.slice(s.lastIndexOf(tanda) + 1);
    if (jumlah > 1 || ekor.length === 3) s = s.split(tanda).join(''); // pemisah ribuan
    else s = s.replace(tanda, '.'); // desimal
  }
  const hasil = parseFloat(s);
  if (!Number.isFinite(hasil)) return 0;
  return negatif ? -hasil : hasil;
}

const dua = (n) => String(n).padStart(2, '0');

/** Hasil selalu "YYYY-MM-DD HH:mm", atau '' kalau tidak terbaca. */
function tanggal(nilai) {
  if (nilai instanceof Date) {
    if (Number.isNaN(nilai.getTime())) return '';
    return `${nilai.getUTCFullYear()}-${dua(nilai.getUTCMonth() + 1)}-${dua(nilai.getUTCDate())} ${dua(nilai.getUTCHours())}:${dua(nilai.getUTCMinutes())}`;
  }
  const s = String(nilai ?? '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return `${m[1]}-${dua(m[2])}-${dua(m[3])} ${dua(m[4] || 0)}:${m[5] || '00'}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return `${m[3]}-${dua(m[2])}-${dua(m[1])} ${dua(m[4] || 0)}:${m[5] || '00'}`;
  return '';
}

/**
 * Cari baris judul di tabel (tidak selalu baris pertama) lalu petakan
 * nama kolom -> posisi kolom berdasarkan daftar nama lain (alias).
 * `wajib` = daftar kolom yang harus ada supaya baris itu dianggap baris judul.
 */
function cariJudul(baris, alias, wajib) {
  const batas = Math.min(baris.length, 30);
  for (let i = 0; i < batas; i++) {
    const judul = (baris[i] || []).map(rapikanJudul);
    const peta = {};
    for (const [kolom, daftar] of Object.entries(alias)) {
      const posisi = [];
      for (const a of daftar) {
        const p = judul.indexOf(a);
        if (p !== -1) posisi.push(p);
      }
      if (posisi.length) peta[kolom] = posisi;
    }
    if (wajib.every((k) => peta[k])) return { indeks: i, peta, judul };
  }
  return null;
}

/** Ambil isi pertama yang tidak kosong dari kolom-kolom alias. */
function ambil(barisData, peta, kolom) {
  for (const p of peta[kolom] || []) {
    const v = barisData[p];
    if (v !== '' && v !== null && v !== undefined) return v;
  }
  return '';
}

module.exports = { bacaFile, rapikanJudul, teks, angka, tanggal, cariJudul, ambil };
