// Laporan otomatis ke grup Telegram, satu topik untuk tiap jenis kejadian.
//
// Kejadian tidak dikirim satu per satu (scan bisa ratusan kali sehari dan Telegram membatasi
// jumlah pesan per menit). Tiap kejadian ditampung dulu, lalu dikirim sebagai SATU pesan per
// topik setiap kira-kira satu menit.
const { simpanPengaturan, nilaiPengaturan, denganKunciPengaturan } = require('./db');
const { kirimTelegram, panggilTelegram, ambilSambungan } = require('./telegram');

// kunci: { nama topik di Telegram, penjelasan untuk layar pengaturan }
const TOPIK = {
  order_masuk: { nama: 'Order Masuk', ket: 'Setiap file orderan di-upload: jumlah pesanan baru dan yang diperbarui' },
  ambil: { nama: 'Scan Ambil Barang', ket: 'Resi yang di-scan di tab Ambil Barang' },
  packing: { nama: 'Scan QC + Packing', ket: 'Resi yang di-scan di tab QC & Packing' },
  siap: { nama: 'Scan Siap Kirim', ket: 'Resi yang di-scan di tab Siap Kirim, dan saat kurir mengambil paket' },
  batal: { nama: 'Scan Cancel', ket: 'Paket sisa yang di-scan sebagai cancel' },
  retur_baik: { nama: 'Retur Baik', ket: 'Barang retur yang diterima dalam kondisi baik' },
  retur_rijek: { nama: 'Retur Reject', ket: 'Barang retur yang diterima dalam kondisi rijek' },
  pencairan: { nama: 'Pencairan', ket: 'Setiap file pencairan di-upload: jumlah pesanan cair dan totalnya' },
  omzet: { nama: 'Report Omzet Harian', ket: 'Ringkasan harian semua toko, pada jam yang dipilih' },
  peringatan: { nama: 'Peringatan', ket: 'Stok kurang untuk orderan masuk, dan pesanan batal yang paketnya perlu ditarik' },
  stok: { nama: 'Stok Gudang', ket: 'Barang masuk, hitung fisik, tambah / ubah barang (termasuk modal), dan upload stok' },
  beli: { nama: 'Pembelian', ket: 'Pemasok, pengajuan, PO, tagihan dan pembayarannya, serta retur ke pemasok' },
  kas: { nama: 'Kas & Bank', ket: 'Uang masuk dan keluar, transfer antar akun, pengeluaran, hutang & piutang, dan perubahan akun kas / bank' },
  admin: { nama: 'Aktivitas Admin', ket: 'Perubahan akun, hak akses, toko, pengaturan, profil, penomoran, pajak, dan sambungan' },
};

/** Bot membuat satu topik bernama bebas (untuk obrolan, bukan laporan otomatis). */
async function buatTopikBebas(db, nama, ambil = fetch) {
  const n = String(nama || '').replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 64) throw new Error('Nama topik 2 sampai 64 karakter.');
  const hasil = await panggilTelegram(db, 'createForumTopic', { name: n }, ambil);
  return { nama: n, nomor: hasil.message_thread_id };
}

async function bacaJson(db, kunci, bawaan) {
  try { return JSON.parse(await nilaiPengaturan(db, kunci) || 'null') ?? bawaan; } catch (e) { return bawaan; }
}

/** Keadaan tiap topik: nomor topik di grup (0 = belum ada) dan apakah laporannya dinyalakan. */
async function daftarTopik(db) {
  const nomor = await bacaJson(db, 'telegram_topik', {});
  const mati = await bacaJson(db, 'telegram_lapor_mati', []);
  return Object.entries(TOPIK).map(([kunci, t]) => ({
    kunci, nama: t.nama, ket: t.ket, nomor: Number(nomor[kunci]) || 0, aktif: !mati.includes(kunci),
  }));
}

/** Simpan nomor topik dan nyala/mati tiap laporan. `isian` = { kunci: { nomor, aktif } }. */
async function simpanTopik(db, isian) {
  return denganKunciPengaturan(db, ['telegram_topik', 'telegram_lapor_mati'], async () => await simpanTopikTerkunci(db, isian));
}
async function simpanTopikTerkunci(db, isian) {
  const nomor = await bacaJson(db, 'telegram_topik', {});
  const mati = new Set(await bacaJson(db, 'telegram_lapor_mati', []));
  for (const [kunci, v] of Object.entries(isian || {})) {
    if (!TOPIK[kunci] || !v) continue;
    if (v.nomor !== undefined) {
      const n = parseInt(v.nomor, 10) || 0;
      if (n < 0 || n > 1e9) throw new Error('Nomor topik tidak sah.');
      if (n) nomor[kunci] = n; else delete nomor[kunci];
    }
    if (v.aktif !== undefined) { if (v.aktif) mati.delete(kunci); else mati.add(kunci); }
  }
  await simpanPengaturan(db, 'telegram_topik', JSON.stringify(nomor));
  await simpanPengaturan(db, 'telegram_lapor_mati', JSON.stringify([...mati]));
  return daftarTopik(db);
}

/**
 * Bot membuat sendiri topik yang belum punya nomor. Bot harus admin grup dengan izin "Kelola Topik".
 * Mengembalikan daftar topik terbaru dan nama topik yang baru dibuat.
 */
let sedangMembuatTopik = false;

async function buatTopikYangBelumAda(db, ambil = fetch) {
  // Pembuatan topik butuh beberapa detik. Kalau tombolnya ditekan lagi (atau halaman dimuat ulang
  // lalu ditekan lagi) saat masih berjalan, permintaan kedua DITOLAK; dulu keduanya berjalan
  // bersamaan dan menghasilkan topik kembar.
  if (sedangMembuatTopik) throw new Error('Topik sedang dibuat. Tunggu sampai selesai, jangan ditekan lagi.');
  sedangMembuatTopik = true;
  const dibuat = [];
  const hilang = [];
  try {
    // Topik yang nomornya tersimpan tetapi sudah dihapus di Telegram: nomornya dikosongkan
    // supaya dibuat ulang di bawah.
    for (const t of await daftarTopik(db)) {
      if (t.nomor && !(await topikMasihAda(db, t.nomor, ambil))) {
        await simpanTopik(db, { [t.kunci]: { nomor: 0 } });
        hilang.push(t.nama);
      }
    }
    for (const kunci of Object.keys(TOPIK)) {
      // Dibaca ulang tiap putaran, supaya topik yang baru saja mendapat nomor tidak dibuat lagi.
      const t = (await daftarTopik(db)).find((x) => x.kunci === kunci);
      if (t.nomor) continue;
      const hasil = await panggilTelegram(db, 'createForumTopic', { name: t.nama }, ambil);
      await simpanTopik(db, { [kunci]: { nomor: hasil.message_thread_id } });
      dibuat.push(t.nama);
    }
  } finally {
    sedangMembuatTopik = false;
  }
  return { topik: await daftarTopik(db), dibuat, hilang };
}

/**
 * Apakah topik bernomor ini masih ada di grup? Telegram tidak punya perintah "lihat topik",
 * jadi dipakai perintah "buka kembali topik": untuk topik yang ada dan memang terbuka, Telegram
 * menjawab "tidak ada yang berubah"; untuk topik yang sudah dihapus, menjawab "tidak ditemukan".
 * Kalau jawabannya tidak jelas, topik dianggap MASIH ADA (lebih aman daripada membuat kembaran).
 */
async function topikMasihAda(db, nomor, ambil = fetch) {
  const j = await panggilTelegram(db, 'reopenForumTopic', { message_thread_id: Number(nomor) }, ambil, { mentah: true });
  if (j.ok) return true;
  return !/TOPIC_ID_INVALID|TOPIC_DELETED|thread not found|topic.*not found|message to .* not found/i.test(j.keterangan);
}

// ---------- Antrean laporan (di ingatan server; hilang kalau server dinyalakan ulang) ----------
const antrean = new Map(); // kunci topik -> daftar baris
const BARIS_MAKS = 400; // pengaman supaya ingatan tidak membengkak kalau Telegram lama tidak terjangkau

/** Tampung satu baris laporan. Tidak melakukan apa-apa kalau Telegram belum dipasang atau laporannya dimatikan. */
async function lapor(db, kunci, baris) {
  if (!TOPIK[kunci] || !baris) return false;
  // Cek token dulu: kalau belum terpasang, tidak perlu baca pengaturan lain (lapor dipanggil tiap scan).
  const token = await nilaiPengaturan(db, 'telegram_token');
  if (!token) return false;
  const s = await ambilSambungan(db);
  if (!s.chat) return false;
  if ((await bacaJson(db, 'telegram_lapor_mati', [])).includes(kunci)) return false;
  const daftar = antrean.get(kunci) || [];
  if (daftar.length < BARIS_MAKS) daftar.push(String(baris).replace(/\s+/g, ' ').slice(0, 300));
  antrean.set(kunci, daftar);
  return true;
}

/** Gabungkan baris menjadi satu pesan (maksimal ±3.300 huruf); sisanya disebut jumlahnya saja. */
function susunPesan(baris) {
  const pakai = [];
  let panjang = 0;
  for (const b of baris) {
    if (panjang + b.length + 1 > 3300) break;
    pakai.push(b);
    panjang += b.length + 1;
  }
  const sisa = baris.length - pakai.length;
  return (baris.length > 1 ? `${baris.length} catatan:\n` : '') + pakai.join('\n') + (sisa ? `\n… dan ${sisa} lainnya` : '');
}

/**
 * Kirim semua yang tertampung, satu pesan per topik. Dipanggil server tiap menit.
 * Topik yang gagal terkirim tetap disimpan untuk dicoba lagi pada giliran berikutnya.
 */
async function kirimAntrean(db, ambil = fetch) {
  if (!antrean.size) return 0;
  const nomor = await bacaJson(db, 'telegram_topik', {});
  let terkirim = 0;
  for (const [kunci, baris] of [...antrean.entries()]) {
    if (!baris.length) { antrean.delete(kunci); continue; }
    antrean.delete(kunci);
    try {
      // Topik yang belum punya nomor: pesan masuk ke bagian umum grup, diawali nama laporannya.
      const topik = Number(nomor[kunci]) || 0;
      await kirimTelegram(db, (topik ? '' : `[${TOPIK[kunci].nama}]\n`) + susunPesan(baris), ambil, topik ? { topik } : {});
      terkirim++;
    } catch (e) {
      const lama = antrean.get(kunci) || [];
      antrean.set(kunci, [...baris, ...lama].slice(0, BARIS_MAKS));
      console.error(`Laporan Telegram "${kunci}" gagal:`, e.message);
    }
  }
  return terkirim;
}

const jumlahAntrean = () => [...antrean.values()].reduce((n, b) => n + b.length, 0);
const kosongkanAntrean = () => antrean.clear();

module.exports = { TOPIK, daftarTopik, simpanTopik, buatTopikYangBelumAda, buatTopikBebas, lapor, kirimAntrean, susunPesan, jumlahAntrean, kosongkanAntrean };
