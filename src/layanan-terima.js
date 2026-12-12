// Barang Masuk (penerimaan barang): satu dokumen untuk satu kedatangan, berisi banyak barang.
//   draf    -> masih bisa diubah, stok BELUM bertambah, belum punya nomor
//   selesai -> sudah diposting: stok bertambah, HPP dihitung ulang (rata-rata) dari harga beli, dapat nomor dokumen
//   batal   -> draf yang dibuang, atau dokumen selesai yang dibatalkan (stoknya dikurangi lagi)
const { transaksi, kunciBaris } = require('./db');
const { sekarang, hariIni, syaratTanggal } = require('./waktu');
const stok = require('./layanan-stok');
const { nomorBerikut } = require('./penomoran');
const po = require('./layanan-po');
const perusahaan = require('./layanan-perusahaan');

const SUMBER = {
  pembelian: 'Pembelian dari pemasok',
  produksi: 'Hasil produksi',
  pindahan: 'Pindahan dari gudang lain',
  lainnya: 'Lainnya',
};
const teks = require('./teks');

function tanggalSah(t) {
  const s = String(t || '');
  if (!s) return hariIni();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new Error('Tanggal tidak sah.');
  return s;
}

async function ambilKepala(db, id) {
  const t = await db.prepare('SELECT * FROM terima WHERE id = ?').get(id);
  if (!t) throw new Error('Dokumen barang masuk tidak ditemukan.');
  return t;
}

async function detail(db, id, { denganHarga = false } = {}) {
  const t = await ambilKepala(db, id);
  // luar_po: dokumen untuk PO, tapi barangnya tidak ada di PO itu (dihitung dari po_item, tidak disimpan).
  t.items = await db.prepare(`SELECT i.barang_id, b.kode, b.nama, i.jumlah, i.harga,
      (SELECT l.kode FROM lokasi l WHERE l.id = b.lokasi_id) AS lokasi,
      (?::bigint IS NOT NULL AND NOT EXISTS (SELECT 1 FROM po_item p WHERE p.po_id = ?::bigint AND p.barang_id = i.barang_id)) AS luar_po
    FROM terima_item i JOIN barang b ON b.id = i.barang_id WHERE i.terima_id = ? ORDER BY i.id`).all(t.po_id, t.po_id, id);
  for (const i of t.items) i.luar_po = !!i.luar_po; // lapisan db mengembalikan 1/0
  t.total_pcs = t.items.reduce((s, i) => s + i.jumlah, 0);
  if (denganHarga) t.total_nilai = t.items.reduce((s, i) => s + i.jumlah * (i.harga || 0), 0);
  else { for (const i of t.items) delete i.harga; delete t.catatan_harga; }
  t.nama_sumber = SUMBER[t.sumber] || t.sumber;
  // ke: kedatangan ke-berapa untuk PO-nya (dokumen batal tidak dihitung), sama dengan urutan di halaman PO.
  t.ke = t.po_id && t.status !== 'batal' ? Number((await db.prepare("SELECT COUNT(*) AS n FROM terima WHERE po_id = ? AND status <> 'batal' AND id <= ?").get(t.po_id, t.id)).n) : null;
  t.nomor_po = t.po_id ? (await db.prepare('SELECT nomor FROM po WHERE id = ?').get(t.po_id) || {}).nomor : null;
  return t;
}

async function daftar(db, { status = '', cari = '', dari = '', sampai = '', denganHarga = false, perusahaan: idP = 0 } = {}) {
  const syarat = []; const nilai = [];
  if (parseInt(idP, 10) > 0) { syarat.push('t.perusahaan_id = ?'); nilai.push(parseInt(idP, 10)); }
  syaratTanggal('t.tanggal', dari, sampai, syarat, nilai);
  if (['draf', 'selesai', 'batal'].includes(status)) { syarat.push('t.status = ?'); nilai.push(status); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) {
    syarat.push(`(t.nomor ILIKE ? ESCAPE '' OR t.pemasok ILIKE ? ESCAPE '' OR t.referensi ILIKE ? ESCAPE ''
      OR EXISTS (SELECT 1 FROM terima_item i JOIN barang b ON b.id = i.barang_id WHERE i.terima_id = t.id AND b.kode ILIKE ? ESCAPE ''))`);
    nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`, `%${kata}%`);
  }
  const baris = await db.prepare(`SELECT t.id, t.nomor, t.tanggal, t.sumber, t.pemasok, t.referensi, t.status, t.dibuat_oleh, t.diposting_oleh,
      (SELECT nomor FROM po WHERE po.id = t.po_id) AS nomor_po,
      (SELECT COUNT(*) FROM terima_item i WHERE i.terima_id = t.id) AS jenis,
      (SELECT COALESCE(SUM(i.jumlah), 0) FROM terima_item i WHERE i.terima_id = t.id) AS total_pcs,
      (SELECT COALESCE(SUM(i.jumlah * COALESCE(i.harga, 0)), 0) FROM terima_item i WHERE i.terima_id = t.id) AS total_nilai
    FROM terima t ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''} ORDER BY t.id DESC LIMIT 5000`).all(...nilai);
  for (const b of baris) {
    b.nama_sumber = SUMBER[b.sumber] || b.sumber;
    if (!denganHarga) delete b.total_nilai;
  }
  return baris;
}

/**
 * Rapikan daftar barang dari formulir: [{ kode, jumlah, harga }]. Kode yang belum terdaftar dibuat
 * sebagai barang baru. Barang yang sama ditulis dua kali digabung.
 */
async function rapikanItem(db, items, hargaLama, bolehHarga, milik) {
  if (!Array.isArray(items) || !items.length) throw new Error('Isi minimal satu barang.');
  if (items.length > 500) throw new Error('Maksimal 500 baris barang dalam satu dokumen.');
  const hasil = new Map();
  for (const it of items) {
    const mentah = String((it && it.kode) || '');
    if (!mentah.trim()) continue;
    const kode = stok.pecahSku(mentah)[0];
    if (!kode || mentah.includes('+') || kode.length > 80) throw new Error(`Kode barang "${mentah}" tidak sah (tanpa tanda +, maksimal 80 karakter).`);
    const jumlah = Number(it.jumlah);
    if (!Number.isInteger(jumlah) || jumlah <= 0 || jumlah > 100000) throw new Error(`Jumlah untuk "${kode}" harus angka bulat lebih dari 0.`);
    const idBarang = await stok.pastikanBarang(db, kode, milik);
    let harga = null;
    if (bolehHarga) {
      if (it.harga !== undefined && it.harga !== null && it.harga !== '') {
        harga = Math.round(Number(it.harga));
        if (!(harga > 0)) throw new Error(`Harga beli untuk "${kode}" harus lebih dari 0, atau kosongkan.`);
      }
    } else if (hargaLama.has(idBarang)) harga = hargaLama.get(idBarang); // akun tanpa akses harga tidak menghapus harga yang sudah diisi
    const ada = hasil.get(idBarang);
    hasil.set(idBarang, { jumlah: (ada ? ada.jumlah : 0) + jumlah, harga: harga ?? (ada ? ada.harga : null) });
  }
  if (!hasil.size) throw new Error('Isi minimal satu barang.');
  return hasil;
}

/**
 * Simpan draf baru (id kosong) atau ubah draf yang ada. Mengembalikan id dokumen.
 * Kalau `po_id` diisi, dokumen ini memenuhi PO itu: asalnya pasti pembelian, pemasoknya mengikuti PO,
 * dan harga beli yang dikosongkan diisi harga PO (termasuk untuk akun yang tidak boleh melihat harga).
 */
async function simpanDraf(db, id, isian, oleh = '', { bolehHarga = false } = {}) {
  const idPo = parseInt(isian.po_id, 10) || null;
  return transaksi(db, async () => {
    await kunciBaris(db, 'po', idPo ? [idPo] : []); // urut abjad: po lalu terima; status PO dibaca di bawah kunci
    await kunciBaris(db, 'terima', parseInt(id, 10) ? [parseInt(id, 10)] : []);
    let hargaDariPo = new Map();
    // Dokumen untuk PO mengikuti perusahaan PO-nya; selain itu perusahaan yang sedang dibuka.
    let milik = idPo ? null : await perusahaan.untukDokumen(db, isian.perusahaan_id);
    if (idPo) {
      const p = await po.ambilKepala(db, idPo);
      milik = p.perusahaan_id || await perusahaan.utama(db);
      if (parseInt(isian.perusahaan_id, 10) && parseInt(isian.perusahaan_id, 10) !== milik) throw new Error('PO itu milik perusahaan lain.');
      if (!['dipesan', 'sebagian'].includes(p.status)) throw new Error('PO itu tidak sedang menunggu barang (belum dipesan, sudah selesai, atau dibatalkan).');
      hargaDariPo = await po.hargaPo(db, idPo);
      isian = { ...isian, sumber: 'pembelian', pemasok: isian.pemasok || (await db.prepare('SELECT nama FROM pemasok WHERE id = ?').get(p.pemasok_id) || {}).nama };
    }
    if (!SUMBER[isian.sumber]) throw new Error('Pilih asal barang.');
    const tanggal = tanggalSah(isian.tanggal);
    let idDok = parseInt(id, 10) || 0;
    const hargaLama = new Map();
    if (idDok) {
      if ((await ambilKepala(db, idDok)).status !== 'draf') throw new Error('Dokumen ini sudah diposting atau dibatalkan, tidak bisa diubah.');
      if (!idPo) milik = (await ambilKepala(db, idDok)).perusahaan_id || milik; // draf tetap milik perusahaan pembuatnya
      for (const i of await db.prepare('SELECT barang_id, harga FROM terima_item WHERE terima_id = ?').all(idDok)) hargaLama.set(i.barang_id, i.harga);
    }
    const items = await rapikanItem(db, isian.items, hargaLama, bolehHarga, milik);
    for (const [idBarang, it] of items) if (!it.harga && hargaDariPo.get(idBarang)) it.harga = hargaDariPo.get(idBarang);
    const kepala = [tanggal, isian.sumber, teks(isian.pemasok, 80), teks(isian.referensi, 60), teks(isian.catatan, 300)];
    if (idDok) {
      await db.prepare('UPDATE terima SET tanggal = ?, sumber = ?, pemasok = ?, referensi = ?, catatan = ?, po_id = ?, perusahaan_id = ? WHERE id = ?').run(...kepala, idPo, milik, idDok);
      await db.prepare('DELETE FROM terima_item WHERE terima_id = ?').run(idDok);
    } else {
      idDok = Number((await db.prepare(`INSERT INTO terima (tanggal, sumber, pemasok, referensi, catatan, po_id, status, dibuat_oleh, dibuat, perusahaan_id)
        VALUES (?, ?, ?, ?, ?, ?, 'draf', ?, ?, ?)`).run(...kepala, idPo, oleh, sekarang(), milik)).lastInsertRowid);
    }
    const tambah = db.prepare('INSERT INTO terima_item (terima_id, barang_id, jumlah, harga) VALUES (?, ?, ?, ?)');
    for (const [idBarang, it] of items) await tambah.run(idDok, idBarang, it.jumlah, it.harga);
    return idDok;
  });
}

const rupiah = (n) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

/**
 * Barang di dokumen ini yang harga belinya BERBEDA dari pembandingnya:
 *   - harga di PO (kalau dokumen ini memenuhi PO dan barangnya ada di PO itu), atau
 *   - harga beli pada kedatangan terakhir, atau HPP sekarang kalau belum pernah dibeli.
 * Tiap baris menyertakan HPP sebelum dan sesudah (rata-rata), supaya akibatnya terlihat sebelum diposting.
 */
async function bedaHarga(db, id) {
  const t = await ambilKepala(db, id);
  const dariPo = t.po_id ? await po.hargaPo(db, t.po_id) : new Map();
  const hasil = [];
  for (const i of await db.prepare('SELECT barang_id, jumlah, harga FROM terima_item WHERE terima_id = ? ORDER BY id').all(id)) {
    if (!i.harga) continue;
    const b = await stok.ambilBarang(db, i.barang_id);
    let lama = 0; let sumber = '';
    if (dariPo.get(i.barang_id)) { lama = dariPo.get(i.barang_id); sumber = 'harga di PO'; }
    else if (b.harga_beli_terakhir > 0) { lama = b.harga_beli_terakhir; sumber = 'pembelian terakhir'; }
    else if (b.modal > 0) { lama = b.modal; sumber = 'HPP sekarang'; }
    if (!lama || lama === i.harga) continue;
    hasil.push({ kode: b.kode, jumlah: i.jumlah, hargaLama: lama, hargaBaru: i.harga, sumber, stok: b.stok, hppLama: b.modal, hppBaru: stok.rataRata(b.stok, b.modal, i.jumlah, i.harga) });
  }
  return hasil;
}

/** Kunci PO lalu dokumen (urut abjad), lalu baca ulang dokumennya. Id PO dibaca dulu tanpa kunci. */
async function kunciDokumen(db, id) {
  const awal = await db.prepare('SELECT po_id FROM terima WHERE id = ?').get(id);
  await kunciBaris(db, 'po', awal && awal.po_id ? [awal.po_id] : []);
  await kunciBaris(db, 'terima', id);
  const t = await ambilKepala(db, id);
  if (t.po_id && t.po_id !== (awal && awal.po_id)) await kunciBaris(db, 'po', t.po_id); // jarang: draf dipindah PO di antara baca dan kunci
  return t;
}

/** Barang di satu dokumen barang masuk, untuk dikunci di awal alur posting / batal. */
async function idBarangDokumen(db, id) {
  return (await db.prepare('SELECT barang_id FROM terima_item WHERE terima_id = ?').all(id)).map((i) => i.barang_id);
}

/**
 * Posting: stok bertambah, HPP dihitung ulang (rata-rata) dari harga beli yang diisi, dokumen mendapat nomor.
 * Kalau ada harga beli yang berbeda dari pembandingnya dan `setujuHarga` = false, TIDAK ada yang diposting:
 * yang dikembalikan { perluSetuju: true, beda: [...] } untuk ditampilkan dan disetujui dulu.
 * Akun yang tidak boleh melihat harga (`bolehHarga` = false) tidak bisa menyetujui perubahan harga.
 */
async function posting(db, id, oleh = '', { setujuHarga = true, bolehHarga = true } = {}) {
  // Cek yang sama dijalankan dua kali: di luar hanya supaya nomor tidak terbuang (nomor diambil di luar tx),
  // lalu di bawah kunci atas dokumen dan harga yang dibaca ulang; yang dipakai hanya hasil bacaan di bawah kunci.
  const periksa = async (t) => {
    if (t.status !== 'draf') throw new Error('Dokumen ini sudah diposting atau dibatalkan.');
    const beda = await bedaHarga(db, id);
    if (beda.length && !bolehHarga) throw new Error(`Harga beli ${beda.length} barang di dokumen ini berbeda dari harga sebelumnya. Dokumen ini harus diposting oleh akun yang boleh melihat harga.`);
    return beda;
  };
  const awal = await ambilKepala(db, id);
  const bedaAwal = await periksa(awal);
  if (bedaAwal.length && !setujuHarga) return { perluSetuju: true, beda: bedaAwal };
  const nomor = await nomorBerikut(db, 'penerimaan', awal.tanggal);
  return transaksi(db, async () => {
    const t = await kunciDokumen(db, id);
    await kunciBaris(db, 'barang', await idBarangDokumen(db, id)); // harga pembanding (HPP, harga beli terakhir) dibaca di bawah kunci
    const beda = await periksa(t);
    if (beda.length && !setujuHarga) return { perluSetuju: true, beda };
    const idPo = t.po_id;
    const keterangan = [nomor, t.pemasok || SUMBER[t.sumber]].filter(Boolean).join(' · ');
    const catatSebelum = db.prepare('UPDATE terima_item SET modal_sebelum = ?, harga_terakhir_sebelum = ? WHERE id = ?');
    const catatSesudah = db.prepare('UPDATE terima_item SET modal_sesudah = ? WHERE id = ?');
    for (const i of await db.prepare('SELECT id, barang_id, jumlah, harga FROM terima_item WHERE terima_id = ? ORDER BY id').all(id)) {
      // Keadaan sebelum dokumen ini diingat, supaya bisa dikembalikan kalau dokumennya dibatalkan.
      if (i.harga) { const b = await stok.ambilBarang(db, i.barang_id); await catatSebelum.run(b.modal, b.harga_beli_terakhir ?? null, i.id); }
      const sesudah = await stok.stokMasuk(db, i.barang_id, { jumlah: i.jumlah, catatan: keterangan, modal: i.harga || undefined }, oleh);
      if (i.harga) await catatSesudah.run(sesudah.modal, i.id);
    }
    const catatanHarga = beda.length
      ? `Perubahan harga beli disetujui ${oleh || 'sistem'}: ${beda.map((x) => `${x.kode} ${rupiah(x.hargaLama)} menjadi ${rupiah(x.hargaBaru)} (${x.sumber})`).join('; ')}`.slice(0, 1500)
      : null;
    await db.prepare("UPDATE terima SET status = 'selesai', nomor = ?, diposting_oleh = ?, diposting_pada = ?, catatan_harga = ? WHERE id = ?").run(nomor, oleh, sekarang(), catatanHarga, id);
    if (idPo) await po.segarkanStatus(db, idPo); // PO jadi "datang sebagian" atau "selesai"
    return detail(db, id, { denganHarga: true });
  });
}

/**
 * Batalkan. Draf cukup ditandai batal. Dokumen yang sudah diposting: stoknya dikurangi lagi
 * (tercatat sebagai "Pembatalan barang masuk") dan HPP barang dikembalikan ke angka sebelum dokumen ini,
 * KECUALI HPP-nya sudah berubah lagi sesudahnya (itu dibiarkan, dan dilaporkan di `modalTetap`).
 */
async function batalkan(db, id, alasan = '', oleh = '') {
  return transaksi(db, async () => {
    const t = await kunciDokumen(db, id);
    if (t.status === 'batal') throw new Error('Dokumen ini sudah dibatalkan.');
    const sebab = teks(alasan, 200);
    if (t.status === 'selesai' && sebab.length < 3) throw new Error('Tulis alasan pembatalan.');
    const hasil = { modalKembali: [], modalTetap: [] };
    await kunciBaris(db, 'barang', await idBarangDokumen(db, id));
    if (t.status === 'selesai') {
      for (const i of await db.prepare('SELECT barang_id, jumlah, harga, modal_sebelum, modal_sesudah, harga_terakhir_sebelum FROM terima_item WHERE terima_id = ?').all(id)) {
        await stok.catatMutasi(db, i.barang_id, -i.jumlah, 'batal_masuk', `${t.nomor} dibatalkan: ${sebab}`, oleh);
        if (!i.harga || i.modal_sebelum === null) continue;
        const b = await stok.ambilBarang(db, i.barang_id);
        // Harga beli terakhir ikut dikembalikan, kecuali sudah ada kedatangan lain sesudahnya.
        if (b.harga_beli_terakhir === i.harga) await db.prepare('UPDATE barang SET harga_beli_terakhir = ? WHERE id = ?').run(i.harga_terakhir_sebelum ?? null, i.barang_id);
        // Dokumen lama (sebelum HPP rata-rata) tidak punya modal_sesudah: waktu itu HPP = harga belinya.
        const sesudah = i.modal_sesudah ?? i.harga;
        if (i.modal_sebelum === sesudah) continue;
        if (b.modal === sesudah) {
          // koreksi = pesanan yang belum terkunci ikut kembali ke modal lama, seolah harga ini tidak pernah dipasang.
          await stok.ubahBarang(db, i.barang_id, { modal: i.modal_sebelum, koreksi: true });
          hasil.modalKembali.push(b.kode);
        } else hasil.modalTetap.push(b.kode);
      }
    }
    await db.prepare("UPDATE terima SET status = 'batal', dibatalkan_oleh = ?, dibatalkan_pada = ?, alasan_batal = ? WHERE id = ?").run(oleh, sekarang(), sebab, id);
    if (t.po_id) await po.segarkanStatus(db, t.po_id);
    return hasil;
  });
}

module.exports = { SUMBER, daftar, detail, simpanDraf, posting, batalkan, bedaHarga };
