# Rancangan: Master Data Gudang (label baru, aksi massal, impor terpadu, harga marketplace)

Tanggal: 1 Desember 2026 · Versi aplikasi saat ini: 3.1.5 · Usulan versi rilis: 3.2.0

## 1. Maksud dan alasan

Masalah utama yang dilaporkan: **hasil impor Excel dan tarik produk Desty berbeda** untuk SKU yang sama.
Selain itu daftar barang membingungkan:

- Kolom `kode` sebenarnya berisi **teks SKU marketplace** (mis. "Chx Merah 39"), bukan kode, padahal dilabeli "Kode".
- Kolom `nama` di sebagian besar barang berisi **Kode Item** dari ERP (mis. "DG00001").
- File "Produk Asrama ERP.xlsx" diunggah 5x pada 27 Nov 2026 (10:52–11:18) dengan susunan kolom terbalik, sehingga
  **1.103 barang tercatat dua kali** (di salinan database lokal; angka di server dicek ulang saat migrasi).

Tujuannya: satu daftar barang yang benar dan konsisten, satu jalur impor untuk Excel, Bundle, dan Desty, serta alat admin
untuk merapikan data dengan aman.

## 2. Keputusan pemilik (sudah disetujui)

| # | Keputusan |
|---|---|
| K1 | **SKU = isi kolom `kode`** (teks seperti "Chx Merah 39"). Ini kunci tunggal pencocokan impor dan Desty. |
| K2 | Label **"Kode (SKU)" → "Nama Barang (SKU)"**, label **"Nama" → "Kode Item"**. Kolom **Barcode** dipindah tepat di samping Nama Barang (SKU). Berlaku di tabel, form, filter, pencarian, impor, ekspor, contoh, laporan. Hanya label; nama kolom database tidak diganti. |
| K3 | **1.103 kembaran digabung** di pekerjaan ini (aturan di §5). Baris yang dipakai pesanan dipertahankan; kembarannya dinonaktifkan + ditandai "digabung", tidak dihapus. |
| K4 | **Harga Jual** (aplikasi) dan **Harga Marketplace** (Desty) dipisah. Desty hanya mengisi Harga Marketplace. Harga Jual hanya berubah lewat input manual atau impor Excel/Bundle. |
| K5 | Aksi massal (Hapus, Edit, Nonaktifkan) **khusus Admin**, diperiksa juga di server, konfirmasi dengan jumlah terpilih, soft delete, tercatat di log. |
| K6 | **Pratinjau sebelum impor**: peringatan per baris (kolom wajib kosong, format salah, sudah ada → diperbarui), ringkasan (baru / sudah ada / kosong-salah), lanjut atau batal. Baris bermasalah **dilewati dan dicatat**. Kolom kosong di file tidak menimpa data lama. |
| K7 | Pencarian membaca **Nama Barang (SKU), Kode Item, Barcode**, dengan beberapa kata kunci sekaligus. |
| K8 | **Satu tombol "Impor/Ekspor"** di halaman Stok: pilih jenis (Excel biasa / Bundle) dan aksi (Impor / Ekspor / Unduh Contoh). File contoh dibuat otomatis dari daftar kolom terbaru. Tombol & route lama dihapus tanpa tautan rusak. Riwayat impor lama tetap terbaca. |
| K9 | **Cara A**: impor barang & bundle dipindah ke kerangka **Upload Massal** yang sudah ada (`src/layanan-impor.js`), dan Desty memanggil fungsi simpan barang yang sama. |
| K11 | Barang yang di-soft-delete lalu datang lagi lewat pesanan, Desty, atau Excel **otomatis hidup lagi** dan dicatat di log. |
| K12 | SKU Desty yang sudah ada di aplikasi dipakai apa adanya: stok dipotong **saat resi di-scan**, barang tidak diubah dan tidak dibuat baru. |
| K10 | `CHANGELOG.md` di root (buat baru; jangan hapus isi lama bila sudah ada). Cadangkan folder sebelum mengubah apa pun. |

Aturan umum pemilik: periksa kode yang ada dan perbarui, jangan buat ulang/menimpa; perubahan database hanya lewat
migrasi tambahan (`tambahKolom` / ADD COLUMN), tidak drop/recreate; kolom lama tidak dihapus atau diganti nama.

## 3. Sasaran, bukan sasaran, anti-sasaran

**Sasaran**: SKU yang sama menghasilkan data yang sama lewat Excel maupun Desty; label jujur; kembaran hilang dari
tampilan tanpa memutus riwayat; admin bisa merapikan data massal dengan jejak log.

**Bukan sasaran** (tidak dikerjakan sekarang): konsep "Gudang" terpisah dari rak/perusahaan; filter Lokasi/Status baru
di pencarian; penelusuran bug modul Perusahaan; pencarian barang di Kasir/PO/Barang Masuk (dibahas terpisah).

**Anti-sasaran** (gagal walau "jalan"): riwayat stok, pesanan, atau HPP lama berubah; Desty mengubah Harga Jual;
barang hilang permanen dari database; impor menimpa isian dengan sel kosong; karyawan bisa menjalankan aksi massal
lewat API langsung.

## 4. Keadaan sekarang (hasil pemeriksaan kode)

- Tabel `barang` (`src/db.js`): `kode` (UNIQUE per perusahaan, NOCASE), `nama`, `modal` (HPP rata-rata bergerak,
  rumus `rataRata` di `src/layanan-stok.js` sudah sesuai: stok lama 0 → harga masuk), `harga_beli_terakhir`, `stok_min`,
  `aktif`, `lokasi_id`, `barcode`, `jenis`, `satuan`, `kategori`, `harga_jual`, `kemasan_id`, `foto`, `perusahaan_id`.
- Migrasi kolom memakai `tambahKolom(db, tabel, kolom, jenis)` di `bukaDb`.
- Impor barang sekarang: `POST /stok/unggah` dan `POST /stok/bundle/unggah` + `GET /stok/contoh`, `/stok/bundle/contoh`,
  `/stok/unduh`, `/stok/bundle/unduh` (`src/rute-stok.js`, judul kolom manual di `src/layanan-produk.js` `KOLOM`).
  Semua `khususAdmin`. Tercatat di `riwayat` sebagai "Upload stok dari file".
- Kerangka Upload Massal (`src/layanan-impor.js`, `src/rute-impor.js`, menu `#/impor`): definisi kolom per jenis
  `[kunci, judul, wajib, contoh1, contoh2, penjelasan, alias]`, `fileContoh` otomatis, `proses(..., {simulasi})`
  dua langkah `/impor/:jenis/periksa` lalu `/simpan`. Saat ini **semua baris atau tidak sama sekali**.
- Desty (`src/layanan-desty-produk.js`, `olahSku`): mencocokkan `skuNumber` ke `kode`; membuat barang baru (nama,
  harga_jual, satuan); untuk barang lama hanya **mengisi yang kosong** (`lengkapi`: nama bila kosong/sama dengan kode,
  harga_jual bila 0); foto; isi bundle. Menulis `nama` → setelah relabel itu berarti menulis "Kode Item".
- Log aktivitas: tabel `riwayat` + `riwayat.catat(db, oleh, aksi, rincian)`.
- Halaman Stok: `public/js/hal-stok.js`; pencarian satu kata `LIKE` di `daftarStok` (kode, nama, barcode, kategori).
- Pengujian: `npm test` (`node --test`).

## 5. Rancangan

### 5.1 Migrasi database (tambahan saja)
Lewat `tambahKolom` di `bukaDb`:
- `barang.harga_marketplace REAL` (boleh kosong).
- `barang.digabung_ke INTEGER` (id barang tujuan penggabungan; kosong = bukan kembaran).
- `barang.dihapus_pada TEXT`, `barang.dihapus_oleh TEXT` (soft delete).
- Tabel log impor baru `impor_log` (id, pada, oleh, jenis, sumber 'excel'|'desty', nama_file, ringkasan JSON)
  untuk ringkasan & baris yang dilewati. Riwayat lama di `riwayat` tidak disentuh dan tetap tampil.

### 5.2 Penggabungan kembaran (sekali jalan, tercatat)
Pasangan = dua barang di perusahaan yang sama di mana `A.kode = B.nama` dan `A.nama = B.kode`, dan `A.kode` berpola
Kode Item (`^[A-Z]{2,5}\d{3,}$`).
- **B dipertahankan** (kode = teks SKU; pesanan & mutasi menempel di sini). `B.nama` sudah berisi Kode Item.
- Disalin dari A ke B **hanya bila B kosong**: barcode, harga_jual, lokasi_id, kategori, stok_min, modal, foto.
  **Satuan dari A dipakai** (A = unggahan terakhir; 669 pasangan "Pasang" vs "pcs").
- A: `aktif = 0`, `digabung_ke = B.id`, `barcode = NULL` (supaya scan tidak mengarah ke barang nonaktif;
  barcode lamanya dicatat di log). A tidak dihapus.
- Dilewati dan dilaporkan bila: A punya mutasi stok, A dipakai bundle/kemasan, atau ada nilai yang bertentangan
  (keduanya terisi dan berbeda, selain satuan).
- Dijalankan lewat alat baris perintah `node src/alat-gabung-kembaran.js` dengan mode **periksa** (daftar pasangan,
  tanpa menyimpan) dan **jalankan** (dalam satu transaksi), setelah database dicadangkan. Tidak dijalankan otomatis
  saat aplikasi menyala. Hasil dicatat di `riwayat`.
- 6 barang ber-Kode Item tanpa kembaran: hanya didaftar di mode periksa, tidak diubah. *(Keputusan pembangun-rancangan.)*
- Baris impor/Desty yang SKU-nya sama dengan kembaran yang sudah digabung (mis. file ERP terbalik diunggah lagi):
  ditolak sebagai baris salah dengan pesan "sudah digabung ke <SKU tujuan>". *(Keputusan pembangun-rancangan.)*

### 5.3 Label dan urutan kolom
- Satu sumber label di sisi server (daftar kolom master, §5.5) dan di sisi layar (konstanta label di `public/js`).
- Urutan tampilan baru: **Nama Barang (SKU) · Barcode · Kode Item** · … (lokasi, stok, dst. seperti sekarang).
- Semua teks lama "Kode", "Kode barang", "Kode (SKU)", "Nama" yang merujuk ke kolom ini diganti, termasuk placeholder,
  aria-label, judul kolom ekspor/laporan, cetakan, dan pesan galat. Pencarian teks di `public/js` dan `src` dipakai
  untuk memastikan tidak ada yang tertinggal.
- **Kode Item = SKU** (334 barang perusahaan 1, `nama = kode`): ditampilkan kosong ("-"); data tidak diubah.
- **Desty dialihkan, bukan dihentikan** *(keputusan pemilik, 1 Des 2026)*: Desty tetap mengisi **Nama Barang (SKU)**
  dari `skuNumber` seperti sekarang (barang lama dicocokkan lewat kolom itu, barang baru dibuat dengan SKU itu).
  Yang dialihkan hanya tujuannya: Desty tidak lagi menulis ke kolom `nama`, karena kolom itu sekarang **Kode Item**.
  Barang baru dari Desty: Kode Item kosong (tampil "-").

### 5.4 Harga Marketplace
- Desty mengisi `harga_marketplace` dari `salesPrice` (selalu menimpa nilai lama dengan yang terbaru dari Desty).
- Desty **tidak lagi** mengisi `harga_jual`, baik barang baru maupun lama. Barang baru dari Desty: harga_jual 0.
- Ditampilkan di tabel Stok, form ubah (baca-saja), dan ekspor. Tidak bisa diimpor lewat Excel.

### 5.4a Pesanan Desty dan potong stok
- **SKU pesanan yang sudah ada di aplikasi** → pesanan memakai barang itu; data barangnya **tidak diubah** dan **tidak
  dibuat barang baru/kembaran**. Stok tetap dipotong **saat resi di-scan** di tab "Ambil Barang" (cara sekarang,
  `sinkronStokOrder`); sebelum itu tercatat sebagai "Dibutuhkan orderan masuk". *(Keputusan pemilik, 1 Des 2026.)*
- **SKU pesanan yang belum ada di aplikasi** → **tetap dibuat otomatis** sebagai barang baru dengan SKU itu (perilaku
  sekarang lewat `pastikanBarang`; Kode Item kosong). Sama dengan tarik produk Desty: SKU baru ditambahkan, SKU yang
  sudah ada menyesuaikan dengan barang yang ada. *(Keputusan pemilik, 1 Des 2026.)*
- Aturan "barang terhapus hidup lagi" (§5.8) tetap berlaku bila SKU pesanan cocok dengan barang yang di-soft-delete.

### 5.5 Satu layanan simpan barang + impor terpadu
- Modul baru `src/layanan-master-barang.js`:
  - `KOLOM_BARANG` dan `KOLOM_BUNDLE`: daftar kolom master dalam format kerangka Upload Massal
    (kunci, judul berlabel baru, wajib, dua contoh, penjelasan, alias termasuk judul lama "Kode", "Kode (SKU)", "Nama",
    "SKU" supaya file lama tetap terbaca).
  - `simpanBarang(db, isian, { sumber: 'excel' | 'desty', lingkup, oleh, simulasi })` → `'baru' | 'diperbarui' | 'sama'`.
    Normalisasi SKU (rapikan spasi, trim; pencocokan tidak peka huruf besar/kecil seperti kolom `kode`).
    Kolom kosong tidak menimpa. Aturan per sumber hanya satu tabel: Excel boleh semua kolom kecuali Harga Marketplace;
    Desty: Nama Barang (SKU) dari `skuNumber` (kunci cocok / pembuatan barang baru), **Harga Marketplace selalu
    diperbarui ke nilai terbaru**, **satuan hanya untuk barang baru**, foto bila kosong, isi bundle. Desty tidak menulis
    Kode Item (`nama`) dan tidak menulis Harga Jual. *(Keputusan pemilik, 1 Des 2026.)*
  - **Kolom Excel barang** *(keputusan pembangun-rancangan: fitur lama dipertahankan, tidak dikurangi)*: Nama Barang
    (SKU, wajib), Barcode, Kode Item, Jenis, Satuan, Kategori, Lokasi (kode rak, baru), Harga Beli (HPP), Harga Jual,
    Kemasan, Isi Bundle, Stok, Stok Minimum. Stok tetap dicatat sebagai hitung fisik (`stokOpname`), HPP tetap seperti
    sekarang. Setiap baris berjalan dalam savepoint-nya sendiri, jadi baris yang dilewati tidak meninggalkan perubahan
    separuh. Pratinjau menampilkan perubahan stok (lama → baru) untuk baris yang mengisi kolom Stok.
  - `simpanBundle(...)` untuk baris bundle (logika `imporBundle` yang ada dipindah, bukan ditulis ulang).
- `src/layanan-impor.js`: jenis baru `barang` dan `bundle` (izin admin) yang memanggil fungsi di atas.
  Tambah opsi per jenis `lewatiYangSalah: true`: saat simpan, baris salah dilewati (savepoint per baris sudah ada)
  dan dicatat; jenis lain tetap semua-atau-tidak.
  Hasil periksa diperkaya: status per baris (`baru` / `diperbarui` / `kosong` / `salah`) + pesan.
  `fileContoh` untuk dua jenis ini otomatis dari `KOLOM_*` (header jelas, penanda "Wajib" untuk Nama Barang (SKU),
  2 baris contoh). Ekspor memakai daftar kolom yang sama.
- Desty (`olahSku`) memanggil `simpanBarang(..., { sumber: 'desty' })` sehingga SKU yang sama memberi hasil identik
  untuk kolom yang dimiliki kedua sumber.
- Ringkasan setiap impor (Excel & Desty) ditulis ke `impor_log`.

### 5.6 Halaman Stok: satu tombol Impor/Ekspor
- Tombol "Export Excel", "Impor Excel", "Contoh file impor", "Impor bundle", "Contoh file bundle" diganti satu tombol
  **Impor/Ekspor** yang membuka dialog: jenis (Excel biasa / Bundle) × aksi (Impor / Ekspor / Unduh Contoh).
- Impor: unggah → **halaman pratinjau** (ringkasan + tabel per baris berwarna sesuai status) → **Lanjutkan** / **Batal**.
- Route lama `/stok/unggah`, `/stok/contoh`, `/stok/bundle/*`, `/stok/unduh` dihapus; diganti `/impor/barang/*`,
  `/impor/bundle/*`, dan route ekspor baru. Pastikan tidak ada pemanggil tersisa (cari di `public/`).
- Menu Upload Massal ikut menampilkan dua jenis ini (admin saja).

### 5.7 Pencarian
- `daftarStok` memecah teks cari menjadi beberapa kata (spasi atau koma); barang cocok bila **setiap** kata ada di
  salah satu dari Nama Barang (SKU), Kode Item, Barcode (kategori tetap ikut seperti sekarang).
- Kembaran yang sudah digabung tidak muncul secara bawaan.

### 5.8 Aksi massal (Admin)
- Checkbox per baris + "pilih semua" (baris yang sedang tampil) di tabel Stok, hanya dirender untuk admin.
- Aksi:
  - **Nonaktifkan / Aktifkan**: ubah `aktif`.
  - **Hapus**: soft delete (`aktif = 0`, `dihapus_pada`, `dihapus_oleh`); barang terhapus disembunyikan dari daftar dan
    pilihan di mana pun barang aktif dipakai. Tidak ada penghapusan baris.
  - **Edit massal**: ubah satu kolom ke satu nilai untuk semua yang dipilih (kategori, satuan, stok minimum, lokasi,
    harga jual, status).
- API: `POST /stok/barang/massal` `{ aksi, ids, nilai }` dengan `khususAdmin` (403 untuk selain admin) dan
  validasi id milik perusahaan yang sedang dibuka; satu transaksi.
- **Barang terhapus yang datang lagi** (pesanan baru, tarik Desty, atau impor Excel dengan SKU yang sama): **otomatis
  hidup lagi** — `dihapus_pada`/`dihapus_oleh` dikosongkan, `aktif = 1`, dicatat di `riwayat` (sumber + SKU). Di
  pratinjau impor barisnya berstatus "diperbarui (dipulihkan)". Aksi massal **Aktifkan** juga memulihkan barang
  terhapus. *(Keputusan pemilik, 1 Des 2026.)* Kembaran yang digabung (`digabung_ke` terisi) tidak ikut hidup lagi;
  aturannya di §5.2.
- Dialog konfirmasi menyebut jumlah barang sebelum Hapus dan Nonaktifkan.
- Log: satu baris `riwayat` per aksi (siapa, kapan, aksi, daftar SKU yang kena). Log lama tidak disentuh.

### 5.9 CHANGELOG dan cadangan
- Sebelum mulai: salin folder proyek ke cadangan bertanggal di luar folder proyek, dan cadangkan database sebelum
  penggabungan.
- `CHANGELOG.md` di root: entri **3.2.0 — 2026-12-xx** berisi fitur baru, perubahan label/posisi, perbaikan,
  catatan migrasi (kolom baru, langkah penggabungan). Versi di `package.json` dinaikkan ke 3.2.0.
- Catatan: kode asli dipegang Muezzacorp dan folder ini bukan Git; perubahan perlu dikabarkan ke mereka.

## 6. Pendekatan yang dipertimbangkan

| | Cara | Untung | Rugi | Keputusan |
|---|---|---|---|---|
| A | Pindahkan impor barang/bundle ke kerangka Upload Massal; Desty memakai fungsi simpan yang sama | Satu mesin impor; contoh otomatis dari kolom; pratinjau dua langkah sudah ada | Kerangka bersama disentuh → jenis lain perlu diuji ulang | **Dipilih pemilik** |
| B | Modul impor baru khusus master barang | Upload Massal tidak tersentuh | Dua mesin impor yang mirip — duplikasi yang ingin dihilangkan | Tidak dipilih |
| C | Tempel pratinjau pada `/stok/unggah` lama | Paling sedikit perubahan | Judul kolom tetap manual; Desty tetap jalur terpisah | Dibuang |

## 7. Langkah uji (wajib lulus)
1. Data & riwayat lama utuh: jumlah baris `barang`, `mutasi_stok`, `order_items`, `riwayat` sama sebelum/sesudah
   migrasi; stok & HPP per barang tidak berubah; tidak ada `foreign_key_check` yang gagal.
2. Penggabungan: jumlah pasangan sesuai mode periksa; B memperoleh barcode/harga/lokasi/kategori/satuan; A nonaktif +
   `digabung_ke`; pencarian "DG00001" menemukan B.
3. Label & urutan baru tampil di tabel, form, pencarian, impor, ekspor, contoh, laporan, cetakan; pencarian teks lama nihil.
4. Aksi massal: admin bisa; karyawan tidak melihatnya dan `POST /stok/barang/massal` langsung → 403.
5. Impor: file dengan baris SKU kosong, angka salah, dan SKU yang sudah ada → pratinjau memberi peringatan yang tepat
   dan ringkasan benar; Lanjutkan menyimpan yang benar dan melewati yang salah; sel kosong tidak menimpa.
6. Pencarian beberapa kata membaca Nama Barang (SKU), Kode Item, Barcode.
7. Satu tombol Impor/Ekspor: kedua jenis × tiga aksi berfungsi; file contoh memakai label & urutan baru.
8. Desty (pakai data tiruan di pengujian): tidak mengubah Harga Jual; mengisi Harga Marketplace; SKU sama via Excel
   dan Desty → kolom bersama identik.
9. Jenis Upload Massal lain tetap semua-atau-tidak dan lulus pengujian yang ada (`npm test`).
10. `CHANGELOG.md` terisi.

## 8. Diserahkan ke pembangun
Bentuk persis dialog Impor/Ekspor dan halaman pratinjau (ikuti gaya `kartu`/`peringatan` yang ada); nama route ekspor;
penataan berkas pengujian; cara menampilkan barang terhapus (mis. saringan "Terhapus" untuk admin) bila perlu.
