// Pelunasan: pembayaran (boleh dicicil) untuk Pengeluaran dan Hutang & Piutang.
// Satu tabel dipakai bersama; `jenis` = "pengeluaran" atau "hp", `ref_id` = nomor dokumen asalnya.
// Kalau `akun_id` diisi, saldo akun Kas & Bank ikut berubah (mutasi bersumber sama dengan `jenis`).
// Fungsi di sini TIDAK membuka transaksi sendiri: pemanggil yang membungkusnya.
const { denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const kas = require('./layanan-kas');
const { pastikanTerbuka } = require('./kunci-buku');

const teks = require('./teks');

/** Potongan SQL: jumlah yang sudah dilunasi untuk baris ber-alias `alias`. */
const sqlDibayar = (jenis, alias) => `COALESCE((SELECT SUM(l.jumlah) FROM pelunasan l WHERE l.jenis = '${jenis}' AND l.ref_id = ${alias}.id), 0)`;

function tanggalSah(t, wajib = true) {
  const s = String(t || '');
  if (!s) return wajib ? hariIni() : null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error('Tanggal tidak sah.');
  return s;
}

function uang(v, nama) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 0 || n > 1e12) throw new Error(`${nama} harus angka lebih dari 0.`);
  return n;
}

function tambahHari(tanggal, hari) {
  const d = new Date(`${tanggal}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + hari);
  return d.toISOString().slice(0, 10);
}

/** Lengkapi satu dokumen dengan sisa, status, dan hari keterlambatannya. */
function lengkapi(t, kini = hariIni()) {
  t.sisa = Math.max(0, t.jumlah - t.dibayar);
  t.status = t.batal ? 'batal' : t.sisa === 0 ? 'lunas' : t.dibayar > 0 ? 'sebagian' : 'belum';
  t.terlambat = !t.batal && t.sisa > 0 && t.jatuh_tempo && t.jatuh_tempo < kini ? Math.round((Date.parse(kini) - Date.parse(t.jatuh_tempo)) / 86400000) : 0;
  return t;
}

/** Umur hutang / piutang: sisa dikelompokkan menurut lamanya lewat jatuh tempo. */
function umur(baris) {
  const u = { belum: 0, h30: 0, h60: 0, lebih: 0 };
  for (const t of baris) {
    if (!(t.sisa > 0)) continue;
    if (!t.terlambat) u.belum += t.sisa;
    else if (t.terlambat <= 30) u.h30 += t.sisa;
    else if (t.terlambat <= 60) u.h60 += t.sisa;
    else u.lebih += t.sisa;
  }
  return u;
}

async function daftar(db, jenis, refId) {
  return db.prepare(`SELECT l.id, l.tanggal, l.jumlah, l.catatan, l.oleh, l.bunga_id,
      (SELECT p.jumlah FROM pengeluaran p WHERE p.id = l.bunga_id AND p.batal = 0) AS bunga,
      (SELECT a.nama FROM kas_mutasi m JOIN kas_akun a ON a.id = m.akun_id WHERE m.sumber = l.jenis AND m.ref_id = l.id) AS akun
    FROM pelunasan l WHERE l.jenis = ? AND l.ref_id = ? ORDER BY l.id`).all(jenis, refId);
}

/**
 * Catat satu pelunasan. `kasInfo` = { arah, kategori, keterangan } untuk mutasi Kas & Bank-nya.
 * `sisa` = batas atas (pelunasan tidak boleh melebihi sisa dokumen).
 */
async function catat(db, jenis, refId, { tanggal, jumlah, akun_id = null, catatan = '' }, oleh, { sisa, arah, kategori, keterangan, untuk }) {
  const n = uang(jumlah, 'Jumlah pembayaran');
  if (n > sisa) throw new Error(`Pembayaran melebihi sisa (sisa Rp${sisa.toLocaleString('id-ID')}).`);
  const tgl = tanggalSah(tanggal);
  await pastikanTerbuka(db, tgl, await pemilik(db, jenis, refId));
  const id = Number((await db.prepare('INSERT INTO pelunasan (jenis, ref_id, tanggal, jumlah, catatan, oleh, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(jenis, refId, tgl, n, teks(catatan, 200), oleh, sekarang())).lastInsertRowid);
  if (parseInt(akun_id, 10)) await kas.catat(db, { tanggal: tgl, akun_id, arah, jumlah: n, kategori, keterangan }, oleh, { sumber: jenis, ref_id: id, untuk });
  return id;
}

const INDUK = { pengeluaran: 'pengeluaran', hp: 'hutang_piutang' };

/** Perusahaan pemilik dokumen asal (untuk tutup buku per perusahaan). Pengeluaran bisa dibagi beberapa perusahaan. */
async function pemilik(db, jenis, refId) {
  if (jenis === 'hp') return (await db.prepare('SELECT perusahaan_id FROM hutang_piutang WHERE id = ?').get(refId) || {}).perusahaan_id;
  return require('./layanan-bagi').ambil(db, 'pengeluaran', refId);
}

/** Hapus satu pelunasan yang salah catat; uangnya kembali ke saldo akun. Mengembalikan nomor dokumen asalnya. */
async function hapus(db, id, jenis) {
  // Induk dibaca dulu tanpa kunci (pelunasan tidak pindah induk), lalu dikunci dan pelunasannya dibaca ulang.
  const awal = await db.prepare('SELECT ref_id FROM pelunasan WHERE id = ? AND jenis = ?').get(parseInt(id, 10) || 0, jenis);
  return denganKunci(db, INDUK[jenis], awal ? awal.ref_id : [], async () => {
    const l = await db.prepare('SELECT * FROM pelunasan WHERE id = ? AND jenis = ?').get(parseInt(id, 10) || 0, jenis);
    if (!l) throw new Error('Pembayaran tidak ditemukan.');
    await pastikanTerbuka(db, l.tanggal, await pemilik(db, jenis, l.ref_id));
    await db.prepare('DELETE FROM pelunasan WHERE id = ?').run(l.id);
    await kas.hapusDariSumber(db, jenis, l.id);
    return l.ref_id;
  });
}

/** Hapus semua pelunasan satu dokumen (dipakai saat dokumennya dibatalkan). */
async function hapusSemua(db, jenis, refId) {
  const semua = await db.prepare('SELECT id, tanggal, bunga_id FROM pelunasan WHERE jenis = ? AND ref_id = ?').all(jenis, refId);
  const untuk = await pemilik(db, jenis, refId);
  for (const l of semua) { await pastikanTerbuka(db, l.tanggal, untuk); await kas.hapusDariSumber(db, jenis, l.id); }
  await db.prepare('DELETE FROM pelunasan WHERE jenis = ? AND ref_id = ?').run(jenis, refId);
  return semua;
}

module.exports = { sqlDibayar, tanggalSah, uang, tambahHari, lengkapi, umur, daftar, catat, hapus, hapusSemua, teks };
