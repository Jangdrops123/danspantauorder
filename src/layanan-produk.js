// Master data produk: rincian di luar kode, nama, HPP, dan stok (yang diurus layanan-stok.js).
//   barcode    = barcode kemasan pabrik untuk di-scan kasir (boleh kosong, tidak boleh kembar)
//   jenis      = satuan | bundle. Bundle = satu kode jual berisi beberapa barang; tidak punya stok sendiri.
//   satuan, kategori, harga_jual
//   kemasan    = dus (barang lain di daftar stok) yang ikut berkurang satu tiap barang ini keluar untuk pesanan
const XLSX = require('xlsx');
const stok = require('./layanan-stok');

const JENIS = { satuan: 'Satuan', bundle: 'Bundle' };
const teks = require('./teks');
/** Barang lain di PERUSAHAAN YANG SAMA (dus dan isi bundle tidak boleh menyeberang perusahaan). */
const cariKode = async (db, kode, idPerusahaan) => stok.cariBarang(db, teks(kode, 80), idPerusahaan);

/** Isi bundle: [{ barang_id, kode, jumlah }]. */
async function isiBundle(db, id) {
  return db.prepare('SELECT i.barang_id, b.kode, i.jumlah FROM bundle_isi i JOIN barang b ON b.id = i.barang_id WHERE i.bundle_id = ? ORDER BY i.urut').all(id);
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
async function periksaIsi(db, b, isi) {
  const daftar = bacaIsi(isi);
  if (!daftar.length) throw new Error('Bundle harus punya isi, minimal satu barang.');
  if (daftar.length > 20) throw new Error('Isi bundle maksimal 20 jenis barang.');
  const rapi = new Map();
  for (const x of daftar) {
    const c = await cariKode(db, x.kode, b.perusahaan_id);
    if (!c) throw new Error(`Isi bundle "${x.kode}" belum ada di daftar barang.`);
    if (c.id === b.id) throw new Error('Bundle tidak bisa berisi dirinya sendiri.');
    if (c.jenis === 'bundle') throw new Error(`"${c.kode}" adalah bundle. Isi bundle harus barang satuan.`);
    if (!Number.isInteger(x.jumlah) || x.jumlah < 1 || x.jumlah > 1000) throw new Error(`Jumlah "${c.kode}" di dalam bundle harus angka bulat 1 sampai 1000.`);
    rapi.set(c.id, (rapi.get(c.id) || 0) + x.jumlah);
  }
  const lama = new Map((await isiBundle(db, b.id)).map((i) => [i.barang_id, i.jumlah]));
  const sama = lama.size === rapi.size && [...rapi].every(([id, n]) => lama.get(id) === n);
  // Isi boleh diubah kapan saja: pesanan yang barangnya sudah keluar memakai catatan saat keluar, bukan isi yang baru.
  return sama ? null : rapi;
}

async function tulisIsiBaru(db, idBundle, rapi) {
  await db.prepare('DELETE FROM bundle_isi WHERE bundle_id = ?').run(idBundle);
  const tambah = db.prepare('INSERT INTO bundle_isi (bundle_id, barang_id, jumlah) VALUES (?, ?, ?)');
  for (const [id, n] of rapi) await tambah.run(idBundle, id, n);
}

/**
 * Simpan rincian satu barang. Kolom yang tidak dikirim (undefined) tidak diubah.
 * Dipanggil setelah master.simpanBarang / stok.ubahBarang, di dalam transaksi yang sama.
 */
async function simpanRincian(db, id, isian = {}) {
  return stok.denganKunciBarang(db, id, async () => {
    const b = await db.prepare('SELECT * FROM barang WHERE id = ?').get(id);
    if (!b) throw new Error('Barang tidak ditemukan.');
    const baru = {};
    if (isian.barcode !== undefined) {
      const bc = teks(isian.barcode, 60);
      if (bc && await db.prepare('SELECT 1 AS x FROM barang WHERE lower(barcode) = lower(?::text) AND id <> ? AND perusahaan_id IS NOT DISTINCT FROM ?').get(bc, id, b.perusahaan_id)) throw new Error(`Barcode "${bc}" sudah dipakai barang lain.`);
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
        if (await db.prepare('SELECT 1 AS x FROM mutasi_stok WHERE barang_id = ? AND order_id IS NULL LIMIT 1').get(id)) throw new Error('Barang ini sudah punya riwayat stok sendiri (barang masuk atau hitung fisik), jadi tidak bisa dijadikan bundle. Buat kode baru untuk bundlenya.');
        if (await db.prepare('SELECT 1 AS x FROM bundle_isi WHERE barang_id = ? LIMIT 1').get(id)) throw new Error('Barang ini menjadi isi bundle lain, jadi tidak bisa dijadikan bundle.');
        if (await db.prepare('SELECT 1 AS x FROM barang WHERE kemasan_id = ? LIMIT 1').get(id)) throw new Error('Barang ini dipakai sebagai dus barang lain, jadi tidak bisa dijadikan bundle.');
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
        const d = await cariKode(db, k, b.perusahaan_id);
        if (!d) throw new Error(`Dus / kemasan "${k}" belum ada di daftar barang. Tambahkan dulu sebagai barang.`);
        if (d.id === id) throw new Error('Barang tidak bisa menjadi dus untuk dirinya sendiri.');
        if (d.jenis === 'bundle') throw new Error('Dus / kemasan harus barang satuan, bukan bundle.');
        baru.kemasan_id = d.id;
      }
    }

    // Isi bundle diperiksa SEBELUM ada yang ditulis, supaya isian yang salah tidak meninggalkan perubahan separuh jalan.
    let isiBaru = null;
    if (jenis === 'bundle') {
      if (isian.isi !== undefined) isiBaru = await periksaIsi(db, b, isian.isi);
      else if (!(await isiBundle(db, id)).length) throw new Error('Bundle harus punya isi, minimal satu barang.');
    }

    const kolom = Object.keys(baru);
    if (kolom.length) await db.prepare(`UPDATE barang SET ${kolom.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...kolom.map((k) => baru[k]), id);

    if (jenis === 'bundle') {
      if (isiBaru) await tulisIsiBaru(db, id, isiBaru);
      await db.prepare('UPDATE barang SET modal = 0 WHERE id = ?').run(id); // HPP bundle dihitung dari isinya
    } else await db.prepare('DELETE FROM bundle_isi WHERE bundle_id = ?').run(id);
  });
}

// ---------- Excel: ekspor (impornya lewat Upload Massal, jenis barang dan bundle) ----------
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
async function eksporExcel(db, idPerusahaan = 0) {
  return bukuExcel((await stok.daftarStok(db, { denganModal: true, perusahaan: idPerusahaan })).baris.map((b) => [
    b.kode, b.nama, b.barcode || '', JENIS[b.jenis] || 'Satuan', b.satuan || 'pcs', b.kategori || '',
    b.jenis === 'bundle' ? '' : b.modal, b.harga_jual || 0, b.kemasan || '', tulisIsi(b.isi), b.jenis === 'bundle' ? '' : b.stok, b.stok_min,
  ]), 'Barang');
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

/** Semua bundle yang ada, dalam bentuk yang sama dengan file impornya. */
async function eksporBundleExcel(db, idPerusahaan = 0) {
  const baris = [];
  const p = parseInt(idPerusahaan, 10) || 0;
  for (const b of await db.prepare("SELECT id, kode, nama, harga_jual FROM barang WHERE jenis = 'bundle' AND (? = 0 OR perusahaan_id = ?) ORDER BY kode").all(p, p)) {
    (await isiBundle(db, b.id)).forEach((i, n) => baris.push(n === 0 ? [b.kode, b.nama && b.nama !== b.kode ? b.nama : '', b.harga_jual || '', i.kode, i.jumlah] : [b.kode, '', '', i.kode, i.jumlah]));
  }
  return bukuBundle(baris, 'Bundle');
}

module.exports = { JENIS, KOLOM, KOLOM_BUNDLE, isiBundle, bacaIsi, simpanRincian, eksporExcel, eksporBundleExcel };
