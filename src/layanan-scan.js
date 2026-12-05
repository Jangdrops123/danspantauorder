const { transaksi, kunciBaris } = require('./db');
const { sqlLingkup } = require('./layanan-perusahaan');
const { segarkanStatus } = require('./layanan-order');
const { kelompokKurir } = require('./kurir');
const { sekarang, hariIni } = require('./waktu');
const { skuBelumTerdaftar } = require('./layanan-stok');
const { sinkronRetur } = require('./layanan-rijek');

const NAMA_TOKO = '(SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko';
const BARANG = `(SELECT string_agg(TRIM(COALESCE(i.nama_produk, '') || ' ' || COALESCE(i.variasi, '')) || ' x' || i.jumlah, ' | ' ORDER BY i.id)
  FROM order_items i WHERE i.order_id = o.id) AS barang`;

// Empat tahap scan di gudang. `kolom` = kolom waktu di tabel orders;
// `sebelum` = tahap yang wajib sudah dilewati; `sesudah` = tahap berikutnya.
const TAHAP = {
  ambil: { kolom: 'ambil', nama: 'Ambil barang', sesudah: 'packing' },
  packing: { kolom: 'packing', nama: 'QC & packing', sebelum: 'ambil', sesudah: 'siap' },
  siap: { kolom: 'siap', nama: 'Siap kirim', sebelum: 'packing' },
  batal: { kolom: 'batal_gudang', nama: 'Cancel (paket sisa)' },
};

/** Alat scan kadang menambahkan spasi / enter; buang semuanya. */
function bersihkan(kode) {
  return String(kode || '').replace(/\s+/g, '').slice(0, 60);
}

/** Cari order lewat nomor resi; kalau tidak ada, coba lewat nomor pesanan. */
async function cariOrder(db, kode, lingkup = 0) {
  const pilih = `SELECT o.*, ${NAMA_TOKO} FROM orders o`;
  const S = sqlLingkup(lingkup); // paket perusahaan lain dianggap tidak ditemukan
  const o = await db.prepare(`${pilih} WHERE o.resi = ? AND o.resi <> ''${S} ORDER BY o.id DESC LIMIT 1`).get(kode)
    || await db.prepare(`${pilih} WHERE o.no_pesanan = ?${S} ORDER BY o.id DESC LIMIT 1`).get(kode);
  if (!o) return null;
  o.items = await db.prepare('SELECT nama_produk, variasi, sku, jumlah, harga FROM order_items WHERE order_id = ? ORDER BY id').all(o.id);
  return o;
}

async function catatLog(db, jenis, kode, hasil, orderId, oleh) {
  await db.prepare('INSERT INTO log_scan (jenis, kode, hasil, order_id, oleh, pada) VALUES (?, ?, ?, ?, ?, ?)')
    .run(jenis, kode, hasil, orderId || null, oleh || '', sekarang());
}

/** Tentukan hasil scan TANPA mengubah apa pun. 'ok' berarti boleh dilanjutkan. */
function periksa(order, tahap) {
  if (order.retur_diterima_pada || order.mp_retur) return 'retur';
  if (order.status === 'selesai') return 'selesai';

  if (tahap === 'batal') {
    if (order.batal_gudang_pada) return 'sudah';
    // Paket sisa pasti sudah pernah diproses; kalau belum, kemungkinan salah scan.
    if (!order.ambil_pada && !order.packing_pada && !order.siap_pada) return 'belum_diproses';
    return 'ok';
  }

  if (order.status === 'retur') return 'retur';
  if (order.status === 'batal') return 'batal';
  if (order.mp_belum_bayar) return 'belum_bayar';
  const t = TAHAP[tahap];
  if (order[`${t.kolom}_pada`]) return 'sudah';
  if (order.status === 'dikirim') return 'sudah_dikirim';
  // Tahap tidak boleh dilompati: tahap sebelumnya harus sudah di-scan.
  if (t.sebelum && !order[`${TAHAP[t.sebelum].kolom}_pada`]) return 'lompat';
  return 'ok';
}

/**
 * Scan resi pada salah satu tahap gudang.
 * hasil: ok | sudah | batal | retur | selesai | belum_bayar | sudah_dikirim | lompat |
 *        belum_diproses | tidak_ditemukan | kosong
 */
async function scanTahap(db, kodeMentah, tahap, oleh = '', lingkup = 0) {
  const t = Object.hasOwn(TAHAP, tahap) ? TAHAP[tahap] : null;
  if (!t) throw new Error('Tahap scan tidak dikenal.');
  const kode = bersihkan(kodeMentah);
  if (!kode) return { hasil: 'kosong', tahap };

  return transaksi(db, async () => {
    let order = await cariOrder(db, kode, lingkup);
    if (order) { // dikunci lalu dibaca ulang: status dan tahap diputuskan dari keadaan di bawah kunci
      await kunciBaris(db, 'orders', order.id);
      order = await cariOrder(db, kode, lingkup);
    }
    if (!order) {
      await catatLog(db, tahap, kode, 'tidak_ditemukan', null, oleh);
      return { hasil: 'tidak_ditemukan', tahap, kode };
    }
    const hasil = periksa(order, tahap);
    // Stok dipotong saat Ambil Barang: SKU yang belum didaftarkan Admin harus diproses dulu di Stok > SKU Menunggu.
    if (hasil === 'ok' && tahap === 'ambil') {
      const sku = await skuBelumTerdaftar(db, order.id);
      if (sku.length) {
        await catatLog(db, tahap, kode, 'sku_belum_terdaftar', order.id, oleh);
        return { hasil: 'sku_belum_terdaftar', tahap, kode, sku, order };
      }
    }
    if (hasil === 'ok') {
      const kini = sekarang();
      await db.prepare(`UPDATE orders SET ${t.kolom}_pada = ?, ${t.kolom}_oleh = ? WHERE id = ?`).run(kini, oleh, order.id);
      order[`${t.kolom}_pada`] = kini;
      order[`${t.kolom}_oleh`] = oleh;
      // Paket sisa berarti tidak jadi dibawa kurir.
      if (tahap === 'batal' && order.dikirim_pada) {
        await db.prepare('UPDATE orders SET dikirim_pada = NULL, dikirim_oleh = NULL WHERE id = ?').run(order.id);
        order.dikirim_pada = null;
      }
      order.status = await segarkanStatus(db, order.id);
    }
    await catatLog(db, tahap, kode, hasil, order.id, oleh);
    return { hasil, tahap, kode, order };
  });
}

/** Batalkan scan yang keliru pada satu tahap. */
async function batalScan(db, id, tahap, oleh = '') {
  const t = Object.hasOwn(TAHAP, tahap) ? TAHAP[tahap] : null;
  if (!t) throw new Error('Tahap scan tidak dikenal.');
  return transaksi(db, async () => {
    await kunciBaris(db, 'orders', parseInt(id, 10) || []);
    const o = await db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    if (!o || !o[`${t.kolom}_pada`]) return false;
    // Mundurnya harus dari tahap paling akhir dulu.
    const lanjut = t.sesudah && TAHAP[t.sesudah];
    if (lanjut && o[`${lanjut.kolom}_pada`]) throw new Error(`Paket ini sudah di tahap ${lanjut.nama}. Batalkan dulu scan ${lanjut.nama}-nya.`);
    if (tahap === 'siap' && o.dikirim_pada) throw new Error('Paket ini sudah ditandai diambil kurir.');
    await db.prepare(`UPDATE orders SET ${t.kolom}_pada = NULL, ${t.kolom}_oleh = NULL WHERE id = ?`).run(id);
    await segarkanStatus(db, id);
    await catatLog(db, tahap, `#${id}`, 'dibatalkan', id, oleh);
    return true;
  });
}

/** Isi layar scan: yang sudah di-scan hari ini di tahap itu, dan berapa yang masih menunggu. */
async function ringkasanTahap(db, tahap, lingkup = 0) {
  const t = Object.hasOwn(TAHAP, tahap) ? TAHAP[tahap] : null;
  if (!t) throw new Error('Tahap scan tidak dikenal.');
  const awal = `${hariIni()} 00:00:00`;
  const baris = await db.prepare(`SELECT o.id, o.marketplace, o.no_pesanan, o.resi, o.status,
      o.${t.kolom}_pada AS pada, o.${t.kolom}_oleh AS oleh, ${NAMA_TOKO}, ${BARANG}
    FROM orders o WHERE o.${t.kolom}_pada >= ?${sqlLingkup(lingkup)} ORDER BY o.${t.kolom}_pada DESC LIMIT 300`).all(awal);

  const hitung = {};
  for (const r of await db.prepare(`SELECT status, COUNT(*) AS n FROM orders WHERE status IN ('masuk', 'ambil', 'packing', 'siap_kirim')${sqlLingkup(lingkup)} GROUP BY status`).all()) hitung[r.status] = r.n;
  const hasil = {
    tahap,
    baris,
    jumlah: baris.length,
    menunggu: { masuk: hitung.masuk || 0, ambil: hitung.ambil || 0, packing: hitung.packing || 0, siap_kirim: hitung.siap_kirim || 0 },
  };
  if (tahap === 'batal') hasil.siapPerKurir = await siapPerKurir(db, lingkup);
  return hasil;
}

/** Paket yang sedang menunggu kurir, dikelompokkan per kurir. */
async function siapPerKurir(db, lingkup = 0) {
  const kelompok = new Map();
  for (const o of await db.prepare(`SELECT kurir, resi FROM orders WHERE status = 'siap_kirim'${sqlLingkup(lingkup)}`).all()) {
    const nama = kelompokKurir(o.kurir, o.resi);
    kelompok.set(nama, (kelompok.get(nama) || 0) + 1);
  }
  return [...kelompok.entries()].map(([kurir, jumlah]) => ({ kurir, jumlah })).sort((a, b) => b.jumlah - a.jumlah);
}

/**
 * Kurir sudah datang dan paket sisa sudah di-scan cancel: semua paket "siap kirim"
 * milik kurir itu dianggap sudah dibawa (menjadi "dikirim").
 */
async function kurirAmbil(db, kurir, oleh = '', lingkup = 0) {
  return transaksi(db, async () => {
    const kini = sekarang();
    const ubah = db.prepare('UPDATE orders SET dikirim_pada = ?, dikirim_oleh = ? WHERE id = ?');
    let jumlah = 0;
    const pilih = async () => (await db.prepare(`SELECT id, kurir, resi FROM orders WHERE status = 'siap_kirim'${sqlLingkup(lingkup)}`).all())
      .filter((o) => kelompokKurir(o.kurir, o.resi) === kurir);
    // Seluruh paket kurir itu dikunci sekaligus (id menaik), lalu dibaca ulang: yang sudah tidak "siap kirim" dilewati.
    const terkunci = new Set((await pilih()).map((o) => o.id));
    await kunciBaris(db, 'orders', [...terkunci]);
    for (const o of await pilih()) {
      if (!terkunci.has(o.id)) continue;
      await ubah.run(kini, oleh, o.id);
      await segarkanStatus(db, o.id);
      jumlah++;
    }
    await catatLog(db, 'kurir_ambil', kurir, String(jumlah), null, oleh);
    return { kurir, jumlah };
  });
}

/** Scan resi barang retur yang datang: hanya mencari, belum mencatat apa pun. */
async function cariRetur(db, kodeMentah, oleh = '', lingkup = 0) {
  const kode = bersihkan(kodeMentah);
  if (!kode) return { hasil: 'kosong' };
  let order = await cariOrder(db, kode, lingkup);
  let lewatResiRetur = false;
  if (!order) {
    // Resi pengembalian berbeda dari resi kirim: dicari di data retur dari Desty.
    const r = await db.prepare("SELECT o.no_pesanan FROM desty_retur r JOIN orders o ON o.id = r.order_id WHERE r.resi_retur = ? AND r.resi_retur <> '' AND r.status <> 'Cancelled' ORDER BY r.dilihat DESC LIMIT 1").get(kode);
    if (r) { order = await cariOrder(db, r.no_pesanan, lingkup); lewatResiRetur = !!order; }
  }
  if (order && lewatResiRetur) order.resi_retur = kode;
  await catatLog(db, 'retur', kode, order ? 'ketemu' : 'tidak_ditemukan', order && order.id, oleh);
  if (!order) return { hasil: 'tidak_ditemukan', kode };
  return { hasil: 'ketemu', kode, order };
}

const KONDISI = ['baik', 'rijek'];

/** Catat barang retur sudah diterima, dengan kondisi baik (bisa dijual lagi) atau rijek (rusak). */
async function catatRetur(db, id, { kondisi, catatan = '' }, oleh = '') {
  if (!KONDISI.includes(kondisi)) throw new Error('Pilih kondisi retur: baik atau rijek.');
  return transaksi(db, async () => {
    await kunciBaris(db, 'orders', parseInt(id, 10) || []);
    const o = await db.prepare('SELECT id, retur_diterima_pada FROM orders WHERE id = ?').get(id);
    if (!o) return null;
    await db.prepare('UPDATE orders SET retur_diterima_pada = ?, retur_kondisi = ?, retur_catatan = ?, retur_oleh = ? WHERE id = ?')
      .run(o.retur_diterima_pada || sekarang(), kondisi, String(catatan || '').slice(0, 500), oleh, id);
    await segarkanStatus(db, id);
    await sinkronRetur(db, id, oleh);
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  });
}

/** Batalkan catatan retur yang keliru (misalnya salah scan). */
async function batalRetur(db, id) {
  return transaksi(db, async () => {
    await kunciBaris(db, 'orders', parseInt(id, 10) || []);
    const r = await db.prepare(`UPDATE orders SET retur_diterima_pada = NULL
, retur_kondisi = NULL, retur_catatan = NULL, retur_oleh = NULL
      WHERE id = ? AND retur_diterima_pada IS NOT NULL`).run(id);
    if (!r.changes) return false;
    // Kalau order ini bukan retur menurut marketplace, tanggal "retur sejak" ikut dihapus.
    const o = await db.prepare('SELECT mp_retur, mp_batal FROM orders WHERE id = ?').get(id);
    if (!o.mp_retur && !o.mp_batal) await db.prepare('UPDATE orders SET retur_sejak = NULL WHERE id = ?').run(id);
    await segarkanStatus(db, id);
    await sinkronRetur(db, id);
    return true;
  });
}

module.exports = {
  TAHAP, bersihkan, cariOrder, scanTahap, batalScan, ringkasanTahap, siapPerKurir, kurirAmbil,
  cariRetur, catatRetur, batalRetur,
};
