# Catatan Perubahan — Dans Pantau Order

Semua perubahan penting dicatat di sini, yang terbaru di atas.
CHANGELOG asli dipegang Muezzacorp; isinya digabung ke sini setelah diterima.

## [3.2.0] — Belum dipasang di server

### Diperbaiki — 5 Des 2026 (audit kode)
- Faktur kasir dan rekonsiliasi bank milik **perusahaan lain** tidak bisa lagi dibuka / diubah lewat alamat langsung.
- Unduh foto dari Desty berhenti begitu lewat 1,5 MB, walau server tidak menyebut ukuran filenya.
- Laporan Penjualan Marketplace memakai satu aturan "bersih / batal" yang sama di semua laporannya.
- Pemeliharaan: `.gitignore` (data produksi tidak ikut git), aturan "boleh lihat modal" dan perapi teks dijadikan satu,
  skrip `npm run contoh` yang rusak dihapus, uji baru untuk Kasir (jual / batal), pencairan ke Kas, dan pembaca file
  order.

### Diubah — 5 Des 2026
- **Pencarian barang di PO** (juga Pengajuan, Retur ke Pemasok, Barang Masuk, Transfer, Rijek) mengikuti aturan **Kasir**:
  barang baru masuk Qty 1, dipilih / di-scan lagi Qty +1, Esc mengosongkan kotak cari, tidak ketemu berbunyi, nama
  barang tebal di daftar pilihan.
- **Tombol keyboard Kasir di halaman Pembelian** (Pengajuan, PO, Retur ke Pemasok, Barang Masuk; juga Stok Masuk /
  Keluar dan Transfer): ↑/↓ pilih baris, ketik angka ubah jumlah, F4 harga, Delete hapus baris, F2 pemasok, F8 simpan
  (dengan konfirmasi dulu).
- **Kasir**: daftar hasil pencarian 5 barang terlihat; lebih dari itu digulir otomatis mengikuti ↑/↓.

### Ditambah — 5 Des 2026
- **Filter laporan**: Penjualan Marketplace per **toko**; Penjualan Offline per **toko** dan **pelanggan**; Pembelian per
  **pemasok** (perusahaan tetap dari pilihan di atas layar). Berlaku untuk layar, Excel, PDF, dan gambar; filter yang
  dipakai ditulis di laporan.
- **Kasir › Pelanggan** (menu baru): daftar pelanggan dengan pencarian nama / HP, jumlah transaksi, total belanja, dan
  terakhir belanja; tambah / ubah / nonaktifkan; HP tidak boleh kembar. Di layar kasir pelanggan **dicari lalu dipilih**
  (Enter), atau ditambah lewat "+ Baru". Penjualan lama tetap; di Laporan per Pelanggan nama lama bertanda
  "(belum terdaftar)". Peran yang sudah punya Kasir / Laporan Kasir otomatis mendapat menu Pelanggan.
- **Modul Laporan** (menu Laporan dengan 4 sub-menu, 17 laporan): *Inventaris* — Posisi Stok, Stok Menipis, Kartu Stok
  & Mutasi, Riwayat & Selisih Opname; *Pembelian* — per Barang, per Pemasok, per Perusahaan, Status PO & Penerimaan;
  *Penjualan Marketplace* — per Barang, per Toko, per Perusahaan, Batal & Gagal Kirim, Retur; *Penjualan Offline* —
  per Barang, per Pelanggan, per Kasir & Shift, per Kategori. Ditunda: Retur Offline, Perputaran & Umur Stok.
- **Halaman Laporan** (menu baru): Pembelian PO, Penjualan Kasir, Stok Masuk & Keluar, Penjualan Marketplace dalam satu
  halaman; periode Hari ini / Minggu ini / Bulan ini / rentang; ringkasan + rincian; ekspor **Excel** (lembar Ringkasan
  dan Rincian), **PDF**, dan **gambar**. Marketplace menurut tanggal pesanan; batal dan belum dibayar dipisah dari
  nilai bersih. Tab mengikuti izin menu asal; HPP hanya untuk akun yang boleh melihatnya.

### Ditambah
- Semua impor barang (Barang, Bundle, Lokasi rak, dan Upload Massal lain) lewat **pratinjau dulu**: tampil baris yang
  baru, yang berubah (lama → baru, termasuk stok), dan yang salah beserta alasannya. Saat disimpan, baris yang salah
  **dilewati**, baris lain tetap tersimpan. Sel kosong tidak menimpa isian lama.
- Impor foto barang: kolom **Link Foto** di file barang, dan unggah **ZIP** berisi foto bernama SKU.
- **SKU Menunggu** (khusus Admin): SKU dari pesanan atau tarik produk Desty yang belum terdaftar tidak lagi dibuat
  otomatis. Admin memilih "Ambil dari Desty" atau "Daftarkan manual".
- **Scan Ambil Barang ditolak** bila pesanan memuat SKU yang belum didaftarkan Admin (stok tidak berubah).
- Halaman Stok: satu tombol **Impor / Ekspor**; klik baris untuk detail + kartu stok; ikon Edit / Duplikasi / Hapus
  dengan keterangan; centang + aksi massal Aktifkan / Nonaktifkan / Hapus (khusus Admin); paginasi 50 baris.
- Hapus barang = hapus lunak (hanya bila stok 0, bukan isi bundle / dus, dan tidak dibutuhkan pesanan). SKU yang
  dihapus lalu didaftarkan lagi menghidupkan baris lamanya beserta riwayatnya.
- Barang baru / Duplikasi: SKU, Kode Item, dan Barcode tidak boleh kembar.
- Pengujian otomatis pertama (`npm test`, folder `test/`).
- **Pencarian barang dengan keyboard** di Pengajuan, PO, Retur ke Pemasok, Barang Masuk (termasuk barang di luar PO),
  Transfer, dan Rijek: Enter menampilkan pilihan (5 baris terlihat), ↑/↓ pindah, Enter pilih; Tab ke Qty lalu
  Harga, Enter kembali ke pencarian; angka tidak berubah karena panah / roda mouse; barang yang sama tidak dobel.
- **PO susulan**: pesanan tambahan dari PO induk (pemasok dan PPN mengikuti induk, barang masuk dicatat terpisah;
  susulan tidak bisa punya susulan).
- **Faktur gabungan** PO induk + susulan, **catatan per barang** dan catatan PO di semua cetakan PO, pilihan kolom
  **barcode**, dan tombol **Kirim gambar (WA)** (HP: menu bagikan; PC: gambar PNG terunduh).
- Daftar PO: kolom Penerimaan (jumlah kiriman + tanggal terakhir). Barang Masuk: ringkasan isi PO yang dipilih.
- Menu Gudang: **Stok Masuk** dan **Stok Keluar** untuk banyak barang sekaligus (form seperti Pengajuan, dengan
  pencarian keyboard), menggantikan tombol "+ Masuk / − Keluar" per barang di Stok Barang.
- Detail PO: aksi dikelompokkan (Proses, Cetak, Kirim WA, Tutup); rincian tiap barang datang (ke-1, ke-2, …).
  Faktur gabungan menjadi satu tabel barang. Daftar PO: susulan tepat di bawah induknya.
- **Tampilan responsif**: isi halaman memenuhi lebar layar (batas 1340 px dihapus). Di HP (≤ 700 px) setiap tabel
  otomatis tampil sebagai kartu "label · nilai", termasuk tabel isian form dan baris total.

### Diubah
- PO **otomatis Selesai hanya bila barang datang pas**. Lebih, kurang, atau ada barang di luar PO: ditutup manual
  dengan alasan "Periode PO expired" atau "PO selesai" (+ catatan).
- Database: kolom `po.induk_id`, `po_item.catatan` (tambahan saja).
- Menu **Barang Masuk** pindah dari Gudang ke Pembelian (di bawah Purchase Order). Stok Barang: tombol Masuk, Keluar,
  dan ikon Hapus per baris dihapus (hapus lewat centang + aksi massal). Pencarian barang menampilkan 5 baris.
- Diperbaiki: catatan umum PO dan "Keperluan" Pengajuan sebelumnya selalu tersimpan kosong.
- Database: kolom `barang.dihapus_pada`, `barang.dihapus_oleh`, tabel `sku_tunggu` (tambahan saja).
- Rute impor lama `/stok/unggah`, `/stok/bundle/unggah`, `/stok/contoh`, `/stok/bundle/contoh`, `/lokasi/unggah`
  diganti Upload Massal (`/impor/:jenis/...`, `/impor/foto/...`).

### Dihapus
- 2026-12-04 — Rancangan lama "Master Data Gudang" (1 Des) serta modul `layanan-gabung-kembaran`,
  `alat-gabung-kembaran`, dan versi lama `layanan-master-barang` dihapus dengan sengaja (modul `layanan-master-barang`
  yang sekarang ditulis ulang dari rancangan 4 Des). Ikut terhapus: `.gitignore`.

## [3.1.5] — versi terpasang di server

### Pemeliharaan
- 2026-11-27 — Reset data kegiatan atas perintah Pak Wildan (stok jadi 0, nomor dokumen mulai dari 1,
  riwayat aktivitas disimpan, tarik Desty tetap mati). Rincian: `Rencana-Reset-Database.md`.
  Cadangan: `/root/arsip/dans-pantau-order/sebelum-reset-20261127-2312*`.
- 2026-11-25 — Reset data kegiatan sebelumnya (oleh Muezzacorp).
