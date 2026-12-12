// Pembelian > Purchase Order (PO): pesanan resmi ke pemasok.
//   draf     -> masih bisa diubah, belum punya nomor
//   dipesan  -> sudah dikirim ke pemasok, menunggu barang datang
//   sebagian -> sebagian barang sudah datang (lewat menu Barang Masuk)
//   selesai  -> semua barang datang, atau PO ditutup manual
//   batal    -> dibatalkan sebelum ada barang yang datang
// Jumlah yang sudah datang dihitung dari dokumen Barang Masuk yang diposting untuk PO ini.
const { transaksi, kunciBaris, denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const { nomorBerikut } = require('./penomoran');
const pemasok = require('./layanan-pemasok');
const { rapikanBarang, tanggalSah } = require('./layanan-pengajuan');
const { ambilPajak } = require('./pajak');
const perusahaan = require('./layanan-perusahaan');

const STATUS = { draf: 'Draf', dipesan: 'Dipesan', sebagian: 'Datang sebagian', selesai: 'Selesai', batal: 'Dibatalkan' };
const teks = require('./teks');
const SQL_DITERIMA = `COALESCE((SELECT SUM(ti.jumlah) FROM terima_item ti JOIN terima t ON t.id = ti.terima_id
  WHERE t.po_id = i.po_id AND t.status = 'selesai' AND ti.barang_id = i.barang_id), 0)`;

/**
 * Pecah nilai barang menjadi DPP (dasar pengenaan pajak), PPN, dan total yang harus dibayar.
 * Kalau harga PO sudah termasuk PPN, PPN "dikeluarkan" dari harga; kalau belum, PPN ditambahkan di atasnya.
 */
function hitungPajak(p, nilai) {
  const r = (p.ppn_persen || 0) / 100;
  if (!r) return { dpp: nilai, ppn: 0, total: nilai };
  if (p.harga_termasuk_ppn) { const dpp = Math.round(nilai / (1 + r)); return { dpp, ppn: nilai - dpp, total: nilai }; }
  const ppn = Math.round(nilai * r);
  return { dpp: nilai, ppn, total: nilai + ppn };
}

async function ambilKepala(db, id) {
  const p = await db.prepare('SELECT * FROM po WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p) throw new Error('PO tidak ditemukan.');
  return p;
}

async function barisItem(db, idPo) {
  return (await db.prepare(`SELECT i.barang_id, b.kode, b.barcode, i.jumlah, i.harga, i.catatan, ${SQL_DITERIMA} AS diterima
    FROM po_item i JOIN barang b ON b.id = i.barang_id WHERE i.po_id = ? ORDER BY i.id`).all(idPo))
    .map((i) => ({ ...i, sisa: Math.max(0, i.jumlah - i.diterima), lebih: Math.max(0, i.diterima - i.jumlah) }));
}

/** Barang yang ikut datang lewat dokumen Barang Masuk PO ini padahal TIDAK ada di PO-nya. */
async function luarPo(db, idPo) {
  return db.prepare(`SELECT b.kode, SUM(ti.jumlah) AS diterima, MAX(ti.harga) AS harga
    FROM terima_item ti JOIN terima t ON t.id = ti.terima_id JOIN barang b ON b.id = ti.barang_id
    WHERE t.po_id = ? AND t.status = 'selesai' AND ti.barang_id NOT IN (SELECT barang_id FROM po_item WHERE po_id = ?)
    GROUP BY ti.barang_id, b.kode ORDER BY b.kode`).all(idPo, idPo);
}

/**
 * Pantauan PO yang masih berjalan (dipesan / datang sebagian), dikelompokkan per pemasok:
 * berapa yang dipesan, sudah datang, dan sisanya, serta PO mana yang sudah lewat perkiraan datangnya.
 */
async function pantauan(db, idPerusahaan = 0) {
  const kini = hariIni();
  const p0 = parseInt(idPerusahaan, 10) || 0;
  const perPemasok = new Map();
  const po = await db.prepare(`SELECT p.id, p.nomor, p.tanggal, p.tanggal_kirim, p.status, p.pemasok_id, s.nama AS pemasok, s.telepon
    FROM po p JOIN pemasok s ON s.id = p.pemasok_id WHERE p.status IN ('dipesan', 'sebagian') AND (? = 0 OR p.perusahaan_id = ?)
    ORDER BY COALESCE(p.tanggal_kirim, p.tanggal), p.id`).all(p0, p0);
  for (const p of po) {
    const items = await barisItem(db, p.id);
    const baris = {
      id: p.id, nomor: p.nomor, tanggal: p.tanggal, tanggal_kirim: p.tanggal_kirim, status: p.status, nama_status: STATUS[p.status],
      dipesan: items.reduce((s, i) => s + i.jumlah, 0), diterima: items.reduce((s, i) => s + Math.min(i.diterima, i.jumlah), 0),
      sisa: items.reduce((s, i) => s + i.sisa, 0), nilai_sisa: items.reduce((s, i) => s + i.sisa * (i.harga || 0), 0),
      jenis_sisa: items.filter((i) => i.sisa > 0).length,
    };
    baris.terlambat_hari = p.tanggal_kirim && p.tanggal_kirim < kini && baris.sisa > 0 ? Math.round((Date.parse(kini) - Date.parse(p.tanggal_kirim)) / 86400000) : 0;
    if (!perPemasok.has(p.pemasok_id)) perPemasok.set(p.pemasok_id, { pemasok_id: p.pemasok_id, pemasok: p.pemasok, telepon: p.telepon || '', po: [] });
    perPemasok.get(p.pemasok_id).po.push(baris);
  }
  const pemasokList = [...perPemasok.values()].map((x) => ({
    ...x, jumlah_po: x.po.length, dipesan: x.po.reduce((s, b) => s + b.dipesan, 0), diterima: x.po.reduce((s, b) => s + b.diterima, 0),
    sisa: x.po.reduce((s, b) => s + b.sisa, 0), nilai_sisa: x.po.reduce((s, b) => s + b.nilai_sisa, 0),
    terlambat: x.po.filter((b) => b.terlambat_hari > 0).length,
  })).sort((a, b) => b.terlambat - a.terlambat || b.nilai_sisa - a.nilai_sisa || a.pemasok.localeCompare(b.pemasok));
  return {
    pemasok: pemasokList,
    ringkas: { pemasok: pemasokList.length, po: po.length, sisa: pemasokList.reduce((s, x) => s + x.sisa, 0), nilai_sisa: pemasokList.reduce((s, x) => s + x.nilai_sisa, 0), terlambat: pemasokList.reduce((s, x) => s + x.terlambat, 0) },
  };
}

async function detail(db, id) {
  const p = await ambilKepala(db, id);
  p.nama_status = STATUS[p.status] || p.status;
  p.pemasok = await pemasok.ambil(db, p.pemasok_id);
  p.items = await barisItem(db, p.id);
  p.total_pcs = p.items.reduce((s, i) => s + i.jumlah, 0);
  p.total_diterima = p.items.reduce((s, i) => s + i.diterima, 0);
  p.total_sisa = p.items.reduce((s, i) => s + i.sisa, 0);
  p.total_lebih = p.items.reduce((s, i) => s + i.lebih, 0);
  p.luar_po = await luarPo(db, p.id);
  p.subtotal = p.items.reduce((s, i) => s + i.jumlah * (i.harga || 0), 0);
  const pajak = hitungPajak(p, p.subtotal);
  p.dpp = pajak.dpp; p.ppn_nilai = pajak.ppn;
  p.total_nilai = pajak.total; // yang harus dibayar ke pemasok, sudah dengan PPN
  // Nilai barang yang benar-benar sudah datang (dasar tagihan, sudah dengan PPN), dibatasi jumlah pesanan.
  p.nilai_diterima = hitungPajak(p, p.items.reduce((s, i) => s + Math.min(i.diterima, i.jumlah) * (i.harga || 0), 0)).total;
  p.penerimaan = await db.prepare("SELECT id, nomor, tanggal, status FROM terima WHERE po_id = ? AND status <> 'batal' ORDER BY id").all(p.id);
  const barangDatang = db.prepare('SELECT b.kode, i.jumlah FROM terima_item i JOIN barang b ON b.id = i.barang_id WHERE i.terima_id = ? ORDER BY i.id');
  for (const t of p.penerimaan) t.items = await barangDatang.all(t.id); // rincian tiap kiriman (ke-1, ke-2, ...)
  p.tagihan = await db.prepare(`SELECT t.id, t.nomor, t.no_faktur, t.tanggal, t.jumlah,
      COALESCE((SELECT SUM(b.jumlah) FROM tagihan_bayar b WHERE b.tagihan_id = t.id), 0) AS dibayar
    FROM tagihan t WHERE t.po_id = ? AND t.batal = 0 ORDER BY t.id`).all(p.id);
  p.nilai_ditagih = p.tagihan.reduce((s, t) => s + t.jumlah, 0);
  p.induk = p.induk_id ? await db.prepare('SELECT id, nomor FROM po WHERE id = ?').get(p.induk_id) || null : null;
  p.susulan = (await db.prepare('SELECT id, nomor, status FROM po WHERE induk_id = ? ORDER BY id').all(p.id)).map((x) => ({ ...x, nama_status: STATUS[x.status] || x.status }));
  p.nomor_pengajuan = p.pengajuan_id ? (await db.prepare('SELECT nomor FROM pengajuan WHERE id = ?').get(p.pengajuan_id) || {}).nomor : null;
  return p;
}

async function daftar(db, { status = '', cari = '', perusahaan: idP = 0 } = {}) {
  const syarat = []; const nilai = [];
  const p0 = parseInt(idP, 10) || 0;
  if (p0 > 0) { syarat.push('p.perusahaan_id = ?'); nilai.push(p0); }
  if (STATUS[status]) { syarat.push('p.status = ?'); nilai.push(status); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) {
    syarat.push(`(p.nomor ILIKE ? ESCAPE '' OR s.nama ILIKE ? ESCAPE '' OR EXISTS (SELECT 1 FROM po_item i JOIN barang b ON b.id = i.barang_id WHERE i.po_id = p.id AND b.kode ILIKE ? ESCAPE ''))`);
    nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`);
  }
  const baris = await db.prepare(`SELECT p.id, p.nomor, p.tanggal, p.tanggal_kirim, p.status, p.dibuat_oleh, s.nama AS pemasok,
      p.induk_id, (SELECT x.nomor FROM po x WHERE x.id = p.induk_id) AS induk_nomor,
      (SELECT COUNT(*) FROM terima t WHERE t.po_id = p.id AND t.status = 'selesai') AS jumlah_terima,
      (SELECT MAX(t.tanggal) FROM terima t WHERE t.po_id = p.id AND t.status = 'selesai') AS terima_terakhir,
      (SELECT COALESCE(SUM(i.jumlah), 0) FROM po_item i WHERE i.po_id = p.id) AS total_pcs,
      (SELECT COALESCE(SUM(i.jumlah * COALESCE(i.harga, 0)), 0) FROM po_item i WHERE i.po_id = p.id) AS total_nilai,
      (SELECT COALESCE(SUM(ti.jumlah), 0) FROM terima_item ti JOIN terima t ON t.id = ti.terima_id WHERE t.po_id = p.id AND t.status = 'selesai') AS total_diterima
    FROM po p JOIN pemasok s ON s.id = p.pemasok_id ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''} ORDER BY p.id DESC LIMIT 5000`).all(...nilai);
  const hitung = Object.fromEntries(Object.keys(STATUS).map((k) => [k, 0]));
  for (const r of await db.prepare('SELECT status, COUNT(*) AS n FROM po WHERE (? = 0 OR perusahaan_id = ?) GROUP BY status').all(p0, p0)) hitung[r.status] = r.n;
  // Susulan diletakkan tepat di bawah induknya (kalau induknya ikut tampil), urut nomor; sisanya tetap terbaru dulu.
  const adaInduk = new Set(baris.map((b) => b.id));
  const anak = new Map();
  for (const b of baris) if (b.induk_id && adaInduk.has(b.induk_id)) anak.set(b.induk_id, [...(anak.get(b.induk_id) || []), b]);
  const urut = [];
  for (const b of baris) {
    if (b.induk_id && adaInduk.has(b.induk_id)) continue;
    urut.push(b, ...(anak.get(b.id) || []).sort((x, y) => x.id - y.id));
  }
  return { baris: urut.map((b) => ({ ...b, nama_status: STATUS[b.status] || b.status })), hitung };
}

/** Simpan draf baru (id kosong) atau ubah draf. `pengajuan_id` menautkan PO ke pengajuan yang disetujui. */
/**
 * PO induk untuk susulan, sudah diperiksa: PO biasa (bukan susulan), sudah terbit dan tidak batal, perusahaan sama.
 * Susulan memakai pemasok dan PPN induknya.
 */
async function indukSah(db, idInduk, milik) {
  const induk = await db.prepare('SELECT * FROM po WHERE id = ?').get(idInduk);
  if (!induk) throw new Error('PO induk tidak ditemukan.');
  if (induk.induk_id) throw new Error('PO susulan tidak bisa punya susulan. Buat dari PO induknya.');
  if (!['dipesan', 'sebagian', 'selesai'].includes(induk.status)) throw new Error('PO induk belum diterbitkan atau sudah dibatalkan.');
  if (milik && induk.perusahaan_id !== milik) throw new Error('PO induk milik perusahaan lain.');
  return induk;
}

async function simpanDraf(db, id, isian, oleh = '') {
  const lama = parseInt(id, 10) ? await ambilKepala(db, id) : null;
  const idInduk = lama ? lama.induk_id : (parseInt(isian.induk_id, 10) || null);
  if (idInduk) {
    // Susulan milik perusahaan induknya; perusahaan yang sedang dibuka (kalau ada) harus sama.
    const induk = await indukSah(db, idInduk, lama ? lama.perusahaan_id : (parseInt(isian.perusahaan_id, 10) || 0));
    isian = { ...isian, pemasok_id: induk.pemasok_id, ppn_persen: induk.ppn_persen, harga_termasuk_ppn: induk.harga_termasuk_ppn, perusahaan_induk: induk.perusahaan_id };
  }
  const s = await pemasok.ambil(db, isian.pemasok_id);
  if (!s.aktif) throw new Error('Pemasok itu sudah dinonaktifkan.');
  const tanggal = tanggalSah(isian.tanggal);
  const tanggalKirim = tanggalSah(isian.tanggal_kirim, false);
  const termin = isian.termin_hari === undefined || isian.termin_hari === '' ? s.termin_hari : Number(isian.termin_hari);
  if (!Number.isInteger(termin) || termin < 0 || termin > 365) throw new Error('Termin pembayaran 0 sampai 365 hari.');
  const ppn = isian.ppn_persen === undefined || isian.ppn_persen === '' ? 0 : Math.round(Number(String(isian.ppn_persen).replace(',', '.')) * 100) / 100;
  if (!(ppn >= 0 && ppn <= 100)) throw new Error('Tarif PPN harus angka antara 0 dan 100.');
  const termasuk = ppn && isian.harga_termasuk_ppn ? 1 : 0;
  return transaksi(db, async () => {
    await kunciBaris(db, 'pengajuan', parseInt(isian.pengajuan_id, 10) || []); // urut abjad: pengajuan lalu po
    await kunciBaris(db, 'po', parseInt(id, 10) || []);
    let idPo = parseInt(id, 10) || 0;
    // Draf yang dilanjutkan tetap milik perusahaan pembuatnya; PO baru milik perusahaan yang sedang dibuka.
    const milik = idPo ? ((await ambilKepala(db, idPo)).perusahaan_id || await perusahaan.utama(db)) : (isian.perusahaan_induk || await perusahaan.untukDokumen(db, isian.perusahaan_id));
    const items = await rapikanBarang(db, isian.items, { denganHarga: true, hargaWajib: true, perusahaan: milik });
    const idAju = parseInt(isian.pengajuan_id, 10) || null;
    if (idPo) {
      if ((await ambilKepala(db, idPo)).status !== 'draf') throw new Error('PO ini sudah dipesan atau dibatalkan, tidak bisa diubah.');
      await db.prepare('UPDATE po SET tanggal = ?, pemasok_id = ?, tanggal_kirim = ?, termin_hari = ?, catatan = ?, ppn_persen = ?, harga_termasuk_ppn = ? WHERE id = ?')
        .run(tanggal, s.id, tanggalKirim, termin, teks(isian.catatan, 300), ppn, termasuk, idPo);
      await db.prepare('DELETE FROM po_item WHERE po_id = ?').run(idPo);
    } else {
      if (idAju) {
        const aju = await db.prepare('SELECT status FROM pengajuan WHERE id = ?').get(idAju);
        if (!aju || aju.status !== 'disetujui') throw new Error('Pengajuan itu belum disetujui atau sudah dibuatkan PO.');
        if ((await db.prepare('SELECT perusahaan_id FROM pengajuan WHERE id = ?').get(idAju) || {}).perusahaan_id !== milik) throw new Error('Pengajuan itu milik perusahaan lain.');
      }
      idPo = Number((await db.prepare(`INSERT INTO po (tanggal, pemasok_id, pengajuan_id, tanggal_kirim, termin_hari, catatan, ppn_persen, harga_termasuk_ppn, status, dibuat_oleh, dibuat, perusahaan_id, induk_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draf', ?, ?, ?, ?)`).run(tanggal, s.id, idAju, tanggalKirim, termin, teks(isian.catatan, 300), ppn, termasuk, oleh, sekarang(), milik, idInduk)).lastInsertRowid);
      if (idAju) await db.prepare("UPDATE pengajuan SET status = 'jadi_po', po_id = ? WHERE id = ?").run(idPo, idAju);
    }
    const tambah = db.prepare('INSERT INTO po_item (po_id, barang_id, jumlah, harga, catatan) VALUES (?, ?, ?, ?, ?)');
    for (const [idBarang, it] of items) await tambah.run(idPo, idBarang, it.jumlah, it.harga, it.catatan || null);
    return idPo;
  });
}

/** Terbitkan PO: mendapat nomor dan menunggu barang datang. */
async function pesan(db, id, oleh = '') {
  return denganKunci(db, 'po', id, async () => {
    const p = await ambilKepala(db, id);
    if (p.status !== 'draf') throw new Error('PO ini sudah dipesan atau dibatalkan.');
    const nomor = await nomorBerikut(db, 'po', p.tanggal);
    await db.prepare("UPDATE po SET status = 'dipesan', nomor = ?, dipesan_oleh = ?, dipesan_pada = ? WHERE id = ?").run(nomor, oleh, sekarang(), p.id);
    return nomor;
  });
}

/**
 * Samakan status PO dengan barang yang sudah datang (selesai hanya bila semua barang datang pas). Dipanggil setiap kali dokumen Barang Masuk
 * untuk PO ini diposting atau dibatalkan. PO yang ditutup manual tidak dibuka lagi.
 */
async function segarkanStatus(db, id) {
  const p = await db.prepare('SELECT * FROM po WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p || ['draf', 'batal'].includes(p.status) || p.ditutup_pada) return p ? p.status : null;
  const items = await barisItem(db, p.id);
  // Selesai otomatis hanya bila datangnya PAS. Lebih, kurang, atau ada barang di luar PO: ditutup manual dengan alasan.
  const lengkap = items.every((i) => i.diterima === i.jumlah) && !(await luarPo(db, p.id)).length;
  const ada = await db.prepare("SELECT 1 AS x FROM terima WHERE po_id = ? AND status = 'selesai'").get(p.id);
  const status = lengkap ? 'selesai' : ada ? 'sebagian' : 'dipesan';
  if (status !== p.status) await db.prepare('UPDATE po SET status = ? WHERE id = ?').run(status, p.id);
  return status;
}

/**
 * Faktur gabungan: PO induk lalu semua susulannya yang sudah terbit (bukan draf / batal), dengan total keseluruhan.
 * Nilai tiap PO sudah termasuk PPN-nya sendiri; totalnya jumlah per PO. `id` boleh induk atau susulan.
 */
async function gabungan(db, id) {
  const p = await ambilKepala(db, id);
  const idInduk = p.induk_id || p.id;
  const ids = [idInduk, ...(await db.prepare("SELECT id FROM po WHERE induk_id = ? AND status NOT IN ('draf', 'batal') ORDER BY id").all(idInduk)).map((x) => x.id)];
  const daftarPo = [];
  for (const x of ids) daftarPo.push(await detail(db, x));
  const jumlah = (k) => daftarPo.reduce((s, x) => s + (x[k] || 0), 0);
  // Satu tabel barang: barang yang sama dari induk dan susulan dijumlahkan per baris.
  const perBarang = new Map();
  for (const x of daftarPo) {
    for (const i of x.items) {
      const b = perBarang.get(i.barang_id) || { kode: i.kode, catatan: [], jumlah: 0, diterima: 0, sisa: 0, lebih: 0 };
      b.jumlah += i.jumlah; b.diterima += i.diterima; b.sisa += i.sisa; b.lebih += i.lebih;
      if (i.catatan && !b.catatan.includes(i.catatan)) b.catatan.push(i.catatan);
      perBarang.set(i.barang_id, b);
    }
  }
  const luar = new Map();
  for (const x of daftarPo) for (const l of x.luar_po) luar.set(l.kode, (luar.get(l.kode) || 0) + l.diterima);
  return {
    barang: [...perBarang.values()].map((b) => ({ ...b, catatan: b.catatan.join('; ') })),
    luar_po: [...luar].map(([kode, diterima]) => ({ kode, diterima })),
    po: daftarPo,
    total: { pcs: jumlah('total_pcs'), diterima: jumlah('total_diterima'), sisa: jumlah('total_sisa'), lebih: jumlah('total_lebih'), nilai: jumlah('total_nilai'), nilai_diterima: jumlah('nilai_diterima') } };
}

const ALASAN_TUTUP = ['Periode PO expired', 'PO selesai'];

/** Tutup PO yang datangnya kurang / lebih: alasan dipilih dari ALASAN_TUTUP, catatan opsional. */
async function tutup(db, id, { alasan, catatan } = {}, oleh = '') {
  return denganKunci(db, 'po', id, async () => {
    const p = await ambilKepala(db, id);
    if (!['dipesan', 'sebagian'].includes(p.status)) throw new Error('Hanya PO yang sedang berjalan yang bisa ditutup.');
    if (!ALASAN_TUTUP.includes(alasan)) throw new Error('Pilih alasan menutup PO.');
    const sebab = teks(catatan, 200) ? `${alasan}: ${teks(catatan, 200)}` : alasan;
    await db.prepare("UPDATE po SET status = 'selesai', ditutup_oleh = ?, ditutup_pada = ?, alasan_tutup = ? WHERE id = ?").run(oleh, sekarang(), sebab, p.id);
    return true;
  });
}

/** Batalkan PO yang belum ada barang datang. Pengajuan asalnya kembali "disetujui" supaya bisa dibuatkan PO lagi. */
async function batalkan(db, id, alasan = '', oleh = '') {
  const awal = await ambilKepala(db, id); // id pengajuan dibaca dulu tanpa kunci (tidak berubah sesudah PO dibuat)
  return transaksi(db, async () => {
    await kunciBaris(db, 'pengajuan', awal.pengajuan_id || []); // urut abjad: pengajuan lalu po
    await kunciBaris(db, 'po', awal.id);
    const p = await ambilKepala(db, id);
    if (!['draf', 'dipesan'].includes(p.status)) throw new Error('PO yang barangnya sudah datang tidak bisa dibatalkan. Tutup PO-nya kalau sisanya tidak jadi dikirim.');
    if (await db.prepare("SELECT 1 AS x FROM terima WHERE po_id = ? AND status <> 'batal'").get(p.id)) throw new Error('Masih ada dokumen Barang Masuk (draf) untuk PO ini. Buang dulu drafnya.');
    const sebab = teks(alasan, 200);
    if (p.status === 'dipesan' && sebab.length < 3) throw new Error('Tulis alasan pembatalan.');
    await db.prepare("UPDATE po SET status = 'batal', ditutup_oleh = ?, ditutup_pada = ?, alasan_tutup = ? WHERE id = ?").run(oleh, sekarang(), sebab, p.id);
    if (p.pengajuan_id) await db.prepare("UPDATE pengajuan SET status = 'disetujui', po_id = NULL WHERE id = ? AND status = 'jadi_po'").run(p.pengajuan_id);
    return true;
  });
}

/**
 * PO yang masih menunggu barang, untuk dipilih di formulir Barang Masuk.
 * `denganHarga` = sertakan harga pokok dari PO (hanya untuk akun yang boleh melihat harga), supaya
 * harganya langsung tampil di formulir dan perubahan saat barang datang terlihat.
 */
async function terbuka(db, { denganHarga = false, perusahaan: idP = 0 } = {}) {
  const p0 = parseInt(idP, 10) || 0;
  const daftar = (await db.prepare(`SELECT p.id, p.nomor, p.tanggal, s.nama AS pemasok, (SELECT x.nomor FROM po x WHERE x.id = p.induk_id) AS induk_nomor FROM po p JOIN pemasok s ON s.id = p.pemasok_id
    WHERE p.status IN ('dipesan', 'sebagian') AND (? = 0 OR p.perusahaan_id = ?) ORDER BY p.id DESC LIMIT 200`).all(p0, p0));
  const hasil = [];
  for (const p of daftar) {
    const harga = denganHarga ? await hargaPo(db, p.id) : null;
    const semua = await barisItem(db, p.id);
    // kode_po: semua barang PO (juga yang sudah lengkap), supaya scan ulang dianggap "lebih", bukan "di luar PO".
    hasil.push({ ...p, kode_po: semua.map((i) => i.kode), items: semua.filter((i) => i.sisa > 0).map((i) => ({ kode: i.kode, jumlah: i.sisa, dipesan: i.jumlah, diterima: i.diterima, ...(harga ? { harga: harga.get(i.barang_id) || '' } : {}) })) });
  }
  return hasil;
}

/**
 * Saran harga beli per kode barang untuk formulir PO ({ "kode huruf kecil": harga }):
 * harga beli pada kedatangan terakhir; kalau belum pernah datang, harga di PO terakhir; kalau belum ada juga, HPP-nya.
 * Hanya saran: di formulir tetap bisa diubah.
 */
async function saranHarga(db, idPerusahaan = 0) {
  const hasil = {};
  const p0 = parseInt(idPerusahaan, 10) || 0;
  for (const b of await db.prepare(`SELECT b.kode, b.modal, b.harga_beli_terakhir,
      (SELECT i.harga FROM po_item i JOIN po p ON p.id = i.po_id WHERE i.barang_id = b.id AND p.status NOT IN ('draf', 'batal') ORDER BY p.id DESC LIMIT 1) AS harga_po
    FROM barang b WHERE b.aktif = 1 AND (? = 0 OR b.perusahaan_id = ?) ORDER BY b.perusahaan_id DESC NULLS LAST`).all(p0, p0)) {
    const h = b.harga_beli_terakhir || b.harga_po || b.modal;
    if (h > 0) hasil[b.kode.toLowerCase()] = Math.round(h);
  }
  return hasil;
}

/**
 * Harga pokok per barang dari PO (Map idBarang -> harga), untuk mengisi harga beli dokumen Barang Masuk.
 * Usaha PKP bisa mengkreditkan PPN masukan, jadi modalnya TANPA PPN. Usaha bukan PKP tidak bisa,
 * jadi PPN yang dibayar ke pemasok ikut menjadi modal barang.
 */
async function hargaPo(db, id) {
  const p = await db.prepare('SELECT ppn_persen, harga_termasuk_ppn, perusahaan_id FROM po WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p) return new Map();
  const r = (p.ppn_persen || 0) / 100;
  const pkp = (await ambilPajak(db, p.perusahaan_id)).pkp; // status PKP perusahaan pemilik PO
  return new Map((await db.prepare('SELECT barang_id, harga FROM po_item WHERE po_id = ?').all(parseInt(id, 10) || 0)).map((i) => {
    const tanpaPpn = p.harga_termasuk_ppn ? (i.harga || 0) / (1 + r) : (i.harga || 0);
    return [i.barang_id, Math.round(pkp ? tanpaPpn : tanpaPpn * (1 + r))];
  }));
}

module.exports = { gabungan, ALASAN_TUTUP, hitungPajak, STATUS, daftar, detail, simpanDraf, pesan, segarkanStatus, tutup, batalkan, terbuka, hargaPo, saranHarga, ambilKepala, pantauan, luarPo };
