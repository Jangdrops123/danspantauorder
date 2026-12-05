const { transaksi, titikSimpan, kunciBaris, ambilPengaturan } = require('./db');
const { bacaStatusMp, hitungStatus } = require('./status');
const { sekarang, hariIni, hariLalu } = require('./waktu');
const { sinkronStokOrder } = require('./layanan-stok');
const { lokasiUntukSku, lokasiLainUntukSku } = require('./layanan-lokasi');
const { sqlLingkup, syaratLingkup } = require('./layanan-perusahaan');

/** Hitung ulang status satu order setelah ada perubahan apa pun. */
async function segarkanStatus(db, id) {
  const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o) return null;
  const status = hitungStatus(o);
  const returSejak = status === 'retur' ? (o.retur_sejak || sekarang()) : o.retur_sejak;
  await db.prepare('UPDATE orders SET status = ?, retur_sejak = ?, diubah = ? WHERE id = ?')
    .run(status, returSejak, sekarang(), id);
  // Setiap perubahan pesanan lewat sini, jadi di sini pula buku stok ikut disamakan.
  await sinkronStokOrder(db, o);
  return status;
}

/** Simpan hasil baca file orderan. Order lama diperbarui, order baru ditambahkan. */
async function simpanOrder(db, hasil, { oleh = '', namaFile = '', toko = null, catatUnggahan = true } = {}) {
  const tokoId = toko ? toko.id : null;
  const cari = db.prepare('SELECT id FROM orders WHERE marketplace = ? AND no_pesanan = ?');
  const tambah = db.prepare(`INSERT INTO orders
    (marketplace, no_pesanan, resi, status_mp, alasan_batal, pembeli, penerima, kurir, waktu_pesanan, total,
     mp_batal, mp_retur, mp_kirim, mp_belum_bayar, dibuat, diubah, toko_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const ubah = db.prepare(`UPDATE orders SET
    resi = CASE WHEN ? <> '' THEN ? ELSE resi END,
    status_mp = ?, alasan_batal = ?, pembeli = ?, penerima = ?, kurir = ?,
    waktu_pesanan = CASE WHEN ? <> '' THEN ? ELSE waktu_pesanan END,
    total = ?, mp_batal = ?, mp_retur = ?, mp_kirim = ?, mp_belum_bayar = ?,
    toko_id = COALESCE(?, toko_id)
    WHERE id = ?`);
  // Pesanan Booking: saat nomor pesanan aslinya keluar, catatan yang SAMA diberi nomor baru (bukan dibuat ganda).
  // Dikenali dari nomor lamanya (`ganti_dari`, dari Sambungan Desty) atau dari resi yang sama di toko yang sama.
  const cariBookingResi = db.prepare("SELECT id FROM orders WHERE marketplace = ? AND booking = 1 AND resi = ? AND resi <> '' AND (?::text IS NULL OR toko_id = ?) ORDER BY id LIMIT 1");
  const gantiNomor = db.prepare('UPDATE orders SET no_pesanan = ?, booking = ? WHERE id = ?');
  const tandaiBooking = db.prepare('UPDATE orders SET booking = ? WHERE id = ?');
  const hapusItem = db.prepare('DELETE FROM order_items WHERE order_id = ?');
  const tambahItem = db.prepare('INSERT INTO order_items (order_id, nama_produk, variasi, sku, jumlah, harga) VALUES (?, ?, ?, ?, ?, ?)');

  return transaksi(db, async () => {
    let baru = 0;
    let diperbarui = 0;
    const kini = sekarang();
    // Semua order lama di berkas (termasuk calon nomor lama / booking) dikunci sekaligus sebelum loop, id menaik.
    const calon = [];
    for (const o of hasil.orders) {
      calon.push(await cari.get(hasil.marketplace, o.no_pesanan));
      if (o.ganti_dari && o.ganti_dari !== o.no_pesanan) calon.push(await cari.get(hasil.marketplace, o.ganti_dari));
      if (!o.booking && o.resi) calon.push(await cariBookingResi.get(hasil.marketplace, o.resi, tokoId, tokoId));
    }
    await kunciBaris(db, 'orders', calon.filter(Boolean).map((x) => x.id));
    for (const o of hasil.orders) {
      const tanda = bacaStatusMp(o.status_mp, o.teks_retur, o.qty_retur);
      const total = o.items.reduce((s, it) => s + it.harga * it.jumlah, 0);
      const b = (x) => (x ? 1 : 0);
      let lama = await cari.get(hasil.marketplace, o.no_pesanan);
      if (!lama) {
        const dulu = (o.ganti_dari && o.ganti_dari !== o.no_pesanan ? await cari.get(hasil.marketplace, o.ganti_dari) : null)
          || (!o.booking && o.resi ? await cariBookingResi.get(hasil.marketplace, o.resi, tokoId, tokoId) : null);
        if (dulu) { await gantiNomor.run(o.no_pesanan, o.booking ? 1 : 0, dulu.id); lama = dulu; }
      }
      let id;
      if (!lama) {
        // Order baru; bila pengunggah lain baru saja menyisipkan nomor yang sama (UNIQUE), pakai order itu.
        const r = await titikSimpan(db, 'order_baru', async () => await tambah.run(hasil.marketplace, o.no_pesanan, o.resi, o.status_mp, o.alasan_batal, o.pembeli,
          o.penerima, o.kurir, o.waktu_pesanan, total, b(tanda.batal), b(tanda.retur), b(tanda.kirim), b(tanda.belumBayar), kini, kini, tokoId))
          .catch((e) => { if (e.code !== '23505') throw e; return null; });
        if (r) {
          id = Number(r.lastInsertRowid);
          if (o.booking) await tandaiBooking.run(1, id);
          baru++;
        } else {
          lama = await cari.get(hasil.marketplace, o.no_pesanan);
          await kunciBaris(db, 'orders', lama.id);
        }
      }
      if (lama) {
        id = lama.id;
        if (o.booking !== undefined) await tandaiBooking.run(o.booking ? 1 : 0, id);
        await ubah.run(o.resi, o.resi, o.status_mp, o.alasan_batal, o.pembeli, o.penerima, o.kurir,
          o.waktu_pesanan, o.waktu_pesanan, total, b(tanda.batal), b(tanda.retur), b(tanda.kirim), b(tanda.belumBayar), tokoId, id);
        await hapusItem.run(id);
        diperbarui++;
      }

      for (const it of o.items) await tambahItem.run(id, it.nama_produk, it.variasi, it.sku, it.jumlah, it.harga);
      await segarkanStatus(db, id);
    }
    // Tarikan otomatis (Sambungan Desty) tidak dicatat sebagai upload file supaya riwayat upload tidak penuh.
    if (catatUnggahan) await db.prepare('INSERT INTO unggahan (jenis, marketplace, nama_file, baris, baru, diperbarui, oleh, pada, toko) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('order', hasil.marketplace, namaFile, hasil.baris, baru, diperbarui, oleh, kini, toko ? toko.nama : null);
    return { marketplace: hasil.marketplace, toko: toko ? toko.nama : null, order: hasil.orders.length, baris: hasil.baris, baru, diperbarui };
  });
}

/** Syarat SQL untuk order yang disarankan diajukan ke marketplace. */
async function syaratPerluDiajukan(db) {
  const p = await ambilPengaturan(db);
  return {
    sql: `(o.klaim_status = '' AND (
      (o.status = 'dikirim' AND COALESCE(o.dikirim_pada, o.siap_pada, o.waktu_pesanan, o.dibuat) < ?)
      OR (o.status = 'retur' AND o.retur_diterima_pada IS NULL AND o.retur_tanpa_barang = 0 AND o.retur_sejak < ?)
    ))`,
    nilai: [hariLalu(p.batas_hari_cair), hariLalu(p.batas_hari_retur)],
    pengaturan: p,
  };
}

// Pesanan batal yang barangnya sudah telanjur diambil / dipacking tetapi belum di-scan sebagai
// paket sisa: barangnya masih di gudang dan harus ditarik supaya tidak ikut terkirim.
const SYARAT_TARIK = "(o.status = 'batal' AND o.ambil_pada IS NOT NULL AND o.batal_gudang_pada IS NULL)";

const KOLOM_RINGKAS = `o.id, o.marketplace, o.no_pesanan, o.resi, o.status, o.status_mp, o.pembeli, o.penerima, o.kurir,
  o.waktu_pesanan, o.total, o.ambil_pada, o.packing_pada, o.siap_pada, o.dikirim_pada, o.batal_gudang_pada, o.cair_pada, o.cair_jumlah, o.retur_sejak, o.retur_diterima_pada,
  o.retur_kondisi, o.klaim_status, o.booking, o.retur_tanpa_barang, o.toko_id, (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko,
  (SELECT string_agg(TRIM(COALESCE(i.nama_produk, '') || ' ' || COALESCE(i.variasi, '')) || ' x' || i.jumlah, ' | ' ORDER BY i.id)
     FROM order_items i WHERE i.order_id = o.id) AS barang`;

async function daftarOrder(db, { status = '', marketplace = '', toko = '', cari = '', khusus = '', halaman = 1, perHalaman = 50, lingkup = 0 } = {}) {
  const syarat = [];
  if (syaratLingkup(lingkup)) syarat.push(syaratLingkup(lingkup, 'o.'));
  const nilai = [];
  const perlu = await syaratPerluDiajukan(db);

  if (khusus === 'perlu_diajukan') { syarat.push(perlu.sql); nilai.push(...perlu.nilai); }
  else if (khusus === 'retur_menunggu') syarat.push("o.status = 'retur' AND o.retur_diterima_pada IS NULL AND o.retur_tanpa_barang = 0");
  // Uang kembali saja (dari Desty): tidak ada barang yang ditunggu gudang.
  else if (khusus === 'retur_uang') syarat.push('o.retur_tanpa_barang = 1 AND o.retur_diterima_pada IS NULL');
  else if (khusus === 'retur_diterima') syarat.push('o.retur_diterima_pada IS NOT NULL');
  else if (khusus === 'klaim') syarat.push("o.klaim_status <> ''");
  else if (khusus === 'tarik_paket') syarat.push(SYARAT_TARIK);
  else if (status) { syarat.push('o.status = ?'); nilai.push(status); }

  if (marketplace) { syarat.push('o.marketplace = ?'); nilai.push(marketplace); }
  if (toko === 'kosong') syarat.push('o.toko_id IS NULL');
  else if (parseInt(toko, 10)) { syarat.push('o.toko_id = ?'); nilai.push(parseInt(toko, 10)); }
  const kata = String(cari || '').trim();
  if (kata) {
    const pola = `%${kata.replace(/[%_]/g, '')}%`;
    syarat.push(`(o.no_pesanan ILIKE ? ESCAPE '' OR o.resi ILIKE ? ESCAPE '' OR o.pembeli ILIKE ? ESCAPE '' OR o.penerima ILIKE ? ESCAPE ''
      OR EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id AND (i.nama_produk ILIKE ? ESCAPE '' OR i.variasi ILIKE ? ESCAPE '' OR i.sku ILIKE ? ESCAPE '')))`);
    nilai.push(pola, pola, pola, pola, pola, pola, pola);
  }

  const di = syarat.length ? `WHERE ${syarat.join(' AND ')}` : '';
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM orders o ${di}`).get(...nilai)).n;
  const hal = Math.max(1, parseInt(halaman, 10) || 1);
  const urut = khusus === 'retur_diterima' ? 'o.retur_diterima_pada DESC' : 'COALESCE(o.waktu_pesanan, o.dibuat) DESC, o.id DESC';
  const baris = await db.prepare(`SELECT ${KOLOM_RINGKAS} FROM orders o ${di} ORDER BY ${urut} LIMIT ? OFFSET ?`)
    .all(...nilai, perHalaman, (hal - 1) * perHalaman);
  return { total, halaman: hal, perHalaman, baris };
}

async function detailOrder(db, id) {
  const order = await db.prepare(`SELECT o.*, (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko FROM orders o WHERE o.id = ?`).get(id);
  if (!order) return null;
  order.items = await db.prepare('SELECT nama_produk, variasi, sku, jumlah, harga FROM order_items WHERE order_id = ? ORDER BY id').all(id);
  // Rak tempat barangnya (kalau sudah diatur): rak utama, dan rak lain sebagai cadangan.
  const pemilik = await require('./layanan-perusahaan').milikPesanan(db, id); // rak mengikuti gudang perusahaan pemilik pesanan
  for (const it of order.items) { it.lokasi = await lokasiUntukSku(db, it.sku, pemilik); it.lokasi_lain = await lokasiLainUntukSku(db, it.sku, pemilik); }
  const perlu = await syaratPerluDiajukan(db);
  order.perlu_diajukan = !!await db.prepare(`SELECT 1 AS x FROM orders o WHERE o.id = ? AND ${perlu.sql}`).get(id, ...perlu.nilai);
  return order;
}

const KLAIM = ['', 'diajukan', 'diganti', 'ditolak'];

/** Catat tindak lanjut pengajuan ke marketplace (barang hilang / dana tidak cair). */
async function catatKlaim(db, id, status, catatan = '') {
  if (!KLAIM.includes(status)) throw new Error('Status pengajuan tidak dikenal.');
  const r = await db.prepare('UPDATE orders SET klaim_status = ?, klaim_catatan = ?, diubah = ? WHERE id = ?')
    .run(status, String(catatan || '').slice(0, 500), sekarang(), id);
  return r.changes > 0;
}

/** Jumlah pesanan per hari (menurut tanggal pesanan dibuat) untuk 7 hari terakhir, per marketplace. */
async function orderanHarian(db, hari = 7, lingkup = 0) {
  const daftar = [];
  for (let i = hari - 1; i >= 0; i--) daftar.push({ tanggal: hariLalu(i).slice(0, 10), shopee: 0, tiktok: 0 });
  const peta = new Map(daftar.map((d) => [d.tanggal, d]));
  const baris = await db.prepare(`SELECT substr(waktu_pesanan, 1, 10) AS tanggal, marketplace, COUNT(*) AS n
    FROM orders WHERE waktu_pesanan >= ?${sqlLingkup(lingkup)} GROUP BY tanggal, marketplace`).all(daftar[0].tanggal);
  for (const b of baris) {
    const d = peta.get(b.tanggal);
    if (d && (b.marketplace === 'shopee' || b.marketplace === 'tiktok')) d[b.marketplace] = b.n;
  }
  return daftar;
}

/** Angka ringkas pesanan. `lingkup` = perusahaan yang sedang dipilih (0 = semua). */
async function ringkasan(db, lingkup = 0) {
  const S = sqlLingkup(lingkup); // " AND toko_id IN (...)" atau kosong
  const status = { belum_bayar: 0, masuk: 0, ambil: 0, packing: 0, siap_kirim: 0, dikirim: 0, selesai: 0, retur: 0, batal: 0 };
  for (const r of await db.prepare(`SELECT status, COUNT(*) AS n FROM orders WHERE 1 = 1${S} GROUP BY status`).all()) status[r.status] = r.n;

  const perToko = await db.prepare(`SELECT o.marketplace, o.toko_id, (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko, COUNT(*) AS jumlah,
      SUM(CASE WHEN status = 'masuk' THEN 1 ELSE 0 END) AS masuk,
      SUM(CASE WHEN status = 'ambil' THEN 1 ELSE 0 END) AS ambil,
      SUM(CASE WHEN status = 'packing' THEN 1 ELSE 0 END) AS packing,
      SUM(CASE WHEN status = 'siap_kirim' THEN 1 ELSE 0 END) AS siap_kirim,
      SUM(CASE WHEN status = 'dikirim' THEN 1 ELSE 0 END) AS dikirim,
      SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) AS selesai,
      SUM(CASE WHEN status = 'retur' THEN 1 ELSE 0 END) AS retur
    FROM orders o WHERE 1 = 1${S} GROUP BY o.marketplace, o.toko_id ORDER BY o.marketplace, toko NULLS FIRST`).all();

  // Semua hitungan pesanan di bawah ini otomatis disaring menurut lingkup.
  const satu = async (sql, ...n) => await db.prepare(/ FROM orders/.test(sql) ? `${sql}${S}` : sql).get(...n);
  const perlu = await syaratPerluDiajukan(db);
  const hari = hariIni();

  return {
    total: Object.values(status).reduce((a, b) => a + b, 0),
    status,
    perToko,
    harian: await orderanHarian(db, 7, lingkup),
    returMenunggu: (await satu("SELECT COUNT(*) AS n FROM orders WHERE status = 'retur' AND retur_diterima_pada IS NULL AND retur_tanpa_barang = 0")).n,
    returUang: (await satu('SELECT COUNT(*) AS n FROM orders WHERE retur_tanpa_barang = 1 AND retur_diterima_pada IS NULL')).n,
    returBaik: (await satu("SELECT COUNT(*) AS n FROM orders WHERE retur_kondisi = 'baik'")).n,
    returRijek: (await satu("SELECT COUNT(*) AS n FROM orders WHERE retur_kondisi = 'rijek'")).n,
    perluDiajukan: (await satu(`SELECT COUNT(*) AS n FROM orders o WHERE ${perlu.sql}`, ...perlu.nilai)).n,
    sedangDiajukan: (await satu("SELECT COUNT(*) AS n FROM orders WHERE klaim_status = 'diajukan'")).n,
    perluTarikPaket: (await satu(`SELECT COUNT(*) AS n FROM orders o WHERE ${SYARAT_TARIK}`)).n,
    ambilHariIni: (await satu('SELECT COUNT(*) AS n FROM orders WHERE ambil_pada >= ?', `${hari} 00:00:00`)).n,
    packingHariIni: (await satu('SELECT COUNT(*) AS n FROM orders WHERE packing_pada >= ?', `${hari} 00:00:00`)).n,
    siapHariIni: (await satu('SELECT COUNT(*) AS n FROM orders WHERE siap_pada >= ?', `${hari} 00:00:00`)).n,
    nilaiBelumCair: (await satu("SELECT COALESCE(SUM(total), 0) AS n FROM orders WHERE status = 'dikirim'")).n,
    nilaiCair: (await satu("SELECT COALESCE(SUM(cair_jumlah), 0) AS n FROM orders WHERE status = 'selesai'")).n,
    unggahOrderTerakhir: await satu("SELECT pada, oleh, marketplace, toko FROM unggahan WHERE jenis = 'order' ORDER BY id DESC LIMIT 1") || null,
    unggahPencairanTerakhir: await satu("SELECT pada, oleh, marketplace FROM unggahan WHERE jenis = 'pencairan' ORDER BY id DESC LIMIT 1") || null,
    pengaturan: perlu.pengaturan,
  };
}

async function riwayatUnggahan(db, jenis, batas = 20) {
  return db.prepare('SELECT * FROM unggahan WHERE jenis = ? ORDER BY id DESC LIMIT ?').all(jenis, batas);
}

module.exports = { segarkanStatus, simpanOrder, daftarOrder, detailOrder, catatKlaim, ringkasan, riwayatUnggahan, KLAIM };
