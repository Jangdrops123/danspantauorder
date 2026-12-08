// Pengaturan pajak usaha (menu Admin > Pengaturan Pajak).
// Ini alat hitung sederhana untuk perkiraan, BUKAN pengganti konsultan pajak.
// Dua perusahaan: tiap perusahaan boleh punya pengaturan pajak SENDIRI (status menjalankan pajak, PKP, tarif),
// disimpan di perusahaan.pajak. Perusahaan yang belum punya pengaturan sendiri memakai pengaturan BAWAAN.
const { simpanPengaturan, nilaiPengaturan, denganKunci } = require('./db');

async function bawaan(db) {
  const angka = async (kunci, nilaiBawaan) => {
    const n = parseFloat(await nilaiPengaturan(db, kunci));
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : nilaiBawaan;
  };
  // Saklar utama: selama usaha belum menjalankan pajak, PPN tidak pernah dipisahkan (dianggap bukan PKP).
  const aktif = await nilaiPengaturan(db, 'pajak_aktif') === '1';
  return {
    aktif,
    pkp: aktif && await nilaiPengaturan(db, 'pajak_pkp') === '1',
    ppn: await angka('pajak_ppn', 11),
    harga_termasuk: await nilaiPengaturan(db, 'pajak_harga_termasuk') !== '0',
    pph_final: await angka('pajak_pph_final', 0.5),
  };
}

/** Pengaturan pajak sendiri milik satu perusahaan, atau null kalau ia masih ikut bawaan. */
async function sendiri(db, idPerusahaan) {
  const p = await db.prepare('SELECT pajak FROM perusahaan WHERE id = ?').get(parseInt(idPerusahaan, 10) || 0);
  if (!p || !p.pajak) return null;
  try { const j = JSON.parse(p.pajak); return j && typeof j === 'object' ? j : null; } catch (e) { return null; }
}

/** Pengaturan pajak yang berlaku. `idPerusahaan` = 0: pengaturan bawaan; selain itu milik perusahaan itu (kalau ada). */
async function ambilPajak(db, idPerusahaan = 0) {
  const dasar = await bawaan(db);
  const s = await sendiri(db, idPerusahaan);
  if (!s) return { ...dasar, sendiri: false };
  const angka = (v, b) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100 ? Number(v) : b);
  const aktif = !!s.aktif;
  return { aktif, pkp: aktif && !!s.pkp, ppn: await angka(s.ppn, dasar.ppn), harga_termasuk: s.harga_termasuk !== false, pph_final: await angka(s.pph_final, dasar.pph_final), sendiri: true };
}

function persen(nilai, nama) {
  const n = parseFloat(String(nilai).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(`${nama} harus angka antara 0 dan 100.`);
  return Math.round(n * 100) / 100;
}

/**
 * Simpan pengaturan pajak. `idPerusahaan` = 0: pengaturan bawaan; selain itu pengaturan sendiri perusahaan itu.
 * `isian.ikut_bawaan` = true menghapus pengaturan sendiri (perusahaan itu kembali ikut bawaan).
 */
async function simpanPajak(db, isian, idPerusahaan = 0) {
  const idP = parseInt(idPerusahaan, 10) || 0;
  // JSON pajak perusahaan dibaca-ubah-tulis di bawah kunci baris perusahaannya.
  if (idP) return denganKunci(db, 'perusahaan', idP, async () => {
    if (!await db.prepare('SELECT 1 AS x FROM perusahaan WHERE id = ?').get(idP)) throw new Error('Perusahaan tidak ditemukan.');
    if (isian.ikut_bawaan === true) { await db.prepare('UPDATE perusahaan SET pajak = NULL WHERE id = ?').run(idP); return await ambilPajak(db, idP); }
    const kini = await ambilPajak(db, idP);
    const baru = { aktif: kini.aktif, pkp: kini.pkp, ppn: kini.ppn, harga_termasuk: kini.harga_termasuk, pph_final: kini.pph_final };
    if (isian.aktif !== undefined) baru.aktif = !!isian.aktif; else if (isian.pkp) baru.aktif = true; // usaha PKP pasti sudah menjalankan pajak
    if (isian.pkp !== undefined) baru.pkp = !!isian.pkp;
    if (isian.harga_termasuk !== undefined) baru.harga_termasuk = !!isian.harga_termasuk;
    if (isian.ppn !== undefined) baru.ppn = persen(isian.ppn, 'Tarif PPN');
    if (isian.pph_final !== undefined) baru.pph_final = persen(isian.pph_final, 'Tarif PPh final');
    await db.prepare('UPDATE perusahaan SET pajak = ? WHERE id = ?').run(JSON.stringify(baru), idP);
    return await ambilPajak(db, idP);
  });
  if (isian.aktif !== undefined) await simpanPengaturan(db, 'pajak_aktif', isian.aktif ? '1' : '0');
  // Usaha PKP pasti sudah menjalankan pajak.
  else if (isian.pkp) await simpanPengaturan(db, 'pajak_aktif', '1');
  if (isian.pkp !== undefined) await simpanPengaturan(db, 'pajak_pkp', isian.pkp ? '1' : '0');
  if (isian.harga_termasuk !== undefined) await simpanPengaturan(db, 'pajak_harga_termasuk', isian.harga_termasuk ? '1' : '0');
  if (isian.ppn !== undefined) await simpanPengaturan(db, 'pajak_ppn', persen(isian.ppn, 'Tarif PPN'));
  if (isian.pph_final !== undefined) await simpanPengaturan(db, 'pajak_pph_final', persen(isian.pph_final, 'Tarif PPh final'));
  return ambilPajak(db);
}

/** Apakah ada perusahaan (atau pengaturan bawaan) yang sudah menjalankan pajak: untuk menampilkan isian PPN di tampilan semua perusahaan. */
async function adaYangAktif(db) {
  if ((await bawaan(db)).aktif) return true;
  for (const p of await db.prepare('SELECT id FROM perusahaan WHERE aktif = 1 AND pajak IS NOT NULL').all()) if ((await ambilPajak(db, p.id)).aktif) return true;
  return false;
}

/**
 * Perkiraan pajak dari omzet (nilai jual) satu periode.
 *   PPh final = tarif x omzet.
 *   PPN (hanya kalau PKP): kalau harga sudah termasuk PPN, PPN = omzet x tarif / (100 + tarif);
 *   kalau belum, PPN = omzet x tarif / 100.
 */
function perkiraanPajak(pajak, omzet) {
  const o = Math.max(0, Number(omzet) || 0);
  const ppn = !pajak.pkp ? 0 : (pajak.harga_termasuk ? (o * pajak.ppn) / (100 + pajak.ppn) : (o * pajak.ppn) / 100);
  return { omzet: o, pphFinal: Math.round((o * pajak.pph_final) / 100), ppnNilai: Math.round(ppn) };
}

module.exports = { ambilPajak, simpanPajak, perkiraanPajak, adaYangAktif };
