// Master data produk: rincian di luar kode, nama, HPP, dan stok (yang diurus layanan-stok.js).
//   barcode    = barcode kemasan pabrik untuk di-scan kasir (boleh kosong, tidak boleh kembar)
//   jenis      = satuan | bundle. Bundle = satu kode jual berisi beberapa barang; tidak punya stok sendiri.
//   satuan, kategori, harga_jual
//   kemasan    = dus (barang lain di daftar stok) yang ikut berkurang satu tiap barang ini keluar untuk pesanan
const XLSX = require('xlsx');
const stok = require('./layanan-stok');

const JENIS = { satuan: 'Satuan', bundle: 'Bundle' };
const teks = (v, maks) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, maks);
/** Barang lain di PERUSAHAAN YANG SAMA (dus dan isi bundle tidak boleh menyeberang perusahaan). */
const cariKode = (db, kode, idPerusahaan) => stok.cariBarang(db, teks(kode, 80), idPerusahaan);

/** Isi bundle: [{ barang_id, kode, jumlah }]. */
function isiBundle(db, id) {
  return db.prepare('SELECT i.barang_id, b.kode, i.jumlah FROM bundle_isi i JOIN barang b ON b.id = i.barang_id WHERE i.bundle_id = ? ORDER BY i.rowid').all(id);
}

/** "Aulet Cream 40 x1 + Dus Sepatu x2" (tulisan) atau [{ kode, jumlah }] menjadi daftar yang rapi. */
function bacaIsi(isi) {
  const daftar = Array.isArray(isi) ? isi : String(isi || '').split('+').map((bagian) => {
    const m = /^(.*?)(?:[ \t]*[x×*][ \t]*([0-9]+))?$/i.exec(bagian.replace(/\s+/g, ' ').trim());
    return { kode: m ? m[1] : bagian, jumlah: m && m[2] ? Number(m[2]) : 1 };
  });
  return daftar.map((x) => ({ kode: teks(x && x.kode, 80), jumlah: x && x.jumlah !== undefined && x.jumlah !== '' ? Number(x.jumlah) : 1 })).filter((x) => x.kode);
}

/** Periksa isi bundle TANPA menulis apa pun. Mengembalikan Map idBarang -> jumlah, atau null kalau isinya tidak berubah. */
function periksaIsi(db, b, isi) {
  const daftar = bacaIsi(isi);
  if (!daftar.length) throw new Error('Bundle harus punya isi, minimal satu barang.');
  if (daftar.length > 20) throw new Error('Isi bundle maksimal 20 jenis barang.');
  const rapi = new Map();
  for (const x of daftar) {
    const c = cariKode(db, x.kode, b.perusahaan_id);
    if (!c) throw new Error(`Isi bundle "${x.kode}" belum ada di daftar barang.`);
    if (c.id === b.id) throw new Error('Bundle tidak bisa berisi dirinya sendiri.');
    if (c.jenis === 'bundle') throw new Error(`"${c.kode}" adalah bundle. Isi bundle harus barang satuan.`);
    if (!Number.isInteger(x.jumlah) || x.jumlah < 1 || x.jumlah > 1000) throw new Error(`Jumlah "${c.kode}" di dalam bundle harus angka bulat 1 sampai 1000.`);
    rapi.set(c.id, (rapi.get(c.id) || 0) + x.jumlah);
  }
  const lama = new Map(isiBundle(db, b.id).map((i) => [i.barang_id, i.jumlah]));
  const sama = lama.size === rapi.size && [...rapi].every(([id, n]) => lama.get(id) === n);
  // Isi boleh diubah kapan saja: pesanan yang barangnya sudah keluar memakai catatan saat keluar, bukan isi yang baru.
  return sama ? null : rapi;
}

function tulisIsiBaru(db, idBundle, rapi) {
  db.prepare('DELETE FROM bundle_isi WHERE bundle_id = ?').run(idBundle);
  const tambah = db.prepare('INSERT INTO bundle_isi (bundle_id, barang_id, jumlah) VALUES (?, ?, ?)');
  for (const [id, n] of rapi) tambah.run(idBundle, id, n);
}

/**
 * Simpan rincian satu barang. Kolom yang tidak dikirim (undefined) tidak diubah.
 * Dipanggil setelah stok.buatBarang / stok.ubahBarang, di dalam transaksi yang sama.
 */
function simpanRincian(db, id, isian = {}) {
  const b = db.prepare('SELECT * FROM barang WHERE id = ?').get(id);
  if (!b) throw new Error('Barang tidak ditemukan.');
  const baru = {};
  if (isian.barcode !== undefined) {
    const bc = teks(isian.barcode, 60);
    if (bc && db.prepare('SELECT 1 AS x FROM barang WHERE barcode = ? COLLATE NOCASE AND id <> ? AND perusahaan_id IS ?').get(bc, id, b.perusahaan_id)) throw new Error(`Barcode "${bc}" sudah dipakai barang lain.`);
    baru.barcode = bc || null;
  }
  if (isian.satuan !== undefined) baru.satuan = teks(isian.satuan, 20) || 'pcs';
  if (isian.kategori !== undefined) baru.kategori = teks(isian.kategori, 60) || null;
  if (isian.harga_jual !== undefined && isian.harga_jual !== '') {
    const h = Math.round(Number(isian.harga_jual));
    if (!(h >= 0) || h > 1e10) throw new Error('Harga jual tidak sah.');
    baru.harga_jual = h;
  }

  let jenis = b.jenis || 'satuan';
  const jenisBaru = teks(isian.jenis, 20).toLowerCase();
  if (jenisBaru && jenisBaru !== jenis) {
    if (!JENIS[jenisBaru]) throw new Error('Jenis barang harus Satuan atau Bundle.');
    if (jenisBaru === 'bundle') {
      // SKU yang selama ini hanya keluar lewat pesanan boleh dijadikan bundle (pesanan lamanya tidak berubah).
      // Yang pernah diisi stoknya sendiri (barang masuk, hitung fisik, keluar manual) tidak boleh: stok itu akan hilang dari daftar.
      if (db.prepare('SELECT 1 AS x FROM mutasi_stok WHERE barang_id = ? AND order_id IS NULL LIMIT 1').get(id)) throw new Error('Barang ini sudah punya riwayat stok sendiri (barang masuk atau hitung fisik), jadi tidak bisa dijadikan bundle. Buat kode baru untuk bundlenya.');
      if (db.prepare('SELECT 1 AS x FROM bundle_isi WHERE barang_id = ? LIMIT 1').get(id)) throw new Error('Barang ini menjadi isi bundle lain, jadi tidak bisa dijadikan bundle.');
      if (db.prepare('SELECT 1 AS x FROM barang WHERE kemasan_id = ? LIMIT 1').get(id)) throw new Error('Barang ini dipakai sebagai dus barang lain, jadi tidak bisa dijadikan bundle.');
    }
    jenis = jenisBaru;
    baru.jenis = jenis;
  }

  if (jenis === 'bundle') {
    if (teks(isian.kemasan, 80)) throw new Error('Bundle tidak punya dus sendiri. Dus mengikuti tiap barang isinya.');
    baru.kemasan_id = null;
  } else if (isian.kemasan !== undefined) {
    const k = teks(isian.kemasan, 80);
    if (!k) baru.kemasan_id = null;
    else {
      const d = cariKode(db, k, b.perusahaan_id);
      if (!d) throw new Error(`Dus / kemasan "${k}" belum ada di daftar barang. Tambahkan dulu sebagai barang.`);
      if (d.id === id) throw new Error('Barang tidak bisa menjadi dus untuk dirinya sendiri.');
      if (d.jenis === 'bundle') throw new Error('Dus / kemasan harus barang satuan, bukan bundle.');
      baru.kemasan_id = d.id;
    }
  }

  // Isi bundle diperiksa SEBELUM ada yang ditulis, supaya isian yang salah tidak meninggalkan perubahan separuh jalan.
  let isiBaru = null;
  if (jenis === 'bundle') {
    if (isian.isi !== undefined) isiBaru = periksaIsi(db, b, isian.isi);
    else if (!isiBundle(db, id).length) throw new Error('Bundle harus punya isi, minimal satu barang.');
  }

  const kolom = Object.keys(baru);
  if (kolom.length) db.prepare(`UPDATE barang SET ${kolom.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...kolom.map((k) => baru[k]), id);

  if (jenis === 'bundle') {
    if (isiBaru) tulisIsiBaru(db, id, isiBaru);
    db.prepare('UPDATE barang SET modal = 0 WHERE id = ?').run(id); // HPP bundle dihitung dari isinya
  } else db.prepare('DELETE FROM bundle_isi WHERE bundle_id = ?').run(id);
}

// ---------- Excel: ekspor, contoh, impor ----------
const KOLOM = ['Kode', 'Nama', 'Barcode', 'Jenis', 'Satuan', 'Kategori', 'Harga Beli (HPP)', 'Harga Jual', 'Kemasan', 'Isi Bundle', 'Stok', 'Stok Minimum'];
const tulisIsi = (isi) => (isi || []).map((i) => `${i.kode} x${i.jumlah}`).join(' + ');

function bukuExcel(baris, nama) {
  const lembar = XLSX.utils.aoa_to_sheet([KOLOM, ...baris]);
  lembar['!cols'] = [26, 30, 18, 10, 9, 16, 16, 14, 20, 34, 9, 13].map((wch) => ({ wch }));
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, lembar, nama);
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

/** Seluruh daftar barang sebagai file Excel; bisa diisi lalu di-upload lagi. */
function eksporExcel(db, idPerusahaan = 0) {
  return bukuExcel(stok.daftarStok(db, { denganModal: true, perusahaan: idPerusahaan }).baris.map((b) => [
    b.kode, b.nama, b.barcode || '', JENIS[b.jenis] || 'Satuan', b.satuan || 'pcs', b.kategori || '',
    b.jenis === 'bundle' ? '' : b.modal, b.harga_jual || 0, b.kemasan || '', tulisIsi(b.isi), b.jenis === 'bundle' ? '' : b.stok, b.stok_min,
  ]), 'Barang');
}

/** Contoh file impor: judul kolom yang sama dengan ekspor, ditambah tiga baris contoh. */
function contohExcel() {
  return bukuExcel([
    ['Dus Sepatu', 'Dus sepatu polos', '', 'Satuan', 'pcs', 'Kemasan', 2500, 0, '', '', 500, 100],
    ['Aulet Cream 40', 'Heels Aulet Cream 40', '8990001112223', 'Satuan', 'pasang', 'Heels', 85000, 149000, 'Dus Sepatu', '', 25, 5],
    ['Paket Aulet Bellina 40', 'Paket hemat 2 pasang', '', 'Bundle', 'paket', 'Paket', '', 279000, '', 'Aulet Cream 40 x1 + Bellina Black 40 x1', '', ''],
  ], 'Contoh');
}

// ---------- Excel khusus bundle ----------
// Satu baris per barang isi; SKU bundle yang sama ditulis berulang:
//   SKU Bundle | Nama Bundle | Harga Jual | Kode Isi | Jumlah Isi
//   C          | Paket hemat | 279000     | A        | 1
//   C          |             |            | B        | 1
// Isinya juga boleh ditulis satu baris di kolom "Isi Bundle": "A x1 + B x1".
const KOLOM_BUNDLE = ['SKU Bundle', 'Nama Bundle', 'Harga Jual', 'Kode Isi', 'Jumlah Isi'];

function bukuBundle(baris, nama) {
  const lembar = XLSX.utils.aoa_to_sheet([KOLOM_BUNDLE, ...baris]);
  lembar['!cols'] = [30, 30, 14, 30, 11].map((wch) => ({ wch }));
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, lembar, nama);
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

function contohBundleExcel() {
  return bukuBundle([
    ['Paket Aulet Bellina 40', 'Paket hemat 2 pasang', 279000, 'Aulet Cream 40', 1],
    ['Paket Aulet Bellina 40', '', '', 'Bellina Black 40', 1],
    ['Aulet Cream 40 Isi 3', 'Aulet Cream 40 tiga pasang', 399000, 'Aulet Cream 40', 3],
  ], 'Contoh');
}

/** Semua bundle yang ada, dalam bentuk yang sama dengan file impornya. */
function eksporBundleExcel(db, idPerusahaan = 0) {
  const baris = [];
  const p = parseInt(idPerusahaan, 10) || 0;
  for (const b of db.prepare("SELECT id, kode, nama, harga_jual FROM barang WHERE jenis = 'bundle' AND (? = 0 OR perusahaan_id = ?) ORDER BY kode").all(p, p)) {
    isiBundle(db, b.id).forEach((i, n) => baris.push(n === 0 ? [b.kode, b.nama && b.nama !== b.kode ? b.nama : '', b.harga_jual || '', i.kode, i.jumlah] : [b.kode, '', '', i.kode, i.jumlah]));
  }
  return bukuBundle(baris, 'Bundle');
}

/**
 * Buat atau perbarui bundle dari baris file: [{ sku, nama, harga_jual, kodeIsi, jumlahIsi, isiTeks }].
 * Tiap bundle berdiri sendiri: yang salah dilaporkan dan tidak mengubah apa pun, yang benar tetap masuk.
 * SKU yang sudah ada sebagai barang (misalnya terdaftar otomatis dari pesanan marketplace) dijadikan bundle.
 */
function imporBundle(db, baris, idPerusahaan) {
  const kumpulan = new Map();
  for (const b of baris.slice(0, 20000)) {
    const sku = teks(b.sku, 80);
    if (!sku) continue;
    const kunci = sku.toLowerCase();
    if (!kumpulan.has(kunci)) kumpulan.set(kunci, { sku, nama: '', harga_jual: undefined, isi: [] });
    const k = kumpulan.get(kunci);
    if (teks(b.nama, 120)) k.nama = teks(b.nama, 120);
    if (b.harga_jual !== undefined && b.harga_jual !== null && b.harga_jual !== '') k.harga_jual = b.harga_jual;
    if (teks(b.kodeIsi, 80)) k.isi.push({ kode: teks(b.kodeIsi, 80), jumlah: b.jumlahIsi === undefined || b.jumlahIsi === null || b.jumlahIsi === '' ? 1 : Number(b.jumlahIsi) });
    if (teks(b.isiTeks, 600)) k.isi.push(...bacaIsi(b.isiTeks));
  }
  const hasil = { bundle: 0, baru: 0, diubah: 0, galat: [] };
  for (const k of kumpulan.values()) {
    db.exec('SAVEPOINT impor_bundle');
    try {
      if (k.sku.includes('+')) throw new Error('kode bundle tidak boleh memakai tanda + (itu pemisah SKU gabungan di marketplace)');
      const lama = cariKode(db, k.sku, idPerusahaan);
      const id = lama ? lama.id : stok.pastikanBarang(db, k.sku, idPerusahaan);
      simpanRincian(db, id, { jenis: 'bundle', isi: k.isi, ...(k.harga_jual === undefined ? {} : { harga_jual: k.harga_jual }) });
      if (k.nama) db.prepare('UPDATE barang SET nama = ? WHERE id = ?').run(k.nama, id);
      db.exec('RELEASE impor_bundle');
      hasil.bundle++;
      if (lama) hasil.diubah++; else hasil.baru++;
    } catch (e) {
      db.exec('ROLLBACK TO impor_bundle');
      db.exec('RELEASE impor_bundle');
      if (hasil.galat.length < 20) hasil.galat.push(`${k.sku}: ${e.message}`);
    }
  }
  return hasil;
}

module.exports = { JENIS, KOLOM, KOLOM_BUNDLE, isiBundle, bacaIsi, simpanRincian, eksporExcel, contohExcel, contohBundleExcel, eksporBundleExcel, imporBundle };
