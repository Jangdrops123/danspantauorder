// Pembelian > Tagihan Pemasok: tagihan (faktur) dari pemasok, jatuh temponya, dan pembayarannya.
// Selama belum lunas, sisanya adalah HUTANG usaha ke pemasok.
// Status dihitung dari pembayaran: belum dibayar -> dibayar sebagian -> lunas. Tagihan batal tidak dihitung.
const { denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const { nomorBerikut } = require('./penomoran');
const pemasok = require('./layanan-pemasok');
const { tanggalSah } = require('./layanan-pengajuan');
const kas = require('./layanan-kas');
const { pastikanTerbuka } = require('./kunci-buku');

const CARA = { transfer: 'Transfer bank', tunai: 'Tunai', retur: 'Potongan retur', lainnya: 'Lainnya' };
const STATUS = { belum: 'Belum dibayar', sebagian: 'Dibayar sebagian', lunas: 'Lunas', batal: 'Dibatalkan' };
const teks = require('./teks');
const SQL_DIBAYAR = 'COALESCE((SELECT SUM(b.jumlah) FROM tagihan_bayar b WHERE b.tagihan_id = t.id), 0)';

function uang(v, nama, { bolehNol = false } = {}) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || (!bolehNol && n === 0) || n > 1e12) throw new Error(`${nama} harus angka lebih dari 0.`);
  return n;
}

function tambahHari(tanggal, hari) {
  const d = new Date(`${tanggal}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + hari);
  return d.toISOString().slice(0, 10);
}

function lengkapi(t, kini = hariIni()) {
  t.sisa = Math.max(0, t.jumlah - t.dibayar);
  t.status = t.batal ? 'batal' : t.sisa === 0 ? 'lunas' : t.dibayar > 0 ? 'sebagian' : 'belum';
  t.nama_status = STATUS[t.status];
  // Hari lewat jatuh tempo (hanya untuk yang masih punya sisa).
  t.terlambat = !t.batal && t.sisa > 0 && t.jatuh_tempo < kini ? Math.round((Date.parse(kini) - Date.parse(t.jatuh_tempo)) / 86400000) : 0;
  return t;
}

async function ambilKepala(db, id) {
  const t = await db.prepare(`SELECT t.*, ${SQL_DIBAYAR} AS dibayar FROM tagihan t WHERE t.id = ?`).get(parseInt(id, 10) || 0);
  if (!t) throw new Error('Tagihan tidak ditemukan.');
  return lengkapi(t);
}

async function detail(db, id) {
  const t = await ambilKepala(db, id);
  t.pemasok = await pemasok.ambil(db, t.pemasok_id);
  t.nomor_po = t.po_id ? (await db.prepare('SELECT nomor FROM po WHERE id = ?').get(t.po_id) || {}).nomor : null;
  t.pembayaran = (await db.prepare(`SELECT b.id, b.tanggal, b.jumlah, b.cara, b.catatan, b.oleh, b.retur_beli_id,
      (SELECT a.nama FROM kas_mutasi m JOIN kas_akun a ON a.id = m.akun_id WHERE m.sumber = 'tagihan' AND m.ref_id = b.id) AS akun
    FROM tagihan_bayar b WHERE b.tagihan_id = ? ORDER BY b.id`).all(t.id))
    .map((b) => ({ ...b, nama_cara: CARA[b.cara] || b.cara }));
  return t;
}

async function daftar(db, { status = '', cari = '', kini = hariIni(), perusahaan = 0 } = {}) {
  const idP = parseInt(perusahaan, 10) || 0;
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  const semua = (await db.prepare(`SELECT t.id, t.nomor, t.no_faktur, t.tanggal, t.jatuh_tempo, t.jumlah, t.ppn, t.batal, t.po_id, s.nama AS pemasok,
      (SELECT COUNT(*) FROM lampiran l WHERE l.jenis = 'tagihan' AND l.ref_id = t.id) AS lampiran,
      (SELECT nomor FROM po WHERE po.id = t.po_id) AS nomor_po, ${SQL_DIBAYAR} AS dibayar
    FROM tagihan t JOIN pemasok s ON s.id = t.pemasok_id
    WHERE (? = '' OR t.nomor ILIKE ? ESCAPE '' OR t.no_faktur ILIKE ? ESCAPE '' OR s.nama ILIKE ? ESCAPE '') AND (${idP} = 0 OR t.perusahaan_id = ${idP}) ORDER BY t.batal, t.jatuh_tempo, t.id LIMIT 5000`)
    .all(kata, `%${kata}%`, `%${kata}%`, `%${kata}%`)).map((t) => lengkapi(t, kini));
  const hidup = semua.filter((t) => !t.batal);
  const terbuka = hidup.filter((t) => t.sisa > 0);
  const batas = tambahHari(kini, 7);
  const ringkas = {
    hutang: terbuka.reduce((s, t) => s + t.sisa, 0),
    jumlahTerbuka: terbuka.length,
    lewat: terbuka.filter((t) => t.terlambat > 0).reduce((s, t) => s + t.sisa, 0),
    jumlahLewat: terbuka.filter((t) => t.terlambat > 0).length,
    segera: terbuka.filter((t) => !t.terlambat && t.jatuh_tempo <= batas).reduce((s, t) => s + t.sisa, 0),
    jumlahSegera: terbuka.filter((t) => !t.terlambat && t.jatuh_tempo <= batas).length,
  };
  const hitung = { belum: 0, sebagian: 0, lunas: 0, batal: 0, terbuka: terbuka.length, lewat: ringkas.jumlahLewat };
  for (const t of semua) hitung[t.status]++;
  const saring = { terbuka: (t) => !t.batal && t.sisa > 0, lewat: (t) => t.terlambat > 0, lunas: (t) => t.status === 'lunas', batal: (t) => !!t.batal }[status];
  return { baris: saring ? semua.filter(saring) : semua, ringkas, hitung };
}

/** Saran nilai tagihan untuk satu PO: nilai barang yang sudah datang dikurangi yang sudah ditagih. */
async function saranDariPo(db, poId) {
  const po = await require('./layanan-po').detail(db, poId);
  return {
    po_id: po.id, nomor_po: po.nomor, pemasok_id: po.pemasok_id, termin_hari: po.termin_hari,
    nilai_po: po.total_nilai, nilai_diterima: po.nilai_diterima, nilai_ditagih: po.nilai_ditagih, ppn_persen: po.ppn_persen || 0,
    saran: Math.max(0, po.nilai_diterima - po.nilai_ditagih),
  };
}

/** `dalamTransaksi` = pemanggil sudah membuka transaksi (misalnya upload massal). */
async function buat(db, isian, oleh = '', { dalamTransaksi = false } = {}) {
  return denganKunci(db, 'po', isian.po_id, async () => {
    const s = await pemasok.ambil(db, isian.pemasok_id);
    const tanggal = tanggalSah(isian.tanggal);
    await pastikanTerbuka(db, tanggal);
    const jumlah = uang(isian.jumlah, 'Nilai tagihan');
    const poId = parseInt(isian.po_id, 10) || null;
    let termin = s.termin_hari;
    let ppnPersen = 0;
    let idP = null;
    if (poId) {
      const po = await db.prepare('SELECT pemasok_id, termin_hari, status, ppn_persen, perusahaan_id FROM po WHERE id = ?').get(poId);
      idP = po ? po.perusahaan_id : null; // tagihan ikut perusahaan PO-nya
      if (!po || po.pemasok_id !== s.id) throw new Error('PO itu bukan milik pemasok ini.');
      if (['draf', 'batal'].includes(po.status)) throw new Error('PO itu belum dipesan atau sudah dibatalkan.');
      termin = po.termin_hari;
      ppnPersen = po.ppn_persen || 0;
    }
    // Bagian PPN di dalam nilai tagihan. Dikosongkan = dihitung dari tarif PPN di PO-nya.
    let ppn = Math.round((jumlah * ppnPersen) / (100 + ppnPersen));
    if (isian.ppn !== undefined && isian.ppn !== null && isian.ppn !== '') {
      ppn = Math.round(Number(isian.ppn));
      if (!(ppn >= 0 && ppn <= jumlah)) throw new Error('Nilai PPN harus antara 0 dan nilai tagihan.');
    }
    const jatuhTempo = tanggalSah(isian.jatuh_tempo, false) || tambahHari(tanggal, termin || 0);
    if (jatuhTempo < tanggal) throw new Error('Jatuh tempo tidak boleh sebelum tanggal tagihan.');
    if (!idP) idP = await require('./layanan-perusahaan').untukDokumen(db, isian.perusahaan_id);
    await pastikanTerbuka(db, tanggal, idP);
    const nomor = await nomorBerikut(db, 'tagihan', tanggal, { dalamTransaksi });
    return Number((await db.prepare(`INSERT INTO tagihan (nomor, no_faktur, no_faktur_pajak, pemasok_id, po_id, tanggal, jatuh_tempo, jumlah, ppn, catatan, dibuat_oleh, dibuat, perusahaan_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(nomor, teks(isian.no_faktur, 60), teks(isian.no_faktur_pajak, 40), s.id, poId, tanggal, jatuhTempo, jumlah, ppn, teks(isian.catatan, 300), oleh, sekarang(), idP)).lastInsertRowid);
  });
}

/**
 * Catat pembayaran. Tidak boleh melebihi sisa tagihan. Kalau `akun_id` diisi, saldo akun Kas & Bank itu
 * langsung berkurang. Pemanggil membungkusnya dalam transaksi supaya keduanya tercatat bersama.
 */
async function bayar(db, id, { tanggal, jumlah, cara = 'transfer', catatan = '', retur_beli_id = null, akun_id = null }, oleh = '') {
  return denganKunci(db, 'tagihan', id, async () => {
    const t = await ambilKepala(db, id);
    if (t.batal) throw new Error('Tagihan ini sudah dibatalkan.');
    if (!CARA[cara]) throw new Error('Cara pembayaran tidak dikenal.');
    const n = uang(jumlah, 'Jumlah pembayaran');
    if (n > t.sisa) throw new Error(`Pembayaran melebihi sisa tagihan (sisa Rp${t.sisa.toLocaleString('id-ID')}).`);
    await pastikanTerbuka(db, tanggalSah(tanggal), t.perusahaan_id);
    const idBayar = Number((await db.prepare('INSERT INTO tagihan_bayar (tagihan_id, tanggal, jumlah, cara, catatan, oleh, dibuat, retur_beli_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(t.id, tanggalSah(tanggal), n, cara, teks(catatan, 200), oleh, sekarang(), retur_beli_id)).lastInsertRowid);
    if (parseInt(akun_id, 10)) {
      const namaPemasok = (await db.prepare('SELECT nama FROM pemasok WHERE id = ?').get(t.pemasok_id) || {}).nama || '';
      await kas.catat(db, { tanggal, akun_id, arah: 'keluar', jumlah: n, kategori: 'pembelian', keterangan: `Bayar tagihan ${t.nomor} · ${namaPemasok}` }, oleh, { sumber: 'tagihan', ref_id: idBayar, untuk: t.perusahaan_id || undefined });
    }
    return idBayar;
  });
}

/** Hapus pembayaran yang salah catat. Potongan retur dihapus lewat pembatalan returnya. */
async function hapusBayar(db, bayarId) {
  // Induk dibaca dulu tanpa kunci (pembayaran tidak pindah tagihan), lalu dikunci dan dibaca ulang.
  const awal = await db.prepare('SELECT tagihan_id FROM tagihan_bayar WHERE id = ?').get(parseInt(bayarId, 10) || 0);
  return denganKunci(db, 'tagihan', awal ? awal.tagihan_id : [], async () => {
    const b = await db.prepare('SELECT * FROM tagihan_bayar WHERE id = ?').get(parseInt(bayarId, 10) || 0);
    if (!b) throw new Error('Pembayaran tidak ditemukan.');
    if (b.retur_beli_id) throw new Error('Potongan ini berasal dari Retur ke Pemasok dan tidak bisa dihapus dari sini.');
    await pastikanTerbuka(db, b.tanggal, (await ambilKepala(db, b.tagihan_id)).perusahaan_id);
    await db.prepare('DELETE FROM tagihan_bayar WHERE id = ?').run(b.id);
    await kas.hapusDariSumber(db, 'tagihan', b.id); // uangnya kembali ke saldo akun
    return b.tagihan_id;
  });
}

async function batalkan(db, id) {
  return denganKunci(db, 'tagihan', id, async () => {
    const t = await ambilKepala(db, id);
    if (t.batal) throw new Error('Tagihan ini sudah dibatalkan.');
    if (t.dibayar > 0) throw new Error('Tagihan yang sudah ada pembayarannya tidak bisa dibatalkan. Hapus dulu pembayarannya.');
    await pastikanTerbuka(db, t.tanggal, t.perusahaan_id);
    await db.prepare('UPDATE tagihan SET batal = 1 WHERE id = ?').run(t.id);
    return true;
  });
}

/** Total PPN masukan (PPN yang dibayar ke pemasok) dari tagihan dan nota pengeluaran bertanggal di bulan itu ("2026-11"). */
/** PPN masukan satu bulan. Per perusahaan: tagihan miliknya, dan porsinya dari nota biaya yang dibagi. */
async function ppnMasukan(db, bulan, perusahaan = 0) {
  const idP = parseInt(perusahaan, 10) || 0;
  const persen = require('./layanan-bagi').sqlPersen('pengeluaran', 'p', idP);
  return (await db.prepare(`SELECT COALESCE(SUM(ppn), 0) AS n FROM tagihan WHERE batal = 0 AND tanggal ILIKE ? ESCAPE '' AND (${idP} = 0 OR perusahaan_id = ${idP})`).get(`${bulan}%`)).n
    + Math.round((await db.prepare(`SELECT COALESCE(SUM(p.ppn * ${persen} / 100.0), 0) AS n FROM pengeluaran p WHERE p.batal = 0 AND p.tanggal ILIKE ? ESCAPE ''`).get(`${bulan}%`)).n);
}

module.exports = { ppnMasukan, CARA, STATUS, daftar, detail, saranDariPo, buat, bayar, hapusBayar, batalkan, tambahHari };
