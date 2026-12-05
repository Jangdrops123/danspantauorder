// Pencairan marketplace otomatis masuk Kas & Bank.
//
// Tiap toko bisa ditautkan ke satu akun Kas & Bank (rekening tempat marketplace mencairkan uang) dan
// tanggal mulai. Pencairan bertanggal SEBELUM tanggal mulai tidak dicatat, karena uangnya dianggap sudah
// termasuk di saldo awal akun itu.
//
// Supaya upload file yang sama berkali-kali tidak menghitung dobel, tiap pesanan mengingat berapa rupiah
// pencairannya yang sudah masuk kas (`orders.kas_cair`). Yang dicatat selalu SELISIH-nya saja: nol kalau
// tidak ada perubahan, minus kalau marketplace mengoreksi nilainya turun.
const { sekarang, hariIni } = require('./waktu');
const kas = require('./layanan-kas');
const { NAMA_MP } = require('./marketplace');

/** Tautkan toko ke akun pencairannya. akun_id kosong = pencairan toko ini tidak dicatat ke kas. */
async function aturAkunToko(db, tokoId, { akun_id, mulai } = {}) {
  const t = await db.prepare('SELECT id FROM toko WHERE id = ?').get(parseInt(tokoId, 10) || 0);
  if (!t) throw new Error('Toko tidak ditemukan.');
  const idAkun = parseInt(akun_id, 10) || null;
  if (!idAkun) {
    await db.prepare('UPDATE toko SET akun_kas_id = NULL, kas_mulai = NULL WHERE id = ?').run(t.id);
    return true;
  }
  if (!(await kas.ambilAkun(db, idAkun)).aktif) throw new Error('Akun itu sudah dinonaktifkan.');
  const tgl = String(mulai || '') || hariIni();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tgl) || Number.isNaN(Date.parse(tgl))) throw new Error('Tanggal mulai tidak sah.');
  await db.prepare('UPDATE toko SET akun_kas_id = ?, kas_mulai = ? WHERE id = ?').run(idAkun, tgl, t.id);
  return true;
}

/**
 * Catat ke Kas & Bank semua pencairan yang belum (atau belum seluruhnya) tercatat.
 * Satu mutasi untuk tiap toko per tanggal cair. Aman dipanggil berulang-ulang.
 * Dijalankan DI DALAM transaksi pemanggil.
 */
async function catatKeKas(db, oleh = '') {
  const calon = await db.prepare(`SELECT o.id, o.cair_jumlah, COALESCE(o.kas_cair, 0) AS sudah, substr(o.cair_pada, 1, 10) AS tanggal,
      t.id AS toko_id, t.nama AS toko, t.marketplace, t.akun_kas_id, t.perusahaan_id
    FROM orders o JOIN toko t ON t.id = o.toko_id JOIN kas_akun a ON a.id = t.akun_kas_id
    WHERE o.cair_pada IS NOT NULL AND a.aktif = 1 AND substr(o.cair_pada, 1, 10) >= t.kas_mulai
      AND COALESCE(o.cair_jumlah, 0) <> COALESCE(o.kas_cair, 0)
    ORDER BY o.id FOR UPDATE OF o`).all(); // calon dikunci sekaligus (id menaik); kas_cair dibaca ulang di bawah kunci

  const kelompok = new Map(); // "toko|tanggal" -> ringkasan
  const tandai = db.prepare('UPDATE orders SET kas_cair = ? WHERE id = ?');
  for (const o of calon) {
    const kunci = `${o.toko_id}|${o.tanggal}`;
    const k = kelompok.get(kunci) || { ...o, jumlah: 0, pesanan: 0 };
    k.jumlah += (o.cair_jumlah || 0) - o.sudah;
    k.pesanan++;
    kelompok.set(kunci, k);
    await tandai.run(o.cair_jumlah || 0, o.id);
  }
  let total = 0; let mutasi = 0;
  const tambah = db.prepare(`INSERT INTO kas_mutasi (tanggal, akun_id, jumlah, kategori, keterangan, sumber, ref_id, oleh, dibuat)
    VALUES (?, ?, ?, 'pencairan', ?, 'pencairan', ?, ?, ?)`);
  for (const k of kelompok.values()) {
    if (!k.jumlah) continue;
    const ket = `${k.jumlah < 0 ? 'Koreksi pencairan' : 'Pencairan'} ${NAMA_MP[k.marketplace] || k.marketplace} · ${k.toko} (${k.pesanan} pesanan)`;
    const idMutasi = Number((await tambah.run(k.tanggal, k.akun_kas_id, Math.round(k.jumlah), ket, k.toko_id, oleh, sekarang())).lastInsertRowid);
    if (k.perusahaan_id) await db.prepare('INSERT INTO kas_bagi (mutasi_id, perusahaan_id, jumlah) VALUES (?, ?, ?)').run(idMutasi, k.perusahaan_id, Math.round(k.jumlah));
    total += Math.round(k.jumlah);
    mutasi++;
  }
  // Pencairan yang tidak bisa dicatat karena tokonya belum ditautkan ke akun (atau pesanannya tanpa toko).
  const tanpaAkun = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(o.cair_jumlah), 0) AS nilai FROM orders o LEFT JOIN toko t ON t.id = o.toko_id
    WHERE o.cair_pada IS NOT NULL AND COALESCE(o.cair_jumlah, 0) > 0 AND o.kas_cair IS NULL AND (t.id IS NULL OR t.akun_kas_id IS NULL)`).get();
  return { total, mutasi, pesanan: calon.length, tanpaAkun: tanpaAkun.n, nilaiTanpaAkun: tanpaAkun.nilai };
}

module.exports = { aturAkunToko, catatKeKas };
