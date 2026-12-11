// Stok gudang. Satu "barang" = satu jenis barang fisik, dikenali lewat kode SKU,
// misalnya "Aulet Cream 40". Stok tidak disimpan sebagai satu angka, melainkan dihitung
// dari buku mutasi (setiap masuk / keluar dicatat), supaya asal-usul tiap angka bisa dilacak.
const { sekarang, syaratTanggal } = require('./waktu');
const perusahaan = require('./layanan-perusahaan');
const { transaksi, kunciBaris } = require('./db');

/**
 * Kunci baris barang `ids` (stok / HPP-nya akan dibaca lalu dipakai), lalu jalankan `kerja`.
 * Di dalam transaksi: kunci ikut transaksi itu (sudah dikunci di awal alur = tidak menunggu lagi).
 * Di luar transaksi: `kerja` dibungkus transaksi baru.
 */
async function denganKunciBarang(db, ids, kerja) {
  if (!db._als.getStore()) return transaksi(db, async () => await denganKunciBarang(db, ids, kerja));
  await kunciBaris(db, 'barang', ids);
  return kerja();
}

/**
 * SKU pesanan bisa berisi beberapa barang yang digabung dengan tanda "+",
 * misalnya "Aulet Cream 40 + Bellina Black 40" (beli 1 gratis 1) = dua barang.
 */
function pecahSku(sku) {
  return String(sku || '').split('+').map((k) => k.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/** Barang berkode ini milik satu perusahaan (dibuat kalau belum ada). Tanpa `idPerusahaan`: perusahaan pertama. */
async function pastikanBarang(db, kode, idPerusahaan) {
  const p = idPerusahaan || await perusahaan.utama(db);
  const ada = await db.prepare('SELECT id, dihapus_pada FROM barang WHERE kode = ? AND perusahaan_id IS NOT DISTINCT FROM ?').get(kode, p);
  if (ada && ada.dihapus_pada) throw new Error(`Barang "${kode}" sudah dihapus. Daftarkan ulang lewat Stok Barang kalau masih dipakai.`);
  if (ada) return ada.id;
  const r = await db.prepare('INSERT INTO barang (kode, nama, dibuat, perusahaan_id) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').run(kode, kode, sekarang(), p);
  if (r.changes) return Number(r.lastInsertRowid);
  // Transaksi lain baru saja membuat barang yang sama (UNIQUE kode + perusahaan): pakai barang itu.
  return (await db.prepare('SELECT id FROM barang WHERE kode = ? AND perusahaan_id IS NOT DISTINCT FROM ?').get(kode, p)).id;
}

/** Cari barang lewat kodenya di satu perusahaan (tanpa membuatnya). Barang yang sudah dihapus (lunak) dianggap tidak ada. */
async function cariBarang(db, kode, idPerusahaan) {
  return await db.prepare('SELECT * FROM barang WHERE kode = ? AND perusahaan_id IS NOT DISTINCT FROM ? AND dihapus_pada IS NULL').get(String(kode || '').replace(/\s+/g, ' ').trim(), idPerusahaan || await perusahaan.utama(db)) || null;
}

/** cariBarang untuk banyak pasangan [perusahaan, kode] dengan satu query. Mengembalikan fungsi async (p, kode) -> baris|null. */
async function cariBarangBanyak(db, pasangan) {
  const unik = new Map(pasangan.map(([p, kode]) => [`${p}|${kode.toLowerCase()}`, [p, kode]]));
  const ada = new Map();
  if (unik.size) {
    const v = [...unik.values()];
    for (const b of await db.prepare('SELECT b.* FROM barang b JOIN unnest(?::bigint[], ?::citext[]) AS u(p, kode) ON b.perusahaan_id = u.p AND b.kode = u.kode WHERE b.dihapus_pada IS NULL')
      .all(v.map(([p]) => p), v.map(([, kode]) => kode))) ada.set(`${b.perusahaan_id}|${b.kode.toLowerCase()}`, b);
  }
  const sisa = new Map();
  return async (p, kode) => {
    const k = `${p}|${kode.toLowerCase()}`;
    if (ada.has(k)) return ada.get(k);
    // tidak ketemu (SKU belum terdaftar, spasi ganda, atau huruf yang lower() PostgreSQL bedakan dari JS): cari satu per satu
    if (!sisa.has(k)) sisa.set(k, await cariBarang(db, kode, p));
    return sisa.get(k);
  };
}

/** Satu kode jual diurai menjadi barang fisiknya: bundle menjadi isinya, barang biasa tetap dirinya. Map id -> jumlah per 1 kode. */
async function uraiBarang(db, idBarang) {
  const b = await db.prepare('SELECT jenis FROM barang WHERE id = ?').get(idBarang);
  if (b && b.jenis === 'bundle') {
    const isi = await db.prepare('SELECT barang_id, jumlah FROM bundle_isi WHERE bundle_id = ?').all(idBarang);
    if (isi.length) return new Map(isi.map((i) => [i.barang_id, i.jumlah]));
  }
  return new Map([[idBarang, 1]]);
}

/**
 * Barang FISIK apa saja (dan berapa) yang dibutuhkan satu pesanan: Map id barang -> jumlah. Bundle sudah diurai; dus tidak termasuk.
 * Pesanan yang barangnya sudah keluar memakai catatan saat keluar (kebutuhan_pesanan), bukan aturan SKU sekarang,
 * kecuali `hidup` = true.
 */
async function kebutuhanOrder(db, orderId, { hidup = false } = {}) {
  return (await kebutuhanBanyak(db, [Number(orderId)], { hidup })).get(Number(orderId)); // id bisa datang sebagai teks dari rute
}

/**
 * kebutuhanOrder untuk banyak pesanan sekaligus: Map id pesanan -> Map id barang -> jumlah. Isinya sama dengan
 * memanggil kebutuhanOrder satu per satu, tetapi jumlah query tidak bertambah per pesanan (PostgreSQL: tiap query
 * satu perjalanan jaringan). Barang dan isi bundle yang sama hanya dicari sekali.
 */
async function kebutuhanBanyak(db, orderIds, { hidup = false } = {}) {
  const hasil = new Map(orderIds.map((id) => [id, new Map()]));
  if (!orderIds.length) return hasil;
  let sisa = orderIds;
  if (!hidup) {
    const adaPotret = new Set();
    for (const r of await db.prepare('SELECT order_id, barang_id, jumlah FROM kebutuhan_pesanan WHERE order_id = ANY(?::bigint[])').all(orderIds)) {
      hasil.get(r.order_id).set(r.barang_id, r.jumlah);
      adaPotret.add(r.order_id);
    }
    sisa = orderIds.filter((id) => !adaPotret.has(id));
  }
  if (!sisa.length) return hasil;
  // barangnya diambil dari stok perusahaan pemilik pesanan (sama dengan perusahaan.milikPesanan)
  const utama = await perusahaan.utama(db);
  const pemilik = new Map((await db.prepare('SELECT o.id, t.perusahaan_id AS p FROM orders o LEFT JOIN toko t ON t.id = o.toko_id WHERE o.id = ANY(?::bigint[])').all(sisa)).map((r) => [r.id, r.p || utama]));
  const uraian = new Map();
  const item = await db.prepare('SELECT order_id, sku, jumlah FROM order_items WHERE order_id = ANY(?::bigint[]) ORDER BY order_id, id').all(sisa);
  const cari = await cariBarangBanyak(db, item.flatMap((it) => pecahSku(it.sku).map((kode) => [pemilik.get(it.order_id) || utama, kode])));
  for (const it of item) {
    const p = pemilik.get(it.order_id) || utama;
    const butuh = hasil.get(it.order_id);
    for (const kode of pecahSku(it.sku)) {
      // SKU yang belum didaftarkan Admin tidak dibuat otomatis (scan Ambil Barang menolak pesanan seperti ini).
      const baris = await cari(p, kode);
      if (!baris || baris.dihapus_pada) continue;
      if (!uraian.has(baris.id)) uraian.set(baris.id, baris.jenis === 'bundle' ? await uraiBarang(db, baris.id) : new Map([[baris.id, 1]]));
      for (const [idFisik, n] of uraian.get(baris.id)) butuh.set(idFisik, (butuh.get(idFisik) || 0) + it.jumlah * n);
    }
  }
  return hasil;
}

/** Tanda isi pesanan (SKU dan jumlahnya). Kalau isi pesanan berubah, tandanya berubah dan catatan barangnya dibuat ulang. */
async function tandaIsi(db, orderId) {
  return JSON.stringify((await db.prepare('SELECT sku, jumlah FROM order_items WHERE order_id = ? ORDER BY id').all(orderId)).map((i) => [String(i.sku || '').replace(/\s+/g, ' ').trim().toLowerCase(), i.jumlah]));
}

/**
 * Barang fisik satu pesanan untuk buku stok. Saat barangnya diambil, daftarnya dicatat (kebutuhan_pesanan) dan
 * dipakai terus. Selama belum diambil, atau kalau isi pesanannya berubah, dihitung dari aturan SKU yang berlaku.
 */
async function barangPesanan(db, orderId, sudahKeluar) {
  const o = await db.prepare('SELECT barang_tanda FROM orders WHERE id = ?').get(orderId);
  if (!o) return new Map();
  if (!sudahKeluar) {
    if (o.barang_tanda !== null) {
      await db.prepare('DELETE FROM kebutuhan_pesanan WHERE order_id = ?').run(orderId);
      await db.prepare('UPDATE orders SET barang_tanda = NULL WHERE id = ?').run(orderId);
    }
    return kebutuhanOrder(db, orderId, { hidup: true });
  }
  const tanda = await tandaIsi(db, orderId);
  if (o.barang_tanda !== tanda) {
    const hidup = await kebutuhanOrder(db, orderId, { hidup: true });
    await db.prepare('DELETE FROM kebutuhan_pesanan WHERE order_id = ?').run(orderId);
    const tambah = db.prepare('INSERT INTO kebutuhan_pesanan (order_id, barang_id, jumlah) VALUES (?, ?, ?)');
    for (const [idBarang, n] of hidup) await tambah.run(orderId, idBarang, n);
    await db.prepare('UPDATE orders SET barang_tanda = ? WHERE id = ?').run(tanda, orderId);
    return hidup;
  }
  return kebutuhanOrder(db, orderId);
}

/** Dus / kemasan untuk sekumpulan barang menurut pengaturan SEKARANG: Map id dus -> jumlah (satu dus per barang). */
async function kemasanUntuk(db, butuh) {
  const dus = new Map();
  if (!butuh.size) return dus;
  const kemasan = new Map((await db.prepare('SELECT id, kemasan_id FROM barang WHERE id = ANY(?::bigint[])').all([...butuh.keys()])).map((b) => [b.id, b.kemasan_id]));
  for (const [idBarang, n] of butuh) {
    const k = kemasan.get(idBarang);
    if (k) dus.set(k, (dus.get(k) || 0) + n);
  }
  return dus;
}

/**
 * Dus yang dipakai satu pesanan. Dicatat sekali saat barangnya diambil (lalu tidak berubah lagi walaupun
 * dus barangnya diganti). Kalau pengambilan dibatalkan, catatannya dihapus dan dibuat lagi saat diambil ulang.
 */
async function kemasanPesanan(db, orderId, sudahKeluar, butuh) {
  const o = await db.prepare('SELECT kemasan_dicatat FROM orders WHERE id = ?').get(orderId);
  if (!o) return new Map();
  if (!sudahKeluar) {
    if (o.kemasan_dicatat) {
      await db.prepare('DELETE FROM kemasan_pesanan WHERE order_id = ?').run(orderId);
      await db.prepare('UPDATE orders SET kemasan_dicatat = 0 WHERE id = ?').run(orderId);
    }
    return new Map();
  }
  if (!o.kemasan_dicatat) {
    const tambah = db.prepare('INSERT INTO kemasan_pesanan (order_id, barang_id, jumlah) VALUES (?, ?, ?) ON CONFLICT (order_id, barang_id) DO UPDATE SET jumlah = excluded.jumlah');
    for (const [idDus, n] of await kemasanUntuk(db, butuh)) await tambah.run(orderId, idDus, n);
    await db.prepare('UPDATE orders SET kemasan_dicatat = 1 WHERE id = ?').run(orderId);
  }
  return new Map((await db.prepare('SELECT barang_id, jumlah FROM kemasan_pesanan WHERE order_id = ?').all(orderId)).map((r) => [r.barang_id, r.jumlah]));
}

/**
 * Samakan buku stok dengan keadaan satu pesanan. Aman dipanggil berulang-ulang:
 * hanya selisihnya yang dicatat.
 *   - barang KELUAR saat resi di-scan di tab "Ambil Barang"; DUS-nya ikut keluar
 *   - barang KEMBALI saat paket sisa di-scan (cancel) atau retur diterima dengan kondisi BAIK
 *   - dus hanya kembali untuk paket sisa (paketnya belum pernah dikirim). Dus pesanan RETUR tidak kembali
 *     ke stok, baik barangnya baik maupun rijek, karena tidak bisa dipakai lagi (menjadi biaya).
 */
async function sinkronStokOrder(db, o) {
  const keluar = o.ambil_pada ? 1 : 0;
  const butuh = await barangPesanan(db, o.id, !!keluar);
  const kembali = (o.batal_gudang_pada || o.retur_kondisi === 'baik') ? 1 : 0;
  const dus = await kemasanPesanan(db, o.id, !!keluar, butuh);
  const dusKembali = o.batal_gudang_pada ? 1 : 0;

  const tercatat = new Map(); // "idBarang|slot" -> jumlah yang sudah ada di buku
  for (const r of await db.prepare('SELECT barang_id, slot, SUM(jumlah) AS n FROM mutasi_stok WHERE order_id = ? GROUP BY barang_id, slot ORDER BY barang_id, slot NULLS FIRST').all(o.id)) {
    tercatat.set(`${r.barang_id}|${r.slot}`, r.n);
  }
  if (!keluar && !kembali && tercatat.size === 0) return;

  const semuaBarang = new Set([...butuh.keys(), ...dus.keys(), ...[...tercatat.keys()].map((k) => Number(k.split('|')[0]))]);
  const tambah = db.prepare('INSERT INTO mutasi_stok (barang_id, jumlah, jenis, slot, order_id, catatan, oleh, pada) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const catatan = o.resi || o.no_pesanan;
  // urut id naik: tiap INSERT mengambil KEY SHARE pada barang, harus searah dengan penguncian FOR UPDATE di alur lain
  for (const idBarang of [...semuaBarang].sort((a, b) => a - b)) {
    const jumlah = butuh.get(idBarang) || 0;
    const jumlahDus = dus.get(idBarang) || 0; // barang ini dipakai sebagai dus pesanan ini
    const rencana = { keluar: -(jumlah + jumlahDus) * keluar, kembali: jumlah * kembali + jumlahDus * dusKembali };
    for (const slot of ['keluar', 'kembali']) {
      const selisih = rencana[slot] - (tercatat.get(`${idBarang}|${slot}`) || 0);
      if (!selisih) continue;
      let jenis;
      if (slot === 'keluar') jenis = selisih < 0 ? 'keluar' : 'batal_keluar';
      else if (selisih < 0) jenis = 'batal_kembali';
      else jenis = o.retur_kondisi === 'baik' ? 'retur_baik' : 'paket_sisa';
      await tambah.run(idBarang, selisih, jenis, slot, o.id, catatan, '', sekarang());
    }
  }
}

/** SKU di pesanan ini yang belum terdaftar sebagai barang (atau sudah dihapus). SKU gabungan "A+B" diperiksa per bagian. */
async function skuBelumTerdaftar(db, orderId) {
  const p = await perusahaan.milikPesanan(db, orderId);
  const belum = new Set();
  for (const it of await db.prepare('SELECT sku FROM order_items WHERE order_id = ?').all(orderId)) {
    for (const kode of pecahSku(it.sku)) {
      const b = await cariBarang(db, kode, p);
      if (!b || b.dihapus_pada) belum.add(kode);
    }
  }
  return [...belum];
}

/**
 * Daftar tunggu Admin: SKU yang belum terdaftar, dari pesanan yang belum diambil (status masuk) dan dari tarik produk Desty.
 * `idP` = 0: semua perusahaan. [{ sku, perusahaan_id, sumber: pesanan|desty|keduanya, jumlah_pesanan, ada_data_desty }]
 */
async function daftarTunggu(db, idP = 0) {
  const lingkup = parseInt(idP, 10) || 0;
  const peta = new Map();
  let cari;
  const tambah = async (sku, p, dariPesanan) => {
    const b = await cari(p, sku);
    if (b && !b.dihapus_pada) return;
    const kunci = `${p}|${sku.toLowerCase()}`;
    if (!peta.has(kunci)) peta.set(kunci, { sku, perusahaan_id: p, jumlah_pesanan: 0, pesanan: false, ada_data_desty: false });
    const t = peta.get(kunci);
    if (dariPesanan) { t.pesanan = true; t.jumlah_pesanan++; } else t.ada_data_desty = true;
  };
  const utama = await perusahaan.utama(db);
  const dariPesanan = (await db.prepare(`SELECT i.sku, COALESCE(t.perusahaan_id, ?) AS p FROM order_items i JOIN orders o ON o.id = i.order_id
    LEFT JOIN toko t ON t.id = o.toko_id WHERE o.status = 'masuk' AND i.sku IS NOT NULL AND i.sku <> ''`).all(utama)).filter((r) => !lingkup || r.p === lingkup);
  const dariDesty = await db.prepare('SELECT sku, perusahaan_id AS p FROM sku_tunggu WHERE (? = 0 OR perusahaan_id = ?)').all(lingkup, lingkup);
  cari = await cariBarangBanyak(db, [...dariPesanan.flatMap((r) => pecahSku(r.sku).map((kode) => [r.p, kode])), ...dariDesty.map((r) => [r.p, r.sku])]);
  for (const r of dariPesanan) for (const kode of pecahSku(r.sku)) await tambah(kode, r.p, true);
  for (const r of dariDesty) await tambah(r.sku, r.p, false);
  return [...peta.values()].map(({ pesanan, ...t }) => ({ ...t, sumber: pesanan && t.ada_data_desty ? 'keduanya' : pesanan ? 'pesanan' : 'desty' }))
    .sort((a, b) => b.jumlah_pesanan - a.jumlah_pesanan || a.sku.localeCompare(b.sku));
}

/** Daftar barang dan stoknya. `perusahaan` = 0 menampilkan barang semua perusahaan (tiap barisnya tetap milik satu perusahaan). */
async function daftarStok(db, { cari = '', denganModal = false, perusahaan: idP = 0 } = {}) {
  // Berapa yang dibutuhkan orderan masuk yang barangnya belum diambil.
  const dibutuhkan = new Map();
  const masuk = (await db.prepare("SELECT id FROM orders WHERE status = 'masuk'").all()).map((o) => o.id);
  for (const butuh of (await kebutuhanBanyak(db, masuk)).values()) {
    for (const [idBarang, n] of butuh) dibutuhkan.set(idBarang, (dibutuhkan.get(idBarang) || 0) + n);
  }
  // satu dus per barang, jadi dus dari total kebutuhan = jumlah dus tiap pesanan
  for (const [idDus, n] of await kemasanUntuk(db, new Map(dibutuhkan))) dibutuhkan.set(idDus, (dibutuhkan.get(idDus) || 0) + n);
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  const lingkup = parseInt(idP, 10) || 0;
  const baris = await db.prepare(`SELECT b.id, b.kode, b.nama, b.modal, b.harga_beli_terakhir, b.foto, b.stok_min, b.aktif,
      b.perusahaan_id, (SELECT p.nama FROM perusahaan p WHERE p.id = b.perusahaan_id) AS perusahaan,
      b.barcode, b.jenis, b.satuan, b.kategori, b.harga_jual, (SELECT k.kode FROM barang k WHERE k.id = b.kemasan_id) AS kemasan,
      (SELECT l.kode FROM lokasi l WHERE l.id = b.lokasi_id) AS lokasi,
      (SELECT string_agg((l2.kode)::text, ', ' ORDER BY l2.kode) FROM barang_lokasi_lain x JOIN lokasi l2 ON l2.id = x.lokasi_id WHERE x.barang_id = b.id) AS lokasi_lain,
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = b.id), 0) AS stok
    FROM barang b WHERE b.dihapus_pada IS NULL AND (? = '' OR b.kode ILIKE ? ESCAPE '' OR b.nama ILIKE ? ESCAPE '' OR b.barcode ILIKE ? ESCAPE '' OR b.kategori ILIKE ? ESCAPE '') AND (? = 0 OR b.perusahaan_id = ?)
    ORDER BY b.aktif DESC, b.kode, b.perusahaan_id NULLS FIRST`).all(kata, `%${kata}%`, `%${kata}%`, `%${kata}%`, `%${kata}%`, lingkup, lingkup);
  // Bundle tidak punya stok sendiri: yang ditampilkan adalah berapa bundle yang bisa dibuat dari stok isinya,
  // dan HPP-nya jumlah HPP isinya. Nilai stok bundle tidak dijumlahkan lagi (sudah terhitung di isinya).
  // Isi semua bundle yang tampil, sekaligus dalam satu kueri (bukan satu kueri per bundle, bukan stok semua barang).
  const isiPer = new Map();
  for (const i of await db.prepare(`SELECT i.bundle_id, i.barang_id, i.jumlah, COALESCE(b.kode, '?') AS kode, COALESCE(b.modal, 0) AS modal,
      COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = i.barang_id), 0) AS stok
    FROM bundle_isi i LEFT JOIN barang b ON b.id = i.barang_id WHERE i.bundle_id = ANY(?::bigint[]) ORDER BY i.bundle_id, i.urut`)
    .all(baris.filter((b) => b.jenis === 'bundle').map((b) => b.id))) {
    if (!isiPer.has(i.bundle_id)) isiPer.set(i.bundle_id, []);
    isiPer.get(i.bundle_id).push(i);
  }
  let nilai = 0;
  for (const b of baris) {
    if (b.jenis === 'bundle') {
      const isi = isiPer.get(b.id) || [];
      b.isi = isi.map((i) => ({ kode: i.kode, jumlah: i.jumlah }));
      b.stok = isi.length ? Math.max(0, Math.min(...isi.map((i) => Math.floor(i.stok / i.jumlah)))) : 0;
      b.modal = isi.reduce((s, i) => s + (i.modal || 0) * i.jumlah, 0);
      b.harga_beli_terakhir = null;
    }
    b.dibutuhkan = dibutuhkan.get(b.id) || 0;
    b.kurang = b.aktif && b.stok < b.dibutuhkan ? b.dibutuhkan - b.stok : 0;
    b.menipis = !!(b.aktif && b.stok <= b.stok_min && b.stok_min > 0);
    if (b.stok > 0 && b.jenis !== 'bundle') nilai += b.stok * b.modal;
    if (!denganModal) { delete b.modal; delete b.harga_beli_terakhir; }
  }
  const aktif = baris.filter((b) => b.aktif);
  return {
    baris,
    ringkas: {
      jenis: aktif.length,
      totalStok: aktif.filter((b) => b.jenis !== 'bundle').reduce((s, b) => s + Math.max(0, b.stok), 0),
      minus: aktif.filter((b) => b.stok < 0).length,
      kurang: aktif.filter((b) => b.kurang > 0).length,
      menipis: aktif.filter((b) => b.menipis).length,
      nilaiStok: denganModal ? nilai : undefined,
      tanpaModal: denganModal ? aktif.filter((b) => !b.modal).length : undefined,
      kategori: [...new Set(baris.map((b) => b.kategori).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      menunggu: (await daftarTunggu(db, lingkup)).length,
    },
  };
}

async function ambilBarang(db, id) {
  const b = await db.prepare(`SELECT b.*, COALESCE((SELECT SUM(m.jumlah) FROM mutasi_stok m WHERE m.barang_id = b.id), 0) AS stok
    FROM barang b WHERE b.id = ?`).get(id);
  if (!b) throw new Error('Barang tidak ditemukan.');
  return b;
}

const bulat = (v, nama) => {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new Error(`${nama} harus angka bulat.`);
  return n;
};

// Pesanan yang barangnya belum keluar dari gudang: masih ikut harga modal yang berlaku.
const STATUS_BELUM_KELUAR = ['belum_bayar', 'masuk', 'batal'];

/**
 * Kunci modal lama di semua pesanan yang barangnya sudah keluar, sebelum modal barang diganti.
 * Pesanan yang sudah pernah dikunci tidak disentuh lagi. Mengembalikan jumlah pesanan yang dikunci.
 */
async function kunciModalLama(db, b) {
  const tanda = STATUS_BELUM_KELUAR.map(() => '?').join(',');
  // Hanya pesanan perusahaan pemilik barang ini (perusahaan lain punya barang dan HPP-nya sendiri).
  const cariSku = db.prepare(`SELECT o.id, i.sku FROM orders o JOIN order_items i ON i.order_id = o.id
    WHERE i.sku ILIKE ? ESCAPE '' AND o.status NOT IN (${tanda}) AND ${perusahaan.syaratLingkup(b.perusahaan_id || await perusahaan.utama(db), 'o.')}`);
  const tambah = db.prepare('INSERT INTO modal_pesanan (order_id, barang_id, modal, pada) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING');
  const kini = sekarang();
  let n = 0;
  // Pesanan yang memuat barang ini langsung, atau memuat bundle yang berisi barang ini.
  const kodeJual = [b.kode, ...(await db.prepare('SELECT x.kode FROM bundle_isi i JOIN barang x ON x.id = i.bundle_id WHERE i.barang_id = ?').all(b.id)).map((x) => x.kode)];
  for (const kodeMentah of kodeJual) {
    const kode = kodeMentah.toLowerCase();
    for (const c of await cariSku.all(`%${kodeMentah.replace(/[%_]/g, '')}%`, ...STATUS_BELUM_KELUAR)) {
      if (!pecahSku(c.sku).some((k) => k.toLowerCase() === kode)) continue;
      n += Number((await tambah.run(c.id, b.id, b.modal, kini)).changes);
    }
  }
  // Pesanan yang catatan barang keluarnya memuat barang ini (misalnya lewat bundle yang isinya sudah berubah).
  for (const c of await db.prepare(`SELECT k.order_id AS id FROM kebutuhan_pesanan k JOIN orders o ON o.id = k.order_id
    WHERE k.barang_id = ? AND o.status NOT IN (${tanda})`).all(b.id, ...STATUS_BELUM_KELUAR)) {
    n += Number((await tambah.run(c.id, b.id, b.modal, kini)).changes);
  }
  // Pesanan yang memakai barang ini sebagai dus.
  for (const c of await db.prepare(`SELECT k.order_id AS id FROM kemasan_pesanan k JOIN orders o ON o.id = k.order_id
    WHERE k.barang_id = ? AND o.status NOT IN (${tanda})`).all(b.id, ...STATUS_BELUM_KELUAR)) {
    n += Number((await tambah.run(c.id, b.id, b.modal, kini)).changes);
  }
  return n;
}

/**
 * Ubah data barang. Kalau modal diganti, pesanan lama tetap memakai modal lama (dikunci),
 * kecuali `koreksi` = true (membetulkan salah ketik: pesanan yang belum dikunci ikut harga baru).
 */
async function ubahBarang(db, id, { nama, modal, stok_min, aktif, koreksi }) {
  return denganKunciBarang(db, id, async () => {
    const b = await ambilBarang(db, id);
    const m = modal === undefined || modal === '' ? b.modal : Number(modal);
    const min = stok_min === undefined || stok_min === '' ? b.stok_min : bulat(stok_min, 'Stok minimum');
    if (!(m >= 0) || min < 0) throw new Error('Modal dan stok minimum tidak boleh minus.');
    if (b.modal > 0 && Math.round(m) !== b.modal && !koreksi) await kunciModalLama(db, b);
    await db.prepare('UPDATE barang SET nama = ?, modal = ?, stok_min = ?, aktif = ? WHERE id = ?')
      .run(String(nama ?? b.nama).trim().slice(0, 120) || b.kode, Math.round(m), min, aktif === undefined ? b.aktif : (aktif ? 1 : 0), id);
  });
}

async function catatMutasi(db, id, jumlah, jenis, catatan, oleh, modal = null) {
  await db.prepare('INSERT INTO mutasi_stok (barang_id, jumlah, jenis, slot, order_id, catatan, oleh, pada, modal) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?)')
    .run(id, jumlah, jenis, String(catatan || '').slice(0, 200), oleh || '', sekarang(), modal);
}

/**
 * HPP rata-rata tertimbang sesudah barang datang: nilai stok lama ditambah nilai barang yang datang,
 * dibagi jumlah seluruhnya. Stok lama yang kosong, minus, atau belum punya modal tidak ikut dihitung,
 * jadi HPP-nya langsung harga beli yang baru.
 *   contoh: stok 100 @ Rp50.000, datang 100 @ Rp60.000  ->  Rp55.000
 */
function rataRata(stokLama, modalLama, jumlah, harga) {
  const s = Math.max(0, Number(stokLama) || 0);
  const m = Number(modalLama) || 0;
  if (!(s > 0) || !(m > 0)) return Math.round(harga);
  return Math.round((s * m + jumlah * harga) / (s + jumlah));
}

/**
 * Barang datang (produksi / beli): stok bertambah. Kalau `modal` (harga beli per pcs) diisi,
 * harga itu dicatat di riwayat dan HPP barang dihitung ulang sebagai RATA-RATA stok lama dan barang
 * yang baru datang (bukan diganti harga baru); pesanan yang sudah keluar tetap memakai HPP lama.
 */
async function stokMasuk(db, id, { jumlah, catatan = '', modal }, oleh = '') {
  return denganKunciBarang(db, id, async () => {
    if ((await ambilBarang(db, id)).jenis === 'bundle') throw new Error('Bundle tidak punya stok sendiri. Tambahkan stok barang isinya.');
    const n = bulat(jumlah, 'Jumlah');
    if (n <= 0 || n > 100000) throw new Error('Jumlah masuk harus lebih dari 0.');
    let harga = null;
    if (modal !== undefined && modal !== null && modal !== '') {
      harga = Math.round(Number(modal));
      if (!(harga > 0)) throw new Error('Harga beli harus lebih dari 0, atau kosongkan.');
      const b = await ambilBarang(db, id);
      await ubahBarang(db, id, { modal: rataRata(b.stok, b.modal, n, harga) });
      await db.prepare('UPDATE barang SET harga_beli_terakhir = ? WHERE id = ?').run(harga, id);
    }
    await catatMutasi(db, id, n, 'masuk', catatan, oleh, harga);
    return ambilBarang(db, id);
  });
}

/**
 * Barang keluar manual: stok berkurang di luar pesanan (dipakai sendiri, contoh untuk foto, hadiah, hilang, dan lainnya).
 * Alasannya wajib diisi, dan jumlahnya tidak boleh melebihi stok. HPP barang tidak berubah.
 * `biaya` WAJIB dipilih: true = nilainya (jumlah x HPP saat itu) dicatat sebagai biaya di Laba Penjualan dan
 * Buku Besar; false = hanya stoknya yang berkurang (misalnya barang dipinjam, dititipkan, atau dipindah).
 */
async function stokKeluar(db, id, { jumlah, alasan = '', biaya }, oleh = '') {
  return denganKunciBarang(db, id, async () => {
    const b = await ambilBarang(db, id);
    if (b.jenis === 'bundle') throw new Error('Bundle tidak punya stok sendiri. Keluarkan barang isinya.');
    const n = bulat(jumlah, 'Jumlah');
    if (n <= 0 || n > 100000) throw new Error('Jumlah keluar harus lebih dari 0.');
    const sebab = String(alasan || '').replace(/\s+/g, ' ').trim();
    if (sebab.length < 3) throw new Error('Tulis alasan barang keluar (misalnya: contoh untuk foto, dipakai sendiri, hilang).');
    if (n > b.stok) throw new Error(`Stok ${b.kode} hanya ${b.stok}. Kalau stok fisiknya memang berbeda, betulkan dulu lewat Stok Opname.`);
    if (biaya !== true && biaya !== false) throw new Error('Pilih dulu: barang keluar ini dicatat sebagai biaya atau tidak.');
    if (biaya && !(b.modal > 0)) throw new Error(`HPP ${b.kode} belum diisi, jadi nilainya belum bisa dicatat sebagai biaya. Isi HPP-nya dulu di Stok Barang.`);
    await catatMutasi(db, id, -n, 'keluar_manual', `${sebab}${biaya ? ' · jadi biaya' : ' · bukan biaya'}`, oleh, b.modal || null);
    if (biaya) await db.prepare('UPDATE mutasi_stok SET biaya = 1 WHERE id = (SELECT MAX(id) FROM mutasi_stok WHERE barang_id = ?)').run(id);
    return ambilBarang(db, id);
  });
}

/** Baris barang dari form Stok Masuk / Stok Keluar menjadi [{ id, kode, jumlah, harga, catatan }]; kode harus terdaftar. */
async function barisGerak(db, items, idP) {
  if (!Array.isArray(items) || !items.length) throw new Error('Isi minimal satu barang.');
  if (items.length > 500) throw new Error('Maksimal 500 baris barang sekali simpan.');
  const hasil = [];
  for (const i of items.filter((x) => x && String(x.kode || '').trim())) {
    const b = await cariBarang(db, i.kode, idP);
    if (!b) throw new Error(`Barang "${String(i.kode).trim()}" tidak ada di daftar barang.`);
    hasil.push({ id: b.id, kode: b.kode, jumlah: i.jumlah, harga: i.harga, catatan: String(i.catatan || '').replace(/\s+/g, ' ').trim().slice(0, 120) });
  }
  return hasil;
}
const gabungCatatan = (umum, khusus) => [String(umum || '').replace(/\s+/g, ' ').trim(), khusus].filter(Boolean).join(' · ');

/** Stok Masuk banyak barang sekaligus (menu Gudang). Satu salah = tidak ada yang tersimpan. `harga` kosong = HPP tetap. */
async function stokMasukBanyak(db, { keterangan = '', items } = {}, oleh = '', idP = 0) {
  return transaksi(db, async () => {
    const baris = await barisGerak(db, items, idP);
    if (!baris.length) throw new Error('Isi minimal satu barang.');
    await kunciBaris(db, 'barang', baris.map((b) => b.id)); // semua barang dikunci sekaligus sebelum loop
    for (const b of baris) await stokMasuk(db, b.id, { jumlah: b.jumlah, catatan: gabungCatatan(keterangan, b.catatan), modal: b.harga }, oleh);
    return { jumlah: baris.length, pcs: baris.reduce((s, b) => s + Number(b.jumlah), 0) };
  });
}

/** Stok Keluar banyak barang sekaligus: satu alasan dan pilihan biaya untuk semua barang. Satu salah = tidak ada yang tersimpan. */
async function stokKeluarBanyak(db, { alasan = '', biaya, items } = {}, oleh = '', idP = 0) {
  return transaksi(db, async () => {
    const baris = await barisGerak(db, items, idP);
    if (!baris.length) throw new Error('Isi minimal satu barang.');
    await kunciBaris(db, 'barang', baris.map((b) => b.id)); // semua barang dikunci sekaligus sebelum loop
    for (const b of baris) await stokKeluar(db, b.id, { jumlah: b.jumlah, alasan: gabungCatatan(alasan, b.catatan), biaya }, oleh);
    return { jumlah: baris.length, pcs: baris.reduce((s, b) => s + Number(b.jumlah), 0) };
  });
}

/** Barang keluar manual yang dicatat sebagai biaya pada satu bulan ("YYYY-MM"): jumlah pcs dan nilainya. */
async function biayaKeluar(db, bulan, idPerusahaan = 0) {
  const p = parseInt(idPerusahaan, 10) || 0;
  const r = await db.prepare(`SELECT COALESCE(SUM(-m.jumlah), 0) AS pcs, COALESCE(SUM(-m.jumlah * COALESCE(m.modal, 0)), 0) AS nilai
    FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id WHERE m.jenis = 'keluar_manual' AND m.biaya = 1 AND m.pada ILIKE ? ESCAPE '' AND (? = 0 OR b.perusahaan_id = ?)`).get(`${bulan}%`, p, p);
  return { pcs: r.pcs, nilai: Math.round(r.nilai) };
}

/** Stok opname: isi jumlah hasil hitung fisik; selisihnya dicatat sebagai koreksi. */
async function stokOpname(db, id, { stok, catatan = '' }, oleh = '') {
  return denganKunciBarang(db, id, async () => {
    const b = await ambilBarang(db, id);
    const n = bulat(stok, 'Stok');
    if (n < 0 || n > 1000000) throw new Error('Stok hasil hitung tidak boleh minus.');
    if (n !== b.stok) await catatMutasi(db, id, n - b.stok, 'opname', catatan || `Hitung fisik: ${b.stok} menjadi ${n}`, oleh);
    return ambilBarang(db, id);
  });
}

async function riwayatMutasi(db, id, batas = 100) {
  return db.prepare('SELECT jumlah, jenis, catatan, oleh, pada, modal FROM mutasi_stok WHERE barang_id = ? ORDER BY id DESC LIMIT ?').all(id, batas);
}

// Kelompok kejadian untuk saringan di menu Riwayat Keluar-Masuk.
const KELOMPOK_MUTASI = {
  masuk: ['masuk', 'batal_masuk'],
  keluar: ['keluar', 'batal_keluar'],
  manual: ['keluar_manual'],
  kasir: ['pos', 'batal_pos'],
  kembali: ['paket_sisa', 'retur_baik', 'batal_kembali'],
  opname: ['opname'],
  rijek: ['rijek', 'rijek_perbaikan', 'batal_rijek'],
  pemasok: ['retur_pemasok', 'batal_retur_pemasok'],
  transfer: ['transfer_keluar', 'transfer_masuk', 'batal_transfer'],
};

/** Buku mutasi seluruh barang, terbaru dulu. */
async function semuaMutasi(db, { cari = '', jenis = '', dari = '', sampai = '', batas = 300, perusahaan: idP = 0, halaman, perHalaman = 50 } = {}) {
  const syarat = [];
  const nilai = [];
  if (parseInt(idP, 10) > 0) { syarat.push('b.perusahaan_id = ?'); nilai.push(parseInt(idP, 10)); }
  const kelompok = KELOMPOK_MUTASI[jenis];
  if (kelompok) { syarat.push(`m.jenis IN (${kelompok.map(() => '?').join(',')})`); nilai.push(...kelompok); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) { syarat.push('(b.kode ILIKE ? ESCAPE \'\' OR m.catatan ILIKE ? ESCAPE \'\')'); nilai.push(`%${kata}%`, `%${kata}%`); }
  syaratTanggal('substr(m.pada, 1, 10)', dari, sampai, syarat, nilai);
  const di = syarat.length ? `WHERE ${syarat.join(' AND ')}` : '';
  const sql = `SELECT m.jumlah, m.jenis, m.catatan, m.oleh, m.pada, b.kode, (SELECT p.nama FROM perusahaan p WHERE p.id = b.perusahaan_id) AS perusahaan
    FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id ${di} ORDER BY m.id DESC LIMIT ?`;
  if (!halaman) return db.prepare(sql).all(...nilai, batas);
  // Dibagi halaman (Riwayat Keluar-Masuk): satu halaman + jumlah seluruh baris saringan.
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id ${di}`).get(...nilai)).n;
  return { baris: await db.prepare(`${sql} OFFSET ?`).all(...nilai, perHalaman, (halaman - 1) * perHalaman), total, halaman, perHalaman };
}

/**
 * Satu halaman Stok Barang dari hasil daftarStok (saringan layar pindah ke sini). `saring` kosong = semua barang aktif;
 * 'nonaktif' = hanya yang nonaktif. Ringkasan tetap atas semua barang. `kodeDus` = saran isian Dus di form barang.
 */
function halamanStok(hasil, { saring = '', kategori = '', halaman = 1, perHalaman = 50 } = {}) {
  const cocok = {
    kurang: (b) => b.kurang > 0, menipis: (b) => b.menipis, minus: (b) => b.stok < 0,
    bundle: (b) => b.jenis === 'bundle', tanpa_modal: (b) => !b.modal,
  }[saring] || (() => true);
  const semua = hasil.baris.filter((b) => (saring === 'nonaktif' ? !b.aktif : b.aktif) && cocok(b) && (!kategori || b.kategori === kategori));
  const jumlahHalaman = Math.max(1, Math.ceil(semua.length / perHalaman));
  const hal = Math.min(Math.max(1, halaman), jumlahHalaman);
  return {
    ...hasil,
    baris: semua.slice((hal - 1) * perHalaman, hal * perHalaman),
    total: semua.length, halaman: hal, perHalaman,
    kodeDus: hasil.baris.filter((b) => b.aktif && b.jenis !== 'bundle').map((b) => b.kode),
  };
}

module.exports = {
  semuaMutasi, halamanStok,
  pecahSku, pastikanBarang, cariBarang, skuBelumTerdaftar, daftarTunggu, kebutuhanOrder, sinkronStokOrder, daftarStok, ambilBarang,
  denganKunciBarang, ubahBarang, stokMasuk, stokKeluar, stokMasukBanyak, stokKeluarBanyak, biayaKeluar, stokOpname, riwayatMutasi, catatMutasi, rataRata, uraiBarang, kemasanUntuk,
};
