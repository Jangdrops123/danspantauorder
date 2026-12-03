// Lokasi & Rak: alamat penyimpanan barang di gudang, misalnya "A-03-2" (lorong A, rak 3, tingkat 2).
// Tiap barang punya satu rak UTAMA (tempat mengambil) dan boleh punya beberapa rak LAIN (cadangan /
// limpahan). Jumlah stok per rak tidak dipisah: stok tetap satu angka per barang. Lokasi ikut tampil di Stok Barang, lembar hitung opname,
// dan saat resi di-scan di tab "Ambil Barang" supaya petugas tahu harus ke rak mana.
const { sekarang } = require('./waktu');
const { pecahSku, pastikanBarang } = require('./layanan-stok');

function rapikanKode(kode) {
  const k = String(kode || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 ._/-]{0,19}$/.test(k)) throw new Error('Kode lokasi 1 sampai 20 karakter: huruf, angka, spasi, titik, garis (misalnya A-03-2).');
  return k;
}

function daftarLokasi(db) {
  return db.prepare(`SELECT l.id, l.kode, l.nama, l.aktif,
      (SELECT COUNT(*) FROM barang b WHERE b.lokasi_id = l.id) + (SELECT COUNT(*) FROM barang_lokasi_lain x WHERE x.lokasi_id = l.id) AS jumlah_barang,
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id WHERE b.lokasi_id = l.id), 0) AS jumlah_stok
    FROM lokasi l ORDER BY l.aktif DESC, l.kode`).all();
}

function ambilLokasi(db, id) {
  const l = db.prepare('SELECT * FROM lokasi WHERE id = ?').get(id);
  if (!l) throw new Error('Lokasi tidak ditemukan.');
  return l;
}

/** Cari lokasi menurut kodenya; dibuat kalau belum ada. Mengembalikan id. */
function pastikanLokasi(db, kode) {
  const k = rapikanKode(kode);
  const ada = db.prepare('SELECT id FROM lokasi WHERE kode = ?').get(k);
  if (ada) return ada.id;
  return Number(db.prepare('INSERT INTO lokasi (kode, nama, dibuat) VALUES (?, ?, ?)').run(k, '', sekarang()).lastInsertRowid);
}

function buatLokasi(db, { kode, nama = '' }) {
  const k = rapikanKode(kode);
  if (db.prepare('SELECT 1 AS x FROM lokasi WHERE kode = ?').get(k)) throw new Error(`Lokasi "${k}" sudah ada.`);
  return Number(db.prepare('INSERT INTO lokasi (kode, nama, dibuat) VALUES (?, ?, ?)')
    .run(k, String(nama || '').trim().slice(0, 80), sekarang()).lastInsertRowid);
}

/**
 * Buat banyak lokasi sekaligus dari pola berurutan, misalnya awalan "A-" nomor 1 sampai 20
 * dengan 2 angka -> A-01 ... A-20. Yang sudah ada dilewati.
 */
function buatBerurutan(db, { awalan = '', dari, sampai, digit = 2 }) {
  const a = parseInt(dari, 10); const b = parseInt(sampai, 10); const d = parseInt(digit, 10);
  if (!(a >= 0 && b >= a && b - a < 500)) throw new Error('Isi nomor awal dan akhir dengan benar (maksimal 500 lokasi sekali buat).');
  if (!(d >= 1 && d <= 4)) throw new Error('Jumlah angka 1 sampai 4.');
  let baru = 0;
  for (let i = a; i <= b; i++) {
    const kode = rapikanKode(`${awalan}${String(i).padStart(d, '0')}`);
    if (db.prepare('SELECT 1 AS x FROM lokasi WHERE kode = ?').get(kode)) continue;
    db.prepare('INSERT INTO lokasi (kode, nama, dibuat) VALUES (?, ?, ?)').run(kode, '', sekarang());
    baru++;
  }
  return { baru, dilewati: b - a + 1 - baru };
}

function ubahLokasi(db, id, { kode, nama, aktif }) {
  const l = ambilLokasi(db, id);
  const k = kode === undefined ? l.kode : rapikanKode(kode);
  if (db.prepare('SELECT 1 AS x FROM lokasi WHERE kode = ? AND id <> ?').get(k, id)) throw new Error(`Lokasi "${k}" sudah ada.`);
  db.prepare('UPDATE lokasi SET kode = ?, nama = ?, aktif = ? WHERE id = ?')
    .run(k, nama === undefined ? l.nama : String(nama || '').trim().slice(0, 80), aktif === undefined ? l.aktif : (aktif ? 1 : 0), id);
}

function hapusLokasi(db, id) {
  ambilLokasi(db, id);
  const n = db.prepare('SELECT COUNT(*) AS n FROM barang WHERE lokasi_id = ?').get(id).n
    + db.prepare('SELECT COUNT(*) AS n FROM barang_lokasi_lain WHERE lokasi_id = ?').get(id).n;
  if (n) throw new Error(`Lokasi ini masih dipakai ${n} barang. Pindahkan dulu barangnya, atau nonaktifkan lokasinya.`);
  db.prepare('DELETE FROM lokasi WHERE id = ?').run(id);
}

/** Tetapkan lokasi satu barang; lokasiId kosong = barang tanpa lokasi. */
function aturLokasiBarang(db, barangId, lokasiId) {
  if (!db.prepare('SELECT 1 AS x FROM barang WHERE id = ?').get(barangId)) throw new Error('Barang tidak ditemukan.');
  const idLok = parseInt(lokasiId, 10) || null;
  if (idLok && !ambilLokasi(db, idLok).aktif) throw new Error('Lokasi itu sudah dinonaktifkan.');
  db.prepare('UPDATE barang SET lokasi_id = ? WHERE id = ?').run(idLok, barangId);
  // Rak yang kini jadi rak utama tidak perlu tercatat lagi sebagai rak lain.
  if (idLok) db.prepare('DELETE FROM barang_lokasi_lain WHERE barang_id = ? AND lokasi_id = ?').run(barangId, idLok);
}

/** Tetapkan rak LAIN sebuah barang (menggantikan daftar yang lama). Rak utamanya dilewati. */
function aturLokasiLain(db, barangId, lokasiIds) {
  const b = db.prepare('SELECT id, lokasi_id FROM barang WHERE id = ?').get(barangId);
  if (!b) throw new Error('Barang tidak ditemukan.');
  const ids = [...new Set((Array.isArray(lokasiIds) ? lokasiIds : []).map((x) => parseInt(x, 10)).filter(Boolean))].filter((x) => x !== b.lokasi_id);
  if (ids.length > 10) throw new Error('Maksimal 10 rak lain per barang.');
  for (const x of ids) ambilLokasi(db, x);
  db.prepare('DELETE FROM barang_lokasi_lain WHERE barang_id = ?').run(barangId);
  const tambah = db.prepare('INSERT INTO barang_lokasi_lain (barang_id, lokasi_id) VALUES (?, ?)');
  for (const x of ids) tambah.run(barangId, x);
  return ids.length;
}

const SQL_LAIN = `(SELECT group_concat(kode, ', ') FROM (SELECT l2.kode FROM barang_lokasi_lain x JOIN lokasi l2 ON l2.id = x.lokasi_id WHERE x.barang_id = b.id ORDER BY l2.kode))`;

/** Barang beserta lokasinya (untuk halaman Lokasi & Rak). */
function barangDenganLokasi(db, { cari = '', lokasi = '', perusahaan: idP = 0 } = {}) {
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  const syarat = ['b.aktif = 1', "(? = '' OR b.kode LIKE ? OR b.nama LIKE ?)"];
  const nilai = [kata, `%${kata}%`, `%${kata}%`];
  if (parseInt(idP, 10) > 0) { syarat.push('b.perusahaan_id = ?'); nilai.push(parseInt(idP, 10)); }
  if (lokasi === 'kosong') syarat.push('b.lokasi_id IS NULL');
  else if (parseInt(lokasi, 10)) {
    syarat.push('(b.lokasi_id = ? OR EXISTS (SELECT 1 FROM barang_lokasi_lain x WHERE x.barang_id = b.id AND x.lokasi_id = ?))');
    nilai.push(parseInt(lokasi, 10), parseInt(lokasi, 10));
  }
  const idLain = db.prepare('SELECT lokasi_id FROM barang_lokasi_lain WHERE barang_id = ?');
  return db.prepare(`SELECT b.id, b.kode, b.nama, b.lokasi_id, l.kode AS lokasi, ${SQL_LAIN} AS lokasi_lain,
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = b.id), 0) AS stok
    FROM barang b LEFT JOIN lokasi l ON l.id = b.lokasi_id WHERE ${syarat.join(' AND ')}
    ORDER BY (l.kode IS NULL), l.kode, b.kode LIMIT 2000`).all(...nilai)
    .map((b) => ({ ...b, lokasi_lain_id: idLain.all(b.id).map((x) => x.lokasi_id) }));
}

/**
 * Isi lokasi banyak barang dari file: [{ kode, lokasi }]. Lokasi yang belum ada dibuat.
 * Beberapa rak ditulis dipisah koma ("A-01, B-07"): yang pertama rak utama, sisanya rak lain.
 */
function aturDariDaftar(db, baris, idPerusahaan) {
  let diatur = 0; let lokasiBaru = 0; const galat = [];
  const jumlahAwal = db.prepare('SELECT COUNT(*) AS n FROM lokasi').get().n;
  for (const b of baris) {
    try {
      const kode = pecahSku(b.kode)[0];
      if (!kode || String(b.kode).includes('+')) throw new Error('kode barang tidak sah');
      const idBarang = pastikanBarang(db, kode.slice(0, 80), idPerusahaan);
      const idRak = [...new Set(String(b.lokasi || '').split(/[,;|]/).map((x) => x.trim()).filter(Boolean).map((x) => pastikanLokasi(db, x)))];
      db.prepare('UPDATE barang SET lokasi_id = ? WHERE id = ?').run(idRak[0] || null, idBarang);
      aturLokasiLain(db, idBarang, idRak.slice(1));
      diatur++;
    } catch (e) {
      if (galat.length < 10) galat.push(`${b.kode}: ${e.message}`);
    }
  }
  lokasiBaru = db.prepare('SELECT COUNT(*) AS n FROM lokasi').get().n - jumlahAwal;
  return { diatur, lokasiBaru, galat };
}

/** Lokasi untuk satu SKU pesanan (SKU gabungan "A + B" bisa punya dua lokasi): "A-01 + B-02". */
function lokasiUntukSku(db, sku, idPerusahaan) {
  const p = idPerusahaan || require('./layanan-perusahaan').utama(db);
  const cari = db.prepare('SELECT l.kode FROM barang b JOIN lokasi l ON l.id = b.lokasi_id WHERE b.kode = ? AND b.perusahaan_id IS ?');
  const hasil = pecahSku(sku).map((k) => (cari.get(k, p) || {}).kode || '');
  return hasil.some(Boolean) ? hasil.map((k) => k || '?').join(' + ') : '';
}

/** Rak lain untuk satu SKU pesanan, digabung: "B-07, C-02" (kosong kalau tidak ada). */
function lokasiLainUntukSku(db, sku, idPerusahaan) {
  const p = idPerusahaan || require('./layanan-perusahaan').utama(db);
  const cari = db.prepare(`SELECT l.kode FROM barang b JOIN barang_lokasi_lain x ON x.barang_id = b.id JOIN lokasi l ON l.id = x.lokasi_id
    WHERE b.kode = ? AND b.perusahaan_id IS ? ORDER BY l.kode`);
  return [...new Set(pecahSku(sku).flatMap((k) => cari.all(k, p).map((r) => r.kode)))].join(', ');
}

module.exports = {
  aturLokasiLain, lokasiLainUntukSku, SQL_LAIN,
  daftarLokasi, ambilLokasi, pastikanLokasi, buatLokasi, buatBerurutan, ubahLokasi, hapusLokasi,
  aturLokasiBarang, barangDenganLokasi, aturDariDaftar, lokasiUntukSku,
};
