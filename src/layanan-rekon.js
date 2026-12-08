// Keuangan > Rekonsiliasi Bank: mencocokkan mutasi dari bank (file mutasi rekening) dengan catatan Kas & Bank.
//   - File mutasi di-upload per akun. Baris yang sama tidak tersimpan dua kali walau file-nya di-upload ulang.
//   - Pencocokan otomatis: jumlah sama persis dan tanggalnya berjarak paling banyak 3 hari.
//   - Yang tidak cocok tampil di dua daftar: "ada di bank, belum dicatat" dan "dicatat, tidak ada di bank".
// Format file tiap bank berbeda; pembaca di sini mengenali kolom dari judulnya (tanggal, keterangan,
// debit / kredit atau jumlah + DB/CR, saldo).
const { bacaFile, teks, angka, tanggal: bacaTanggal, cariJudul, ambil } = require('./baca-file');
const { sekarang, hariIni } = require('./waktu');
const kas = require('./layanan-kas');

const ALIAS = {
  tanggal: ['tanggal', 'tanggal transaksi', 'tgl', 'tgl transaksi', 'tgl. transaksi', 'date', 'transaction date', 'posting date', 'tanggal & waktu', 'waktu transaksi'],
  keterangan: ['keterangan', 'keterangan transaksi', 'deskripsi', 'uraian', 'description', 'remark', 'remarks', 'berita', 'detail transaksi'],
  debit: ['debit', 'debet', 'mutasi debit', 'mutasi debet', 'keluar', 'uang keluar', 'withdrawal', 'db'],
  kredit: ['kredit', 'credit', 'mutasi kredit', 'masuk', 'uang masuk', 'deposit', 'cr'],
  jumlah: ['jumlah', 'mutasi', 'nominal', 'amount', 'nilai', 'jumlah transaksi'],
  jenis: ['db/cr', 'cr/db', 'd/k', 'dk', 'jenis', 'tipe', 'type', 'jenis transaksi'],
  saldo: ['saldo', 'balance', 'saldo akhir'],
};
const JARAK_HARI = 3;
const bulat = (n) => Math.round(Number(n) || 0);

/** Tanggal dari file bank. Beberapa bank hanya menulis "12/11" (tanpa tahun): dipakai `tahun`. */
function tanggalBank(nilai, tahun) {
  const t = bacaTanggal(nilai);
  if (t) return t.slice(0, 10);
  const m = String(nilai ?? '').replace(/^'/, '').trim().match(/^(\d{1,2})[/-](\d{1,2})$/);
  return m ? `${tahun}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}` : '';
}

/** Baca file mutasi bank menjadi [{ tanggal, jumlah, keterangan, saldo }]; jumlah positif = uang masuk. */
function bacaMutasiBank(buffer, { tahun = hariIni().slice(0, 4) } = {}) {
  let tabel;
  try { tabel = bacaFile(buffer); } catch (e) { throw new Error('File tidak bisa dibuka. Pakai file mutasi asli dari internet banking (xlsx, xls, atau csv).'); }
  for (const t of tabel) {
    const j = cariJudul(t.baris, ALIAS, ['tanggal', 'debit', 'kredit']) || cariJudul(t.baris, ALIAS, ['tanggal', 'jumlah']);
    if (!j) continue;
    const hasil = [];
    for (const b of t.baris.slice(j.indeks + 1)) {
      const tgl = tanggalBank(ambil(b, j.peta, 'tanggal'), tahun);
      if (!tgl) continue; // baris saldo awal, total, atau transaksi tertunda (PEND)
      let jumlah;
      if (j.peta.debit && j.peta.kredit) jumlah = Math.abs(angka(ambil(b, j.peta, 'kredit'))) - Math.abs(angka(ambil(b, j.peta, 'debit')));
      else {
        const mentah = String(ambil(b, j.peta, 'jumlah'));
        const jenis = `${teks(ambil(b, j.peta, 'jenis'))} ${mentah}`.toUpperCase();
        jumlah = angka(mentah.replace(/\b(DB|CR|D|K)\b/gi, ''));
        if (/\b(DB|D|DEBIT|DEBET)\b/.test(jenis)) jumlah = -Math.abs(jumlah);
        else if (/\b(CR|K|KREDIT|CREDIT)\b/.test(jenis)) jumlah = Math.abs(jumlah);
      }
      jumlah = bulat(jumlah);
      if (!jumlah) continue;
      const saldo = j.peta.saldo ? angka(String(ambil(b, j.peta, 'saldo')).replace(/\b(DB|CR)\b/gi, '')) : null;
      hasil.push({ tanggal: tgl, jumlah, keterangan: teks(ambil(b, j.peta, 'keterangan')).replace(/\s+/g, ' ').slice(0, 200), saldo: saldo === null ? null : bulat(saldo) });
    }
    if (hasil.length) return hasil;
  }
  throw new Error('Kolom tanggal dan jumlah (atau debit / kredit) tidak ditemukan di file ini. Pastikan ini file mutasi rekening dari bank.');
}

function selisihHari(a, b) { return Math.abs(Math.round((Date.parse(a) - Date.parse(b)) / 86400000)); }

/** Cocokkan baris bank yang belum punya pasangan dengan mutasi Kas & Bank akun itu. Mengembalikan jumlah yang cocok. */
async function cocokkanOtomatis(db, akunId) {
  return kas.denganKunciAkun(db, akunId, async () => await cocokkanOtomatisTerkunci(db, akunId));
}
async function cocokkanOtomatisTerkunci(db, akunId) {
  const bebas = await db.prepare(`SELECT m.id, m.tanggal, m.jumlah FROM kas_mutasi m WHERE m.akun_id = ?
    AND NOT EXISTS (SELECT 1 FROM bank_baris b WHERE b.kas_mutasi_id = m.id) ORDER BY m.id`).all(akunId);
  const pasang = db.prepare('UPDATE bank_baris SET kas_mutasi_id = ? WHERE id = ?');
  let n = 0;
  for (const b of await db.prepare('SELECT id, tanggal, jumlah FROM bank_baris WHERE akun_id = ? AND kas_mutasi_id IS NULL AND abaikan = 0 ORDER BY tanggal, id').all(akunId)) {
    let pilih = -1;
    for (let i = 0; i < bebas.length; i++) {
      const m = bebas[i];
      if (bulat(m.jumlah) !== b.jumlah || selisihHari(m.tanggal, b.tanggal) > JARAK_HARI) continue;
      if (pilih < 0 || selisihHari(m.tanggal, b.tanggal) < selisihHari(bebas[pilih].tanggal, b.tanggal)) pilih = i;
    }
    if (pilih < 0) continue;
    await pasang.run(bebas[pilih].id, b.id);
    bebas.splice(pilih, 1);
    n++;
  }
  return n;
}

/** Simpan isi file mutasi untuk satu akun, lalu cocokkan otomatis. Pemanggil membungkusnya dalam transaksi. */
async function unggah(db, akunId, buffer, oleh = '') {
  const a = await kas.ambilAkun(db, akunId);
  const baris = bacaMutasiBank(buffer);
  const tambah = db.prepare('INSERT INTO bank_baris (akun_id, tanggal, jumlah, keterangan, saldo, kunci, oleh, dibuat) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING');
  const urut = new Map(); // baris yang isinya persis sama dalam satu file dibedakan urutannya
  let baru = 0;
  for (const b of baris) {
    const dasar = `${b.tanggal}|${b.jumlah}|${b.keterangan}`;
    const ke = (urut.get(dasar) || 0) + 1;
    urut.set(dasar, ke);
    baru += Number((await tambah.run(a.id, b.tanggal, b.jumlah, b.keterangan, b.saldo, `${dasar}|${ke}`, oleh, sekarang())).changes);
  }
  return { dibaca: baris.length, baru, sudahAda: baris.length - baru, cocok: await cocokkanOtomatis(db, a.id) };
}

async function ambilBaris(db, id) {
  const b = await db.prepare('SELECT * FROM bank_baris WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!b) throw new Error('Baris mutasi bank tidak ditemukan.');
  return b;
}

/** Kunci akun milik baris bank itu, lalu baca ulang barisnya (keadaannya bisa berubah selagi menunggu kunci) dan jalankan `kerja`. */
async function denganBarisTerkunci(db, barisId, kerja) {
  const { akun_id: akunId } = await ambilBaris(db, barisId);
  return kas.denganKunciAkun(db, akunId, async () => await kerja(await ambilBaris(db, barisId)));
}

/** Cocokkan manual satu baris bank dengan satu mutasi Kas & Bank (harus akun dan jumlah yang sama). */
async function cocokkan(db, barisId, mutasiId) {
  return denganBarisTerkunci(db, barisId, async (b) => await cocokkanTerkunci(db, b, mutasiId));
}
async function cocokkanTerkunci(db, b, mutasiId) {
  const m = await db.prepare('SELECT * FROM kas_mutasi WHERE id = ?').get(parseInt(mutasiId, 10) || 0);
  if (!m || m.akun_id !== b.akun_id) throw new Error('Mutasi Kas & Bank itu bukan dari akun yang sama.');
  if (bulat(m.jumlah) !== b.jumlah) throw new Error('Jumlahnya berbeda, jadi tidak bisa dicocokkan.');
  if (await db.prepare('SELECT 1 AS x FROM bank_baris WHERE kas_mutasi_id = ? AND id <> ?').get(m.id, b.id)) throw new Error('Mutasi itu sudah dicocokkan dengan baris bank lain.');
  await db.prepare('UPDATE bank_baris SET kas_mutasi_id = ?, abaikan = 0 WHERE id = ?').run(m.id, b.id);
  return true;
}

async function lepas(db, barisId) {
  await db.prepare('UPDATE bank_baris SET kas_mutasi_id = NULL WHERE id = ?').run((await ambilBaris(db, barisId)).id);
  return true;
}

/** Tandai baris bank tidak perlu dicatat (misalnya sudah termasuk saldo awal akun). */
async function abaikan(db, barisId, ya) {
  return denganBarisTerkunci(db, barisId, async (b) => await abaikanTerkunci(db, b, ya));
}
async function abaikanTerkunci(db, b, ya) {
  if (b.kas_mutasi_id) throw new Error('Baris ini sudah punya pasangan. Lepas dulu pasangannya.');
  await db.prepare('UPDATE bank_baris SET abaikan = ? WHERE id = ?').run(ya ? 1 : 0, b.id);
  return true;
}

/** Catat baris bank yang belum ada di buku sebagai mutasi manual Kas & Bank, lalu langsung dipasangkan. */
async function catatDariBank(db, barisId, isian, oleh = '', opsi = {}) {
  return denganBarisTerkunci(db, barisId, async (b) => await catatDariBankTerkunci(db, b, isian, oleh, opsi));
}
async function catatDariBankTerkunci(db, b, { kategori, keterangan, untuk }, oleh = '', { lingkup = 0 } = {}) {
  if (b.kas_mutasi_id) throw new Error('Baris ini sudah punya pasangan.');
  const arah = b.jumlah > 0 ? 'masuk' : 'keluar';
  if (!kas.KATEGORI_MANUAL[arah].includes(kategori)) throw new Error('Kategori itu dicatat dari menunya sendiri (Pengeluaran, Hutang & Piutang, atau Tagihan Pemasok). Catat di sana dengan tanggal yang sama, lalu tekan "Cocokkan otomatis".');
  const id = await kas.catat(db, { tanggal: b.tanggal, akun_id: b.akun_id, arah, jumlah: Math.abs(b.jumlah), kategori, keterangan: keterangan || b.keterangan }, oleh, { untuk, lingkup });
  await db.prepare('UPDATE bank_baris SET kas_mutasi_id = ?, abaikan = 0 WHERE id = ?').run(id, b.id);
  return id;
}

/** Hapus baris bank satu akun pada satu bulan (untuk upload ulang file yang salah). */
async function kosongkan(db, akunId, bulan) {
  if (!/^\d{4}-\d{2}$/.test(String(bulan))) throw new Error('Pilih bulannya.');
  return Number((await db.prepare('DELETE FROM bank_baris WHERE akun_id = ? AND tanggal ILIKE ? ESCAPE \'\'').run(parseInt(akunId, 10) || 0, `${bulan}%`)).changes);
}

/** Keadaan rekonsiliasi satu akun pada satu bulan. */
async function ringkasan(db, akunId, bulan) {
  const a = await kas.ambilAkun(db, akunId);
  const bln = /^\d{4}-\d{2}$/.test(String(bulan)) ? bulan : hariIni().slice(0, 7);
  const bank = await db.prepare(`SELECT b.id, b.tanggal, b.jumlah, b.keterangan, b.saldo, b.abaikan, b.kas_mutasi_id,
      m.tanggal AS kas_tanggal, m.keterangan AS kas_keterangan
    FROM bank_baris b LEFT JOIN kas_mutasi m ON m.id = b.kas_mutasi_id WHERE b.akun_id = ? AND b.tanggal ILIKE ? ESCAPE '' ORDER BY b.tanggal, b.id`).all(a.id, `${bln}%`);
  const hanyaBuku = (await db.prepare(`SELECT m.id, m.tanggal, m.jumlah, m.keterangan, m.kategori FROM kas_mutasi m WHERE m.akun_id = ? AND m.tanggal ILIKE ? ESCAPE ''
    AND NOT EXISTS (SELECT 1 FROM bank_baris b WHERE b.kas_mutasi_id = m.id) ORDER BY m.tanggal, m.id`).all(a.id, `${bln}%`))
    .map((m) => ({ ...m, nama_kategori: kas.NAMA_KATEGORI[m.kategori] || m.kategori }));
  const cocok = bank.filter((b) => b.kas_mutasi_id);
  const hanyaBank = bank.filter((b) => !b.kas_mutasi_id && !b.abaikan);
  // Saldo menurut bank = saldo pada baris terakhir file; dibandingkan dengan saldo buku pada tanggal yang sama.
  const terakhir = await db.prepare('SELECT tanggal, saldo FROM bank_baris WHERE akun_id = ? AND saldo IS NOT NULL ORDER BY tanggal DESC, id DESC LIMIT 1').get(a.id);
  let saldoBuku = null;
  if (terakhir) saldoBuku = a.saldo_awal + (await db.prepare('SELECT COALESCE(SUM(jumlah), 0) AS n FROM kas_mutasi WHERE akun_id = ? AND tanggal <= ?').get(a.id, terakhir.tanggal)).n;
  const jumlah = (b) => b.reduce((s, x) => s + x.jumlah, 0);
  return {
    akun: { id: a.id, nama: a.nama }, bulan: bln, bank,
    hanyaBank, hanyaBuku, jumlahCocok: cocok.length, jumlahAbaikan: bank.filter((b) => b.abaikan).length,
    nilaiHanyaBank: jumlah(hanyaBank), nilaiHanyaBuku: jumlah(hanyaBuku),
    saldoBank: terakhir ? { tanggal: terakhir.tanggal, saldo: terakhir.saldo, saldoBuku, selisih: terakhir.saldo - saldoBuku } : null,
    kategoriManual: kas.kategoriManual(),
  };
}

module.exports = { bacaMutasiBank, unggah, cocokkanOtomatis, cocokkan, lepas, abaikan, catatDariBank, kosongkan, ringkasan };
