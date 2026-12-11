// Keuangan > Pengeluaran: biaya usaha di luar pembelian barang (gaji, iklan, sewa, listrik, kemasan, ...).
//   - Biaya dihitung pada bulan TANGGAL biayanya (bukan tanggal dibayar), dan mengurangi laba di laporan.
//   - Dibayar langsung -> saldo Kas & Bank berkurang. Belum dibayar -> sisanya menjadi hutang biaya.
//   - Biaya rutin = pola biaya bulanan (sewa, internet); tiap bulan tinggal dikonfirmasi, tidak dicatat sendiri.
// Fungsi yang mengubah data TIDAK membuka transaksi sendiri: pemanggil yang membungkusnya.
const { denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const { nomorBerikut } = require('./penomoran');
const lunas = require('./layanan-pelunasan');
const { pastikanTerbuka } = require('./kunci-buku');
const bagi = require('./layanan-bagi');
// Multi-perusahaan: tiap pengeluaran milik satu perusahaan atau DIBAGI persentase (tabel bagian, jenis 'pengeluaran').
// Pembayarannya ditandai untuk perusahaan yang sama; kalau dibayar dari rekening perusahaan lain, selisihnya
// menjadi hutang antar perusahaan (lihat src/layanan-antar.js).
const untukBayar = async (db, id) => (await bagi.ambil(db, 'pengeluaran', id)).map((x) => ({ perusahaan_id: x.perusahaan_id, persen: x.persen }));

const { teks, uang, tanggalSah } = lunas;
const STATUS = { belum: 'Belum dibayar', sebagian: 'Dibayar sebagian', lunas: 'Lunas', batal: 'Dibatalkan' };
const KATEGORI_AWAL = ['Gaji & upah', 'Iklan & promosi', 'Kemasan & packing', 'Ongkos kirim', 'Sewa tempat', 'Listrik, air & internet',
  'Perlengkapan kantor', 'Perawatan & perbaikan', 'Transportasi', 'Pajak & perizinan', 'Administrasi bank', 'Bunga & biaya pinjaman', 'Lain-lain'];
const KATEGORI_BUNGA = 'Bunga & biaya pinjaman';
const SQL_DIBAYAR = lunas.sqlDibayar('pengeluaran', 'p');
const bulanSah = (b) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b || '')) ? String(b) : '');

/** Isi kategori bawaan sekali saja, saat tabelnya masih kosong. Dipanggil dari bukaDb. */
async function siapkanKategori(db) {
  if (await db.prepare('SELECT 1 AS x FROM biaya_kategori LIMIT 1').get()) return;
  const isi = db.prepare('INSERT INTO biaya_kategori (nama) VALUES (?) ON CONFLICT DO NOTHING'); // dua proses mulai bersamaan
  for (const n of KATEGORI_AWAL) await isi.run(n);
}

async function daftarKategori(db) {
  return db.prepare(`SELECT k.id, k.nama, k.aktif, (SELECT COUNT(*) FROM pengeluaran p WHERE p.kategori_id = k.id) AS dipakai
    FROM biaya_kategori k ORDER BY k.aktif DESC, k.nama`).all();
}

async function simpanKategori(db, id, isian) {
  const nama = teks(isian.nama, 40);
  if (nama.length < 2) throw new Error('Nama kategori minimal 2 karakter.');
  const idK = parseInt(id, 10) || 0;
  if (await db.prepare('SELECT 1 AS x FROM biaya_kategori WHERE nama = ? AND id <> ?').get(nama, idK)) throw new Error(`Kategori "${nama}" sudah ada.`);
  if (idK) {
    const lama = await db.prepare('SELECT * FROM biaya_kategori WHERE id = ?').get(idK);
    if (!lama) throw new Error('Kategori tidak ditemukan.');
    await db.prepare('UPDATE biaya_kategori SET nama = ?, aktif = ? WHERE id = ?').run(nama, isian.aktif === undefined ? lama.aktif : (isian.aktif ? 1 : 0), idK);
    return idK;
  }
  return Number((await db.prepare('INSERT INTO biaya_kategori (nama) VALUES (?)').run(nama)).lastInsertRowid);
}

async function ambilKategori(db, id, { harusAktif = true } = {}) {
  const k = await db.prepare('SELECT * FROM biaya_kategori WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!k) throw new Error('Pilih kategori biaya.');
  if (harusAktif && !k.aktif) throw new Error(`Kategori "${k.nama}" sudah dinonaktifkan.`);
  return k;
}

const lengkapi = (p, kini) => { lunas.lengkapi(p, kini); p.nama_status = STATUS[p.status]; return p; };

async function ambilKepala(db, id) {
  const p = await db.prepare(`SELECT p.*, k.nama AS kategori, ${SQL_DIBAYAR} AS dibayar FROM pengeluaran p JOIN biaya_kategori k ON k.id = p.kategori_id WHERE p.id = ?`)
    .get(parseInt(id, 10) || 0);
  if (!p) throw new Error('Pengeluaran tidak ditemukan.');
  p.bagi = await bagi.ambil(db, 'pengeluaran', p.id);
  p.untuk = bagi.tulis(p.bagi);
  return lengkapi(p);
}

async function detail(db, id) {
  const p = await ambilKepala(db, id);
  p.pembayaran = await lunas.daftar(db, 'pengeluaran', p.id);
  return p;
}

const ketKas = (p, kategori) => `${kategori} · ${p.keterangan || p.penerima || 'biaya'} (${p.nomor})`.slice(0, 200);

/**
 * Catat pengeluaran. `bayar` = "lunas" (dibayar sekarang, dari `akun_id` kalau diisi) atau "nanti"
 * (belum dibayar: menjadi hutang biaya dengan `jatuh_tempo`).
 */
async function buat(db, isian, oleh = '') {
  const k = await ambilKategori(db, isian.kategori_id);
  const tanggal = tanggalSah(isian.tanggal);
  const jumlah = uang(isian.jumlah, 'Jumlah biaya');
  const keterangan = teks(isian.keterangan, 200);
  if (keterangan.length < 2) throw new Error('Isi keterangan biayanya, misalnya "Listrik November".');
  await pastikanTerbuka(db, tanggal);
  // Bagian PPN di dalam jumlah (hanya kalau notanya memuat PPN). Dipakai untuk rekap PPN masukan.
  let ppn = 0;
  if (isian.ppn !== undefined && isian.ppn !== null && isian.ppn !== '') {
    ppn = Math.round(Number(isian.ppn));
    if (!(ppn >= 0 && ppn <= jumlah)) throw new Error('Nilai PPN harus antara 0 dan jumlah biaya.');
  }
  const nanti = isian.bayar === 'nanti';
  const jatuhTempo = nanti ? (tanggalSah(isian.jatuh_tempo, false) || tanggal) : null;
  if (jatuhTempo && jatuhTempo < tanggal) throw new Error('Jatuh tempo tidak boleh sebelum tanggal biaya.');
  let rutinId = parseInt(isian.rutin_id, 10) || null;
  if (rutinId && !await db.prepare('SELECT 1 AS x FROM biaya_rutin WHERE id = ?').get(rutinId)) rutinId = null;
  // Untuk perusahaan mana: isian layar; kalau kosong dan berasal dari biaya rutin, ikut pembagian biaya rutinnya.
  const kosong = isian.bagi === undefined || isian.bagi === null || isian.bagi === '' || (Array.isArray(isian.bagi) && !isian.bagi.length);
  const pembagian = await bagi.rapikan(db, kosong && rutinId ? await bagi.ambil(db, 'rutin', rutinId) : isian.bagi);
  const nomor = await nomorBerikut(db, 'pengeluaran', tanggal, { dalamTransaksi: true });
  const id = Number((await db.prepare(`INSERT INTO pengeluaran (nomor, tanggal, kategori_id, keterangan, penerima, jumlah, ppn, no_faktur_pajak, jatuh_tempo, rutin_id, dibuat_oleh, dibuat)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(nomor, tanggal, k.id, keterangan, teks(isian.penerima, 80), jumlah, ppn, teks(isian.no_faktur_pajak, 40), jatuhTempo, rutinId, oleh, sekarang())).lastInsertRowid);
  await pastikanTerbuka(db, tanggal, pembagian); // tutup buku milik tiap perusahaan yang ikut menanggung
  await bagi.simpan(db, 'pengeluaran', id, pembagian);
  if (!nanti) {
    await lunas.catat(db, 'pengeluaran', id, { tanggal, jumlah, akun_id: isian.akun_id }, oleh,
      { sisa: jumlah, arah: 'keluar', kategori: 'biaya', keterangan: ketKas({ nomor, keterangan }, k.nama), untuk: pembagian });
  }
  return id;
}

/** Perbaiki keterangan, kategori, penerima, atau jatuh tempo. Tanggal dan jumlah tidak bisa diubah (batalkan lalu catat ulang). */
async function ubah(db, id, isian) {
  return denganKunci(db, 'pengeluaran', id, async () => {
    const p = await ambilKepala(db, id);
    if (p.batal) throw new Error('Pengeluaran ini sudah dibatalkan.');
    await pastikanTerbuka(db, p.tanggal, p.bagi);
    const k = await ambilKategori(db, isian.kategori_id ?? p.kategori_id, { harusAktif: Number(isian.kategori_id) !== p.kategori_id && isian.kategori_id !== undefined });
    const keterangan = isian.keterangan === undefined ? p.keterangan : teks(isian.keterangan, 200);
    if (keterangan.length < 2) throw new Error('Keterangan tidak boleh kosong.');
    let jatuhTempo = p.jatuh_tempo;
    if (isian.jatuh_tempo !== undefined && p.sisa > 0) {
      jatuhTempo = tanggalSah(isian.jatuh_tempo, false) || p.tanggal;
      if (jatuhTempo < p.tanggal) throw new Error('Jatuh tempo tidak boleh sebelum tanggal biaya.');
    }
    await db.prepare('UPDATE pengeluaran SET kategori_id = ?, keterangan = ?, penerima = ?, jatuh_tempo = ? WHERE id = ?')
      .run(k.id, keterangan, isian.penerima === undefined ? p.penerima : teks(isian.penerima, 80), jatuhTempo, p.id);
    return p.id;
  });
}

async function bayar(db, id, isian, oleh = '') {
  return denganKunci(db, 'pengeluaran', id, async () => {
    const p = await ambilKepala(db, id);
    if (p.batal) throw new Error('Pengeluaran ini sudah dibatalkan.');
    if (p.sisa <= 0) throw new Error('Pengeluaran ini sudah lunas.');
    return lunas.catat(db, 'pengeluaran', p.id, isian, oleh, { sisa: p.sisa, arah: 'keluar', kategori: 'biaya', keterangan: ketKas(p, p.kategori), untuk: await untukBayar(db, p.id) });
  });
}

const hapusBayar = async (db, bayarId) => lunas.hapus(db, bayarId, 'pengeluaran');

/** Batalkan pengeluaran: pembayarannya ikut dihapus dan uangnya kembali ke saldo akun. */
async function batalkan(db, id) {
  return denganKunci(db, 'pengeluaran', id, async () => {
    const p = await ambilKepala(db, id);
    if (p.batal) throw new Error('Pengeluaran ini sudah dibatalkan.');
    await pastikanTerbuka(db, p.tanggal, p.bagi);
    await lunas.hapusSemua(db, 'pengeluaran', p.id);
    await db.prepare('UPDATE pengeluaran SET batal = 1 WHERE id = ?').run(p.id);
    return true;
  });
}

/** Semua pengeluaran yang masih punya sisa (hutang biaya), untuk menu Hutang & Piutang. */
async function terbuka(db, kini = hariIni(), perusahaan = 0) {
  const ikut = bagi.sqlIkut('pengeluaran', 'p', perusahaan);
  return (await db.prepare(`SELECT p.id, p.nomor, p.tanggal, p.jatuh_tempo, p.jumlah, p.keterangan, p.penerima, p.batal, k.nama AS kategori, ${SQL_DIBAYAR} AS dibayar,
      ${bagi.sqlPersen('pengeluaran', 'p', perusahaan)} AS persen
    FROM pengeluaran p JOIN biaya_kategori k ON k.id = p.kategori_id WHERE p.batal = 0 ${ikut ? `AND ${ikut}` : ''} ORDER BY p.jatuh_tempo NULLS FIRST, p.id`).all())
    .map((p) => lengkapi(p, kini)).filter((p) => p.sisa > 0);
}
/** Bagian perusahaan yang sedang dibuka dari satu angka (dokumen yang dibagi hanya dihitung porsinya). */
const porsi = (p, n) => Math.round((n * (p.persen ?? 100)) / 100);

async function daftar(db, { bulan = '', kategori = '', status = '', cari = '', kini = hariIni(), perusahaan = 0 } = {}) {
  const syarat = []; const nilai = [];
  const ikut = bagi.sqlIkut('pengeluaran', 'p', perusahaan);
  if (ikut) syarat.push(ikut);
  const banyak = (await db.prepare('SELECT COUNT(*) AS n FROM perusahaan').get()).n > 1;
  const bln = bulanSah(bulan);
  // Saringan "belum lunas" melihat semua bulan, supaya hutang biaya lama tidak tersembunyi.
  if (bln && status !== 'terbuka') { syarat.push('p.tanggal ILIKE ? ESCAPE \'\''); nilai.push(`${bln}%`); }
  const idK = parseInt(kategori, 10) || 0;
  if (idK) { syarat.push('p.kategori_id = ?'); nilai.push(idK); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) { syarat.push('(p.nomor ILIKE ? ESCAPE \'\' OR p.keterangan ILIKE ? ESCAPE \'\' OR p.penerima ILIKE ? ESCAPE \'\')'); nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`); }
  const semua = (await db.prepare(`SELECT p.id, p.nomor, p.tanggal, p.jatuh_tempo, p.jumlah, p.ppn, p.keterangan, p.penerima, p.batal, p.kategori_id, p.rutin_id, p.dibuat_oleh,
      k.nama AS kategori, ${SQL_DIBAYAR} AS dibayar, ${bagi.sqlPersen('pengeluaran', 'p', perusahaan)} AS persen,
      (SELECT COUNT(*) FROM lampiran l WHERE l.jenis = 'pengeluaran' AND l.ref_id = p.id) AS lampiran
    FROM pengeluaran p JOIN biaya_kategori k ON k.id = p.kategori_id ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''}
    ORDER BY p.tanggal DESC, p.id DESC LIMIT 5000`).all(...nilai)).map((p) => lengkapi(p, kini));
  if (banyak) for (const [i, p] of semua.entries()) semua[i] = { ...p, untuk: bagi.tulis(await bagi.ambil(db, 'pengeluaran', p.id)), bagian_saya: porsi(p, p.jumlah) };
  const saring = { terbuka: (p) => !p.batal && p.sisa > 0, lunas: (p) => p.status === 'lunas', batal: (p) => !!p.batal }[status];
  const baris = saring ? semua.filter(saring) : semua;
  // Ringkasan mengikuti daftar yang sedang ditampilkan (tanpa yang dibatalkan).
  const hidup = baris.filter((p) => !p.batal);
  const perKategori = new Map();
  for (const p of hidup) perKategori.set(p.kategori, (perKategori.get(p.kategori) || 0) + porsi(p, p.jumlah));
  const hutang = await terbuka(db, kini, perusahaan);
  return {
    baris,
    hitung: { terbuka: hutang.length, batal: semua.filter((p) => p.batal).length },
    ringkas: {
      total: hidup.reduce((s, p) => s + porsi(p, p.jumlah), 0),
      jumlah: hidup.length,
      perKategori: [...perKategori.entries()].map(([nama, jumlah]) => ({ nama, jumlah })).sort((a, b) => b.jumlah - a.jumlah),
      // Hutang biaya dihitung dari SEMUA bulan, bukan hanya bulan yang sedang dilihat.
      hutang: hutang.reduce((s, p) => s + porsi(p, p.sisa), 0),
      jumlahHutang: hutang.length,
      lewat: hutang.filter((p) => p.terlambat > 0).reduce((s, p) => s + porsi(p, p.sisa), 0),
      jumlahLewat: hutang.filter((p) => p.terlambat > 0).length,
    },
  };
}

/** Kategori dengan nama tertentu (dipakai menu lain yang mencatat biaya otomatis); dibuat kalau belum ada, diaktifkan lagi kalau nonaktif. */
async function kategoriBernama(db, nama) {
  const k = await db.prepare('SELECT * FROM biaya_kategori WHERE nama = ?').get(nama);
  if (!k) {
    const r = await db.prepare('INSERT INTO biaya_kategori (nama) VALUES (?) ON CONFLICT DO NOTHING').run(nama);
    if (r.changes) return Number(r.lastInsertRowid);
    return (await db.prepare('SELECT id FROM biaya_kategori WHERE nama = ?').get(nama)).id; // baru dibuat transaksi lain (aktif)
  }
  if (!k.aktif) await db.prepare('UPDATE biaya_kategori SET aktif = 1 WHERE id = ?').run(k.id);
  return k.id;
}
const kategoriBunga = async (db) => kategoriBernama(db, KATEGORI_BUNGA);

/**
 * Total biaya satu bulan ("2026-11") beserta rinciannya per kategori, untuk laporan laba.
 * `pkp` = usaha PKP: PPN di dalam nota bisa dikreditkan, jadi tidak dihitung sebagai biaya.
 */
async function totalBulan(db, bulan, { pkp = false, perusahaan = 0 } = {}) {
  // Per perusahaan: biaya yang dibagi hanya dihitung porsinya.
  // ROUND numeric: setengah dibulatkan menjauhi nol seperti SQLite (ROUND double di PostgreSQL ke genap).
  const jumlah = `ROUND((SUM((p.jumlah${pkp ? ' - p.ppn' : ''}) * ${bagi.sqlPersen('pengeluaran', 'p', perusahaan)} / 100.0))::numeric)`;
  const perKategori = await db.prepare(`SELECT k.nama, ${jumlah} AS jumlah
    FROM pengeluaran p JOIN biaya_kategori k ON k.id = p.kategori_id
    WHERE p.batal = 0 AND p.tanggal ILIKE ? ESCAPE '' GROUP BY k.id HAVING ${jumlah} <> 0 ORDER BY jumlah DESC, k.id`).all(`${bulan}%`);
  return { total: perKategori.reduce((s, k) => s + k.jumlah, 0), perKategori };
}

// ---------- Biaya rutin ----------
async function daftarRutin(db, perusahaan = 0) {
  const ikut = bagi.sqlIkut('rutin', 'r', perusahaan);
  const hasil = [];
  for (const r of await db.prepare(`SELECT r.id, r.nama, r.kategori_id, k.nama AS kategori, r.penerima, r.jumlah, r.tanggal_hari, r.aktif
    FROM biaya_rutin r JOIN biaya_kategori k ON k.id = r.kategori_id ${ikut ? `WHERE ${ikut}` : ''} ORDER BY r.aktif DESC, r.tanggal_hari, r.nama`).all()) {
    const b = await bagi.ambil(db, 'rutin', r.id);
    hasil.push({ ...r, bagi: b, untuk: bagi.tulis(b) });
  }
  return hasil;
}

async function simpanRutin(db, id, isian) {
  const nama = teks(isian.nama, 80);
  if (nama.length < 2) throw new Error('Nama biaya rutin minimal 2 karakter.');
  const idR = parseInt(id, 10) || 0;
  const lama = idR ? await db.prepare('SELECT * FROM biaya_rutin WHERE id = ?').get(idR) : null;
  if (idR && !lama) throw new Error('Biaya rutin tidak ditemukan.');
  const k = await ambilKategori(db, isian.kategori_id, { harusAktif: !lama || lama.kategori_id !== Number(isian.kategori_id) });
  const jumlah = uang(isian.jumlah, 'Perkiraan jumlah');
  const hari = parseInt(isian.tanggal_hari, 10);
  if (!(hari >= 1 && hari <= 28)) throw new Error('Tanggal tagih harus 1 sampai 28.');
  const kosong = isian.bagi === undefined || isian.bagi === null || isian.bagi === '' || (Array.isArray(isian.bagi) && !isian.bagi.length);
  const pembagian = lama && kosong ? null : await bagi.rapikan(db, isian.bagi);
  if (lama) {
    if (pembagian) await bagi.simpan(db, 'rutin', idR, pembagian);
    await db.prepare('UPDATE biaya_rutin SET nama = ?, kategori_id = ?, penerima = ?, jumlah = ?, tanggal_hari = ?, aktif = ? WHERE id = ?')
      .run(nama, k.id, teks(isian.penerima, 80), jumlah, hari, isian.aktif === undefined ? lama.aktif : (isian.aktif ? 1 : 0), idR);
    return idR;
  }
  const idBaru = Number((await db.prepare('INSERT INTO biaya_rutin (nama, kategori_id, penerima, jumlah, tanggal_hari, dibuat) VALUES (?, ?, ?, ?, ?, ?)')
    .run(nama, k.id, teks(isian.penerima, 80), jumlah, hari, sekarang())).lastInsertRowid);
  await bagi.simpan(db, 'rutin', idBaru, pembagian);
  return idBaru;
}

/** Biaya rutin aktif yang belum dicatat pada bulan itu ("2026-11"). */
async function rutinBelumDicatat(db, bulan = hariIni().slice(0, 7), perusahaan = 0) {
  const belum = [];
  for (const r of await daftarRutin(db, perusahaan)) {
    if (r.aktif && !await db.prepare('SELECT 1 AS x FROM pengeluaran WHERE rutin_id = ? AND batal = 0 AND tanggal ILIKE ? ESCAPE \'\'').get(r.id, `${bulan}%`)) belum.push(r);
  }
  return belum.map((r) => ({ ...r, tanggal: `${bulan}-${String(r.tanggal_hari).padStart(2, '0')}` }));
}

module.exports = {
  kategoriBernama, kategoriBunga, STATUS, siapkanKategori, daftarKategori, simpanKategori, daftar, detail, buat, ubah, bayar, hapusBayar, batalkan, terbuka, totalBulan,
  daftarRutin, simpanRutin, rutinBelumDicatat,
};
