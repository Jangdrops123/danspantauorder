// Kepegawaian > Kasbon dan Penggajian.
//   Kasbon     : diajukan karyawan, diputuskan pengelola. Yang disetujui menjadi piutang "kasbon" di menu
//                Hutang & Piutang (uangnya keluar dari akun Kas & Bank), lalu dicicil lewat potongan gaji.
//   Penggajian : satu periode per bulan. Draf dihitung dari data karyawan, absensi, lembur, dan kasbon;
//                pengelola bisa menambah bonus / potongan lain. Saat difinalkan:
//                  - beban gaji dicatat di menu Pengeluaran (kategori "Gaji & upah"),
//                  - gaji bersih keluar dari akun Kas & Bank,
//                  - potongan kasbon melunasi piutang kasbonnya,
//                  - BPJS dan PPh 21 yang dipotong tetap menjadi sisa hutang biaya sampai disetorkan.
// Fungsi yang mengubah data TIDAK membuka transaksi sendiri: pemanggil yang membungkusnya.
const { kunciBaris, denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const karyawan = require('./layanan-karyawan');
const biaya = require('./layanan-pengeluaran');
const hp = require('./layanan-hutang-piutang');
const lunas = require('./layanan-pelunasan');
const { ambilPajak } = require('./pajak');

const { teks, uang, tanggalSah } = karyawan;
const STATUS_AJUAN = { diajukan: 'Menunggu', disetujui: 'Disetujui', ditolak: 'Ditolak', batal: 'Dibatalkan' };
const KATEGORI_GAJI = 'Gaji & upah';
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const namaBulan = (b) => `${NAMA_BULAN[Number(b.slice(5)) - 1]} ${b.slice(0, 4)}`;
const bulanSah = (b) => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b || ''))) throw new Error('Pilih bulan gajinya.'); return String(b); };
const akhirBulan = (b) => `${b}-${String(new Date(Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5)), 0)).getUTCDate()).padStart(2, '0')}`;

// ---------- Kasbon ----------
const SQL_KASBON = `SELECT h.id, h.nomor, h.tanggal, h.jumlah, h.cicilan, h.keterangan, h.karyawan_id, k.nama, k.nip,
    ${lunas.sqlDibayar('hp', 'h')} AS dibayar FROM hutang_piutang h JOIN karyawan k ON k.id = h.karyawan_id
  WHERE h.batal = 0 AND h.jenis = 'piutang' AND h.kategori = 'kasbon'`;

/** Kasbon yang masih punya sisa, paling lama dulu. `karyawanId` kosong = semua karyawan. */
async function kasbonBerjalan(db, karyawanId = 0) {
  const id = parseInt(karyawanId, 10) || 0;
  return (await db.prepare(`${SQL_KASBON} AND (? = 0 OR h.karyawan_id = ?) ORDER BY h.tanggal, h.id`).all(id, id))
    .map((h) => ({ ...h, sisa: Math.max(0, h.jumlah - h.dibayar) })).filter((h) => h.sisa > 0);
}

async function ajukanKasbon(db, karyawanId, { jumlah, cicilan, alasan = '' }, oleh = '') {
  return denganKunci(db, 'karyawan', karyawanId, async () => {
    const k = await karyawan.ambil(db, karyawanId);
    const n = uang(jumlah, 'Jumlah kasbon');
    if (n <= 0) throw new Error('Jumlah kasbon harus lebih dari 0.');
    const c = uang(cicilan, 'Cicilan per gajian');
    if (c > n) throw new Error('Cicilan per gajian tidak boleh lebih besar dari jumlah kasbon.');
    if (teks(alasan, 200).length < 3) throw new Error('Isi keperluannya.');
    if (await db.prepare("SELECT 1 AS x FROM kasbon_ajuan WHERE karyawan_id = ? AND status = 'diajukan'").get(k.id)) throw new Error('Masih ada pengajuan kasbon yang menunggu keputusan.');
    return Number((await db.prepare('INSERT INTO kasbon_ajuan (karyawan_id, tanggal, jumlah, cicilan, alasan, dibuat_oleh, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(k.id, hariIni(), n, c, teks(alasan, 200), oleh, sekarang())).lastInsertRowid);
  });
}

/** Setujui / tolak. Disetujui: dibuat piutang kasbon; kalau `akun_id` diisi, uangnya keluar dari akun itu. */
async function putuskanKasbon(db, id, { setuju, akun_id, catatan = '' }, oleh = '') {
  return denganKunci(db, 'kasbon_ajuan', id, async () => {
    const a = await db.prepare('SELECT * FROM kasbon_ajuan WHERE id = ?').get(parseInt(id, 10) || 0);
    if (!a) throw new Error('Pengajuan kasbon tidak ditemukan.');
    if (a.status !== 'diajukan') throw new Error('Pengajuan ini sudah diputuskan.');
    let idHp = null;
    if (setuju) {
      const k = await karyawan.ambil(db, a.karyawan_id);
      // Kasbon dicatat atas perusahaan karyawannya (karyawan bersama: perusahaan dengan porsi terbesar).
      const porsi = (await require('./layanan-bagi').ambil(db, 'karyawan', k.id)).slice().sort((x, y) => y.persen - x.persen)[0];
      idHp = await hp.buat(db, { jenis: 'piutang', kategori: 'kasbon', pihak: k.nama, tanggal: hariIni(), jumlah: a.jumlah, akun_id, keterangan: `Kasbon ${k.nip}: ${a.alasan}`, perusahaan_id: porsi.perusahaan_id }, oleh);
      await db.prepare('UPDATE hutang_piutang SET karyawan_id = ?, cicilan = ? WHERE id = ?').run(k.id, a.cicilan, idHp);
    }
    await db.prepare('UPDATE kasbon_ajuan SET status = ?, hp_id = ?, diputus_oleh = ?, diputus_pada = ?, catatan_putus = ? WHERE id = ?')
      .run(setuju ? 'disetujui' : 'ditolak', idHp, oleh, sekarang(), teks(catatan, 200), a.id);
    return idHp;
  });
}

async function batalkanAjuanKasbon(db, id) {
  return denganKunci(db, 'kasbon_ajuan', id, async () => {
    const a = await db.prepare('SELECT * FROM kasbon_ajuan WHERE id = ?').get(parseInt(id, 10) || 0);
    if (!a) throw new Error('Pengajuan kasbon tidak ditemukan.');
    if (a.status !== 'diajukan') throw new Error('Hanya pengajuan yang masih menunggu yang bisa dibatalkan. Kasbon yang sudah cair dibatalkan dari menu Hutang & Piutang.');
    await db.prepare("UPDATE kasbon_ajuan SET status = 'batal' WHERE id = ?").run(a.id);
    return a;
  });
}

async function daftarKasbon(db, { karyawanId = 0 } = {}) {
  const id = parseInt(karyawanId, 10) || 0;
  const ajuan = (await db.prepare(`SELECT a.*, k.nama, k.nip FROM kasbon_ajuan a JOIN karyawan k ON k.id = a.karyawan_id
    WHERE (? = 0 OR a.karyawan_id = ?) ORDER BY a.status = 'diajukan' DESC, a.id DESC LIMIT 300`).all(id, id)).map((a) => ({ ...a, nama_status: STATUS_AJUAN[a.status] }));
  const berjalan = await kasbonBerjalan(db, id);
  return { ajuan, berjalan, totalSisa: berjalan.reduce((s, h) => s + h.sisa, 0) };
}

// ---------- PPh 21 ----------
const PTKP_DASAR = 54000000;
const PTKP_TAMBAH = 4500000; // kawin, dan tiap tanggungan (maksimal 3)
const LAPIS = [[60000000, 0.05], [190000000, 0.15], [250000000, 0.25], [4500000000, 0.30], [Infinity, 0.35]];

function ptkpSetahun(status) {
  const [kawin, tanggungan] = String(status || 'TK/0').split('/');
  return PTKP_DASAR + (kawin === 'K' ? PTKP_TAMBAH : 0) + Math.min(3, Math.max(0, parseInt(tanggungan, 10) || 0)) * PTKP_TAMBAH;
}

/**
 * Perkiraan PPh 21 sebulan dengan cara disetahunkan: penghasilan sebulan x 12, dikurangi biaya jabatan
 * (5%, maksimal 6 juta setahun), iuran pensiun yang dibayar karyawan, dan PTKP; dikenai tarif berlapis; dibagi 12.
 * Ini PERKIRAAN: potongan resmi tiap bulan memakai tabel tarif efektif (TER) dan dihitung ulang di akhir tahun.
 */
function pph21Bulanan({ bruto, iuranPensiun = 0, ptkp = 'TK/0' }) {
  const setahun = Math.max(0, bruto) * 12;
  const biayaJabatan = Math.min(setahun * 0.05, 6000000);
  let kena = Math.floor(Math.max(0, setahun - biayaJabatan - iuranPensiun * 12 - ptkpSetahun(ptkp)) / 1000) * 1000;
  let pajak = 0;
  for (const [lebar, tarif] of LAPIS) {
    const bagian = Math.min(kena, lebar);
    pajak += bagian * tarif;
    kena -= bagian;
    if (kena <= 0) break;
  }
  return Math.round(pajak / 12);
}

// ---------- Penggajian ----------
/** Angka turunan satu slip. Potongan kasbon dibatasi supaya gaji bersih tidak minus. */
function lengkapiSlip(s) {
  s.bruto = Math.max(0, s.gaji_pokok + s.tunjangan + s.lembur + s.bonus - s.pot_absen - s.pot_lain);
  s.pot_kasbon = Math.max(0, Math.min(s.pot_kasbon, s.bruto - s.pot_bpjs - s.pph21));
  s.bersih = s.bruto - s.pot_kasbon - s.pot_bpjs - s.pph21;
  return s;
}

/** Hitung isi slip satu karyawan untuk satu bulan dari data yang ada. `lama` = slip draf sebelumnya (isian manualnya dipertahankan). */
async function hitungSlip(db, k, bulan, lama = null) {
  const a = await karyawan.ambilAturan(db);
  const absen = await db.prepare("SELECT COALESCE(SUM((status = 'hadir')::int), 0) AS hadir, COALESCE(SUM((status = 'alpha')::int), 0) AS alpha FROM absensi WHERE karyawan_id = ? AND tanggal ILIKE ? ESCAPE ''").get(k.id, `${bulan}%`);
  const lembur = await db.prepare("SELECT COALESCE(SUM(jam), 0) AS jam, COALESCE(SUM(upah), 0) AS upah FROM lembur WHERE karyawan_id = ? AND status = 'disetujui' AND tanggal ILIKE ? ESCAPE ''").get(k.id, `${bulan}%`);
  const s = {
    karyawan_id: k.id, hadir: absen.hadir, alpha: absen.alpha, jam_lembur: lembur.jam,
    gaji_pokok: k.gaji_pokok, tunjangan: k.tunjangan, lembur: Math.round(lembur.upah),
    bonus: lama ? lama.bonus : 0, pot_lain: lama ? lama.pot_lain : 0, catatan: lama ? lama.catatan : '',
    // Tidak hadir tanpa keterangan dipotong sehari gaji pokok.
    pot_absen: Math.round((k.gaji_pokok / a.hari_kerja) * absen.alpha),
    pot_kasbon: (await kasbonBerjalan(db, k.id)).reduce((x, h) => x + Math.min(h.cicilan > 0 ? h.cicilan : h.sisa, h.sisa), 0),
    pph21_manual: lama ? lama.pph21_manual : 0,
  };
  const dasar = k.gaji_pokok + k.tunjangan;
  const iuranPensiun = k.bpjs ? Math.round((dasar * (a.bpjs_jht + a.bpjs_jp)) / 100) : 0;
  s.pot_bpjs = k.bpjs ? iuranPensiun + Math.round((dasar * a.bpjs_kes) / 100) : 0;
  const bruto = Math.max(0, s.gaji_pokok + s.tunjangan + s.lembur + s.bonus - s.pot_absen - s.pot_lain);
  // PPh 21 hanya dihitung kalau usaha sudah menjalankan pajak. Angka yang diisi manual tidak ditimpa.
  if (s.pph21_manual) s.pph21 = lama.pph21;
  // Pengaturan pajak perusahaan karyawannya (karyawan bersama: perusahaan dengan porsi terbesar).
  else s.pph21 = (await ambilPajak(db, (await require('./layanan-bagi').ambil(db, 'karyawan', k.id)).slice().sort((x, y) => y.persen - x.persen)[0].perusahaan_id)).aktif ? pph21Bulanan({ bruto, iuranPensiun, ptkp: k.ptkp }) : 0;
  return lengkapiSlip(s);
}

const KOLOM_SLIP = ['hadir', 'alpha', 'jam_lembur', 'gaji_pokok', 'tunjangan', 'lembur', 'bonus', 'pot_absen', 'pot_lain', 'pot_kasbon', 'pot_bpjs', 'pph21', 'pph21_manual', 'catatan'];

async function tulisSlip(db, periodeId, s) {
  await db.prepare(`INSERT INTO gaji_slip (periode_id, karyawan_id, ${KOLOM_SLIP.join(', ')}) VALUES (?, ?, ${KOLOM_SLIP.map(() => '?').join(', ')})
    ON CONFLICT(periode_id, karyawan_id) DO UPDATE SET ${KOLOM_SLIP.map((k) => `${k} = excluded.${k}`).join(', ')}`).run(periodeId, s.karyawan_id, ...KOLOM_SLIP.map((k) => s[k]));
}

async function ambilPeriode(db, id) {
  const p = await db.prepare('SELECT * FROM gaji_periode WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!p) throw new Error('Periode gaji tidak ditemukan.');
  return p;
}

/** Buat periode gaji satu bulan, atau hitung ulang drafnya (bonus, potongan lain, dan catatan dipertahankan). */
async function siapkanPeriode(db, bulan, oleh = '') {
  const bln = bulanSah(bulan);
  // Periode dibuat bila belum ada (dibuat bersamaan oleh pengguna lain: pakai yang itu), lalu dikunci dan dibaca ulang.
  await db.prepare('INSERT INTO gaji_periode (bulan, dibuat_oleh, dibuat) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(bln, oleh, sekarang());
  const { id } = await db.prepare('SELECT id FROM gaji_periode WHERE bulan = ?').get(bln);
  return denganKunci(db, 'gaji_periode', id, async () => await hitungPeriode(db, await ambilPeriode(db, id), bln));
}
async function hitungPeriode(db, p, bln) {
  if (p.status !== 'draf') throw new Error(`Gaji ${namaBulan(bln)} sudah difinalkan.`);
  // Yang digaji: sudah masuk sebelum bulan itu berakhir, dan belum keluar sebelum bulan itu mulai.
  const orang = await db.prepare("SELECT * FROM karyawan WHERE tanggal_masuk <= ? AND (tanggal_keluar IS NULL OR tanggal_keluar >= ?) AND (aktif = 1 OR tanggal_keluar IS NOT NULL)").all(akhirBulan(bln), `${bln}-01`);
  if (!orang.length) throw new Error('Belum ada karyawan yang bisa digaji pada bulan itu.');
  const lama = new Map((await db.prepare('SELECT * FROM gaji_slip WHERE periode_id = ?').all(p.id)).map((s) => [s.karyawan_id, s]));
  for (const k of orang) await tulisSlip(db, p.id, await hitungSlip(db, k, bln, lama.get(k.id)));
  const masih = orang.map((k) => k.id);
  await db.prepare(`DELETE FROM gaji_slip WHERE periode_id = ? AND karyawan_id NOT IN (${masih.map(() => '?').join(',')})`).run(p.id, ...masih);
  return p.id;
}

/** Ubah isian manual satu slip draf: bonus, potongan lain, catatan, dan PPh 21 (kosong = dihitung otomatis lagi). */
async function ubahSlip(db, slipId, isian) {
  // Periode dibaca dulu tanpa kunci (slip tidak pindah periode), lalu dikunci dan slipnya dibaca ulang.
  const awal = await db.prepare('SELECT periode_id FROM gaji_slip WHERE id = ?').get(parseInt(slipId, 10) || 0);
  return denganKunci(db, 'gaji_periode', awal ? awal.periode_id : [], async () => {
    const s = await db.prepare('SELECT * FROM gaji_slip WHERE id = ?').get(parseInt(slipId, 10) || 0);
    if (!s) throw new Error('Slip tidak ditemukan.');
    const p = await ambilPeriode(db, s.periode_id);
    if (p.status !== 'draf') throw new Error('Gaji bulan ini sudah difinalkan, slipnya tidak bisa diubah.');
    const lama = { ...s };
    if (isian.bonus !== undefined) lama.bonus = uang(isian.bonus, 'Bonus');
    if (isian.pot_lain !== undefined) lama.pot_lain = uang(isian.pot_lain, 'Potongan lain');
    if (isian.catatan !== undefined) lama.catatan = teks(isian.catatan, 200);
    if (isian.pph21 !== undefined) {
      if (isian.pph21 === '' || isian.pph21 === null) lama.pph21_manual = 0;
      else { lama.pph21 = uang(isian.pph21, 'PPh 21'); lama.pph21_manual = 1; }
    }
    await tulisSlip(db, p.id, await hitungSlip(db, await karyawan.ambil(db, s.karyawan_id), p.bulan, lama));
    return p.id;
  });
}

function jumlahkan(slip) {
  const t = { bruto: 0, bersih: 0, pot_kasbon: 0, pot_bpjs: 0, pph21: 0, lembur: 0, bonus: 0 };
  for (const s of slip) for (const k of Object.keys(t)) t[k] += s[k];
  return t;
}

async function detail(db, periodeId) {
  const p = await ambilPeriode(db, periodeId);
  const slip = (await db.prepare(`SELECT s.*, k.nama, k.nip, k.jabatan, k.rekening, k.ptkp FROM gaji_slip s JOIN karyawan k ON k.id = s.karyawan_id WHERE s.periode_id = ? ORDER BY k.nama`).all(p.id)).map(lengkapiSlip);
  return { ...p, nama_bulan: namaBulan(p.bulan), slip, total: jumlahkan(slip) };
}

async function daftarPeriode(db) {
  const hasil = [];
  for (const p of await db.prepare('SELECT * FROM gaji_periode ORDER BY bulan DESC LIMIT 60').all()) {
    const d = await detail(db, p.id);
    hasil.push({ id: p.id, bulan: p.bulan, nama_bulan: d.nama_bulan, status: p.status, tanggal_bayar: p.tanggal_bayar, karyawan: d.slip.length, bruto: d.total.bruto, bersih: d.total.bersih });
  }
  return hasil;
}

/**
 * Beban gaji satu periode dibagi ke perusahaan: tiap slip dibebankan menurut pembagian karyawannya
 * (karyawan satu perusahaan 100%, karyawan bersama sesuai persentasenya). Hasilnya persentase dari total bruto.
 */
async function bebanPerPerusahaan(db, slip) {
  const bagi = require('./layanan-bagi');
  const peta = new Map();
  let total = 0;
  for (const s of slip) {
    if (!(s.bruto > 0)) continue;
    total += s.bruto;
    for (const x of await bagi.ambil(db, 'karyawan', s.karyawan_id)) peta.set(x.perusahaan_id, (peta.get(x.perusahaan_id) || 0) + (s.bruto * x.persen) / 100);
  }
  if (!(total > 0)) return undefined;
  return [...peta].map(([id, n]) => ({ perusahaan_id: id, persen: (n / total) * 100 }));
}

/** Finalkan: beban gaji masuk Pengeluaran, gaji bersih keluar dari akun, kasbon terpotong. */
async function finalkan(db, periodeId, { akun_id, tanggal }, oleh = '') {
  return denganKunci(db, 'gaji_periode', periodeId, async () => {
    const p = await ambilPeriode(db, periodeId);
    if (p.status !== 'draf') throw new Error('Gaji bulan ini sudah difinalkan.');
    // Kasbon berjalan dikunci sekaligus (id menaik) sebelum potongannya dihitung dan sebelum nomor pengeluaran diambil.
    await kunciBaris(db, 'hutang_piutang', (await kasbonBerjalan(db)).map((h) => h.id));
    await siapkanPeriode(db, p.bulan, oleh); // pastikan angkanya memakai data terbaru
    const d = await detail(db, p.id);
    const tgl = tanggalSah(tanggal || hariIni(), 'Tanggal bayar');
    if (d.total.bruto <= 0) throw new Error('Total gaji masih nol. Isi gaji pokok karyawan dulu.');
    const nama = d.nama_bulan;
    const idBiaya = await biaya.buat(db, { tanggal: tgl, kategori_id: await biaya.kategoriBernama(db, KATEGORI_GAJI), keterangan: `Gaji ${nama} (${d.slip.length} karyawan)`, penerima: 'Karyawan', jumlah: d.total.bruto, bayar: 'nanti', jatuh_tempo: tgl, bagi: await bebanPerPerusahaan(db, d.slip) }, oleh);
    if (d.total.bersih > 0) await biaya.bayar(db, idBiaya, { tanggal: tgl, jumlah: d.total.bersih, akun_id, catatan: 'Gaji bersih dibayarkan' }, oleh);
    if (d.total.pot_kasbon > 0) await biaya.bayar(db, idBiaya, { tanggal: tgl, jumlah: d.total.pot_kasbon, catatan: 'Dipotong kasbon karyawan' }, oleh);
    // Potongan kasbon melunasi piutang kasbon tiap karyawan, yang paling lama dulu.
    const catatPotong = db.prepare('INSERT INTO gaji_potong (periode_id, pelunasan_id) VALUES (?, ?)');
    for (const s of d.slip) {
      let sisaPotong = s.pot_kasbon;
      for (const h of await kasbonBerjalan(db, s.karyawan_id)) {
        if (sisaPotong <= 0) break;
        const n = Math.min(sisaPotong, h.sisa);
        await catatPotong.run(p.id, await hp.bayar(db, h.id, { tanggal: tgl, jumlah: n, catatan: `Potong gaji ${nama}` }, oleh));
        sisaPotong -= n;
      }
    }
    await db.prepare("UPDATE gaji_periode SET status = 'final', pengeluaran_id = ?, tanggal_bayar = ?, final_oleh = ?, final_pada = ? WHERE id = ?").run(idBiaya, tgl, oleh, sekarang(), p.id);
    return { pengeluaran_id: idBiaya, ...d.total };
  });
}

/** Buka lagi periode yang sudah final: pengeluaran gajinya dibatalkan dan potongan kasbonnya dikembalikan. */
async function bukaLagi(db, periodeId) {
  return denganKunci(db, 'gaji_periode', periodeId, async () => {
    const p = await ambilPeriode(db, periodeId);
    if (p.status !== 'final') throw new Error('Periode ini belum difinalkan.');
    // Semua kunci di awal: kasbon yang dipotong (hutang_piutang), lalu pengeluaran gaji dan bunga pelunasannya.
    const potong = await db.prepare("SELECT l.ref_id, l.bunga_id FROM gaji_potong g JOIN pelunasan l ON l.id = g.pelunasan_id AND l.jenis = 'hp' WHERE g.periode_id = ?").all(p.id);
    await kunciBaris(db, 'hutang_piutang', potong.map((l) => l.ref_id));
    await kunciBaris(db, 'pengeluaran', [p.pengeluaran_id, ...potong.map((l) => l.bunga_id)].filter(Boolean));
    for (const r of await db.prepare('SELECT pelunasan_id FROM gaji_potong WHERE periode_id = ?').all(p.id)) {
      if (await db.prepare("SELECT 1 AS x FROM pelunasan WHERE id = ? AND jenis = 'hp'").get(r.pelunasan_id)) await hp.hapusBayar(db, r.pelunasan_id);
    }
    await db.prepare('DELETE FROM gaji_potong WHERE periode_id = ?').run(p.id);
    if (p.pengeluaran_id && await db.prepare('SELECT 1 AS x FROM pengeluaran WHERE id = ? AND batal = 0').get(p.pengeluaran_id)) await biaya.batalkan(db, p.pengeluaran_id);
    await db.prepare("UPDATE gaji_periode SET status = 'draf', pengeluaran_id = NULL, tanggal_bayar = NULL, final_oleh = NULL, final_pada = NULL WHERE id = ?").run(p.id);
    return true;
  });
}

async function hapusDraf(db, periodeId) {
  return denganKunci(db, 'gaji_periode', periodeId, async () => {
    const p = await ambilPeriode(db, periodeId);
    if (p.status !== 'draf') throw new Error('Hanya draf yang bisa dihapus.');
    await db.prepare('DELETE FROM gaji_slip WHERE periode_id = ?').run(p.id);
    await db.prepare('DELETE FROM gaji_periode WHERE id = ?').run(p.id);
    return true;
  });
}

/** Slip gaji milik satu karyawan dari periode yang sudah final. */
async function slipKaryawan(db, karyawanId) {
  return (await db.prepare(`SELECT s.*, p.bulan, p.tanggal_bayar, k.nama, k.nip, k.jabatan, k.rekening, k.ptkp FROM gaji_slip s
    JOIN gaji_periode p ON p.id = s.periode_id JOIN karyawan k ON k.id = s.karyawan_id
    WHERE s.karyawan_id = ? AND p.status = 'final' ORDER BY p.bulan DESC LIMIT 36`).all(parseInt(karyawanId, 10) || 0))
    .map((s) => ({ ...lengkapiSlip(s), nama_bulan: namaBulan(s.bulan) }));
}

module.exports = {
  bebanPerPerusahaan,
  STATUS_AJUAN, kasbonBerjalan, ajukanKasbon, putuskanKasbon, batalkanAjuanKasbon, daftarKasbon, ptkpSetahun, pph21Bulanan,
  siapkanPeriode, ubahSlip, detail, daftarPeriode, finalkan, bukaLagi, hapusDraf, slipKaryawan, namaBulan,
};
