// POS toko offline (Kasir).
//   Giliran jaga: kasir menghitung uang laci saat mulai dan saat selesai; selisihnya dicatat.
//   Penjualan  : harga bawaan dari master data (harga jual) dan BISA DIUBAH kasir per barang; harga aslinya tetap
//                dicatat supaya perubahan terlihat di Riwayat Penjualan. Stok gudang langsung berkurang (toko offline masih
//                satu gudang dengan marketplace): bundle mengurangi stok isinya, dan dus tiap barang ikut keluar.
//                Uang tunai masuk akun kas laci toko; transfer / QRIS masuk akun yang dipilih.
//   Pembatalan : hanya selama giliran jaganya masih buka, dengan persetujuan pengelola. Faktur aslinya tidak
//                dihapus; stok dan uangnya dikembalikan.
// HPP tiap penjualan dicatat saat itu juga (HPP rata-rata barang + dus), supaya laba tidak berubah belakangan.
const { transaksi, kunciBaris, denganKunci } = require('./db');
const { sekarang, hariIni, syaratTanggal } = require('./waktu');
const stok = require('./layanan-stok');
const kas = require('./layanan-kas');
const pelanggan = require('./layanan-pelanggan');
const { nomorBerikut } = require('./penomoran');
const { syaratLingkup } = require('./layanan-perusahaan');

const CARA = { tunai: 'Tunai', transfer: 'Transfer / QRIS' };
const teks = require('./teks');
const uang = (v) => Math.round(Number(v));

/** Toko offline yang bisa dipakai kasir, beserta akun kas lacinya. */
async function tokoOffline(db, lingkup = 0) {
  const n = parseInt(lingkup, 10) || 0;
  return (await db.prepare(`SELECT t.id, t.nama, t.akun_kas_id, t.perusahaan_id, (SELECT a.nama FROM kas_akun a WHERE a.id = t.akun_kas_id) AS akun_kas
    FROM toko t WHERE t.marketplace = 'offline' AND t.aktif = 1 ORDER BY t.nama`).all()).filter((t) => n === 0 || t.perusahaan_id === n);
}

/** Akun tujuan pembayaran transfer / QRIS (tanpa saldo: kasir tidak perlu tahu isi rekening). */
async function akunTransfer(db) {
  return (await kas.daftarAkun(db)).filter((a) => a.aktif && a.jenis !== 'kas').map((a) => ({ id: a.id, nama: a.nama, jenis: a.nama_jenis }));
}

/** Barang yang bisa dijual di kasir: aktif dan sudah punya harga jual. Tanpa HPP. */
async function daftarProduk(db, idPerusahaan = 0) {
  return (await stok.daftarStok(db, { perusahaan: idPerusahaan })).baris.filter((b) => b.aktif && b.harga_jual > 0).map((b) => ({
    id: b.id, kode: b.kode, nama: b.nama || b.kode, barcode: b.barcode || '', satuan: b.satuan || 'pcs', kategori: b.kategori || '',
    harga: b.harga_jual, stok: b.stok, dibutuhkan: b.dibutuhkan || 0, bundle: b.jenis === 'bundle', foto: b.foto || '',
  }));
}

async function ambilJaga(db, id) {
  const j = await db.prepare('SELECT j.*, (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko FROM pos_jaga j WHERE j.id = ?').get(parseInt(id, 10) || 0);
  if (!j) throw new Error('Giliran jaga tidak ditemukan.');
  return j;
}

/** Angka satu giliran jaga: jumlah dan nilai penjualan, tunai dan transfer, serta uang laci seharusnya. */
async function ringkasanJaga(db, jagaId) {
  const r = await db.prepare(`SELECT COUNT(*) AS transaksi, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(total_qty), 0) AS qty,
      COALESCE(SUM(CASE WHEN cara_bayar = 'tunai' THEN total ELSE 0 END), 0) AS tunai,
      COALESCE(SUM(CASE WHEN cara_bayar = 'transfer' THEN total ELSE 0 END), 0) AS transfer
    FROM pos_jual WHERE jaga_id = ? AND batal_pada IS NULL`).get(jagaId);
  const batal = (await db.prepare('SELECT COUNT(*) AS n FROM pos_jual WHERE jaga_id = ? AND batal_pada IS NOT NULL').get(jagaId)).n;
  // Dibatalkan dari Riwayat Penjualan sesudah laci dihitung: angka laci giliran itu tidak ikut berubah.
  const batalSetelahTutup = (await db.prepare('SELECT COUNT(*) AS n FROM pos_jual p JOIN pos_jaga g ON g.id = p.jaga_id WHERE p.jaga_id = ? AND p.batal_pada >= g.tutup_pada').get(jagaId)).n;
  const j = await db.prepare('SELECT uang_awal FROM pos_jaga WHERE id = ?').get(jagaId);
  return { ...r, batal, batal_setelah_tutup: batalSetelahTutup, uang_awal: j ? j.uang_awal : 0, uang_seharusnya: (j ? j.uang_awal : 0) + r.tunai };
}

/** Giliran jaga yang masih buka milik satu akun (atau null). */
async function jagaAktif(db, kasirId) {
  const j = await db.prepare('SELECT id FROM pos_jaga WHERE kasir_id = ? AND tutup_pada IS NULL ORDER BY id DESC LIMIT 1').get(kasirId);
  if (!j) return null;
  return { ...await ambilJaga(db, j.id), ringkas: await ringkasanJaga(db, j.id) };
}

async function mulaiJaga(db, { toko_id, uang_awal }, pengguna) {
  return denganKunci(db, 'pengguna', pengguna.id, async () => {
    if (await jagaAktif(db, pengguna.id)) throw new Error('Akun ini masih punya giliran jaga yang belum ditutup.');
    const t = (await tokoOffline(db, pengguna.lingkup || 0)).find((x) => x.id === (parseInt(toko_id, 10) || 0));
    if (!t) throw new Error('Pilih toko offline tempat berjaga. Toko offline didaftarkan di Admin > Toko Marketplace.');
    if (!t.akun_kas_id) throw new Error(`Toko "${t.nama}" belum punya akun kas laci. Atur dulu di Admin > Toko Marketplace (tombol akun kas), supaya uang tunai penjualan tercatat.`);
    const awal = uang(uang_awal === '' || uang_awal === undefined || uang_awal === null ? NaN : uang_awal);
    if (!Number.isFinite(awal) || awal < 0 || awal > 1e10) throw new Error('Isi uang di laci sekarang. Kalau kosong, isi 0.');
    return Number((await db.prepare('INSERT INTO pos_jaga (toko_id, kasir_id, kasir, buka_pada, uang_awal) VALUES (?, ?, ?, ?, ?)')
      .run(t.id, pengguna.id, pengguna.nama, sekarang(), awal)).lastInsertRowid);
  });
}

async function selesaiJaga(db, jagaId, { uang_hitung, catatan = '' }, pengguna) {
  return denganKunci(db, 'pos_jaga', jagaId, async () => {
    const j = await ambilJaga(db, jagaId);
    if (j.tutup_pada) throw new Error('Giliran jaga ini sudah ditutup.');
    if (j.kasir_id !== pengguna.id && pengguna.peran !== 'admin') throw new Error('Giliran jaga ini milik kasir lain.');
    const hitung = uang(uang_hitung === '' || uang_hitung === undefined || uang_hitung === null ? NaN : uang_hitung);
    if (!Number.isFinite(hitung) || hitung < 0 || hitung > 1e10) throw new Error('Hitung semua uang di laci, lalu isi jumlahnya.');
    const r = await ringkasanJaga(db, j.id);
    await db.prepare('UPDATE pos_jaga SET tutup_pada = ?, uang_hitung = ?, uang_seharusnya = ?, selisih = ?, catatan = ? WHERE id = ?')
      .run(sekarang(), hitung, r.uang_seharusnya, hitung - r.uang_seharusnya, teks(catatan, 200), j.id);
    return { ...await ambilJaga(db, j.id), ringkas: r };
  });
}

async function detailJual(db, id, { denganHpp = false } = {}) {
  const j = await db.prepare(`SELECT j.*, (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko, (SELECT t.perusahaan_id FROM toko t WHERE t.id = j.toko_id) AS perusahaan_id,
      (SELECT a.nama FROM kas_akun a WHERE a.id = j.akun_id) AS akun FROM pos_jual j WHERE j.id = ?`).get(parseInt(id, 10) || 0);
  if (!j) throw new Error('Penjualan tidak ditemukan.');
  j.nama_cara = CARA[j.cara_bayar] || j.cara_bayar;
  j.items = await db.prepare(`SELECT kode, nama, satuan, jumlah, harga, harga_master${denganHpp ? ', hpp' : ''} FROM pos_jual_item WHERE jual_id = ? ORDER BY id`).all(j.id);
  if (!denganHpp) delete j.hpp;
  return j;
}

/**
 * Simpan satu penjualan. `items` = [{ barang_id, jumlah, harga }]. `harga` boleh dikosongkan (memakai harga jual di
 * master data) atau diisi kasir (harga diubah); harga asli tetap dicatat di tiap baris.
 * Mengembalikan fakturnya, ditambah `peringatan` = kode barang yang stoknya menjadi minus (tetap boleh dijual,
 * karena barangnya nyata ada di depan pembeli; stoknya perlu dihitung ulang).
 */
async function jual(db, jagaId, isian, pengguna) {
  const jaga = await ambilJaga(db, jagaId);
  if (jaga.tutup_pada) throw new Error('Giliran jaga sudah ditutup. Mulai jaga lagi untuk menjual.');
  if (jaga.kasir_id !== pengguna.id) throw new Error('Giliran jaga ini milik kasir lain.');
  const toko = await db.prepare('SELECT id, nama, akun_kas_id, perusahaan_id FROM toko WHERE id = ?').get(jaga.toko_id);
  if (!Array.isArray(isian.items) || !isian.items.length) throw new Error('Daftar belanja masih kosong.');
  if (isian.items.length > 200) throw new Error('Maksimal 200 baris barang dalam satu penjualan.');
  if (!CARA[isian.cara_bayar]) throw new Error('Pilih cara bayar: tunai atau transfer.');

  // Barang yang sama ditulis dua kali digabung.
  const pesan = new Map(); // idBarang -> { jumlah, harga (kalau diisi kasir) }
  for (const it of isian.items) {
    const idBarang = parseInt(it && it.barang_id, 10) || 0;
    const n = Number(it && it.jumlah);
    if (!Number.isInteger(n) || n < 1 || n > 10000) throw new Error('Jumlah tiap barang harus angka bulat, minimal 1.');
    const lama = pesan.get(idBarang) || { jumlah: 0, harga: undefined };
    let harga = lama.harga;
    if (it.harga !== undefined && it.harga !== null && it.harga !== '') {
      harga = uang(it.harga);
      if (!Number.isFinite(harga) || harga < 1 || harga > 1e10) throw new Error('Harga tiap barang harus angka lebih dari 0.');
    }
    pesan.set(idBarang, { jumlah: lama.jumlah + n, harga });
  }
  const baris = [];
  for (const [idBarang, p] of pesan) {
    const b = await db.prepare('SELECT id, kode, nama, satuan, harga_jual, aktif, perusahaan_id FROM barang WHERE id = ?').get(idBarang);
    if (b && toko.perusahaan_id && b.perusahaan_id !== toko.perusahaan_id) throw new Error('Ada barang milik perusahaan lain di daftar belanja. Muat ulang layar kasir.');
    if (!b || !b.aktif) throw new Error('Ada barang yang sudah tidak dijual. Muat ulang layar kasir.');
    if (!(b.harga_jual > 0)) throw new Error(`Harga jual "${b.kode}" belum diisi di Stok Barang.`);
    baris.push({ ...b, jumlah: p.jumlah, harga: p.harga === undefined ? b.harga_jual : p.harga });
  }
  const total = baris.reduce((s, b) => s + b.harga * b.jumlah, 0);
  const totalQty = baris.reduce((s, b) => s + b.jumlah, 0);

  let dibayar = total; let akunId;
  if (isian.cara_bayar === 'tunai') {
    dibayar = isian.dibayar === undefined || isian.dibayar === null || isian.dibayar === '' ? total : uang(isian.dibayar);
    if (!Number.isFinite(dibayar) || dibayar < total) throw new Error('Uang dari pembeli kurang dari total belanja.');
    if (dibayar > total + 1e9) throw new Error('Uang dari pembeli tidak masuk akal. Periksa lagi angkanya.');
    akunId = toko.akun_kas_id;
    if (!akunId) throw new Error('Toko ini belum punya akun kas laci. Hubungi admin.');
  } else {
    const a = (await akunTransfer(db)).find((x) => x.id === (parseInt(isian.akun_id, 10) || 0));
    if (!a) throw new Error('Pilih rekening tujuan transfer / QRIS.');
    akunId = a.id;
  }

  const plg = await pelanggan.untukJual(db, isian.pelanggan_id);
  return transaksi(db, async () => {
    // Giliran jaga dikunci lebih dulu (urutan: dokumen lalu barang) dan dibaca ulang: penutupan jaga bersamaan menunggu.
    await kunciBaris(db, 'pos_jaga', jaga.id);
    if ((await ambilJaga(db, jaga.id)).tutup_pada) throw new Error('Giliran jaga sudah ditutup. Mulai jaga lagi untuk menjual.');
    // Barang fisik (bundle diurai) dan dusnya dikunci sekaligus sebelum HPP dibaca dan sebelum nomor diambil.
    const urai = [];
    for (const b of baris) {
      const fisik = new Map([...await stok.uraiBarang(db, b.id)].map(([idFisik, n]) => [idFisik, n * b.jumlah]));
      urai.push([b, fisik, await stok.kemasanUntuk(db, fisik)]);
    }
    await kunciBaris(db, 'barang', urai.flatMap(([, fisik, dus]) => [...fisik.keys(), ...dus.keys()]));
    const tanggal = hariIni();
    const nomor = await nomorBerikut(db, 'kasir', tanggal);
    const idJual = Number((await db.prepare(`INSERT INTO pos_jual (nomor, jaga_id, toko_id, waktu, kasir, pelanggan, pelanggan_id, catatan, total, total_qty, hpp, cara_bayar, akun_id, dibayar, kembali)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`).run(nomor, jaga.id, toko.id, sekarang(), pengguna.nama, plg ? plg.nama : teks(isian.pelanggan, 80), plg ? plg.id : null, teks(isian.catatan, 200),
      total, totalQty, isian.cara_bayar, akunId, dibayar, dibayar - total)).lastInsertRowid);

    const tambahItem = db.prepare('INSERT INTO pos_jual_item (jual_id, barang_id, kode, nama, satuan, jumlah, harga, harga_master, hpp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const keluar = new Map(); // barang fisik + dus yang keluar dari stok
    let hppTotal = 0;
    for (const [b, fisik, dus] of urai) {
      let hpp = 0;
      for (const [idBarang, n] of [...fisik, ...dus]) {
        hpp += ((await stok.ambilBarang(db, idBarang)).modal || 0) * n;
        keluar.set(idBarang, (keluar.get(idBarang) || 0) + n);
      }
      await tambahItem.run(idJual, b.id, b.kode, b.nama || b.kode, b.satuan || 'pcs', b.jumlah, b.harga, b.harga_jual, Math.round(hpp));
      hppTotal += hpp;
    }
    const catatKeluar = db.prepare('INSERT INTO pos_keluar (jual_id, barang_id, jumlah) VALUES (?, ?, ?)');
    const peringatan = [];
    for (const [idBarang, n] of keluar) {
      await stok.catatMutasi(db, idBarang, -n, 'pos', `${nomor} · ${toko.nama}`, pengguna.nama);
      await catatKeluar.run(idJual, idBarang, n);
      const sisa = await stok.ambilBarang(db, idBarang);
      if (sisa.stok < 0) peringatan.push(sisa.kode);
    }
    await db.prepare('UPDATE pos_jual SET hpp = ? WHERE id = ?').run(Math.round(hppTotal), idJual);
    await kas.catat(db, { tanggal, akun_id: akunId, arah: 'masuk', jumlah: total, kategori: 'penjualan', keterangan: `Kasir ${nomor} · ${toko.nama}` }, pengguna.nama, { sumber: 'pos', ref_id: idJual, untuk: toko.perusahaan_id || undefined });
    return { ...await detailJual(db, idJual), peringatan };
  });
}

/**
 * Batalkan satu penjualan (faktur tetap ada, bertanda batal): stok dan uangnya dikembalikan.
 * `bolehTertutup` (Riwayat Penjualan): giliran jaganya boleh sudah ditutup; uangnya dihapus di tanggal penjualan.
 */
async function batalJual(db, id, { alasan = '' }, oleh = '', { bolehTertutup = false } = {}) {
  const awal = await detailJual(db, id); // id jaga dibaca dulu tanpa kunci (tidak berubah)
  return transaksi(db, async () => {
    await kunciBaris(db, 'pos_jaga', awal.jaga_id); // urut abjad: pos_jaga lalu pos_jual
    await kunciBaris(db, 'pos_jual', awal.id);
    const j = await detailJual(db, id);
    if (j.batal_pada) throw new Error('Penjualan ini sudah dibatalkan.');
    if (!bolehTertutup && (await ambilJaga(db, j.jaga_id)).tutup_pada) throw new Error('Giliran jaganya sudah ditutup, jadi penjualan ini tidak bisa dibatalkan dari kasir. Catat pengembaliannya lewat admin.');
    const sebab = teks(alasan, 200);
    if (sebab.length < 3) throw new Error('Tulis alasan pembatalan.');
    for (const k of await db.prepare('SELECT barang_id, jumlah FROM pos_keluar WHERE jual_id = ?').all(j.id)) {
      await stok.catatMutasi(db, k.barang_id, k.jumlah, 'batal_pos', `${j.nomor} dibatalkan: ${sebab}`, oleh);
    }
    await kas.hapusDariSumber(db, 'pos', j.id);
    await db.prepare('UPDATE pos_jual SET batal_pada = ?, batal_oleh = ?, batal_alasan = ? WHERE id = ?').run(sekarang(), oleh, sebab, j.id);
    return detailJual(db, j.id);
  });
}

/** Ubah pelanggan dan catatan satu penjualan (Riwayat Penjualan). Uang, stok, dan barangnya tidak berubah. */
async function ubahJual(db, id, { pelanggan_id, pelanggan: nama = '', catatan = '' } = {}) {
  const plg = await pelanggan.untukJual(db, pelanggan_id);
  return transaksi(db, async () => {
    await kunciBaris(db, 'pos_jual', parseInt(id, 10) || 0);
    const j = await detailJual(db, id);
    if (j.batal_pada) throw new Error('Penjualan ini sudah dibatalkan, jadi tidak bisa diubah.');
    await db.prepare('UPDATE pos_jual SET pelanggan = ?, pelanggan_id = ?, catatan = ? WHERE id = ?')
      .run(plg ? plg.nama : teks(nama, 80), plg ? plg.id : null, teks(catatan, 200), j.id);
    return detailJual(db, j.id);
  });
}

/** Daftar penjualan, terbaru dulu. */
/** Syarat WHERE penjualan (lingkup, giliran, toko, tanggal, kata cari); dipakai daftar dan ringkasannya supaya selalu sama. */
function saringanJual({ jaga_id, dari = '', sampai = '', toko = '', cari = '', lingkup = 0 } = {}) {
  const syarat = []; const nilai = [];
  if (syaratLingkup(lingkup)) syarat.push(syaratLingkup(lingkup, 'j.'));
  if (parseInt(jaga_id, 10)) { syarat.push('j.jaga_id = ?'); nilai.push(parseInt(jaga_id, 10)); }
  if (parseInt(toko, 10)) { syarat.push('j.toko_id = ?'); nilai.push(parseInt(toko, 10)); }
  syaratTanggal('substr(j.waktu, 1, 10)', dari, sampai, syarat, nilai);
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) {
    syarat.push('(j.nomor ILIKE ? ESCAPE \'\' OR j.pelanggan ILIKE ? ESCAPE \'\' OR j.kasir ILIKE ? ESCAPE \'\' OR j.catatan ILIKE ? ESCAPE \'\' OR EXISTS (SELECT 1 FROM pos_jual_item i WHERE i.jual_id = j.id AND (i.kode ILIKE ? ESCAPE \'\' OR i.nama ILIKE ? ESCAPE \'\')))');
    nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`, `%${kata}%`, `%${kata}%`, `%${kata}%`);
  }
  return { di: syarat.length ? `WHERE ${syarat.join(' AND ')}` : '', nilai };
}

async function daftarJual(db, { denganHpp = false, batas = 500, halaman, perHalaman = 50, ...saring } = {}) {
  const { di, nilai } = saringanJual(saring);
  const baris = (await db.prepare(`SELECT j.id, j.nomor, j.waktu, j.kasir, j.pelanggan, j.catatan, j.total, j.total_qty, j.cara_bayar, j.dibayar, j.kembali, j.batal_pada, j.batal_oleh, j.batal_alasan,
      ${denganHpp ? 'j.hpp,' : ''} (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko, (SELECT a.nama FROM kas_akun a WHERE a.id = j.akun_id) AS akun,
      (SELECT string_agg(i.kode || ' x' || i.jumlah, ', ' ORDER BY i.id) FROM pos_jual_item i WHERE i.jual_id = j.id) AS barang,
      (SELECT COUNT(*) FROM pos_jual_item i WHERE i.jual_id = j.id AND i.harga_master IS NOT NULL AND i.harga <> i.harga_master) AS harga_diubah,
      (SELECT COALESCE(SUM((i.harga - i.harga_master) * i.jumlah), 0) FROM pos_jual_item i WHERE i.jual_id = j.id AND i.harga_master IS NOT NULL) AS selisih_harga
    FROM pos_jual j ${di} ORDER BY j.id DESC LIMIT ? OFFSET ?`).all(...nilai, halaman ? perHalaman : batas, halaman ? (halaman - 1) * perHalaman : 0))
    .map((j) => ({ ...j, nama_cara: CARA[j.cara_bayar] || j.cara_bayar }));
  if (!halaman) return baris;
  // Dibagi halaman (Riwayat Penjualan): satu halaman + jumlah seluruh baris saringan.
  return { baris, total: (await db.prepare(`SELECT COUNT(*) AS n FROM pos_jual j ${di}`).get(...nilai)).n, halaman, perHalaman };
}

/** Angka ringkasan SEMUA penjualan yang cocok dengan saringan (bukan hanya satu halaman). Yang dibatalkan hanya dihitung jumlahnya. */
async function ringkasJual(db, { denganHpp = false, ...saring } = {}) {
  const { di, nilai } = saringanJual(saring);
  const sah = 'j.batal_pada IS NULL';
  const r = await db.prepare(`SELECT COUNT(*) FILTER (WHERE ${sah}) AS transaksi, COUNT(*) FILTER (WHERE NOT ${sah}) AS batal,
      COALESCE(SUM(j.total) FILTER (WHERE ${sah}), 0) AS nilai, COALESCE(SUM(j.total_qty) FILTER (WHERE ${sah}), 0) AS qty,
      COALESCE(SUM(j.total) FILTER (WHERE ${sah} AND j.cara_bayar = 'tunai'), 0) AS tunai,
      COALESCE(SUM(j.total) FILTER (WHERE ${sah} AND j.cara_bayar = 'transfer'), 0) AS transfer,
      COALESCE(SUM(j.hpp) FILTER (WHERE ${sah}), 0) AS hpp,
      COUNT(*) FILTER (WHERE ${sah} AND d.n > 0) AS "hargaDiubah", COALESCE(SUM(d.selisih) FILTER (WHERE ${sah}), 0) AS "selisihHarga"
    FROM pos_jual j LEFT JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE i.harga <> i.harga_master) AS n, COALESCE(SUM((i.harga - i.harga_master) * i.jumlah), 0) AS selisih
      FROM pos_jual_item i WHERE i.jual_id = j.id AND i.harga_master IS NOT NULL) d ON true ${di}`).get(...nilai);
  if (!denganHpp) delete r.hpp;
  return r;
}

/** Daftar giliran jaga (Riwayat Penjualan), terbaru dulu, dengan angkanya masing-masing. */
async function daftarJaga(db, { dari = '', sampai = '', lingkup = 0 } = {}) {
  const syarat = []; const nilai = [];
  if (syaratLingkup(lingkup)) syarat.push(syaratLingkup(lingkup, 'j.'));
  syaratTanggal('substr(j.buka_pada, 1, 10)', dari, sampai, syarat, nilai);
  const daftar = (await db.prepare(`SELECT j.*, (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko FROM pos_jaga j
    ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''} ORDER BY j.id DESC LIMIT 300`).all(...nilai));
  const hasil = [];
  for (const j of daftar) hasil.push({ ...j, ringkas: await ringkasanJaga(db, j.id) });
  return hasil;
}

/** Penjualan kasir satu bulan ("YYYY-MM") per toko, untuk Laba Penjualan. Yang dibatalkan tidak ikut. */
async function penjualanBulan(db, bulan, tokoId = 0, lingkup = 0) {
  return db.prepare(`SELECT j.toko_id, (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko, COUNT(*) AS transaksi,
      COALESCE(SUM(j.total), 0) AS nilai, COALESCE(SUM(j.hpp), 0) AS hpp
    FROM pos_jual j WHERE j.batal_pada IS NULL AND j.waktu ILIKE ? ESCAPE '' ${tokoId ? 'AND j.toko_id = ?' : ''}${syaratLingkup(lingkup) ? ` AND ${syaratLingkup(lingkup, 'j.')}` : ''} GROUP BY j.toko_id ORDER BY j.toko_id`).all(`${bulan}%`, ...(tokoId ? [tokoId] : []));
}

/** Nilai HPP penjualan kasir per hari dan toko, untuk jurnal Buku Besar. */
async function hppHarian(db) {
  return db.prepare(`SELECT substr(j.waktu, 1, 10) AS tanggal, (SELECT t.nama FROM toko t WHERE t.id = j.toko_id) AS toko,
      (SELECT t.perusahaan_id FROM toko t WHERE t.id = j.toko_id) AS perusahaan_id, COUNT(*) AS n, COALESCE(SUM(j.hpp), 0) AS hpp
    FROM pos_jual j WHERE j.batal_pada IS NULL GROUP BY tanggal, j.toko_id ORDER BY tanggal, j.toko_id`).all();
}

module.exports = {
  CARA, tokoOffline, akunTransfer, daftarProduk, jagaAktif, ambilJaga, ringkasanJaga, mulaiJaga, selesaiJaga,
  jual, batalJual, ubahJual, detailJual, daftarJual, ringkasJual, daftarJaga, penjualanBulan, hppHarian,
};
