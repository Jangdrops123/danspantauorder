// Pembagian antar perusahaan: satu dokumen (pengeluaran, biaya rutin, karyawan) bisa milik SATU perusahaan
// atau DIBAGI persentase ke beberapa perusahaan. Disimpan di tabel `bagian` (jenis, ref_id, perusahaan_id, persen);
// dokumen satu perusahaan punya satu baris 100%.
// "Pola" = pembagian tersimpan yang tinggal dipilih, misalnya "Sewa gedung 60/40" (tabel pola_bagi, bagian jenis 'pola').
// Fungsi di sini TIDAK membuka transaksi sendiri.
const perusahaan = require('./layanan-perusahaan');

const JENIS = ['pengeluaran', 'rutin', 'karyawan', 'pola'];
const teks = require('./teks');
const bulat4 = (n) => Math.round(n * 10000) / 10000;

/**
 * Rapikan masukan pembagian menjadi [{ perusahaan_id, persen }] yang jumlahnya 100.
 * Masukan boleh: nomor perusahaan, daftar [{ perusahaan_id, persen }], atau kosong (pakai `bawaan`).
 * `boleh` = daftar nomor perusahaan yang boleh dipakai akun ini (null = semua).
 */
async function rapikan(db, masukan, { bawaan = 0, boleh = null } = {}) {
  let daftar = masukan;
  if (daftar === undefined || daftar === null || daftar === '' || (Array.isArray(daftar) && !daftar.length)) daftar = await perusahaan.kerja(db, bawaan);
  if (!Array.isArray(daftar)) daftar = [{ perusahaan_id: daftar, persen: 100 }];
  const peta = new Map();
  for (const x of daftar) {
    const id = parseInt(x && x.perusahaan_id, 10) || 0;
    const persen = Number(x && x.persen);
    if (!id) throw new Error('Pilih perusahaannya.');
    if (!(persen > 0)) continue; // baris 0% diabaikan
    if (persen > 100) throw new Error('Persentase tidak boleh lebih dari 100.');
    peta.set(id, (peta.get(id) || 0) + persen);
  }
  if (!peta.size) throw new Error('Isi persentase pembagiannya.');
  const total = [...peta.values()].reduce((s, n) => s + n, 0);
  if (Math.abs(total - 100) > 0.01) throw new Error(`Jumlah persentase harus 100 (sekarang ${bulat4(total)}).`);
  const hasil = [];
  for (const [id, persen] of peta) {
    const p = await perusahaan.ambil(db, id);
    if (!p.aktif) throw new Error(`Perusahaan "${p.nama}" sudah dinonaktifkan.`);
    if (boleh && !boleh.includes(id)) throw new Error(`Akun ini tidak boleh mencatat untuk ${p.nama}.`);
    hasil.push({ perusahaan_id: id, persen: Math.round(persen * 1e9) / 1e9 }); // presisi tinggi supaya pembagian gaji tidak meleset beberapa rupiah
  }
  return hasil.sort((a, b) => a.perusahaan_id - b.perusahaan_id);
}

async function simpan(db, jenis, refId, daftar) {
  if (!JENIS.includes(jenis)) throw new Error('Jenis pembagian tidak dikenal.');
  await db.prepare('DELETE FROM bagian WHERE jenis = ? AND ref_id = ?').run(jenis, refId);
  const tambah = db.prepare('INSERT INTO bagian (jenis, ref_id, perusahaan_id, persen) VALUES (?, ?, ?, ?)');
  for (const x of daftar) await tambah.run(jenis, refId, x.perusahaan_id, x.persen);
  return daftar;
}

/** Pembagian satu dokumen, dengan nama perusahaannya. Dokumen lama tanpa catatan = 100% perusahaan pertama. */
async function ambil(db, jenis, refId) {
  const baris = await db.prepare(`SELECT b.perusahaan_id, b.persen, p.nama FROM bagian b JOIN perusahaan p ON p.id = b.perusahaan_id
    WHERE b.jenis = ? AND b.ref_id = ? ORDER BY b.perusahaan_id`).all(jenis, refId);
  if (baris.length) return baris;
  const p = await perusahaan.ambil(db, await perusahaan.utama(db));
  return [{ perusahaan_id: p.id, persen: 100, nama: p.nama }];
}

/** Tulisan ringkas: "Tempuny" atau "Dans Group 60% · Tempuny 40%". */
const tulis = (daftar) => (daftar.length === 1 ? daftar[0].nama : daftar.map((x) => `${x.nama} ${bulat4(x.persen)}%`).join(' · '));

/** Pecah satu jumlah uang menurut pembagian. Pembulatan ditaruh di baris terakhir supaya jumlahnya tetap sama. */
function pecah(jumlah, daftar) {
  const total = Math.round(jumlah);
  let sisa = total;
  return daftar.map((x, i) => {
    const n = i === daftar.length - 1 ? sisa : Math.round((total * x.persen) / 100);
    sisa -= n;
    return { perusahaan_id: x.perusahaan_id, jumlah: n };
  });
}

/** Persen milik satu perusahaan pada satu dokumen (0 kalau tidak ikut). */
async function persenUntuk(db, jenis, refId, idPerusahaan) {
  const x = (await ambil(db, jenis, refId)).find((b) => b.perusahaan_id === idPerusahaan);
  return x ? x.persen : 0;
}

/** Potongan SQL: persen milik perusahaan `lingkup` untuk baris ber-alias `alias` (100 kalau lingkupnya semua). */
function sqlPersen(jenis, alias, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n === 0) return '100.0';
  if (n < 0) return '0.0';
  // Dokumen lama tanpa catatan pembagian dianggap milik perusahaan pertama.
  return `COALESCE((SELECT g.persen FROM bagian g WHERE g.jenis = '${jenis}' AND g.ref_id = ${alias}.id AND g.perusahaan_id = ${n}),
    CASE WHEN NOT EXISTS (SELECT 1 FROM bagian g WHERE g.jenis = '${jenis}' AND g.ref_id = ${alias}.id) AND ${n} = (SELECT MIN(id) FROM perusahaan) THEN 100.0 ELSE 0.0 END)`;
}
/** Syarat SQL: dokumen ber-alias `alias` ikut dimiliki perusahaan `lingkup`. Kosong kalau lingkupnya semua. */
function sqlIkut(jenis, alias, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  return n === 0 ? '' : `${sqlPersen(jenis, alias, n)} > 0`;
}
const ikut = async (db, jenis, refId, lingkup) => (parseInt(lingkup, 10) || 0) === 0 || (await persenUntuk(db, jenis, refId, parseInt(lingkup, 10))) > 0;

// ---------- Pola pembagian tersimpan ----------
async function daftarPola(db, { semua = false } = {}) {
  const daftar = await db.prepare(`SELECT id, nama, aktif FROM pola_bagi ${semua ? '' : 'WHERE aktif = 1'} ORDER BY aktif DESC, nama`).all();
  return await Promise.all(daftar.map(async (p) => { const bagi = await ambil(db, 'pola', p.id); return { ...p, bagi, tulisan: tulis(bagi) }; }));
}

async function simpanPola(db, id, isian) {
  const nama = teks(isian.nama, 60);
  if (nama.length < 2) throw new Error('Nama pembagian minimal 2 karakter, misalnya "Sewa gedung 60/40".');
  const idP = parseInt(id, 10) || 0;
  if (await db.prepare('SELECT 1 AS x FROM pola_bagi WHERE nama = ? AND id <> ?').get(nama, idP)) throw new Error(`Pembagian "${nama}" sudah ada.`);
  const bagi = await rapikan(db, isian.bagi);
  if (bagi.length < 2) throw new Error('Pembagian tersimpan harus memuat minimal dua perusahaan.');
  let idBaru = idP;
  if (idP) {
    const lama = await db.prepare('SELECT * FROM pola_bagi WHERE id = ?').get(idP);
    if (!lama) throw new Error('Pembagian tidak ditemukan.');
    await db.prepare('UPDATE pola_bagi SET nama = ?, aktif = ? WHERE id = ?').run(nama, isian.aktif === undefined ? lama.aktif : (isian.aktif ? 1 : 0), idP);
  } else {
    idBaru = Number((await db.prepare('INSERT INTO pola_bagi (nama) VALUES (?)').run(nama)).lastInsertRowid);
  }
  await simpan(db, 'pola', idBaru, bagi);
  return idBaru;
}

module.exports = { rapikan, simpan, ambil, tulis, pecah, persenUntuk, sqlPersen, sqlIkut, ikut, daftarPola, simpanPola };
