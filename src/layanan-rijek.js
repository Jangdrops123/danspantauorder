// Barang Rijek: barang cacat / rusak beserta nasibnya.
// Sumber:
//   retur   -> dari retur pembeli yang diterima dengan kondisi rijek (dibuat otomatis; barang ini memang
//              tidak pernah kembali ke stok bagus, jadi stok tidak diubah)
//   qc / gudang / pemasok -> ditemukan di gudang: stok bagus DIKURANGI saat dicatat
// Tindak lanjut:
//   diperbaiki -> kembali ke stok bagus (stok bertambah)
//   dijual_murah / retur_pemasok / dibuang -> keluar dari gudang, stok tidak berubah lagi
const { transaksi, kunciBaris, denganKunci } = require('./db');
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
const teks = require('./teks');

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
async function rugiRetur(db, orderId) {
  const baris = await db.prepare('SELECT jumlah, nilai, hasil, status FROM rijek WHERE order_id = ?').all(orderId);
  return baris.length ? baris.reduce((s, r) => s + rugiBaris(r), 0) : null;
}

/** Kerugian rijek temuan gudang (bukan dari retur pembeli) yang dicatat pada bulan itu ("2026-11"). */
async function rugiGudang(db, bulan, idPerusahaan = 0) {
  const p = parseInt(idPerusahaan, 10) || 0;
  const baris = await db.prepare("SELECT r.jumlah, r.nilai, r.hasil, r.status FROM rijek r JOIN barang b ON b.id = r.barang_id WHERE r.sumber <> 'retur' AND r.tanggal ILIKE ? ESCAPE '' AND (? = 0 OR b.perusahaan_id = ?)").all(`${bulan}%`, p, p);
  return {
    catatan: baris.length,
    pcs: baris.reduce((s, r) => s + r.jumlah, 0),
    rugi: baris.reduce((s, r) => s + rugiBaris(r), 0),
    menunggu: baris.filter((r) => r.status === 'baru').length,
  };
}

async function ambil(db, id) {
  const r = await db.prepare('SELECT * FROM rijek WHERE id = ?').get(id);
  if (!r) throw new Error('Catatan rijek tidak ditemukan.');
  return r;
}

async function daftar(db, { status = '', sumber = '', cari = '', dari = '', sampai = '', denganNilai = false, perusahaan: idP = 0 } = {}) {
  const syarat = []; const nilai = [];
  const p0 = parseInt(idP, 10) || 0;
  if (p0 > 0) { syarat.push('b.perusahaan_id = ?'); nilai.push(p0); }
  require('./waktu').syaratTanggal('r.tanggal', dari, sampai, syarat, nilai);
  if (TINDAK[status]) { syarat.push('r.status = ?'); nilai.push(status); }
  if (SUMBER[sumber]) { syarat.push('r.sumber = ?'); nilai.push(sumber); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) { syarat.push('(b.kode ILIKE ? ESCAPE \'\' OR r.nomor ILIKE ? ESCAPE \'\' OR r.alasan ILIKE ? ESCAPE \'\' OR r.referensi ILIKE ? ESCAPE \'\')'); nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`, `%${kata}%`); }
  const baris = await db.prepare(`SELECT r.id, r.nomor, r.tanggal, r.barang_id, b.kode, r.jumlah, r.sumber, r.order_id, r.referensi, r.alasan, r.nilai, r.hasil,
      r.status, r.tindak_catatan, r.tindak_oleh, r.tindak_pada, r.dibuat_oleh,
      (SELECT COUNT(*) FROM rijek_foto f WHERE f.rijek_id = r.id) AS foto
    FROM rijek r JOIN barang b ON b.id = r.barang_id ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''}
    ORDER BY (r.status = 'baru') DESC, r.id DESC LIMIT 5000`).all(...nilai);
  for (const r of baris) {
    r.nama_sumber = SUMBER[r.sumber] || r.sumber;
    r.nama_status = TINDAK[r.status] || r.status;
    if (denganNilai) { r.total_nilai = r.jumlah * (r.nilai || 0); r.rugi = rugiBaris(r); } else delete r.nilai;
  }
  const hitung = await db.prepare(`SELECT r.status, COUNT(*) AS catatan, COALESCE(SUM(r.jumlah), 0) AS pcs, COALESCE(SUM(r.jumlah * COALESCE(r.nilai, 0)), 0) AS nilai
    FROM rijek r JOIN barang b ON b.id = r.barang_id WHERE (? = 0 OR b.perusahaan_id = ?) GROUP BY r.status`).all(p0, p0);
  const ringkas = {};
  for (const k of Object.keys(TINDAK)) {
    const h = hitung.find((x) => x.status === k) || { catatan: 0, pcs: 0, nilai: 0 };
    ringkas[k] = denganNilai ? { catatan: h.catatan, pcs: h.pcs, nilai: h.nilai } : { catatan: h.catatan, pcs: h.pcs };
  }
  return { baris, ringkas };
}

async function sisip(db, { barangId, jumlah, sumber, orderId = null, referensi = '', alasan = '', tanggal }, oleh) {
  const b = await stok.ambilBarang(db, barangId);
  const tgl = tanggal || hariIni();
  // Mengembalikan fungsi penyimpan: pemanggil menyiapkan nomor dokumennya dulu, karena cara mengambil
  // nomor berbeda antara di dalam dan di luar transaksi (transaksi tidak bisa bersarang).
  return async (nomor) => Number((await db.prepare(`INSERT INTO rijek (nomor, tanggal, barang_id, jumlah, sumber, order_id, referensi, alasan, nilai, status, dibuat_oleh, dibuat)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'baru', ?, ?)`).run(nomor, tgl, b.id, jumlah, sumber, orderId, teks(referensi, 80), teks(alasan, 300), b.modal || 0, oleh, sekarang())).lastInsertRowid);
}

/** Catat barang rijek yang ditemukan di gudang (bukan dari retur pembeli). Stok bagus berkurang. */
async function catat(db, { kode, barang_id, jumlah, sumber, alasan = '', referensi = '', tanggal, perusahaan_id }, oleh = '') {
  if (!SUMBER[sumber] || sumber === 'retur') throw new Error('Pilih sumber: cacat saat QC, rusak di gudang, atau cacat dari pemasok.');
  const n = Number(jumlah);
  if (!Number.isInteger(n) || n <= 0 || n > 100000) throw new Error('Jumlah harus angka bulat lebih dari 0.');
  if (teks(alasan, 300).length < 3) throw new Error('Tulis alasan / jenis kerusakannya.');
  if (tanggal && !/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal))) throw new Error('Tanggal tidak sah.');
  let idBarang = parseInt(barang_id, 10) || 0;
  if (!idBarang) {
    const b = await stok.cariBarang(db, kode, await require('./layanan-perusahaan').untukDokumen(db, perusahaan_id));
    if (!b) throw new Error(`Barang "${kode || ''}" tidak ada di daftar stok.`);
    idBarang = b.id;
  }
  const buat = await sisip(db, { barangId: idBarang, jumlah: n, sumber, alasan, referensi, tanggal }, oleh);
  const nomor = await nomorBerikut(db, 'rijek', tanggal || hariIni());
  return transaksi(db, async () => {
    const id = await buat(nomor);
    await stok.catatMutasi(db, idBarang, -n, 'rijek', `${nomor}: ${teks(alasan, 150)}`, oleh);
    return id;
  });
}

/**
 * Samakan catatan rijek dengan keadaan retur satu pesanan. Dipanggil setiap kali retur dicatat,
 * diubah, atau dihapus. Dijalankan DI DALAM transaksi pemanggil.
 *   retur rijek  -> pastikan ada catatan rijek untuk tiap barang di pesanan itu
 *   bukan rijek  -> buang catatan rijek pesanan itu yang belum ditindaklanjuti
 */
async function sinkronRetur(db, orderId, oleh = '') {
  return denganKunci(db, 'orders', orderId, async () => {
    const o = await db.prepare('SELECT id, no_pesanan, resi, retur_kondisi, retur_catatan, retur_diterima_pada FROM orders WHERE id = ?').get(orderId);
    if (!o) return;
    if (o.retur_kondisi !== 'rijek') {
      await db.prepare("DELETE FROM rijek WHERE order_id = ? AND status = 'baru'").run(orderId);
      return;
    }
    if (await db.prepare('SELECT 1 AS x FROM rijek WHERE order_id = ?').get(orderId)) return;
    const tgl = String(o.retur_diterima_pada || '').slice(0, 10) || hariIni();
    for (const [idBarang, jumlah] of await stok.kebutuhanOrder(db, orderId)) {
      // Nomor diambil langsung dari tabel penghitung (tanpa transaksi sendiri) karena kita sudah di dalam transaksi.
      const nomor = await nomorBerikut(db, 'rijek', tgl, { dalamTransaksi: true });
      await (await sisip(db, { barangId: idBarang, jumlah, sumber: 'retur', orderId, referensi: o.resi || o.no_pesanan, alasan: o.retur_catatan || 'Retur pembeli, kondisi rijek', tanggal: tgl }, oleh))(nomor);
    }
  });
}

/**
 * Putuskan nasib barang rijek. `jumlah` boleh sebagian: sisanya tetap menunggu sebagai catatan baru.
 */
async function tindak(db, id, { status, catatan = '', jumlah, hasil }, oleh = '') {
  if (!TINDAK[status] || status === 'baru') throw new Error('Pilih tindak lanjut.');
  // Uang hasil jual hanya berlaku untuk "dijual murah"; dipakai menghitung rugi yang sebenarnya.
  let uang = null;
  if (status === 'dijual_murah' && hasil !== undefined && hasil !== null && hasil !== '') {
    uang = Math.round(Number(hasil));
    if (!(uang >= 0)) throw new Error('Uang hasil jual tidak boleh minus.');
  }
  // Cek yang sama dijalankan dua kali: di luar hanya supaya nomor sisa tidak terbuang (nomor diambil di luar tx),
  // lalu di bawah kunci atas baris yang dibaca ulang; yang dipakai hanya hasil bacaan di bawah kunci.
  const periksa = (r) => {
    if (r.status !== 'baru') throw new Error('Catatan ini sudah ditindaklanjuti.');
    const n = jumlah === undefined || jumlah === null || jumlah === '' ? r.jumlah : Number(jumlah);
    if (!Number.isInteger(n) || n <= 0 || n > r.jumlah) throw new Error(`Jumlah harus 1 sampai ${r.jumlah}.`);
    return n;
  };
  const awal = await ambil(db, id);
  const nomorAwal = periksa(awal) < awal.jumlah ? await nomorBerikut(db, 'rijek', hariIni()) : null;
  return transaksi(db, async () => {
    await kunciBaris(db, 'rijek', awal.id);
    const r = await ambil(db, id);
    const n = periksa(r);
    const nomorSisa = n < r.jumlah ? nomorAwal || await nomorBerikut(db, 'rijek', hariIni()) : null;
    if (nomorSisa) {
      await db.prepare(`INSERT INTO rijek (nomor, tanggal, barang_id, jumlah, sumber, order_id, referensi, alasan, nilai, status, dibuat_oleh, dibuat)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'baru', ?, ?)`).run(nomorSisa, r.tanggal, r.barang_id, r.jumlah - n, r.sumber, r.order_id, r.referensi, r.alasan, r.nilai, r.dibuat_oleh, sekarang());
      await db.prepare('UPDATE rijek SET jumlah = ? WHERE id = ?').run(n, id);
    }
    if (status === 'diperbaiki') await stok.catatMutasi(db, r.barang_id, n, 'rijek_perbaikan', `${r.nomor}: selesai diperbaiki`, oleh);
    await db.prepare('UPDATE rijek SET status = ?, hasil = ?, tindak_catatan = ?, tindak_oleh = ?, tindak_pada = ? WHERE id = ?')
      .run(status, uang, teks(catatan, 300), oleh, sekarang(), id);
    return true;
  });
}

/** Batalkan tindak lanjut (kembali "menunggu keputusan"). Kalau tadinya diperbaiki, stoknya dikurangi lagi. */
async function batalTindak(db, id, oleh = '') {
  return denganKunci(db, 'rijek', id, async () => {
    const r = await ambil(db, id);
    if (r.status === 'baru') throw new Error('Catatan ini belum ditindaklanjuti.');
    return transaksi(db, async () => {
      if (r.status === 'diperbaiki') await stok.catatMutasi(db, r.barang_id, -r.jumlah, 'batal_rijek', `${r.nomor}: tindak lanjut dibatalkan`, oleh);
      await db.prepare("UPDATE rijek SET status = 'baru', hasil = NULL, tindak_catatan = NULL, tindak_oleh = NULL, tindak_pada = NULL WHERE id = ?").run(id);
      return true;
    });
  });
}

/** Hapus catatan yang keliru (hanya yang belum ditindaklanjuti dan bukan dari retur). Stoknya dikembalikan. */
async function hapus(db, id, oleh = '') {
  return denganKunci(db, 'rijek', id, async () => {
    const r = await ambil(db, id);
    if (r.sumber === 'retur') throw new Error('Catatan dari retur pembeli mengikuti menu Retur. Ubah atau hapus returnya di sana.');
    if (r.status !== 'baru') throw new Error('Batalkan dulu tindak lanjutnya.');
    return transaksi(db, async () => {
      await stok.catatMutasi(db, r.barang_id, r.jumlah, 'batal_rijek', `${r.nomor}: catatan rijek dihapus`, oleh);
      await db.prepare('DELETE FROM rijek WHERE id = ?').run(id);
      return true;
    });
  });
}

/**
 * Retur rijek yang dicatat SEBELUM menu Barang Rijek ada belum punya catatan rijek. Fungsi ini
 * membuatkannya (sekali saja; yang sudah punya dilewati). Dipanggil saat aplikasi dinyalakan.
 */
async function lengkapiDariRetur(db) {
  const kurang = await db.prepare("SELECT o.id FROM orders o WHERE o.retur_kondisi = 'rijek' AND NOT EXISTS (SELECT 1 FROM rijek r WHERE r.order_id = o.id)").all();
  for (const o of kurang) await transaksi(db, async () => await sinkronRetur(db, o.id, 'otomatis'));
  return kurang.length;
}

module.exports = { SUMBER, TINDAK, daftar, catat, sinkronRetur, tindak, batalTindak, hapus, rugiBaris, rugiRetur, rugiGudang, lengkapiDariRetur };
