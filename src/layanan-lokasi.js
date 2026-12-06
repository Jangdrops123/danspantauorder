// Lokasi & Rak: alamat penyimpanan barang di gudang, misalnya "A-03-2" (lorong A, rak 3, tingkat 2).
// Tiap barang punya satu rak UTAMA (tempat mengambil) dan boleh punya beberapa rak LAIN (cadangan /
// limpahan). Jumlah stok per rak tidak dipisah: stok tetap satu angka per barang. Lokasi ikut tampil di Stok Barang, lembar hitung opname,
// dan saat resi di-scan di tab "Ambil Barang" supaya petugas tahu harus ke rak mana.
const { denganKunci } = require('./db');
const { sekarang } = require('./waktu');
const { pecahSku, cariBarang } = require('./layanan-stok');

function rapikanKode(kode) {
  const k = String(kode || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 ._/-]{0,19}$/.test(k)) throw new Error('Kode lokasi 1 sampai 20 karakter: huruf, angka, spasi, titik, garis (misalnya A-03-2).');
  return k;
}

async function daftarLokasi(db) {
  return db.prepare(`SELECT l.id, l.kode, l.nama, l.aktif,
      (SELECT COUNT(*) FROM barang b WHERE b.lokasi_id = l.id) + (SELECT COUNT(*) FROM barang_lokasi_lain x WHERE x.lokasi_id = l.id) AS jumlah_barang,
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id WHERE b.lokasi_id = l.id), 0) AS jumlah_stok
    FROM lokasi l ORDER BY l.aktif DESC, l.kode`).all();
}

async function ambilLokasi(db, id) {
  const l = await db.prepare('SELECT * FROM lokasi WHERE id = ?').get(id);
  if (!l) throw new Error('Lokasi tidak ditemukan.');
  return l;
}

/** Cari lokasi menurut kodenya; dibuat kalau belum ada. Mengembalikan id. */
async function pastikanLokasi(db, kode) {
  const k = rapikanKode(kode);
  const ada = await db.prepare('SELECT id FROM lokasi WHERE kode = ?').get(k);
  if (ada) return ada.id;
  const r = await db.prepare('INSERT INTO lokasi (kode, nama, dibuat) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(k, '', sekarang());
  if (r.changes) return Number(r.lastInsertRowid);
  return (await db.prepare('SELECT id FROM lokasi WHERE kode = ?').get(k)).id; // baru dibuat transaksi lain
}

async function buatLokasi(db, { kode, nama = '' }) {
  const k = rapikanKode(kode);
  if (await db.prepare('SELECT 1 AS x FROM lokasi WHERE kode = ?').get(k)) throw new Error(`Lokasi "${k}" sudah ada.`);
  return Number((await db.prepare('INSERT INTO lokasi (kode, nama, dibuat) VALUES (?, ?, ?)')
    .run(k, String(nama || '').trim().slice(0, 80), sekarang())).lastInsertRowid);
}

/**
 * Buat banyak lokasi sekaligus dari pola berurutan, misalnya awalan "A-" nomor 1 sampai 20
 * dengan 2 angka -> A-01 ... A-20. Yang sudah ada dilewati.
 */
async function buatBerurutan(db, { awalan = '', dari, sampai, digit = 2 }) {
  const a = parseInt(dari, 10); const b = parseInt(sampai, 10); const d = parseInt(digit, 10);
  if (!(a >= 0 && b >= a && b - a < 500)) throw new Error('Isi nomor awal dan akhir dengan benar (maksimal 500 lokasi sekali buat).');
  if (!(d >= 1 && d <= 4)) throw new Error('Jumlah angka 1 sampai 4.');
  let baru = 0;
  for (let i = a; i <= b; i++) {
    const kode = rapikanKode(`${awalan}${String(i).padStart(d, '0')}`);
    if (await db.prepare('SELECT 1 AS x FROM lokasi WHERE kode = ?').get(kode)) continue;
    // Dibuat pengguna lain bersamaan: ikut dilewati.
    baru += (await db.prepare('INSERT INTO lokasi (kode, nama, dibuat) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(kode, '', sekarang())).changes;
  }
  return { baru, dilewati: b - a + 1 - baru };
}

async function ubahLokasi(db, id, { kode, nama, aktif }) {
  const l = await ambilLokasi(db, id);
  const k = kode === undefined ? l.kode : rapikanKode(kode);
  if (await db.prepare('SELECT 1 AS x FROM lokasi WHERE kode = ? AND id <> ?').get(k, id)) throw new Error(`Lokasi "${k}" sudah ada.`);
  await db.prepare('UPDATE lokasi SET kode = ?, nama = ?, aktif = ? WHERE id = ?')
    .run(k, nama === undefined ? l.nama : String(nama || '').trim().slice(0, 80), aktif === undefined ? l.aktif : (aktif ? 1 : 0), id);
}

async function hapusLokasi(db, id) {
  return denganKunci(db, 'lokasi', id, async () => {
    await ambilLokasi(db, id);
    const n = (await db.prepare('SELECT COUNT(*) AS n FROM barang WHERE lokasi_id = ?').get(id)).n
      + (await db.prepare('SELECT COUNT(*) AS n FROM barang_lokasi_lain WHERE lokasi_id = ?').get(id)).n;
    if (n) throw new Error(`Lokasi ini masih dipakai ${n} barang. Pindahkan dulu barangnya, atau nonaktifkan lokasinya.`);
    await db.prepare('DELETE FROM lokasi WHERE id = ?').run(id);
  });
}

/** Tetapkan lokasi satu barang; lokasiId kosong = barang tanpa lokasi. */
async function aturLokasiBarang(db, barangId, lokasiId) {
  if (!await db.prepare('SELECT 1 AS x FROM barang WHERE id = ?').get(barangId)) throw new Error('Barang tidak ditemukan.');
  const idLok = parseInt(lokasiId, 10) || null;
  if (idLok && !(await ambilLokasi(db, idLok)).aktif) throw new Error('Lokasi itu sudah dinonaktifkan.');
  await db.prepare('UPDATE barang SET lokasi_id = ? WHERE id = ?').run(idLok, barangId);
  // Rak yang kini jadi rak utama tidak perlu tercatat lagi sebagai rak lain.
  if (idLok) await db.prepare('DELETE FROM barang_lokasi_lain WHERE barang_id = ? AND lokasi_id = ?').run(barangId, idLok);
}

/** Tetapkan rak LAIN sebuah barang (menggantikan daftar yang lama). Rak utamanya dilewati. */
async function aturLokasiLain(db, barangId, lokasiIds) {
  const b = await db.prepare('SELECT id, lokasi_id FROM barang WHERE id = ?').get(barangId);
  if (!b) throw new Error('Barang tidak ditemukan.');
  const ids = [...new Set((Array.isArray(lokasiIds) ? lokasiIds : []).map((x) => parseInt(x, 10)).filter(Boolean))].filter((x) => x !== b.lokasi_id);
  if (ids.length > 10) throw new Error('Maksimal 10 rak lain per barang.');
  for (const x of ids) await ambilLokasi(db, x);
  await db.prepare('DELETE FROM barang_lokasi_lain WHERE barang_id = ?').run(barangId);
  const tambah = db.prepare('INSERT INTO barang_lokasi_lain (barang_id, lokasi_id) VALUES (?, ?)');
  for (const x of ids) await tambah.run(barangId, x);
  return ids.length;
}

const SQL_LAIN = `(SELECT string_agg((l2.kode)::text, ', ' ORDER BY l2.kode) FROM barang_lokasi_lain x JOIN lokasi l2 ON l2.id = x.lokasi_id WHERE x.barang_id = b.id)`;

/** Barang beserta lokasinya (untuk halaman Lokasi & Rak). */
async function barangDenganLokasi(db, { cari = '', lokasi = '', perusahaan: idP = 0 } = {}) {
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  const syarat = ['b.aktif = 1', "(? = '' OR b.kode ILIKE ? ESCAPE '' OR b.nama ILIKE ? ESCAPE '')"];
  const nilai = [kata, `%${kata}%`, `%${kata}%`];
  if (parseInt(idP, 10) > 0) { syarat.push('b.perusahaan_id = ?'); nilai.push(parseInt(idP, 10)); }
  if (lokasi === 'kosong') syarat.push('b.lokasi_id IS NULL');
  else if (parseInt(lokasi, 10)) {
    syarat.push('(b.lokasi_id = ? OR EXISTS (SELECT 1 FROM barang_lokasi_lain x WHERE x.barang_id = b.id AND x.lokasi_id = ?))');
    nilai.push(parseInt(lokasi, 10), parseInt(lokasi, 10));
  }
  const idLain = db.prepare('SELECT lokasi_id FROM barang_lokasi_lain WHERE barang_id = ?');
  const hasil = (await db.prepare(`SELECT b.id, b.kode, b.nama, b.lokasi_id, l.kode AS lokasi, ${SQL_LAIN} AS lokasi_lain,
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = b.id), 0) AS stok
    FROM barang b LEFT JOIN lokasi l ON l.id = b.lokasi_id WHERE ${syarat.join(' AND ')}
    ORDER BY (l.kode IS NULL), l.kode, b.kode LIMIT 2000`).all(...nilai))
    .map((b) => ({ ...b }));
  for (const b of hasil) b.lokasi_lain_id = (await idLain.all(b.id)).map((x) => x.lokasi_id);
  return hasil;
}

/**
 * Atur rak satu barang dari satu baris file Upload Massal: { kode, lokasi }. Rak yang belum ada dibuat.
 * Beberapa rak ditulis dipisah koma ("A-01, B-07"): yang pertama rak utama, sisanya rak lain. Barang harus sudah terdaftar.
 */
async function aturDariBaris(db, b, idPerusahaan) {
  const kode = pecahSku(b.kode)[0];
  if (!kode || String(b.kode).includes('+')) throw new Error('Kode barang tidak sah.');
  const barang = await cariBarang(db, kode, idPerusahaan);
  if (!barang || barang.dihapus_pada) throw new Error(`SKU "${kode}" belum terdaftar. Daftarkan dulu barangnya di Stok Barang.`);
  const idRak = [];
  for (const x of String(b.lokasi || '').split(/[,;|]/).map((s) => s.trim()).filter(Boolean)) {
    const id = await pastikanLokasi(db, x);
    if (!idRak.includes(id)) idRak.push(id);
  }
  if (!idRak.length) throw new Error('Lokasi wajib diisi.');
  await db.prepare('UPDATE barang SET lokasi_id = ? WHERE id = ?').run(idRak[0], barang.id);
  await aturLokasiLain(db, barang.id, idRak.slice(1));
  return 'diperbarui';
}

/** Lokasi untuk satu SKU pesanan (SKU gabungan "A + B" bisa punya dua lokasi): "A-01 + B-02". */
async function lokasiUntukSku(db, sku, idPerusahaan) {
  const p = idPerusahaan || await require('./layanan-perusahaan').utama(db);
  const cari = db.prepare('SELECT l.kode FROM barang b JOIN lokasi l ON l.id = b.lokasi_id WHERE b.kode = ? AND b.perusahaan_id IS NOT DISTINCT FROM ?');
  const hasil = [];
  for (const k of pecahSku(sku)) hasil.push((await cari.get(k, p) || {}).kode || '');
  return hasil.some(Boolean) ? hasil.map((k) => k || '?').join(' + ') : '';
}

/** Rak lain untuk satu SKU pesanan, digabung: "B-07, C-02" (kosong kalau tidak ada). */
async function lokasiLainUntukSku(db, sku, idPerusahaan) {
  const p = idPerusahaan || await require('./layanan-perusahaan').utama(db);
  const cari = db.prepare(`SELECT l.kode FROM barang b JOIN barang_lokasi_lain x ON x.barang_id = b.id JOIN lokasi l ON l.id = x.lokasi_id
    WHERE b.kode = ? AND b.perusahaan_id IS NOT DISTINCT FROM ? ORDER BY l.kode`);
  const kode = [];
  for (const k of pecahSku(sku)) for (const r of await cari.all(k, p)) kode.push(r.kode);
  return [...new Set(kode)].join(', ');
}

module.exports = {
  aturLokasiLain, lokasiLainUntukSku, SQL_LAIN,
  daftarLokasi, ambilLokasi, pastikanLokasi, buatLokasi, buatBerurutan, ubahLokasi, hapusLokasi,
  aturLokasiBarang, barangDenganLokasi, aturDariBaris, lokasiUntukSku,
};
