# Catatan Perubahan — Dans Pantau Order

Semua perubahan penting, yang terbaru di atas. Tiap versi dibagi: **Ditambah**, **Diubah**, **Diperbaiki**,
**Dihapus**, **Keamanan**, dan **Data & hak akses** (yang perlu diperhatikan admin saat memasang).
CHANGELOG asli dipegang Muezzacorp; isinya digabung ke sini setelah diterima.

## [3.4.0] — 13 Des 2026 · sudah terpasang di server

### Ditambah
- **Pratinjau sebelum mencetak dokumen.** Tombol Cetak di PO, Barang Masuk, Retur ke Pemasok, Slip/Rekap Gaji,
  Stok Opname, Laporan, dan Laporan Keuangan membuka pratinjau kertas putih dengan pilihan **A4 Tegak** /
  **A4 Mendatar** (diingat), lalu **Cetak / Save PDF** atau **Simpan Gambar (PNG)**. Jendela asal (mis. rincian
  Barang Datang) tetap terbuka setelah pratinjau ditutup.
- **Rincian buka-tutup** di Laporan Penjualan Offline: di tab Pelanggan, klik ▸ pada nama pelanggan untuk melihat
  notanya, lalu ▸ pada nota untuk melihat barangnya (Nama Barang, Qty, Harga Satuan, Subtotal, HPP, Laba Kotor). Tab
  Kasir & Shift: nota bisa dibuka ke barangnya. Ada tombol Buka Semua / Tutup Semua. PDF dan Gambar membuka pratinjau
  dengan semua rincian terbuka. Excel keempat tab mendapat lembar **Rincian Barang** (satu baris per barang, nominal
  berupa angka). HPP dan laba hanya untuk akun yang boleh melihat modal; hanya nota sah.
- **Pop-up konfirmasi di tengah layar** menggantikan semua dialog bawaan browser ("localhost:3400 says"):
  konfirmasi (tombol merah untuk hapus / batal / kosongkan), pemberitahuan, dan isian (alasan batal, sandi baru,
  nama toko). Enter = lanjutkan, Esc = batal; muncul di atas jendela formulir tanpa menutupnya.
- **Ikon tab browser** memakai logo perusahaan yang sedang dibuka (cadangan: logo usaha, lalu logo bawaan);
  judul tab "Nama Perusahaan — ERP".
- **Retur: tab "Perlu diajukan" dan "Sudah diajukan"** beserta tombol Ajukan / Rincian.

### Diubah
- **Struk Kasir pas seukuran kertas thermal.** Tombol Struk membuka pratinjau (kertas putih selebar aslinya) dengan
  pilihan **80 mm** / **58 mm** (diingat) dan satu tombol **Cetak Struk ▾**: Cetak / Save PDF, atau Simpan Gambar
  (PNG, `Struk_<nomor>.png`). Kertas cetak dan PDF sepanjang struk, tidak lagi kecil di tengah halaman A4.
- **Nama berkas ekspor laporan** kini `[Judul_Tab]_[Dari]_sd_[Sampai]`, mis.
  `Detail_Penjualan_2026-12-01_sd_2026-12-13.xlsx` (Excel, PDF, dan gambar sama).
- **Panel "Pengajuan ke marketplace" hanya di halaman Retur.** Rincian pesanan di Lacak Pesanan, Beranda, dan Video
  Bukti tidak lagi memuatnya; saringan "Perlu diajukan" / "Sudah diajukan" pindah dari Lacak Pesanan ke Retur, dan
  tautan Beranda mengarah ke sana.
- **Stok Gudang**: kolom ikon Edit / Duplikasi dihapus. Centang barang → bilah "N barang dipilih"; Edit dan Duplikat
  muncul bila tepat 1 barang dipilih, aksi massal tetap untuk banyak barang.
- **Scan Gudang dan Retur dua kolom** di layar ≥ 1024 px: kiri scan dan daftar, kanan kamera besar yang menempel.
  Tanda **SIAP / ● MEREKAM mm:ss / KAMERA MATI** di pojok video; tombol **Putar video** (hanya tampilan, rekaman
  tidak berubah). Di HP tetap satu kolom.

### Diperbaiki
- Gambar PNG dokumen (PO, laporan, dll.) kadang lebih tinggi dari isinya karena tingginya diukur keliru.

### Keamanan
- **Sesi masuk**: database dan cadangan harian hanya menyimpan sidik token masuk (sha256), bukan tokennya, jadi file
  cadangan tidak bisa dipakai untuk masuk ke akun.

### Data & hak akses
- Tidak ada perubahan struktur database.
- **Semua pengguna perlu masuk ulang sekali** setelah pembaruan ini (akibat perubahan sesi di atas).
- Izin **Retur** kini boleh menandai pengajuan ke marketplace (sebelumnya hanya izin Pesanan). Akun yang dulu
  mengajukan lewat Lacak Pesanan perlu punya menu Retur.
- Peringatan Chrome "Tinggalkan situs?" saat tab ditutup / dimuat ulang tetap bawaan browser (tidak bisa diganti).

## [3.3.0] — 11–12 Des 2026 · sudah terpasang di server

### Ditambah
- **Cetak Bukti Rincian Barang Masuk** (A4) per kedatangan: dari halaman PO (jendela "Barang datang ke-N" dan menu
  Cetak › "Bukti barang masuk ke-N") dan dari halaman Barang Masuk. Isi: kop dan logo perusahaan, nomor BM, nomor PO,
  kedatangan ke-N, tanggal, pemasok, surat jalan, catatan, status, tabel barang bertanda **Sesuai PO / Di Luar PO**,
  bagian khusus **Barang di Luar PO**, total jenis dan pcs (dipisah), tanda tangan Penerima / Gudang dan Pemeriksa.
- **Barang di luar PO boleh masuk** lewat Barang Masuk (scan, cari, atau ketik) dengan tanda **Di Luar PO**; jumlah
  melebihi sisa diberi tanda **lebih N dari sisa PO**. Status PO tetap: selesai otomatis hanya bila pas, selain itu
  ditutup manual dengan alasan.
- **Pengaman pindah halaman**: form atau dialog yang sedang diisi tidak hilang karena tak sengaja membuka menu lain.
- **Hapus barang permanen**: barang tanpa riwayat dihapus dari database; barang yang punya riwayat diarsip dan SKU-nya
  bebas dipakai lagi.

### Diubah
- **Formulir Barang masuk baru jadi satu tabel**: Kode · Dipesan · Sudah datang · Sisa · Datang sekarang · Harga ·
  Subtotal · Tanda (Sesuai PO / kurang N / lebih N / Di Luar PO). Scan, cari barang, + Baris, dan Isi dari file
  mengisi tabel yang sama; tabel "Isi PO", tabel scan, dan kotak "Barang di luar PO" dihapus. Harga yang berbeda dari
  PO ditandai "PO: Rp…". Baris PO yang belum datang (jumlah kosong) tidak ikut disimpan.
- **Scan ganda** kode yang sama dalam 0,4 detik dihitung satu kali.
- **Laporan Kasir digabung ke Riwayat Penjualan** (menu Kasir › Riwayat Penjualan): ringkasan, giliran jaga dengan
  uang laci, laba (khusus yang boleh lihat HPP), Edit / Batalkan. Halaman Laporan Kasir dihapus.
- **Kartu angka di semua halaman**: label di atas, nilai tidak terpotong, kisi menyesuaikan lebar layar.
- **Semua dokumen cetak** (PO, retur, slip gaji, laporan, dll.) memakai ukuran A4; judul kolom tabel diulang tiap
  halaman, baris tabel dan tanda tangan tidak terbelah.

### Diperbaiki
- Tutup buku diperiksa per perusahaan pemilik dokumen; batal penjualan kasir milik perusahaan lain ditolak.
- Barang PO yang sudah lengkap lalu datang lagi ditandai "lebih", bukan "Di Luar PO".
- Isi bundle yang bundlenya sudah dihapus bisa dihapus; file video tanpa catatan dibersihkan saat aplikasi mulai.

### Data & hak akses
- **Tidak ada perubahan struktur database.** Tanda "Di Luar PO" dan urutan kedatangan dihitung dari data yang ada.
- Barang yang dulu "dihapus" cara lama dibersihkan / diarsip **sekali** saat aplikasi mulai (SKU menjadi
  `KODE~dihapus-<id>` bila masih punya riwayat).
- Rincian Barang Masuk kini boleh **dibaca** pemegang izin **Purchase Order** atau **Tagihan Pemasok** (untuk cetak).
- Izin **kasir-riwayat** dihapus; Riwayat Penjualan memakai izin **Laporan Kasir** (`kasir-laporan`). Edit / Batalkan
  tetap butuh izin **kasir-riwayat-ubah**. Periksa peran yang dulu hanya punya izin Riwayat Penjualan.

## [3.2.0] — 4–7 Des 2026 · terpasang bersama 3.3.0

### Ditambah
- **Modul Laporan** (menu Laporan dengan 4 sub-menu, 17 laporan): *Inventaris* — Posisi Stok, Stok Menipis, Kartu Stok
  & Mutasi, Riwayat & Selisih Opname; *Pembelian* — per Barang, per Pemasok, per Perusahaan, Status PO & Penerimaan;
  *Penjualan Marketplace* — per Barang, per Toko, per Perusahaan, Batal & Gagal Kirim, Retur; *Penjualan Offline* —
  per Barang, per Pelanggan, per Kasir & Shift, per Kategori. Periode Hari ini / Minggu ini / Bulan ini / rentang;
  ringkasan + rincian; ekspor **Excel** (lembar Ringkasan dan Rincian), **PDF**, dan **gambar**. Marketplace menurut
  tanggal pesanan; batal dan belum dibayar dipisah dari nilai bersih. Tab mengikuti izin menu asal; HPP hanya untuk
  akun yang boleh melihatnya. Ditunda: Retur Offline, Perputaran & Umur Stok.
- **Filter laporan**: Penjualan Marketplace per **toko**; Penjualan Offline per **toko** dan **pelanggan**; Pembelian per
  **pemasok** (perusahaan tetap dari pilihan di atas layar). Berlaku untuk layar, Excel, PDF, dan gambar; filter yang
  dipakai ditulis di laporan.
- **Kasir › Pelanggan** (menu baru): daftar pelanggan dengan pencarian nama / HP, jumlah transaksi, total belanja, dan
  terakhir belanja; tambah / ubah / nonaktifkan; HP tidak boleh kembar. Di layar kasir pelanggan **dicari lalu dipilih**
  (Enter), atau ditambah lewat "+ Baru". Penjualan lama tetap; di Laporan per Pelanggan nama lama bertanda
  "(belum terdaftar)".
- **PO susulan**: pesanan tambahan dari PO induk (pemasok dan PPN mengikuti induk, barang masuk dicatat terpisah;
  susulan tidak bisa punya susulan).
- **Faktur gabungan** PO induk + susulan (satu tabel barang), **catatan per barang** dan catatan PO di semua cetakan
  PO, pilihan kolom **barcode**, dan tombol **Kirim gambar (WA)** (HP: menu bagikan; PC: gambar PNG terunduh).
- Detail PO: aksi dikelompokkan (Proses, Cetak, Kirim WA, Tutup); rincian tiap barang datang (ke-1, ke-2, …).
  Daftar PO: kolom Penerimaan (jumlah kiriman + tanggal terakhir), susulan tepat di bawah induknya. Barang Masuk:
  ringkasan isi PO yang dipilih.
- Menu Gudang: **Stok Masuk** dan **Stok Keluar** untuk banyak barang sekaligus (form seperti Pengajuan, dengan
  pencarian keyboard).
- **Pencarian barang dengan keyboard** di Pengajuan, PO, Retur ke Pemasok, Barang Masuk (termasuk barang di luar PO),
  Transfer, dan Rijek: Enter menampilkan pilihan (5 baris terlihat), ↑/↓ pindah, Enter pilih; Tab ke Qty lalu
  Harga, Enter kembali ke pencarian; angka tidak berubah karena panah / roda mouse; barang yang sama tidak dobel.
- **Impor barang lewat pratinjau dulu** (Barang, Bundle, Lokasi rak, dan Upload Massal lain): tampil baris yang baru,
  yang berubah (lama → baru, termasuk stok), dan yang salah beserta alasannya. Saat disimpan, baris yang salah
  **dilewati**, baris lain tetap tersimpan. Sel kosong tidak menimpa isian lama.
- Impor foto barang: kolom **Link Foto** di file barang, dan unggah **ZIP** berisi foto bernama SKU.
- **SKU Menunggu** (khusus Admin): SKU dari pesanan atau tarik produk Desty yang belum terdaftar tidak lagi dibuat
  otomatis. Admin memilih "Ambil dari Desty" atau "Daftarkan manual".
- **Scan Ambil Barang ditolak** bila pesanan memuat SKU yang belum didaftarkan Admin (stok tidak berubah).
- Halaman Stok: satu tombol **Impor / Ekspor**; klik baris untuk detail + kartu stok; centang + aksi massal
  Aktifkan / Nonaktifkan / Hapus (khusus Admin); paginasi 50 baris.
- **Hapus barang = hapus lunak** (hanya bila stok 0, bukan isi bundle / dus, dan tidak dibutuhkan pesanan). SKU yang
  dihapus lalu didaftarkan lagi menghidupkan baris lamanya beserta riwayatnya.
- **Tampilan responsif**: isi halaman memenuhi lebar layar (batas 1340 px dihapus). Di HP (≤ 700 px) setiap tabel
  otomatis tampil sebagai kartu "label · nilai", termasuk tabel isian form dan baris total.

### Diubah
- PO **otomatis Selesai hanya bila barang datang pas**. Lebih, kurang, atau ada barang di luar PO: ditutup manual
  dengan alasan "Periode PO expired" atau "PO selesai" (+ catatan).
- **Pencarian barang di PO** (juga Pengajuan, Retur ke Pemasok, Barang Masuk, Transfer, Rijek) mengikuti aturan **Kasir**:
  barang baru masuk Qty 1, dipilih / di-scan lagi Qty +1, Esc mengosongkan kotak cari, tidak ketemu berbunyi, nama
  barang tebal di daftar pilihan.
- **Tombol keyboard Kasir di halaman Pembelian** (Pengajuan, PO, Retur ke Pemasok, Barang Masuk; juga Stok Masuk /
  Keluar dan Transfer): ↑/↓ pilih baris, ketik angka ubah jumlah, F4 harga, Delete hapus baris, F2 pemasok, F8 simpan
  (dengan konfirmasi dulu).
- **Kasir**: daftar hasil pencarian 5 barang terlihat; lebih dari itu digulir otomatis mengikuti ↑/↓.
- Barang baru / Duplikasi: SKU, Kode Item, dan Barcode tidak boleh kembar.
- Menu **Barang Masuk** pindah dari Gudang ke Pembelian (di bawah Purchase Order).
- Stok Barang: tombol "+ Masuk / − Keluar" dan ikon Hapus per baris dihapus (diganti Stok Masuk / Keluar dan aksi
  massal).
- Logo aplikasi: satu gambar SVG dipakai ulang di layar masuk dan menu samping; ukurannya diseragamkan.

### Diperbaiki
- Faktur kasir dan rekonsiliasi bank milik **perusahaan lain** tidak bisa lagi dibuka / diubah lewat alamat langsung.
- Unduh foto dari Desty berhenti begitu lewat 1,5 MB, walau server tidak menyebut ukuran filenya.
- Laporan Penjualan Marketplace memakai satu aturan "bersih / batal" yang sama di semua laporannya.
- Catatan umum PO dan "Keperluan" Pengajuan sebelumnya selalu tersimpan kosong.
- **Keuangan (7 Des)**: jurnal otomatis dari pengeluaran dan tagihan pemasok kini seimbang (Debit = Kredit);
  pembuatan tagihan pemasok tersimpan utuh atau tidak sama sekali; Neraca Saldo dan Biaya tidak lagi mengirim jawaban
  kosong; halaman Hutang & Piutang tidak error saat datanya kosong.

### Dihapus
- Rancangan lama "Master Data Gudang" (1 Des) serta modul `layanan-gabung-kembaran`, `alat-gabung-kembaran`, dan versi
  lama `layanan-master-barang` (ditulis ulang dari rancangan 4 Des).
- Rute impor lama `/stok/unggah`, `/stok/bundle/unggah`, `/stok/contoh`, `/stok/bundle/contoh`, `/lokasi/unggah`
  (diganti Upload Massal `/impor/:jenis/...`, `/impor/foto/...`).
- Skrip `npm run contoh` yang rusak.

### Data & hak akses
- Database (tambahan saja): kolom `po.induk_id`, `po_item.catatan`, `barang.dihapus_pada`, `barang.dihapus_oleh`,
  tabel `sku_tunggu`.
- Peran yang sudah punya Kasir / Laporan Kasir otomatis mendapat menu **Pelanggan**.

### Pemeliharaan
- Pengujian otomatis pertama (`npm test`, folder `test/`), termasuk Kasir (jual / batal), pencairan ke Kas, dan
  pembaca file order.
- `.gitignore` dipasang lagi (data produksi tidak ikut git); aturan "boleh lihat modal" dan perapi teks dijadikan satu.

## [3.1.5] — versi awal sebelum 3.2.0

### Pemeliharaan
- 27 Nov 2026 — Reset data kegiatan atas perintah Pak Wildan (stok jadi 0, nomor dokumen mulai dari 1,
  riwayat aktivitas disimpan, tarik Desty tetap mati). Rincian: `Rencana-Reset-Database.md`.
  Cadangan: `/root/arsip/dans-pantau-order/sebelum-reset-20261127-2312*`.
- 25 Nov 2026 — Reset data kegiatan sebelumnya (oleh Muezzacorp).
