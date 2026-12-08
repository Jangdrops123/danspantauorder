// Tutup buku: setelah buku ditutup sampai tanggal tertentu, dokumen keuangan bertanggal itu atau sebelumnya
// tidak bisa lagi dibuat, dibatalkan, atau dihapus. Diatur di menu Keuangan > Buku Besar.
// Ada dua tingkat (dipakai bersamaan, yang berlaku adalah tanggal yang paling akhir):
//   - tanggal untuk SEMUA perusahaan (pengaturan buku_tutup_sampai), diatur direktur / admin;
//   - tanggal milik SATU perusahaan (perusahaan.tutup_sampai).
// Yang TIDAK ikut terkunci: data dari file marketplace (pesanan, pencairan) dan gerak stok gudang.
const { nilaiPengaturan, simpanPengaturan } = require('./db');

const sah = (t) => (/^\d{4}-\d{2}-\d{2}$/.test(String(t || '')) && !Number.isNaN(Date.parse(t)) ? String(t) : '');
const tampil = (t) => t.split('-').reverse().join('-');

/** Tanggal tutup buku untuk semua perusahaan. */
async function tutupSampai(db) {
  return sah(await nilaiPengaturan(db, 'buku_tutup_sampai'));
}

/** Tanggal tutup buku yang berlaku untuk satu perusahaan (yang paling akhir dari tanggal bersama dan tanggalnya sendiri). */
async function tutupPerusahaan(db, idPerusahaan) {
  const p = await db.prepare('SELECT nama, tutup_sampai FROM perusahaan WHERE id = ?').get(parseInt(idPerusahaan, 10) || 0);
  const sendiri = p ? sah(p.tutup_sampai) : '';
  const bersama = await tutupSampai(db);
  return { nama: p ? p.nama : '', sendiri, bersama, berlaku: sendiri > bersama ? sendiri : bersama };
}

/**
 * Lempar kesalahan kalau `tanggal` berada di periode yang bukunya sudah ditutup.
 * `untuk` = nomor perusahaan atau daftar nomor perusahaan pemilik dokumennya. Tanpa `untuk`, hanya tanggal bersama
 * yang diperiksa (pemanggil yang tahu perusahaannya memeriksa lagi dengan `untuk`).
 */
async function pastikanTerbuka(db, tanggal, untuk) {
  const tgl = String(tanggal || '').slice(0, 10);
  if (!tgl) return;
  const t = await tutupSampai(db);
  if (t && tgl <= t) {
    throw new Error(`Buku sudah ditutup sampai ${tampil(t)}. Dokumen bertanggal itu atau sebelumnya tidak bisa diubah. Admin bisa membuka kembali di menu Buku Besar.`);
  }
  const daftar = (Array.isArray(untuk) ? untuk : [untuk]).map((x) => parseInt(x && typeof x === 'object' ? x.perusahaan_id : x, 10) || 0).filter(Boolean);
  for (const id of new Set(daftar)) {
    const k = await tutupPerusahaan(db, id);
    if (k.sendiri && tgl <= k.sendiri) {
      throw new Error(`Buku ${k.nama} sudah ditutup sampai ${tampil(k.sendiri)}. Dokumen bertanggal itu atau sebelumnya tidak bisa diubah. Admin bisa membuka kembali di menu Buku Besar.`);
    }
  }
}

/** Tutup buku sampai `tanggal`. `perusahaan` = 0: untuk semua perusahaan; selain itu hanya perusahaan itu. Kosong = buka kembali. */
async function aturTutup(db, tanggal, perusahaan = 0) {
  const t = String(tanggal || '');
  if (t && !sah(t)) throw new Error('Tanggal tutup buku tidak sah.');
  const id = parseInt(perusahaan, 10) || 0;
  if (id) {
    if (!await db.prepare('SELECT 1 AS x FROM perusahaan WHERE id = ?').get(id)) throw new Error('Perusahaan tidak ditemukan.');
    await db.prepare('UPDATE perusahaan SET tutup_sampai = ? WHERE id = ?').run(t || null, id);
  } else await simpanPengaturan(db, 'buku_tutup_sampai', t);
  return t;
}

/** Ringkasan untuk layar: tanggal bersama dan tanggal tiap perusahaan. */
async function daftarTutup(db) {
  return { bersama: await tutupSampai(db), perusahaan: (await db.prepare('SELECT id, nama, tutup_sampai FROM perusahaan WHERE aktif = 1 ORDER BY nama').all()).map((p) => ({ id: p.id, nama: p.nama, sendiri: sah(p.tutup_sampai) })) };
}

module.exports = { tutupSampai, tutupPerusahaan, pastikanTerbuka, aturTutup, daftarTutup };
