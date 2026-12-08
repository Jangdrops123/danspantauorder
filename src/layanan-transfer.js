// Transfer stok antar perusahaan. Dicatat sebagai JUAL BELI dengan harga tertentu (keputusan pemilik):
//   diminta  -> perusahaan penerima meminta barang (kode dan jumlah) dari perusahaan pengirim
//   dikirim  -> pengirim menyetujui, mengisi harga per barang, dan mengeluarkan barangnya: stok pengirim berkurang,
//               barang "dalam perjalanan"
//   diterima -> penerima menghitung dan menerima: stok penerima bertambah, dan harga transfer masuk hitungan HPP
//               rata-rata barangnya di perusahaan penerima. Selisih antara yang dikirim dan diterima dicatat.
//   batal    -> permintaan ditarik; kalau barangnya sudah dikirim, stok pengirim dikembalikan
// Nilai barang yang diterima = hutang penerima ke pengirim. Pelunasan dan pembukuannya dikerjakan di tahap Keuangan.
const { transaksi, kunciBaris, denganKunci } = require('./db');
const { sekarang, hariIni, tanggalSaring } = require('./waktu');
const stok = require('./layanan-stok');
const perusahaan = require('./layanan-perusahaan');
const { nomorBerikut } = require('./penomoran');

const STATUS = { diminta: 'Diminta', dikirim: 'Dalam perjalanan', diterima: 'Diterima', batal: 'Dibatalkan' };
const teks = require('./teks');
const namaP = async (db, id) => (await db.prepare('SELECT nama FROM perusahaan WHERE id = ?').get(id) || {}).nama || '';

async function ambilKepala(db, id) {
  const t = await db.prepare('SELECT * FROM transfer_stok WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!t) throw new Error('Transfer stok tidak ditemukan.');
  return t;
}

/** Barang (bukan bundle) yang stoknya ada di satu perusahaan: untuk memilih apa yang diminta. Tanpa HPP. */
async function stokPerusahaan(db, idPerusahaan) {
  return (await stok.daftarStok(db, { perusahaan: (await perusahaan.ambil(db, idPerusahaan)).id })).baris
    .filter((b) => b.aktif && b.jenis !== 'bundle' && b.stok > 0).map((b) => ({ kode: b.kode, nama: b.nama || b.kode, barcode: b.barcode || '', stok: b.stok, satuan: b.satuan || 'pcs' }));
}

async function detail(db, id, { lihatHpp = false } = {}) {
  const t = await ambilKepala(db, id);
  t.nama_status = STATUS[t.status] || t.status;
  t.dari = await namaP(db, t.dari_id); t.ke = await namaP(db, t.ke_id);
  t.items = await db.prepare(`SELECT i.id, i.kode, i.jumlah, i.dikirim, i.harga, i.diterima${lihatHpp ? ', i.hpp_pengirim' : ''},
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = i.barang_dari_id), 0) AS stok_pengirim
    FROM transfer_stok_item i WHERE i.transfer_id = ? ORDER BY i.id`).all(t.id);
  // Saat menyetujui, pengirim melihat HPP-nya sendiri sebagai usulan harga.
  if (lihatHpp && t.status === 'diminta') {
    for (const i of t.items) i.hpp_pengirim = (await stok.cariBarang(db, i.kode, t.dari_id) || {}).modal || 0;
  }
  t.total_diminta = t.items.reduce((s, i) => s + i.jumlah, 0);
  t.total_dikirim = t.items.reduce((s, i) => s + (i.dikirim || 0), 0);
  t.total_diterima = t.items.reduce((s, i) => s + (i.diterima || 0), 0);
  // Nilai transfer: selama di perjalanan dihitung dari yang dikirim; sesudah diterima dari yang benar-benar diterima.
  t.nilai = t.items.reduce((s, i) => s + (t.status === 'diterima' ? (i.diterima || 0) : (i.dikirim || 0)) * (i.harga || 0), 0);
  t.selisih = t.status === 'diterima' ? t.total_dikirim - t.total_diterima : 0;
  return t;
}

/** Daftar transfer yang melibatkan satu perusahaan (sebagai pengirim atau penerima); 0 = semua. */
async function daftar(db, { perusahaan: idP = 0, status = '', dari = '', sampai = '' } = {}) {
  const syarat = []; const nilai = [];
  const p = parseInt(idP, 10) || 0;
  if (p > 0) { syarat.push('(t.dari_id = ? OR t.ke_id = ?)'); nilai.push(p, p); }
  if (STATUS[status]) { syarat.push('t.status = ?'); nilai.push(status); }
  if (tanggalSaring(dari)) { syarat.push('t.tanggal >= ?'); nilai.push(tanggalSaring(dari)); }
  if (tanggalSaring(sampai)) { syarat.push('t.tanggal <= ?'); nilai.push(tanggalSaring(sampai)); }
  return (await db.prepare(`SELECT t.id, t.nomor, t.tanggal, t.status, t.dari_id, t.ke_id, t.catatan, t.diminta_oleh,
      (SELECT p.nama FROM perusahaan p WHERE p.id = t.dari_id) AS dari, (SELECT p.nama FROM perusahaan p WHERE p.id = t.ke_id) AS ke,
      (SELECT COUNT(*) FROM transfer_stok_item i WHERE i.transfer_id = t.id) AS jenis,
      (SELECT COALESCE(SUM(i.jumlah), 0) FROM transfer_stok_item i WHERE i.transfer_id = t.id) AS total_diminta,
      (SELECT COALESCE(SUM(i.dikirim), 0) FROM transfer_stok_item i WHERE i.transfer_id = t.id) AS total_dikirim,
      (SELECT COALESCE(SUM(i.diterima), 0) FROM transfer_stok_item i WHERE i.transfer_id = t.id) AS total_diterima,
      (SELECT COALESCE(SUM(CASE WHEN t.status = 'diterima' THEN i.diterima ELSE i.dikirim END * i.harga), 0) FROM transfer_stok_item i WHERE i.transfer_id = t.id) AS nilai
    FROM transfer_stok t ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''} ORDER BY (t.status IN ('diminta', 'dikirim')) DESC, t.id DESC LIMIT 5000`).all(...nilai))
    .map((t) => ({ ...t, nama_status: STATUS[t.status] || t.status }));
}

/** Nilai barang transfer yang sudah DITERIMA, per pasangan perusahaan: dasar hutang antar perusahaan. */
async function nilaiAntarPerusahaan(db) {
  return db.prepare(`SELECT t.dari_id, t.ke_id, (SELECT p.nama FROM perusahaan p WHERE p.id = t.dari_id) AS dari, (SELECT p.nama FROM perusahaan p WHERE p.id = t.ke_id) AS ke,
      COUNT(DISTINCT t.id) AS transfer, COALESCE(SUM(i.diterima * i.harga), 0) AS nilai
    FROM transfer_stok t JOIN transfer_stok_item i ON i.transfer_id = t.id WHERE t.status = 'diterima' GROUP BY t.dari_id, t.ke_id ORDER BY t.dari_id, t.ke_id`).all();
}

/** Perusahaan penerima meminta barang dari perusahaan pengirim. `items` = [{ kode, jumlah }]. */
async function minta(db, { dari_id, ke_id, items, catatan = '', tanggal }, oleh = '') {
  const dari = await perusahaan.ambil(db, dari_id); const ke = await perusahaan.ambil(db, ke_id);
  if (dari.id === ke.id) throw new Error('Perusahaan pengirim dan penerima tidak boleh sama.');
  if (!dari.aktif || !ke.aktif) throw new Error('Perusahaan yang dinonaktifkan tidak bisa dipakai.');
  const tgl = tanggal ? tanggalSaring(tanggal) : hariIni();
  if (!tgl) throw new Error('Tanggal tidak sah.');
  if (!Array.isArray(items) || !items.length) throw new Error('Isi minimal satu barang.');
  if (items.length > 300) throw new Error('Maksimal 300 baris barang dalam satu transfer.');
  const rapi = new Map();
  for (const it of items) {
    const kode = teks(it && it.kode, 80);
    if (!kode) continue;
    const b = await stok.cariBarang(db, kode, dari.id);
    if (!b) throw new Error(`"${kode}" tidak ada di daftar barang ${dari.nama}.`);
    if (b.jenis === 'bundle') throw new Error(`"${b.kode}" adalah bundle. Yang ditransfer barang isinya.`);
    const n = Number(it.jumlah);
    if (!Number.isInteger(n) || n < 1 || n > 100000) throw new Error(`Jumlah untuk "${b.kode}" harus angka bulat lebih dari 0.`);
    const lama = rapi.get(b.id) || { kode: b.kode, jumlah: 0 };
    rapi.set(b.id, { kode: b.kode, jumlah: lama.jumlah + n });
  }
  if (!rapi.size) throw new Error('Isi minimal satu barang.');
  const nomor = await nomorBerikut(db, 'transfer', tgl);
  return transaksi(db, async () => {
    const id = Number((await db.prepare(`INSERT INTO transfer_stok (nomor, tanggal, dari_id, ke_id, status, catatan, diminta_oleh, diminta_pada)
      VALUES (?, ?, ?, ?, 'diminta', ?, ?, ?)`).run(nomor, tgl, dari.id, ke.id, teks(catatan, 300), oleh, sekarang())).lastInsertRowid);
    const tambah = db.prepare('INSERT INTO transfer_stok_item (transfer_id, kode, barang_dari_id, jumlah) VALUES (?, ?, ?, ?)');
    for (const [idBarang, it] of rapi) await tambah.run(id, it.kode, idBarang, it.jumlah);
    return id;
  });
}

/**
 * Pengirim menyetujui dan mengeluarkan barang. `items` = [{ id, dikirim, harga }] (id = baris transfer).
 * `dikirim` boleh lebih kecil dari yang diminta (atau 0 kalau tidak ada). Harga per barang wajib untuk yang dikirim.
 */
async function kirim(db, id, { items } = {}, oleh = '') {
  return denganKunci(db, 'transfer_stok', id, async () => {
    const t = await ambilKepala(db, id);
    if (t.status !== 'diminta') throw new Error('Transfer ini sudah dikirim, diterima, atau dibatalkan.');
    const isian = new Map((Array.isArray(items) ? items : []).map((x) => [parseInt(x && x.id, 10) || 0, x]));
    return transaksi(db, async () => {
      const item = await db.prepare('SELECT * FROM transfer_stok_item WHERE transfer_id = ? ORDER BY id').all(t.id);
      await kunciBaris(db, 'barang', item.map((i) => i.barang_dari_id));
      const ubah = db.prepare('UPDATE transfer_stok_item SET dikirim = ?, harga = ?, hpp_pengirim = ? WHERE id = ?');
      let total = 0;
      for (const i of item) {
        const x = isian.get(i.id) || {};
        const n = x.dikirim === undefined || x.dikirim === null || x.dikirim === '' ? i.jumlah : Number(x.dikirim);
        if (!Number.isInteger(n) || n < 0 || n > i.jumlah) throw new Error(`Jumlah dikirim "${i.kode}" harus 0 sampai ${i.jumlah} (yang diminta).`);
        const b = await stok.ambilBarang(db, i.barang_dari_id);
        if (n > b.stok) throw new Error(`Stok ${i.kode} di ${await namaP(db, t.dari_id)} hanya ${b.stok}. Kurangi jumlah yang dikirim.`);
        let harga = null;
        if (n > 0) {
          harga = Math.round(Number(x.harga));
          if (!(harga > 0) || harga > 1e10) throw new Error(`Isi harga transfer untuk "${i.kode}".`);
          await stok.catatMutasi(db, b.id, -n, 'transfer_keluar', `${t.nomor} ke ${await namaP(db, t.ke_id)}`, oleh, b.modal || null);
        }
        await ubah.run(n, harga, n > 0 ? (b.modal || 0) : null, i.id);
        total += n;
      }
      if (!total) throw new Error('Tidak ada barang yang dikirim. Kalau permintaannya tidak bisa dipenuhi, batalkan saja.');
      await db.prepare("UPDATE transfer_stok SET status = 'dikirim', dikirim_oleh = ?, dikirim_pada = ? WHERE id = ?").run(oleh, sekarang(), t.id);
      return detail(db, t.id);
    });
  });
}

/** Master data barang penerima disamakan dengan pengirim kalau barangnya baru dibuat (nama, satuan, kategori, harga jual). */
async function barangPenerima(db, i, keId) {
  const lama = await stok.cariBarang(db, i.kode, keId);
  if (lama) return lama.id;
  const asal = await db.prepare('SELECT nama, satuan, kategori, harga_jual, stok_min FROM barang WHERE id = ?').get(i.barang_dari_id) || {};
  const idBaru = await stok.pastikanBarang(db, i.kode, keId);
  await db.prepare('UPDATE barang SET nama = ?, satuan = ?, kategori = ?, harga_jual = ? WHERE id = ?')
    .run(asal.nama || i.kode, asal.satuan || 'pcs', asal.kategori || null, asal.harga_jual || 0, idBaru);
  return idBaru;
}

/**
 * Penerima menghitung dan menerima barang. `items` = [{ id, diterima }]; kosong = diterima semua.
 * Stok penerima bertambah, dan harga transfer masuk hitungan HPP rata-rata di perusahaan penerima.
 */
async function terima(db, id, { items } = {}, oleh = '') {
  return denganKunci(db, 'transfer_stok', id, async () => {
    const t = await ambilKepala(db, id);
    if (t.status !== 'dikirim') throw new Error('Transfer ini belum dikirim, sudah diterima, atau dibatalkan.');
    const isian = new Map((Array.isArray(items) ? items : []).map((x) => [parseInt(x && x.id, 10) || 0, x]));
    return transaksi(db, async () => {
      // Barang penerima ditentukan (dibuat bila belum ada) dulu, lalu dikunci sekaligus sebelum stok / HPP-nya dibaca.
      const daftar = [];
      for (const i of await db.prepare('SELECT * FROM transfer_stok_item WHERE transfer_id = ? ORDER BY id').all(t.id)) {
        const x = isian.get(i.id) || {};
        const dikirim = i.dikirim || 0;
        const n = x.diterima === undefined || x.diterima === null || x.diterima === '' ? dikirim : Number(x.diterima);
        if (!Number.isInteger(n) || n < 0 || n > dikirim) throw new Error(`Jumlah diterima "${i.kode}" harus 0 sampai ${dikirim} (yang dikirim).`);
        daftar.push([i, n, n > 0 ? await barangPenerima(db, i, t.ke_id) : null]);
      }
      await kunciBaris(db, 'barang', daftar.map(([, , idKe]) => idKe).filter(Boolean));
      const ubah = db.prepare('UPDATE transfer_stok_item SET diterima = ?, barang_ke_id = ? WHERE id = ?');
      for (const [i, n, idKe] of daftar) {
        if (n > 0) {
          await stok.stokMasuk(db, idKe, { jumlah: n, catatan: `${t.nomor} dari ${await namaP(db, t.dari_id)}`, modal: i.harga }, oleh);
          // Di riwayat stok ditandai sebagai transfer, bukan barang masuk dari pemasok.
          await db.prepare("UPDATE mutasi_stok SET jenis = 'transfer_masuk' WHERE id = (SELECT MAX(id) FROM mutasi_stok WHERE barang_id = ?)").run(idKe);
        }
        await ubah.run(n, idKe, i.id);
      }
      await db.prepare("UPDATE transfer_stok SET status = 'diterima', diterima_oleh = ?, diterima_pada = ? WHERE id = ?").run(oleh, sekarang(), t.id);
      return detail(db, t.id);
    });
  });
}

/** Batalkan. Permintaan cukup ditandai batal; yang sudah dikirim (belum diterima) stok pengirimnya dikembalikan. */
async function batalkan(db, id, alasan = '', oleh = '') {
  return denganKunci(db, 'transfer_stok', id, async () => {
    const t = await ambilKepala(db, id);
    if (t.status === 'batal') throw new Error('Transfer ini sudah dibatalkan.');
    if (t.status === 'diterima') throw new Error('Transfer yang sudah diterima tidak bisa dibatalkan. Kirim balik barangnya dengan transfer baru.');
    const sebab = teks(alasan, 200);
    if (sebab.length < 3) throw new Error('Tulis alasan pembatalan.');
    return transaksi(db, async () => {
      if (t.status === 'dikirim') {
        for (const i of await db.prepare('SELECT barang_dari_id, dikirim FROM transfer_stok_item WHERE transfer_id = ?').all(t.id)) {
          if (i.dikirim > 0) await stok.catatMutasi(db, i.barang_dari_id, i.dikirim, 'batal_transfer', `${t.nomor} dibatalkan: ${sebab}`, oleh);
        }
      }
      await db.prepare("UPDATE transfer_stok SET status = 'batal', batal_oleh = ?, batal_pada = ?, batal_alasan = ? WHERE id = ?").run(oleh, sekarang(), sebab, t.id);
      return true;
    });
  });
}

/**
 * Hasil transfer stok bagi perusahaan PENGIRIM pada satu bulan ("YYYY-MM", menurut tanggal diterima):
 * laba = (harga transfer - HPP pengirim) x yang diterima; barang yang dikirim tetapi tidak sampai menjadi rugi pengirim.
 * `idPerusahaan` = 0 menjumlahkan semua perusahaan.
 */
async function hasilBulan(db, bulan, idPerusahaan = 0) {
  const p = parseInt(idPerusahaan, 10) || 0;
  const r = await db.prepare(`SELECT COALESCE(SUM(i.diterima), 0) AS pcs, COALESCE(SUM(i.diterima * i.harga), 0) AS nilai,
      COALESCE(SUM(i.diterima * (i.harga - COALESCE(i.hpp_pengirim, 0))), 0) AS laba,
      COALESCE(SUM(COALESCE(i.dikirim, 0) - COALESCE(i.diterima, 0)), 0) AS hilang,
      COALESCE(SUM((COALESCE(i.dikirim, 0) - COALESCE(i.diterima, 0)) * COALESCE(i.hpp_pengirim, 0)), 0) AS rugi
    FROM transfer_stok t JOIN transfer_stok_item i ON i.transfer_id = t.id
    WHERE t.status = 'diterima' AND t.diterima_pada ILIKE ? ESCAPE '' AND (? = 0 OR t.dari_id = ?)`).get(`${bulan}%`, p, p);
  return { pcs: r.pcs, nilai: Math.round(r.nilai), laba: Math.round(r.laba), hilang: r.hilang, rugi: Math.round(r.rugi) };
}

module.exports = { hasilBulan, STATUS, stokPerusahaan, daftar, detail, minta, kirim, terima, batalkan, nilaiAntarPerusahaan, ambilKepala };
