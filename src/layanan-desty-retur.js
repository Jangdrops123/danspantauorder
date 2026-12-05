// Retur dari Desty (BACA SAJA). Daftar retur pembeli di semua toko dibaca dari Desty, lalu ditautkan ke
// pesanannya di aplikasi. Aplikasi tidak menyetujui, menolak, atau mengubah retur apa pun di Desty.
//
// Tiga jenis retur:
//   barang -> pembeli mengirim balik barangnya; pesanan masuk daftar "menunggu barang datang"
//   tukar  -> diperlakukan sama dengan retur barang (barang lama ditunggu)
//   uang   -> uang kembali saja, tidak ada barang yang ditunggu; kalau pesanannya tidak pernah cair,
//             modal barangnya menjadi rugi (lihat layanan-keuangan.js dan layanan-buku.js)
const { transaksi, simpanPengaturan, nilaiPengaturan } = require('./db');
const { sekarang } = require('./waktu');
const klien = require('./desty-klien');
const { kanalDari, waktuDari } = require('./desty-terjemah');
const { segarkanStatus } = require('./layanan-order');
const { syaratLingkup } = require('./layanan-perusahaan');

const HARI_MS = 24 * 60 * 60 * 1000;
const RENTANG_HARI = 30; // retur berjalan lama, jadi dipantau lebih panjang daripada pesanan
const BATAS_HALAMAN = 20;
const JENIS = { return: 'barang', refund: 'uang', replacement: 'tukar' };
const NAMA_JENIS = { barang: 'Barang dikembalikan', uang: 'Uang kembali saja', tukar: 'Tukar barang' };
const NAMA_STATUS = { Pending: 'Menunggu', Processing: 'Diproses', InDispute: 'Sengketa', Completed: 'Selesai', Cancelled: 'Dibatalkan' };
const BERJALAN = ['Pending', 'Processing', 'InDispute'];
const MENDESAK_MS = 2 * HARI_MS; // batas menanggapi tinggal dua hari atau kurang

const teks = (v, maks = 200) => (v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, maks));
const angka = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
const msDari = (wib) => (wib ? Date.parse(`${wib.replace(' ', 'T')}+07:00`) : 0);

/** Satu baris daftar retur Desty -> bentuk yang disimpan. null kalau tidak punya nomor retur. */
function terjemahkanRetur(r) {
  const id = teks(r && r.returnOrderId, 80);
  if (!id) return null;
  const status = NAMA_STATUS[teks(r.status, 30)] ? teks(r.status, 30) : 'Processing';
  return {
    id_retur: id,
    no_retur: teks(r.returnOrderSn, 80),
    jenis: JENIS[teks(r.returnType, 30).toLowerCase()] || 'barang',
    status,
    id_pesanan: teks(r.orderId, 80),
    no_pesanan: teks(r.orderSn, 80),
    marketplace: kanalDari(r.platformName),
    alasan: teks(r.reason, 300),
    kurir: teks(r.courier, 60),
    resi_retur: teks(r.shipmentNo, 60).replace(/\s+/g, ''),
    nilai_refund: angka(r.refundAmount),
    batas_tindak: waktuDari(r.actionDeadline),
    batas_tutup: waktuDari(r.closeDeadline),
    selesai: status === 'Completed' ? (waktuDari(r.orderUpdateTime) || sekarang()) : '',
  };
}

const tandaDari = (t) => [t.status, t.jenis, t.resi_retur, t.batas_tindak, t.batas_tutup, t.nilai_refund, t.no_pesanan].join('|');

/** Barang yang diretur, dari rincian retur. */
function barangDari(d) {
  return (Array.isArray(d && d.itemList) ? d.itemList : []).slice(0, 50).map((b) => ({
    kode: teks(b.itemCode, 80), nama: teks(b.productName, 200), jumlah: Math.max(0, Math.round(angka(b.quantity))), refund: angka(b.refundAmount),
  })).filter((b) => b.kode || b.nama);
}

/**
 * Tautkan retur ke pesanannya. Pesanan yang belum ada di aplikasi dimasukkan ke antrean Sambungan Desty
 * supaya rinciannya ikut ditarik (paling banyak dua kali percobaan per retur).
 * @returns {number} retur yang masih menunggu pesanannya
 */
async function tautkan(db) {
  const cari = db.prepare('SELECT id FROM orders WHERE marketplace = ? AND no_pesanan = ?');
  const taut = db.prepare('UPDATE desty_retur SET order_id = ? WHERE id_retur = ?');
  const antre = db.prepare('INSERT INTO desty_antre (id_desty, diterima) VALUES (?, ?) ON CONFLICT(id_desty) DO NOTHING');
  const coba = db.prepare('UPDATE desty_retur SET coba_pesanan = coba_pesanan + 1 WHERE id_retur = ?');
  let menunggu = 0;
  for (const r of await db.prepare("SELECT id_retur, id_pesanan, no_pesanan, marketplace, coba_pesanan FROM desty_retur WHERE order_id IS NULL AND status <> 'Cancelled'").all()) {
    const o = r.no_pesanan ? await cari.get(r.marketplace, r.no_pesanan) : null;
    if (o) { await taut.run(o.id, r.id_retur); continue; }
    menunggu++;
    if (r.id_pesanan && r.coba_pesanan < 2) { await antre.run(r.id_pesanan, sekarang()); await coba.run(r.id_retur); }
  }
  // Pesanan yang sudah dihapus dari aplikasi: tautannya dilepas supaya bisa dicari ulang.
  await db.prepare('UPDATE desty_retur SET order_id = NULL WHERE order_id IS NOT NULL AND order_id NOT IN (SELECT id FROM orders)').run();
  return menunggu;
}

/** Samakan tanda retur di tiap pesanan dengan keadaan returnya di Desty. Mengembalikan jumlah pesanan yang berubah. */
async function terapkan(db) {
  const milik = db.prepare("SELECT jenis, status, selesai_pada FROM desty_retur WHERE order_id = ? AND status <> 'Cancelled'");
  const ubah = db.prepare('UPDATE orders SET retur_desty = ?, retur_tanpa_barang = ?, retur_tb_pada = ? WHERE id = ?');
  let berubah = 0;
  const daftar = await db.prepare(`SELECT id, retur_desty, retur_tanpa_barang, retur_tb_pada FROM orders
    WHERE retur_desty = 1 OR retur_tanpa_barang = 1 OR id IN (SELECT order_id FROM desty_retur WHERE order_id IS NOT NULL)
    ORDER BY id FOR UPDATE`).all(); // seluruh himpunan dikunci sekaligus (id menaik) sebelum loop; nilainya dibaca di bawah kunci

  for (const o of daftar) {
    const baris = await milik.all(o.id);
    const adaBarang = baris.some((b) => b.jenis !== 'uang');
    const hanyaUang = !adaBarang && baris.length > 0;
    const selesai = hanyaUang ? baris.filter((b) => b.status === 'Completed' && b.selesai_pada).map((b) => b.selesai_pada).sort().pop() || null : null;
    if (o.retur_desty === (adaBarang ? 1 : 0) && o.retur_tanpa_barang === (hanyaUang ? 1 : 0) && (o.retur_tb_pada || null) === selesai) continue;
    await ubah.run(adaBarang ? 1 : 0, hanyaUang ? 1 : 0, selesai, o.id);
    await segarkanStatus(db, o.id);
    berubah++;
  }
  return berubah;
}

/**
 * Satu giliran tarik retur. Dipanggil dari giliran tarik Sambungan Desty, sesudah pesanan.
 * Kegagalannya tidak boleh menggagalkan tarikan pesanan, jadi semua galat ditangkap di sini.
 */
async function tarikRetur(db, { ambil = fetch, kunci, kini = Date.now(), jedaMs = 1000, batasRincian = 60 } = {}) {
  const hasil = { mulai: sekarang(), dilihat: 0, baru: 0, diperbarui: 0, menungguPesanan: 0, pesananBerubah: 0, gagal: 0, tertunda: 0, selesai: true, pesan: '' };
  try {
    if (!kunci) throw new Error('Belum ada kunci akses Desty.');
    const lama = db.prepare('SELECT tanda, barang, selesai_pada FROM desty_retur WHERE id_retur = ?');
    const simpan = db.prepare(`INSERT INTO desty_retur (id_retur, no_retur, jenis, status, id_pesanan, no_pesanan, marketplace, alasan, kurir, resi_retur, nilai_refund,
        batas_tindak, batas_tutup, tanda, selesai_pada, dilihat, diubah) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id_retur) DO UPDATE SET no_retur = excluded.no_retur, jenis = excluded.jenis, status = excluded.status, id_pesanan = excluded.id_pesanan,
        no_pesanan = excluded.no_pesanan, marketplace = excluded.marketplace, alasan = excluded.alasan, kurir = excluded.kurir, resi_retur = excluded.resi_retur,
        nilai_refund = excluded.nilai_refund, batas_tindak = excluded.batas_tindak, batas_tutup = excluded.batas_tutup, tanda = excluded.tanda,
        selesai_pada = excluded.selesai_pada, diubah = excluded.diubah`);
    const perluRincian = [];
    let halaman = 1; let jumlahHalaman = 1;
    while (halaman <= jumlahHalaman && halaman <= BATAS_HALAMAN) {
      const hal = await klien.daftarRetur(ambil, kunci, { dari: kini - RENTANG_HARI * HARI_MS, sampai: kini, halaman });
      jumlahHalaman = hal.jumlahHalaman;
      for (const mentah of hal.baris) {
        const t = terjemahkanRetur(mentah);
        if (!t) continue;
        hasil.dilihat++;
        const dulu = await lama.get(t.id_retur);
        const tanda = tandaDari(t);
        if (!dulu || !dulu.barang) perluRincian.push(t.id_retur);
        if (dulu && dulu.tanda === tanda) continue;
        const kiniTeks = sekarang();
        // Tanggal selesai dicatat sekali saja, supaya rugi yang sudah masuk laporan tidak berpindah bulan.
        await simpan.run(t.id_retur, t.no_retur, t.jenis, t.status, t.id_pesanan, t.no_pesanan, t.marketplace, t.alasan, t.kurir, t.resi_retur, t.nilai_refund,
          t.batas_tindak, t.batas_tutup, tanda, t.selesai ? ((dulu && dulu.selesai_pada) || t.selesai) : null, kiniTeks, kiniTeks);
        if (dulu) hasil.diperbarui++; else hasil.baru++;
      }
      halaman++;
      if (halaman <= jumlahHalaman && jedaMs) await tidur(jedaMs);
    }

    // Rincian (barang yang diretur) dibatasi per giliran; sisanya giliran berikutnya.
    const isiBarang = db.prepare('UPDATE desty_retur SET barang = ? WHERE id_retur = ?');
    const kerja = perluRincian.slice(0, batasRincian);
    hasil.tertunda = perluRincian.length - kerja.length;
    for (const id of kerja) {
      if (jedaMs) await tidur(jedaMs);
      try {
        await isiBarang.run(JSON.stringify(barangDari(await klien.rincianRetur(ambil, kunci, id))), id);
      } catch (e) {
        if (e.batasLaju || e.kunciDitolak) { hasil.selesai = false; hasil.pesan = e.message; hasil.tertunda += kerja.length - kerja.indexOf(id); break; }
        hasil.gagal++;
        await isiBarang.run('[]', id); // tidak diulang-ulang; daftar barangnya mengikuti pesanan
      }
    }
  } catch (e) {
    hasil.selesai = false;
    hasil.pesan = e.message || 'Tarik retur dari Desty gagal.';
  }
  // Menautkan dan menerapkan tetap dijalankan walau tarikannya gagal: pesanan yang baru masuk bisa melengkapi retur lama.
  try {
    await transaksi(db, async () => { hasil.menungguPesanan = await tautkan(db); hasil.pesananBerubah = await terapkan(db); });
  } catch (e) { hasil.selesai = false; hasil.pesan = hasil.pesan || e.message; }
  hasil.akhir = sekarang();
  await simpanPengaturan(db, 'desty_retur_hasil', JSON.stringify(hasil));
  return hasil;
}

async function hasilTerakhir(db) {
  try { return JSON.parse(await nilaiPengaturan(db, 'desty_retur_hasil') || 'null'); } catch (e) { return null; }
}

const rapikan = (r, kini) => {
  let barang = [];
  try { barang = JSON.parse(r.barang || '[]'); } catch (e) { barang = []; }
  const sisa = r.batas_tindak ? msDari(r.batas_tindak) - kini : null;
  const jalan = BERJALAN.includes(r.status);
  return {
    id_retur: r.id_retur, no_retur: r.no_retur, order_id: r.order_id, jenis: r.jenis, nama_jenis: NAMA_JENIS[r.jenis], status: r.status, nama_status: NAMA_STATUS[r.status] || r.status,
    alasan: r.alasan, kurir: r.kurir, resi_retur: r.resi_retur, nilai_refund: r.nilai_refund, batas_tindak: r.batas_tindak, batas_tutup: r.batas_tutup, barang,
    sengketa: r.status === 'InDispute',
    mendesak: jalan && sisa !== null && sisa <= MENDESAK_MS,
    lewat: jalan && sisa !== null && sisa < 0,
  };
};

/** Retur Desty yang sudah tertaut ke pesanan dalam lingkup ini (yang dibatalkan tidak ikut), terbaru dulu. */
async function daftarRetur(db, { lingkup = 0, kini = Date.now() } = {}) {
  const S = syaratLingkup(lingkup, 'o.');
  return (await db.prepare(`SELECT r.* FROM desty_retur r JOIN orders o ON o.id = r.order_id
    WHERE r.status <> 'Cancelled'${S ? ` AND ${S}` : ''} ORDER BY r.dilihat DESC LIMIT 2000`).all()).map((r) => rapikan(r, kini));
}

/** Kalimat peringatan retur untuk Beranda dan menu Retur. Hanya retur yang masih berjalan dan barangnya belum dicatat datang. */
async function peringatan(db, { lingkup = 0, kini = Date.now() } = {}) {
  const aktif = (await daftarRetur(db, { lingkup, kini })).filter((r) => BERJALAN.includes(r.status));
  const sengketa = aktif.filter((r) => r.sengketa).length;
  const mendesak = aktif.filter((r) => r.mendesak && !r.lewat).length;
  const daftar = [];
  if (mendesak) daftar.push(`${mendesak} retur harus ditanggapi di marketplace dalam 2 hari ini, sebelum batas waktunya habis.`);
  if (sengketa) daftar.push(`${sengketa} retur sedang dalam sengketa dan perlu ditindaklanjuti di marketplace.`);
  return daftar;
}

module.exports = { tarikRetur, tautkan, terapkan, daftarRetur, peringatan, hasilTerakhir, terjemahkanRetur, barangDari, NAMA_JENIS, NAMA_STATUS, RENTANG_HARI };
