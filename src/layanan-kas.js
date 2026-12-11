// Keuangan > Kas & Bank: saldo dan mutasi tiap tempat uang (kas tunai, rekening bank, dompet digital).
// Saldo tidak disimpan sebagai satu angka, melainkan dihitung: saldo awal + semua mutasi akun itu.
// Mutasi bisa dicatat manual, atau otomatis dari menu lain (`sumber`):
//   tagihan    -> pembayaran tagihan pemasok (uang keluar)
//   retur_beli -> uang kembali dari pemasok (uang masuk)
//   transfer   -> pindah uang antar akun (dua baris berpasangan)
//   pengeluaran-> pembayaran biaya dari menu Pengeluaran (uang keluar)
//   hp, hp_awal-> pelunasan dan pencatatan awal dari menu Hutang & Piutang
//   pencairan  -> uang cair dari marketplace, dari upload file pencairan (lihat src/layanan-pencairan-kas.js)
// Fungsi di sini TIDAK membuka transaksi sendiri, supaya bisa dipanggil dari dalam transaksi menu lain.
const { sekarang, hariIni } = require('./waktu');
const { pastikanTerbuka } = require('./kunci-buku');
const perusahaan = require('./layanan-perusahaan');
const bagi = require('./layanan-bagi');
// Multi-perusahaan: tiap akun milik SATU perusahaan atau BERSAMA (kas_akun.bersama = 1).
//   - Tiap mutasi dicatat "untuk perusahaan mana" di tabel kas_bagi (boleh dibagi beberapa perusahaan).
//   - Akun milik satu perusahaan: bawaannya untuk pemiliknya. Kalau dipakai untuk perusahaan LAIN (misalnya biaya
//     Dans dibayar dari rekening Tempuny), itu menjadi hutang antar perusahaan (lihat src/layanan-antar.js).
//   - Akun bersama: tiap uang masuk dan keluar wajib ditandai milik siapa; saldo tiap perusahaan dihitung dari situ.

const JENIS = { kas: 'Kas tunai', bank: 'Rekening bank', ewallet: 'Dompet digital' };
const KATEGORI = {
  masuk: { penjualan: 'Penjualan', pencairan: 'Pencairan marketplace', modal: 'Setoran modal', retur_beli: 'Uang kembali dari pemasok', pinjaman: 'Pinjaman diterima', terima_piutang: 'Pelunasan piutang', lain_masuk: 'Pemasukan lain' },
  keluar: { pembelian: 'Pembelian barang / bahan', biaya: 'Biaya usaha', bayar_hutang: 'Bayar hutang / cicilan', beri_pinjaman: 'Pinjaman / kasbon diberikan', gaji: 'Gaji', iklan: 'Iklan', operasional: 'Operasional', pajak: 'Pajak', prive: 'Penarikan pemilik', lain_keluar: 'Uang keluar lain (bukan biaya usaha)' },
};
// Kategori yang boleh dipilih saat mencatat manual di Kas & Bank. Biaya usaha dicatat dari menu Pengeluaran,
// hutang / piutang dari menu Hutang & Piutang, supaya tidak tercatat dua kali.
const KATEGORI_MANUAL = { masuk: ['penjualan', 'pencairan', 'modal', 'lain_masuk'], keluar: ['prive', 'lain_keluar'] };
const SUMBER_OTOMATIS = {
  pos: 'Mutasi ini berasal dari penjualan kasir. Batalkan penjualannya dari layar Kasir.',
  pengeluaran: 'Mutasi ini berasal dari menu Pengeluaran. Hapus pembayarannya atau batalkan biayanya di menu itu.',
  hp: 'Mutasi ini berasal dari menu Hutang & Piutang. Hapus pembayarannya di menu itu.',
  hp_awal: 'Mutasi ini berasal dari menu Hutang & Piutang. Batalkan catatannya di menu itu.',
};
const NAMA_KATEGORI = { ...KATEGORI.masuk, ...KATEGORI.keluar, transfer: 'Transfer antar akun' };
const teks = require('./teks');
const { transaksi, kunciBaris, denganKunci } = require('./db');

/**
 * Kunci akun `ids` (saldo / ada-tidaknya mutasinya akan dibaca lalu dipakai), lalu jalankan `kerja`.
 * Di luar transaksi: `kerja` dibungkus transaksi baru (sama seperti stok.denganKunciBarang).
 */
async function denganKunciAkun(db, ids, kerja) {
  return denganKunci(db, 'kas_akun', ids, kerja);
}

function uang(v, nama) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 0 || n > 1e12) throw new Error(`${nama} harus angka lebih dari 0.`);
  return n;
}
function tanggalSah(t) {
  const s = String(t || '');
  if (!s) return hariIni();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error('Tanggal tidak sah.');
  return s;
}

async function ambilAkun(db, id) {
  const a = await db.prepare('SELECT * FROM kas_akun WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!a) throw new Error('Akun kas / bank tidak ditemukan.');
  return a;
}

/** Perusahaan pemilik akun; 0 = akun bersama. */
const pemilik = async (db, a) => (a.bersama ? 0 : (a.perusahaan_id || await perusahaan.utama(db)));
const namaP = async (db, id) => (await db.prepare('SELECT nama FROM perusahaan WHERE id = ?').get(id) || {}).nama || '';
/** Syarat SQL: akun ber-alias `alias` terlihat oleh lingkup (akun perusahaannya sendiri dan akun bersama). */
function sqlAkunTerlihat(alias, lingkup) {
  const n = parseInt(lingkup, 10) || 0;
  if (n === 0) return 'TRUE';
  if (n < 0) return 'FALSE';
  return `(${alias}.bersama = 1 OR ${alias}.perusahaan_id = ${n})`;
}
const akunTerlihat = async (db, akunId, lingkup) => !!await db.prepare(`SELECT 1 AS x FROM kas_akun a WHERE a.id = ? AND ${sqlAkunTerlihat('a', lingkup)}`).get(parseInt(akunId, 10) || 0);

/** Perusahaan bawaan satu akun: pemiliknya, atau perusahaan pertama untuk akun bersama. */
const pemilikBawaan = async (db, a) => (a.bersama ? await perusahaan.utama(db) : (a.perusahaan_id || await perusahaan.utama(db)));

/** Untuk perusahaan mana satu mutasi: dari kas_bagi; mutasi lama tanpa catatan = pemilik akunnya. */
async function untukMutasi(db, m) {
  const baris = await db.prepare('SELECT perusahaan_id, jumlah FROM kas_bagi WHERE mutasi_id = ?').all(m.id);
  if (baris.length) return baris;
  const a = await db.prepare('SELECT perusahaan_id, bersama FROM kas_akun WHERE id = ?').get(m.akun_id) || {};
  return [{ perusahaan_id: await pemilikBawaan(db, a), jumlah: m.jumlah }];
}

/**
 * Bagian tiap perusahaan di saldo satu akun bersama: bagian saldo awal + semua mutasi yang ditandai untuknya.
 * Dihitung dengan beberapa query tetap (bukan satu query per mutasi), karena dipanggil untuk tiap akun bersama.
 */
async function bagianBersama(db, akunId) {
  const peta = new Map();
  const tambah = (id, jumlah) => peta.set(id, (peta.get(id) || 0) + jumlah);
  for (const r of await db.prepare('SELECT perusahaan_id, jumlah FROM kas_awal WHERE akun_id = ?').all(akunId)) tambah(r.perusahaan_id, r.jumlah);
  // Mutasi yang sudah ditandai: bagiannya ada di kas_bagi (satu mutasi bisa dibagi beberapa perusahaan).
  for (const r of await db.prepare(`SELECT b.perusahaan_id, SUM(b.jumlah) AS jumlah FROM kas_bagi b
      JOIN kas_mutasi m ON m.id = b.mutasi_id WHERE m.akun_id = ? GROUP BY b.perusahaan_id`).all(akunId)) tambah(r.perusahaan_id, Number(r.jumlah));
  // Mutasi lama tanpa penanda: seluruhnya milik pemilik bawaan akun (akun bersama = perusahaan pertama).
  const lama = await db.prepare(`SELECT a.bersama, a.perusahaan_id, SUM(m.jumlah) AS jumlah FROM kas_mutasi m JOIN kas_akun a ON a.id = m.akun_id
      WHERE m.akun_id = ? AND NOT EXISTS (SELECT 1 FROM kas_bagi b WHERE b.mutasi_id = m.id) GROUP BY a.bersama, a.perusahaan_id`).get(akunId);
  if (lama && Number(lama.jumlah)) tambah(await pemilikBawaan(db, lama), Number(lama.jumlah));
  return (await perusahaan.daftar(db)).filter((p) => p.aktif || peta.get(p.id)).map((p) => ({ perusahaan_id: p.id, nama: p.nama, saldo: Math.round(peta.get(p.id) || 0) }));
}

async function daftarAkun(db, { lingkup = 0 } = {}) {
  const daftar = (await db.prepare(`SELECT a.*, a.saldo_awal + COALESCE((SELECT SUM(m.jumlah) FROM kas_mutasi m WHERE m.akun_id = a.id), 0) AS saldo,
      (SELECT COUNT(*) FROM kas_mutasi m WHERE m.akun_id = a.id) AS jumlah_mutasi,
      (SELECT p.nama FROM perusahaan p WHERE p.id = a.perusahaan_id) AS pemilik
    FROM kas_akun a WHERE ${sqlAkunTerlihat('a', lingkup)} ORDER BY a.aktif DESC, a.jenis, a.nama`).all());
  const hasil = [];
  for (const a of daftar) hasil.push({ ...a, nama_jenis: JENIS[a.jenis] || a.jenis, pemilik: a.bersama ? 'Bersama' : a.pemilik, bagian: a.bersama ? await bagianBersama(db, a.id) : undefined });
  return hasil;
}

/** Pemilik akun dari isian layar: "bersama" atau nomor perusahaan. Kosong = perusahaan yang sedang dibuka / satu-satunya. */
async function bacaPemilik(db, nilai, lingkup) {
  if (nilai === 'bersama') {
    if ((await perusahaan.daftar(db)).filter((p) => p.aktif).length < 2) throw new Error('Rekening bersama baru bisa dibuat kalau perusahaannya lebih dari satu.');
    return { bersama: 1, perusahaan_id: null };
  }
  const p = await perusahaan.ambil(db, nilai ? parseInt(nilai, 10) : await perusahaan.kerja(db, lingkup));
  if (!p.aktif) throw new Error(`Perusahaan "${p.nama}" sudah dinonaktifkan.`);
  return { bersama: 0, perusahaan_id: p.id };
}

/** Bagian tiap perusahaan di saldo awal akun bersama; jumlahnya harus sama dengan saldo awalnya. */
async function simpanAwal(db, akunId, saldoAwal, awal) {
  await db.prepare('DELETE FROM kas_awal WHERE akun_id = ?').run(akunId);
  const baris = (Array.isArray(awal) ? awal : []).map((x) => ({ id: parseInt(x && x.perusahaan_id, 10) || 0, jumlah: Math.round(Number(x && x.jumlah) || 0) })).filter((x) => x.id && x.jumlah);
  if (!saldoAwal && !baris.length) return;
  if (baris.reduce((s, x) => s + x.jumlah, 0) !== saldoAwal) throw new Error('Rekening bersama: bagian saldo awal tiap perusahaan harus dijumlah sama dengan saldo awalnya.');
  const tambah = db.prepare('INSERT INTO kas_awal (akun_id, perusahaan_id, jumlah) VALUES (?, ?, ?)');
  for (const x of baris) { await perusahaan.ambil(db, x.id); await tambah.run(akunId, x.id, x.jumlah); }
}

/** Tambah akun (id kosong) atau ubah. Saldo awal hanya bisa diubah selama akun belum punya mutasi. */
async function simpanAkun(db, id, isian, opsi = {}) {
  const idA = parseInt(id, 10) || 0;
  if (!idA) return simpanAkunTerkunci(db, id, isian, opsi);
  return denganKunciAkun(db, idA, async () => await simpanAkunTerkunci(db, id, isian, opsi));
}
async function simpanAkunTerkunci(db, id, isian, { lingkup = 0 } = {}) {
  const nama = teks(isian.nama, 60);
  if (nama.length < 2) throw new Error('Nama akun minimal 2 karakter.');
  if (!JENIS[isian.jenis]) throw new Error('Pilih jenis akun.');
  const idA = parseInt(id, 10) || 0;
  if (await db.prepare('SELECT 1 AS x FROM kas_akun WHERE nama = ? AND id <> ?').get(nama, idA)) throw new Error(`Akun "${nama}" sudah ada.`);
  const saldoAwal = isian.saldo_awal === undefined || isian.saldo_awal === '' ? 0 : Math.round(Number(isian.saldo_awal));
  if (!Number.isFinite(saldoAwal) || Math.abs(saldoAwal) > 1e12) throw new Error('Saldo awal tidak sah.');
  if (idA) {
    const lama = await ambilAkun(db, idA);
    const adaMutasi = await db.prepare('SELECT 1 AS x FROM kas_mutasi WHERE akun_id = ?').get(idA);
    if (adaMutasi && saldoAwal !== lama.saldo_awal) throw new Error('Saldo awal tidak bisa diubah karena akun ini sudah punya mutasi. Catat selisihnya sebagai uang masuk atau keluar.');
    let milik = { bersama: lama.bersama, perusahaan_id: lama.perusahaan_id };
    if (isian.pemilik !== undefined && isian.pemilik !== '') {
      milik = await bacaPemilik(db, isian.pemilik, lingkup);
      const berubah = milik.bersama !== lama.bersama || (milik.perusahaan_id || 0) !== (lama.perusahaan_id || 0);
      if (berubah && adaMutasi) throw new Error('Pemilik rekening tidak bisa diganti karena akun ini sudah punya mutasi. Buat akun baru, lalu pindahkan saldonya dengan Transfer antar akun.');
    }
    await db.prepare('UPDATE kas_akun SET nama = ?, jenis = ?, nomor = ?, saldo_awal = ?, aktif = ?, bersama = ?, perusahaan_id = ? WHERE id = ?')
      .run(nama, isian.jenis, teks(isian.nomor, 60), saldoAwal, isian.aktif === undefined ? lama.aktif : (isian.aktif ? 1 : 0), milik.bersama, milik.perusahaan_id, idA);
    if (!milik.bersama) await db.prepare('DELETE FROM kas_awal WHERE akun_id = ?').run(idA);
    else if (isian.awal !== undefined || saldoAwal !== lama.saldo_awal || !lama.bersama) await simpanAwal(db, idA, saldoAwal, isian.awal);
    return idA;
  }
  const milik = await bacaPemilik(db, isian.pemilik, lingkup);
  const idBaru = Number((await db.prepare('INSERT INTO kas_akun (nama, jenis, nomor, saldo_awal, bersama, perusahaan_id, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(nama, isian.jenis, teks(isian.nomor, 60), saldoAwal, milik.bersama, milik.perusahaan_id, sekarang())).lastInsertRowid);
  if (milik.bersama) await simpanAwal(db, idBaru, saldoAwal, isian.awal);
  return idBaru;
}

/**
 * Tentukan untuk perusahaan mana satu mutasi, lalu simpan di kas_bagi.
 * `untuk` = nomor perusahaan, daftar [{ perusahaan_id, persen }], atau kosong:
 *   akun milik satu perusahaan -> pemiliknya; akun bersama -> perusahaan yang sedang dibuka (`lingkup`), dan
 *   kalau yang dibuka "semua perusahaan" harus dipilih.
 */
async function tandaiUntuk(db, a, idMutasi, jumlahBertanda, untuk, lingkup = 0) {
  let daftar;
  if (untuk === undefined || untuk === null || untuk === '' || (Array.isArray(untuk) && !untuk.length)) {
    if (!a.bersama) daftar = [{ perusahaan_id: await pemilik(db, a), persen: 100 }];
    else {
      try { daftar = await bagi.rapikan(db, null, { bawaan: lingkup }); } catch (e) { throw new Error(`"${a.nama}" adalah rekening bersama: pilih uang ini milik perusahaan mana, atau bagi persentasenya.`); }
    }
  } else daftar = await bagi.rapikan(db, untuk);
  const tambah = db.prepare('INSERT INTO kas_bagi (mutasi_id, perusahaan_id, jumlah) VALUES (?, ?, ?)');
  const tanda = jumlahBertanda < 0 ? -1 : 1;
  for (const x of bagi.pecah(Math.abs(jumlahBertanda), daftar)) if (x.jumlah) await tambah.run(idMutasi, x.perusahaan_id, tanda * x.jumlah);
  return daftar;
}

/**
 * Catat uang masuk / keluar di satu akun. `arah` = "masuk" atau "keluar".
 * `sumber` + `ref_id` diisi kalau mutasi ini dibuat otomatis oleh menu lain.
 */
async function catat(db, { tanggal, akun_id, arah, jumlah, kategori, keterangan = '' }, oleh = '', { sumber = 'manual', ref_id = null, untuk, lingkup = 0 } = {}) {
  const a = await ambilAkun(db, akun_id);
  if (!a.aktif) throw new Error(`Akun "${a.nama}" sudah dinonaktifkan.`);
  if (!KATEGORI[arah]) throw new Error('Pilih uang masuk atau uang keluar.');
  if (!KATEGORI[arah][kategori]) throw new Error('Pilih kategori.');
  const n = uang(jumlah, 'Jumlah');
  await pastikanTerbuka(db, tanggalSah(tanggal));
  const id = Number((await db.prepare(`INSERT INTO kas_mutasi (tanggal, akun_id, jumlah, kategori, keterangan, sumber, ref_id, oleh, dibuat)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(tanggalSah(tanggal), a.id, arah === 'masuk' ? n : -n, kategori, teks(keterangan, 200), sumber, ref_id, oleh, sekarang())).lastInsertRowid);
  // Kalau penandaannya gagal (misalnya rekening bersama belum dipilih untuk siapa), mutasinya tidak jadi dicatat.
  try { await pastikanTerbuka(db, tanggalSah(tanggal), await tandaiUntuk(db, a, id, arah === 'masuk' ? n : -n, untuk, lingkup)); } catch (e) {
    await db.prepare('DELETE FROM kas_bagi WHERE mutasi_id = ?').run(id);
    await db.prepare('DELETE FROM kas_mutasi WHERE id = ?').run(id);
    throw e;
  }
  return id;
}

/**
 * Pindahkan uang antar akun: satu baris keluar dan satu baris masuk yang saling berpasangan.
 * Multi-perusahaan: uang yang keluar adalah milik pemilik akun asal (akun bersama: `untuk_dari`), dan yang masuk
 * menjadi milik pemilik akun tujuan (akun bersama: `untuk_ke`, bawaannya sama dengan pihak asal). Kalau kedua
 * pihaknya berbeda perusahaan, transfer ini dihitung sebagai PEMBAYARAN antar perusahaan (lihat src/layanan-antar.js).
 * Dijalankan DI DALAM transaksi pemanggil.
 */
async function transfer(db, { tanggal, dari, ke, jumlah, keterangan = '', untuk_dari: untukDari, untuk_ke: untukKe }, oleh = '', { lingkup = 0, pindahBagian = false } = {}) {
  const a = await ambilAkun(db, dari); const b = await ambilAkun(db, ke);
  // Akun yang sama hanya boleh untuk memindahkan bagian antar perusahaan di dalam satu rekening bersama.
  if (a.id === b.id && !(pindahBagian && a.bersama)) throw new Error('Akun asal dan tujuan tidak boleh sama.');
  if (!a.aktif || !b.aktif) throw new Error('Akun yang dinonaktifkan tidak bisa dipakai.');
  const n = uang(jumlah, 'Jumlah');
  const tgl = tanggalSah(tanggal);
  await pastikanTerbuka(db, tgl);
  const ket = teks(keterangan, 200);
  const tambah = db.prepare(`INSERT INTO kas_mutasi (tanggal, akun_id, jumlah, kategori, keterangan, sumber, oleh, dibuat)
    VALUES (?, ?, ?, 'transfer', ?, 'transfer', ?, ?)`);
  const keluar = Number((await tambah.run(tgl, a.id, -n, ket || `Transfer ke ${b.nama}`, oleh, sekarang())).lastInsertRowid);
  const masuk = Number((await tambah.run(tgl, b.id, n, ket || `Transfer dari ${a.nama}`, oleh, sekarang())).lastInsertRowid);
  await db.prepare('UPDATE kas_mutasi SET pasangan_id = ? WHERE id = ?').run(masuk, keluar);
  await db.prepare('UPDATE kas_mutasi SET pasangan_id = ? WHERE id = ?').run(keluar, masuk);
  const satu = (v) => (parseInt(v, 10) ? parseInt(v, 10) : undefined);
  const pihakDari = (await tandaiUntuk(db, a, keluar, -n, a.bersama ? satu(untukDari) : undefined, lingkup))[0].perusahaan_id;
  const pihakKe = (await tandaiUntuk(db, b, masuk, n, b.bersama ? (satu(untukKe) || pihakDari) : undefined, lingkup))[0].perusahaan_id;
  await pastikanTerbuka(db, tgl, [pihakDari, pihakKe]);
  return keluar;
}

/** Hapus mutasi yang salah catat. Mutasi otomatis dihapus dari menu asalnya; transfer dihapus sepasang. */
async function hapus(db, id) {
  const m = await db.prepare('SELECT * FROM kas_mutasi WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!m) throw new Error('Mutasi tidak ditemukan.');
  if (m.sumber === 'tagihan') throw new Error('Mutasi ini berasal dari pembayaran tagihan. Hapus pembayarannya di menu Tagihan Pemasok.');
  if (m.sumber === 'pencairan') throw new Error('Mutasi ini berasal dari upload pencairan marketplace dan tidak bisa dihapus. Kalau salah akun, pindahkan dengan Transfer antar akun.');
  if (SUMBER_OTOMATIS[m.sumber]) throw new Error(SUMBER_OTOMATIS[m.sumber]);
  if (m.sumber === 'retur_beli') throw new Error('Mutasi ini berasal dari Retur ke Pemasok. Batalkan returnya di menu itu.');
  await pastikanTerbuka(db, m.tanggal, await untukMutasi(db, m));
  await db.prepare('DELETE FROM kas_bagi WHERE mutasi_id = ? OR mutasi_id = ?').run(m.id, m.pasangan_id || 0);
  await db.prepare('DELETE FROM kas_mutasi WHERE id = ? OR id = ?').run(m.id, m.pasangan_id || 0);
  return true;
}

/** Dipanggil menu lain saat catatan asalnya dihapus / dibatalkan. */
async function hapusDariSumber(db, sumber, refId) {
  for (const m of await db.prepare('SELECT * FROM kas_mutasi WHERE sumber = ? AND ref_id = ?').all(sumber, refId)) await pastikanTerbuka(db, m.tanggal, await untukMutasi(db, m));
  await db.prepare('DELETE FROM kas_bagi WHERE mutasi_id IN (SELECT id FROM kas_mutasi WHERE sumber = ? AND ref_id = ?)').run(sumber, refId);
  return Number((await db.prepare('DELETE FROM kas_mutasi WHERE sumber = ? AND ref_id = ?').run(sumber, refId)).changes);
}

/** Mutasi (terbaru dulu) beserta ringkasan masuk / keluar pada rentang yang dipilih. */
async function daftarMutasi(db, { akun = '', bulan = '', cari = '', lingkup = 0, halaman, perHalaman = 50 } = {}) {
  const syarat = []; const nilai = [];
  if ((parseInt(lingkup, 10) || 0) !== 0) syarat.push(`m.akun_id IN (SELECT a.id FROM kas_akun a WHERE ${sqlAkunTerlihat('a', lingkup)})`);
  const banyak = (await perusahaan.daftar(db)).length > 1;
  const idAkun = parseInt(akun, 10) || 0;
  if (idAkun) { syarat.push('m.akun_id = ?'); nilai.push(idAkun); }
  if (/^\d{4}-\d{2}$/.test(String(bulan))) { syarat.push('m.tanggal ILIKE ? ESCAPE \'\''); nilai.push(`${bulan}%`); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) { syarat.push('m.keterangan ILIKE ? ESCAPE \'\''); nilai.push(`%${kata}%`); }
  const di = syarat.length ? `WHERE ${syarat.join(' AND ')}` : '';
  const mutasiList = await db.prepare(`SELECT m.id, m.tanggal, m.akun_id, a.nama AS akun, m.jumlah, m.kategori, m.keterangan, m.sumber, m.oleh
    FROM kas_mutasi m JOIN kas_akun a ON a.id = m.akun_id ${di} ORDER BY m.tanggal DESC, m.id DESC LIMIT ? OFFSET ?`).all(...nilai, halaman ? perHalaman : 500, halaman ? (halaman - 1) * perHalaman : 0);
  const baris = [];
  if (banyak) {
    // Ambil semua bagiannya sekaligus (bukan satu query per mutasi).
    const ids = mutasiList.map((m) => m.id);
    const akunIds = [...new Set(mutasiList.map((m) => m.akun_id))];
    const bagiMap = new Map();
    if (ids.length) {
      for (const r of await db.prepare('SELECT mutasi_id, perusahaan_id, jumlah FROM kas_bagi WHERE mutasi_id = ANY(?::int[])').all(ids)) {
        if (!bagiMap.has(r.mutasi_id)) bagiMap.set(r.mutasi_id, []);
        bagiMap.get(r.mutasi_id).push({ perusahaan_id: r.perusahaan_id, jumlah: r.jumlah });
      }
    }
    const akunMap = new Map();
    if (akunIds.length) {
      for (const a of await db.prepare('SELECT id, perusahaan_id, bersama FROM kas_akun WHERE id = ANY(?::int[])').all(akunIds)) akunMap.set(a.id, a);
    }
    const perusahaanList = await perusahaan.daftar(db);
    const namaMap = new Map(perusahaanList.map((p) => [p.id, p.nama]));
    const utama = await perusahaan.utama(db);
    for (const m of mutasiList) {
      let semua = bagiMap.get(m.id);
      if (!semua || !semua.length) {
        const a = akunMap.get(m.akun_id) || {};
        const pemilikId = a.bersama ? utama : (a.perusahaan_id || utama);
        semua = [{ perusahaan_id: pemilikId, jumlah: m.jumlah }];
      }
      const tulisan = semua.map((u) => `${namaMap.get(u.perusahaan_id) || ''}${semua.length > 1 ? ` Rp${Math.abs(Math.round(u.jumlah)).toLocaleString('id-ID')}` : ''}`);
      baris.push({ ...m, nama_kategori: NAMA_KATEGORI[m.kategori] || m.kategori, untuk: tulisan.join(' · ') });
    }
  } else {
    for (const m of mutasiList) baris.push({ ...m, nama_kategori: NAMA_KATEGORI[m.kategori] || m.kategori, untuk: undefined });
  }
  // Transfer antar akun tidak dihitung sebagai pemasukan / pengeluaran usaha (kecuali sedang melihat satu akun).
  const jumlah = await db.prepare(`SELECT COALESCE(SUM(CASE WHEN m.jumlah > 0 THEN m.jumlah END), 0) AS masuk,
      COALESCE(SUM(CASE WHEN m.jumlah < 0 THEN -m.jumlah END), 0) AS keluar
    FROM kas_mutasi m ${di}${idAkun ? '' : `${di ? ' AND' : ' WHERE'} m.sumber <> 'transfer'`}`).get(...nilai);
  const hasil = { baris, masuk: jumlah.masuk, keluar: jumlah.keluar };
  if (!halaman) return hasil;
  // Dibagi halaman (menu Kas): ringkasan masuk/keluar tetap atas seluruh saringan.
  return { ...hasil, total: (await db.prepare(`SELECT COUNT(*) AS n FROM kas_mutasi m ${di}`).get(...nilai)).n, halaman, perHalaman };
}

/** Kategori untuk formulir manual: { masuk: {kunci: nama}, keluar: {...} }. */
function kategoriManual() {
  const hasil = {};
  for (const arah of ['masuk', 'keluar']) hasil[arah] = Object.fromEntries(KATEGORI_MANUAL[arah].map((k) => [k, KATEGORI[arah][k]]));
  return hasil;
}

/**
 * Bagian yang MINUS di rekening bersama: perusahaan itu memakai uang perusahaan lain di rekening tersebut.
 * Hasil: [{ akun_id, akun, debitur, nama_debitur, kreditur, nama_kreditur, jumlah }], dibagi ke pemilik bagian
 * yang positif menurut besar bagiannya. Dipakai menu Hutang Antar Perusahaan, Buku Besar, dan Arus Kas supaya
 * ketiganya menunjukkan angka yang sama.
 */
async function minusBersama(db) {
  const hasil = [];
  for (const a of await db.prepare('SELECT id, nama FROM kas_akun WHERE bersama = 1').all()) {
    const bagian = await bagianBersama(db, a.id);
    const plus = bagian.filter((b) => b.saldo > 0);
    const totalPlus = plus.reduce((s, b) => s + b.saldo, 0);
    for (const minus of bagian.filter((b) => b.saldo < 0)) {
      let sisa = -minus.saldo;
      plus.forEach((p, i) => {
        const n = i === plus.length - 1 ? sisa : Math.min(sisa, Math.round((-minus.saldo * p.saldo) / totalPlus));
        sisa -= n;
        if (n > 0) hasil.push({ akun_id: a.id, akun: a.nama, debitur: minus.perusahaan_id, nama_debitur: minus.nama, kreditur: p.perusahaan_id, nama_kreditur: p.nama, jumlah: n });
      });
    }
  }
  return hasil;
}

/** Uang milik satu perusahaan saat ini: saldo rekening miliknya ditambah bagiannya di rekening bersama. */
async function saldoPerusahaan(db, idPerusahaan) {
  const idP = parseInt(idPerusahaan, 10) || 0;
  let total = 0;
  for (const a of await daftarAkun(db)) {
    if (a.bersama) total += (a.bagian.find((b) => b.perusahaan_id === idP) || {}).saldo || 0;
    else if (a.perusahaan_id === idP) total += a.saldo;
  }
  return Math.round(total);
}

module.exports = { denganKunciAkun, minusBersama, saldoPerusahaan, pemilik, akunTerlihat, sqlAkunTerlihat, untukMutasi, bagianBersama, KATEGORI_MANUAL, kategoriManual, JENIS, KATEGORI, NAMA_KATEGORI, daftarAkun, ambilAkun, simpanAkun, catat, transfer, hapus, hapusDariSumber, daftarMutasi };
