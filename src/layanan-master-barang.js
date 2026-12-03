// Master data barang: SATU jalur simpan untuk impor Excel (barang & bundle) dan tarik produk Desty,
// supaya SKU yang sama selalu menghasilkan data yang sama.
//   SKU       = kolom `barang.kode` (label "Nama Barang (SKU)"). Kunci pencocokan tunggal, tidak peka huruf besar/kecil.
//   Kode Item = kolom `barang.nama` (label "Kode Item"), misalnya "DG00001".
// Aturan umum: sel kosong tidak menimpa isian lama. Barang yang dihapus (soft delete) dan datang lagi hidup lagi.
// Kembaran yang sudah digabung (`digabung_ke`) tidak bisa diisi lagi.
// Aturan per sumber:
//   excel = semua kolom di KOLOM_BARANG (Harga Marketplace tidak bisa diimpor).
//   desty = hanya membuat barang baru (dengan satuan) dan memperbarui Harga Marketplace. Harga Jual, Kode Item,
//           HPP, stok, lokasi tidak pernah disentuh Desty. Foto dan isi bundle diurus pemanggilnya.
const stok = require('./layanan-stok');
const produk = require('./layanan-produk');
const XLSX = require('xlsx');
const { teks, angka } = require('./baca-file');

// [kunci, judul, wajib, contoh 1, contoh 2, penjelasan, judul lain yang juga dikenali]
// Urutan judul lain = prioritas. File gaya ERP berjudul "Kode Barang" + "Nama Barang": SKU = Nama Barang,
// Kode Item = Kode Barang (file seperti ini pernah membuat 1.103 barang kembar, 27 Nov 2026).
const KOLOM_BARANG = [
  ['sku', 'Nama Barang (SKU)', true, 'Aulet Cream 40 (contoh)', 'Dus Sepatu (contoh)', 'SKU persis seperti di marketplace / Desty. Kunci pencocokan: SKU yang sudah ada diperbarui, yang belum ada dibuat.', ['nama barang', 'kode', 'kode (sku)', 'sku', 'kode sku', 'kode barang']],
  ['barcode', 'Barcode', false, '8990001112223', '', 'Barcode kemasan untuk di-scan. Tidak boleh sama dengan barang lain.', ['kode barcode', 'barcode/sku']],
  ['kode_item', 'Kode Item', false, 'DG00001', 'ATK000001', 'Kode internal barang.', ['nama', 'kode item', 'kode barang']],
  ['jenis', 'Jenis', false, 'Satuan', 'Satuan', 'Satuan atau Bundle.', ['jenis barang']],
  ['satuan', 'Satuan', false, 'pasang', 'pcs', 'Misalnya pcs, pasang, paket.', []],
  ['kategori', 'Kategori', false, 'Heels', 'Kemasan', '', []],
  ['lokasi', 'Lokasi', false, 'GD-ASRM', '', 'Kode rak utama (harus sudah ada di menu Lokasi & Rak).', ['lokasi rak', 'rak']],
  ['modal', 'Harga Beli (HPP)', false, 85000, 2500, 'HPP per satuan. Setelah ada barang masuk, HPP dihitung ulang sebagai rata-rata.', ['modal', 'hpp', 'harga modal', 'harga beli', 'harga beli/hpp']],
  ['harga_jual', 'Harga Jual', false, 149000, 0, 'Harga jual di aplikasi (kasir). Tidak diubah oleh Desty.', []],
  ['kemasan', 'Kemasan', false, 'Dus Sepatu', '', 'Nama Barang (SKU) dus yang ikut berkurang tiap barang ini keluar.', ['dus', 'dus / kemasan']],
  ['isi', 'Isi Bundle', false, '', '', 'Untuk jenis Bundle: "SKU A x1 + SKU B x1".', ['isi']],
  ['stok', 'Stok', false, 25, 500, 'Hasil hitung fisik. Kosong = stok tidak diubah.', ['stok fisik', 'stok awal', 'qty']],
  ['min', 'Stok Minimum', false, 5, 100, '', ['stok min', 'min', 'minimum']],
];

const KOLOM_BUNDLE = [
  ['sku_bundle', 'Nama Barang (SKU) Bundle', true, 'Paket Aulet Bellina 40 (contoh)', 'Paket Aulet Bellina 40 (contoh)', 'SKU bundle. Ditulis berulang, satu baris per barang isi.', ['sku bundle', 'kode bundle', 'bundle']],
  ['kode_item', 'Kode Item Bundle', false, 'PKT00001', '', 'Cukup di baris pertama bundle.', ['nama bundle', 'nama']],
  ['harga_jual', 'Harga Jual', false, 279000, '', 'Cukup di baris pertama bundle.', []],
  ['sku_isi', 'Nama Barang (SKU) Isi', true, 'Aulet Cream 40', 'Bellina Black 40', 'SKU barang isi (harus sudah ada).', ['kode isi', 'isi produk', 'kode produk', 'produk isi']],
  ['jumlah_isi', 'Jumlah Isi', false, 1, 1, 'Kosong = 1.', ['jumlah', 'qty']],
];

const rapikanSku = (v) => teks(v).replace(/\s+/g, ' ').trim().slice(0, 80);
const ada = (v) => teks(v) !== '';
function angkaSah(v, nama) {
  if (!/[0-9]/.test(teks(v))) throw new Error(`${nama}: "${teks(v)}" bukan angka.`);
  return angka(v);
}

/** Barang ber-SKU ini di perusahaan itu, atau galat kalau SKU-nya tidak sah / milik kembaran yang sudah digabung. */
function cariUntukSimpan(db, isianSku, lingkup) {
  const sku = rapikanSku(isianSku);
  if (!sku) throw new Error('Nama Barang (SKU) wajib diisi.');
  if (sku.includes('+')) throw new Error('Nama Barang (SKU) tidak boleh memakai tanda + (itu pemisah SKU gabungan di marketplace).');
  const lama = stok.cariBarangMentah(db, sku, lingkup); // mentah: kode kembaran yang digabung harus ditolak, bukan diarahkan
  if (lama && lama.digabung_ke) {
    const tujuan = db.prepare('SELECT kode FROM barang WHERE id = ?').get(lama.digabung_ke);
    throw new Error(`SKU ini sudah digabung ke "${tujuan ? tujuan.kode : '?'}".`);
  }
  return { sku, lama };
}

const potret = (db, id) => JSON.stringify(stok.ambilBarang(db, id));

/**
 * Simpan satu barang. `isian` memakai kunci KOLOM_BARANG (+ `harga_marketplace` untuk Desty).
 * Mengembalikan { status: 'baru'|'diperbarui'|'sama', dipulihkan, stokLama?, stokBaru? }. Galat = baris salah.
 */
function simpanBarang(db, isian, { sumber = 'excel', lingkup, oleh = '' } = {}) {
  const { sku, lama } = cariUntukSimpan(db, isian.sku, lingkup);
  const id = lama ? lama.id : stok.pastikanBarang(db, sku, lingkup);
  const sebelum = lama ? potret(db, id) : '';
  const dipulihkan = lama ? stok.pulihkanBila(db, id, { sumber: sumber === 'desty' ? 'Desty' : 'impor Excel', oleh }) : false;
  const hasil = { status: lama ? 'sama' : 'baru', dipulihkan };

  if (sumber === 'desty') {
    if (!lama && ada(isian.satuan)) db.prepare('UPDATE barang SET satuan = ? WHERE id = ?').run(teks(isian.satuan).slice(0, 20).toLowerCase(), id);
    if (!lama) db.prepare('UPDATE barang SET nama = kode WHERE id = ?').run(id); // Kode Item belum diketahui
    if (ada(isian.harga_marketplace)) {
      const h = Math.round(angkaSah(isian.harga_marketplace, 'Harga Marketplace'));
      if (h > 0) db.prepare('UPDATE barang SET harga_marketplace = ? WHERE id = ?').run(h, id);
    }
  } else {
    const bundle = teks(isian.jenis).toLowerCase() === 'bundle';
    const ubah = {};
    if (ada(isian.kode_item)) ubah.nama = teks(isian.kode_item).slice(0, 120);
    if (ada(isian.modal) && !bundle) ubah.modal = angkaSah(isian.modal, 'Harga Beli (HPP)');
    if (ada(isian.min)) ubah.stok_min = Math.round(angkaSah(isian.min, 'Stok Minimum'));
    if (Object.keys(ubah).length) stok.ubahBarang(db, id, ubah);
    const rincian = {};
    for (const k of ['barcode', 'jenis', 'satuan', 'kategori', 'kemasan', 'isi']) if (ada(isian[k])) rincian[k] = teks(isian[k]);
    if (ada(isian.harga_jual)) rincian.harga_jual = angkaSah(isian.harga_jual, 'Harga Jual');
    if (Object.keys(rincian).length) produk.simpanRincian(db, id, rincian);
    if (ada(isian.lokasi)) {
      const l = db.prepare('SELECT id FROM lokasi WHERE kode = ? COLLATE NOCASE').get(teks(isian.lokasi));
      if (!l) throw new Error(`Lokasi "${teks(isian.lokasi)}" belum ada di menu Lokasi & Rak.`);
      db.prepare('UPDATE barang SET lokasi_id = ? WHERE id = ?').run(l.id, id);
    }
    if (ada(isian.stok) && !bundle) {
      const n = Math.round(angkaSah(isian.stok, 'Stok'));
      hasil.stokLama = stok.ambilBarang(db, id).stok;
      hasil.stokBaru = stok.stokOpname(db, id, { stok: n, catatan: 'Dari file impor' }, oleh).stok;
    }
  }
  if (lama && (dipulihkan || potret(db, id) !== sebelum)) hasil.status = 'diperbarui';
  return hasil;
}

/**
 * Simpan satu baris file bundle. Satu bundle ditulis di beberapa baris (satu per barang isi); `konteks.isi`
 * mengumpulkan isi yang sudah tersimpan di impor ini, sehingga isi bundle = semua baris yang benar.
 */
function simpanBundle(db, isian, { lingkup, oleh = '' } = {}, konteks = {}) {
  const { sku, lama } = cariUntukSimpan(db, isian.sku_bundle, lingkup);
  const skuIsi = rapikanSku(isian.sku_isi);
  if (!skuIsi) throw new Error('Nama Barang (SKU) Isi wajib diisi.');
  const jumlah = ada(isian.jumlah_isi) ? Math.round(angkaSah(isian.jumlah_isi, 'Jumlah Isi')) : 1;
  konteks.isi = konteks.isi || new Map();
  const kunci = sku.toLowerCase();
  const isiBaru = [...(konteks.isi.get(kunci) || []), { kode: skuIsi, jumlah }];
  const id = lama ? lama.id : stok.pastikanBarang(db, sku, lingkup);
  const sebelum = lama ? potret(db, id) + JSON.stringify(produk.isiBundle(db, id)) : '';
  const dipulihkan = lama ? stok.pulihkanBila(db, id, { sumber: 'impor Bundle', oleh }) : false;
  produk.simpanRincian(db, id, { jenis: 'bundle', isi: isiBaru, ...(ada(isian.harga_jual) ? { harga_jual: angkaSah(isian.harga_jual, 'Harga Jual') } : {}) });
  if (ada(isian.kode_item)) db.prepare('UPDATE barang SET nama = ? WHERE id = ?').run(teks(isian.kode_item).slice(0, 120), id);
  konteks.isi.set(kunci, isiBaru); // baru dicatat setelah berhasil: baris yang gagal tidak ikut menjadi isi
  const sesudah = potret(db, id) + JSON.stringify(produk.isiBundle(db, id));
  return { status: !lama ? 'baru' : (dipulihkan || sesudah !== sebelum ? 'diperbarui' : 'sama'), dipulihkan };
}

/**
 * Urutan proses baris file barang: barang biasa dulu, lalu yang memakai dus, lalu bundle. Dus dan isi bundle
 * yang ditulis di baris bawah tetap ditemukan. Nomor baris di laporan tetap nomor baris di file.
 */
function urutkanBaris(baris) {
  const tingkat = (b) => (teks(b.isi.jenis).toLowerCase() === 'bundle' || ada(b.isi.isi) ? 2 : ada(b.isi.kemasan) ? 1 : 0);
  return [...baris].sort((x, y) => tingkat(x) - tingkat(y) || x.baris - y.baris);
}


// ---------- Ekspor: judul dan urutan kolom sama dengan file impor (bisa diisi lalu diunggah lagi) ----------
const NAMA_JENIS = { satuan: 'Satuan', bundle: 'Bundle' };
const tulisIsi = (isi) => (isi || []).map((i) => `${i.kode} x${i.jumlah}`).join(' + ');
function buku(judul, baris, nama) {
  const lembar = XLSX.utils.aoa_to_sheet([judul, ...baris]);
  lembar['!cols'] = judul.map((j) => ({ wch: Math.max(12, String(j).length + 4) }));
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(b, lembar, nama);
  return XLSX.write(b, { type: 'buffer', bookType: 'xlsx' });
}
/** Kode Item yang hanya mengulang SKU dianggap kosong. */
const kodeItem = (b) => (b.nama && String(b.nama).toLowerCase() !== String(b.kode).toLowerCase() ? b.nama : '');

/** Seluruh master barang (perusahaan yang dibuka) sebagai file Excel. Harga Marketplace ikut ditampilkan, tidak dibaca saat impor. */
function eksporBarang(db, idPerusahaan = 0) {
  const nilai = (b) => ({
    sku: b.kode, barcode: b.barcode || '', kode_item: kodeItem(b), jenis: NAMA_JENIS[b.jenis] || 'Satuan', satuan: b.satuan || 'pcs',
    kategori: b.kategori || '', lokasi: b.lokasi || '', modal: b.jenis === 'bundle' ? '' : b.modal, harga_jual: b.harga_jual || 0,
    kemasan: b.kemasan || '', isi: tulisIsi(b.isi), stok: b.jenis === 'bundle' ? '' : b.stok, min: b.stok_min,
  });
  const baris = stok.daftarStok(db, { denganModal: true, perusahaan: idPerusahaan }).baris
    .map((b) => [...KOLOM_BARANG.map((k) => nilai(b)[k[0]]), b.harga_marketplace || '']);
  return buku([...KOLOM_BARANG.map((k) => k[1]), 'Harga Marketplace'], baris, 'Barang');
}

/** Semua bundle sebagai file Excel, satu baris per barang isi. */
function eksporBundle(db, idPerusahaan = 0) {
  const p = parseInt(idPerusahaan, 10) || 0;
  const baris = [];
  for (const b of db.prepare("SELECT id, kode, nama, harga_jual FROM barang WHERE jenis = 'bundle' AND digabung_ke IS NULL AND dihapus_pada IS NULL AND (? = 0 OR perusahaan_id = ?) ORDER BY kode").all(p, p)) {
    produk.isiBundle(db, b.id).forEach((i, n) => baris.push(n === 0 ? [b.kode, kodeItem(b), b.harga_jual || '', i.kode, i.jumlah] : [b.kode, '', '', i.kode, i.jumlah]));
  }
  return buku(KOLOM_BUNDLE.map((k) => k[1]), baris, 'Bundle');
}

module.exports = { KOLOM_BARANG, KOLOM_BUNDLE, rapikanSku, simpanBarang, simpanBundle, urutkanBaris, eksporBarang, eksporBundle };
