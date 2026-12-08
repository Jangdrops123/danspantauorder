// Kepegawaian > Data Karyawan, aturan kepegawaian, dan Kinerja (dari data scan gudang).
// Seorang karyawan bisa ditautkan ke akun masuk aplikasi (pengguna_id): dengan itu ia bisa absen sendiri,
// mengajukan cuti / lembur / kasbon, dan melihat slip gajinya sendiri.
const { sekarang, hariIni } = require('./waktu');
const { nilaiPengaturan, simpanPengaturan, transaksi, kunciBaris } = require('./db');

const STATUS = { tetap: 'Tetap', kontrak: 'Kontrak', harian: 'Harian / lepas', magang: 'Magang' };
// Status PTKP: TK = tidak kawin, K = kawin; angka = jumlah tanggungan (maksimal 3).
const PTKP = ['TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3'];
const teks = require('./teks');

function uang(v, nama) {
  const n = v === undefined || v === null || v === '' ? 0 : Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 1e10) throw new Error(`${nama} harus angka 0 atau lebih.`);
  return n;
}
function tanggalSah(t, nama, wajib = true) {
  const s = String(t || '');
  if (!s) { if (wajib) throw new Error(`${nama} wajib diisi.`); return null; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error(`${nama} tidak sah.`);
  return s;
}

async function ambilAturan(db) {
  const angka = async (k, bawaan, maks) => { const n = Number(await nilaiPengaturan(db, k)); return Number.isFinite(n) && n >= 0 && n <= maks ? n : bawaan; };
  const jam = await nilaiPengaturan(db, 'pegawai_jam_masuk');
  return {
    jam_masuk: /^([01]\d|2[0-3]):[0-5]\d$/.test(jam) ? jam : '08:00',
    toleransi: await angka('pegawai_toleransi', 10, 240),
    hari_kerja: Math.max(1, await angka('pegawai_hari_kerja', 26, 31)),
    bpjs_kes: await angka('pegawai_bpjs_kes', 1, 20), bpjs_jht: await angka('pegawai_bpjs_jht', 2, 20), bpjs_jp: await angka('pegawai_bpjs_jp', 1, 20),
  };
}

async function simpanAturan(db, isian) {
  if (isian.jam_masuk !== undefined) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(isian.jam_masuk))) throw new Error('Jam masuk ditulis seperti 08:00.');
    await simpanPengaturan(db, 'pegawai_jam_masuk', isian.jam_masuk);
  }
  const angka = async (k, kunci, maks, nama) => {
    if (isian[k] === undefined || isian[k] === '') return;
    const n = Number(String(isian[k]).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > maks) throw new Error(`${nama} harus antara 0 dan ${maks}.`);
    await simpanPengaturan(db, kunci, n);
  };
  await angka('toleransi', 'pegawai_toleransi', 240, 'Toleransi terlambat');
  await angka('hari_kerja', 'pegawai_hari_kerja', 31, 'Hari kerja sebulan');
  await angka('bpjs_kes', 'pegawai_bpjs_kes', 20, 'Potongan BPJS Kesehatan');
  await angka('bpjs_jht', 'pegawai_bpjs_jht', 20, 'Potongan JHT');
  await angka('bpjs_jp', 'pegawai_bpjs_jp', 20, 'Potongan Jaminan Pensiun');
  return ambilAturan(db);
}

async function ambil(db, id) {
  const k = await db.prepare('SELECT * FROM karyawan WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!k) throw new Error('Karyawan tidak ditemukan.');
  return k;
}

/** Karyawan yang ditautkan ke akun masuk ini, atau null. */
async function dariPengguna(db, penggunaId) {
  return await db.prepare('SELECT * FROM karyawan WHERE pengguna_id = ? AND aktif = 1').get(penggunaId) || null;
}

async function daftar(db, { cari = '', denganGaji = true, perusahaan = 0 } = {}) {
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  const bagi = require('./layanan-bagi');
  const ikut = bagi.sqlIkut('karyawan', 'k', perusahaan);
  const hasil = [];
  for (const k of await db.prepare(`SELECT k.*, (SELECT p.username FROM pengguna p WHERE p.id = k.pengguna_id) AS akun
    FROM karyawan k WHERE (? = '' OR k.nama ILIKE ? ESCAPE '' OR k.nip ILIKE ? ESCAPE '' OR k.jabatan ILIKE ? ESCAPE '') ${ikut ? `AND ${ikut}` : ''} ORDER BY k.aktif DESC, k.nama`)
    .all(kata, `%${kata}%`, `%${kata}%`, `%${kata}%`)) {
    const b = await bagi.ambil(db, 'karyawan', k.id);
    hasil.push({ ...k, bagi: b, untuk: bagi.tulis(b) });
  }
  return hasil.map((k) => ({ ...k, nama_status: STATUS[k.status] || k.status, ...(denganGaji ? {} : { gaji_pokok: undefined, tunjangan: undefined, tarif_lembur: undefined }) }));
}

/** Nama dan nomor saja, untuk pilihan di formulir menu lain. */
async function pilihan(db, perusahaan = 0) {
  const ikut = require('./layanan-bagi').sqlIkut('karyawan', 'k', perusahaan);
  return db.prepare(`SELECT k.id, k.nip, k.nama, k.jabatan FROM karyawan k WHERE k.aktif = 1 ${ikut ? `AND ${ikut}` : ''} ORDER BY k.nama`).all();
}

async function nipBerikut(db) {
  // Urut menurut awalan angka sesudah K (seperti CAST di SQLite); 'K01A' tidak boleh menggagalkan query.
  const terakhir = await db.prepare("SELECT nip FROM karyawan WHERE nip ~ '^K[0-9]' ORDER BY CAST(substring(nip from '^K([0-9]{1,18})') AS bigint) DESC LIMIT 1").get();
  return `K${String((terakhir ? parseInt(terakhir.nip.slice(1), 10) || 0 : 0) + 1).padStart(3, '0')}`;
}

/** Tambah (id kosong) atau ubah karyawan. */
async function simpan(db, id, isian) {
  return transaksi(db, async () => await simpanDalam(db, id, isian));
}
async function simpanDalam(db, id, isian) {
  const idK = parseInt(id, 10) || 0;
  const lama = idK ? await ambil(db, idK) : null;
  const nama = teks(isian.nama, 80);
  if (nama.length < 2) throw new Error('Nama karyawan minimal 2 karakter.');
  const status = isian.status || (lama ? lama.status : 'tetap');
  if (!STATUS[status]) throw new Error('Pilih status karyawan.');
  const ptkp = isian.ptkp || (lama ? lama.ptkp : 'TK/0');
  if (!PTKP.includes(ptkp)) throw new Error('Status PTKP tidak dikenal.');
  const masuk = tanggalSah(isian.tanggal_masuk || (lama && lama.tanggal_masuk) || hariIni(), 'Tanggal masuk');
  const keluar = tanggalSah(isian.tanggal_keluar, 'Tanggal keluar', false);
  if (keluar && keluar < masuk) throw new Error('Tanggal keluar tidak boleh sebelum tanggal masuk.');
  const nip = teks(isian.nip, 20) || (lama ? lama.nip : await nipBerikut(db));
  if (await db.prepare('SELECT 1 AS x FROM karyawan WHERE nip = ? AND id <> ?').get(nip, idK)) throw new Error(`Nomor karyawan ${nip} sudah dipakai.`);
  const jatah = isian.jatah_cuti === undefined || isian.jatah_cuti === '' ? (lama ? lama.jatah_cuti : 12) : parseInt(isian.jatah_cuti, 10);
  if (!(jatah >= 0 && jatah <= 60)) throw new Error('Jatah cuti setahun harus 0 sampai 60 hari.');
  let penggunaId = isian.pengguna_id === undefined ? (lama ? lama.pengguna_id : null) : (parseInt(isian.pengguna_id, 10) || null);
  if (penggunaId) {
    await kunciBaris(db, 'pengguna', penggunaId); // induk alami: satu akun masuk hanya untuk satu karyawan
    if (!await db.prepare('SELECT 1 AS x FROM pengguna WHERE id = ?').get(penggunaId)) throw new Error('Akun masuk itu tidak ditemukan.');
    if (await db.prepare('SELECT 1 AS x FROM karyawan WHERE pengguna_id = ? AND id <> ?').get(penggunaId, idK)) throw new Error('Akun masuk itu sudah ditautkan ke karyawan lain.');
  } else penggunaId = null;
  const nilai = [nip, nama, teks(isian.jabatan, 60), status, masuk, keluar,
    uang(isian.gaji_pokok ?? (lama && lama.gaji_pokok), 'Gaji pokok'), uang(isian.tunjangan ?? (lama && lama.tunjangan), 'Tunjangan'),
    uang(isian.tarif_lembur ?? (lama && lama.tarif_lembur), 'Tarif lembur'),
    (isian.bpjs === undefined ? (lama ? lama.bpjs : 0) : (isian.bpjs ? 1 : 0)), ptkp, jatah,
    teks(isian.nik, 20), teks(isian.npwp, 30), teks(isian.telepon, 30), teks(isian.alamat, 200), teks(isian.rekening, 80), penggunaId,
    // Karyawan yang sudah keluar otomatis nonaktif.
    keluar && keluar <= hariIni() ? 0 : (isian.aktif === undefined ? (lama ? lama.aktif : 1) : (isian.aktif ? 1 : 0))];
  // Karyawan satu perusahaan, atau karyawan bersama dengan persentase beban gajinya.
  const bagi = require('./layanan-bagi');
  const kosong = isian.bagi === undefined || isian.bagi === null || isian.bagi === '' || (Array.isArray(isian.bagi) && !isian.bagi.length);
  const pembagian = lama && kosong ? null : await bagi.rapikan(db, isian.bagi);
  if (lama) {
    if (pembagian) await bagi.simpan(db, 'karyawan', idK, pembagian);
    await db.prepare(`UPDATE karyawan SET nip = ?, nama = ?, jabatan = ?, status = ?, tanggal_masuk = ?, tanggal_keluar = ?, gaji_pokok = ?, tunjangan = ?, tarif_lembur = ?,
      bpjs = ?, ptkp = ?, jatah_cuti = ?, nik = ?, npwp = ?, telepon = ?, alamat = ?, rekening = ?, pengguna_id = ?, aktif = ? WHERE id = ?`).run(...nilai, idK);
    return idK;
  }
  const idBaru = Number((await db.prepare(`INSERT INTO karyawan (nip, nama, jabatan, status, tanggal_masuk, tanggal_keluar, gaji_pokok, tunjangan, tarif_lembur, bpjs, ptkp, jatah_cuti,
    nik, npwp, telepon, alamat, rekening, pengguna_id, aktif, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...nilai, sekarang())).lastInsertRowid);
  await bagi.simpan(db, 'karyawan', idBaru, pembagian);
  return idBaru;
}

/** Akun masuk yang belum ditautkan ke karyawan mana pun (ditambah akun milik karyawan `kecuali`). */
async function akunBebas(db, kecuali = 0) {
  return db.prepare(`SELECT p.id, p.username, p.nama FROM pengguna p WHERE p.aktif = 1 AND p.pengembang = 0
    AND NOT EXISTS (SELECT 1 FROM karyawan k WHERE k.pengguna_id = p.id AND k.id <> ?) ORDER BY p.nama`).all(parseInt(kecuali, 10) || 0);
}

/**
 * Kinerja gudang: jumlah scan tiap orang pada rentang tanggal, dari data pesanan.
 * Nama diambil dari kolom "oleh" tiap tahap scan (nama akun yang sedang masuk saat men-scan).
 */
async function kinerja(db, { dari, sampai } = {}) {
  const awal = /^\d{4}-\d{2}-\d{2}$/.test(String(dari)) ? dari : `${hariIni().slice(0, 7)}-01`;
  const akhir = /^\d{4}-\d{2}-\d{2}$/.test(String(sampai)) ? sampai : hariIni();
  const TAHAP = { ambil: 'ambil', packing: 'packing', siap: 'siap', retur: 'retur' };
  const orang = new Map();
  const wadah = (nama) => { if (!orang.has(nama)) orang.set(nama, { nama, ambil: 0, packing: 0, siap: 0, retur: 0, hari: new Set() }); return orang.get(nama); };
  const hitung = async (kolomPada, kolomOleh, kunci) => {
    for (const r of await db.prepare(`SELECT ${kolomOleh} AS oleh, substr(${kolomPada}, 1, 10) AS hari, COUNT(*) AS n FROM orders
        WHERE ${kolomPada} IS NOT NULL AND ${kolomOleh} IS NOT NULL AND ${kolomOleh} <> '' AND substr(${kolomPada}, 1, 10) BETWEEN ? AND ? GROUP BY oleh, hari ORDER BY oleh, hari`).all(awal, akhir)) {
      const w = wadah(r.oleh);
      w[kunci] += r.n;
      w.hari.add(r.hari);
    }
  };
  await hitung('ambil_pada', 'ambil_oleh', TAHAP.ambil);
  await hitung('packing_pada', 'packing_oleh', TAHAP.packing);
  await hitung('siap_pada', 'siap_oleh', TAHAP.siap);
  await hitung('retur_diterima_pada', 'retur_oleh', TAHAP.retur);
  const jabatan = new Map((await db.prepare('SELECT p.nama, k.jabatan FROM karyawan k JOIN pengguna p ON p.id = k.pengguna_id').all()).map((r) => [r.nama, r.jabatan]));
  const baris = [...orang.values()].map((w) => {
    const total = w.ambil + w.packing + w.siap + w.retur;
    return { nama: w.nama, jabatan: jabatan.get(w.nama) || '', ambil: w.ambil, packing: w.packing, siap: w.siap, retur: w.retur, total, hariAktif: w.hari.size, rataPerHari: w.hari.size ? Math.round(total / w.hari.size) : 0 };
  }).sort((a, b) => b.total - a.total);
  return { dari: awal, sampai: akhir, baris, total: baris.reduce((s, b) => s + b.total, 0) };
}

module.exports = { STATUS, PTKP, ambilAturan, simpanAturan, ambil, dariPengguna, daftar, pilihan, simpan, akunBebas, kinerja, tanggalSah, uang, teks };
