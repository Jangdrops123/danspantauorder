// Riwayat perubahan: catatan siapa mengubah apa dan kapan (menu Admin > Riwayat Perubahan).
// Dicatat otomatis untuk setiap permintaan ubah-data yang berhasil; scan resi tidak
// dicatat di sini karena sudah punya catatan sendiri dan jumlahnya sangat banyak.
const { sekarang } = require('./waktu');
const { lapor } = require('./lapor');

// [pola alamat, keterangan, topik Telegram]. Alamat yang tidak ada di daftar ini tidak dicatat.
// Unsur ketiga (kalau ada) = jenis laporan Telegram yang ikut dikirimi kabar perubahan ini.
const AKSI = [
  [/^\/unggah\/order$/, 'Upload file order'],
  [/^\/unggah\/pencairan$/, 'Upload file pencairan'],
  [/^\/order\/\d+\/klaim$/, 'Ubah status pengajuan ke marketplace'],
  [/^\/scan\/kurir-ambil$/, 'Tandai kurir sudah mengambil paket'],
  [/^\/scan\/tahap\/\w+\/\d+\/batal$/, 'Batalkan scan'],
  [/^\/retur\/\d+$/, 'Catat barang retur'],
  [/^\/retur\/\d+\/batal$/, 'Hapus catatan retur'],
  [/^\/stok\/barang$/, 'Tambah barang', 'stok'],
  [/^\/stok\/masuk$/, 'Stok masuk', 'stok'],
  [/^\/stok\/keluar$/, 'Stok keluar', 'stok'],
  [/^\/stok\/barang\/\d+$/, 'Ubah barang (nama, modal, stok minimum)', 'stok'],
  [/^\/stok\/barang\/\d+\/opname$/, 'Hitung fisik stok', 'stok'],
  [/^\/perusahaan$/, 'Tambah perusahaan'],
  [/^\/perusahaan\/\d+$/, 'Ubah perusahaan'],
  [/^\/pengguna\/\d+\/perusahaan$/, 'Ubah akses perusahaan akun'],
  [/^\/pos\/jaga\/mulai$/, 'Kasir: mulai jaga'],
  [/^\/pos\/jaga\/selesai$/, 'Kasir: selesai jaga'],
  [/^\/pos\/jual\/\d+\/batal$/, 'Kasir: batalkan penjualan'],
  [/^\/pos\/jual\/\d+\/ubah$/, 'Kasir: ubah pelanggan/catatan penjualan'],
  [/^\/pos\/jual\/\d+\/batal-riwayat$/, 'Kasir: batalkan penjualan (riwayat)'],
  [/^\/lokasi$/, 'Tambah lokasi rak', 'stok'],
  [/^\/lokasi\/berurutan$/, 'Tambah banyak lokasi rak', 'stok'],
  [/^\/lokasi\/\d+$/, 'Ubah lokasi rak', 'stok'],
  [/^\/lokasi\/\d+\/hapus$/, 'Hapus lokasi rak', 'stok'],
  [/^\/terima\/\d+\/posting$/, 'Posting barang masuk (stok bertambah)', 'stok'],
  [/^\/terima\/\d+\/batal$/, 'Batalkan dokumen barang masuk', 'stok'],
  [/^\/opname$/, 'Buat sesi stok opname', 'stok'],
  [/^\/opname\/\d+\/ajukan$/, 'Ajukan hasil stok opname', 'stok'],
  [/^\/opname\/\d+\/kembalikan$/, 'Minta hitung ulang stok opname', 'stok'],
  [/^\/opname\/\d+\/setujui$/, 'Setujui stok opname (stok dikoreksi)', 'stok'],
  [/^\/opname\/\d+\/batal$/, 'Batalkan stok opname', 'stok'],
  [/^\/rijek$/, 'Catat barang rijek', 'stok'],
  [/^\/rijek\/\d+\/tindak$/, 'Tindak lanjut barang rijek', 'stok'],
  [/^\/rijek\/\d+\/batal-tindak$/, 'Batalkan tindak lanjut barang rijek', 'stok'],
  [/^\/rijek\/\d+\/hapus$/, 'Hapus catatan barang rijek', 'stok'],
  [/^\/rijek\/\d+\/foto$/, 'Tambah foto barang rijek'],
  [/^\/rijek\/foto\/\d+\/hapus$/, 'Hapus foto barang rijek'],
  [/^\/lokasi\/barang\/\d+\/lain$/, 'Ubah rak lain barang'],
  [/^\/pemasok$/, 'Tambah pemasok', 'beli'],
  [/^\/pemasok\/\d+$/, 'Ubah pemasok', 'beli'],
  [/^\/pengajuan$/, 'Buat pengajuan pembelian', 'beli'],
  [/^\/pengajuan\/\d+\/putuskan$/, 'Putuskan pengajuan pembelian', 'beli'],
  [/^\/pengajuan\/\d+\/batal$/, 'Batalkan pengajuan pembelian', 'beli'],
  [/^\/po\/\d+\/pesan$/, 'Terbitkan PO', 'beli'],
  [/^\/po\/\d+\/tutup$/, 'Tutup PO', 'beli'],
  [/^\/po\/\d+\/batal$/, 'Batalkan PO', 'beli'],
  [/^\/tagihan$/, 'Catat tagihan pemasok', 'beli'],
  [/^\/tagihan\/\d+\/bayar$/, 'Catat pembayaran tagihan pemasok', 'beli'],
  [/^\/tagihan\/bayar\/\d+\/hapus$/, 'Hapus pembayaran tagihan pemasok', 'beli'],
  [/^\/tagihan\/\d+\/batal$/, 'Batalkan tagihan pemasok', 'beli'],
  [/^\/retur-beli\/\d+\/kirim$/, 'Kirim retur ke pemasok (stok berkurang)', 'beli'],
  [/^\/retur-beli\/\d+\/selesai$/, 'Selesaikan retur ke pemasok', 'beli'],
  [/^\/retur-beli\/\d+\/batal$/, 'Batalkan retur ke pemasok', 'beli'],
  [/^\/tagihan\/\d+\/lampiran$/, 'Tambah lampiran tagihan'],
  [/^\/lampiran\/\d+\/hapus$/, 'Hapus lampiran'],
  [/^\/kas\/akun$/, 'Tambah akun kas / bank', 'kas'],
  [/^\/kas\/akun\/\d+$/, 'Ubah akun kas / bank', 'kas'],
  [/^\/kas$/, 'Catat uang masuk / keluar', 'kas'],
  [/^\/kas\/transfer$/, 'Transfer antar akun kas / bank', 'kas'],
  [/^\/kas\/\d+\/hapus$/, 'Hapus mutasi kas / bank', 'kas'],
  [/^\/pengeluaran$/, 'Catat pengeluaran', 'kas'],
  [/^\/pengeluaran\/\d+$/, 'Ubah keterangan pengeluaran', 'kas'],
  [/^\/pengeluaran\/\d+\/bayar$/, 'Bayar pengeluaran', 'kas'],
  [/^\/pengeluaran\/bayar\/\d+\/hapus$/, 'Hapus pembayaran pengeluaran', 'kas'],
  [/^\/pengeluaran\/\d+\/batal$/, 'Batalkan pengeluaran', 'kas'],
  [/^\/pengeluaran\/\d+\/lampiran$/, 'Tambah lampiran pengeluaran'],
  [/^\/pengeluaran\/kategori(\/\d+)?$/, 'Ubah kategori biaya', 'kas'],
  [/^\/pengeluaran\/rutin(\/\d+)?$/, 'Ubah biaya rutin', 'kas'],
  [/^\/hutang-piutang$/, 'Catat hutang / piutang', 'kas'],
  [/^\/hutang-piutang\/\d+\/bayar$/, 'Catat pelunasan hutang / piutang', 'kas'],
  [/^\/hutang-piutang\/bayar\/\d+\/hapus$/, 'Hapus pelunasan hutang / piutang', 'kas'],
  [/^\/hutang-piutang\/\d+\/batal$/, 'Batalkan hutang / piutang', 'kas'],
  [/^\/buku-besar\/jurnal$/, 'Buat jurnal manual', 'kas'],
  [/^\/buku-besar\/jurnal\/\d+\/batal$/, 'Batalkan jurnal manual', 'kas'],
  [/^\/buku-besar\/akun$/, 'Tambah / ubah akun buku besar', 'kas'],
  [/^\/buku-besar\/tutup$/, 'Tutup / buka kembali buku', 'kas'],
  [/^\/rekonsiliasi\/unggah$/, 'Upload mutasi bank', 'kas'],
  [/^\/rekonsiliasi\/kosongkan$/, 'Hapus mutasi bank satu bulan', 'kas'],
  [/^\/rekonsiliasi\/\d+\/catat$/, 'Catat mutasi bank ke Kas & Bank', 'kas'],
  [/^\/karyawan$/, 'Tambah karyawan', 'admin'],
  [/^\/karyawan\/\d+$/, 'Ubah data karyawan', 'admin'],
  [/^\/karyawan\/aturan$/, 'Ubah aturan kepegawaian', 'admin'],
  [/^\/absensi\/atur$/, 'Ubah absensi karyawan'],
  [/^\/cuti$/, 'Ajukan cuti / izin'],
  [/^\/cuti\/\d+\/putuskan$/, 'Putuskan cuti / izin'],
  [/^\/cuti\/\d+\/batal$/, 'Batalkan cuti / izin'],
  [/^\/lembur$/, 'Ajukan lembur'],
  [/^\/lembur\/\d+\/putuskan$/, 'Putuskan lembur'],
  [/^\/lembur\/\d+\/batal$/, 'Batalkan lembur'],
  [/^\/kasbon$/, 'Ajukan kasbon'],
  [/^\/kasbon\/\d+\/putuskan$/, 'Putuskan kasbon', 'kas'],
  [/^\/kasbon\/\d+\/batal$/, 'Batalkan pengajuan kasbon'],
  [/^\/penggajian$/, 'Hitung gaji bulanan', 'admin'],
  [/^\/penggajian\/slip\/\d+$/, 'Ubah slip gaji', 'admin'],
  [/^\/penggajian\/\d+\/final$/, 'Finalkan gaji (uang keluar)', 'kas'],
  [/^\/penggajian\/\d+\/buka$/, 'Buka lagi gaji yang sudah final', 'kas'],
  [/^\/penggajian\/\d+\/hapus$/, 'Hapus draf gaji', 'admin'],
  [/^\/impor\/[a-z-]+\/simpan$/, 'Upload massal dari file', 'admin'],
  [/^\/toko$/, 'Tambah toko', 'admin'],
  [/^\/toko\/\d+$/, 'Ubah toko', 'admin'],
  [/^\/toko\/\d+\/akun-kas$/, 'Atur akun pencairan toko', 'kas'],
  [/^\/pengguna$/, 'Tambah akun', 'admin'],
  [/^\/pengguna\/\d+$/, 'Ubah akun', 'admin'],
  [/^\/peran$/, 'Tambah peran', 'admin'],
  [/^\/peran\/\d+$/, 'Ubah hak akses peran', 'admin'],
  [/^\/peran\/\d+\/hapus$/, 'Hapus peran', 'admin'],
  [/^\/pengaturan$/, 'Ubah pengaturan', 'admin'],
  [/^\/profil$/, 'Ubah profil perusahaan', 'admin'],
  [/^\/profil\/logo$/, 'Ganti logo perusahaan', 'admin'],
  [/^\/profil\/logo\/hapus$/, 'Hapus logo perusahaan', 'admin'],
  [/^\/sandi-saya$/, 'Ganti kata sandi sendiri'],
  [/^\/penomoran\/\w+$/, 'Ubah format nomor dokumen', 'admin'],
  [/^\/pajak$/, 'Ubah pengaturan pajak', 'admin'],
  [/^\/sambungan\/desty$/, 'Ubah sambungan Desty', 'admin'],
  [/^\/sambungan\/desty\/ajukan$/, 'Ajukan izin sambungan ke Desty', 'admin'],
  [/^\/sambungan\/desty\/akses$/, 'Pasang data akses dari Desty', 'admin'],
  [/^\/sambungan\/desty\/kunci$/, 'Ambil kunci akses Desty', 'admin'],
  [/^\/sambungan\/desty\/putuskan$/, 'Putuskan sambungan Desty', 'admin'],
  [/^\/sambungan\/desty\/toko$/, 'Pasangkan toko Desty', 'admin'],
  [/^\/sambungan\/desty\/tarik$/, 'Tarik pesanan dari Desty sekarang'],
  [/^\/sambungan\/telegram$/, 'Ubah sambungan Telegram', 'admin'],
  [/^\/sambungan\/telegram\/tes$/, 'Tes kirim Telegram'],
  [/^\/sambungan\/telegram\/topik$/, 'Ubah topik laporan Telegram'],
  [/^\/sambungan\/telegram\/buat-topik$/, 'Buat topik Telegram otomatis'],
  [/^\/sambungan\/telegram\/topik-baru$/, 'Buat topik Telegram baru'],
  [/^\/sambungan\/telegram\/kirim-ringkasan$/, 'Kirim ringkasan ke Telegram'],
];

// Isian yang tidak boleh ikut tercatat.
const RAHASIA = ['sandi', 'pengelola', 'lama', 'baru', 'token', 'applyId', 'usernameDesty', 'mobile', 'hpAkun'];

async function catat(db, oleh, aksi, rincian = '') {
  await db.prepare('INSERT INTO riwayat (pada, oleh, aksi, rincian) VALUES (?, ?, ?, ?)')
    .run(sekarang(), String(oleh || ''), String(aksi).slice(0, 120), String(rincian || '').slice(0, 400));
}

function ringkasIsian(req) {
  const bagian = [];
  const nomor = req.path.match(/\/(\d+)(?:\/|$)/);
  if (nomor) bagian.push(`#${nomor[1]}`);
  if (req.file) bagian.push(`file: ${Buffer.from(req.file.originalname || '', 'latin1').toString('utf8').slice(0, 80)}`);
  for (const [k, v] of Object.entries(req.body || {})) {
    if (RAHASIA.includes(k)) { bagian.push(`${k}: (disembunyikan)`); continue; }
    const teks = typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
    if (teks !== '' && teks !== undefined) bagian.push(`${k}: ${String(teks).slice(0, 120)}`);
  }
  return bagian.join(' · ');
}

/** Pasang pencatat otomatis pada router (setelah pemeriksaan "sudah masuk"). */
function pasangPencatat(r, db) {
  r.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    const cocok = AKSI.find(([pola]) => pola.test(req.path));
    if (!cocok) return next();
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      // Ditulis setelah jawaban terkirim; galatnya ditangkap di sini supaya tidak pernah menjadi penolakan tak tertangani.
      (async () => {
        const oleh = req.pengguna && req.pengguna.nama;
        const rincian = ringkasIsian(req);
        await catat(db, oleh, cocok[1], rincian);
        if (cocok[2]) {
          // Untuk perubahan stok, nomor barang diganti kodenya supaya laporannya bisa dibaca.
          const idBarang = cocok[2] === 'stok' && (req.path.match(/^\/stok\/barang\/(\d+)/) || [])[1];
          const barang = idBarang ? await db.prepare('SELECT kode FROM barang WHERE id = ?').get(Number(idBarang)) : null;
          const isi = (barang ? rincian.replace(`#${idBarang}`, barang.kode) : rincian).slice(0, 180);
          await lapor(db, cocok[2], `${sekarang().slice(11, 16)} ${cocok[1]}${isi ? ` · ${isi}` : ''} · ${oleh || '-'}`);
        }
      })().catch((e) => console.error('Riwayat gagal dicatat:', e.message));
    });
    next();
  });
}

async function daftarRiwayat(db, { cari = '', halaman = 1, perHalaman = 100, lihatNama = false } = {}) {
  const kata = String(cari || '').trim().replace(/[%_]/g, '');
  const di = kata ? 'WHERE oleh ILIKE ? ESCAPE \'\' OR aksi ILIKE ? ESCAPE \'\' OR rincian ILIKE ? ESCAPE \'\'' : '';
  const nilai = kata ? [`%${kata}%`, `%${kata}%`, `%${kata}%`] : [];
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM riwayat ${di}`).get(...nilai)).n;
  const hal = Math.max(1, parseInt(halaman, 10) || 1);
  const baris = await db.prepare(`SELECT pada, oleh, aksi, rincian FROM riwayat ${di} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...nilai, perHalaman, (hal - 1) * perHalaman);
  // Bagi akun selain pengembang, nama akun pengembang ditulis "Pengembang" (catatannya sendiri tidak disembunyikan).
  if (!lihatNama) {
    const nama = new Set((await db.prepare('SELECT nama FROM pengguna WHERE pengembang = 1').all()).map((p) => p.nama));
    for (const b of baris) if (nama.has(b.oleh)) b.oleh = 'Pengembang';
  }
  return { total, halaman: hal, perHalaman, baris };
}

module.exports = { catat, pasangPencatat, daftarRiwayat };
