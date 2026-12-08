// Pembelian > Pengajuan: permintaan beli dari gudang / produksi yang menunggu persetujuan.
//   diajukan  -> menunggu keputusan
//   disetujui -> boleh dibuatkan PO
//   ditolak   -> selesai, tidak dibeli
//   jadi_po   -> sudah dibuatkan PO
//   batal     -> ditarik oleh pembuatnya
const { transaksi, denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const stok = require('./layanan-stok');
const { nomorBerikut } = require('./penomoran');

const STATUS = { diajukan: 'Menunggu persetujuan', disetujui: 'Disetujui', ditolak: 'Ditolak', jadi_po: 'Sudah jadi PO', batal: 'Dibatalkan' };
const teks = require('./teks');

/**
 * Rapikan daftar barang dari formulir: [{ kode, jumlah, harga?, catatan? }] -> Map idBarang -> isi.
 * Dipakai juga oleh PO dan Retur ke Pemasok. Kode yang belum terdaftar dibuat sebagai barang baru.
 */
async function rapikanBarang(db, items, { hargaWajib = false, denganHarga = false, perusahaan: milik } = {}) {
  if (!Array.isArray(items)) throw new Error('Daftar barang tidak sah.');
  if (items.length > 500) throw new Error('Maksimal 500 baris barang dalam satu dokumen.');
  const hasil = new Map();
  for (const it of items) {
    const mentah = String((it && it.kode) || '');
    if (!mentah.trim()) continue;
    const kode = stok.pecahSku(mentah)[0];
    if (!kode || mentah.includes('+') || kode.length > 80) throw new Error(`Kode barang "${mentah}" tidak sah (tanpa tanda +, maksimal 80 karakter).`);
    const jumlah = Number(it.jumlah);
    if (!Number.isInteger(jumlah) || jumlah <= 0 || jumlah > 1000000) throw new Error(`Jumlah untuk "${kode}" harus angka bulat lebih dari 0.`);
    let harga = null;
    if (denganHarga && it.harga !== undefined && it.harga !== null && it.harga !== '') {
      harga = Math.round(Number(it.harga));
      if (!(harga >= 0)) throw new Error(`Harga untuk "${kode}" tidak sah.`);
    }
    if (hargaWajib && !(harga > 0)) throw new Error(`Isi harga beli untuk "${kode}".`);
    const idBarang = await stok.pastikanBarang(db, kode, milik);
    const ada = hasil.get(idBarang);
    hasil.set(idBarang, { jumlah: (ada ? ada.jumlah : 0) + jumlah, harga: harga ?? (ada ? ada.harga : null), catatan: teks(it.catatan, 120) || (ada ? ada.catatan : ''), rijek_id: parseInt(it.rijek_id, 10) || (ada ? ada.rijek_id : null) || null });
  }
  if (!hasil.size) throw new Error('Isi minimal satu barang.');
  return hasil;
}

function tanggalSah(t, wajib = true) {
  const s = String(t || '');
  if (!s) { if (wajib) return hariIni(); return null; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error('Tanggal tidak sah.');
  return s;
}

async function ambilKepala(db, id) {
  const p = await db.prepare('SELECT * FROM pengajuan WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p) throw new Error('Pengajuan tidak ditemukan.');
  return p;
}

async function detail(db, id) {
  const p = await ambilKepala(db, id);
  p.nama_status = STATUS[p.status] || p.status;
  p.items = await db.prepare(`SELECT i.barang_id, b.kode, i.jumlah, i.catatan,
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = b.id), 0) AS stok
    FROM pengajuan_item i JOIN barang b ON b.id = i.barang_id WHERE i.pengajuan_id = ? ORDER BY i.id`).all(p.id);
  p.total_pcs = p.items.reduce((s, i) => s + i.jumlah, 0);
  p.nomor_po = p.po_id ? (await db.prepare('SELECT nomor FROM po WHERE id = ?').get(p.po_id) || {}).nomor || '(draf)' : null;
  return p;
}

async function daftar(db, { status = '', perusahaan: idP = 0 } = {}) {
  const p = parseInt(idP, 10) || 0;
  const baris = await db.prepare(`SELECT p.id, p.nomor, p.tanggal, p.catatan, p.status, p.dibuat_oleh, p.diputus_oleh, p.catatan_putus, p.po_id,
      (SELECT COUNT(*) FROM pengajuan_item i WHERE i.pengajuan_id = p.id) AS jenis,
      (SELECT COALESCE(SUM(i.jumlah), 0) FROM pengajuan_item i WHERE i.pengajuan_id = p.id) AS total_pcs
    FROM pengajuan p WHERE (? = 0 OR p.perusahaan_id = ?) ${STATUS[status] ? 'AND p.status = ?' : ''} ORDER BY (p.status = 'diajukan') DESC, p.id DESC LIMIT 300`).all(p, p, ...(STATUS[status] ? [status] : []));
  const hitung = Object.fromEntries(Object.keys(STATUS).map((k) => [k, 0]));
  for (const r of await db.prepare('SELECT status, COUNT(*) AS n FROM pengajuan WHERE (? = 0 OR perusahaan_id = ?) GROUP BY status').all(p, p)) hitung[r.status] = r.n;
  return { baris: baris.map((b) => ({ ...b, nama_status: STATUS[b.status] || b.status })), hitung };
}

/** Saran isi pengajuan: barang yang kurang untuk orderan masuk atau stoknya menipis. */
async function saran(db, idPerusahaan = 0) {
  return (await stok.daftarStok(db, { perusahaan: idPerusahaan })).baris.filter((b) => b.aktif && (b.kurang > 0 || b.menipis)).map((b) => {
    // Cukupi kekurangan orderan, lalu isi sampai dua kali stok minimum.
    const jumlah = Math.max(b.kurang, b.dibutuhkan + b.stok_min * 2 - b.stok, 1);
    return { kode: b.kode, jumlah, catatan: b.kurang ? `kurang ${b.kurang} untuk orderan masuk` : `stok ${b.stok}, minimum ${b.stok_min}` };
  });
}

async function buat(db, isian, oleh = '') {
  const tanggal = tanggalSah(isian.tanggal);
  const catatan = teks(isian.catatan, 300);
  // Barang dirapikan dulu supaya kesalahan isian tidak menghabiskan nomor dokumen.
  const milik = await require('./layanan-perusahaan').untukDokumen(db, isian.perusahaan_id);
  await transaksi(db, async () => await rapikanBarang(db, isian.items, { perusahaan: milik }));
  const nomor = await nomorBerikut(db, 'pengajuan', tanggal);
  return transaksi(db, async () => {
    const items = await rapikanBarang(db, isian.items, { perusahaan: milik });
    const id = Number((await db.prepare("INSERT INTO pengajuan (nomor, tanggal, catatan, status, dibuat_oleh, dibuat, perusahaan_id) VALUES (?, ?, ?, 'diajukan', ?, ?, ?)")
      .run(nomor, tanggal, catatan, oleh, sekarang(), milik)).lastInsertRowid);
    const tambah = db.prepare('INSERT INTO pengajuan_item (pengajuan_id, barang_id, jumlah, catatan) VALUES (?, ?, ?, ?)');
    for (const [idBarang, it] of items) await tambah.run(id, idBarang, it.jumlah, it.catatan);
    return id;
  });
}

/** Setujui atau tolak. Penolakan wajib diberi alasan. */
async function putuskan(db, id, { setuju, catatan = '' }, oleh = '') {
  return denganKunci(db, 'pengajuan', id, async () => {
    const p = await ambilKepala(db, id);
    if (p.status !== 'diajukan') throw new Error('Pengajuan ini sudah diputuskan.');
    const alasan = teks(catatan, 300);
    if (!setuju && alasan.length < 3) throw new Error('Tulis alasan penolakan.');
    await db.prepare('UPDATE pengajuan SET status = ?, diputus_oleh = ?, diputus_pada = ?, catatan_putus = ? WHERE id = ?')
      .run(setuju ? 'disetujui' : 'ditolak', oleh, sekarang(), alasan, p.id);
    return true;
  });
}

/** Tarik pengajuan yang belum diputuskan. */
async function batalkan(db, id) {
  return denganKunci(db, 'pengajuan', id, async () => {
    const p = await ambilKepala(db, id);
    if (p.status !== 'diajukan') throw new Error('Hanya pengajuan yang masih menunggu yang bisa dibatalkan.');
    await db.prepare("UPDATE pengajuan SET status = 'batal' WHERE id = ?").run(p.id);
    return true;
  });
}

module.exports = { STATUS, rapikanBarang, tanggalSah, daftar, detail, saran, buat, putuskan, batalkan };
