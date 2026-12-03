// Barang Rijek: barang cacat / rusak beserta nasibnya.
// Sumber:
//   retur   -> dari retur pembeli yang diterima dengan kondisi rijek (dibuat otomatis; barang ini memang
//              tidak pernah kembali ke stok bagus, jadi stok tidak diubah)
//   qc / gudang / pemasok -> ditemukan di gudang: stok bagus DIKURANGI saat dicatat
// Tindak lanjut:
//   diperbaiki -> kembali ke stok bagus (stok bertambah)
//   dijual_murah / retur_pemasok / dibuang -> keluar dari gudang, stok tidak berubah lagi
const { transaksi } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const stok = require('./layanan-stok');
const { nomorBerikut } = require('./penomoran');

const SUMBER = { retur: 'Retur pembeli', qc: 'Cacat saat QC', gudang: 'Rusak di gudang', pemasok: 'Cacat dari pemasok' };
const TINDAK = {
  baru: 'Menunggu keputusan',
  diperbaiki: 'Diperbaiki, kembali ke stok',
  dijual_murah: 'Dijual murah',
  retur_pemasok: 'Dikembalikan ke pemasok',
  dibuang: 'Dibuang / dimusnahkan',
};
const teks = (v, maks) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, maks);

/**
 * Kerugian satu catatan rijek, dalam rupiah modal:
 *   diperbaiki / dikembalikan ke pemasok -> 0 (barangnya terselamatkan)
 *   dijual murah                         -> modal dikurangi uang hasil jual
 *   dibuang / masih menunggu keputusan   -> seluruh modalnya
 */
function rugiBaris(r) {
  const modal = r.jumlah * (r.nilai || 0);
  if (r.status === 'diperbaiki' || r.status === 'retur_pemasok') return 0;
  if (r.status === 'dijual_murah') return Math.max(0, modal - (r.hasil || 0));
  return modal;
}

/** Kerugian rijek satu pesanan retur; null kalau pesanan itu tidak punya catatan rijek. */
function rugiRetur(db, orderId) {
  const baris = db.prepare('SELECT jumlah, nilai, hasil, status FROM rijek WHERE order_id = ?').all(orderId);
  return baris.length ? baris.reduce((s, r) => s + rugiBaris(r), 0) : null;
}

/** Kerugian rijek temuan gudang (bukan dari retur pembeli) yang dicatat pada bulan itu ("2026-11"). */
function rugiGudang(db, bulan, idPerusahaan = 0) {
  const p = parseInt(idPerusahaan, 10) || 0;
  const baris = db.prepare("SELECT r.jumlah, r.nilai, r.hasil, r.status FROM rijek r JOIN barang b ON b.id = r.barang_id WHERE r.sumber <> 'retur' AND r.tanggal LIKE ? AND (? = 0 OR b.perusahaan_id = ?)").all(`${bulan}%`, p, p);
  return {
    catatan: baris.length,
    pcs: baris.reduce((s, r) => s + r.jumlah, 0),
    rugi: baris.reduce((s, r) => s + rugiBaris(r), 0),
    menunggu: baris.filter((r) => r.status === 'baru').length,
  };
}

function ambil(db, id) {
  const r = db.prepare('SELECT * FROM rijek WHERE id = ?').get(id);
  if (!r) throw new Error('Catatan rijek tidak ditemukan.');
  return r;
}

function daftar(db, { status = '', sumber = '', cari = '', dari = '', sampai = '', denganNilai = false, perusahaan: idP = 0 } = {}) {
  const syarat = []; const nilai = [];
  const p0 = parseInt(idP, 10) || 0;
  if (p0 > 0) { syarat.push('b.perusahaan_id = ?'); nilai.push(p0); }
  require('./waktu').syaratTanggal('r.tanggal', dari, sampai, syarat, nilai);
  if (TINDAK[status]) { syarat.push('r.status = ?'); nilai.push(status); }
  if (SUMBER[sumber]) { syarat.push('r.sumber = ?'); nilai.push(sumber); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) { syarat.push('(b.kode LIKE ? OR r.nomor LIKE ? OR r.alasan LIKE ? OR r.referensi LIKE ?)'); nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`, `%${kata}%`); }
  const baris = db.prepare(`SELECT r.id, r.nomor, r.tanggal, r.barang_id, b.kode, r.jumlah, r.sumber, r.order_id, r.referensi, r.alasan, r.nilai, r.hasil,
      r.status, r.tindak_catatan, r.tindak_oleh, r.tindak_pada, r.dibuat_oleh,
      (SELECT COUNT(*) FROM rijek_foto f WHERE f.rijek_id = r.id) AS foto
    FROM rijek r JOIN barang b ON b.id = r.barang_id ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''}
    ORDER BY (r.status = 'baru') DESC, r.id DESC LIMIT 500`).all(...nilai);
  for (const r of baris) {
    r.nama_sumber = SUMBER[r.sumber] || r.sumber;
    r.nama_status = TINDAK[r.status] || r.status;
    if (denganNilai) { r.total_nilai = r.jumlah * (r.nilai || 0); r.rugi = rugiBaris(r); } else delete r.nilai;
  }
  const hitung = db.prepare(`SELECT r.status, COUNT(*) AS catatan, COALESCE(SUM(r.jumlah), 0) AS pcs, COALESCE(SUM(r.jumlah * COALESCE(r.nilai, 0)), 0) AS nilai
    FROM rijek r JOIN barang b ON b.id = r.barang_id WHERE (? = 0 OR b.perusahaan_id = ?) GROUP BY r.status`).all(p0, p0);
  const ringkas = {};
  for (const k of Object.keys(TINDAK)) {
    const h = hitung.find((x) => x.status === k) || { catatan: 0, pcs: 0, nilai: 0 };
    ringkas[k] = denganNilai ? { catatan: h.catatan, pcs: h.pcs, nilai: h.nilai } : { catatan: h.catatan, pcs: h.pcs };
  }
  return { baris, ringkas };
}

function sisip(db, { barangId, jumlah, sumber, orderId = null, referensi = '', alasan = '', tanggal }, oleh) {
  const b = stok.ambilBarang(db, barangId);
  const tgl = tanggal || hariIni();
  // Mengembalikan fungsi penyimpan: pemanggil menyiapkan nomor dokumennya dulu, karena cara mengambil
  // nomor berbeda antara di dalam dan di luar transaksi (transaksi tidak bisa bersarang).
  return (nomor) => Number(db.prepare(`INSERT INTO rijek (nomor, tanggal, barang_id, jumlah, sumber, order_id, referensi, alasan, nilai, status, dibuat_oleh, dibuat)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'baru', ?, ?)`).run(nomor, tgl, b.id, jumlah, sumber, orderId, teks(referensi, 80), teks(alasan, 300), b.modal || 0, oleh, sekarang()).lastInsertRowid);
}

/** Catat barang rijek yang ditemukan di gudang (bukan dari retur pembeli). Stok bagus berkurang. */
function catat(db, { kode, barang_id, jumlah, sumber, alasan = '', referensi = '', tanggal, perusahaan_id }, oleh = '') {
  if (!SUMBER[sumber] || sumber === 'retur') throw new Error('Pilih sumber: cacat saat QC, rusak di gudang, atau cacat dari pemasok.');
  const n = Number(jumlah);
  if (!Number.isInteger(n) || n <= 0 || n > 100000) throw new Error('Jumlah harus angka bulat lebih dari 0.');
  if (teks(alasan, 300).length < 3) throw new Error('Tulis alasan / jenis kerusakannya.');
  if (tanggal && !/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal))) throw new Error('Tanggal tidak sah.');
  let idBarang = parseInt(barang_id, 10) || 0;
  if (!idBarang) {
    const b = stok.cariBarang(db, kode, require('./layanan-perusahaan').untukDokumen(db, perusahaan_id));
    if (!b) throw new Error(`Barang "${kode || ''}" tidak ada di daftar stok.`);
    idBarang = b.id;
  }
  const buat = sisip(db, { barangId: idBarang, jumlah: n, sumber, alasan, referensi, tanggal }, oleh);
  const nomor = nomorBerikut(db, 'rijek', tanggal || hariIni());
  return transaksi(db, () => {
    const id = buat(nomor);
    stok.catatMutasi(db, idBarang, -n, 'rijek', `${nomor}: ${teks(alasan, 150)}`, oleh);
    return id;
  });
}

/**
 * Samakan catatan rijek dengan keadaan retur satu pesanan. Dipanggil setiap kali retur dicatat,
 * diubah, atau dihapus. Dijalankan DI DALAM transaksi pemanggil.
 *   retur rijek  -> pastikan ada catatan rijek untuk tiap barang di pesanan itu
 *   bukan rijek  -> buang catatan rijek pesanan itu yang belum ditindaklanjuti
 */
function sinkronRetur(db, orderId, oleh = '') {
  const o = db.prepare('SELECT id, no_pesanan, resi, retur_kondisi, retur_catatan, retur_diterima_pada FROM orders WHERE id = ?').get(orderId);
  if (!o) return;
  if (o.retur_kondisi !== 'rijek') {
    db.prepare("DELETE FROM rijek WHERE order_id = ? AND status = 'baru'").run(orderId);
    return;
  }
  if (db.prepare('SELECT 1 AS x FROM rijek WHERE order_id = ?').get(orderId)) return;
  const tgl = String(o.retur_diterima_pada || '').slice(0, 10) || hariIni();
  for (const [idBarang, jumlah] of stok.kebutuhanOrder(db, orderId)) {
    // Nomor diambil langsung dari tabel penghitung (tanpa transaksi sendiri) karena kita sudah di dalam transaksi.
    const nomor = nomorBerikut(db, 'rijek', tgl, { dalamTransaksi: true });
    sisip(db, { barangId: idBarang, jumlah, sumber: 'retur', orderId, referensi: o.resi || o.no_pesanan, alasan: o.retur_catatan || 'Retur pembeli, kondisi rijek', tanggal: tgl }, oleh)(nomor);
  }
}

/**
 * Putuskan nasib barang rijek. `jumlah` boleh sebagian: sisanya tetap menunggu sebagai catatan baru.
 */
function tindak(db, id, { status, catatan = '', jumlah, hasil }, oleh = '') {
  if (!TINDAK[status] || status === 'baru') throw new Error('Pilih tindak lanjut.');
  // Uang hasil jual hanya berlaku untuk "dijual murah"; dipakai menghitung rugi yang sebenarnya.
  let uang = null;
  if (status === 'dijual_murah' && hasil !== undefined && hasil !== null && hasil !== '') {
    uang = Math.round(Number(hasil));
    if (!(uang >= 0)) throw new Error('Uang hasil jual tidak boleh minus.');
  }
  const r = ambil(db, id);
  if (r.status !== 'baru') throw new Error('Catatan ini sudah ditindaklanjuti.');
  const n = jumlah === undefined || jumlah === null || jumlah === '' ? r.jumlah : Number(jumlah);
  if (!Number.isInteger(n) || n <= 0 || n > r.jumlah) throw new Error(`Jumlah harus 1 sampai ${r.jumlah}.`);
  const nomorSisa = n < r.jumlah ? nomorBerikut(db, 'rijek', hariIni()) : null;
  return transaksi(db, () => {
    if (nomorSisa) {
      db.prepare(`INSERT INTO rijek (nomor, tanggal, barang_id, jumlah, sumber, order_id, referensi, alasan, nilai, status, dibuat_oleh, dibuat)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'baru', ?, ?)`).run(nomorSisa, r.tanggal, r.barang_id, r.jumlah - n, r.sumber, r.order_id, r.referensi, r.alasan, r.nilai, r.dibuat_oleh, sekarang());
      db.prepare('UPDATE rijek SET jumlah = ? WHERE id = ?').run(n, id);
    }
    if (status === 'diperbaiki') stok.catatMutasi(db, r.barang_id, n, 'rijek_perbaikan', `${r.nomor}: selesai diperbaiki`, oleh);
    db.prepare('UPDATE rijek SET status = ?, hasil = ?, tindak_catatan = ?, tindak_oleh = ?, tindak_pada = ? WHERE id = ?')
      .run(status, uang, teks(catatan, 300), oleh, sekarang(), id);
    return true;
  });
}

/** Batalkan tindak lanjut (kembali "menunggu keputusan"). Kalau tadinya diperbaiki, stoknya dikurangi lagi. */
function batalTindak(db, id, oleh = '') {
  const r = ambil(db, id);
  if (r.status === 'baru') throw new Error('Catatan ini belum ditindaklanjuti.');
  return transaksi(db, () => {
    if (r.status === 'diperbaiki') stok.catatMutasi(db, r.barang_id, -r.jumlah, 'batal_rijek', `${r.nomor}: tindak lanjut dibatalkan`, oleh);
    db.prepare("UPDATE rijek SET status = 'baru', hasil = NULL, tindak_catatan = NULL, tindak_oleh = NULL, tindak_pada = NULL WHERE id = ?").run(id);
    return true;
  });
}

/** Hapus catatan yang keliru (hanya yang belum ditindaklanjuti dan bukan dari retur). Stoknya dikembalikan. */
function hapus(db, id, oleh = '') {
  const r = ambil(db, id);
  if (r.sumber === 'retur') throw new Error('Catatan dari retur pembeli mengikuti menu Retur. Ubah atau hapus returnya di sana.');
  if (r.status !== 'baru') throw new Error('Batalkan dulu tindak lanjutnya.');
  return transaksi(db, () => {
    stok.catatMutasi(db, r.barang_id, r.jumlah, 'batal_rijek', `${r.nomor}: catatan rijek dihapus`, oleh);
    db.prepare('DELETE FROM rijek WHERE id = ?').run(id);
    return true;
  });
}

/**
 * Retur rijek yang dicatat SEBELUM menu Barang Rijek ada belum punya catatan rijek. Fungsi ini
 * membuatkannya (sekali saja; yang sudah punya dilewati). Dipanggil saat aplikasi dinyalakan.
 */
function lengkapiDariRetur(db) {
  const kurang = db.prepare("SELECT o.id FROM orders o WHERE o.retur_kondisi = 'rijek' AND NOT EXISTS (SELECT 1 FROM rijek r WHERE r.order_id = o.id)").all();
  for (const o of kurang) transaksi(db, () => sinkronRetur(db, o.id, 'otomatis'));
  return kurang.length;
}

module.exports = { SUMBER, TINDAK, daftar, catat, sinkronRetur, tindak, batalTindak, hapus, rugiBaris, rugiRetur, rugiGudang, lengkapiDariRetur };
