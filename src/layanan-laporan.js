// Halaman Laporan: Pembelian PO, Penjualan Kasir, Stok Masuk & Keluar, Penjualan Marketplace dalam SATU bentuk data,
// supaya layar, Excel, PDF, dan gambar selalu memakai angka yang sama. Ringkasan dihitung dari semua data periode;
// rincian dibatasi `batas` baris (layar 500, Excel 20.000).
const XLSX = require('xlsx');
const po = require('./layanan-po');
const { syaratTanggal, sekarang } = require('./waktu');
const { syaratLingkup } = require('./layanan-perusahaan');

const JENIS = {
  po: { judul: 'Pembelian PO', izin: 'purchase-order' },
  kasir: { judul: 'Penjualan Kasir', izin: 'kasir-laporan' },
  stok: { judul: 'Stok Masuk & Keluar', izin: 'mutasi' },
  marketplace: { judul: 'Penjualan Marketplace', izin: 'pesanan' },
};

// Salinan nama di public/js/hal-stok.js (layar Stok); di sini untuk kolom Jenis dan rekap di Excel / PDF.
const NAMA_MUTASI = {
  masuk: 'Barang masuk', opname: 'Hitung fisik / koreksi', keluar: 'Diambil untuk pesanan', keluar_manual: 'Keluar manual', pos: 'Terjual di kasir', batal_pos: 'Pembatalan penjualan kasir', batal_keluar: 'Batal diambil',
  paket_sisa: 'Paket sisa (cancel) kembali', retur_baik: 'Retur baik kembali', batal_kembali: 'Pembatalan pengembalian',
  batal_masuk: 'Pembatalan barang masuk', rijek: 'Dipindah ke barang rijek', rijek_perbaikan: 'Rijek selesai diperbaiki',
  batal_rijek: 'Pembatalan catatan rijek', retur_pemasok: 'Dikembalikan ke pemasok', batal_retur_pemasok: 'Pembatalan retur ke pemasok',
  transfer_keluar: 'Transfer ke perusahaan lain', transfer_masuk: 'Transfer dari perusahaan lain', batal_transfer: 'Pembatalan transfer',
};

const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;
const angka = (label, nilai) => ({ label, nilai: Number(nilai) || 0, format: 'angka' });
const rupiah = (label, nilai) => ({ label, nilai: Math.round(Number(nilai) || 0), format: 'rupiah' });
const k = (kunci, judul, format = 'teks') => ({ kunci, judul, format });
/** Syarat WHERE tanggal (inklusif) untuk kolom tanggal "YYYY-MM-DD" hasil `ekspresi`. */
function saringTanggal(ekspresi, dari, sampai) { const s = []; const n = []; syaratTanggal(ekspresi, dari, sampai, s, n); return { sql: s.join(' AND '), nilai: n }; }

function laporanPo(db, { dari, sampai, perusahaan, batas }) {
  const t = saringTanggal('p.tanggal', dari, sampai);
  const p0 = parseInt(perusahaan, 10) || 0;
  const ids = db.prepare(`SELECT p.id FROM po p WHERE p.status <> 'draf' AND ${t.sql} AND (? = 0 OR p.perusahaan_id = ?) ORDER BY p.tanggal DESC, p.id DESC`)
    .all(...t.nilai, p0, p0).map((r) => r.id);
  const semua = ids.map((id) => po.detail(db, id)); // status dan barang datang = keadaan saat laporan dibuat
  const sah = semua.filter((p) => p.status !== 'batal');
  return {
    ringkasan: [angka('PO terbit', sah.length), rupiah('Nilai dipesan', sah.reduce((s, p) => s + p.total_nilai, 0)),
      rupiah('Nilai sudah datang', sah.reduce((s, p) => s + p.nilai_diterima, 0)), angka('PO masih menunggu', sah.filter((p) => ['dipesan', 'sebagian'].includes(p.status)).length),
      angka('PO dibatalkan', semua.length - sah.length)],
    kolom: [k('nomor', 'Nomor'), k('tanggal', 'Tanggal'), k('pemasok', 'Pemasok'), k('induk', 'Susulan dari'), k('status', 'Status'), k('dipesan', 'Dipesan (pcs)', 'angka'), k('datang', 'Datang (pcs)', 'angka'), k('nilai', 'Nilai', 'rupiah')],
    total_baris: semua.length,
    baris: semua.slice(0, batas).map((p) => ({ nomor: p.nomor, tanggal: p.tanggal, pemasok: p.pemasok.nama, induk: p.induk ? p.induk.nomor : '', status: p.nama_status, dipesan: p.total_pcs, datang: p.total_diterima, nilai: p.total_nilai })),
  };
}

function laporanKasir(db, { dari, sampai, perusahaan, denganHpp, batas }) {
  const t = saringTanggal('substr(j.waktu, 1, 10)', dari, sampai);
  const L = syaratLingkup(perusahaan, 'j.');
  const dari_ = `FROM pos_jual j WHERE ${t.sql}${L ? ` AND ${L}` : ''}`;
  const r = db.prepare(`SELECT SUM(j.batal_pada IS NULL) AS transaksi, SUM(j.batal_pada IS NOT NULL) AS batal,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL THEN j.total END), 0) AS nilai, COALESCE(SUM(CASE WHEN j.batal_pada IS NULL THEN j.total_qty END), 0) AS qty,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL AND j.cara_bayar = 'tunai' THEN j.total END), 0) AS tunai,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL AND j.cara_bayar <> 'tunai' THEN j.total END), 0) AS transfer,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL THEN j.hpp END), 0) AS hpp, COUNT(*) AS semua ${dari_}`).get(...t.nilai);
  const ringkasan = [angka('Transaksi', r.transaksi), angka('Dibatalkan', r.batal), rupiah('Total penjualan', r.nilai), angka('Barang terjual (qty)', r.qty), rupiah('Tunai', r.tunai), rupiah('Transfer', r.transfer)];
  if (denganHpp) ringkasan.push(rupiah('HPP', r.hpp), rupiah('Laba kotor', r.nilai - r.hpp));
  const kolom = [k('nomor', 'Nomor'), k('waktu', 'Waktu'), k('toko', 'Toko'), k('kasir', 'Kasir'), k('pelanggan', 'Pelanggan'), k('qty', 'Qty', 'angka'), k('total', 'Total', 'rupiah'), k('bayar', 'Cara bayar'), k('status', 'Status')];
  if (denganHpp) kolom.push(k('hpp', 'HPP', 'rupiah'));
  const baris = db.prepare(`SELECT j.nomor, substr(j.waktu, 1, 16) AS waktu, (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko, j.kasir, j.pelanggan,
      j.total_qty AS qty, j.total, j.cara_bayar AS bayar, CASE WHEN j.batal_pada IS NULL THEN 'Sah' ELSE 'Batal' END AS status, j.hpp
    ${dari_} ORDER BY j.waktu DESC LIMIT ?`).all(...t.nilai, batas);
  if (!denganHpp) for (const b of baris) delete b.hpp;
  return { ringkasan, kolom, baris, total_baris: r.semua };
}

function laporanStok(db, { dari, sampai, perusahaan, batas }) {
  const t = saringTanggal('substr(m.pada, 1, 10)', dari, sampai);
  const p0 = parseInt(perusahaan, 10) || 0;
  const dari_ = `FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id WHERE ${t.sql} AND (? = 0 OR b.perusahaan_id = ?)`;
  const nilai = [...t.nilai, p0, p0];
  const perJenis = db.prepare(`SELECT m.jenis, SUM(m.jumlah) AS bersih, COUNT(*) AS n ${dari_} GROUP BY m.jenis ORDER BY m.jenis`).all(...nilai);
  const total = perJenis.reduce((s, r) => s + r.bersih, 0);
  return {
    ringkasan: [angka('Perubahan stok bersih (pcs)', total), angka('Catatan keluar-masuk', perJenis.reduce((s, r) => s + r.n, 0))],
    rekap: { judul: 'Per jenis', kolom: [{ judul: 'Jenis', format: 'teks' }, { judul: 'Perubahan bersih (pcs)', format: 'angka' }, { judul: 'Catatan', format: 'angka' }],
      baris: perJenis.map((r) => [NAMA_MUTASI[r.jenis] || r.jenis, r.bersih, r.n]) },
    kolom: [k('waktu', 'Waktu'), k('barang', 'Barang'), k('jenis', 'Jenis'), k('jumlah', 'Jumlah (pcs)', 'angka'), k('catatan', 'Catatan'), k('oleh', 'Oleh')],
    total_baris: perJenis.reduce((s, r) => s + r.n, 0),
    baris: db.prepare(`SELECT substr(m.pada, 1, 16) AS waktu, b.kode AS barang, m.jenis, m.jumlah, m.catatan, m.oleh ${dari_} ORDER BY m.pada DESC, m.id DESC LIMIT ?`)
      .all(...nilai, batas).map((r) => ({ ...r, jenis: NAMA_MUTASI[r.jenis] || r.jenis, oleh: r.oleh || 'otomatis' })),
  };
}

function laporanMarketplace(db, { dari, sampai, perusahaan, batas }) {
  // Tanggal pesanan masuk; pesanan tanpa waktu dari marketplace memakai waktu dicatat di aplikasi.
  const t = saringTanggal("substr(COALESCE(NULLIF(o.waktu_pesanan, ''), o.dibuat), 1, 10)", dari, sampai);
  const L = syaratLingkup(perusahaan, 'o.');
  const dari_ = `FROM orders o WHERE ${t.sql}${L ? ` AND ${L}` : ''}`;
  const BATAL = "(o.mp_batal = 1 OR o.status = 'batal')";
  const BELUM = `(o.mp_belum_bayar = 1 AND NOT ${BATAL})`;
  const BERSIH = `NOT ${BATAL} AND NOT (o.mp_belum_bayar = 1)`;
  const r = db.prepare(`SELECT COUNT(*) AS pesanan, COALESCE(SUM(CASE WHEN ${BERSIH} THEN o.total END), 0) AS bersih,
      SUM(${BATAL}) AS batal, SUM(${BELUM}) AS belum, SUM(o.status = 'retur' OR o.mp_retur = 1) AS retur ${dari_}`).get(...t.nilai);
  const rekap = db.prepare(`SELECT o.marketplace, COALESCE((SELECT x.nama FROM toko x WHERE x.id = o.toko_id), '-') AS toko, COUNT(*) AS n, SUM(o.total) AS nilai
    ${dari_} AND ${BERSIH} GROUP BY o.marketplace, o.toko_id ORDER BY nilai DESC`).all(...t.nilai);
  return {
    ringkasan: [angka('Pesanan', r.pesanan), rupiah('Nilai bersih', r.bersih), angka('Batal', r.batal), angka('Belum dibayar', r.belum), angka('Retur', r.retur)],
    rekap: { judul: 'Per marketplace dan toko (tanpa batal dan belum dibayar)', kolom: [{ judul: 'Marketplace', format: 'teks' }, { judul: 'Toko', format: 'teks' }, { judul: 'Pesanan', format: 'angka' }, { judul: 'Nilai', format: 'rupiah' }],
      baris: rekap.map((x) => [x.marketplace, x.toko, x.n, x.nilai]) },
    kolom: [k('no', 'No. pesanan'), k('tanggal', 'Tanggal'), k('marketplace', 'Marketplace'), k('toko', 'Toko'), k('barang', 'Barang'), k('total', 'Total', 'rupiah'), k('status', 'Status'), k('tanda', 'Tanda')],
    total_baris: r.pesanan,
    baris: db.prepare(`SELECT o.no_pesanan AS no, substr(COALESCE(NULLIF(o.waktu_pesanan, ''), o.dibuat), 1, 16) AS tanggal, o.marketplace,
        (SELECT x.nama FROM toko x WHERE x.id = o.toko_id) AS toko, (SELECT group_concat(i.sku || ' x' || i.jumlah, ', ') FROM order_items i WHERE i.order_id = o.id) AS barang,
        o.total, o.status, CASE WHEN ${BATAL} THEN 'Batal' WHEN ${BELUM} THEN 'Belum dibayar' WHEN o.status = 'retur' OR o.mp_retur = 1 THEN 'Retur' ELSE '' END AS tanda
      ${dari_} ORDER BY tanggal DESC LIMIT ?`).all(...t.nilai, batas),
  };
}

const PEMBUAT = { po: laporanPo, kasir: laporanKasir, stok: laporanStok, marketplace: laporanMarketplace };

/** Satu laporan dalam bentuk seragam (lihat rancangan §5.1). */
function laporan(db, jenis, { dari, sampai, perusahaan = 0, denganHpp = false, batas = 500 } = {}) {
  if (!Object.hasOwn(JENIS, jenis)) throw new Error('Jenis laporan tidak dikenal.');
  if (!TANGGAL.test(String(dari || '')) || !TANGGAL.test(String(sampai || '')) || dari > sampai) throw new Error('Pilih periode laporan.');
  const isi = PEMBUAT[jenis](db, { dari, sampai, perusahaan, denganHpp, batas });
  return { jenis, judul: JENIS[jenis].judul, periode: { dari, sampai }, dicetak: sekarang(), ...isi, terpotong: isi.total_baris > isi.baris.length };
}

/** Excel dua lembar: "Ringkasan" (judul, perusahaan, periode, ringkasan, rekap) dan "Rincian" (semua baris laporan). */
function bukuExcel(lap, { perusahaan = 'Semua perusahaan' } = {}) {
  const ringkas = [[lap.judul], [perusahaan], [`Periode ${lap.periode.dari} s/d ${lap.periode.sampai}`], [`Dibuat ${lap.dicetak}`], [], ...lap.ringkasan.map((r) => [r.label, r.nilai])];
  if (lap.terpotong) ringkas.push([`Rincian terpotong: ${lap.baris.length} dari ${lap.total_baris} baris (perkecil periodenya untuk rincian lengkap)`]);
  if (lap.rekap) ringkas.push([], [lap.rekap.judul], lap.rekap.kolom.map((x) => x.judul), ...lap.rekap.baris);
  const rinci = [lap.kolom.map((x) => x.judul), ...lap.baris.map((b) => lap.kolom.map((x) => b[x.kunci] ?? ''))];
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(ringkas), 'Ringkasan');
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(rinci), 'Rincian');
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { JENIS, NAMA_MUTASI, laporan, bukuExcel };
