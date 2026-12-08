// Stok Opname: hitung fisik berkala, dengan persetujuan sebelum stok dikoreksi.
//   hitung   -> petugas mengisi hasil hitung. Mereka TIDAK melihat angka stok di sistem (hitung buta),
//               supaya hasilnya tidak ikut-ikutan angka sistem.
//   menunggu -> sudah diajukan, menunggu admin memeriksa selisih
//   selesai  -> disetujui: selisih tiap barang dicatat sebagai koreksi stok
//   batal    -> dibatalkan, stok tidak berubah
// Angka stok sistem dipotret saat sesi dibuat. Koreksi = hasil hitung - angka potret, jadi barang yang
// keluar-masuk selama penghitungan tetap terhitung benar.
const { transaksi, kunciBaris, denganKunci } = require('./db');
const { sekarang, hariIni, syaratTanggal } = require('./waktu');
const XLSX = require('xlsx');
const stok = require('./layanan-stok');
const { nomorBerikut } = require('./penomoran');

const STATUS = { hitung: 'Sedang dihitung', menunggu: 'Menunggu persetujuan', selesai: 'Selesai', batal: 'Dibatalkan' };
const teks = require('./teks');

async function ambilKepala(db, id) {
  const o = await db.prepare('SELECT * FROM opname WHERE id = ?').get(id);
  if (!o) throw new Error('Sesi opname tidak ditemukan.');
  return o;
}

async function daftar(db, { dari = '', sampai = '', status = '', perusahaan: idP = 0 } = {}) {
  const syarat = []; const nilai = [];
  if (parseInt(idP, 10) > 0) { syarat.push('o.perusahaan_id = ?'); nilai.push(parseInt(idP, 10)); }
  syaratTanggal('o.tanggal', dari, sampai, syarat, nilai);
  if (STATUS[status]) { syarat.push('o.status = ?'); nilai.push(status); }
  return (await db.prepare(`SELECT o.id, o.nomor, o.tanggal, o.cakupan, o.status, o.catatan, o.dibuat_oleh, o.disetujui_oleh, o.disetujui_pada,
      (SELECT COUNT(*) FROM opname_item i WHERE i.opname_id = o.id) AS jumlah_barang,
      (SELECT COUNT(*) FROM opname_item i WHERE i.opname_id = o.id AND i.hitung IS NOT NULL) AS sudah_dihitung,
      (SELECT COUNT(*) FROM opname_item i WHERE i.opname_id = o.id AND i.hitung IS NOT NULL AND i.hitung <> i.stok_sistem) AS berselisih
    FROM opname o ${syarat.length ? `WHERE ${syarat.join(' AND ')}` : ''} ORDER BY o.id DESC LIMIT 200`).all(...nilai)).map((o) => {
    // Jumlah yang berselisih membocorkan angka sistem, jadi hanya ditampilkan setelah penghitungan ditutup.
    if (o.status === 'hitung') delete o.berselisih;
    return { ...o, nama_status: STATUS[o.status] || o.status };
  });
}

/**
 * Buat sesi baru. cakupan: "semua" (semua barang aktif), "lokasi" (satu lokasi rak), atau
 * "pilih" (daftar id barang). Hanya boleh ada satu sesi yang belum selesai.
 */
async function buat(db, { tanggal, cakupan = 'semua', lokasi_id, barang_ids, catatan = '', perusahaan_id }, oleh = '') {
  // Tiap perusahaan menghitung gudangnya sendiri, jadi satu sesi berjalan per perusahaan.
  const milik = await require('./layanan-perusahaan').untukDokumen(db, perusahaan_id);
  const cekJalan = async () => {
    const jalan = await db.prepare("SELECT nomor FROM opname WHERE status IN ('hitung', 'menunggu') AND perusahaan_id IS NOT DISTINCT FROM ? LIMIT 1").get(milik);
    if (jalan) throw new Error(`Masih ada opname yang belum selesai (${jalan.nomor}). Selesaikan atau batalkan dulu.`);
  };
  await cekJalan();
  const tgl = /^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || '')) ? tanggal : hariIni();
  let barang; let ket;
  if (cakupan === 'lokasi') {
    const l = await db.prepare('SELECT id, kode FROM lokasi WHERE id = ?').get(parseInt(lokasi_id, 10) || 0);
    if (!l) throw new Error('Pilih lokasi yang akan dihitung.');
    // Barang yang rak utama ATAU rak lainnya di lokasi ini ikut dihitung.
    barang = await db.prepare(`SELECT id FROM barang b WHERE aktif = 1 AND jenis <> 'bundle' AND perusahaan_id IS NOT DISTINCT FROM ? AND (lokasi_id = ?
      OR EXISTS (SELECT 1 FROM barang_lokasi_lain x WHERE x.barang_id = b.id AND x.lokasi_id = ?))`).all(milik, l.id, l.id);
    ket = `Lokasi ${l.kode}`;
  } else if (cakupan === 'pilih') {
    const ids = [...new Set((Array.isArray(barang_ids) ? barang_ids : []).map((x) => parseInt(x, 10)).filter(Boolean))].slice(0, 5000);
    barang = [];
    for (const id of ids) {
      const b = await db.prepare("SELECT id FROM barang WHERE id = ? AND jenis <> 'bundle' AND perusahaan_id IS NOT DISTINCT FROM ?").get(id, milik);
      if (b) barang.push(b);
    }
    ket = `${barang.length} barang pilihan`;
  } else {
    barang = await db.prepare("SELECT id FROM barang WHERE aktif = 1 AND jenis <> 'bundle' AND perusahaan_id IS NOT DISTINCT FROM ?").all(milik);
    ket = 'Semua barang';
  }
  if (!barang.length) throw new Error('Tidak ada barang untuk dihitung pada cakupan itu.');
  const nomor = await nomorBerikut(db, 'opname', tgl);
  return transaksi(db, async () => {
    // Satu sesi per perusahaan: perusahaan dikunci lalu dicek ulang (perusahaan_id NULL: tanpa induk, balapan diterima).
    if (milik) await kunciBaris(db, 'perusahaan', milik);
    await cekJalan();
    await kunciBaris(db, 'barang', barang.map((b) => b.id)); // stok sistem dipotret di bawah kunci
    const id = Number((await db.prepare(`INSERT INTO opname (nomor, tanggal, cakupan, catatan, status, dibuat_oleh, dibuat, perusahaan_id)
      VALUES (?, ?, ?, ?, 'hitung', ?, ?, ?)`).run(nomor, tgl, ket, teks(catatan, 300), oleh, sekarang(), milik)).lastInsertRowid);
    const tambah = db.prepare('INSERT INTO opname_item (opname_id, barang_id, stok_sistem) VALUES (?, ?, ?)');
    for (const b of barang) await tambah.run(id, b.id, (await stok.ambilBarang(db, b.id)).stok);
    return id;
  });
}

/**
 * Isi sesi. `lihatSistem` = boleh melihat angka stok sistem dan selisihnya (admin); selama status
 * "hitung", akun lain hanya melihat daftar barang dan hasil hitungnya sendiri.
 */
async function detail(db, id, { lihatSistem = false, denganNilai = false } = {}) {
  const o = await ambilKepala(db, id);
  const terbuka = lihatSistem || o.status === 'selesai';
  o.nama_status = STATUS[o.status] || o.status;
  o.items = (await db.prepare(`SELECT i.barang_id, b.kode, b.nama, b.modal, i.stok_sistem, i.hitung, i.dihitung_oleh,
      (SELECT l.kode FROM lokasi l WHERE l.id = b.lokasi_id) AS lokasi
    FROM opname_item i JOIN barang b ON b.id = i.barang_id WHERE i.opname_id = ?
    ORDER BY (b.lokasi_id IS NULL), (SELECT l.kode FROM lokasi l WHERE l.id = b.lokasi_id), b.kode`).all(id)).map((i) => {
    const b = { barang_id: i.barang_id, kode: i.kode, nama: i.nama, lokasi: i.lokasi, hitung: i.hitung, dihitung_oleh: i.dihitung_oleh };
    if (terbuka) {
      b.stok_sistem = i.stok_sistem;
      b.selisih = i.hitung === null ? null : i.hitung - i.stok_sistem;
      if (denganNilai) b.nilai_selisih = b.selisih === null ? null : b.selisih * (i.modal || 0);
    }
    return b;
  });
  const dihitung = o.items.filter((i) => i.hitung !== null);
  o.ringkas = { barang: o.items.length, dihitung: dihitung.length, belum: o.items.length - dihitung.length };
  if (terbuka) {
    o.ringkas.berselisih = dihitung.filter((i) => i.selisih !== 0).length;
    o.ringkas.lebih = dihitung.reduce((s, i) => s + Math.max(0, i.selisih), 0);
    o.ringkas.kurang = dihitung.reduce((s, i) => s + Math.max(0, -i.selisih), 0);
    if (denganNilai) o.ringkas.nilai_selisih = dihitung.reduce((s, i) => s + (i.nilai_selisih || 0), 0);
  }
  o.terbuka = terbuka;
  return o;
}

/** Simpan hasil hitung: [{ barang_id, hitung }]. hitung kosong = belum dihitung. */
async function isiHitung(db, id, baris, oleh = '') {
  return denganKunci(db, 'opname', id, async () => {
    if ((await ambilKepala(db, id)).status !== 'hitung') throw new Error('Penghitungan sesi ini sudah ditutup.');
    if (!Array.isArray(baris)) throw new Error('Data hitung tidak sah.');
    return transaksi(db, async () => {
      const ubah = db.prepare('UPDATE opname_item SET hitung = ?, dihitung_oleh = ? WHERE opname_id = ? AND barang_id = ?');
      let n = 0;
      for (const b of baris.slice(0, 5000)) {
        const kosong = b.hitung === null || b.hitung === undefined || b.hitung === '';
        const angka = kosong ? null : Number(b.hitung);
        if (!kosong && (!Number.isInteger(angka) || angka < 0 || angka > 1000000)) throw new Error('Hasil hitung harus angka bulat, tidak boleh minus.');
        n += Number((await ubah.run(angka, kosong ? null : oleh, id, parseInt(b.barang_id, 10) || 0)).changes);
      }
      return n;
    });
  });
}

/** Tutup penghitungan dan ajukan ke admin. Barang yang belum dihitung tidak akan dikoreksi. */
async function ajukan(db, id, oleh = '') {
  return denganKunci(db, 'opname', id, async () => {
    const o = await ambilKepala(db, id);
    if (o.status !== 'hitung') throw new Error('Sesi ini tidak sedang dihitung.');
    const n = (await db.prepare('SELECT COUNT(*) AS n FROM opname_item WHERE opname_id = ? AND hitung IS NOT NULL').get(id)).n;
    if (!n) throw new Error('Belum ada satu pun barang yang dihitung.');
    await db.prepare("UPDATE opname SET status = 'menunggu', diajukan_oleh = ?, diajukan_pada = ? WHERE id = ?").run(oleh, sekarang(), id);
    return true;
  });
}

/** Admin meminta hitung ulang: kembali ke status "hitung". */
async function kembalikan(db, id) {
  return denganKunci(db, 'opname', id, async () => {
    if ((await ambilKepala(db, id)).status !== 'menunggu') throw new Error('Hanya sesi yang menunggu persetujuan yang bisa dikembalikan.');
    await db.prepare("UPDATE opname SET status = 'hitung' WHERE id = ?").run(id);
    return true;
  });
}

/** Setujui: selisih tiap barang yang dihitung dicatat sebagai koreksi stok. */
async function setujui(db, id, oleh = '') {
  return denganKunci(db, 'opname', id, async () => {
    const o = await ambilKepala(db, id);
    if (o.status !== 'menunggu') throw new Error('Sesi ini belum diajukan, atau sudah selesai.');
    return transaksi(db, async () => {
      let dikoreksi = 0;
      for (const i of await db.prepare('SELECT barang_id, stok_sistem, hitung FROM opname_item WHERE opname_id = ? AND hitung IS NOT NULL').all(id)) {
        const selisih = i.hitung - i.stok_sistem;
        if (!selisih) continue;
        await stok.catatMutasi(db, i.barang_id, selisih, 'opname', `${o.nomor}: hitung ${i.hitung}, sistem ${i.stok_sistem}`, oleh);
        dikoreksi++;
      }
      await db.prepare("UPDATE opname SET status = 'selesai', disetujui_oleh = ?, disetujui_pada = ? WHERE id = ?").run(oleh, sekarang(), id);
      return { dikoreksi };
    });
  });
}

async function batalkan(db, id) {
  return denganKunci(db, 'opname', id, async () => {
    const o = await ambilKepala(db, id);
    if (o.status === 'selesai') throw new Error('Opname yang sudah disetujui tidak bisa dibatalkan.');
    await db.prepare("UPDATE opname SET status = 'batal' WHERE id = ?").run(id);
    return true;
  });
}

// ---------- Excel ----------
const bukuExcel = (baris, nama, lebar) => {
  const lembar = XLSX.utils.aoa_to_sheet(baris);
  lembar['!cols'] = lebar.map((wch) => ({ wch }));
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, lembar, nama);
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
};

/**
 * Satu sesi sebagai file Excel. Selama penghitungan (dan bukan admin) isinya lembar hitung: lokasi, kode, nama,
 * dan kolom "Hasil Hitung" untuk diisi lalu di-upload lagi, TANPA angka stok sistem (hitung buta tetap terjaga).
 * Admin, atau sesi yang sudah selesai, mendapat juga stok sistem dan selisihnya.
 */
async function eksporExcel(db, id, opsi = {}) {
  const o = await detail(db, id, opsi);
  const judul = ['Lokasi', 'Kode', 'Nama', 'Hasil Hitung', ...(o.terbuka ? ['Stok Sistem', 'Selisih'] : [])];
  const baris = o.items.map((i) => [i.lokasi || '', i.kode, i.nama || '', i.hitung ?? '', ...(o.terbuka ? [i.stok_sistem, i.selisih ?? ''] : [])]);
  return { nama: `opname-${String(o.nomor).replace(/[^A-Za-z0-9]+/g, '-')}.xlsx`, isi: bukuExcel([judul, ...baris], 'Opname', [12, 28, 30, 13, 12, 10]) };
}

function contohExcel() {
  return bukuExcel([['Kode', 'Hasil Hitung'], ['Aulet Cream 40', 25], ['Bellina Black 40', 10]], 'Contoh', [28, 13]);
}

/**
 * Isi hasil hitung dari file: [{ kode, hitung }]. Baris yang hasil hitungnya kosong dilewati (dianggap belum dihitung);
 * kode yang bukan bagian sesi ini dilaporkan dan tidak mengubah apa pun.
 */
async function imporHitung(db, id, baris, oleh = '') {
  if ((await ambilKepala(db, id)).status !== 'hitung') throw new Error('Penghitungan sesi ini sudah ditutup.');
  const peta = new Map((await db.prepare('SELECT i.barang_id, b.kode FROM opname_item i JOIN barang b ON b.id = i.barang_id WHERE i.opname_id = ?').all(id)).map((x) => [x.kode.toLowerCase(), x.barang_id]));
  const isi = new Map(); const tidakAda = []; const salah = []; let kosong = 0;
  for (const b of baris.slice(0, 20000)) {
    const kode = teks(b.kode, 80);
    if (!kode) continue;
    if (b.hitung === '' || b.hitung === null || b.hitung === undefined) { kosong++; continue; }
    const idBarang = peta.get(kode.toLowerCase());
    if (!idBarang) { tidakAda.push(kode); continue; }
    const n = Number(b.hitung);
    if (!Number.isInteger(n) || n < 0 || n > 1000000) { salah.push(kode); continue; }
    isi.set(idBarang, n); // kode yang ditulis dua kali: yang terakhir dipakai
  }
  const terisi = isi.size ? await isiHitung(db, id, [...isi].map(([barang_id, hitung]) => ({ barang_id, hitung })), oleh) : 0;
  return { terisi, kosong, tidakAda: tidakAda.slice(0, 10), jumlahTidakAda: tidakAda.length, salah: salah.slice(0, 10), jumlahSalah: salah.length };
}

module.exports = { STATUS, daftar, buat, detail, isiHitung, ajukan, kembalikan, setujui, batalkan, eksporExcel, contohExcel, imporHitung };
