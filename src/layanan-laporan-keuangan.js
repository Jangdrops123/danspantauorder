// Keuangan > Laporan Keuangan: Laba Rugi, Neraca, dan Arus Kas.
// Laba Rugi dan Neraca dihitung dari Buku Besar (src/layanan-buku.js); Arus Kas dari mutasi Kas & Bank.
const { hariIni } = require('./waktu');
const buku = require('./layanan-buku');
const kas = require('./layanan-kas');
const perusahaan = require('./layanan-perusahaan');

/** "2026-11" -> satu bulan; "2026" -> satu tahun. Mengembalikan rentang tanggal dan periode sebelumnya. */
function bacaPeriode(p) {
  const s = String(p || '');
  if (/^\d{4}$/.test(s)) {
    const t = Number(s);
    return { kunci: s, jenis: 'tahun', nama: `Tahun ${s}`, dari: `${s}-01-01`, sampai: `${s}-12-31`, sebelum: String(t - 1) };
  }
  const bln = /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : hariIni().slice(0, 7);
  const [t, b] = bln.split('-').map(Number);
  const akhir = new Date(Date.UTC(t, b, 0)).getUTCDate();
  const lalu = b === 1 ? `${t - 1}-12` : `${t}-${String(b - 1).padStart(2, '0')}`;
  const NAMA = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  return { kunci: bln, jenis: 'bulan', nama: `${NAMA[b - 1]} ${t}`, dari: `${bln}-01`, sampai: `${bln}-${String(akhir).padStart(2, '0')}`, sebelum: lalu };
}

/** Baris akun satu kelompok beserta saldonya (hanya yang tidak nol). */
function barisKelompok(akun, mutasi, kelompok) {
  return akun.filter((a) => a.kelompok === kelompok).map((a) => ({ kode: a.kode, nama: a.nama, jumlah: buku.saldoNormal(a, mutasi.get(a.kode)) })).filter((b) => b.jumlah !== 0);
}
const jumlahkan = (baris) => baris.reduce((s, b) => s + b.jumlah, 0);

async function labaRugi(db, entri, { dari, sampai }) {
  const akun = await buku.daftarAkun(db);
  const m = buku.mutasiAkun(entri, { dari, sampai });
  const bagian = {};
  for (const k of ['pendapatan', 'potongan', 'hpp', 'beban']) bagian[k] = barisKelompok(akun, m, k);
  const pendapatan = jumlahkan(bagian.pendapatan);
  const potongan = jumlahkan(bagian.potongan);
  const hpp = jumlahkan(bagian.hpp);
  const beban = jumlahkan(bagian.beban);
  return {
    ...bagian, totalPendapatan: pendapatan, totalPotongan: potongan, penjualanBersih: pendapatan - potongan,
    totalHpp: hpp, labaKotor: pendapatan - potongan - hpp, totalBeban: beban, labaBersih: pendapatan - potongan - hpp - beban,
  };
}

/** Posisi keuangan pada akhir tanggal `sampai`. Aset selalu = kewajiban + modal. */
async function neraca(db, entri, { sampai }) {
  const akun = await buku.daftarAkun(db);
  const m = buku.mutasiAkun(entri, { sampai });
  const aset = barisKelompok(akun, m, 'aset');
  const kewajiban = barisKelompok(akun, m, 'kewajiban');
  const modal = barisKelompok(akun, m, 'modal');
  // Laba sejak awal pembukuan sampai tanggal ini menjadi bagian modal.
  const laba = (await labaRugi(db, entri, { dari: '', sampai })).labaBersih;
  if (laba) modal.push({ kode: '', nama: 'Laba ditahan & laba berjalan', jumlah: laba });
  const totalAset = jumlahkan(aset);
  const totalKewajiban = jumlahkan(kewajiban);
  const totalModal = jumlahkan(modal);
  return { sampai, aset, kewajiban, modal, totalAset, totalKewajiban, totalModal, seimbang: totalAset === totalKewajiban + totalModal };
}

// Pengelompokan arus kas menurut kategori mutasi Kas & Bank.
const PENDANAAN = ['modal', 'prive', 'pinjaman', 'bayar_hutang'];

/**
 * Arus kas SATU perusahaan: uang di rekening miliknya dan bagiannya di rekening bersama.
 * Uang yang keluar dari rekeningnya untuk keperluan perusahaan lain (dan sebaliknya) serta pembayaran antar
 * perusahaan ditampilkan sebagai kelompok tersendiri, karena bukan kegiatan usaha perusahaan itu.
 */
async function arusKasPerusahaan(db, idP, { dari, sampai }) {
  const akun = new Map((await db.prepare('SELECT id, nama, saldo_awal, bersama, perusahaan_id, substr(dibuat, 1, 10) AS dibuat FROM kas_akun').all()).map((a) => [a.id, a]));
  const awalBersama = await db.prepare('SELECT akun_id, jumlah FROM kas_awal WHERE perusahaan_id = ?').all(idP);
  /** Saldo awal akun yang menjadi milik perusahaan ini: [{ nama, jumlah, dibuat }]. */
  const saldoAwalAkun = [];
  for (const a of akun.values()) if (!a.bersama && a.perusahaan_id === idP && a.saldo_awal) saldoAwalAkun.push({ nama: a.nama, jumlah: a.saldo_awal, dibuat: a.dibuat });
  for (const x of awalBersama) { const a = akun.get(x.akun_id); if (a && x.jumlah) saldoAwalAkun.push({ nama: a.nama, jumlah: x.jumlah, dibuat: a.dibuat }); }
  const semua = await db.prepare('SELECT id, akun_id, tanggal, jumlah, kategori, sumber, pasangan_id FROM kas_mutasi WHERE tanggal <= ? ORDER BY id').all(sampai);
  const peta = new Map(semua.map((m) => [m.id, m]));
  // Bagian tiap mutasi (kas_bagi) diambil sekali, bukan satu query per mutasi.
  const ids = semua.map((m) => m.id);
  const bagiMap = new Map();
  if (ids.length) {
    for (const r of await db.prepare('SELECT mutasi_id, perusahaan_id, jumlah FROM kas_bagi WHERE mutasi_id = ANY(?::int[])').all(ids)) {
      if (!bagiMap.has(r.mutasi_id)) bagiMap.set(r.mutasi_id, []);
      bagiMap.get(r.mutasi_id).push({ perusahaan_id: r.perusahaan_id, jumlah: r.jumlah });
    }
  }
  const akunIds = [...new Set(semua.map((m) => m.akun_id))];
  const akunMap = new Map();
  if (akunIds.length) {
    for (const a of await db.prepare('SELECT id, perusahaan_id, bersama FROM kas_akun WHERE id = ANY(?::int[])').all(akunIds)) akunMap.set(a.id, a);
  }
  const utama = await perusahaan.utama(db);
  const untukMutasiMemori = (m) => {
    const rows = bagiMap.get(m.id);
    if (rows && rows.length) return rows;
    const a = akunMap.get(m.akun_id) || {};
    const pemilikId = a.bersama ? utama : (a.perusahaan_id || utama);
    return [{ perusahaan_id: pemilikId, jumlah: m.jumlah }];
  };
  let sebelum = saldoAwalAkun.filter((a) => a.dibuat < dari).reduce((s, a) => s + a.jumlah, 0);
  let akhir = saldoAwalAkun.filter((a) => a.dibuat <= sampai).reduce((s, a) => s + a.jumlah, 0);
  const kelompok = new Map(); // "jenis|nama" -> jumlah
  const tambah = (jenis, nama, n) => kelompok.set(`${jenis}|${nama}`, (kelompok.get(`${jenis}|${nama}`) || 0) + n);
  for (const m of semua) {
    const a = akun.get(m.akun_id);
    if (!a) continue;
    const untuk = untukMutasiMemori(m);
    // Uang yang bergerak milik siapa: rekening bersama = menurut penandaannya; rekening satu perusahaan = pemiliknya.
    const milik = a.bersama ? untuk.filter((u) => u.perusahaan_id === idP).reduce((s, u) => s + u.jumlah, 0) : (a.perusahaan_id === idP ? m.jumlah : 0);
    if (!milik) continue;
    akhir += milik;
    if (m.tanggal < dari) { sebelum += milik; continue; }
    if (m.sumber === 'transfer') {
      const pasangan = peta.get(m.pasangan_id) || await db.prepare('SELECT id, akun_id, jumlah FROM kas_mutasi WHERE id = ?').get(m.pasangan_id || 0);
      const lawan = pasangan ? ((bagiMap.has(pasangan.id) || akunMap.has(pasangan.akun_id)) ? untukMutasiMemori(pasangan)[0].perusahaan_id : (await kas.untukMutasi(db, pasangan))[0].perusahaan_id) : idP;
      if (lawan !== untuk[0].perusahaan_id) tambah('antar', milik < 0 ? 'Bayar hutang ke perusahaan lain' : 'Terima pembayaran dari perusahaan lain', milik);
      continue; // pindah antar rekening sendiri bukan arus kas
    }
    if (!a.bersama) {
      // Bagian yang dipakai untuk / milik perusahaan lain dipisahkan dari kegiatan usahanya sendiri.
      const lain = untuk.filter((u) => u.perusahaan_id !== idP).reduce((s, u) => s + u.jumlah, 0);
      if (lain) tambah('antar', lain < 0 ? 'Dibayarkan dulu untuk perusahaan lain' : 'Uang perusahaan lain yang masuk ke rekening ini', lain);
      if (m.jumlah - lain) tambah(PENDANAAN.includes(m.kategori) ? 'pendanaan' : 'operasi', kas.NAMA_KATEGORI[m.kategori] || m.kategori, m.jumlah - lain);
    } else tambah(PENDANAAN.includes(m.kategori) ? 'pendanaan' : 'operasi', kas.NAMA_KATEGORI[m.kategori] || m.kategori, milik);
  }
  // Bagian yang minus di rekening bersama dihitung sebagai uang perusahaan lain yang dipakai (per hari ini),
  // sama dengan perlakuannya di Buku Besar: yang memakai kas-nya kembali nol, yang dipakai kas-nya berkurang.
  if (hariIni() <= sampai) {
    for (const m of await kas.minusBersama(db)) {
      const n = m.debitur === idP ? m.jumlah : (m.kreditur === idP ? -m.jumlah : 0);
      if (!n) continue;
      akhir += n;
      if (hariIni() < dari) sebelum += n;
      else tambah('antar', n > 0 ? 'Memakai uang perusahaan lain di rekening bersama' : 'Uang di rekening bersama dipakai perusahaan lain', n);
    }
  }
  const ambil = (jenis) => [...kelompok].filter(([k, n]) => k.startsWith(`${jenis}|`) && n !== 0).map(([k, n]) => ({ nama: k.split('|')[1], jumlah: n })).sort((x, y) => y.jumlah - x.jumlah);
  const [operasi, pendanaan, antar] = [ambil('operasi'), ambil('pendanaan'), ambil('antar')];
  const akunBaru = saldoAwalAkun.filter((a) => a.dibuat >= dari && a.dibuat <= sampai).map((a) => ({ nama: `Saldo awal ${a.nama}`, jumlah: a.jumlah }));
  return {
    operasi, pendanaan, antar, akunBaru, totalOperasi: jumlahkan(operasi), totalPendanaan: jumlahkan(pendanaan), totalAntar: jumlahkan(antar), totalAkunBaru: jumlahkan(akunBaru),
    saldoAwal: sebelum, saldoAkhir: akhir, kenaikan: akhir - sebelum,
  };
}

async function arusKas(db, { dari, sampai }, idPerusahaan = 0) {
  if (parseInt(idPerusahaan, 10) > 0) return arusKasPerusahaan(db, parseInt(idPerusahaan, 10), { dari, sampai });
  const saldoPada = async (batas, termasuk) => {
    const op = termasuk ? '<=' : '<';
    const awal = (await db.prepare(`SELECT COALESCE(SUM(saldo_awal), 0) AS n FROM kas_akun WHERE substr(dibuat, 1, 10) ${op} ?`).get(batas)).n;
    return awal + (await db.prepare(`SELECT COALESCE(SUM(jumlah), 0) AS n FROM kas_mutasi WHERE tanggal ${op} ?`).get(batas)).n;
  };
  const baris = (await db.prepare(`SELECT kategori, SUM(jumlah) AS jumlah FROM kas_mutasi
    WHERE sumber <> 'transfer' AND tanggal >= ? AND tanggal <= ? GROUP BY kategori ORDER BY kategori`).all(dari, sampai))
    .map((b) => ({ nama: kas.NAMA_KATEGORI[b.kategori] || b.kategori, jumlah: b.jumlah, pendanaan: PENDANAAN.includes(b.kategori) }))
    .filter((b) => b.jumlah !== 0).sort((a, b) => b.jumlah - a.jumlah);
  const operasi = baris.filter((b) => !b.pendanaan);
  const pendanaan = baris.filter((b) => b.pendanaan);
  // Saldo awal akun yang baru dibuat di periode ini (uang yang sudah ada sebelum dicatat di aplikasi).
  const akunBaru = (await db.prepare('SELECT nama, saldo_awal AS jumlah FROM kas_akun WHERE saldo_awal <> 0 AND substr(dibuat, 1, 10) >= ? AND substr(dibuat, 1, 10) <= ?').all(dari, sampai))
    .map((a) => ({ nama: `Saldo awal ${a.nama}`, jumlah: a.jumlah }));
  const saldoAwal = await saldoPada(dari, false);
  const saldoAkhir = await saldoPada(sampai, true);
  return {
    operasi, pendanaan, akunBaru, totalOperasi: jumlahkan(operasi), totalPendanaan: jumlahkan(pendanaan), totalAkunBaru: jumlahkan(akunBaru),
    saldoAwal, saldoAkhir, kenaikan: saldoAkhir - saldoAwal,
  };
}

/** Nilai stok gudang saat ini (jumlah stok x modal), untuk dibandingkan dengan Persediaan di buku. */
async function nilaiStokGudang(db, idPerusahaan = 0) {
  const p = parseInt(idPerusahaan, 10) || 0;
  return (await db.prepare(`SELECT COALESCE(SUM(b.modal * (SELECT COALESCE(SUM(m.jumlah), 0) FROM mutasi_stok m WHERE m.barang_id = b.id)), 0) AS n FROM barang b WHERE (? = 0 OR b.perusahaan_id = ?)`).get(p, p)).n;
}

/** Laba per toko untuk satu periode (bulan, atau dua belas bulan dijumlahkan), dari mesin Laba Penjualan. */
async function labaPerToko(db, p, idPerusahaan = 0) {
  const { laporanKeuangan } = require('./layanan-keuangan');
  const bulan = p.jenis === 'bulan' ? [p.kunci] : Array.from({ length: 12 }, (_, i) => `${p.kunci}-${String(i + 1).padStart(2, '0')}`);
  const peta = new Map();
  for (const b of bulan) {
    for (const t of (await laporanKeuangan(db, { bulan: b, perusahaan: idPerusahaan })).perToko) {
      const kunci = `${t.marketplace}|${t.toko || ''}`;
      if (!peta.has(kunci)) peta.set(kunci, { marketplace: t.marketplace, toko: t.toko, pesanan: 0, nilaiJual: 0, potongan: 0, cair: 0, hpp: 0, laba: 0, rugiRijek: 0, labaBersih: 0 });
      const w = peta.get(kunci);
      for (const k of ['pesanan', 'nilaiJual', 'potongan', 'cair', 'hpp', 'laba', 'rugiRijek', 'labaBersih']) w[k] += t[k] || 0;
    }
  }
  return [...peta.values()].sort((a, b) => b.nilaiJual - a.nilaiJual);
}

/** Tiga laporan untuk satu periode, beserta periode sebelumnya sebagai pembanding. */
async function laporan(db, periode, { perusahaan: idP = 0 } = {}) {
  const p = bacaPeriode(periode);
  const s = bacaPeriode(p.sebelum);
  const entri = await buku.susunJurnal(db, { perusahaan: idP });
  const akunPersediaan = (await buku.daftarAkun(db)).find((a) => a.kode === '1300');
  const persediaanBuku = buku.saldoNormal(akunPersediaan, buku.mutasiAkun(entri).get('1300'));
  const stok = await nilaiStokGudang(db, idP);
  const piutangMp = await require('./layanan-hutang-piutang').piutangMarketplace(db, idP);
  // Periode yang punya data, untuk pilihan di layar.
  const bulanAda = [...new Set(entri.map((e) => e.tanggal.slice(0, 7)))].sort().reverse();
  if (!bulanAda.includes(hariIni().slice(0, 7))) bulanAda.unshift(hariIni().slice(0, 7));
  return {
    periode: p, sebelum: { kunci: s.kunci, nama: s.nama },
    bulanAda: bulanAda.slice(0, 48), tahunAda: [...new Set(bulanAda.map((b) => b.slice(0, 4)))],
    labaRugi: await labaRugi(db, entri, p), labaRugiSebelum: await labaRugi(db, entri, s),
    neraca: await neraca(db, entri, p), neracaSebelum: await neraca(db, entri, s),
    arusKas: await arusKas(db, p, idP),
    perToko: await labaPerToko(db, p, idP),
    perusahaan: idP ? (await db.prepare('SELECT id, nama FROM perusahaan WHERE id = ?').get(idP) || null) : null,
    catatan: {
      persediaanBuku, nilaiStok: stok, selisihPersediaan: stok - persediaanBuku,
      piutangMarketplace: piutangMp.nilai, pesananBelumCair: piutangMp.pesanan,
    },
  };
}

// Akun transaksi di antara perusahaan sendiri, yang dikeluarkan dari angka gabungan.
const AKUN_ANTAR = { piutang: '1250', hutang: '2250', jual: '4150', hpp: '5150' };

/**
 * Laporan gabungan untuk direktur: tiap perusahaan berdampingan, kolom "dikeluarkan" untuk transaksi di antara
 * perusahaan sendiri, lalu angka gabungan. Yang dikeluarkan:
 *   - piutang dan hutang antar perusahaan (jumlahnya selalu sama besar);
 *   - penjualan antar perusahaan sebesar HPP-nya, beserta HPP itu sendiri, supaya omzet tidak terhitung dua kali.
 *     Sisanya (untung transfer stok) TETAP dihitung sebagai laba perusahaan yang punya barang (keputusan pemilik).
 */
async function gabungan(db, periode) {
  const p = bacaPeriode(periode);
  const semua = await buku.susunJurnal(db);
  const daftar = await db.prepare('SELECT id, nama FROM perusahaan WHERE aktif = 1 OR id IN (SELECT DISTINCT perusahaan_id FROM toko) ORDER BY id').all();
  const akun = await buku.daftarAkun(db);
  const per = new Map();
  for (const c of daftar) {
    const entri = semua.filter((e) => e.p === c.id);
    per.set(c.id, { lr: await labaRugi(db, entri, p), nr: await neraca(db, entri, p) });
  }
  const hppAntar = daftar.reduce((s, c) => s + jumlahkan(per.get(c.id).lr.hpp.filter((b) => b.kode === AKUN_ANTAR.hpp)), 0);
  /** Satu baris akun: angka tiap perusahaan, yang dikeluarkan, dan gabungannya. */
  const baris = (kelompok, sumber) => {
    const peta = new Map();
    for (const c of daftar) for (const b of per.get(c.id)[sumber][kelompok]) {
      if (!peta.has(b.kode || b.nama)) peta.set(b.kode || b.nama, { kode: b.kode, nama: b.nama, per: {}, total: 0 });
      const w = peta.get(b.kode || b.nama);
      w.per[c.id] = b.jumlah; w.total += b.jumlah;
    }
    return [...peta.values()].sort((x, y) => String(x.kode || 'zzzz').localeCompare(String(y.kode || 'zzzz'))).map((w) => {
      let keluar = 0;
      if (w.kode === AKUN_ANTAR.piutang || w.kode === AKUN_ANTAR.hutang || w.kode === AKUN_ANTAR.hpp) keluar = -w.total;
      else if (w.kode === AKUN_ANTAR.jual) keluar = -hppAntar;
      return { ...w, keluar, gabungan: w.total + keluar, catatan: w.kode === AKUN_ANTAR.jual ? 'Sisanya adalah untung transfer stok, milik perusahaan yang punya barang.' : '' };
    });
  };
  const ringkas = (nama, ambil, keluar = 0) => {
    const perP = Object.fromEntries(daftar.map((c) => [c.id, ambil(per.get(c.id))]));
    const total = Object.values(perP).reduce((s, n) => s + n, 0);
    return { nama, per: perP, total, keluar, gabungan: total + keluar };
  };
  const piutangAntar = daftar.reduce((s, c) => s + jumlahkan(per.get(c.id).nr.aset.filter((b) => b.kode === AKUN_ANTAR.piutang)), 0);
  const hutangAntar = daftar.reduce((s, c) => s + jumlahkan(per.get(c.id).nr.kewajiban.filter((b) => b.kode === AKUN_ANTAR.hutang)), 0);
  const lr = { pendapatan: baris('pendapatan', 'lr'), potongan: baris('potongan', 'lr'), hpp: baris('hpp', 'lr'), beban: baris('beban', 'lr') };
  const nr = { aset: baris('aset', 'nr'), kewajiban: baris('kewajiban', 'nr'), modal: baris('modal', 'nr') };
  return {
    periode: p, perusahaan: daftar,
    labaRugi: {
      ...lr,
      totalPendapatan: ringkas('Jumlah pendapatan', (x) => x.lr.totalPendapatan, -hppAntar),
      totalPotongan: ringkas('Jumlah potongan', (x) => x.lr.totalPotongan),
      totalHpp: ringkas('Jumlah beban pokok', (x) => x.lr.totalHpp, -hppAntar),
      labaKotor: ringkas('Laba kotor', (x) => x.lr.labaKotor),
      totalBeban: ringkas('Jumlah beban usaha', (x) => x.lr.totalBeban),
      labaBersih: ringkas('Laba bersih', (x) => x.lr.labaBersih),
    },
    neraca: {
      ...nr,
      totalAset: ringkas('Jumlah aset', (x) => x.nr.totalAset, -piutangAntar),
      totalKewajiban: ringkas('Jumlah kewajiban', (x) => x.nr.totalKewajiban, -hutangAntar),
      totalModal: ringkas('Jumlah modal', (x) => x.nr.totalModal),
      // Piutang dan hutang antar perusahaan seharusnya selalu sama besar; kalau tidak, ada yang perlu diperiksa.
      antarSeimbang: piutangAntar === hutangAntar,
    },
    antar: (await require('./layanan-antar').ikhtisar(db)).saldo.map((s) => ({ debitur: s.nama_debitur, kreditur: s.nama_kreditur, jumlah: s.jumlah })),
    bulanAda: [...new Set(semua.map((e) => e.tanggal.slice(0, 7)))].sort().reverse().slice(0, 48),
  };
}

module.exports = { gabungan, labaPerToko, bacaPeriode, labaRugi, neraca, arusKas, nilaiStokGudang, laporan };
