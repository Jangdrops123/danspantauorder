// Mengukur berapa lama tiga tulis massal menahan transaksinya (selama itu pengguna lain yang butuh baris yang sama menunggu,
// paling lama lock_timeout 30 detik). Database sementara `pantau_ukur` diisi sebesar produksi lalu dibuang di akhir.
// Tidak dijalankan `npm test`. Jalankan: node --env-file=.env alat/ukur-massal.js
//
// Cara ukur: pool.connect dibungkus; waktu antara BEGIN dan selesainya COMMIT tiap koneksi = lama satu transaksi terluar
// (itu yang menahan kunci). Lama seluruh panggilan dicetak juga.
const { Client } = require('pg');
const XLSX = require('xlsx');
process.env.DETEKTOR_AWAIT = '0'; // detektor query-tanpa-await memakai stack tiap query: jangan ikut mengukur
const { cekNamaDb } = require('../src/db-pg');
const { siapkan } = require('./siapkan-db-uji');
const { bukaDb, simpanPengaturan } = require('../src/db');

const NAMA = 'pantau_ukur'; // satu-satunya nama yang boleh dibuat dan dibuang di sini
const BATAS_DETIK = 5;
const N_PESANAN = 7831;
const N_BARANG = 2543;
const kode = (i) => `SKU-${String(i).padStart(5, '0')}`;

async function dropDb() {
  cekNamaDb(NAMA);
  if (NAMA !== 'pantau_ukur') throw new Error('Nama database ukur tidak boleh diubah.');
  const admin = new Client({ database: 'postgres' });
  await admin.connect();
  try { await admin.query(`DROP DATABASE IF EXISTS ${NAMA} WITH (FORCE)`); } finally { await admin.end(); }
}

/** Isi data sebesar produksi. Isi tiap pesanan: 1 barang, +1 tiap kelipatan 3, +1 tiap kelipatan 7 (rata-rata ~1,5). */
async function isi(db, idP) {
  const w = "to_char(now(), 'YYYY-MM-DD HH24:MI:SS')";
  await db.exec(`INSERT INTO barang (kode, nama, modal, stok_min, dibuat, perusahaan_id, harga_jual)
    SELECT 'SKU-' || lpad(i::text, 5, '0'), 'Barang ' || i, 50000 + i % 100, 5, ${w}, ${idP}, 100000 FROM generate_series(1, ${N_BARANG}) i`);
  await db.exec(`INSERT INTO mutasi_stok (barang_id, jumlah, jenis, slot, catatan, oleh, pada) SELECT id, 100, 'masuk', NULL, 'stok awal', '', ${w} FROM barang`);
  await db.exec(`INSERT INTO orders (marketplace, no_pesanan, resi, status_mp, pembeli, penerima, kurir, waktu_pesanan, total, status, dibuat, diubah, ambil_pada)
    SELECT (ARRAY['shopee','tiktok','lazada'])[i % 3 + 1], 'ORD' || lpad(i::text, 8, '0'), 'RESI' || i, 'Selesai', 'Pembeli ' || i, 'Penerima ' || i, 'JNE', ${w}, 150000,
      CASE WHEN i % 5 < 3 THEN 'diambil' ELSE 'masuk' END, ${w}, ${w}, CASE WHEN i % 5 < 3 THEN ${w} END
    FROM generate_series(1, ${N_PESANAN}) i`);
  await db.exec(`INSERT INTO order_items (order_id, nama_produk, variasi, sku, jumlah, harga)
    SELECT o.id, 'Produk', '', 'SKU-' || lpad(((o.id * 7 + k) % ${N_BARANG} + 1)::text, 5, '0'), 1 + (o.id % 2), 75000
    FROM orders o, generate_series(1, 3) k WHERE k = 1 OR (k = 2 AND o.id % 3 = 0) OR (k = 3 AND o.id % 7 = 0)`);
  // Pesanan yang sudah diambil: buku stok dan catatan kebutuhannya (yang dibaca/ditulis sinkronStokOrder).
  await db.exec(`INSERT INTO mutasi_stok (barang_id, jumlah, jenis, slot, order_id, catatan, oleh, pada)
    SELECT b.id, -SUM(oi.jumlah), 'keluar', 'keluar', oi.order_id, 'resi', '', ${w}
    FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.ambil_pada IS NOT NULL JOIN barang b ON b.kode = oi.sku GROUP BY b.id, oi.order_id`);
  await db.exec(`INSERT INTO kebutuhan_pesanan (order_id, barang_id, jumlah)
    SELECT oi.order_id, b.id, SUM(oi.jumlah) FROM order_items oi JOIN orders o ON o.id = oi.order_id AND o.ambil_pada IS NOT NULL JOIN barang b ON b.kode = oi.sku GROUP BY oi.order_id, b.id`);
  await db.exec('ANALYZE');
}

/** Catat lama tiap transaksi terluar (BEGIN sampai COMMIT selesai) di `lama`. */
function pantauTransaksi(db, lama) {
  const asli = db._pool.connect.bind(db._pool);
  db._pool.connect = async (...a) => {
    if (typeof a[a.length - 1] === 'function') return asli(...a); // bentuk callback (dipakai pool.query sendiri)
    const c = await asli(...a);
    if (!c._dipantau) {
      c._dipantau = true;
      const q = c.query.bind(c);
      let mulai = 0;
      c.query = (s, ...r) => {
        const t = typeof s === 'string' ? s : s && s.text;
        if (t === 'BEGIN') mulai = performance.now();
        const p = q(s, ...r);
        if (t === 'COMMIT' && p && p.then) return p.then((x) => { lama.push((performance.now() - mulai) / 1000); return x; });
        return p;
      };
    }
    return c;
  };
}

const fileExcel = (baris) => { const b = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet(baris), 'Data'); return XLSX.write(b, { type: 'buffer', bookType: 'xlsx' }); };

/** Respons Desty tiruan: 200 pesanan toko Shopee "Toko Ukur" (100 sudah ada di pantau_order, 100 baru). */
function desty200(tanda) {
  const daftar = [];
  const rincian = new Map();
  for (let i = 0; i < 200; i++) {
    const id = `D${i}`;
    const sn = i < 100 ? `ORD${String((i + 1) * 3).padStart(8, '0')}` : `DESTYBARU${i}`; // kelipatan 3 = pesanan shopee yang sudah ada
    daftar.push({ orderId: id, platformName: 'Shopee', storeId: 'S1', storeName: 'Toko Ukur', orderUpdateTime: tanda, orderStatusList: ['Shipping'], trackingNumberList: [`TRK${i}`], shippedStatus: '' });
    const n = 1 + (i % 3 === 0 ? 1 : 0);
    rincian.set(id, {
      orderId: id, orderSn: sn, platformName: 'Shopee', storeId: 'S1', storeName: 'Toko Ukur', orderCreateTime: Date.now(), orderUpdateTime: tanda, orderStatusList: ['Shipping'], subTotal: 75000 * n,
      customerInfo: { name: `Pembeli ${i}` },
      itemList: Array.from({ length: n }, (_, k) => ({ itemName: 'Produk', itemExternalCode: kode(((i * 11 + k) % N_BARANG) + 1), quantity: 1, sellPrice: 75000, orderStatus: 'Shipping', shippingDetail: { trackingNumber: `TRK${i}`, courier: 'JNE', shippingFullName: `Penerima ${i}` } })),
    });
  }
  const ok = (data) => ({ ok: true, status: 200, json: async () => ({ code: '0', data }) });
  return async (url) => {
    if (url.includes('/api/order/page')) return ok({ results: daftar, totalPages: 1, totalCount: daftar.length });
    if (url.includes('/api/order/detail')) return ok(rincian.get(new URL(url).searchParams.get('orderId')));
    return ok({ results: [], totalPages: 1, totalCount: 0 }); // retur: kosong
  };
}

async function ukur(nama, lama, kerja) {
  lama.length = 0;
  const t0 = performance.now();
  const hasil = await kerja();
  const total = (performance.now() - t0) / 1000;
  const terlama = Math.max(0, ...lama);
  console.log(`${nama}: transaksi terlama ${terlama.toFixed(2)} dtk (${lama.length} transaksi terluar, jumlah ${lama.reduce((s, x) => s + x, 0).toFixed(2)} dtk); seluruh panggilan ${total.toFixed(2)} dtk`);
  return { nama, terlama, total, n: lama.length, hasil };
}

async function utama() {
  await dropDb(); // sisa percobaan yang gagal
  await siapkan(NAMA);
  let db;
  try {
    db = await bukaDb({ database: NAMA });
    const idP = (await db.prepare('SELECT MIN(id) AS id FROM perusahaan').get()).id;
    await isi(db, idP);
    const hitung = async (t) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).n;
    console.log(`Data: ${await hitung('orders')} pesanan, ${await hitung('order_items')} butir pesanan, ${await hitung('barang')} barang, ${await hitung('mutasi_stok')} mutasi stok.`);

    const lama = [];
    pantauTransaksi(db, lama);
    const hasil = [];

    // 1. Impor Excel 1.000 baris jenis "barang" (terberat: kunci barang + stok opname + putaran rincian). 500 barang lama (stok diubah), 500 baru.
    const baris = [['Nama Barang (SKU)', 'Kode Item', 'Satuan', 'Kategori', 'Harga Beli (HPP)', 'Harga Jual', 'Stok', 'Stok Minimum']];
    for (let i = 0; i < 1000; i++) baris.push([i < 500 ? kode(i * 5 + 1) : `BARU-${String(i).padStart(5, '0')}`, `KI${i}`, 'pcs', 'Heels', 60000, 120000, 50 + i % 20, 5]);
    const bukuImpor = fileExcel(baris);
    const impor = require('../src/layanan-impor');
    hasil.push(await ukur('Impor Excel 1.000 baris (barang)', lama, async () => {
      const h = await impor.proses(db, 'barang', bukuImpor, { simulasi: false, lingkup: idP }, 'ukur');
      if (!h.tersimpan || h.dilewati) throw new Error(`Impor tidak bersih: tersimpan=${h.tersimpan}, dilewati=${h.dilewati} ${JSON.stringify(h.galat.slice(0, 2))}`);
      return h;
    }));

    // 2. Unggah pesanan 500 pesanan: 250 sudah ada (shopee, kelipatan 3 yang tidak dipakai Desty), 250 baru.
    const orders = [];
    for (let i = 0; i < 500; i++) {
      const n = 1 + (i % 3 === 0 ? 1 : 0);
      orders.push({ no_pesanan: i < 250 ? `ORD${String((i + 101) * 3).padStart(8, '0')}` : `UNGGAH${i}`, resi: `UR${i}`, status_mp: 'Dalam Pengiriman', alasan_batal: '', pembeli: `P${i}`, penerima: `R${i}`, kurir: 'JNE', waktu_pesanan: '2026-12-01 10:00:00',
        items: Array.from({ length: n }, (_, k) => ({ nama_produk: 'Produk', variasi: '', sku: kode(((i * 13 + k) % N_BARANG) + 1), jumlah: 1, harga: 75000 })) });
    }
    const { simpanOrder } = require('../src/layanan-order');
    hasil.push(await ukur('Unggah pesanan 500 pesanan', lama, async () => {
      const r = await simpanOrder(db, { marketplace: 'shopee', orders, baris: 500 }, { oleh: 'ukur', namaFile: 'ukur.xlsx' });
      if (r.baru !== 250 || r.diperbarui !== 250) throw new Error(`Unggah tidak sesuai rencana: ${JSON.stringify(r)}`);
      return r;
    }));

    // 3. Satu putaran Desty, 200 pesanan (disimpan per 50 pesanan = 4 transaksi).
    await db.prepare("INSERT INTO toko (marketplace, nama, dibuat, perusahaan_id) VALUES ('shopee', 'Toko Ukur', ?, ?)").run('2026-12-01 00:00:00', idP);
    await simpanPengaturan(db, 'desty_kunci', 'kunci-tiruan');
    const desty = require('../src/layanan-desty');
    hasil.push(await ukur('Tarik Desty 200 pesanan', lama, async () => {
      const h = await desty.tarik(db, { ambil: desty200(Date.now()), jedaMs: 0 });
      if (h.baru !== 100 || h.diperbarui !== 100 || h.gagal) throw new Error(`Tarik Desty tidak sesuai rencana: ${JSON.stringify(h)}`);
      return h;
    }));

    console.log('\nRingkasan (detik, transaksi terlama):');
    for (const h of hasil) console.log(`  ${h.nama}: ${h.terlama.toFixed(2)}${h.terlama > BATAS_DETIK ? `  <-- LEBIH DARI ${BATAS_DETIK} DETIK` : ''}`);
    if (hasil.some((h) => h.terlama > BATAS_DETIK)) process.exitCode = 2;
  } finally {
    if (db) await db.tutup();
    await dropDb();
  }
}

utama().catch((e) => { console.error(e); process.exitCode = process.exitCode || 1; });
