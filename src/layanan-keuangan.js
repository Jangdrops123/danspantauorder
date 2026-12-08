// Laporan keuangan dari data pesanan + modal barang (halaman Stok).
//   Laba kotor pesanan = uang yang cair - modal barangnya.
//   Potongan marketplace = nilai jual - uang yang cair.
//   Retur rijek = rugi sebesar modal barangnya, dikurangi yang terselamatkan (diperbaiki, dikembalikan ke
//                 pemasok, atau hasil jual murah) menurut menu Barang Rijek.
//   Rijek gudang = barang cacat temuan gudang (bukan dari retur); tidak terikat toko, jadi hanya masuk total.
//   Dus / kemasan = ikut menjadi modal pesanan (satu dus per barang yang keluar). Dus pesanan RETUR tidak bisa
//                   dipakai lagi, jadi nilainya dicatat sebagai beban (baik barangnya baik maupun rijek).
//   Bundle = modalnya jumlah modal barang isinya.
//   Penjualan kasir (toko offline) = diakui saat terjual: nilai jual - HPP yang dicatat saat itu. Tanpa potongan marketplace.
//   Biaya usaha = menu Pengeluaran. Laba usaha = laba setelah rijek - biaya usaha.
//   Modal pesanan lama yang sudah dikunci (tabel modal_pesanan) tidak ikut berubah saat harga modal diganti.
const { pecahSku, biayaKeluar } = require('./layanan-stok');
const { hariIni } = require('./waktu');
const { ambilPajak, perkiraanPajak } = require('./pajak');
const rijek = require('./layanan-rijek');
const pos = require('./layanan-pos');

/**
 * Pesanan yang uangnya dikembalikan ke pembeli TANPA barang kembali (retur "uang kembali saja" dari Desty) dan tidak pernah cair:
 * barangnya sudah keluar dan tidak kembali, jadi modalnya rugi. `a` = awalan tabel orders ("o." atau kosong).
 */
const syaratRugiUang = (a = 'o.') => `(${a}retur_tanpa_barang = 1 AND ${a}retur_tb_pada IS NOT NULL AND ${a}status = 'retur' AND ${a}retur_diterima_pada IS NULL AND NOT (${a}cair_pada IS NOT NULL AND COALESCE(${a}cair_jumlah, 0) > 0))`;

function bulanSah(b) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(b || '')) ? b : hariIni().slice(0, 7);
}

/** Pembuat fungsi penghitung modal (HPP) satu pesanan. Dipakai laporan laba dan Buku Besar supaya angkanya sama. */
async function penghitungHpp(db) {
  const barang = new Map();
  const menurutId = new Map();
  // Kode yang sama bisa ada di beberapa perusahaan, jadi kuncinya "perusahaan|kode".
  for (const b of await db.prepare('SELECT id, kode, modal, jenis, perusahaan_id FROM barang').all()) { barang.set(`${b.perusahaan_id}|${b.kode.toLowerCase()}`, b); menurutId.set(b.id, b); }
  const milikPesanan = async (orderId) => await require('./layanan-perusahaan').milikPesanan(db, orderId);
  const isiBundle = new Map();
  for (const i of await db.prepare('SELECT bundle_id, barang_id, jumlah FROM bundle_isi').all()) {
    if (!isiBundle.has(i.bundle_id)) isiBundle.set(i.bundle_id, []);
    isiBundle.get(i.bundle_id).push(i);
  }
  const ambilKunci = db.prepare('SELECT barang_id, modal FROM modal_pesanan WHERE order_id = ?');
  const ambilDus = db.prepare('SELECT barang_id, jumlah FROM kemasan_pesanan WHERE order_id = ?');

  const ambilItem = db.prepare('SELECT sku, jumlah FROM order_items WHERE order_id = ?');
  const ambilPotret = db.prepare('SELECT barang_id, jumlah FROM kebutuhan_pesanan WHERE order_id = ?');
  /** Modal satu pesanan (barang + dus); `lengkap` = false kalau ada yang modalnya belum diisi; `kemasan` = bagian dusnya saja. */
  return async (orderId) => {
    let total = 0;
    let lengkap = true;
    const kunci = new Map((await ambilKunci.all(orderId)).map((r) => [r.barang_id, r.modal]));
    // Pesanan yang barangnya sudah keluar dihitung dari catatan barang keluarnya, supaya mengubah aturan bundle
    // belakangan tidak mengubah laba pesanan lama.
    const potret = await ambilPotret.all(orderId);
    for (const d of potret) {
      const c = menurutId.get(d.barang_id);
      const m = c ? (kunci.has(c.id) ? kunci.get(c.id) : c.modal) || 0 : 0;
      if (!m) lengkap = false;
      total += m * d.jumlah;
    }
    const pemilik = potret.length ? 0 : await milikPesanan(orderId);
    for (const it of await ambilItem.all(orderId)) {
      const kode = pecahSku(it.sku);
      if (!kode.length) lengkap = false;
      if (potret.length) continue;
      for (const k of kode) {
        const b = barang.get(`${pemilik}|${k.toLowerCase()}`);
        // Bundle dihitung dari isinya; barang biasa dari dirinya sendiri.
        const bagian = b && b.jenis === 'bundle' && isiBundle.has(b.id)
          ? isiBundle.get(b.id).map((i) => [menurutId.get(i.barang_id), i.jumlah]) : [[b, 1]];
        for (const [c, n] of bagian) {
          const m = c ? (kunci.has(c.id) ? kunci.get(c.id) : c.modal) || 0 : 0;
          if (!m) lengkap = false;
          total += m * n * it.jumlah;
        }
      }
    }
    let kemasan = 0;
    for (const d of await ambilDus.all(orderId)) {
      const c = menurutId.get(d.barang_id);
      const m = c ? (kunci.has(c.id) ? kunci.get(c.id) : c.modal) || 0 : 0;
      if (!m) lengkap = false;
      kemasan += m * d.jumlah;
    }
    return { total: total + kemasan, lengkap, kemasan };
  };
}

async function laporanKeuangan(db, { bulan, toko = '', perusahaan = 0 } = {}) {
  const bln = bulanSah(bulan);
  const hpp = await penghitungHpp(db);

  const idToko = parseInt(toko, 10) || 0;
  const S = require('./layanan-perusahaan').sqlLingkup(perusahaan);
  const saring = `${idToko ? 'AND o.toko_id = ?' : ''}${S}`;
  // Biaya usaha dan hasil transfer stok tidak terikat toko, jadi tidak ikut kalau laporan disaring per toko.
  // Per perusahaan: biaya yang dibagi hanya dihitung porsi perusahaan itu.
  const tanpaUmum = !!idToko;
  const nilaiToko = idToko ? [idToko] : [];
  const kolom = `o.id, o.marketplace, o.no_pesanan, o.resi, o.total, o.cair_jumlah, o.cair_pada, o.retur_diterima_pada, o.toko_id,
    (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko`;

  const kosong = () => ({ pesanan: 0, nilaiJual: 0, cair: 0, potongan: 0, hpp: 0, laba: 0, rijek: 0, rugiRijek: 0, returBaik: 0, bebanKemasan: 0 });
  const total = kosong();
  const perToko = new Map();
  const wadahToko = (o) => {
    const kunci = `${o.marketplace}|${o.toko_id || 0}`;
    if (!perToko.has(kunci)) perToko.set(kunci, { marketplace: o.marketplace, toko: o.toko, ...kosong() });
    return perToko.get(kunci);
  };

  // 1. Pesanan selesai: uangnya cair di bulan ini.
  let tanpaModal = 0;
  const selesai = await db.prepare(`SELECT ${kolom} FROM orders o WHERE o.status = 'selesai' AND o.cair_pada ILIKE ? ESCAPE '' ${saring} ORDER BY o.cair_pada DESC, o.id DESC`)
    .all(`${bln}%`, ...nilaiToko);
  for (const o of selesai) {
    const h = await hpp(o.id);
    o.hpp = h.total;
    o.modal_lengkap = h.lengkap;
    o.laba = o.cair_jumlah - h.total;
    if (!h.lengkap) tanpaModal++;
    for (const w of [total, wadahToko(o)]) {
      w.pesanan++;
      w.nilaiJual += o.total;
      w.cair += o.cair_jumlah;
      w.potongan += o.total - o.cair_jumlah;
      w.hpp += h.total;
      w.laba += o.laba;
    }
  }

  // 1b. Penjualan kasir toko offline bulan ini (yang dibatalkan tidak ikut). Masuk angka yang sama dengan pesanan selesai.
  const kasir = { transaksi: 0, nilai: 0, hpp: 0 };
  for (const p of await pos.penjualanBulan(db, bln, idToko, perusahaan)) {
    for (const w of [total, wadahToko({ marketplace: 'offline', toko_id: p.toko_id, toko: p.toko })]) {
      w.pesanan += p.transaksi; w.nilaiJual += p.nilai; w.cair += p.nilai; w.hpp += p.hpp; w.laba += p.nilai - p.hpp;
    }
    kasir.transaksi += p.transaksi; kasir.nilai += p.nilai; kasir.hpp += p.hpp;
  }

  // 2. Retur yang barangnya diterima di bulan ini.
  for (const o of await db.prepare(`SELECT ${kolom}, o.retur_kondisi FROM orders o WHERE o.retur_diterima_pada ILIKE ? ESCAPE '' ${saring}`).all(`${bln}%`, ...nilaiToko)) {
    // Pesanan tanpa catatan rijek (misalnya SKU-nya kosong) tetap dihitung rugi sebesar modalnya.
    const rugi = o.retur_kondisi === 'rijek' ? (await rijek.rugiRetur(db, o.id) ?? (await hpp(o.id)).total) : 0;
    // Dus pesanan retur tidak kembali ke stok: nilainya menjadi beban, apa pun kondisi barangnya.
    const dus = (await hpp(o.id)).kemasan;
    for (const w of [total, wadahToko(o)]) {
      if (o.retur_kondisi === 'rijek') { w.rijek++; w.rugiRijek += rugi; } else w.returBaik++;
      w.bebanKemasan += dus;
    }
  }

  // 2b. Uang kembali tanpa barang kembali (dari Desty) yang selesai di bulan ini: barangnya tidak kembali dan uangnya
  // tidak cair, jadi modalnya menjadi rugi. Pesanan yang tetap cair (uang kembali sebagian) sudah dihitung di bagian 1.
  const returUang = { pesanan: 0, rugi: 0 };
  for (const o of await db.prepare(`SELECT ${kolom} FROM orders o WHERE ${syaratRugiUang()} AND o.retur_tb_pada ILIKE ? ESCAPE '' ${saring}`).all(`${bln}%`, ...nilaiToko)) {
    const rugi = (await hpp(o.id)).total;
    for (const w of [total, wadahToko(o)]) { w.rijek++; w.rugiRijek += rugi; }
    returUang.pesanan++; returUang.rugi += rugi;
  }

  const gudang = idToko ? { pcs: 0, rugi: 0 } : await rijek.rugiGudang(db, bln, perusahaan);
  // Barang keluar manual yang dipilih "jadi biaya". Tidak terikat toko, jadi hanya masuk total.
  // Barang keluar yang jadi biaya sudah terpisah per perusahaan (barangnya milik satu perusahaan); per toko tidak.
  const keluar = idToko ? { pcs: 0, nilai: 0 } : await biayaKeluar(db, bln, perusahaan);
  // Biaya usaha dari menu Pengeluaran (bulan tanggal biayanya). Tidak terikat toko, jadi hanya masuk total.
  const biaya = tanpaUmum ? { total: 0, perKategori: [] } : await require('./layanan-pengeluaran').totalBulan(db, bln, { pkp: (await ambilPajak(db, perusahaan)).pkp, perusahaan });
  // Transfer stok ke perusahaan lain: laba (harga transfer - HPP) dan rugi barang yang tidak sampai, bagi PENGIRIM.
  const transfer = tanpaUmum ? { pcs: 0, nilai: 0, laba: 0, hilang: 0, rugi: 0 } : await require('./layanan-transfer').hasilBulan(db, bln, perusahaan);

  // 3. Keadaan sekarang (tidak tergantung bulan): uang yang masih di jalan.
  const jalan = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(o.total), 0) AS nilai FROM orders o WHERE o.status = 'dikirim' ${saring}`).get(...nilaiToko);

  const bulanAda = (await db.prepare("SELECT DISTINCT substr(cair_pada, 1, 7) AS b FROM orders WHERE cair_pada IS NOT NULL ORDER BY b DESC LIMIT 36").all()).map((r) => r.b);
  if (!bulanAda.includes(bln)) bulanAda.unshift(bln);

  return {
    bulan: bln,
    bulanAda,
    total: { ...total, rijekGudang: gudang.pcs, rugiRijekGudang: gudang.rugi, barangKeluar: keluar.pcs, biayaBarangKeluar: keluar.nilai, kasir, returUang,
      labaBersih: total.laba - total.rugiRijek - total.bebanKemasan - gudang.rugi,
      transfer,
      biaya: biaya.total, labaUsaha: total.laba - total.rugiRijek - total.bebanKemasan - gudang.rugi - biaya.total - keluar.nilai + transfer.laba - transfer.rugi },
    biayaPerKategori: biaya.perKategori,
    // Angka rijek gudang tidak ikut kalau laporan disaring per toko.
    rijekGudangIkut: !idToko,
    // Biaya usaha tidak ikut kalau laporan disaring per toko.
    biayaIkut: !tanpaUmum,
    perToko: [...perToko.values()].map((t) => ({ ...t, labaBersih: t.laba - t.rugiRijek - t.bebanKemasan }))
      .sort((a, b) => a.marketplace.localeCompare(b.marketplace) || String(a.toko).localeCompare(String(b.toko))),
    tanpaModal,
    belumCair: { pesanan: jalan.n, nilai: jalan.nilai },
    // Perkiraan pajak dari nilai jual bulan ini, memakai tarif di Admin > Pengaturan Pajak.
    pajak: await (async () => {
      const p = { ...await ambilPajak(db, perusahaan), ...perkiraanPajak(await ambilPajak(db, perusahaan), total.nilaiJual) };
      // PPN masukan = PPN yang dibayar ke pemasok (dari tagihan bulan ini). Hanya usaha PKP yang bisa mengkreditkannya.
      p.ppnMasukan = await require('./layanan-tagihan').ppnMasukan(db, bln, perusahaan);
      p.ppnKurangBayar = p.pkp ? p.ppnNilai - p.ppnMasukan : null;
      return p;
    })(),
    pesanan: selesai.slice(0, 500),
    pesananLain: Math.max(0, selesai.length - 500),
  };
}

module.exports = { laporanKeuangan, penghitungHpp, syaratRugiUang };
