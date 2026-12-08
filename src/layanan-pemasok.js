// Pembelian > Pemasok: daftar pemasok beserta kontak, rekening, dan termin pembayarannya.
// Pemasok tidak pernah dihapus (supaya riwayat PO dan tagihan tetap utuh), hanya dinonaktifkan.
const { sekarang } = require('./waktu');

const teks = require('./teks');

function rapikan(isian) {
  const nama = teks(isian.nama, 80);
  if (nama.length < 2) throw new Error('Nama pemasok minimal 2 karakter.');
  const termin = isian.termin_hari === undefined || isian.termin_hari === '' ? 0 : Number(isian.termin_hari);
  if (!Number.isInteger(termin) || termin < 0 || termin > 365) throw new Error('Termin pembayaran 0 sampai 365 hari.');
  const email = teks(isian.email, 80);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Alamat email tidak sah.');
  return {
    nama, kontak: teks(isian.kontak, 60), telepon: teks(isian.telepon, 30), email,
    alamat: teks(isian.alamat, 200), rekening: teks(isian.rekening, 120), termin_hari: termin, catatan: teks(isian.catatan, 300),
  };
}

async function ambil(db, id) {
  const p = await db.prepare('SELECT * FROM pemasok WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p) throw new Error('Pemasok tidak ditemukan.');
  return p;
}

/** Daftar pemasok dengan ringkasan: jumlah PO, nilai pembelian, dan hutang yang belum dibayar. */
async function daftar(db, { cari = '' } = {}) {
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  return db.prepare(`SELECT p.*,
      (SELECT COUNT(*) FROM po WHERE po.pemasok_id = p.id AND po.status NOT IN ('draf', 'batal')) AS jumlah_po,
      (SELECT COALESCE(SUM(i.jumlah * COALESCE(i.harga, 0)), 0) FROM po JOIN po_item i ON i.po_id = po.id
        WHERE po.pemasok_id = p.id AND po.status NOT IN ('draf', 'batal')) AS total_beli,
      (SELECT COALESCE(SUM(t.jumlah), 0) FROM tagihan t WHERE t.pemasok_id = p.id AND t.batal = 0)
        - (SELECT COALESCE(SUM(b.jumlah), 0) FROM tagihan_bayar b JOIN tagihan t ON t.id = b.tagihan_id WHERE t.pemasok_id = p.id AND t.batal = 0) AS hutang
    FROM pemasok p WHERE (? = '' OR p.nama ILIKE ? ESCAPE '' OR p.kontak ILIKE ? ESCAPE '' OR p.telepon ILIKE ? ESCAPE '')
    ORDER BY p.aktif DESC, p.nama`).all(kata, `%${kata}%`, `%${kata}%`, `%${kata}%`);
}

/** Tambah pemasok (id kosong) atau ubah yang ada. Mengembalikan id. */
async function simpan(db, id, isian) {
  const d = rapikan(isian);
  const idP = parseInt(id, 10) || 0;
  if (await db.prepare('SELECT 1 AS x FROM pemasok WHERE nama = ? AND id <> ?').get(d.nama, idP)) throw new Error(`Pemasok "${d.nama}" sudah ada.`);
  const nilai = [d.nama, d.kontak, d.telepon, d.email, d.alamat, d.rekening, d.termin_hari, d.catatan];
  if (idP) {
    const lama = await ambil(db, idP);
    await db.prepare('UPDATE pemasok SET nama = ?, kontak = ?, telepon = ?, email = ?, alamat = ?, rekening = ?, termin_hari = ?, catatan = ?, aktif = ? WHERE id = ?')
      .run(...nilai, isian.aktif === undefined ? lama.aktif : (isian.aktif ? 1 : 0), idP);
    return idP;
  }
  return Number((await db.prepare('INSERT INTO pemasok (nama, kontak, telepon, email, alamat, rekening, termin_hari, catatan, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(...nilai, sekarang())).lastInsertRowid);
}

module.exports = { daftar, ambil, simpan };
