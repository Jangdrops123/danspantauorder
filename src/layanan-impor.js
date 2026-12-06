// Upload Massal: memasukkan banyak data sekaligus dari file Excel / CSV, lengkap dengan file contoh formatnya.
//
// Cara kerja:
//   1. Pengguna mengunduh file contoh (judul kolom + dua baris contoh + lembar "Petunjuk").
//   2. File yang sudah diisi di-upload. Pertama hanya DIPERIKSA (tidak ada yang disimpan): tampil jumlah baris
//      yang siap dan daftar baris yang salah beserta sebabnya.
//   3. Pengguna menekan Simpan: baris yang benar tersimpan, baris yang salah dilewati (dan ditampilkan alasannya).
//      Upload ulang file yang sama aman karena data yang sudah ada diperbarui, bukan dibuat dobel.
// Baris contoh (yang memuat tulisan "(contoh)") dan baris kosong dilewati.
const XLSX = require('xlsx');
const { transaksi, titikSimpan, kunciBaris } = require('./db');
const { bacaFile, teks, angka, tanggal: bacaTanggal, cariJudul, ambil, rapikanJudul } = require('./baca-file');
const pemasok = require('./layanan-pemasok');
const karyawan = require('./layanan-karyawan');
const hadir = require('./layanan-hadir');
const biaya = require('./layanan-pengeluaran');
const hp = require('./layanan-hutang-piutang');
const kas = require('./layanan-kas');
const tagihan = require('./layanan-tagihan');
const master = require('./layanan-master-barang');
const produk = require('./layanan-produk');

const BARIS_MAKS = 1000; // ~18 detik kunci per 1000 baris; harus di bawah lock_timeout 30 detik
const tanggalSaja = (v) => bacaTanggal(v).slice(0, 10);
const yaTidak = (v) => /^(ya|y|yes|1|true|benar|ikut)$/i.test(teks(v));
/** Angka dari sel; tulisan yang sama sekali bukan angka ditolak (bukan diam-diam dianggap 0). */
const angkaAman = (v) => { if (teks(v) !== '' && !/[0-9]/.test(teks(v))) throw new Error(`"${teks(v)}" bukan angka.`); return angka(v); };
const samakan = (v) => teks(v).toLowerCase().replace(/\s+/g, ' ');
const perusahaanKerja = async (db, lingkup) => require('./layanan-perusahaan').kerja(db, lingkup);

/** Jam "HH:mm" dari sel Excel (bisa berupa tanggal, pecahan hari, atau teks "8.05" / "08:05"). */
function jam(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return `${String(v.getUTCHours()).padStart(2, '0')}:${String(v.getUTCMinutes()).padStart(2, '0')}`;
  if (typeof v === 'number' && v >= 0 && v < 1) { const m = Math.round(v * 1440); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
  const m = String(v).trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!m) throw new Error(`Jam "${teks(v)}" tidak terbaca. Tulis seperti 08:05.`);
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

/** Cari satu baris dari daftar menurut namanya (tanpa beda huruf besar / spasi). */
function cariNama(daftar, nilai, apa, ambilNama = (x) => x.nama) {
  const k = samakan(nilai);
  if (!k) return null;
  const ketemu = daftar.find((x) => samakan(ambilNama(x)) === k);
  if (!ketemu) throw new Error(`${apa} "${teks(nilai)}" tidak ditemukan. Pilihan: ${daftar.slice(0, 12).map(ambilNama).join(', ')}${daftar.length > 12 ? ', …' : ''}.`);
  return ketemu;
}
const akunKas = async (db, nilai) => { const a = cariNama((await kas.daftarAkun(db)).filter((x) => x.aktif), nilai, 'Akun Kas & Bank'); return a ? a.id : ''; };
async function cariKaryawan(db, b) {
  const semua = await karyawan.daftar(db);
  const nip = samakan(b.nip);
  const k = nip ? semua.find((x) => samakan(x.nip) === nip) : semua.find((x) => samakan(x.nama) === samakan(b.nama));
  if (!k) throw new Error(`Karyawan ${nip ? `nomor "${teks(b.nip)}"` : `"${teks(b.nama)}"`} tidak ditemukan di Data Karyawan.`);
  return k;
}
/** Cari kunci dari peta { kunci: nama } menurut kunci ATAU namanya. */
function kunciDari(peta, nilai, apa) {
  const k = samakan(nilai);
  const ketemu = Object.entries(peta).find(([kunci, nama]) => samakan(kunci) === k || samakan(nama) === k);
  if (!ketemu) throw new Error(`${apa} "${teks(nilai)}" tidak dikenal. Pilihan: ${Object.values(peta).join(', ')}.`);
  return ketemu[0];
}
const sudahAda = async (db, sql, ...nilai) => { if (await db.prepare(sql).get(...nilai)) throw new Error('Sepertinya sudah pernah dicatat (tanggal, jumlah, dan keterangannya sama). Hapus baris ini dari file, atau ubah keterangannya kalau memang transaksi lain.'); };

// Tiap kolom: [kunci, judul di file, wajib?, contoh 1, contoh 2, penjelasan, nama lain judul kolom]
const JENIS = {
  pemasok: {
    nama: 'Pemasok', izin: 'pemasok', menu: '#/pemasok', ket: 'Daftar pemasok. Nama yang sudah ada diperbarui, bukan dibuat dobel.',
    kolom: [
      ['nama', 'Nama Pemasok', true, 'CV Sol Jaya (contoh)', 'Toko Kulit Makmur (contoh)', 'Nama pemasok.'],
      ['kontak', 'Nama Kontak', false, 'Pak Budi', 'Bu Rina', 'Orang yang dihubungi.'],
      ['telepon', 'Telepon', false, '081234567890', '0251-123456', 'Nomor telepon / WhatsApp.', ['hp', 'no hp', 'whatsapp', 'wa']],
      ['email', 'Email', false, 'sol@contoh.com', '', ''],
      ['alamat', 'Alamat', false, 'Jl. Raya Bogor No. 1', 'Pasar Anyar Blok B', ''],
      ['rekening', 'Rekening', false, 'BCA 1234567890 a.n. CV Sol Jaya', '', 'Rekening tujuan pembayaran.'],
      ['termin_hari', 'Termin (hari)', false, 30, 0, 'Berapa hari setelah tagihan harus dibayar. 0 = tunai.', ['termin', 'termin pembayaran', 'tempo']],
      ['catatan', 'Catatan', false, '', '', ''],
    ],
    async simpan(db, b) {
      const lama = (await pemasok.daftar(db)).find((p) => samakan(p.nama) === samakan(b.nama));
      await pemasok.simpan(db, lama ? lama.id : 0, { ...b, termin_hari: b.termin_hari === '' ? '' : angkaAman(b.termin_hari) });
      return lama ? 'diperbarui' : 'baru';
    },
  },
  karyawan: {
    nama: 'Data Karyawan', izin: 'karyawan', menu: '#/karyawan', ket: 'Biodata dan gaji karyawan. Nomor karyawan (atau nama) yang sudah ada diperbarui.',
    kolom: [
      ['nip', 'Nomor Karyawan', false, '', 'K010', 'Dikosongkan = dibuat otomatis. Kalau nomornya sudah ada, datanya diperbarui.', ['nip', 'no karyawan', 'nomor']],
      ['nama', 'Nama', true, 'Ujang Saputra (contoh)', 'Siti Aminah (contoh)', 'Nama lengkap.', ['nama lengkap', 'nama karyawan']],
      ['jabatan', 'Jabatan', false, 'Staf gudang', 'Admin', ''],
      ['status', 'Status', false, 'Tetap', 'Kontrak', 'Tetap, Kontrak, Harian / lepas, atau Magang. Kosong = Tetap.'],
      ['tanggal_masuk', 'Tanggal Masuk', true, '2026-01-05', '15/03/2026', 'Tahun-bulan-tanggal, atau tanggal/bulan/tahun.', ['tgl masuk', 'mulai kerja']],
      ['gaji_pokok', 'Gaji Pokok', false, 2600000, 4000000, 'Per bulan, angka saja.', ['gaji']],
      ['tunjangan', 'Tunjangan', false, 400000, 0, 'Tunjangan tetap per bulan.'],
      ['tarif_lembur', 'Tarif Lembur per Jam', false, 0, 25000, '0 = memakai rumus umum.', ['tarif lembur', 'lembur per jam']],
      ['bpjs', 'Ikut BPJS', false, 'Tidak', 'Ya', 'Ya atau Tidak.', ['bpjs']],
      ['ptkp', 'PTKP', false, 'TK/0', 'K/1', 'TK/0 sampai TK/3, K/0 sampai K/3. Kosong = TK/0.', ['status ptkp', 'status pajak']],
      ['jatah_cuti', 'Jatah Cuti', false, 12, 12, 'Hari per tahun. Kosong = 12.', ['cuti']],
      ['telepon', 'Telepon', false, '081234567890', '', '', ['hp', 'no hp', 'whatsapp', 'wa']],
      ['rekening', 'Rekening Gaji', false, 'BCA 1234567890', '', '', ['rekening']],
      ['nik', 'NIK', false, '', '', 'Nomor KTP.', ['ktp', 'no ktp']],
      ['npwp', 'NPWP', false, '', '', ''],
      ['alamat', 'Alamat', false, '', '', ''],
    ],
    async simpan(db, b, oleh, lingkup = 0) {
      const semua = await karyawan.daftar(db);
      const lama = samakan(b.nip) ? semua.find((k) => samakan(k.nip) === samakan(b.nip)) : semua.find((k) => samakan(k.nama) === samakan(b.nama));
      const isian = { nama: b.nama, nip: b.nip, jabatan: b.jabatan, tanggal_masuk: tanggalSaja(b.tanggal_masuk), telepon: b.telepon, rekening: b.rekening, nik: b.nik, npwp: b.npwp, alamat: b.alamat };
      if (!isian.tanggal_masuk) throw new Error(`Tanggal masuk "${teks(b.tanggal_masuk)}" tidak terbaca.`);
      if (teks(b.status)) isian.status = kunciDari(karyawan.STATUS, b.status, 'Status');
      if (teks(b.ptkp)) isian.ptkp = teks(b.ptkp).toUpperCase();
      for (const k of ['gaji_pokok', 'tunjangan', 'tarif_lembur', 'jatah_cuti']) if (teks(b[k]) !== '') isian[k] = angka(b[k]);
      if (teks(b.bpjs) !== '') isian.bpjs = yaTidak(b.bpjs);
      // Karyawan baru masuk perusahaan yang sedang dibuka; yang sudah ada tidak dipindahkan.
      await karyawan.simpan(db, lama ? lama.id : 0, lama ? isian : { ...isian, bagi: lingkup > 0 ? lingkup : undefined });
      return lama ? 'diperbarui' : 'baru';
    },
  },
  pengeluaran: {
    nama: 'Pengeluaran', izin: 'pengeluaran', menu: '#/pengeluaran', ket: 'Biaya usaha. Yang "Lunas" langsung mengurangi saldo akun yang ditulis.',
    kolom: [
      ['tanggal', 'Tanggal', true, '2026-11-05', '10/11/2026', 'Tanggal biaya.'],
      ['kategori', 'Kategori', true, 'Listrik, air & internet', 'Sewa tempat', 'Harus sama dengan nama kategori di menu Pengeluaran.'],
      ['keterangan', 'Keterangan', true, 'Listrik November (contoh)', 'Sewa gudang (contoh)', ''],
      ['penerima', 'Dibayar Ke', false, 'PLN', 'Pak Haji', '', ['penerima', 'dibayar kepada']],
      ['jumlah', 'Jumlah', true, 450000, 3000000, 'Angka saja.', ['nominal', 'nilai']],
      ['ppn', 'PPN', false, '', '', 'Bagian PPN di dalam jumlah. Diisi hanya kalau notanya memuat PPN.'],
      ['bayar', 'Status Bayar', false, 'Lunas', 'Belum', 'Lunas atau Belum. Kosong = Lunas.', ['status', 'pembayaran']],
      ['akun', 'Akun', false, 'BCA Usaha', '', 'Nama akun Kas & Bank sumber uangnya (untuk yang Lunas). Kosong = tidak dicatat di Kas & Bank.', ['dibayar dari', 'akun kas']],
      ['jatuh_tempo', 'Jatuh Tempo', false, '', '2026-11-30', 'Untuk yang Belum dibayar.'],
    ],
    async simpan(db, b, oleh, lingkup = 0) {
      const k = cariNama((await biaya.daftarKategori(db)).filter((x) => x.aktif), b.kategori, 'Kategori');
      const tgl = tanggalSaja(b.tanggal);
      if (!tgl) throw new Error(`Tanggal "${teks(b.tanggal)}" tidak terbaca.`);
      const jumlah = angkaAman(b.jumlah);
      const nanti = /^(belum|nanti|hutang|tempo)/i.test(teks(b.bayar));
      await sudahAda(db, 'SELECT 1 AS x FROM pengeluaran WHERE batal = 0 AND tanggal = ? AND jumlah = ? AND keterangan = ? AND kategori_id = ?', tgl, Math.round(jumlah), teks(b.keterangan).replace(/\s+/g, ' ').slice(0, 200), k.id);
      await biaya.buat(db, { bagi: lingkup > 0 ? lingkup : undefined, tanggal: tgl, kategori_id: k.id, keterangan: b.keterangan, penerima: b.penerima, jumlah, ppn: teks(b.ppn) === '' ? '' : angkaAman(b.ppn),
        bayar: nanti ? 'nanti' : 'lunas', akun_id: nanti ? '' : await akunKas(db, b.akun), jatuh_tempo: tanggalSaja(b.jatuh_tempo) }, oleh);
      return 'baru';
    },
  },
  'hutang-piutang': {
    nama: 'Hutang & Piutang', izin: 'hutang-piutang', menu: '#/hutang-piutang', ket: 'Hutang dan piutang lain (pinjaman, penjualan tempo). Cocok untuk memasukkan saldo awal.',
    kolom: [
      ['jenis', 'Jenis', true, 'Hutang', 'Piutang', 'Hutang atau Piutang.'],
      ['kategori', 'Kategori', true, 'Pinjaman bank / lembaga', 'Penjualan tempo', 'Hutang: Pinjaman bank / lembaga, Pinjaman dari pemilik, Pinjaman pihak lain, Hutang lain. Piutang: Penjualan tempo, Pinjaman ke pihak lain, Piutang lain.'],
      ['pihak', 'Nama Pihak', true, 'Bank BRI (contoh)', 'Toko Maju (contoh)', 'Pemberi pinjaman, atau yang berhutang.', ['pihak', 'nama']],
      ['tanggal', 'Tanggal', true, '2026-11-01', '12/11/2026', ''],
      ['jatuh_tempo', 'Jatuh Tempo', false, '2027-11-01', '', 'Boleh kosong.'],
      ['jumlah', 'Jumlah', true, 10000000, 750000, 'Angka saja.', ['nominal', 'nilai']],
      ['akun', 'Akun', false, '', '', 'Nama akun Kas & Bank kalau ada uang yang berpindah SEKARANG. Untuk saldo awal / hutang lama, kosongkan.'],
      ['keterangan', 'Keterangan', false, '', '', ''],
    ],
    async simpan(db, b, oleh, lingkup = 0) {
      const jenis = kunciDari(hp.JENIS, b.jenis, 'Jenis');
      const kategori = kunciDari(hp.KATEGORI[jenis], b.kategori, 'Kategori');
      if (kategori === 'kasbon') throw new Error('Kasbon karyawan dicatat dari menu Kasbon, supaya terhubung dengan potongan gaji.');
      const tgl = tanggalSaja(b.tanggal);
      if (!tgl) throw new Error(`Tanggal "${teks(b.tanggal)}" tidak terbaca.`);
      await sudahAda(db, 'SELECT 1 AS x FROM hutang_piutang WHERE batal = 0 AND jenis = ? AND tanggal = ? AND jumlah = ? AND lower(pihak) = ?', jenis, tgl, Math.round(angkaAman(b.jumlah)), samakan(b.pihak));
      await hp.buat(db, { perusahaan_id: lingkup > 0 ? lingkup : undefined, jenis, kategori, pihak: b.pihak, tanggal: tgl, jatuh_tempo: tanggalSaja(b.jatuh_tempo), jumlah: angkaAman(b.jumlah), akun_id: await akunKas(db, b.akun), keterangan: b.keterangan }, oleh);
      return 'baru';
    },
  },
  kas: {
    nama: 'Kas & Bank (uang masuk / keluar manual)', izin: 'kas-bank', menu: '#/kas-bank', ket: 'Setoran modal, penarikan pemilik, penjualan langsung, dan uang masuk / keluar lain. Biaya usaha lewat Pengeluaran.',
    kolom: [
      ['tanggal', 'Tanggal', true, '2026-11-03', '05/11/2026', ''],
      ['akun', 'Akun', true, 'BCA Usaha', 'Kas Toko', 'Nama akun di menu Kas & Bank.'],
      ['arah', 'Masuk / Keluar', true, 'Masuk', 'Keluar', 'Masuk atau Keluar.', ['arah', 'jenis']],
      ['kategori', 'Kategori', true, 'Setoran modal', 'Penarikan pemilik', 'Masuk: Penjualan, Pencairan marketplace, Setoran modal, Pemasukan lain. Keluar: Penarikan pemilik, Uang keluar lain (bukan biaya usaha).'],
      ['jumlah', 'Jumlah', true, 5000000, 500000, 'Angka saja.', ['nominal', 'nilai']],
      ['keterangan', 'Keterangan', false, 'Tambahan modal (contoh)', 'Ambil untuk pribadi (contoh)', ''],
    ],
    async simpan(db, b, oleh, lingkup = 0) {
      const arah = /^(masuk|in|kredit)/i.test(teks(b.arah)) ? 'masuk' : /^(keluar|out|debit|debet)/i.test(teks(b.arah)) ? 'keluar' : '';
      if (!arah) throw new Error(`Kolom Masuk / Keluar berisi "${teks(b.arah)}". Isi dengan Masuk atau Keluar.`);
      const kategori = kunciDari(kas.kategoriManual()[arah], b.kategori, 'Kategori');
      const tgl = tanggalSaja(b.tanggal);
      if (!tgl) throw new Error(`Tanggal "${teks(b.tanggal)}" tidak terbaca.`);
      const akun = await akunKas(db, b.akun);
      const n = Math.round(angkaAman(b.jumlah));
      await sudahAda(db, "SELECT 1 AS x FROM kas_mutasi WHERE sumber = 'manual' AND akun_id = ? AND tanggal = ? AND jumlah = ? AND keterangan = ?", akun, tgl, arah === 'masuk' ? n : -n, teks(b.keterangan).replace(/\s+/g, ' ').slice(0, 200));
      // Rekening bersama: uangnya dicatat milik perusahaan yang sedang dibuka.
      await kas.catat(db, { tanggal: tgl, akun_id: akun, arah, jumlah: n, kategori, keterangan: b.keterangan }, oleh, { lingkup });
      return 'baru';
    },
  },
  tagihan: {
    nama: 'Tagihan Pemasok', izin: 'tagihan-pemasok', menu: '#/tagihan-pemasok', ket: 'Tagihan / faktur dari pemasok (hutang dagang). Cocok untuk memasukkan hutang pemasok yang sudah berjalan.',
    kolom: [
      ['pemasok', 'Pemasok', true, 'CV Sol Jaya', 'Toko Kulit Makmur', 'Harus sudah ada di menu Pemasok (namanya sama).', ['nama pemasok', 'supplier']],
      ['no_faktur', 'Nomor Faktur', false, 'INV-001 (contoh)', 'F/2026/88 (contoh)', 'Nomor faktur dari pemasok.', ['no faktur', 'faktur']],
      ['tanggal', 'Tanggal', true, '2026-11-02', '08/11/2026', 'Tanggal tagihan.'],
      ['jatuh_tempo', 'Jatuh Tempo', false, '', '2026-12-08', 'Kosong = dihitung dari termin pemasok.'],
      ['jumlah', 'Jumlah', true, 2500000, 1200000, 'Nilai tagihan, angka saja.', ['nilai', 'nominal', 'nilai tagihan']],
      ['ppn', 'PPN', false, '', '', 'Bagian PPN di dalam jumlah (kalau pemasok memungut PPN).'],
      ['catatan', 'Catatan', false, '', '', ''],
    ],
    async simpan(db, b, oleh, lingkup = 0) {
      const s = cariNama((await pemasok.daftar(db)).filter((p) => p.aktif), b.pemasok, 'Pemasok');
      const tgl = tanggalSaja(b.tanggal);
      if (!tgl) throw new Error(`Tanggal "${teks(b.tanggal)}" tidak terbaca.`);
      await sudahAda(db, 'SELECT 1 AS x FROM tagihan WHERE batal = 0 AND pemasok_id = ? AND tanggal = ? AND jumlah = ? AND COALESCE(no_faktur, \'\') = ?', s.id, tgl, Math.round(angkaAman(b.jumlah)), teks(b.no_faktur).replace(/\s+/g, ' ').slice(0, 60));
      await tagihan.buat(db, { perusahaan_id: lingkup > 0 ? lingkup : undefined, pemasok_id: s.id, no_faktur: b.no_faktur, tanggal: tgl, jatuh_tempo: tanggalSaja(b.jatuh_tempo), jumlah: angkaAman(b.jumlah), ppn: teks(b.ppn) === '' ? '' : angkaAman(b.ppn), catatan: b.catatan }, oleh, { dalamTransaksi: true });
      return 'baru';
    },
  },
  absensi: {
    nama: 'Absensi', izin: 'karyawan', menu: '#/absensi', ket: 'Kehadiran harian, misalnya dari mesin absen sidik jari. Tanggal yang sudah ada catatannya ditimpa.',
    kolom: [
      ['nip', 'Nomor Karyawan', false, 'K001', '', 'Nomor karyawan ATAU nama harus diisi.', ['nip', 'no karyawan', 'id']],
      ['nama', 'Nama', false, 'Ujang Saputra (contoh)', 'Siti Aminah (contoh)', 'Dipakai kalau nomor karyawan kosong.', ['nama karyawan']],
      ['tanggal', 'Tanggal', true, '2026-11-03', '03/11/2026', ''],
      ['status', 'Status', false, 'Hadir', 'Sakit', 'Hadir, Izin, Sakit, Cuti, Tanpa keterangan, atau Libur. Kosong = Hadir.', ['keterangan hadir']],
      ['masuk', 'Jam Masuk', false, '08:05', '', 'Untuk yang hadir.', ['masuk', 'scan masuk', 'check in']],
      ['pulang', 'Jam Pulang', false, '17:00', '', '', ['pulang', 'scan pulang', 'check out']],
      ['catatan', 'Catatan', false, '', 'Surat dokter', ''],
    ],
    async simpan(db, b, oleh, lingkup = 0) {
      const k = await cariKaryawan(db, b);
      const tgl = tanggalSaja(b.tanggal);
      if (!tgl) throw new Error(`Tanggal "${teks(b.tanggal)}" tidak terbaca.`);
      const status = teks(b.status) ? (/^(alpha|alpa|mangkir|tanpa)/i.test(teks(b.status)) ? 'alpha' : kunciDari(hadir.STATUS_ABSEN, b.status, 'Status')) : 'hadir';
      await hadir.aturAbsen(db, { karyawan_id: k.id, tanggal: tgl, status, masuk: jam(b.masuk), pulang: jam(b.pulang), catatan: b.catatan }, oleh);
      return 'baru';
    },
  },
  lembur: {
    nama: 'Lembur', izin: 'karyawan', menu: '#/lembur', ket: 'Jam lembur yang sudah disetujui. Langsung masuk hitungan gaji bulan itu.',
    kolom: [
      ['nip', 'Nomor Karyawan', false, 'K001', '', 'Nomor karyawan ATAU nama harus diisi.', ['nip', 'no karyawan']],
      ['nama', 'Nama', false, 'Ujang Saputra (contoh)', 'Siti Aminah (contoh)', '', ['nama karyawan']],
      ['tanggal', 'Tanggal', true, '2026-11-04', '06/11/2026', ''],
      ['jam', 'Lama (jam)', true, 2, 1.5, 'Kelipatan setengah jam, paling lama 12.', ['jam', 'jam lembur', 'lama']],
      ['alasan', 'Pekerjaan', true, 'Packing orderan banyak', 'Bongkar barang datang', '', ['alasan', 'keterangan']],
    ],
    async simpan(db, b, oleh, lingkup = 0) {
      const k = await cariKaryawan(db, b);
      const tgl = tanggalSaja(b.tanggal);
      if (!tgl) throw new Error(`Tanggal "${teks(b.tanggal)}" tidak terbaca.`);
      await hadir.putuskanLembur(db, await hadir.ajukanLembur(db, k.id, { tanggal: tgl, jam: angkaAman(b.jam), alasan: b.alasan }, oleh), { setuju: true, catatan: 'Dari upload massal' }, oleh);
      return 'baru';
    },
  },
  barang: {
    nama: 'Barang (SKU, Kode Item, stok, HPP, harga jual, dus, bundle)', izin: 'stok', khususAdmin: true, menu: '#/stok', kunciUnik: 'kode',
    ket: 'Barang baru dan rinciannya. SKU yang sudah ada diperbarui; sel yang kosong tidak mengubah isian lama. Kolom Stok menimpa stok sekarang (tercatat sebagai koreksi "Dari file upload").',
    kolom: [
      ['kode', 'Nama Barang (SKU)', true, 'Aulet Cream 40', 'Dus Sepatu', 'Harus sama persis dengan SKU di marketplace.', ['kode', 'kode barang', 'sku', 'kode sku', 'nama barang (sku)']],
      ['barcode', 'Barcode', false, '8990001112223', '', 'Tidak boleh sama dengan barang lain.', ['kode barcode', 'barcode/sku']],
      ['nama', 'Kode Item', false, 'DG00001', 'DUS01', 'Kode dari ERP / katalog. Kosong = sama dengan SKU.', ['nama', 'kode item']],
      ['jenis', 'Jenis', false, 'Satuan', 'Satuan', 'Satuan atau Bundle.', ['jenis barang']],
      ['satuan', 'Satuan', false, 'pasang', 'pcs', 'Kosong = pcs.'],
      ['kategori', 'Kategori', false, 'Heels', 'Kemasan', ''],
      ['modal', 'Harga Beli (HPP)', false, 85000, 2500, 'Harga modal per pcs.', ['modal', 'hpp', 'harga modal', 'harga beli', 'harga beli/hpp']],
      ['harga_jual', 'Harga Jual', false, 149000, 0, ''],
      ['kemasan', 'Kemasan', false, 'Dus Sepatu', '', 'SKU dus. Harus sudah ada di daftar atau di file yang sama.', ['dus', 'dus/kemasan']],
      ['isi', 'Isi Bundle', false, '', '', 'Untuk bundle: "A x1 + B x2". Barangnya harus sudah ada di daftar atau di file yang sama.', ['isi']],
      ['stok', 'Stok', false, 25, 500, 'Stok fisik sekarang. Kosong = stok tidak diubah.', ['stok fisik', 'stok awal', 'jumlah', 'qty']],
      ['min', 'Stok Minimum', false, 5, 100, '', ['stok min', 'min', 'minimum']],
      ['foto_link', 'Link Foto', false, 'https://contoh.com/aulet-cream-40.jpg', '', 'Alamat foto (https://). Diunduh setelah disimpan dan mengganti foto lama.', ['foto', 'url foto', 'link gambar']],
    ],
    simpan: async (db, b, oleh, lingkup) => master.simpanBarang(db, b, { perusahaan: await perusahaanKerja(db, lingkup), oleh }),
    idBarang: async (db, baris, lingkup) => master.idBarangLama(db, baris.map((b) => teks(b.isi.kode)), await perusahaanKerja(db, lingkup)),
    rincian: async (db, b, oleh, lingkup) => master.simpanRincianSilang(db, b, { perusahaan: await perusahaanKerja(db, lingkup) }),
  },
  bundle: {
    nama: 'Bundle (SKU bundle dan barang isinya)', izin: 'stok', khususAdmin: true, menu: '#/stok',
    ket: 'Satu baris per barang isi; SKU bundle yang sama ditulis berulang. Barang isinya harus sudah terdaftar.',
    kolom: [
      ['sku', 'SKU Bundle', true, 'Paket Aulet Bellina 40', 'Paket Aulet Bellina 40', 'SKU bundle di marketplace.', ['kode bundle', 'bundle', 'sku']],
      ['nama', 'Nama Bundle', false, 'Paket hemat 2 pasang', '', 'Kode Item bundle (cukup di baris pertama).', ['nama']],
      ['harga_jual', 'Harga Jual', false, 279000, '', ''],
      ['kode_isi', 'Kode Isi', false, 'Aulet Cream 40', 'Bellina Black 40', 'SKU barang isi.', ['isi produk', 'kode produk', 'produk isi', 'kode barang', 'produk']],
      ['jumlah_isi', 'Jumlah Isi', false, 1, 1, 'Kosong = 1.', ['jumlah', 'qty']],
      ['isi_teks', 'Isi Bundle', false, '', '', 'Boleh juga ditulis satu baris: "A x1 + B x1".'],
    ],
    /** Baris-baris dengan SKU bundle yang sama digabung menjadi satu bundle (nomor baris = baris pertamanya). */
    kelompok(baris) {
      const peta = new Map();
      for (const b of baris) {
        const kunci = samakan(b.isi.sku);
        if (!kunci) { peta.set(Symbol('kosong'), { baris: b.baris, isi: { ...b.isi, isi: [] } }); continue; }
        if (!peta.has(kunci)) peta.set(kunci, { baris: b.baris, isi: { sku: b.isi.sku, nama: '', harga_jual: '', isi: [] } });
        const k = peta.get(kunci).isi;
        if (teks(b.isi.nama)) k.nama = teks(b.isi.nama);
        if (teks(b.isi.harga_jual)) k.harga_jual = b.isi.harga_jual;
        if (teks(b.isi.kode_isi)) k.isi.push({ kode: teks(b.isi.kode_isi), jumlah: teks(b.isi.jumlah_isi) ? Number(angkaAman(b.isi.jumlah_isi)) : 1 });
        if (teks(b.isi.isi_teks)) k.isi.push(...produk.bacaIsi(b.isi.isi_teks));
      }
      return [...peta.values()];
    },
    simpan: async (db, b, oleh, lingkup) => master.simpanBundle(db, b, { perusahaan: await perusahaanKerja(db, lingkup), oleh }),
    idBarang: async (db, baris, lingkup) => master.idBarangLama(db, baris.map((b) => teks(b.isi.sku)), await perusahaanKerja(db, lingkup)),
  },
  lokasi: {
    nama: 'Lokasi Rak Barang', izin: 'lokasi', menu: '#/lokasi', ket: 'Rak tempat tiap barang disimpan. Barangnya harus sudah terdaftar; rak yang belum ada dibuat otomatis.',
    kolom: [['kode', 'Kode', true, 'Aulet Cream 40', 'Bellina Black 39', 'Nama Barang (SKU).', ['kode barang', 'sku', 'kode sku', 'nama barang (sku)']], ['lokasi', 'Lokasi', true, 'A-01-1', 'A-01-2, B-03-1', 'Kode rak. Beberapa rak dipisah koma; yang pertama rak utama.', ['rak', 'lokasi rak', 'kode lokasi', 'kode rak']]],
    simpan: async (db, b, oleh, lingkup) => require('./layanan-lokasi').aturDariBaris(db, b, await perusahaanKerja(db, lingkup)),
  },
};

// Upload yang punya halaman sendiri: di sini hanya disediakan file contohnya dan tautan ke halamannya.
const HANYA_CONTOH = {

  'daftar-barang': {
    nama: 'Daftar barang untuk dokumen (Pengajuan, PO, Barang Masuk, Retur)', izin: '', menu: '', ket: 'Dipakai lewat tombol "Isi dari file" di formulir Pengajuan, Purchase Order, Barang Masuk, dan Retur ke Pemasok.',
    kolom: [['kode', 'Kode', true, 'Aulet Cream 40', 'Bellina Black 39', 'Kode barang.', ['kode barang', 'sku', 'kode sku']], ['jumlah', 'Jumlah', true, 24, 12, 'Jumlah pcs.', ['qty', 'jumlah masuk', 'pcs']],
      ['harga', 'Harga', false, 85000, 92000, 'Harga beli per pcs (untuk PO, Barang Masuk, dan Retur).', ['harga beli', 'modal', 'hpp', 'harga modal']], ['catatan', 'Catatan', false, '', '', 'Untuk Pengajuan.', ['keterangan']]],
  },
};
const SEMUA = { ...JENIS, ...HANYA_CONTOH };

function ambilJenis(kunci, { bisaSimpan = false } = {}) {
  const sumber = bisaSimpan ? JENIS : SEMUA;
  const j = Object.hasOwn(sumber, kunci) ? sumber[kunci] : null;
  if (!j) throw new Error('Jenis data tidak dikenal.');
  return j;
}

/** File contoh (.xlsx): lembar "Data" berisi judul kolom + dua baris contoh, lembar "Petunjuk" menjelaskan tiap kolom. */
function fileContoh(kunci) {
  const j = ambilJenis(kunci);
  const buku = XLSX.utils.book_new();
  const data = XLSX.utils.aoa_to_sheet([j.kolom.map((k) => k[1]), j.kolom.map((k) => k[3]), j.kolom.map((k) => k[4])]);
  data['!cols'] = j.kolom.map((k) => ({ wch: Math.max(14, String(k[1]).length + 4, String(k[3]).length + 2) }));
  XLSX.utils.book_append_sheet(buku, data, 'Data');
  const petunjuk = [
    [`Upload massal: ${j.nama}`], [j.ket], [],
    ['Cara pakai'],
    ['1. Isi lembar "Data". Baris pertama (judul kolom) jangan diubah atau dihapus.'],
    ['2. Dua baris contoh boleh dihapus atau ditimpa. Baris yang masih memuat tulisan "(contoh)" tidak ikut diproses.'],
    ['3. Simpan sebagai Excel (.xlsx) atau CSV, lalu upload di menu Upload Massal.'],
    ['4. Angka ditulis tanpa "Rp" dan tanpa titik pemisah, misalnya 2500000. Tanggal ditulis 2026-11-05 atau 05/11/2026.'],
    [], ['Kolom', 'Wajib diisi?', 'Penjelasan'],
    ...j.kolom.map((k) => [k[1], k[2] ? 'Wajib' : 'Boleh kosong', k[5] || '']),
  ];
  const lembar = XLSX.utils.aoa_to_sheet(petunjuk);
  lembar['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(buku, lembar, 'Petunjuk');
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

/** Baca file menjadi baris-baris { nomor baris di file, isi per kolom }. */
function bacaBaris(j, buffer) {
  let tabel;
  try { tabel = bacaFile(buffer); } catch (e) { throw new Error('File tidak bisa dibuka. Pakai file Excel (.xlsx / .xls) atau CSV.'); }
  const alias = Object.fromEntries(j.kolom.map((k) => [k[0], [rapikanJudul(k[1]), k[0].replace(/_/g, ' '), ...(k[6] || [])]]));
  const wajib = j.kolom.filter((k) => k[2]).map((k) => k[0]);
  for (const t of tabel) {
    if (rapikanJudul(t.nama) === 'petunjuk') continue;
    const ketemu = cariJudul(t.baris, alias, wajib);
    if (!ketemu) continue;
    const hasil = [];
    for (let i = ketemu.indeks + 1; i < t.baris.length; i++) {
      const b = t.baris[i] || [];
      const isi = Object.fromEntries(j.kolom.map((k) => [k[0], ambil(b, ketemu.peta, k[0])]));
      const semuaTeks = Object.values(isi).map(teks).join(' ');
      if (!semuaTeks.trim() || /\(contoh\)/i.test(semuaTeks)) continue;
      hasil.push({ baris: i + 1, isi });
    }
    return hasil;
  }
  throw new Error(`Judul kolom tidak ditemukan. File harus punya kolom: ${j.kolom.filter((k) => k[2]).map((k) => k[1]).join(', ')}. Pakai file contoh sebagai acuan.`);
}

const SIMULASI = Symbol('simulasi'); // dilempar di akhir simulasi supaya transaksinya dibatalkan

/**
 * Periksa (simulasi = true) atau simpan isi file. Tiap baris punya savepoint sendiri: baris yang salah dibatalkan
 * dan dilewati, baris lain tetap. Kalau hanya memeriksa, seluruhnya dibatalkan di akhir.
 */
async function proses(db, kunci, buffer, { simulasi = true, lingkup = 0 } = {}, oleh = '') {
  const j = ambilJenis(kunci, { bisaSimpan: true });
  const baris = j.kelompok ? j.kelompok(bacaBaris(j, buffer)) : bacaBaris(j, buffer);
  if (!baris.length) throw new Error('Tidak ada baris data di file ini. Isi lembar "Data" di bawah baris judul (baris contoh tidak dihitung).');
  if (baris.length > BARIS_MAKS) throw new Error(`Paling banyak ${BARIS_MAKS} baris dalam satu file. File ini ${baris.length} baris; pecah menjadi beberapa file.`);
  const galat = [];
  const hitung = { baru: 0, diperbarui: 0 };
  const rincian = [];
  const pertama = new Map(); // kunci unik -> nomor baris pertama di file
  const tersimpan = []; // baris yang lolos putaran pertama, untuk putaran kedua (rincian)
  let simpan = false;
  try {
    await transaksi(db, async () => {
      // Barang lama yang disebut file dikunci sekaligus sebelum loop (barang baru tidak perlu kunci).
      if (j.idBarang) await kunciBaris(db, 'barang', await j.idBarang(db, baris, lingkup));
      for (const b of baris) {
        // Kolom teks dirapikan; kolom lain (tanggal, angka, jam) diserahkan apa adanya ke penyimpannya.
        const kosong = j.kolom.filter((k) => k[2] && teks(b.isi[k[0]]) === '').map((k) => k[1]);
        try {
          await titikSimpan(db, 'satu_baris', async () => {
            if (kosong.length) throw new Error(`Kolom wajib kosong: ${kosong.join(', ')}.`);
            if (j.kunciUnik) {
              const kunci = samakan(b.isi[j.kunciUnik]);
              if (pertama.has(kunci)) throw new Error(`SKU ganda di file, baris ${pertama.get(kunci)}.`);
              pertama.set(kunci, b.baris);
            }
            const isi = Object.fromEntries(Object.entries(b.isi).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
            const h = await j.simpan(db, isi, oleh, lingkup);
            const r = typeof h === 'string' ? { status: h } : h;
            hitung[r.status]++;
            rincian.push({ baris: b.baris, status: r.status, ubah: r.ubah || [], ...(r.susulan ? { id: r.id, susulan: r.susulan } : {}) });
            tersimpan.push({ baris: b.baris, isi });
          });
        } catch (e) {
          if (e && e.name === 'Error' && !e.code) galat.push({ baris: b.baris, pesan: e.message, isi: j.kolom.slice(0, 3).map((k) => (typeof b.isi[k[0]] === 'object' ? '' : teks(b.isi[k[0]]))).filter(Boolean).join(' · ').slice(0, 80) });
          else throw e;
        }
      }
      // Putaran kedua: rincian yang menunjuk data lain (dus, isi bundle) setelah semua baris pertama terdaftar.
      if (j.rincian) {
        for (const b of tersimpan) {
          try { await titikSimpan(db, 'satu_rincian', () => j.rincian(db, b.isi, oleh, lingkup)); } catch (e) {
            if (e && e.name === 'Error' && !e.code) galat.push({ baris: b.baris, pesan: `Rincian tidak disimpan: ${e.message}`, isi: teks(b.isi[j.kolom[0][0]]).slice(0, 80) });
            else throw e;
          }
        }
      }
      // Hanya memeriksa: seluruhnya dibatalkan.
      if (simulasi) throw SIMULASI;
    });
    simpan = true;
  } catch (e) {
    if (e !== SIMULASI) throw e;
  }
  return { jenis: kunci, nama: j.nama, total: baris.length, siap: baris.length - galat.length, ...hitung, dilewati: galat.length, galat: galat.slice(0, 200), galatLain: Math.max(0, galat.length - 200), rincian, tersimpan: simpan };
}

/** Baca daftar barang (kode, jumlah, harga, catatan) dari file, untuk mengisi formulir dokumen. Tidak menyimpan apa pun. */
function bacaDaftarBarang(buffer) {
  const baris = bacaBaris(HANYA_CONTOH['daftar-barang'], buffer).map((b) => ({
    kode: teks(b.isi.kode), jumlah: Math.round(angkaAman(b.isi.jumlah)), harga: teks(b.isi.harga) === '' ? '' : Math.round(angkaAman(b.isi.harga)), catatan: teks(b.isi.catatan).slice(0, 120),
  })).filter((b) => b.kode);
  if (!baris.length) throw new Error('Tidak ada baris barang di file ini.');
  if (baris.length > 500) throw new Error('Paling banyak 500 baris barang dalam satu dokumen.');
  return baris;
}

/** Daftar jenis yang boleh dipakai akun ini. `boleh(kunciMenu)` = pemeriksa hak akses. */
function daftarJenis(boleh, admin = false) {
  return Object.entries(SEMUA).filter(([, j]) => (!j.izin || boleh(j.izin)) && (!j.khususAdmin || admin)).map(([kunci, j]) => ({
    kunci, nama: j.nama, ket: j.ket, menu: j.menu, bisaUpload: !!JENIS[kunci],
    kolom: j.kolom.map((k) => ({ judul: k[1], wajib: !!k[2], ket: k[5] || '' })),
  }));
}

module.exports = { JENIS, HANYA_CONTOH, fileContoh, proses, bacaDaftarBarang, daftarJenis, ambilJenis, perusahaanKerja };
