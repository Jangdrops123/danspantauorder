// Beberapa perusahaan dalam satu aplikasi (multi-entitas).
//   - Tiap TOKO milik satu perusahaan. Pesanan, pencairan, retur, dan laba mengikuti tokonya.
//   - Tiap AKUN diberi akses ke satu atau beberapa perusahaan. Akun berakses "semua perusahaan" (direktur) dan
//     akun admin melihat semuanya, termasuk tampilan gabungan.
//   - "Lingkup" satu permintaan = perusahaan yang sedang dipilih di atas layar:
//       0  = semua perusahaan (hanya direktur / admin)
//       n  = perusahaan bernomor n
//       -1 = akun ini belum diberi perusahaan mana pun (tidak melihat data perusahaan apa pun)
const { sekarang } = require('./waktu');
const { transaksi, kunciBaris } = require('./db');

const teks = require('./teks');

async function daftar(db) {
  return db.prepare(`SELECT p.id, p.nama, p.aktif, p.alamat, p.telepon, p.email, p.npwp, p.logo,
      (SELECT COUNT(*) FROM toko t WHERE t.perusahaan_id = p.id) AS jumlah_toko,
      (SELECT COUNT(*) FROM pengguna_perusahaan x JOIN pengguna u ON u.id = x.pengguna_id WHERE x.perusahaan_id = p.id AND u.pengembang = 0) AS jumlah_akun
    FROM perusahaan p ORDER BY p.aktif DESC, p.nama`).all();
}

async function ambil(db, id) {
  const p = await db.prepare('SELECT * FROM perusahaan WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p) throw new Error('Perusahaan tidak ditemukan.');
  return p;
}

async function rapikanNama(db, nama, idSendiri = 0) {
  const n = teks(nama, 60);
  if (n.length < 2) throw new Error('Nama perusahaan minimal 2 karakter.');
  if (await db.prepare('SELECT 1 AS x FROM perusahaan WHERE nama = ? AND id <> ?').get(n, idSendiri)) throw new Error(`Perusahaan "${n}" sudah ada.`);
  return n;
}

async function buat(db, { nama }) {
  return Number((await db.prepare('INSERT INTO perusahaan (nama, dibuat) VALUES (?, ?)').run(await rapikanNama(db, nama), sekarang())).lastInsertRowid);
}

/** Ubah nama, status, dan profil (alamat, telepon, email, NPWP) untuk dokumen cetak dan pajak. */
async function ubah(db, id, isian) {
  return transaksi(db, async () => {
    // "Minimal satu perusahaan aktif": baris ini dan semua yang aktif dikunci sekaligus (id naik) sebelum dihitung.
    await kunciBaris(db, 'perusahaan', (await db.prepare('SELECT id FROM perusahaan WHERE aktif = 1 OR id = ?').all(parseInt(id, 10) || 0)).map((r) => r.id));
    return await ubahTerkunci(db, id, isian);
  });
}
async function ubahTerkunci(db, id, { nama, aktif, alamat, telepon, email, npwp }) {
  const p = await ambil(db, id);
  const isi = (v, lama, maks) => (v === undefined ? lama : (String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, maks) || null));
  const n = nama === undefined ? p.nama : await rapikanNama(db, nama, p.id);
  const a = aktif === undefined ? p.aktif : (aktif ? 1 : 0);
  if (!a && (await db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1 AND id <> ?').get(p.id)).n === 0) throw new Error('Harus ada minimal satu perusahaan yang aktif.');
  await db.prepare('UPDATE perusahaan SET nama = ?, aktif = ?, alamat = ?, telepon = ?, email = ?, npwp = ? WHERE id = ?')
    .run(n, a, isi(alamat, p.alamat, 200), isi(telepon, p.telepon, 40), isi(email, p.email, 80), isi(npwp, p.npwp, 40), p.id);
}

// Logo tiap perusahaan (untuk dokumen cetak). File disimpan di folder logo dengan nama buatan sendiri.
const POLA_LOGO = /^pt-\d+-\d+\.(png|jpg|webp)$/;
function hapusFileLogo(folder, nama) {
  if (nama && POLA_LOGO.test(nama)) require('node:fs').rmSync(require('node:path').join(folder, nama), { force: true });
}
async function simpanLogo(db, folder, id, buf) {
  const fs = require('node:fs');
  const p = await ambil(db, id);
  if (!buf || !buf.length) throw new Error('Pilih file logo dulu.');
  if (buf.length > 1024 * 1024) throw new Error('Logo terlalu besar (maksimal 1 MB).');
  const jenis = require('./layanan-profil').jenisGambar(buf); // dikenali dari ISI file, bukan namanya
  if (!jenis) throw new Error('Logo harus berupa gambar PNG, JPG, atau WEBP.');
  fs.mkdirSync(folder, { recursive: true });
  hapusFileLogo(folder, p.logo);
  const nama = `pt-${p.id}-${Date.now()}.${jenis}`;
  fs.writeFileSync(require('node:path').join(folder, nama), buf);
  await db.prepare('UPDATE perusahaan SET logo = ? WHERE id = ?').run(nama, p.id);
  return nama;
}
async function hapusLogo(db, folder, id) {
  const p = await ambil(db, id);
  hapusFileLogo(folder, p.logo);
  await db.prepare('UPDATE perusahaan SET logo = NULL WHERE id = ?').run(p.id);
}
/** Lokasi file logo satu perusahaan di disk, atau null. */
async function lokasiLogo(db, folder, id) {
  const p = await db.prepare('SELECT logo FROM perusahaan WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p || !p.logo || !POLA_LOGO.test(p.logo)) return null;
  const lokasi = require('node:path').join(folder, p.logo);
  return require('node:fs').existsSync(lokasi) ? lokasi : null;
}

/** Perusahaan bawaan untuk toko baru kalau tidak dipilih: satu-satunya perusahaan aktif, atau yang paling lama. */
async function bawaan(db) {
  const p = await db.prepare('SELECT id FROM perusahaan WHERE aktif = 1 ORDER BY id LIMIT 1').get();
  return p ? p.id : null;
}

/** Perusahaan pertama: pemilik data lama (sebelum ada perusahaan kedua) dan bawaan kalau perusahaannya tidak disebut. */
async function utama(db) {
  const p = await db.prepare('SELECT MIN(id) AS id FROM perusahaan').get();
  return p ? p.id : null;
}

/**
 * Perusahaan tempat sebuah PEKERJAAN dicatat (barang baru, barang masuk, opname, dokumen pembelian, dan sejenisnya).
 * Lingkup satu perusahaan -> perusahaan itu. Lingkup "semua" -> boleh hanya kalau perusahaan aktifnya tinggal satu;
 * kalau lebih, harus memilih dulu di atas layar supaya tidak salah catat.
 */
async function kerja(db, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n > 0) return n;
  if (n < 0) throw new Error('Akun ini belum diberi perusahaan. Hubungi admin.');
  const aktif = await db.prepare('SELECT id FROM perusahaan WHERE aktif = 1 ORDER BY id').all();
  if (aktif.length === 1) return aktif[0].id;
  if (!aktif.length) return utama(db);
  throw new Error('Pilih dulu perusahaannya di pilihan atas layar. Pekerjaan ini harus dicatat atas satu perusahaan.');
}

/** Perusahaan pemilik satu pesanan (lewat tokonya). Pesanan tanpa toko dianggap milik perusahaan pertama. */
async function milikPesanan(db, orderId) {
  const r = await db.prepare('SELECT t.perusahaan_id AS p FROM orders o LEFT JOIN toko t ON t.id = o.toko_id WHERE o.id = ?').get(orderId);
  return (r && r.p) || await utama(db);
}

// Dokumen yang dicatat atas satu perusahaan (kolom perusahaan_id). Rijek mengikuti perusahaan barangnya.
const TABEL_DOKUMEN = ['terima', 'opname', 'po', 'pengajuan', 'retur_beli', 'transfer_stok', 'tagihan', 'hutang_piutang'];

/** Apakah dokumen ini termasuk lingkup? Dokumen perusahaan lain diperlakukan seperti tidak ada. */
async function milikDokumen(db, tabel, id, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n === 0) return true;
  if (n < 0) return false;
  const nomor = parseInt(id, 10) || 0;
  if (tabel === 'rijek') return !!await db.prepare('SELECT 1 AS x FROM rijek r JOIN barang b ON b.id = r.barang_id WHERE r.id = ? AND b.perusahaan_id = ?').get(nomor, n);
  if (tabel === 'transfer_stok') return !!await db.prepare('SELECT 1 AS x FROM transfer_stok WHERE id = ? AND (dari_id = ? OR ke_id = ?)').get(nomor, n, n);
  if (!TABEL_DOKUMEN.includes(tabel)) return false;
  return !!await db.prepare(`SELECT 1 AS x FROM ${tabel} WHERE id = ? AND perusahaan_id = ?`).get(nomor, n);
}

/** Perusahaan untuk dokumen baru: yang dikirim rute (perusahaan yang sedang dibuka), atau satu-satunya perusahaan aktif. */
async function untukDokumen(db, perusahaanId) {
  return parseInt(perusahaanId, 10) || await kerja(db, 0);
}

/** Apakah barang ini termasuk lingkup? */
async function milikBarang(db, barangId, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n < 0) return false;
  const b = await db.prepare('SELECT perusahaan_id FROM barang WHERE id = ?').get(parseInt(barangId, 10) || 0);
  return !!b && (n === 0 || b.perusahaan_id === n);
}

/** Akses satu akun: { semua, daftar: [{ id, nama }] }. Admin dan akun direktur selalu "semua". */
async function aksesPengguna(db, pengguna) {
  if (!pengguna) return { semua: false, daftar: [] };
  const baris = await db.prepare('SELECT peran, semua_perusahaan FROM pengguna WHERE id = ?').get(pengguna.id) || {};
  const semua = baris.peran === 'admin' || !!baris.semua_perusahaan;
  const daftarP = semua
    ? await db.prepare('SELECT id, nama, alamat, telepon, email, npwp, logo FROM perusahaan WHERE aktif = 1 ORDER BY nama').all()
    : await db.prepare(`SELECT p.id, p.nama, p.alamat, p.telepon, p.email, p.npwp, p.logo FROM pengguna_perusahaan x JOIN perusahaan p ON p.id = x.perusahaan_id
        WHERE x.pengguna_id = ? AND p.aktif = 1 ORDER BY p.nama`).all(pengguna.id);
  return { semua, daftar: daftarP };
}

/** Atur akses satu akun: `semua` = direktur (melihat semua perusahaan), atau daftar id perusahaan. */
async function aturAkses(db, penggunaId, { semua, ids }) {
  const p = await db.prepare('SELECT id, peran FROM pengguna WHERE id = ?').get(parseInt(penggunaId, 10) || 0);
  if (!p) throw new Error('Pengguna tidak ditemukan.');
  const daftarId = [...new Set((Array.isArray(ids) ? ids : []).map((x) => parseInt(x, 10)).filter(Boolean))];
  for (const id of daftarId) await ambil(db, id);
  if (!semua && !daftarId.length && p.peran !== 'admin') throw new Error('Pilih minimal satu perusahaan, atau centang "semua perusahaan".');
  await db.prepare('UPDATE pengguna SET semua_perusahaan = ? WHERE id = ?').run(semua ? 1 : 0, p.id);
  await db.prepare('DELETE FROM pengguna_perusahaan WHERE pengguna_id = ?').run(p.id);
  const tambah = db.prepare('INSERT INTO pengguna_perusahaan (pengguna_id, perusahaan_id) VALUES (?, ?)');
  for (const id of daftarId) await tambah.run(p.id, id);
}

/**
 * Lingkup satu permintaan. `diminta` = isi kepala "X-Perusahaan" dari layar: nomor perusahaan, "semua", atau kosong.
 * Permintaan ke perusahaan yang bukan haknya diabaikan dan diganti perusahaan pertama miliknya.
 */
async function lingkupUntuk(db, pengguna, diminta) {
  const akses = await aksesPengguna(db, pengguna);
  const id = parseInt(diminta, 10) || 0;
  if (id && akses.daftar.some((p) => p.id === id)) return { ...akses, aktif: id };
  if (akses.semua) return { ...akses, aktif: 0 };
  if (!akses.daftar.length) return { ...akses, aktif: -1 };
  return { ...akses, aktif: akses.daftar[0].id };
}

/** Potongan SQL " AND toko_id IN (...)" untuk menyaring pesanan menurut lingkup. Kosong kalau lingkupnya semua. */
function sqlLingkup(lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n === 0) return '';
  if (n < 0) return ' AND FALSE';
  return ` AND ${syaratLingkup(n)}`;
}

/** Syarat SQL yang sama tanpa " AND " di depannya, dengan awalan tabel (misalnya "j."). Kosong kalau lingkupnya semua. */
function syaratLingkup(lingkup, awalan = '') {
  const n = parseInt(lingkup, 10) || 0;
  if (n === 0) return '';
  if (n < 0) return 'FALSE';
  // Pesanan lama yang tidak punya toko dianggap milik perusahaan pertama, supaya tidak hilang dari semua tampilan.
  return `(${awalan}toko_id IN (SELECT id FROM toko WHERE perusahaan_id = ${n}) OR (${awalan}toko_id IS NULL AND ${n} = (SELECT MIN(id) FROM perusahaan)))`;
}

/** Apakah pesanan ini termasuk lingkup? */
async function milikOrder(db, orderId, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n === 0) return !!await db.prepare('SELECT 1 AS x FROM orders WHERE id = ?').get(orderId);
  if (n < 0) return false;
  return !!await db.prepare(`SELECT 1 AS x FROM orders o WHERE o.id = ? AND ${syaratLingkup(n, 'o.')}`).get(orderId);
}

/** Apakah toko ini termasuk lingkup? */
async function milikToko(db, tokoId, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n === 0) return true;
  if (n < 0) return false;
  return !!await db.prepare('SELECT 1 AS x FROM toko WHERE id = ? AND perusahaan_id = ?').get(parseInt(tokoId, 10) || 0, n);
}

module.exports = { simpanLogo, hapusLogo, lokasiLogo, daftar, ambil, buat, ubah, bawaan, aksesPengguna, aturAkses, lingkupUntuk, sqlLingkup, syaratLingkup, milikOrder, milikToko, utama, kerja, milikPesanan, milikBarang, milikDokumen, untukDokumen };
