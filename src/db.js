// Database aplikasi (PostgreSQL). Skema di src/skema.sql; lapisan koneksi dan transaksi di src/db-pg.js.
const fs = require('node:fs');
const path = require('node:path');
const { bukaPool, transaksi, titikSimpan, kunciBaris, denganKunci, PESAN_SIBUK, PESAN_UNIK } = require('./db-pg');

const SKEMA = fs.readFileSync(path.join(__dirname, 'skema.sql'), 'utf8');

const BAWAAN = {
  // Sudah dikirim lebih dari sekian hari tapi uangnya belum cair -> sarankan ajukan ke marketplace.
  batas_hari_cair: '30',
  // Sudah berstatus retur lebih dari sekian hari tapi barangnya belum datang -> sarankan ajukan.
  batas_hari_retur: '21',
  // Tema tampilan yang berlaku untuk semua pengguna (dipilih admin di menu Pengaturan).
  tema: 'aurora',
  // Video bukti yang lebih tua dari sekian hari dihapus otomatis. 0 = disimpan selamanya.
  simpan_video_hari: '0',
  // Profil perusahaan (menu Admin > Profil Perusahaan).
  perusahaan_nama: '',
  perusahaan_alamat: '',
  perusahaan_telepon: '',
  perusahaan_email: '',
  perusahaan_npwp: '',
  perusahaan_logo: '',
  // Pajak (menu Admin > Pengaturan Pajak).
  // 1 = usaha sudah menjalankan kewajiban pajak. Selama 0, semua hitungan dan isian pajak disembunyikan.
  pajak_aktif: '0',
  pajak_pkp: '0', // 1 = Pengusaha Kena Pajak (memungut PPN)
  pajak_ppn: '11', // tarif PPN dalam persen
  pajak_harga_termasuk: '1', // 1 = harga jual sudah termasuk PPN
  pajak_pph_final: '0.5', // tarif PPh final UMKM dalam persen dari omzet
  // Sambungan Telegram (menu Admin > Sambungan). Token bot adalah rahasia: tidak pernah dikirim balik ke layar.
  telegram_token: '',
  telegram_chat: '',
  telegram_harian: '0', // 1 = kirim ringkasan harian
  telegram_jam: '20', // jam kirim (WIB)
  telegram_terakhir: '', // tanggal ringkasan terakhir terkirim
  telegram_topik: '', // JSON: nomor topik grup untuk tiap jenis laporan (lihat src/lapor.js)
  telegram_lapor_mati: '', // JSON: daftar jenis laporan yang dimatikan
  // Tutup buku: dokumen keuangan bertanggal ini atau sebelumnya terkunci (lihat src/kunci-buku.js).
  buku_tutup_sampai: '',
  // Sambungan Desty (menu Admin > Sambungan Desty). Kunci akses adalah rahasia: tidak pernah dikirim ke layar.
  desty_aktif: '0', // 1 = pesanan ditarik otomatis
  desty_nama_pihak: '', desty_email_pihak: '', // pihak kita, dicantumkan di pengajuan izin
  desty_nama_akun: '', desty_email_akun: '', desty_hp_akun: '', // akun utama Desty milik pemilik toko
  desty_pengajuan: '', // nomor pengajuan izin dari Desty
  desty_kunci: '', desty_kunci_habis: '', // kunci akses dan waktu habisnya (milidetik)
  desty_hari: '14', // pesanan yang dibuat sekian hari terakhir ikut dipantau
  desty_selang: '10', // menit antara dua giliran tarik
  desty_terakhir: '', desty_terakhir_coba: '', desty_hasil: '', desty_galat: '',
  // Kabar otomatis dari Desty (webhook). Kunci lama masih diterima sebentar setelah kunci diganti.
  desty_kunci_lama: '', desty_kunci_lama_sampai: '', desty_kait_terakhir: '', desty_kait_jumlah: '0',
  desty_retur_hasil: '', desty_produk_hasil: '', // hasil tarikan retur dan daftar produk yang terakhir (JSON)
  // Kepegawaian (menu Kepegawaian > Data Karyawan > Aturan).
  pegawai_jam_masuk: '08:00',
  pegawai_toleransi: '10', // menit terlambat yang masih dimaafkan
  pegawai_hari_kerja: '26', // hari kerja sebulan, pembagi potongan tidak hadir
  pegawai_bpjs_kes: '1', // persen potongan BPJS Kesehatan dari karyawan
  pegawai_bpjs_jht: '2', // persen potongan JHT dari karyawan
  pegawai_bpjs_jp: '1', // persen potongan Jaminan Pensiun dari karyawan
  // Penomoran dokumen (menu Admin > Penomoran Dokumen). Isinya JSON; kosong = pakai bawaan.
  nomor_aturan: '',
};

// Menu yang boleh dibuka peran "Karyawan" saat pertama dipasang (bisa diubah di menu Hak Akses).
const IZIN_KARYAWAN = ['beranda', 'unggah', 'scan', 'pesanan', 'pencairan', 'retur', 'video', 'stok', 'mutasi', 'stok-masuk', 'stok-keluar', 'laporan'];

// Tema yang tersedia. Menghapus satu tema: hapus dari daftar ini, dari public/js/tema.js, dan file CSS-nya.
const DAFTAR_TEMA = ['aurora', 'kosmik'];

// Penanda migrasi izin dari masa SQLite. Data lama sudah melewatinya, dan IZIN_KARYAWAN sudah memuat hasilnya,
// jadi database baru langsung ditandai selesai (sama dengan isi bukaDb SQLite pada database kosong).
const MIGRASI_SELESAI = ['migrasi_izin_stok_gerak', 'migrasi_izin_laporan', 'migrasi_izin_laporan_2', 'migrasi_izin_pelanggan'];

/** Buka database: pastikan skema ada, lalu isi data awal yang belum ada. Aman dijalankan berulang kali. */
async function bukaDb({ database, schema } = {}) {
  const db = await bukaPool({ database, schema });
  try {
    // SCHEMA public: jangan ikut terpasang di skema uji. 23505: dua pembuka pertama berbarengan, yang kalah cukup memakai punya yang menang.
    await db.exec('CREATE EXTENSION IF NOT EXISTS citext SCHEMA public').catch((e) => { if (e.code !== '23505') throw e; });
    await db.exec(SKEMA);
    await transaksi(db, async () => {
      if (!(await db.prepare('SELECT 1 AS x FROM perusahaan LIMIT 1').get())) {
        await db.prepare('INSERT INTO perusahaan (nama, dibuat) VALUES (?, ?)').run('Perusahaan Utama', require('./waktu').sekarang());
      }
      const isi = db.prepare('INSERT INTO pengaturan (kunci, nilai) VALUES (?, ?) ON CONFLICT DO NOTHING');
      for (const [k, v] of Object.entries(BAWAAN)) await isi.run(k, v);
      for (const k of MIGRASI_SELESAI) await isi.run(k, '1');
      await require('./layanan-pengeluaran').siapkanKategori(db);
      // Dua peran bawaan. Admin selalu boleh semuanya dan tidak bisa diubah (supaya tidak terkunci dari luar).
      const peran = db.prepare('INSERT INTO peran (kunci, nama, izin, tetap) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING');
      await peran.run('admin', 'Admin', '[]', 1);
      await peran.run('karyawan', 'Karyawan', JSON.stringify(IZIN_KARYAWAN), 0);
    });
  } catch (e) {
    await db.tutup();
    throw e;
  }
  return db;
}

async function ambilPengaturan(db) {
  const hasil = { ...BAWAAN };
  for (const r of await db.prepare('SELECT kunci, nilai FROM pengaturan').all()) hasil[r.kunci] = r.nilai;
  return {
    batas_hari_cair: Math.max(1, parseInt(hasil.batas_hari_cair, 10) || 30),
    batas_hari_retur: Math.max(1, parseInt(hasil.batas_hari_retur, 10) || 21),
    tema: DAFTAR_TEMA.includes(hasil.tema) ? hasil.tema : DAFTAR_TEMA[0],
    simpan_video_hari: Math.max(0, parseInt(hasil.simpan_video_hari, 10) || 0),
  };
}

/** Nilai mentah satu pengaturan (teks), misalnya untuk profil perusahaan. */
async function nilaiPengaturan(db, kunci) {
  const r = await db.prepare('SELECT nilai FROM pengaturan WHERE kunci = ?').get(kunci);
  return r ? r.nilai : (BAWAAN[kunci] ?? '');
}

/** Pengaturan yang dibaca, diubah, lalu ditulis ulang: barisnya dikunci (urut kunci) selama `kerja`. Barisnya selalu ada (BAWAAN). */
async function denganKunciPengaturan(db, kunci, kerja) {
  return transaksi(db, async () => {
    await db.prepare('SELECT kunci FROM pengaturan WHERE kunci = ANY(?::text[]) ORDER BY kunci FOR UPDATE').all([].concat(kunci));
    return await kerja();
  });
}

async function simpanPengaturan(db, kunci, nilai) {
  if (!(kunci in BAWAAN)) throw new Error('Pengaturan tidak dikenal.');
  await db.prepare('INSERT INTO pengaturan (kunci, nilai) VALUES (?, ?) ON CONFLICT(kunci) DO UPDATE SET nilai = excluded.nilai')
    .run(kunci, String(nilai));
}

module.exports = { bukaDb, transaksi, titikSimpan, kunciBaris, denganKunci, denganKunciPengaturan, PESAN_SIBUK, PESAN_UNIK, ambilPengaturan, simpanPengaturan, nilaiPengaturan, DAFTAR_TEMA };
