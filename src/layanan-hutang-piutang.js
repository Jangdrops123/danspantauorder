// Keuangan > Hutang & Piutang.
//   HUTANG  = uang yang harus dibayar usaha : tagihan pemasok (otomatis dari menu Tagihan Pemasok),
//             biaya yang belum dibayar (otomatis dari menu Pengeluaran), dan hutang lain yang dicatat di sini
//             (pinjaman bank, pinjaman dari pemilik, ...).
const { kunciBaris, denganKunci } = require('./db');
//   PIUTANG = uang yang akan diterima usaha : pesanan terkirim yang belum cair (otomatis dari data pesanan),
//             dan piutang lain yang dicatat di sini (penjualan tempo, kasbon karyawan, ...).
// Yang dicatat di sini disimpan di tabel hutang_piutang; pelunasannya (boleh dicicil) di tabel pelunasan.
// Fungsi yang mengubah data TIDAK membuka transaksi sendiri: pemanggil yang membungkusnya.
const { sekarang, hariIni } = require('./waktu');
const { nomorBerikut } = require('./penomoran');
const lunas = require('./layanan-pelunasan');
const kas = require('./layanan-kas');
const biaya = require('./layanan-pengeluaran');
const { pastikanTerbuka } = require('./kunci-buku');

const { teks, uang, tanggalSah } = lunas;
const JENIS = { hutang: 'Hutang', piutang: 'Piutang' };
const KATEGORI = {
  hutang: { pinjaman_bank: 'Pinjaman bank / lembaga', pinjaman_pemilik: 'Pinjaman dari pemilik', pinjaman_lain: 'Pinjaman pihak lain', lain: 'Hutang lain' },
  piutang: { penjualan: 'Penjualan tempo', kasbon: 'Kasbon karyawan', pinjaman: 'Pinjaman ke pihak lain', lain: 'Piutang lain' },
};
const STATUS = { belum: 'Belum dibayar', sebagian: 'Dibayar sebagian', lunas: 'Lunas', batal: 'Dibatalkan' };
const SQL_DIBAYAR = lunas.sqlDibayar('hp', 'h');
// Arah uang di Kas & Bank: [saat dicatat, saat dilunasi].
const KAS = {
  hutang: { awal: ['masuk', 'pinjaman'], lunas: ['keluar', 'bayar_hutang'] },
  piutang: { awal: ['keluar', 'beri_pinjaman'], lunas: ['masuk', 'terima_piutang'] },
};

function lengkapi(h, kini) {
  lunas.lengkapi(h, kini);
  h.nama_status = STATUS[h.status];
  h.nama_kategori = (KATEGORI[h.jenis] || {})[h.kategori] || h.kategori;
  return h;
}

async function ambilKepala(db, id) {
  const h = await db.prepare(`SELECT h.*, ${SQL_DIBAYAR} AS dibayar FROM hutang_piutang h WHERE h.id = ?`).get(parseInt(id, 10) || 0);
  if (!h) throw new Error('Catatan hutang / piutang tidak ditemukan.');
  return lengkapi(h);
}

async function detail(db, id) {
  const h = await ambilKepala(db, id);
  h.pembayaran = await lunas.daftar(db, 'hp', h.id);
  h.akun_awal = (await db.prepare("SELECT a.nama FROM kas_mutasi m JOIN kas_akun a ON a.id = m.akun_id WHERE m.sumber = 'hp_awal' AND m.ref_id = ?").get(h.id) || {}).nama || null;
  return h;
}

/**
 * Catat hutang / piutang baru. `akun_id` (opsional) = akun tempat uangnya masuk (hutang: pinjaman diterima)
 * atau keluar (piutang: pinjaman / kasbon diberikan). Dikosongkan kalau tidak ada uang yang berpindah,
 * misalnya penjualan tempo atau hutang lama yang baru dicatat.
 */
async function buat(db, isian, oleh = '') {
  const jenis = String(isian.jenis || '');
  if (!JENIS[jenis]) throw new Error('Pilih hutang atau piutang.');
  if (!KATEGORI[jenis][isian.kategori]) throw new Error('Pilih kategori.');
  const pihak = teks(isian.pihak, 80);
  if (pihak.length < 2) throw new Error(jenis === 'hutang' ? 'Isi nama pemberi pinjaman.' : 'Isi nama yang berhutang.');
  const tanggal = tanggalSah(isian.tanggal);
  const jumlah = uang(isian.jumlah, 'Jumlah');
  await pastikanTerbuka(db, tanggal);
  const jatuhTempo = tanggalSah(isian.jatuh_tempo, false);
  if (jatuhTempo && jatuhTempo < tanggal) throw new Error('Jatuh tempo tidak boleh sebelum tanggal.');
  // Dicatat atas satu perusahaan: yang dikirim rute (perusahaan yang sedang dibuka), atau satu-satunya perusahaan.
  const idP = await require('./layanan-perusahaan').untukDokumen(db, isian.perusahaan_id);
  await pastikanTerbuka(db, tanggal, idP);
  const nomor = await nomorBerikut(db, jenis, tanggal, { dalamTransaksi: true });
  const id = Number((await db.prepare(`INSERT INTO hutang_piutang (nomor, jenis, kategori, pihak, tanggal, jatuh_tempo, jumlah, keterangan, dibuat_oleh, dibuat, perusahaan_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(nomor, jenis, isian.kategori, pihak, tanggal, jatuhTempo, jumlah, teks(isian.keterangan, 200), oleh, sekarang(), idP)).lastInsertRowid);
  if (parseInt(isian.akun_id, 10)) {
    const [arah, kategori] = KAS[jenis].awal;
    await kas.catat(db, { tanggal, akun_id: isian.akun_id, arah, jumlah, kategori, keterangan: `${KATEGORI[jenis][isian.kategori]} · ${pihak} (${nomor})` }, oleh, { sumber: 'hp_awal', ref_id: id, untuk: idP });
  }
  return id;
}

/**
 * Catat cicilan / pelunasan. Hutang: uang keluar. Piutang: uang masuk.
 * `bunga` (khusus hutang) = bunga / biaya yang dibayar bersama cicilan ini. Bunga TIDAK mengurangi sisa hutang;
 * dicatat sebagai pengeluaran kategori "Bunga & biaya pinjaman" dari akun yang sama.
 */
async function bayar(db, id, isian, oleh = '') {
  return denganKunci(db, 'hutang_piutang', id, async () => {
    const h = await ambilKepala(db, id);
    if (h.batal) throw new Error('Catatan ini sudah dibatalkan.');
    if (h.sisa <= 0) throw new Error('Catatan ini sudah lunas.');
    const [arah, kategori] = KAS[h.jenis].lunas;
    let bunga = 0;
    if (isian.bunga !== undefined && isian.bunga !== null && isian.bunga !== '') {
      bunga = Math.round(Number(isian.bunga));
      if (!(bunga >= 0 && bunga <= 1e12)) throw new Error('Bunga harus angka 0 atau lebih.');
      if (bunga && h.jenis !== 'hutang') throw new Error('Bunga hanya dicatat untuk pembayaran hutang.');
    }
    const idLunas = await catatLunas(db, h, isian, oleh, arah, kategori);
    if (bunga) {
      const idBunga = await biaya.buat(db, { tanggal: isian.tanggal, kategori_id: await biaya.kategoriBunga(db), keterangan: `Bunga ${h.nomor} · ${h.pihak}`, penerima: h.pihak, jumlah: bunga, akun_id: isian.akun_id, bagi: h.perusahaan_id || undefined }, oleh);
      await db.prepare('UPDATE pelunasan SET bunga_id = ? WHERE id = ?').run(idBunga, idLunas);
    }
    return idLunas;
  });
}

async function catatLunas(db, h, isian, oleh, arah, kategori) {
  return lunas.catat(db, 'hp', h.id, isian, oleh, { sisa: h.sisa, arah, kategori, keterangan: `${h.jenis === 'hutang' ? 'Bayar' : 'Terima'} ${h.nama_kategori.toLowerCase()} · ${h.pihak} (${h.nomor})`, untuk: h.perusahaan_id || undefined });
}

/** Batalkan pengeluaran bunga yang ikut dicatat bersama satu cicilan (kalau ada dan belum dibatalkan). */
async function batalkanBunga(db, bungaId) {
  if (bungaId && await db.prepare('SELECT 1 AS x FROM pengeluaran WHERE id = ? AND batal = 0').get(bungaId)) await biaya.batalkan(db, bungaId);
}

async function hapusBayar(db, bayarId) {
  // Induk dan bunganya dibaca dulu tanpa kunci (keduanya ditulis bersama saat bayar), lalu dikunci: hutang_piutang lalu pengeluaran.
  const awal = await db.prepare("SELECT ref_id, bunga_id FROM pelunasan WHERE id = ? AND jenis = 'hp'").get(parseInt(bayarId, 10) || 0);
  return denganKunci(db, 'hutang_piutang', awal ? awal.ref_id : [], async () => {
    await kunciBaris(db, 'pengeluaran', awal && awal.bunga_id ? awal.bunga_id : []);
    const l = await db.prepare("SELECT bunga_id FROM pelunasan WHERE id = ? AND jenis = 'hp'").get(parseInt(bayarId, 10) || 0);
    const idHp = await lunas.hapus(db, bayarId, 'hp');
    await batalkanBunga(db, l && l.bunga_id);
    return idHp;
  });
}

/** Batalkan catatan: semua pelunasan dan mutasi kasnya ikut dihapus. */
async function batalkan(db, id) {
  return denganKunci(db, 'hutang_piutang', id, async () => {
    // Bunga semua pelunasannya ikut dibatalkan: dikunci sekaligus (id menaik) sesudah hutang_piutang.
    await kunciBaris(db, 'pengeluaran', (await db.prepare("SELECT bunga_id FROM pelunasan WHERE jenis = 'hp' AND ref_id = ? AND bunga_id IS NOT NULL").all(parseInt(id, 10) || 0)).map((l) => l.bunga_id));
    const h = await ambilKepala(db, id);
    if (h.batal) throw new Error('Catatan ini sudah dibatalkan.');
    await pastikanTerbuka(db, h.tanggal, h.perusahaan_id);
    for (const l of await lunas.hapusSemua(db, 'hp', h.id)) await batalkanBunga(db, l.bunga_id);
    await kas.hapusDariSumber(db, 'hp_awal', h.id);
    await db.prepare('UPDATE hutang_piutang SET batal = 1 WHERE id = ?').run(h.id);
    return true;
  });
}

async function daftar(db, { jenis = '', status = 'terbuka', cari = '', kini = hariIni(), perusahaan = 0 } = {}) {
  const idP = parseInt(perusahaan, 10) || 0;
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  const semua = (await db.prepare(`SELECT h.id, h.nomor, h.jenis, h.kategori, h.pihak, h.tanggal, h.jatuh_tempo, h.jumlah, h.keterangan, h.batal, ${SQL_DIBAYAR} AS dibayar,
      (SELECT p.nama FROM perusahaan p WHERE p.id = h.perusahaan_id) AS perusahaan
    FROM hutang_piutang h WHERE (? = '' OR h.jenis = ?) AND (? = '' OR h.nomor ILIKE ? ESCAPE '' OR h.pihak ILIKE ? ESCAPE '' OR h.keterangan ILIKE ? ESCAPE '') AND (${idP} = 0 OR h.perusahaan_id = ${idP})
    ORDER BY h.batal, h.jatuh_tempo IS NULL, h.jatuh_tempo, h.id LIMIT 1000`)
    .all(JENIS[jenis] ? jenis : '', jenis, kata, `%${kata}%`, `%${kata}%`, `%${kata}%`)).map((h) => lengkapi(h, kini));
  const saring = { terbuka: (h) => !h.batal && h.sisa > 0, lunas: (h) => h.status === 'lunas', batal: (h) => !!h.batal }[status];
  return saring ? semua.filter(saring) : semua;
}

/** Pesanan terkirim yang uangnya belum cair, per toko. Nilainya nilai jual (sebelum potongan marketplace). */
async function piutangMarketplace(db, perusahaan = 0) {
  const lingkup = require('./layanan-perusahaan').sqlLingkup(perusahaan).replace(/toko_id/g, 'o.toko_id');
  const baris = await db.prepare(`SELECT o.marketplace, (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko, COUNT(*) AS pesanan,
      COALESCE(SUM(o.total), 0) AS nilai, MIN(o.dikirim_pada) AS tertua
    FROM orders o WHERE o.status = 'dikirim' ${lingkup} GROUP BY o.marketplace, o.toko_id ORDER BY nilai DESC, o.marketplace, o.toko_id NULLS FIRST`).all();
  return { baris, pesanan: baris.reduce((s, b) => s + b.pesanan, 0), nilai: baris.reduce((s, b) => s + b.nilai, 0) };
}

/** Gambaran utuh hutang dan piutang usaha saat ini, dari semua menu. */
async function ikhtisar(db, kini = hariIni(), perusahaan = 0) {
  // Dipanggil di sini (bukan di atas) supaya tidak saling memanggil saat file dimuat.
  const tagihan = (await require('./layanan-tagihan').daftar(db, { status: 'terbuka', kini, perusahaan })).baris;
  // Biaya yang dibagi: hanya porsi perusahaan yang sedang dibuka.
  const biaya = (await require('./layanan-pengeluaran').terbuka(db, kini, perusahaan)).map((p) => ({ ...p, sisa: Math.round((p.sisa * (p.persen ?? 100)) / 100) }));
  const lain = await daftar(db, { status: 'terbuka', kini, perusahaan });
  const hutangLain = lain.filter((h) => h.jenis === 'hutang');
  const piutangLain = lain.filter((h) => h.jenis === 'piutang');
  const jumlah = (b) => b.reduce((s, t) => s + t.sisa, 0);
  const kelompok = (nama, baris, tautan) => ({ nama, jumlah: jumlah(baris), dokumen: baris.length, lewat: jumlah(baris.filter((t) => t.terlambat > 0)), tautan });
  const mp = await piutangMarketplace(db, perusahaan);

  // Yang perlu diperhatikan: sudah lewat jatuh tempo, atau jatuh tempo dalam 7 hari.
  const batas = lunas.tambahHari(kini, 7);
  const perhatian = [
    ...tagihan.map((t) => ({ jenis: 'hutang', asal: 'Tagihan pemasok', nomor: t.nomor, pihak: t.pemasok, jatuh_tempo: t.jatuh_tempo, sisa: t.sisa, terlambat: t.terlambat, tautan: `#/tagihan-pemasok?buka=${t.id}` })),
    ...biaya.map((p) => ({ jenis: 'hutang', asal: `Biaya · ${p.kategori}`, nomor: p.nomor, pihak: p.penerima || p.keterangan, jatuh_tempo: p.jatuh_tempo, sisa: p.sisa, terlambat: p.terlambat, tautan: `#/pengeluaran?buka=${p.id}` })),
    ...lain.map((h) => ({ jenis: h.jenis, asal: h.nama_kategori, nomor: h.nomor, pihak: h.pihak, jatuh_tempo: h.jatuh_tempo, sisa: h.sisa, terlambat: h.terlambat, tautan: `#/hutang-piutang?buka=${h.id}` })),
  ].filter((x) => x.jatuh_tempo && x.jatuh_tempo <= batas).sort((a, b) => a.jatuh_tempo.localeCompare(b.jatuh_tempo));

  const semuaHutang = [...tagihan, ...biaya, ...hutangLain];
  return {
    hutang: {
      total: jumlah(semuaHutang),
      lewat: jumlah(semuaHutang.filter((t) => t.terlambat > 0)),
      umur: lunas.umur(semuaHutang),
      kelompok: [kelompok('Tagihan pemasok', tagihan, '#/tagihan-pemasok'), kelompok('Biaya belum dibayar', biaya, '#/pengeluaran?status=terbuka'), kelompok('Hutang lain', hutangLain, '')],
    },
    piutang: {
      total: jumlah(piutangLain) + mp.nilai,
      lewat: jumlah(piutangLain.filter((t) => t.terlambat > 0)),
      umur: lunas.umur(piutangLain),
      marketplace: mp,
      lain: kelompok('Piutang lain', piutangLain, ''),
    },
    perhatian,
  };
}

/** Baris pengingat untuk ringkasan harian Telegram (kosong kalau tidak ada yang perlu diperhatikan). */
async function barisPengingat(db, kini = hariIni()) {
  const rp = (n) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
  const p = (await ikhtisar(db, kini)).perhatian;
  const baris = [];
  for (const [jenis, kata] of [['hutang', 'Hutang'], ['piutang', 'Piutang']]) {
    const lewat = p.filter((x) => x.jenis === jenis && x.terlambat > 0);
    const dekat = p.filter((x) => x.jenis === jenis && !x.terlambat);
    const jumlah = (b) => rp(b.reduce((s, x) => s + x.sisa, 0));
    if (lewat.length) baris.push(`PERHATIAN: ${kata} lewat jatuh tempo: ${lewat.length} (${jumlah(lewat)})`);
    if (dekat.length) baris.push(`${kata} jatuh tempo 7 hari ini: ${dekat.length} (${jumlah(dekat)})`);
  }
  return baris;
}

module.exports = { JENIS, KATEGORI, STATUS, daftar, detail, buat, bayar, hapusBayar, batalkan, ikhtisar, piutangMarketplace, barisPengingat };
