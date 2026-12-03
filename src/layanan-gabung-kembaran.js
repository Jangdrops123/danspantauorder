// Penggabungan barang kembar akibat file yang diunggah dengan kolom terbalik (27 Nov 2026, "Produk Asrama ERP.xlsx").
// Pasangan: barang A berkode Kode Item (mis. "DG00001", Kode Item-nya berisi SKU) dan barang B berkode SKU
// (mis. "Chx Merah 39", Kode Item-nya "DG00001"), di perusahaan yang sama.
//   - B DIPERTAHANKAN: pesanan dan riwayat stok menempel di sini.
//   - Isi A disalin ke B hanya kalau isian B masih kosong. Satuan A selalu dipakai (unggahan terakhir).
//   - A tidak dihapus: dinonaktifkan, ditandai `digabung_ke = B`, barcodenya dikosongkan (dicatat di riwayat).
//   - Pasangan dilewati kalau A sudah dipakai di mana pun (stok, dokumen, bundle, dus) atau ada isian yang bertentangan.
const { transaksi } = require('./db');
const riwayat = require('./riwayat');

const POLA_KODE_ITEM = /^[A-Z]{2,5}\d{3,}$/;
const DISALIN = ['barcode', 'harga_jual', 'lokasi_id', 'kategori', 'stok_min', 'modal', 'foto'];
// Tabel yang merujuk barang. Kalau A muncul di salah satunya, A sudah "dipakai" dan tidak boleh dinonaktifkan diam-diam.
const RUJUKAN = [['mutasi_stok', 'barang_id', 'riwayat stok'], ['modal_pesanan', 'barang_id', 'HPP pesanan'], ['terima_item', 'barang_id', 'barang masuk'],
  ['opname_item', 'barang_id', 'stok opname'], ['rijek', 'barang_id', 'barang rijek'], ['bundle_isi', 'barang_id', 'isi bundle'], ['bundle_isi', 'bundle_id', 'bundle'],
  ['kebutuhan_pesanan', 'barang_id', 'pesanan'], ['kemasan_pesanan', 'barang_id', 'dus pesanan'], ['pengajuan_item', 'barang_id', 'pengajuan'],
  ['po_item', 'barang_id', 'PO'], ['retur_beli_item', 'barang_id', 'retur pemasok'], ['transfer_stok_item', 'barang_dari_id', 'transfer stok'],
  ['transfer_stok_item', 'barang_ke_id', 'transfer stok'], ['pos_jual_item', 'barang_id', 'penjualan kasir'], ['pos_keluar', 'barang_id', 'kasir'],
  ['barang', 'kemasan_id', 'dus barang lain']];

const kosong = (v) => v === null || v === undefined || v === '' || v === 0;
const sama = (x, y) => String(x).trim().toLowerCase() === String(y).trim().toLowerCase();

/** Semua pasangan kembar beserta alasan dilewati (null = siap digabung). Tidak menulis apa pun. */
function cariPasangan(db) {
  const semua = db.prepare('SELECT * FROM barang WHERE digabung_ke IS NULL').all();
  const peta = new Map(semua.map((b) => [`${b.perusahaan_id}|${String(b.kode).toLowerCase()}`, b]));
  const hasil = [];
  for (const a of semua) {
    if (!POLA_KODE_ITEM.test(a.kode) || !a.nama) continue;
    const b = peta.get(`${a.perusahaan_id}|${String(a.nama).toLowerCase()}`);
    if (!b || b.id === a.id || !sama(b.nama, a.kode)) continue;
    hasil.push({ a, b, alasanLewati: alasanLewati(db, a, b) });
  }
  return hasil;
}

function alasanLewati(db, a, b) {
  for (const [tabel, kolom, apa] of RUJUKAN) {
    if (db.prepare(`SELECT 1 AS x FROM ${tabel} WHERE ${kolom} = ? LIMIT 1`).get(a.id)) return `${a.kode} sudah dipakai di ${apa}`;
  }
  const beda = DISALIN.filter((k) => !kosong(a[k]) && !kosong(b[k]) && !sama(a[k], b[k]));
  return beda.length ? `${beda.join(', ')} berbeda` : null;
}

/** Barang ber-pola Kode Item di kolom SKU yang tidak punya kembaran (hanya didaftar, tidak diubah). */
function tanpaKembaran(db, pasangan) {
  const punya = new Set(pasangan.map((p) => p.a.id));
  return db.prepare('SELECT id, kode FROM barang WHERE digabung_ke IS NULL').all()
    .filter((b) => POLA_KODE_ITEM.test(b.kode) && !punya.has(b.id)).map((b) => b.kode);
}

/** Gabungkan semua pasangan yang siap, dalam satu transaksi. */
function gabung(db, { oleh = '' } = {}) {
  return transaksi(db, () => {
    const pasangan = cariPasangan(db);
    const dilewati = [];
    let digabung = 0;
    for (const { a, b, alasanLewati: alasan } of pasangan) {
      if (alasan) { dilewati.push({ a: a.kode, b: b.kode, alasan }); continue; }
      // Barcode A dilepas dulu supaya tidak ada dua barang dengan barcode yang sama.
      db.prepare('UPDATE barang SET aktif = 0, digabung_ke = ?, barcode = NULL WHERE id = ?').run(b.id, a.id);
      const ubah = Object.fromEntries(DISALIN.filter((k) => kosong(b[k]) && !kosong(a[k])).map((k) => [k, a[k]]));
      if (a.satuan) ubah.satuan = a.satuan;
      const kolom = Object.keys(ubah);
      if (kolom.length) db.prepare(`UPDATE barang SET ${kolom.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...kolom.map((k) => ubah[k]), b.id);
      db.prepare('INSERT OR IGNORE INTO barang_lokasi_lain (barang_id, lokasi_id) SELECT ?, lokasi_id FROM barang_lokasi_lain WHERE barang_id = ?').run(b.id, a.id);
      riwayat.catat(db, oleh, 'Gabung barang kembar', `${a.kode} → ${b.kode}${a.barcode ? ` · barcode ${a.barcode}` : ''}`);
      digabung++;
    }
    return { digabung, dilewati, tanpaKembaran: tanpaKembaran(db, pasangan) };
  });
}

module.exports = { cariPasangan, gabung, POLA_KODE_ITEM };
