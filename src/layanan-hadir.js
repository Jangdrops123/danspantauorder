// Kepegawaian > Absensi, Cuti & Izin, dan Lembur.
//   Absensi : satu catatan per karyawan per hari. Karyawan absen sendiri (masuk / pulang) dari akunnya;
//             pengelola bisa mengisi atau membetulkan catatan siapa pun.
//   Cuti    : diajukan karyawan, diputuskan pengelola. Yang disetujui otomatis mengisi absensi hari-harinya.
//   Lembur  : diajukan karyawan, diputuskan pengelola. Upahnya dihitung saat disetujui dan masuk penggajian.
const { kunciBaris, denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const karyawan = require('./layanan-karyawan');

const { teks, tanggalSah } = karyawan;
const STATUS_ABSEN = { hadir: 'Hadir', izin: 'Izin', sakit: 'Sakit', cuti: 'Cuti', alpha: 'Tanpa keterangan', libur: 'Libur' };
const JENIS_CUTI = { cuti: 'Cuti tahunan', izin: 'Izin', sakit: 'Sakit' };
const STATUS_AJUAN = { diajukan: 'Menunggu', disetujui: 'Disetujui', ditolak: 'Ditolak', batal: 'Dibatalkan' };
const jamSah = (j) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(j || ''));
const menit = (j) => Number(j.slice(0, 2)) * 60 + Number(j.slice(3, 5));
const bulanSah = (b) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b || '')) ? String(b) : hariIni().slice(0, 7));

/** Menit terlambat dari jam masuk, setelah dikurangi toleransi (0 kalau masih dalam toleransi). */
async function hitungTerlambat(db, jamMasuk) {
  const a = await karyawan.ambilAturan(db);
  const lewat = menit(jamMasuk) - menit(a.jam_masuk);
  return lewat > a.toleransi ? lewat : 0;
}

// ---------- Absensi ----------
/** Karyawan menekan "Absen masuk" atau "Absen pulang" dari akunnya sendiri. */
async function absenSendiri(db, karyawanId, arah) {
  return denganKunci(db, 'karyawan', karyawanId, async () => {
    const k = await karyawan.ambil(db, karyawanId);
    const kini = sekarang();
    const [tgl, jam] = [kini.slice(0, 10), kini.slice(11, 16)];
    const ada = await db.prepare('SELECT * FROM absensi WHERE karyawan_id = ? AND tanggal = ?').get(k.id, tgl);
    if (arah === 'masuk') {
      if (ada && ada.masuk) throw new Error(`Sudah absen masuk hari ini pukul ${ada.masuk}.`);
      if (ada && ada.status !== 'hadir') throw new Error(`Hari ini tercatat ${STATUS_ABSEN[ada.status].toLowerCase()}. Hubungi pengelola kalau keliru.`);
      const telat = await hitungTerlambat(db, jam);
      if (ada) await db.prepare('UPDATE absensi SET masuk = ?, terlambat = ? WHERE id = ?').run(jam, telat, ada.id);
      else await db.prepare("INSERT INTO absensi (karyawan_id, tanggal, masuk, status, terlambat, oleh) VALUES (?, ?, ?, 'hadir', ?, ?)").run(k.id, tgl, jam, telat, k.nama);
      return { tanggal: tgl, masuk: jam, terlambat: telat };
    }
    if (!ada || !ada.masuk) throw new Error('Belum absen masuk hari ini.');
    if (ada.pulang) throw new Error(`Sudah absen pulang hari ini pukul ${ada.pulang}.`);
    await db.prepare('UPDATE absensi SET pulang = ? WHERE id = ?').run(jam, ada.id);
    return { tanggal: tgl, masuk: ada.masuk, pulang: jam };
  });
}

/** Pengelola mengisi / membetulkan absensi satu karyawan pada satu tanggal. Status kosong = hapus catatannya. */
async function aturAbsen(db, { karyawan_id, tanggal, status, masuk = '', pulang = '', catatan = '' }, oleh = '') {
  const k = await karyawan.ambil(db, karyawan_id);
  // Kunci karyawan seperti absenSendiri: tanpa itu, sisipan keduanya bisa saling tunggu (kunci FK vs baris unik) sampai deadlock.
  return denganKunci(db, 'karyawan', k.id, async () => await aturAbsenTerkunci(db, k, { tanggal, status, masuk, pulang, catatan }, oleh));
}
async function aturAbsenTerkunci(db, k, { tanggal, status, masuk, pulang, catatan }, oleh) {
  const tgl = tanggalSah(tanggal, 'Tanggal');
  if (tgl > hariIni()) throw new Error('Absensi tidak bisa diisi untuk tanggal yang belum terjadi.');
  if (!status) { await db.prepare('DELETE FROM absensi WHERE karyawan_id = ? AND tanggal = ?').run(k.id, tgl); return true; }
  if (!STATUS_ABSEN[status]) throw new Error('Status absensi tidak dikenal.');
  const hadir = status === 'hadir';
  if (hadir && masuk && !jamSah(masuk)) throw new Error('Jam masuk ditulis seperti 08:05.');
  if (hadir && pulang && !jamSah(pulang)) throw new Error('Jam pulang ditulis seperti 17:00.');
  if (hadir && masuk && pulang && pulang < masuk) throw new Error('Jam pulang tidak boleh sebelum jam masuk.');
  const telat = hadir && masuk ? await hitungTerlambat(db, masuk) : 0;
  await db.prepare(`INSERT INTO absensi (karyawan_id, tanggal, masuk, pulang, status, terlambat, catatan, oleh) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(karyawan_id, tanggal) DO UPDATE SET masuk = excluded.masuk, pulang = excluded.pulang, status = excluded.status,
      terlambat = excluded.terlambat, catatan = excluded.catatan, oleh = excluded.oleh`)
    .run(k.id, tgl, hadir ? (masuk || null) : null, hadir ? (pulang || null) : null, status, telat, teks(catatan, 120), oleh);
  return true;
}

/** Absensi semua karyawan aktif pada satu tanggal (yang belum punya catatan tetap tampil, kosong). */
async function harian(db, tanggal) {
  const tgl = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal)) ? tanggal : hariIni();
  return {
    tanggal: tgl,
    baris: (await db.prepare(`SELECT k.id AS karyawan_id, k.nip, k.nama, k.jabatan, a.masuk, a.pulang, a.status, a.terlambat, a.catatan
      FROM karyawan k LEFT JOIN absensi a ON a.karyawan_id = k.id AND a.tanggal = ?
      WHERE k.aktif = 1 AND k.tanggal_masuk <= ? ORDER BY k.nama`).all(tgl, tgl)).map((b) => ({ ...b, nama_status: b.status ? STATUS_ABSEN[b.status] : '' })),
  };
}

/** Rekap satu bulan per karyawan. `karyawanId` diisi = hanya orang itu (untuk tampilan milik sendiri). */
async function rekap(db, bulan, karyawanId = 0) {
  const bln = bulanSah(bulan);
  const id = parseInt(karyawanId, 10) || 0;
  const baris = await db.prepare(`SELECT k.id AS karyawan_id, k.nip, k.nama, k.jabatan,
      COALESCE(SUM((a.status = 'hadir')::int), 0) AS hadir, COALESCE(SUM((a.status = 'izin')::int), 0) AS izin, COALESCE(SUM((a.status = 'sakit')::int), 0) AS sakit,
      COALESCE(SUM((a.status = 'cuti')::int), 0) AS cuti, COALESCE(SUM((a.status = 'alpha')::int), 0) AS alpha,
      COALESCE(SUM((a.terlambat > 0)::int), 0) AS kali_terlambat, COALESCE(SUM(a.terlambat), 0) AS menit_terlambat
    FROM karyawan k LEFT JOIN absensi a ON a.karyawan_id = k.id AND a.tanggal ILIKE ? ESCAPE ''
    WHERE (k.aktif = 1 OR a.id IS NOT NULL) AND (? = 0 OR k.id = ?) GROUP BY k.id ORDER BY k.nama`).all(`${bln}%`, id, id);
  return { bulan: bln, baris };
}

/** Catatan harian satu karyawan dalam satu bulan. */
async function riwayat(db, karyawanId, bulan) {
  return (await db.prepare('SELECT tanggal, masuk, pulang, status, terlambat, catatan FROM absensi WHERE karyawan_id = ? AND tanggal ILIKE ? ESCAPE \'\' ORDER BY tanggal DESC')
    .all(parseInt(karyawanId, 10) || 0, `${bulanSah(bulan)}%`)).map((a) => ({ ...a, nama_status: STATUS_ABSEN[a.status] }));
}

// ---------- Cuti & izin ----------
/** Daftar tanggal dari..sampai tanpa hari Minggu (hari kerja Senin-Sabtu). */
function hariKerja(dari, sampai) {
  const hasil = [];
  for (let d = new Date(`${dari}T00:00:00Z`); d.toISOString().slice(0, 10) <= sampai; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0) hasil.push(d.toISOString().slice(0, 10));
  }
  return hasil;
}

/** Sisa jatah cuti tahunan pada tahun itu (hanya jenis "cuti" yang mengurangi jatah). */
async function sisaCuti(db, karyawanId, tahun = hariIni().slice(0, 4)) {
  const k = await karyawan.ambil(db, karyawanId);
  const terpakai = (await db.prepare("SELECT COALESCE(SUM(hari), 0) AS n FROM cuti WHERE karyawan_id = ? AND jenis = 'cuti' AND status = 'disetujui' AND dari ILIKE ? ESCAPE ''").get(k.id, `${tahun}%`)).n;
  return { jatah: k.jatah_cuti, terpakai, sisa: k.jatah_cuti - terpakai };
}

async function ajukanCuti(db, karyawanId, { jenis, dari, sampai, alasan = '' }, oleh = '') {
  return denganKunci(db, 'karyawan', karyawanId, async () => {
    const k = await karyawan.ambil(db, karyawanId);
    if (!JENIS_CUTI[jenis]) throw new Error('Pilih jenisnya: cuti, izin, atau sakit.');
    const a = tanggalSah(dari, 'Tanggal mulai');
    const b = tanggalSah(sampai || dari, 'Tanggal selesai');
    if (b < a) throw new Error('Tanggal selesai tidak boleh sebelum tanggal mulai.');
    const hari = hariKerja(a, b);
    if (!hari.length) throw new Error('Rentang itu hanya berisi hari Minggu.');
    if (hari.length > 60) throw new Error('Paling lama 60 hari kerja dalam satu pengajuan.');
    if (teks(alasan, 200).length < 3) throw new Error('Isi alasannya.');
    if (jenis === 'cuti' && hari.length > (await sisaCuti(db, k.id, a.slice(0, 4))).sisa) throw new Error(`Sisa jatah cuti tidak cukup (sisa ${(await sisaCuti(db, k.id, a.slice(0, 4))).sisa} hari).`);
    if (await db.prepare("SELECT 1 AS x FROM cuti WHERE karyawan_id = ? AND status IN ('diajukan', 'disetujui') AND dari <= ? AND sampai >= ?").get(k.id, b, a)) throw new Error('Sudah ada pengajuan lain pada tanggal itu.');
    return Number((await db.prepare('INSERT INTO cuti (karyawan_id, jenis, dari, sampai, hari, alasan, dibuat_oleh, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(k.id, jenis, a, b, hari.length, teks(alasan, 200), oleh, sekarang())).lastInsertRowid);
  });
}

async function ambilCuti(db, id) {
  const c = await db.prepare('SELECT * FROM cuti WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!c) throw new Error('Pengajuan tidak ditemukan.');
  return c;
}

/** Setujui / tolak. Yang disetujui mengisi absensi tiap hari kerjanya. Pemanggil membungkus dalam transaksi. */
async function putuskanCuti(db, id, { setuju, catatan = '' }, oleh = '') {
  return denganKunci(db, 'cuti', id, async () => {
    const c = await ambilCuti(db, id);
    await kunciBaris(db, 'karyawan', c.karyawan_id); // urut abjad: cuti lalu karyawan (absensinya ikut diisi)
    if (c.status !== 'diajukan') throw new Error('Pengajuan ini sudah diputuskan.');
    if (setuju) {
      const isi = db.prepare(`INSERT INTO absensi (karyawan_id, tanggal, status, catatan, oleh) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(karyawan_id, tanggal) DO UPDATE SET status = excluded.status, masuk = NULL, pulang = NULL, terlambat = 0, catatan = excluded.catatan, oleh = excluded.oleh
        WHERE absensi.masuk IS NULL`); // hari yang sudah absen masuk tidak ditimpa
      for (const h of hariKerja(c.dari, c.sampai)) await isi.run(c.karyawan_id, h, c.jenis, teks(c.alasan, 120), oleh);
    }
    await db.prepare('UPDATE cuti SET status = ?, diputus_oleh = ?, diputus_pada = ?, catatan_putus = ? WHERE id = ?').run(setuju ? 'disetujui' : 'ditolak', oleh, sekarang(), teks(catatan, 200), c.id);
    return true;
  });
}

/** Batalkan pengajuan. Yang sudah disetujui: catatan absensinya ikut dihapus. */
async function batalkanCuti(db, id) {
  return denganKunci(db, 'cuti', id, async () => {
    const c = await ambilCuti(db, id);
    if (!['diajukan', 'disetujui'].includes(c.status)) throw new Error('Pengajuan ini tidak bisa dibatalkan lagi.');
    if (c.status === 'disetujui') await db.prepare('DELETE FROM absensi WHERE karyawan_id = ? AND status = ? AND tanggal BETWEEN ? AND ?').run(c.karyawan_id, c.jenis, c.dari, c.sampai);
    await db.prepare("UPDATE cuti SET status = 'batal' WHERE id = ?").run(c.id);
    return c;
  });
}

async function daftarCuti(db, { status = '', karyawanId = 0 } = {}) {
  const id = parseInt(karyawanId, 10) || 0;
  return (await db.prepare(`SELECT c.*, k.nama, k.nip FROM cuti c JOIN karyawan k ON k.id = c.karyawan_id
    WHERE (? = '' OR c.status = ?) AND (? = 0 OR c.karyawan_id = ?) ORDER BY c.status = 'diajukan' DESC, c.dari DESC, c.id DESC LIMIT 500`)
    .all(STATUS_AJUAN[status] ? status : '', status, id, id)).map((c) => ({ ...c, nama_jenis: JENIS_CUTI[c.jenis], nama_status: STATUS_AJUAN[c.status] }));
}

// ---------- Lembur ----------
/**
 * Upah lembur. Kalau karyawan punya tarif lembur per jam, itu yang dipakai. Kalau tidak, memakai rumus umum:
 * upah sejam = (gaji pokok + tunjangan) / 173; jam pertama dibayar 1,5 kali, jam berikutnya 2 kali.
 */
function upahLembur(k, jam) {
  if (k.tarif_lembur > 0) return Math.round(k.tarif_lembur * jam);
  const sejam = (k.gaji_pokok + k.tunjangan) / 173;
  return Math.round(sejam * (Math.min(jam, 1) * 1.5 + Math.max(0, jam - 1) * 2));
}

async function ajukanLembur(db, karyawanId, { tanggal, jam, alasan = '' }, oleh = '') {
  return denganKunci(db, 'karyawan', karyawanId, async () => {
    const k = await karyawan.ambil(db, karyawanId);
    const tgl = tanggalSah(tanggal, 'Tanggal lembur');
    const n = Math.round(Number(jam) * 2) / 2; // kelipatan setengah jam
    if (!(n >= 0.5 && n <= 12)) throw new Error('Jam lembur harus antara 0,5 dan 12 jam.');
    if (teks(alasan, 200).length < 3) throw new Error('Isi pekerjaan yang dilemburkan.');
    if (await db.prepare("SELECT 1 AS x FROM lembur WHERE karyawan_id = ? AND tanggal = ? AND status IN ('diajukan', 'disetujui')").get(k.id, tgl)) throw new Error('Sudah ada pengajuan lembur pada tanggal itu.');
    return Number((await db.prepare('INSERT INTO lembur (karyawan_id, tanggal, jam, alasan, dibuat_oleh, dibuat) VALUES (?, ?, ?, ?, ?, ?)').run(k.id, tgl, n, teks(alasan, 200), oleh, sekarang())).lastInsertRowid);
  });
}

async function ambilLembur(db, id) {
  const l = await db.prepare('SELECT * FROM lembur WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!l) throw new Error('Pengajuan lembur tidak ditemukan.');
  return l;
}

async function putuskanLembur(db, id, { setuju, catatan = '' }, oleh = '') {
  return denganKunci(db, 'lembur', id, async () => {
    const l = await ambilLembur(db, id);
    if (l.status !== 'diajukan') throw new Error('Pengajuan ini sudah diputuskan.');
    const upah = setuju ? upahLembur(await karyawan.ambil(db, l.karyawan_id), l.jam) : 0;
    await db.prepare('UPDATE lembur SET status = ?, upah = ?, diputus_oleh = ?, diputus_pada = ?, catatan_putus = ? WHERE id = ?').run(setuju ? 'disetujui' : 'ditolak', upah, oleh, sekarang(), teks(catatan, 200), l.id);
    return true;
  });
}

async function batalkanLembur(db, id) {
  return denganKunci(db, 'lembur', id, async () => {
    const l = await ambilLembur(db, id);
    if (!['diajukan', 'disetujui'].includes(l.status)) throw new Error('Pengajuan ini tidak bisa dibatalkan lagi.');
    await db.prepare("UPDATE lembur SET status = 'batal', upah = 0 WHERE id = ?").run(l.id);
    return l;
  });
}

async function daftarLembur(db, { status = '', karyawanId = 0, denganUpah = true } = {}) {
  const id = parseInt(karyawanId, 10) || 0;
  return (await db.prepare(`SELECT l.*, k.nama, k.nip FROM lembur l JOIN karyawan k ON k.id = l.karyawan_id
    WHERE (? = '' OR l.status = ?) AND (? = 0 OR l.karyawan_id = ?) ORDER BY l.status = 'diajukan' DESC, l.tanggal DESC, l.id DESC LIMIT 500`)
    .all(STATUS_AJUAN[status] ? status : '', status, id, id)).map((l) => ({ ...l, upah: denganUpah ? l.upah : undefined, nama_status: STATUS_AJUAN[l.status] }));
}

module.exports = {
  STATUS_ABSEN, JENIS_CUTI, STATUS_AJUAN, absenSendiri, aturAbsen, harian, rekap, riwayat, hariKerja, sisaCuti,
  ajukanCuti, ambilCuti, putuskanCuti, batalkanCuti, daftarCuti, upahLembur, ajukanLembur, ambilLembur, putuskanLembur, batalkanLembur, daftarLembur,
};
