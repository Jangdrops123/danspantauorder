// Satu usaha bisa punya beberapa toko di tiap kanal penjualan. File dari marketplace tidak
// menyebut nama tokonya, jadi toko dipilih saat upload dan disimpan di tiap pesanan.
const { sekarang } = require('./waktu');

const { MARKETPLACE, NAMA_MP, namaMp } = require('./marketplace');

async function daftarToko(db) {
  return await db.prepare(`SELECT t.id, t.marketplace, t.nama, t.aktif, t.akun_kas_id, t.kas_mulai, t.perusahaan_id,
      (SELECT p.nama FROM perusahaan p WHERE p.id = t.perusahaan_id) AS perusahaan,
      (SELECT a.nama FROM kas_akun a WHERE a.id = t.akun_kas_id) AS akun_kas,
      (SELECT COUNT(*) FROM orders o WHERE o.toko_id = t.id) AS jumlah_pesanan
    FROM toko t ORDER BY t.marketplace, t.nama`).all();
}

async function ambilToko(db, id) {
  return await db.prepare('SELECT * FROM toko WHERE id = ?').get(id) || null;
}

function rapikanNama(nama) {
  const n = String(nama || '').replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 40) throw new Error('Nama toko 2 sampai 40 karakter.');
  return n;
}

/** Perusahaan pemilik toko: yang dipilih, atau (kalau tidak dipilih) perusahaan aktif yang pertama. */
async function perusahaanSah(db, perusahaanId) {
  const id = parseInt(perusahaanId, 10) || 0;
  const p = id ? await db.prepare('SELECT id FROM perusahaan WHERE id = ?').get(id) : await db.prepare('SELECT id FROM perusahaan WHERE aktif = 1 ORDER BY id LIMIT 1').get();
  if (!p) throw new Error(id ? 'Perusahaan pemilik toko tidak ditemukan.' : 'Buat dulu perusahaannya di Admin > Perusahaan.');
  return p.id;
}

async function buatToko(db, { marketplace, nama, perusahaan_id }) {
  if (!MARKETPLACE.includes(marketplace)) throw new Error('Pilih dulu kanal penjualannya (Shopee, TikTok, Toko Offline, dan lainnya).');
  const n = rapikanNama(nama);
  if (await db.prepare('SELECT 1 AS x FROM toko WHERE marketplace = ? AND nama = ?').get(marketplace, n)) {
    throw new Error(`Toko ${NAMA_MP[marketplace]} bernama "${n}" sudah ada.`);
  }
  const r = await db.prepare('INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES (?, ?, ?, ?)').run(marketplace, n, sekarang(), await perusahaanSah(db, perusahaan_id));
  return Number(r.lastInsertRowid);
}

async function ubahToko(db, id, { nama, aktif, perusahaan_id }) {
  const t = await ambilToko(db, id);
  if (!t) throw new Error('Toko tidak ditemukan.');
  const n = nama === undefined ? t.nama : rapikanNama(nama);
  const bentrok = await db.prepare('SELECT 1 AS x FROM toko WHERE marketplace = ? AND nama = ? AND id <> ?').get(t.marketplace, n, id);
  if (bentrok) throw new Error(`Toko ${NAMA_MP[t.marketplace]} bernama "${n}" sudah ada.`);
  // Memindahkan toko ke perusahaan lain ikut memindahkan seluruh pesanannya (pesanan mengikuti tokonya).
  const milik = perusahaan_id === undefined || perusahaan_id === '' ? t.perusahaan_id : await perusahaanSah(db, perusahaan_id);
  await db.prepare('UPDATE toko SET nama = ?, aktif = ?, perusahaan_id = ? WHERE id = ?').run(n, aktif === undefined ? t.aktif : (aktif ? 1 : 0), milik, id);
}

/**
 * Pastikan toko yang dipilih cocok dengan isi file (file Shopee tidak boleh masuk ke toko TikTok).
 * Mengembalikan baris toko, atau melempar pesan kesalahan yang bisa dibaca karyawan.
 */
async function cocokkanToko(db, tokoId, marketplaceFile) {
  const t = await ambilToko(db, tokoId);
  if (!t || !t.aktif) throw new Error('Pilih toko dulu sebelum upload.');
  if (t.marketplace !== marketplaceFile) {
    throw new Error(`File ini dari ${namaMp(marketplaceFile)}, tetapi toko yang dipilih adalah toko ${namaMp(t.marketplace)} ("${t.nama}"). Pilih toko yang benar.`);
  }
  return t;
}

module.exports = { MARKETPLACE, daftarToko, ambilToko, buatToko, ubahToko, cocokkanToko };
