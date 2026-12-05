// Keuangan > Hutang Antar Perusahaan: siapa berhutang ke siapa di antara perusahaan dalam aplikasi ini.
// Tidak ada angka hutang yang disimpan: semuanya DISUSUN ULANG dari dokumennya setiap kali dibuka, jadi selalu
// cocok dengan Transfer Stok dan Kas & Bank. Sumbernya:
//   transfer  -> transfer stok yang sudah diterima: penerima berhutang senilai barang yang DITERIMA
//   talangan  -> uang keluar dari rekening milik perusahaan A untuk keperluan perusahaan B: B berhutang ke A
//   titipan   -> uang milik perusahaan B masuk ke rekening milik perusahaan A: A berhutang ke B
//   bayar     -> transfer antar akun dari perusahaan A ke perusahaan B: pembayaran, mengurangi hutang A ke B
//   bersama   -> bagian satu perusahaan di rekening bersama minus: ia memakai uang perusahaan lain di rekening itu
const { transaksi, kunciBaris } = require('./db');
const { hariIni } = require('./waktu');
const kas = require('./layanan-kas');
const perusahaan = require('./layanan-perusahaan');

const JENIS = { transfer: 'Transfer stok', talangan: 'Dibayarkan dulu', titipan: 'Uang dititipkan', bayar: 'Pembayaran', bersama: 'Rekening bersama' };

/** Semua kejadian yang menimbulkan atau mengurangi hutang: { tanggal, jenis, debitur, kreditur, jumlah, keterangan }. */
async function kejadian(db) {
  const hasil = [];
  const tambah = (x) => { if (x.jumlah > 0 && x.debitur && x.kreditur && x.debitur !== x.kreditur) hasil.push(x); };

  for (const t of await db.prepare(`SELECT t.nomor, t.dari_id, t.ke_id, substr(t.diterima_pada, 1, 10) AS tanggal,
      (SELECT COALESCE(SUM(i.diterima * i.harga), 0) FROM transfer_stok_item i WHERE i.transfer_id = t.id) AS nilai
    FROM transfer_stok t WHERE t.status = 'diterima'`).all()) {
    tambah({ tanggal: t.tanggal, jenis: 'transfer', debitur: t.ke_id, kreditur: t.dari_id, jumlah: Math.round(t.nilai), keterangan: `Transfer stok ${t.nomor}` });
  }

  // Mutasi di rekening milik satu perusahaan yang ditandai untuk perusahaan lain.
  for (const g of await db.prepare(`SELECT m.tanggal, m.keterangan, a.nama AS akun, a.perusahaan_id AS pemilik, g.perusahaan_id AS untuk, g.jumlah
    FROM kas_bagi g JOIN kas_mutasi m ON m.id = g.mutasi_id JOIN kas_akun a ON a.id = m.akun_id
    WHERE a.bersama = 0 AND m.sumber <> 'transfer' AND g.perusahaan_id <> a.perusahaan_id`).all()) {
    if (g.jumlah < 0) tambah({ tanggal: g.tanggal, jenis: 'talangan', debitur: g.untuk, kreditur: g.pemilik, jumlah: Math.round(-g.jumlah), keterangan: `${g.keterangan || 'Uang keluar'} · dibayar dari ${g.akun}` });
    else tambah({ tanggal: g.tanggal, jenis: 'titipan', debitur: g.pemilik, kreditur: g.untuk, jumlah: Math.round(g.jumlah), keterangan: `${g.keterangan || 'Uang masuk'} · masuk ke ${g.akun}` });
  }

  // Transfer antar akun yang berpindah perusahaan = pembayaran dari pihak asal ke pihak tujuan.
  for (const m of await db.prepare(`SELECT k.id, k.akun_id, k.jumlah, k.tanggal, k.keterangan, k.pasangan_id, a.nama AS dari, b.nama AS ke, p.akun_id AS akun_ke, p.jumlah AS jumlah_ke
    FROM kas_mutasi k JOIN kas_mutasi p ON p.id = k.pasangan_id JOIN kas_akun a ON a.id = k.akun_id JOIN kas_akun b ON b.id = p.akun_id
    WHERE k.sumber = 'transfer' AND k.jumlah < 0`).all()) {
    const asal = (await kas.untukMutasi(db, m))[0].perusahaan_id;
    const tujuan = (await kas.untukMutasi(db, { id: m.pasangan_id, akun_id: m.akun_ke, jumlah: m.jumlah_ke }))[0].perusahaan_id;
    // Pihak asal membayar pihak tujuan: dicatat sebagai "tujuan berhutang ke asal" supaya mengurangi hutang asal.
    tambah({ tanggal: m.tanggal, jenis: 'bayar', debitur: tujuan, kreditur: asal, jumlah: Math.round(-m.jumlah), keterangan: `${m.keterangan || 'Transfer'} · ${m.dari} ke ${m.ke}` });
  }

  // Bagian yang minus di rekening bersama: perusahaan itu memakai uang perusahaan lain (dibagi menurut bagian positifnya).
  for (const m of await kas.minusBersama(db)) {
    tambah({ tanggal: hariIni(), jenis: 'bersama', debitur: m.debitur, kreditur: m.kreditur, jumlah: m.jumlah, keterangan: `Bagian ${m.nama_debitur} di ${m.akun} minus (memakai uang ${m.nama_kreditur})` });
  }
  return hasil.sort((x, y) => String(y.tanggal).localeCompare(String(x.tanggal)));
}

/**
 * Hutang bersih tiap pasangan perusahaan beserta rinciannya. `lingkup` > 0 = hanya yang melibatkan perusahaan itu.
 * Hutang dua arah ditampilkan BERSIH-nya: A berhutang Rp1 juta ke B dan B berhutang Rp300 ribu ke A = A berhutang Rp700 ribu.
 */
async function ikhtisar(db, lingkup = 0) {
  const n = parseInt(lingkup, 10) || 0;
  const nama = new Map((await perusahaan.daftar(db)).map((p) => [p.id, p.nama]));
  const semua = (await kejadian(db)).filter((k) => n === 0 || k.debitur === n || k.kreditur === n);
  const pasangan = new Map(); // "kecil|besar" -> { a, b, aKeB (a berhutang ke b), bKeA, rincian }
  for (const k of semua) {
    const [a, b] = k.debitur < k.kreditur ? [k.debitur, k.kreditur] : [k.kreditur, k.debitur];
    const kunci = `${a}|${b}`;
    if (!pasangan.has(kunci)) pasangan.set(kunci, { a, b, aKeB: 0, bKeA: 0, rincian: [] });
    const p = pasangan.get(kunci);
    if (k.debitur === a) p.aKeB += k.jumlah; else p.bKeA += k.jumlah;
    p.rincian.push({ ...k, nama_jenis: JENIS[k.jenis], nama_debitur: nama.get(k.debitur) || '', nama_kreditur: nama.get(k.kreditur) || '' });
  }
  const saldo = [...pasangan.values()].map((p) => {
    const bersih = p.aKeB - p.bKeA;
    const [debitur, kreditur] = bersih >= 0 ? [p.a, p.b] : [p.b, p.a];
    return {
      debitur, kreditur, nama_debitur: nama.get(debitur) || '', nama_kreditur: nama.get(kreditur) || '', jumlah: Math.abs(bersih),
      // Dua arah sebelum dibersihkan, dilihat dari pihak yang (bersihnya) berhutang.
      hutang: bersih >= 0 ? p.aKeB : p.bKeA, dikurangi: bersih >= 0 ? p.bKeA : p.aKeB, rincian: p.rincian,
    };
  }).sort((x, y) => y.jumlah - x.jumlah);
  return { jenis: JENIS, saldo };
}

/** Hutang bersih `debitur` ke `kreditur` saat ini (0 kalau tidak berhutang atau malah sebaliknya). */
async function hutangBersih(db, debitur, kreditur) {
  const p = (await ikhtisar(db)).saldo.find((s) => s.debitur === debitur && s.kreditur === kreditur);
  return p ? p.jumlah : 0;
}

/**
 * Bayar hutang antar perusahaan: uang pindah dari akun pihak yang berhutang ke akun pihak yang dihutangi.
 * Bukan biaya dan bukan penjualan, jadi laba tidak berubah. Tidak boleh melebihi hutang bersihnya.
 */
async function bayar(db, { dari_perusahaan: dariP, ke_perusahaan: keP, akun_dari: akunDari, akun_ke: akunKe, jumlah, tanggal, catatan = '' }, oleh = '') {
  const d = await perusahaan.ambil(db, dariP); const k = await perusahaan.ambil(db, keP);
  if (d.id === k.id) throw new Error('Perusahaan yang membayar dan yang menerima tidak boleh sama.');
  const a0 = await kas.ambilAkun(db, akunDari); const b0 = await kas.ambilAkun(db, akunKe);
  return transaksi(db, async () => {
    // Hutang bersih dihitung dari banyak tabel: dua perusahaan dikunci dulu (tingkat dokumen), lalu dua akun kas.
    await kunciBaris(db, 'perusahaan', [d.id, k.id]);
    await kunciBaris(db, 'kas_akun', [a0.id, b0.id]);
    const a = await kas.ambilAkun(db, a0.id); const b = await kas.ambilAkun(db, b0.id);
    if (!a.bersama && await kas.pemilik(db, a) !== d.id) throw new Error(`Akun "${a.nama}" bukan milik ${d.nama}. Pilih rekening ${d.nama} atau rekening bersama.`);
    if (!b.bersama && await kas.pemilik(db, b) !== k.id) throw new Error(`Akun "${b.nama}" bukan milik ${k.nama}. Pilih rekening ${k.nama} atau rekening bersama.`);
    const n = Math.round(Number(jumlah));
    if (!(n > 0)) throw new Error('Jumlah pembayaran harus lebih dari 0.');
    const hutang = await hutangBersih(db, d.id, k.id);
    if (!(hutang > 0)) throw new Error(`${d.nama} tidak sedang berhutang ke ${k.nama}.`);
    if (n > hutang) throw new Error(`Pembayaran melebihi hutangnya (hutang ${d.nama} ke ${k.nama} Rp${hutang.toLocaleString('id-ID')}).`);
    const ket = `Bayar hutang antar perusahaan: ${d.nama} ke ${k.nama}${String(catatan || '').trim() ? ` · ${String(catatan).replace(/\s+/g, ' ').trim().slice(0, 100)}` : ''}`;
    return await kas.transfer(db, { tanggal, dari: a.id, ke: b.id, jumlah: n, keterangan: ket, untuk_dari: d.id, untuk_ke: k.id }, oleh, { pindahBagian: true });
  });
}

module.exports = { JENIS, kejadian, ikhtisar, hutangBersih, bayar };
