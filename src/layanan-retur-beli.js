// Pembelian > Retur ke Pemasok: barang cacat / salah kirim yang dikembalikan ke pemasok.
//   draf    -> masih bisa diubah, stok belum berubah
//   dikirim -> barang sudah dikirim balik: stok berkurang, dokumen mendapat nomor
//   selesai -> pemasok sudah menyelesaikan: potong tagihan, ganti barang, atau uang kembali
//   batal   -> dibatalkan (kalau sudah dikirim, stoknya dikembalikan)
// Baris yang berasal dari menu Barang Rijek (rijek_id terisi) TIDAK mengurangi stok lagi, karena
// barang rijek memang sudah keluar dari stok bagus.
const { transaksi, kunciBaris, denganKunci } = require('./db');
const { sekarang } = require('./waktu');
const stok = require('./layanan-stok');
const { nomorBerikut } = require('./penomoran');
const pemasok = require('./layanan-pemasok');
const tagihan = require('./layanan-tagihan');
const kas = require('./layanan-kas');
const { rapikanBarang, tanggalSah } = require('./layanan-pengajuan');

const STATUS = { draf: 'Draf', dikirim: 'Dikirim ke pemasok', selesai: 'Selesai', batal: 'Dibatalkan' };
const PENYELESAIAN = { potong_tagihan: 'Potong tagihan', ganti_barang: 'Diganti barang baru', uang_kembali: 'Uang dikembalikan' };
const teks = require('./teks');

async function ambilKepala(db, id) {
  const r = await db.prepare('SELECT * FROM retur_beli WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!r) throw new Error('Retur ke pemasok tidak ditemukan.');
  return r;
}

async function detail(db, id) {
  const r = await ambilKepala(db, id);
  r.nama_status = STATUS[r.status] || r.status;
  r.nama_penyelesaian = PENYELESAIAN[r.penyelesaian] || null;
  r.pemasok = await pemasok.ambil(db, r.pemasok_id);
  r.items = await db.prepare(`SELECT i.barang_id, b.kode, i.jumlah, i.harga, i.rijek_id, (SELECT nomor FROM rijek WHERE rijek.id = i.rijek_id) AS nomor_rijek
    FROM retur_beli_item i JOIN barang b ON b.id = i.barang_id WHERE i.retur_id = ? ORDER BY i.id`).all(r.id);
  r.total_pcs = r.items.reduce((s, i) => s + i.jumlah, 0);
  r.total_nilai = r.items.reduce((s, i) => s + i.jumlah * (i.harga || 0), 0);
  r.nomor_po = r.po_id ? (await db.prepare('SELECT nomor FROM po WHERE id = ?').get(r.po_id) || {}).nomor : null;
  r.nomor_tagihan = r.tagihan_id ? (await db.prepare('SELECT nomor FROM tagihan WHERE id = ?').get(r.tagihan_id) || {}).nomor : null;
  return r;
}

async function daftar(db, { status = '', cari = '', perusahaan: idP = 0 } = {}) {
  const syarat = []; const nilai = [];
  if (parseInt(idP, 10) > 0) { syarat.push('r.perusahaan_id = ?'); nilai.push(parseInt(idP, 10)); }
  if (STATUS[status]) { syarat.push('r.status = ?'); nilai.push(status); }
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  if (kata) { syarat.push('(r.nomor ILIKE ? ESCAPE \'\' OR s.nama ILIKE ? ESCAPE \'\' OR r.alasan ILIKE ? ESCAPE \'\')'); nilai.push(`%${kata}%`, `%${kata}%`, `%${kata}%`); }
  const baris = await db.prepare(`SELECT r.id, r.nomor, r.tanggal, r.status, r.alasan, r.penyelesaian, r.nilai_selesai, s.nama AS pemasok,
      (SELECT COALESCE(SUM(i.jumlah), 0) FROM retur_beli_item i WHERE i.retur_id = r.id) AS total_pcs,
      (SELECT COALESCE(SUM(i.jumlah * COALESCE(i.harga, 0)), 0) FROM retur_beli_item i WHERE i.retur_id = r.id) AS total_nilai
    FROM retur_beli r JOIN pemasok s ON s.id = r.pemasok_id ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''} ORDER BY r.id DESC LIMIT 5000`).all(...nilai);
  const hitung = Object.fromEntries(Object.keys(STATUS).map((k) => [k, 0]));
  for (const x of await db.prepare('SELECT status, COUNT(*) AS n FROM retur_beli GROUP BY status').all()) hitung[x.status] = x.n;
  return { baris: baris.map((b) => ({ ...b, nama_status: STATUS[b.status] || b.status, nama_penyelesaian: PENYELESAIAN[b.penyelesaian] || null })), hitung };
}

/**
 * Barang rijek yang sudah diputuskan "dikembalikan ke pemasok" tetapi belum masuk dokumen retur.
 * Rijek mengikuti perusahaan barangnya, jadi disaring menurut lingkup.
 */
async function rijekSiapRetur(db, lingkup = 0) {
  const n = parseInt(lingkup, 10) || 0; // 0 = semua; negatif = akun tanpa perusahaan, jadi tidak ada yang terlihat
  return db.prepare(`SELECT r.id AS rijek_id, r.nomor, b.kode, r.jumlah, r.nilai AS harga, r.alasan
    FROM rijek r JOIN barang b ON b.id = r.barang_id WHERE r.status = 'retur_pemasok' AND r.retur_beli_id IS NULL
      AND (${n} = 0 OR b.perusahaan_id = ${n}) ORDER BY r.id`).all();
}

async function simpanDraf(db, id, isian, oleh = '') {
  const s = await pemasok.ambil(db, isian.pemasok_id);
  const tanggal = tanggalSah(isian.tanggal);
  const alasan = teks(isian.alasan, 300);
  if (alasan.length < 3) throw new Error('Tulis alasan retur.');
  const poId = parseInt(isian.po_id, 10) || null;
  if (poId && (await db.prepare('SELECT pemasok_id FROM po WHERE id = ?').get(poId) || {}).pemasok_id !== s.id) throw new Error('PO itu bukan milik pemasok ini.');
  return transaksi(db, async () => {
    await kunciBaris(db, 'retur_beli', parseInt(id, 10) || []); // urut abjad: retur_beli lalu rijek
    await kunciBaris(db, 'rijek', (isian.items || []).map((i) => parseInt(i && i.rijek_id, 10)).filter((x) => x > 0));
    let idR = parseInt(id, 10) || 0;
    const milik = idR ? ((await ambilKepala(db, idR)).perusahaan_id || await require('./layanan-perusahaan').utama(db)) : await require('./layanan-perusahaan').untukDokumen(db, isian.perusahaan_id);
    // Baris dari Barang Rijek tidak digabung dengan baris biasa, jadi dirapikan terpisah.
    const biasa = (isian.items || []).filter((i) => !parseInt(i && i.rijek_id, 10));
    const dariRijek = (isian.items || []).filter((i) => parseInt(i && i.rijek_id, 10));
    const baris = [];
    if (biasa.some((i) => String((i && i.kode) || '').trim())) for (const [idBarang, it] of await rapikanBarang(db, biasa, { denganHarga: true, perusahaan: milik })) baris.push({ idBarang, jumlah: it.jumlah, harga: it.harga, rijek: null });
    for (const i of dariRijek) {
      const rj = await db.prepare('SELECT id, barang_id, jumlah, nilai, status, retur_beli_id FROM rijek WHERE id = ?').get(parseInt(i.rijek_id, 10));
      if (!rj || rj.status !== 'retur_pemasok') throw new Error('Barang rijek itu belum diputuskan "dikembalikan ke pemasok".');
      if (rj.retur_beli_id && rj.retur_beli_id !== idR) throw new Error('Barang rijek itu sudah masuk dokumen retur lain.');
      baris.push({ idBarang: rj.barang_id, jumlah: rj.jumlah, harga: rj.nilai || null, rijek: rj.id });
    }
    if (!baris.length) throw new Error('Isi minimal satu barang.');
    if (idR) {
      if ((await ambilKepala(db, idR)).status !== 'draf') throw new Error('Retur ini sudah dikirim atau dibatalkan, tidak bisa diubah.');
      await db.prepare('UPDATE retur_beli SET tanggal = ?, pemasok_id = ?, po_id = ?, alasan = ? WHERE id = ?').run(tanggal, s.id, poId, alasan, idR);
      await db.prepare('UPDATE rijek SET retur_beli_id = NULL WHERE retur_beli_id = ?').run(idR);
      await db.prepare('DELETE FROM retur_beli_item WHERE retur_id = ?').run(idR);
    } else {
      idR = Number((await db.prepare("INSERT INTO retur_beli (tanggal, pemasok_id, po_id, alasan, status, dibuat_oleh, dibuat, perusahaan_id) VALUES (?, ?, ?, ?, 'draf', ?, ?, ?)")
        .run(tanggal, s.id, poId, alasan, oleh, sekarang(), milik)).lastInsertRowid);
    }
    const tambah = db.prepare('INSERT INTO retur_beli_item (retur_id, barang_id, jumlah, harga, rijek_id) VALUES (?, ?, ?, ?, ?)');
    for (const b of baris) {
      await tambah.run(idR, b.idBarang, b.jumlah, b.harga, b.rijek);
      if (b.rijek) await db.prepare('UPDATE rijek SET retur_beli_id = ? WHERE id = ?').run(idR, b.rijek);
    }
    return idR;
  });
}

/** Barang dikirim balik ke pemasok: stok berkurang (kecuali baris dari Barang Rijek) dan dokumen mendapat nomor. */
async function kirim(db, id, oleh = '') {
  const r = await ambilKepala(db, id);
  if (r.status !== 'draf') throw new Error('Retur ini sudah dikirim atau dibatalkan.');
  const nomor = await nomorBerikut(db, 'retur_beli', r.tanggal);
  return transaksi(db, async () => {
    // Status dibaca ulang di bawah kunci: cek di luar hanya supaya nomor tidak terbuang (nomor tetap diambil di luar tx).
    await kunciBaris(db, 'retur_beli', r.id);
    if ((await ambilKepala(db, id)).status !== 'draf') throw new Error('Retur ini sudah dikirim atau dibatalkan.');
    for (const i of await db.prepare('SELECT barang_id, jumlah, rijek_id FROM retur_beli_item WHERE retur_id = ?').all(r.id)) {
      if (!i.rijek_id) await stok.catatMutasi(db, i.barang_id, -i.jumlah, 'retur_pemasok', `${nomor}: ${teks(r.alasan, 120)}`, oleh);
    }
    await db.prepare("UPDATE retur_beli SET status = 'dikirim', nomor = ?, dikirim_oleh = ?, dikirim_pada = ? WHERE id = ?").run(nomor, oleh, sekarang(), r.id);
    return nomor;
  });
}

/**
 * Catat penyelesaian dari pemasok. "Potong tagihan" langsung mengurangi sisa tagihan yang dipilih.
 * Barang pengganti dicatat seperti biasa lewat menu Barang Masuk.
 */
async function selesaikan(db, id, { penyelesaian, nilai, tagihan_id, akun_id, catatan = '' }, oleh = '') {
  return denganKunci(db, 'retur_beli', id, async () => {
    await kunciBaris(db, 'tagihan', penyelesaian === 'potong_tagihan' ? parseInt(tagihan_id, 10) || [] : []); // urut abjad: retur_beli lalu tagihan
    const r = await ambilKepala(db, id);
    if (r.status !== 'dikirim') throw new Error('Hanya retur yang sudah dikirim yang bisa diselesaikan.');
    if (!PENYELESAIAN[penyelesaian]) throw new Error('Pilih cara penyelesaian.');
    let uang = null;
    if (penyelesaian !== 'ganti_barang') {
      uang = Math.round(Number(nilai));
      if (!(uang > 0)) throw new Error('Isi nilai rupiah yang dipotong atau dikembalikan.');
    }
    const idTagihan = penyelesaian === 'potong_tagihan' ? parseInt(tagihan_id, 10) || 0 : null;
    if (penyelesaian === 'potong_tagihan') {
      const t = await db.prepare('SELECT pemasok_id FROM tagihan WHERE id = ?').get(idTagihan);
      if (!t) throw new Error('Pilih tagihan yang dipotong.');
      if (t.pemasok_id !== r.pemasok_id) throw new Error('Tagihan itu bukan milik pemasok ini.');
    }
    return transaksi(db, async () => {
      if (idTagihan) await tagihan.bayar(db, idTagihan, { tanggal: r.tanggal, jumlah: uang, cara: 'retur', catatan: `Retur ${r.nomor}`, retur_beli_id: r.id }, oleh);
      // Uang kembali: kalau akun dipilih, saldo akun itu bertambah.
      if (penyelesaian === 'uang_kembali' && parseInt(akun_id, 10)) {
        const namaPemasok = (await db.prepare('SELECT nama FROM pemasok WHERE id = ?').get(r.pemasok_id) || {}).nama || '';
        await kas.catat(db, { akun_id, arah: 'masuk', jumlah: uang, kategori: 'retur_beli', keterangan: `Uang kembali retur ${r.nomor} · ${namaPemasok}` }, oleh, { sumber: 'retur_beli', ref_id: r.id, untuk: r.perusahaan_id || undefined });
      }
      await db.prepare("UPDATE retur_beli SET status = 'selesai', penyelesaian = ?, nilai_selesai = ?, tagihan_id = ?, catatan_selesai = ?, selesai_oleh = ?, selesai_pada = ? WHERE id = ?")
        .run(penyelesaian, uang, idTagihan, teks(catatan, 300), oleh, sekarang(), r.id);
      return true;
    });
  });
}

/** Batalkan. Retur yang sudah dikirim: stoknya dikembalikan. Retur yang sudah selesai: potongan tagihannya ikut dihapus. */
async function batalkan(db, id, oleh = '') {
  return denganKunci(db, 'retur_beli', id, async () => {
    const r = await ambilKepala(db, id);
    if (r.status === 'batal') throw new Error('Retur ini sudah dibatalkan.');
    await kunciBaris(db, 'tagihan', r.tagihan_id || []); // potongan tagihannya ikut dihapus; urut abjad sesudah retur_beli
    return transaksi(db, async () => {
      if (r.status !== 'draf') {
        for (const i of await db.prepare('SELECT barang_id, jumlah, rijek_id FROM retur_beli_item WHERE retur_id = ?').all(r.id)) {
          if (!i.rijek_id) await stok.catatMutasi(db, i.barang_id, i.jumlah, 'batal_retur_pemasok', `${r.nomor} dibatalkan`, oleh);
        }
        await db.prepare('DELETE FROM tagihan_bayar WHERE retur_beli_id = ?').run(r.id);
        await kas.hapusDariSumber(db, 'retur_beli', r.id);
      }
      await db.prepare('UPDATE rijek SET retur_beli_id = NULL WHERE retur_beli_id = ?').run(r.id);
      await db.prepare("UPDATE retur_beli SET status = 'batal' WHERE id = ?").run(r.id);
      return true;
    });
  });
}

module.exports = { STATUS, PENYELESAIAN, daftar, detail, rijekSiapRetur, simpanDraf, kirim, selesaikan, batalkan };
