// Modul Laporan: 4 kelompok (Inventaris, Pembelian, Penjualan Marketplace, Penjualan Offline) dalam SATU bentuk data,
// supaya layar, Excel, PDF, dan gambar selalu memakai angka yang sama. Ringkasan dihitung dari semua data periode;
// rincian dibatasi `batas` baris (layar 5.000, Excel 20.000).
const XLSX = require('xlsx');
const po = require('./layanan-po');
const { syaratTanggal, sekarang, hariIni } = require('./waktu');
const { syaratLingkup } = require('./layanan-perusahaan');

const KELOMPOK = { inventaris: 'Inventaris', pembelian: 'Pembelian', marketplace: 'Penjualan Marketplace', offline: 'Penjualan Offline' };
// Urutan di sini = urutan tab. snapshot = keadaan saat ini, tanpa periode.
const JENIS = {
  'posisi-stok': { judul: 'Posisi Stok', izin: 'stok', kelompok: 'inventaris', snapshot: true },
  'stok-menipis': { judul: 'Stok Menipis', izin: 'stok', kelompok: 'inventaris', snapshot: true },
  mutasi: { judul: 'Kartu Stok & Mutasi', izin: 'mutasi', kelompok: 'inventaris' },
  opname: { judul: 'Riwayat & Selisih Opname', izin: 'opname', kelompok: 'inventaris' },
  'beli-barang': { judul: 'Pembelian per Barang', izin: 'purchase-order', kelompok: 'pembelian' },
  'beli-pemasok': { judul: 'Pembelian per Pemasok', izin: 'purchase-order', kelompok: 'pembelian' },
  'beli-perusahaan': { judul: 'Pembelian per Perusahaan', izin: 'purchase-order', kelompok: 'pembelian' },
  po: { judul: 'Status PO & Penerimaan', izin: 'purchase-order', kelompok: 'pembelian' },
  'mp-barang': { judul: 'Penjualan per Barang', izin: 'pesanan', kelompok: 'marketplace' },
  marketplace: { judul: 'Penjualan per Toko', izin: 'pesanan', kelompok: 'marketplace' },
  'mp-perusahaan': { judul: 'Penjualan per Perusahaan', izin: 'pesanan', kelompok: 'marketplace' },
  'mp-batal': { judul: 'Pesanan Batal & Gagal Kirim', izin: 'pesanan', kelompok: 'marketplace' },
  'mp-retur': { judul: 'Retur Marketplace', izin: 'retur', kelompok: 'marketplace' },
  'pos-barang': { judul: 'Penjualan per Barang', izin: 'kasir-laporan', kelompok: 'offline' },
  'pos-pelanggan': { judul: 'Penjualan per Pelanggan', izin: 'kasir-laporan', kelompok: 'offline' },
  kasir: { judul: 'Penjualan per Kasir & Shift', izin: 'kasir-laporan', kelompok: 'offline' },
  'pos-kategori': { judul: 'Penjualan per Kategori', izin: 'kasir-laporan', kelompok: 'offline' },
};
const ALIAS = { stok: 'mutasi' }; // kunci lama halaman Laporan pertama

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

// Filter laporan (id bilangan bulat hasil parseInt, aman disisipkan): toko & pelanggan (penjualan), pemasok (pembelian).
const saringToko = (o, a) => (o.toko ? ` AND ${a}toko_id = ${o.toko}` : '');
const saringJual = (o, a = 'j.') => saringToko(o, a) + (o.pelanggan ? ` AND ${a}pelanggan_id = ${o.pelanggan}` : '');
const saringPemasok = (o) => (o.pemasok ? ` AND p.pemasok_id = ${o.pemasok}` : '');

/** "2× · 2026-12-04" = jumlah kiriman terposting dan tanggal terakhirnya; '-' bila belum ada. */
function teksPenerimaan(p) {
  const ada = p.penerimaan.filter((t) => t.status === 'selesai');
  return ada.length ? `${ada.length}× · ${ada.map((t) => t.tanggal).sort().pop()}` : '-';
}

/**
 * Baris PO (terbit, tidak batal, tanggal PO di periode) per barang: dipesan, datang (semua penerimaan terposting,
 * kapan pun), nilai = harga × jumlah di PO (sebelum PPN tambahan), nilai datang dibatasi jumlah pesanan.
 */
async function barisBeli(db, { dari, sampai, perusahaan, ...o }) {
  const t = saringTanggal('p.tanggal', dari, sampai);
  const p0 = parseInt(perusahaan, 10) || 0;
  return db.prepare(`SELECT p.id AS po_id, b.kode AS barang, s.nama AS pemasok, (SELECT x.nama FROM perusahaan x WHERE x.id = p.perusahaan_id) AS perusahaan,
      i.jumlah, COALESCE(i.harga, 0) AS harga,
      COALESCE((SELECT SUM(ti.jumlah) FROM terima_item ti JOIN terima r ON r.id = ti.terima_id WHERE r.po_id = p.id AND r.status = 'selesai' AND ti.barang_id = i.barang_id), 0) AS datang
    FROM po_item i JOIN po p ON p.id = i.po_id JOIN barang b ON b.id = i.barang_id JOIN pemasok s ON s.id = p.pemasok_id
    WHERE p.status NOT IN ('draf', 'batal') AND ${t.sql} AND (? = 0 OR p.perusahaan_id = ?)${saringPemasok(o)}`).all(...t.nilai, p0, p0);
}

/** Rekap pembelian dikelompokkan menurut `kunci` (barang / pemasok / perusahaan), nilai terbesar dulu. */
function laporanBeli(kunci, judulKunci) {
  return async (db, opsi) => {
    const semua = await barisBeli(db, opsi);
    const peta = new Map();
    for (const r of semua) {
      const g = peta.get(r[kunci]) || { [kunci]: r[kunci], po: new Set(), dipesan: 0, datang: 0, nilai: 0, nilai_datang: 0 };
      g.po.add(r.po_id); g.dipesan += r.jumlah; g.datang += r.datang; g.nilai += r.jumlah * r.harga; g.nilai_datang += Math.min(r.datang, r.jumlah) * r.harga;
      peta.set(r[kunci], g);
    }
    const baris = [...peta.values()].map((g) => ({ ...g, po: g.po.size })).sort((a, b) => b.nilai - a.nilai || String(a[kunci]).localeCompare(String(b[kunci])));
    return {
      ringkasan: [angka('PO', new Set(semua.map((r) => r.po_id)).size), angka('Dipesan (pcs)', semua.reduce((s, r) => s + r.jumlah, 0)),
        rupiah('Nilai barang', semua.reduce((s, r) => s + r.jumlah * r.harga, 0)), rupiah('Nilai barang datang', semua.reduce((s, r) => s + Math.min(r.datang, r.jumlah) * r.harga, 0))],
      kolom: [k(kunci, judulKunci), k('po', 'PO', 'angka'), k('dipesan', 'Dipesan (pcs)', 'angka'), k('datang', 'Datang (pcs)', 'angka'), k('nilai', 'Nilai barang', 'rupiah'), k('nilai_datang', 'Nilai datang', 'rupiah')],
      baris: baris.slice(0, opsi.batas), total_baris: baris.length,
    };
  };
}

async function laporanPo(db, { dari, sampai, perusahaan, batas, ...o }) {
  const t = saringTanggal('p.tanggal', dari, sampai);
  const p0 = parseInt(perusahaan, 10) || 0;
  const ids = (await db.prepare(`SELECT p.id FROM po p WHERE p.status <> 'draf' AND ${t.sql} AND (? = 0 OR p.perusahaan_id = ?)${saringPemasok(o)} ORDER BY p.tanggal DESC, p.id DESC`)
    .all(...t.nilai, p0, p0)).map((r) => r.id);
  const semua = [];
  for (const id of ids) semua.push(await po.detail(db, id)); // status dan barang datang = keadaan saat laporan dibuat
  const sah = semua.filter((p) => p.status !== 'batal');
  return {
    ringkasan: [angka('PO terbit', sah.length), rupiah('Nilai dipesan', sah.reduce((s, p) => s + p.total_nilai, 0)),
      rupiah('Nilai sudah datang', sah.reduce((s, p) => s + p.nilai_diterima, 0)), angka('PO masih menunggu', sah.filter((p) => ['dipesan', 'sebagian'].includes(p.status)).length),
      angka('PO dibatalkan', semua.length - sah.length)],
    kolom: [k('nomor', 'Nomor'), k('tanggal', 'Tanggal'), k('pemasok', 'Pemasok'), k('induk', 'Susulan dari'), k('status', 'Status'), k('dipesan', 'Dipesan (pcs)', 'angka'), k('datang', 'Datang (pcs)', 'angka'), k('penerimaan', 'Penerimaan'), k('nilai', 'Nilai', 'rupiah')],
    total_baris: semua.length,
    baris: semua.slice(0, batas).map((p) => ({ nomor: p.nomor, tanggal: p.tanggal, pemasok: p.pemasok.nama, induk: p.induk ? p.induk.nomor : '', status: p.nama_status, dipesan: p.total_pcs, datang: p.total_diterima, penerimaan: teksPenerimaan(p), nilai: p.total_nilai })),
  };
}

async function laporanPosisiStok(db, { perusahaan, denganHpp, batas }) {
  const p0 = parseInt(perusahaan, 10) || 0;
  const dari_ = `FROM barang b WHERE b.dihapus_pada IS NULL AND b.jenis <> 'bundle' AND (? = 0 OR b.perusahaan_id = ?)`;
  const STOK = 'COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = b.id), 0)';
  const r = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(${STOK}), 0) AS pcs, COALESCE(SUM(GREATEST(${STOK}, 0) * b.modal), 0) AS nilai ${dari_}`).get(p0, p0);
  const ringkasan = [angka('Jenis barang', r.n), angka('Total stok (pcs)', r.pcs)];
  if (denganHpp) ringkasan.push(rupiah('Nilai stok', r.nilai));
  const kolom = [k('barang', 'Barang'), k('perusahaan', 'Perusahaan'), k('rak', 'Rak'), k('stok', 'Stok (pcs)', 'angka')];
  if (denganHpp) kolom.push(k('hpp', 'HPP', 'rupiah'), k('nilai', 'Nilai', 'rupiah'));
  const baris = await db.prepare(`SELECT b.kode AS barang, (SELECT p.nama FROM perusahaan p WHERE p.id = b.perusahaan_id) AS perusahaan,
      TRIM(COALESCE((SELECT l.kode FROM lokasi l WHERE l.id = b.lokasi_id), '') || COALESCE(' + ' || (SELECT string_agg((l2.kode)::text, ', ' ORDER BY x.lokasi_id) FROM barang_lokasi_lain x JOIN lokasi l2 ON l2.id = x.lokasi_id WHERE x.barang_id = b.id), '')) AS rak,
      ${STOK} AS stok, b.modal AS hpp, GREATEST(${STOK}, 0) * b.modal AS nilai ${dari_} ORDER BY b.kode LIMIT ?`).all(p0, p0, batas);
  if (!denganHpp) for (const b of baris) { delete b.hpp; delete b.nilai; }
  return { ringkasan, kolom, baris, total_baris: r.n };
}

async function laporanStokMenipis(db, { perusahaan, batas }) {
  const p0 = parseInt(perusahaan, 10) || 0;
  const semua = (await db.prepare(`SELECT * FROM (SELECT b.kode AS barang, COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = b.id), 0) AS stok, b.stok_min AS minimum
      FROM barang b WHERE b.dihapus_pada IS NULL AND b.aktif = 1 AND b.jenis <> 'bundle' AND b.stok_min > 0 AND (? = 0 OR b.perusahaan_id = ?))
    WHERE stok <= minimum ORDER BY (minimum - stok) DESC, barang`).all(p0, p0)).map((b) => ({ ...b, kurang: b.minimum - b.stok }));
  return {
    ringkasan: [angka('Barang menipis', semua.length), angka('Total kurang (pcs)', semua.reduce((s, b) => s + b.kurang, 0))],
    kolom: [k('barang', 'Barang'), k('stok', 'Stok (pcs)', 'angka'), k('minimum', 'Stok minimum', 'angka'), k('kurang', 'Kurang (pcs)', 'angka')],
    baris: semua.slice(0, batas), total_baris: semua.length,
  };
}

async function laporanOpname(db, { dari, sampai, perusahaan, batas }) {
  const t = saringTanggal('o.tanggal', dari, sampai);
  const p0 = parseInt(perusahaan, 10) || 0;
  // Hanya dokumen selesai (yang sudah mengubah stok); barang yang tidak dihitung = tanpa selisih.
  const semua = await db.prepare(`SELECT o.nomor, o.tanggal, COUNT(i.hitung) AS dihitung,
      COALESCE(SUM(CASE WHEN i.hitung > i.stok_sistem THEN i.hitung - i.stok_sistem END), 0) AS lebih,
      COALESCE(SUM(CASE WHEN i.hitung < i.stok_sistem THEN i.hitung - i.stok_sistem END), 0) AS kurang,
      SUM((i.hitung IS NOT NULL AND i.hitung <> i.stok_sistem)::int) AS selisih
    FROM opname o JOIN opname_item i ON i.opname_id = o.id WHERE o.status = 'selesai' AND ${t.sql} AND (? = 0 OR o.perusahaan_id = ?)
    GROUP BY o.id ORDER BY o.tanggal DESC, o.id DESC`).all(...t.nilai, p0, p0);
  const jumlah = (kunci) => semua.reduce((s, o) => s + o[kunci], 0);
  return {
    ringkasan: [angka('Dokumen selesai', semua.length), angka('Barang selisih', jumlah('selisih')), angka('Selisih lebih (pcs)', jumlah('lebih')), angka('Selisih kurang (pcs)', jumlah('kurang'))],
    kolom: [k('nomor', 'Nomor'), k('tanggal', 'Tanggal'), k('dihitung', 'Barang dihitung', 'angka'), k('selisih', 'Barang selisih', 'angka'), k('lebih', 'Selisih lebih (pcs)', 'angka'), k('kurang', 'Selisih kurang (pcs)', 'angka')],
    baris: semua.slice(0, batas), total_baris: semua.length,
  };
}

/** FROM item penjualan kasir yang sah (tidak batal) di periode dan lingkup. */
function dariItemKasir({ dari, sampai, perusahaan, ...o }) {
  const t = saringTanggal('substr(j.waktu, 1, 10)', dari, sampai);
  const L = syaratLingkup(perusahaan, 'j.');
  return { sql: `FROM pos_jual_item i JOIN pos_jual j ON j.id = i.jual_id LEFT JOIN barang b ON b.id = i.barang_id WHERE j.batal_pada IS NULL AND ${t.sql}${L ? ` AND ${L}` : ''}${saringJual(o)}`, nilai: t.nilai };
}

/** Rekap penjualan kasir per `kelompokSql` (ekspresi SQL); HPP item = per baris (lihat layanan-pos). */
function laporanKasirPer(kelompokSql, kunci, judulKunci) {
  return async (db, opsi) => {
    const d = dariItemKasir(opsi);
    const semua = (await db.prepare(`SELECT ${kelompokSql} AS kunci, SUM(i.jumlah) AS pcs, SUM(i.harga * i.jumlah) AS omzet, SUM(i.hpp) AS hpp, COUNT(DISTINCT j.id) AS transaksi
      ${d.sql} GROUP BY kunci ORDER BY omzet DESC, kunci`).all(...d.nilai)).map(({ kunci: x, ...r }) => ({ [kunci]: x, ...r }));
    const omzet = semua.reduce((s, r) => s + r.omzet, 0); const hpp = semua.reduce((s, r) => s + r.hpp, 0);
    const ringkasan = [angka(judulKunci, semua.length), angka('Terjual (pcs)', semua.reduce((s, r) => s + r.pcs, 0)), rupiah('Omzet', omzet)];
    if (opsi.denganHpp) ringkasan.push(rupiah('HPP', hpp), rupiah('Laba kotor', omzet - hpp));
    const kolom = [k(kunci, judulKunci), k('transaksi', 'Transaksi', 'angka'), k('pcs', 'Terjual (pcs)', 'angka'), k('omzet', 'Omzet', 'rupiah')];
    if (opsi.denganHpp) kolom.push(k('hpp', 'HPP', 'rupiah')); else for (const r of semua) delete r.hpp;
    return { ringkasan, kolom, baris: semua.slice(0, opsi.batas), total_baris: semua.length };
  };
}

/** Kelompok pelanggan: terdaftar per id; nama bebas tanpa beda huruf besar/kecil dan spasi; kosong = "Tanpa nama". */
function kelompokPelanggan(idPelanggan, namaBebas, namaTerdaftar) {
  const nama = String(namaBebas || '').replace(/\s+/g, ' ').trim();
  if (idPelanggan) return { kunci: `#${idPelanggan}`, tampil: namaTerdaftar || nama };
  return { kunci: nama.toLowerCase(), tampil: nama ? `${nama} (belum terdaftar)` : 'Tanpa nama' };
}

async function laporanPelanggan(db, opsi) {
  // Pelanggan terdaftar per id. Nama lama (diketik bebas di kasir) dikelompokkan tanpa beda huruf besar/kecil dan spasi,
  // ditandai "(belum terdaftar)"; kosong = "Tanpa nama".
  const t = saringTanggal('substr(j.waktu, 1, 10)', opsi.dari, opsi.sampai);
  const L = syaratLingkup(opsi.perusahaan, 'j.');
  const peta = new Map();
  for (const r of await db.prepare(`SELECT j.pelanggan, j.pelanggan_id, (SELECT p.nama FROM pelanggan p WHERE p.id = j.pelanggan_id) AS terdaftar, j.total, j.total_qty, j.waktu
      FROM pos_jual j WHERE j.batal_pada IS NULL AND ${t.sql}${L ? ` AND ${L}` : ''}${saringJual(opsi)} ORDER BY j.waktu`).all(...t.nilai)) {
    const { kunci, tampil } = kelompokPelanggan(r.pelanggan_id, r.pelanggan, r.terdaftar);
    const g = peta.get(kunci) || { kunci, pelanggan: tampil, transaksi: 0, pcs: 0, omzet: 0, terakhir: '' };
    g.transaksi++; g.pcs += r.total_qty; g.omzet += r.total; g.terakhir = r.waktu.slice(0, 16);
    peta.set(kunci, g);
  }
  const semua = [...peta.values()].sort((a, b) => b.omzet - a.omzet);
  return {
    ringkasan: [angka('Pelanggan', semua.filter((g) => g.pelanggan !== 'Tanpa nama').length), angka('Transaksi', semua.reduce((s, g) => s + g.transaksi, 0)), rupiah('Omzet', semua.reduce((s, g) => s + g.omzet, 0))],
    kolom: [k('pelanggan', 'Pelanggan'), k('transaksi', 'Transaksi', 'angka'), k('pcs', 'Terjual (pcs)', 'angka'), k('omzet', 'Omzet', 'rupiah'), k('terakhir', 'Terakhir belanja')],
    baris: semua.slice(0, opsi.batas), total_baris: semua.length,
  };
}

async function laporanKasir(db, { dari, sampai, perusahaan, denganHpp, batas, ...o }) {
  const t = saringTanggal('substr(j.waktu, 1, 10)', dari, sampai);
  const L = syaratLingkup(perusahaan, 'j.');
  const dari_ = `FROM pos_jual j WHERE ${t.sql}${L ? ` AND ${L}` : ''}${saringJual(o)}`;
  const r = await db.prepare(`SELECT SUM((j.batal_pada IS NULL)::int) AS transaksi, SUM((j.batal_pada IS NOT NULL)::int) AS batal,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL THEN j.total END), 0) AS nilai, COALESCE(SUM(CASE WHEN j.batal_pada IS NULL THEN j.total_qty END), 0) AS qty,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL AND j.cara_bayar = 'tunai' THEN j.total END), 0) AS tunai,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL AND j.cara_bayar <> 'tunai' THEN j.total END), 0) AS transfer,
      COALESCE(SUM(CASE WHEN j.batal_pada IS NULL THEN j.hpp END), 0) AS hpp, COUNT(*) AS semua ${dari_}`).get(...t.nilai);
  const ringkasan = [angka('Transaksi', r.transaksi), angka('Dibatalkan', r.batal), rupiah('Total penjualan', r.nilai), angka('Barang terjual (qty)', r.qty), rupiah('Tunai', r.tunai), rupiah('Transfer', r.transfer)];
  if (denganHpp) ringkasan.push(rupiah('HPP', r.hpp), rupiah('Laba kotor', r.nilai - r.hpp));
  const kolom = [k('nomor', 'Nomor'), k('waktu', 'Waktu'), k('toko', 'Toko'), k('kasir', 'Kasir'), k('pelanggan', 'Pelanggan'), k('qty', 'Qty', 'angka'), k('total', 'Total', 'rupiah'), k('bayar', 'Cara bayar'), k('status', 'Status')];
  if (denganHpp) kolom.push(k('hpp', 'HPP', 'rupiah'));
  const baris = await db.prepare(`SELECT j.id, j.nomor, substr(j.waktu, 1, 16) AS waktu, (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko, j.kasir, j.pelanggan,
      j.total_qty AS qty, j.total, j.cara_bayar AS bayar, CASE WHEN j.batal_pada IS NULL THEN 'Sah' ELSE 'Batal' END AS status, j.hpp
    ${dari_} ORDER BY j.waktu DESC LIMIT ?`).all(...t.nilai, batas);
  if (!denganHpp) for (const b of baris) delete b.hpp;
  // Rekap per giliran jaga yang dibuka di periode ini.
  const tj = saringTanggal('substr(g.buka_pada, 1, 10)', dari, sampai);
  const Lg = syaratLingkup(perusahaan, 'g.');
  const shift = await db.prepare(`SELECT g.kasir, (SELECT t.nama FROM toko t WHERE t.id = g.toko_id) AS toko, substr(g.buka_pada, 1, 16) AS buka, substr(g.tutup_pada, 1, 16) AS tutup,
      (SELECT COUNT(*) FROM pos_jual x WHERE x.jaga_id = g.id AND x.batal_pada IS NULL${saringJual(o, 'x.')}) AS transaksi,
      (SELECT COALESCE(SUM(x.total), 0) FROM pos_jual x WHERE x.jaga_id = g.id AND x.batal_pada IS NULL${saringJual(o, 'x.')}) AS total, g.selisih
    FROM pos_jaga g WHERE ${tj.sql}${Lg ? ` AND ${Lg}` : ''}${saringToko(o, 'g.')} ORDER BY g.buka_pada DESC`).all(...tj.nilai);
  const rekap = { judul: 'Per kasir & giliran jaga', kolom: [{ judul: 'Kasir', format: 'teks' }, { judul: 'Toko', format: 'teks' }, { judul: 'Buka', format: 'teks' }, { judul: 'Tutup', format: 'teks' },
    { judul: 'Transaksi', format: 'angka' }, { judul: 'Total', format: 'rupiah' }, { judul: 'Selisih laci', format: 'rupiah' }],
  baris: shift.filter((g) => !o.pelanggan || g.transaksi > 0).map((g) => [g.kasir || '-', g.toko, g.buka, g.tutup || 'masih jaga', g.transaksi, g.total, g.selisih ?? 0]) };
  return { ringkasan, rekap, kolom, baris, total_baris: r.semua };
}

/**
 * Rincian laporan offline: nota sah (terbaru dulu) beserta barangnya, sesuai periode dan filter. Dipakai layar
 * (buka-tutup), PDF, gambar, dan lembar Excel "Rincian Barang". Berhenti menambah nota begitu barangnya lewat `batas` baris.
 */
async function notaOffline(db, { dari, sampai, perusahaan, denganHpp, batas, ...o }) {
  const t = saringTanggal('substr(j.waktu, 1, 10)', dari, sampai);
  const L = syaratLingkup(perusahaan, 'j.');
  const kepala = await db.prepare(`SELECT j.id, j.nomor, substr(j.waktu, 1, 16) AS waktu, j.kasir, j.cara_bayar AS bayar, j.total, j.pelanggan, j.pelanggan_id,
      (SELECT p.nama FROM pelanggan p WHERE p.id = j.pelanggan_id) AS terdaftar
    FROM pos_jual j WHERE j.batal_pada IS NULL AND ${t.sql}${L ? ` AND ${L}` : ''}${saringJual(o)} ORDER BY j.waktu DESC, j.id DESC LIMIT ?`).all(...t.nilai, batas + 1); // tiap nota minimal 1 barang
  const item = new Map();
  for (const i of kepala.length ? await db.prepare(`SELECT i.jual_id, COALESCE(i.nama, i.kode) AS nama, i.jumlah AS qty, i.harga, i.hpp
      FROM pos_jual_item i WHERE i.jual_id = ANY(?::bigint[]) ORDER BY i.id`).all(kepala.map((n) => n.id)) : []) {
    const b = { nama: i.nama, qty: i.qty, harga: i.harga, subtotal: i.harga * i.qty };
    if (denganHpp) Object.assign(b, { hpp: i.hpp, laba: b.subtotal - i.hpp });
    item.set(i.jual_id, [...(item.get(i.jual_id) || []), b]);
  }
  const nota = []; let jumlah = 0;
  for (const n of kepala) {
    const barang = item.get(n.id) || [];
    if (jumlah + barang.length > batas) return { nota, nota_terpotong: true };
    jumlah += barang.length;
    const { kunci, tampil } = kelompokPelanggan(n.pelanggan_id, n.pelanggan, n.terdaftar);
    nota.push({ id: n.id, nomor: n.nomor, waktu: n.waktu, kasir: n.kasir, bayar: n.bayar, total: n.total, kunci, pelanggan: tampil, barang });
  }
  return { nota, nota_terpotong: kepala.length > batas };
}

async function laporanStok(db, { dari, sampai, perusahaan, batas }) {
  const t = saringTanggal('substr(m.pada, 1, 10)', dari, sampai);
  const p0 = parseInt(perusahaan, 10) || 0;
  const dari_ = `FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id WHERE ${t.sql} AND (? = 0 OR b.perusahaan_id = ?)`;
  const nilai = [...t.nilai, p0, p0];
  const perJenis = await db.prepare(`SELECT m.jenis, SUM(m.jumlah) AS bersih, COUNT(*) AS n ${dari_} GROUP BY m.jenis ORDER BY m.jenis`).all(...nilai);
  const total = perJenis.reduce((s, r) => s + r.bersih, 0);
  return {
    ringkasan: [angka('Perubahan stok bersih (pcs)', total), angka('Catatan keluar-masuk', perJenis.reduce((s, r) => s + r.n, 0))],
    rekap: { judul: 'Per jenis', kolom: [{ judul: 'Jenis', format: 'teks' }, { judul: 'Perubahan bersih (pcs)', format: 'angka' }, { judul: 'Catatan', format: 'angka' }],
      baris: perJenis.map((r) => [NAMA_MUTASI[r.jenis] || r.jenis, r.bersih, r.n]) },
    kolom: [k('waktu', 'Waktu'), k('barang', 'Barang'), k('jenis', 'Jenis'), k('jumlah', 'Jumlah (pcs)', 'angka'), k('catatan', 'Catatan'), k('oleh', 'Oleh')],
    total_baris: perJenis.reduce((s, r) => s + r.n, 0),
    baris: (await db.prepare(`SELECT substr(m.pada, 1, 16) AS waktu, b.kode AS barang, m.jenis, m.jumlah, m.catatan, m.oleh ${dari_} ORDER BY m.pada DESC, m.id DESC LIMIT ?`)
      .all(...nilai, batas)).map((r) => ({ ...r, jenis: NAMA_MUTASI[r.jenis] || r.jenis, oleh: r.oleh || 'otomatis' })),
  };
}

// Aturan pesanan marketplace (sama di semua laporan marketplace).
const TGL_PESANAN = "substr(COALESCE(NULLIF(o.waktu_pesanan, ''), o.dibuat), 1, 10)";
const SQL_BATAL = "(o.mp_batal = 1 OR o.status = 'batal')";
const SQL_BERSIH = `NOT ${SQL_BATAL} AND NOT (o.mp_belum_bayar = 1)`;
/** FROM + WHERE pesanan menurut kolom tanggal `tgl`, periode, dan lingkup perusahaan. */
function dariPesanan(tgl, { dari, sampai, perusahaan, ...o }) {
  const t = saringTanggal(tgl, dari, sampai);
  const L = syaratLingkup(perusahaan, 'o.');
  return { sql: `FROM orders o WHERE ${t.sql}${L ? ` AND ${L}` : ''}${saringToko(o, 'o.')}`, nilai: t.nilai };
}

async function laporanMpBarang(db, opsi) {
  // Per SKU seperti tercatat di pesanan: SKU gabungan "A+B" tetap satu baris (tidak dipecah).
  const d = dariPesanan(TGL_PESANAN, opsi);
  const semua = await db.prepare(`SELECT MIN(i.sku) AS barang, SUM(i.jumlah) AS pcs, COALESCE(SUM(i.harga * i.jumlah), 0) AS omzet, COUNT(DISTINCT o.id) AS pesanan
    FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.id IN (SELECT o.id ${d.sql} AND ${SQL_BERSIH}) GROUP BY lower(i.sku) ORDER BY omzet DESC, pcs DESC, lower(i.sku)`).all(...d.nilai);
  return {
    ringkasan: [angka('Pesanan bersih', (await db.prepare(`SELECT COUNT(*) AS n ${d.sql} AND ${SQL_BERSIH}`).get(...d.nilai)).n), angka('Barang terjual (pcs)', semua.reduce((s, b) => s + b.pcs, 0)), rupiah('Omzet', semua.reduce((s, b) => s + b.omzet, 0))],
    catatan: 'Per SKU seperti tercatat di pesanan: SKU gabungan "A+B" tetap satu baris. Omzet = harga barang × jumlah; barang tanpa harga di file pesanan hanya dihitung pcs-nya, jadi omzet di sini bisa lebih kecil dari Penjualan per Toko.',
    kolom: [k('barang', 'SKU'), k('pesanan', 'Pesanan', 'angka'), k('pcs', 'Terjual (pcs)', 'angka'), k('omzet', 'Omzet', 'rupiah')],
    baris: semua.slice(0, opsi.batas), total_baris: semua.length,
  };
}

async function laporanMpPerusahaan(db, opsi) {
  const d = dariPesanan(TGL_PESANAN, opsi);
  // Rincian per toko di bawah perusahaannya: perusahaan diurut omzetnya, toko diurut omzetnya di dalam perusahaan.
  const sql = d.sql.replace('FROM orders o WHERE', 'FROM orders o LEFT JOIN toko t ON t.id = o.toko_id LEFT JOIN perusahaan p ON p.id = t.perusahaan_id WHERE');
  const toko = await db.prepare(`SELECT COALESCE(p.nama, '-') AS perusahaan, COALESCE(t.nama, '-') AS toko, COUNT(*) AS pesanan, SUM(o.total) AS omzet
    ${sql} AND ${SQL_BERSIH} GROUP BY p.nama, o.toko_id, t.nama`).all(...d.nilai);
  const per = new Map();
  for (const r of toko) { const x = per.get(r.perusahaan) || { pesanan: 0, omzet: 0 }; x.pesanan += r.pesanan; x.omzet += r.omzet; per.set(r.perusahaan, x); }
  const urutP = [...per.entries()].sort((a, b) => b[1].omzet - a[1].omzet || a[0].localeCompare(b[0]));
  const posisi = new Map(urutP.map(([nama], i) => [nama, i]));
  const semua = toko.sort((a, b) => posisi.get(a.perusahaan) - posisi.get(b.perusahaan) || b.omzet - a.omzet || a.toko.localeCompare(b.toko));
  return {
    ringkasan: [angka('Pesanan bersih', semua.reduce((s, r) => s + r.pesanan, 0)), rupiah('Omzet', semua.reduce((s, r) => s + r.omzet, 0))],
    rekap: { judul: 'Per perusahaan', kolom: [{ judul: 'Perusahaan', format: 'teks' }, { judul: 'Pesanan', format: 'angka' }, { judul: 'Omzet', format: 'rupiah' }],
      baris: urutP.map(([nama, x]) => [nama, x.pesanan, x.omzet]) },
    kolom: [k('perusahaan', 'Perusahaan'), k('toko', 'Toko'), k('pesanan', 'Pesanan', 'angka'), k('omzet', 'Omzet', 'rupiah')],
    baris: semua.slice(0, opsi.batas), total_baris: semua.length,
  };
}

async function laporanMpBatal(db, opsi) {
  // Status batal saja: dibatalkan sebelum dibawa kurir, atau paket sisa yang di-scan kembali. Batal setelah dikirim = retur.
  const d = dariPesanan(TGL_PESANAN, opsi);
  const JENIS_BATAL = "CASE WHEN o.batal_gudang_pada IS NOT NULL THEN 'Paket sisa (gagal kirim)' ELSE 'Dibatalkan marketplace' END";
  const semua = await db.prepare(`SELECT o.no_pesanan AS no, substr(COALESCE(NULLIF(o.waktu_pesanan, ''), o.dibuat), 1, 16) AS tanggal, (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko,
      ${JENIS_BATAL} AS jenis, o.alasan_batal AS alasan, o.total ${d.sql} AND o.status = 'batal' ORDER BY tanggal DESC`).all(...d.nilai);
  const hitung = (j) => semua.filter((r) => r.jenis === j).length;
  return {
    ringkasan: [angka('Dibatalkan marketplace', hitung('Dibatalkan marketplace')), angka('Paket sisa (gagal kirim)', hitung('Paket sisa (gagal kirim)')), rupiah('Nilai', semua.reduce((s, r) => s + r.total, 0))],
    catatan: 'Gagal kirim = paket sisa yang di-scan kembali di gudang (tidak ada data khusus dari ekspedisi). Pesanan yang dibatalkan setelah dibawa kurir masuk laporan Retur.',
    kolom: [k('no', 'No. pesanan'), k('tanggal', 'Tanggal'), k('toko', 'Toko'), k('jenis', 'Jenis'), k('alasan', 'Alasan'), k('total', 'Total', 'rupiah')],
    baris: semua.slice(0, opsi.batas), total_baris: semua.length,
  };
}

async function laporanMpRetur(db, opsi) {
  // Periode menurut tanggal mulai retur (retur yang muncul di periode itu), bukan tanggal pesanan.
  const d = dariPesanan("substr(o.retur_sejak, 1, 10)", opsi);
  const KEADAAN = "CASE WHEN o.retur_diterima_pada IS NOT NULL THEN 'Sudah kembali' WHEN o.retur_tanpa_barang = 1 THEN 'Refund tanpa barang' ELSE 'Belum kembali' END";
  const semua = await db.prepare(`SELECT o.no_pesanan AS no, (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko, o.total, substr(o.retur_sejak, 1, 16) AS mulai,
      substr(o.retur_diterima_pada, 1, 16) AS diterima, COALESCE(o.retur_kondisi, '') AS kondisi, ${KEADAAN} AS keadaan
    ${d.sql} AND o.status = 'retur' ORDER BY o.retur_sejak DESC`).all(...d.nilai);
  const hitung = (j) => semua.filter((r) => r.keadaan === j).length;
  return {
    ringkasan: [angka('Retur', semua.length), angka('Sudah kembali', hitung('Sudah kembali')), angka('Refund tanpa barang', hitung('Refund tanpa barang')), angka('Belum kembali', hitung('Belum kembali')), rupiah('Nilai', semua.reduce((s, r) => s + r.total, 0))],
    kolom: [k('no', 'No. pesanan'), k('toko', 'Toko'), k('total', 'Total', 'rupiah'), k('mulai', 'Mulai retur'), k('keadaan', 'Keadaan'), k('diterima', 'Diterima'), k('kondisi', 'Kondisi')],
    baris: semua.slice(0, opsi.batas), total_baris: semua.length,
  };
}

async function laporanMarketplace(db, opsi) {
  // Aturan tanggal, batal, dan bersih = konstanta bersama di atas (sama dengan laporan marketplace lain).
  const { sql: dari_, nilai } = dariPesanan(TGL_PESANAN, opsi);
  const BATAL = SQL_BATAL; const BERSIH = SQL_BERSIH;
  const BELUM = `(o.mp_belum_bayar = 1 AND NOT ${BATAL})`;
  const perBarang = dari_.replace('FROM orders o WHERE', 'FROM orders o LEFT JOIN order_items i ON i.order_id = o.id WHERE');
  const r = await db.prepare(`SELECT COUNT(*) AS pesanan, COALESCE(SUM(CASE WHEN ${BERSIH} THEN o.total END), 0) AS bersih,
      SUM((${BATAL})::int) AS batal, SUM((${BELUM})::int) AS belum, SUM((o.status = 'retur' OR o.mp_retur = 1)::int) AS retur ${dari_}`).get(...nilai);
  const rekap = await db.prepare(`SELECT o.marketplace, COALESCE((SELECT x.nama FROM toko x WHERE x.id = o.toko_id), '-') AS toko, COUNT(*) AS n, SUM(o.total) AS nilai
    ${dari_} AND ${BERSIH} GROUP BY o.marketplace, o.toko_id ORDER BY nilai DESC, o.marketplace, o.toko_id NULLS FIRST`).all(...nilai);
  return {
    ringkasan: [angka('Pesanan', r.pesanan), rupiah('Nilai bersih', r.bersih), angka('Batal', r.batal), angka('Belum dibayar', r.belum), angka('Retur', r.retur)],
    rekap: { judul: 'Per marketplace dan toko (tanpa batal dan belum dibayar)', kolom: [{ judul: 'Marketplace', format: 'teks' }, { judul: 'Toko', format: 'teks' }, { judul: 'Pesanan', format: 'angka' }, { judul: 'Nilai', format: 'rupiah' }],
      baris: rekap.map((x) => [x.marketplace, x.toko, x.n, x.nilai]) },
    kolom: [k('no', 'No. pesanan'), k('tanggal', 'Tanggal'), k('marketplace', 'Marketplace'), k('toko', 'Toko'), k('barang', 'Barang'), k('qty', 'Qty', 'angka'), k('total', 'Total', 'rupiah'), k('status', 'Status'), k('tanda', 'Tanda')],
    // Rincian satu baris per barang; Total hanya di baris pertama tiap pesanan supaya jumlahnya di Excel tidak dobel.
    total_baris: (await db.prepare(`SELECT COUNT(*) AS n ${perBarang}`).get(...nilai)).n,
    baris: await db.prepare(`SELECT o.no_pesanan AS no, substr(COALESCE(NULLIF(o.waktu_pesanan, ''), o.dibuat), 1, 16) AS tanggal, o.marketplace,
        (SELECT x.nama FROM toko x WHERE x.id = o.toko_id) AS toko, i.sku AS barang, i.jumlah AS qty,
        CASE WHEN i.id IS NULL OR i.id = (SELECT MIN(x.id) FROM order_items x WHERE x.order_id = o.id) THEN o.total END AS total,
        o.status, CASE WHEN ${BATAL} THEN 'Batal' WHEN ${BELUM} THEN 'Belum dibayar' WHEN o.status = 'retur' OR o.mp_retur = 1 THEN 'Retur' ELSE '' END AS tanda
      ${perBarang} ORDER BY tanggal DESC, o.id, i.id LIMIT ?`).all(...nilai, opsi.batas),
  };
}

const PEMBUAT = { 'pos-barang': laporanKasirPer('COALESCE(i.kode, b.kode)', 'barang', 'Barang'), 'pos-pelanggan': laporanPelanggan,
  'pos-kategori': laporanKasirPer("COALESCE(NULLIF(TRIM(b.kategori), ''), 'Tanpa kategori')", 'kategori', 'Kategori'), 'mp-barang': laporanMpBarang, 'mp-perusahaan': laporanMpPerusahaan, 'mp-batal': laporanMpBatal, 'mp-retur': laporanMpRetur, 'posisi-stok': laporanPosisiStok, 'stok-menipis': laporanStokMenipis, mutasi: laporanStok, opname: laporanOpname,
  'beli-barang': laporanBeli('barang', 'Barang'), 'beli-pemasok': laporanBeli('pemasok', 'Pemasok'), 'beli-perusahaan': laporanBeli('perusahaan', 'Perusahaan'), po: laporanPo, kasir: laporanKasir, marketplace: laporanMarketplace };

/** Satu laporan dalam bentuk seragam (lihat rancangan §5.1). */
/** Filter yang berlaku untuk kelompok laporan (yang lain diabaikan) dan teksnya untuk judul / Excel. */
const FILTER = { marketplace: ['toko'], offline: ['toko', 'pelanggan'], pembelian: ['pemasok'] };
const NAMA_FILTER = { toko: 'Toko', pelanggan: 'Pelanggan', pemasok: 'Pemasok' }; // label = nama tabel
async function bacaFilter(db, kelompok, isian, perusahaan) {
  const f = {}; const teks = [];
  for (const kunci of FILTER[kelompok] || []) {
    const id = parseInt(isian[kunci], 10) || 0;
    if (id <= 0) continue;
    f[kunci] = id;
    const p0 = kunci === 'toko' ? parseInt(perusahaan, 10) || 0 : 0; // toko perusahaan lain tidak boleh terbaca namanya
    teks.push(`${NAMA_FILTER[kunci]}: ${(await db.prepare(`SELECT nama FROM ${kunci} WHERE id = ?${p0 ? ` AND perusahaan_id = ${p0}` : ''}`).get(id) || { nama: '(tidak ditemukan)' }).nama}`);
  }
  return { f, saring: teks.join(' · ') };
}

/** Nama berkas ekspor: "[Judul_Tab]_[Dari]_sd_[Sampai]" + ".ext" bila diberi (hanya huruf, angka, garis bawah). */
function namaBerkasLaporan(l, ext) {
  const judul = String(l.judul).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `${judul}_${l.periode.dari}_sd_${l.periode.sampai}${ext ? `.${ext}` : ''}`;
}

async function laporan(db, jenisDiminta, { dari, sampai, perusahaan = 0, denganHpp = false, batas = 500, ...filter } = {}) {
  const jenis = Object.hasOwn(ALIAS, jenisDiminta) ? ALIAS[jenisDiminta] : jenisDiminta;
  if (!Object.hasOwn(JENIS, jenis)) throw new Error('Jenis laporan tidak dikenal.');
  if (JENIS[jenis].snapshot) { dari = hariIni(); sampai = dari; } // keadaan saat ini, periode tidak berlaku
  if (!TANGGAL.test(String(dari || '')) || !TANGGAL.test(String(sampai || '')) || dari > sampai) throw new Error('Pilih periode laporan.');
  const { f, saring } = await bacaFilter(db, JENIS[jenis].kelompok, filter, perusahaan);
  const isi = await PEMBUAT[jenis](db, { dari, sampai, perusahaan, denganHpp, batas, ...f });
  if (JENIS[jenis].kelompok === 'offline') Object.assign(isi, await notaOffline(db, { dari, sampai, perusahaan, denganHpp, batas, ...f }));
  const periode = { dari, sampai };
  return { jenis, judul: JENIS[jenis].judul, nama_berkas: namaBerkasLaporan({ judul: JENIS[jenis].judul, periode }), kelompok: JENIS[jenis].kelompok, snapshot: !!JENIS[jenis].snapshot, periode, saring, dicetak: sekarang(), ...isi, terpotong: isi.total_baris > isi.baris.length };
}

/** Excel dua lembar: "Ringkasan" (judul, perusahaan, periode, ringkasan, rekap) dan "Rincian" (semua baris laporan). */
function bukuExcel(lap, { perusahaan = 'Semua perusahaan' } = {}) {
  const ringkas = [[lap.judul], [perusahaan], [`Periode ${lap.periode.dari} s/d ${lap.periode.sampai}`], ...(lap.saring ? [[lap.saring]] : []), [`Dibuat ${lap.dicetak}`], [], ...lap.ringkasan.map((r) => [r.label, r.nilai])];
  if (lap.catatan) ringkas.push([`Catatan: ${lap.catatan}`]);
  if (lap.terpotong) ringkas.push([`Rincian terpotong: ${lap.baris.length} dari ${lap.total_baris} baris (perkecil periodenya untuk rincian lengkap)`]);
  if (lap.rekap) ringkas.push([], [lap.rekap.judul], lap.rekap.kolom.map((x) => x.judul), ...lap.rekap.baris);
  const rinci = [lap.kolom.map((x) => x.judul), ...lap.baris.map((b) => lap.kolom.map((x) => b[x.kunci] ?? ''))];
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(ringkas), 'Ringkasan');
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(rinci), 'Rincian');
  if (lap.nota) {
    const hpp = lap.nota.some((n) => n.barang.some((b) => b.hpp !== undefined));
    const kepala = ['Pelanggan', 'No_Dokumen', 'Waktu', 'Nama_Barang', 'Qty', 'Harga_Satuan', 'Subtotal', ...(hpp ? ['HPP', 'Laba_Kotor'] : [])];
    const isi = lap.nota.flatMap((n) => n.barang.map((b) => [n.pelanggan, n.nomor, n.waktu, b.nama, b.qty, b.harga, b.subtotal, ...(hpp ? [b.hpp, b.laba] : [])]));
    if (lap.nota_terpotong) isi.push([], ['Rincian barang terpotong: perkecil periodenya untuk rincian lengkap.']);
    XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet([kepala, ...isi]), 'Rincian Barang');
  }
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { KELOMPOK, JENIS, ALIAS, NAMA_MUTASI, laporan, bukuExcel, namaBerkasLaporan };
