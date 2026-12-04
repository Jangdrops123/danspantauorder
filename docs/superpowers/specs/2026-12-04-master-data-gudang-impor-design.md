# Rancangan: Master Data Gudang — impor tervalidasi, daftar tunggu SKU, halaman Stok

Tanggal: 4 Desember 2026 · Versi aplikasi: 3.1.5 · Sumber permintaan: `Updater.txt` bagian 1 (Master Data Gudang)
Bagian 2 (Pembelian/PO) dan 3 (Tampilan UI) dirancang terpisah.

## 1. Maksud dan alasan

Masalah utama pemilik: **impor menyimpan tanpa diperiksa dulu.** Di halaman Stok, "Impor Excel" dan "Impor bundle"
langsung menulis ke database; kolom Stok langsung menimpa stok (opname otomatis); galat hanya 10 pertama dan baris
lain sudah terlanjur tersimpan. Selain itu barang baru dibuat otomatis dari SKU Desty dan pesanan, sehingga daftar
barang terisi data yang tidak pernah diperiksa Admin.

Tujuannya: **tidak ada data barang masuk ke database tanpa dilihat Admin dulu**, lewat satu jalur simpan yang sama
untuk Excel, Bundle, Foto, dan Desty.

## 2. Keputusan pemilik

| # | Keputusan |
|---|---|
| K1 | Semua impor: **unggah → pratinjau → Lanjut simpan / Batal**. Berlaku untuk semua area yang memakai impor. |
| K2 | Baris yang salah **dilewati**, baris lain tetap tersimpan (pilihan A). Berlaku juga untuk Upload Massal yang sekarang menolak seluruh file. |
| K3 | SKU yang belum terdaftar, dari Desty (tarik produk & pesanan) atau dari file orderan, **tidak dibuat otomatis**. SKU itu masuk **daftar tunggu**; Admin memutuskan per SKU: ambil data dari Desty, atau daftarkan manual. |
| K4 | **Scan resi ditolak** bila pesanan memuat SKU yang masih menunggu: pesan "SKU … belum didaftarkan Admin", stok tidak berubah. Setelah didaftarkan, resi bisa di-scan ulang. |
| K5 | Impor foto **dua cara**: kolom **Link Foto** di file Excel barang, dan **ZIP berisi foto** yang nama filenya = SKU. |
| K6 | Cara pembangunan **A**: semua impor memakai kerangka Upload Massal (`src/layanan-impor.js`) dan satu fungsi simpan barang bersama. |
| K7 | Barang yang **sudah ada** (±2.212, termasuk yang dulu dibuat otomatis) dibiarkan apa adanya dan dianggap terdaftar. Tidak ada migrasi data; daftar tunggu mulai kosong. |
| K8 | Dibuang dari lingkup: aksi massal ubah kategori/lokasi/stok minimum, unduhan "baris yang dilewati", penanda SKU menunggu di Beranda. |

## 3. Sasaran, bukan sasaran, anti-sasaran

**Sasaran:** Admin selalu melihat apa yang akan berubah sebelum tersimpan; SKU yang sama menghasilkan data yang sama
lewat Excel maupun Desty; daftar barang hanya berisi barang yang disetujui Admin; halaman Stok lebih ringkas
(satu tombol impor/ekspor, klik baris untuk detail, aksi massal, paginasi).

**Bukan sasaran (dikerjakan terpisah / tidak sekarang):** komponen pencarian keyboard dan semua fitur PO (Bagian 2);
tampilan responsif seluruh aplikasi (Bagian 3); memisahkan Harga Jual dan Harga Marketplace; mengganti nama kolom
database.

**Anti-sasaran (gagal walau "jalan"):**
- Riwayat stok, pesanan, atau HPP lama berubah.
- Barang hilang permanen dari database (hapus = soft delete).
- Sel kosong di file menimpa data yang sudah terisi.
- Pratinjau dan hasil simpan berbeda (pratinjau harus memakai kode simpan yang sama, hanya dibatalkan di akhir).
- Karyawan non-Admin bisa menjalankan aksi massal atau memproses daftar tunggu lewat API langsung.
- Paket benar-benar tertahan tanpa Admin tahu (daftar tunggu harus terlihat jelas, lihat §5.3).

## 4. Keadaan sekarang (hasil pemeriksaan kode)

- **Kerangka Upload Massal** `src/layanan-impor.js`: definisi kolom per jenis `[kunci, judul, wajib, contoh1, contoh2, penjelasan, alias]`,
  `fileContoh(kunci)` otomatis, `proses(db, kunci, buffer, {simulasi})` dengan SAVEPOINT per baris; saat ini
  `simpan = !simulasi && galat.length === 0` (semua atau tidak sama sekali). Rute `POST /impor/:jenis/periksa` dan `/simpan`
  (`src/rute-impor.js`), halaman `#/impor`. Jenis `stok` dan `lokasi` hanya punya file contoh (`HANYA_CONTOH`).
- **Impor Stok lama** `POST /stok/unggah`, `POST /stok/bundle/unggah`, `GET /stok/contoh`, `/stok/bundle/contoh`, `/stok/unduh`,
  `/stok/bundle/unduh` di `src/rute-stok.js` (+ `src/layanan-produk.js`: `KOLOM`, `KOLOM_BUNDLE`, `imporBundle`, `simpanRincian`).
- **Impor lain**: `POST /lokasi/unggah` (`src/layanan-lokasi.js:131` membuat barang otomatis), `POST /opname/:id/unggah`.
  `POST /terima/baca-file` dan `/impor/daftar-barang/baca` hanya mengisi formulir (tidak menyimpan) — tidak diubah.
- **Pembuatan barang otomatis** (`stok.pastikanBarang`): `daftarkanBarangDariOrder` dipanggil di setiap `daftarStok`;
  `kebutuhanOrder(..., {buat:true})`; Desty `olahSku`/`buatSatuan` (`src/layanan-desty-produk.js`); impor lokasi;
  impor bundle; transfer antarperusahaan; Pengajuan dan Barang Masuk (`layanan-pengajuan.js:36`, `layanan-terima.js:85`).
- **Foto**: satu foto per barang, kolom `barang.foto`, `fotoBarang.simpanFoto(db, folder, id, buffer)`; Desty mengunduh dari URL
  lewat `unduhFoto` (hanya https ke nama situs biasa).
- **Halaman Stok** `public/js/hal-stok.js`: semua baris dimuat sekaligus (±2.212), tombol per baris + Masuk, − Keluar, Riwayat, Ubah.
- **Log**: `riwayat.catat(db, oleh, aksi, rincian)`. Migrasi kolom: `tambahKolom(db, tabel, kolom, jenis)` di `src/db.js`.
- **Pengujian**: `npm test` (`node --test`) tetapi folder `test/` belum ada.

## 5. Rancangan

### 5.1 Kerangka impor (K1, K2, K6)
- `proses()` diubah: baris salah di-ROLLBACK TO savepoint-nya dan dicatat; **baris benar tetap** → `simpan = !simulasi`.
  Ringkasan: total, baru, diperbarui, dilewati (+ alasan per baris).
- Pratinjau = `proses(..., {simulasi:true})`, tampil sebagai tabel per baris dengan status **Baru / Diperbarui / Salah**.
  Untuk barang yang diperbarui, tampilkan kolom yang berubah (lama → baru), termasuk **stok lama → stok baru**.
  Agar ini mungkin, fungsi `simpan` tiap jenis mengembalikan status + daftar perubahan, bukan hanya `'baru'|'diperbarui'`.
- File yang diperiksa harus sama dengan yang disimpan: browser mengirim ulang file yang sama ke `/simpan` (cara sekarang).
- Setelah simpan: ringkasan hasil + daftar baris yang dilewati beserta alasannya (di layar saja).
- Catat ke `riwayat`: jenis, nama file, jumlah baru/diperbarui/dilewati.
- Jenis baru di kerangka: `barang` (menggantikan impor Stok lama), `bundle`, `foto-zip`, `lokasi`, `opname`.
  Rute impor lama di `rute-stok.js` dan `rute-gudang.js` dihapus; tombol di halaman lain diarahkan ke kerangka ini.
- Sel kosong **tidak** menimpa data lama.

### 5.2 Satu fungsi simpan barang
- Modul baru memegang `simpanBarang(db, isian, {sumber, perusahaan, oleh})` dan validasinya (SKU wajib, tanpa `+`, ≤ 80 karakter,
  spasi dirapikan, cocok tanpa peka huruf; barcode tidak bentrok dengan barang lain; angka sah).
- Dipakai oleh impor `barang`, `bundle`, tombol "Ambil dari Desty", form barang baru/ubah/duplikasi.
- Perilaku Desty untuk barang yang **sudah ada** tetap seperti sekarang (hanya melengkapi yang kosong).

### 5.3 Daftar tunggu SKU (K3, K4)
- Tabel baru `sku_tunggu` (perusahaan_id, sku, sumber 'desty-produk'|'pesanan'|'file-order', data Desty terakhir (JSON: nama, harga,
  satuan, foto, isi bundle), pertama_muncul, terakhir_muncul, jumlah_pesanan; unik per perusahaan+sku).
- Semua jalur yang sekarang memanggil `pastikanBarang` untuk SKU dari Desty atau pesanan **mencatat ke `sku_tunggu`** dan tidak membuat barang:
  `daftarkanBarangDariOrder`, `kebutuhanOrder(buat:true)`, Desty `olahSku` (barang satuan, bundle, dan isi bundle).
- Halaman Admin **"SKU Menunggu"** (menu di Stok): daftar SKU + sumber + jumlah pesanan yang tertahan. Aksi per SKU dan massal:
  **Ambil dari Desty** (buat barang dari data Desty tersimpan lewat `simpanBarang`) dan **Daftarkan manual** (buka form barang baru dengan SKU terisi).
  Setelah barang dibuat, SKU keluar dari daftar tunggu.
- Penanda jumlah SKU menunggu tampil di halaman Stok agar tidak terlewat.
- **Scan**: sebelum tahap yang memotong stok, bila pesanan memuat SKU yang tidak ada di `barang` → tolak dengan pesan
  "SKU <sku> belum didaftarkan Admin. Minta Admin memproses di Stok > SKU Menunggu."
- SKU gabungan (`+`) diurai dulu (`pecahSku`); yang dicek tiap bagiannya.

### 5.4 Impor foto (K5)
- Kolom **Link Foto** di impor `barang`: diunduh memakai aturan aman yang sama dengan `unduhFoto` Desty; gagal unduh = baris itu
  dilewati untuk fotonya saja dengan alasan tercatat (data barang lain di baris itu tetap tersimpan).
  Pengunduhan dilakukan saat **simpan**, bukan saat pratinjau (pratinjau hanya memeriksa bentuk alamatnya).
- **ZIP foto**: dibaca dengan SheetJS (`XLSX.CFB`), tanpa dependensi baru. Nama file tanpa ekstensi = SKU (tidak peka huruf).
  Pratinjau: SKU cocok / tidak dikenal / file bukan gambar. Foto yang ada **ditimpa** (impor foto memang untuk mengganti).
- File contoh "Foto": lembar petunjuk + contoh nama file.

### 5.5 Halaman Stok
- **Satu tombol "Impor / Ekspor"** → pop-up: pilih jenis (Barang, Bundle, Foto) lalu aksi (Impor, Ekspor, Unduh contoh).
  Menggantikan 5 tombol sekarang. Khusus Admin (seperti sekarang).
- **Klik baris** → pop-up detail barang (semua isian, foto, lokasi) + kartu stok (`/stok/barang/:id/mutasi`). Tombol "Riwayat" dihapus.
- **Ikon aksi** dengan keterangan saat kursor diarahkan (atribut `title` + `aria-label`): Edit, Duplikasi, Hapus (Admin).
  "+ Masuk / − Keluar" tetap.
- **Duplikasi**: form barang baru berisi salinan isian; SKU, Kode Item (`nama`), dan Barcode wajib diganti dan ditolak bila sama
  dengan barang lain di perusahaan yang sama.
- **Centang + aksi massal** (Admin, diperiksa di server): Nonaktifkan, Aktifkan, Hapus (soft delete: kolom baru
  `dihapus_pada`, `dihapus_oleh`; barang terhapus tidak tampil dan tidak bisa dipakai di dokumen baru).
  Konfirmasi menyebut jumlah barang. Semua tercatat di `riwayat`. Id yang bukan milik perusahaan yang dibuka → tolak seluruh aksi.
- **Paginasi** 50 baris per halaman di browser (data tetap dimuat sekali; saringan dan pencarian berlaku sebelum paginasi).
- **Lebar kolom** menyesuaikan isi, tabel memenuhi lebar kartu.

### 5.6 Migrasi database (tambahan saja)
`tambahKolom`: `barang.dihapus_pada TEXT`, `barang.dihapus_oleh TEXT`. `CREATE TABLE IF NOT EXISTS sku_tunggu`.
Tidak ada DROP, recreate, atau ganti nama kolom.

## 6. Pendekatan yang ditimbang

| | Cara | Untung / rugi | Keputusan |
|---|---|---|---|
| A | Semua impor lewat kerangka Upload Massal + satu fungsi simpan barang | Aturan sama di semua jalur, masalah Excel ≠ Desty tertutup; perombakan terbesar, rute lama dihapus | **Dipilih pemilik** |
| B | Tiap impor diberi mode "periksa dulu" sendiri | Perubahan kecil per menu; validasi tersebar di 4–5 tempat, Desty tetap jalan sendiri | Ditolak |
| C | Pemeriksaan di browser | Server tetap harus memeriksa; Desty tidak lewat browser | Ditolak |

## 7. Keputusan Claude (bisa dikoreksi pemilik)

- Daftar tunggu dan aksi massal **khusus Admin**.
- Pengajuan, Barang Masuk, dan transfer antarperusahaan **tetap boleh** membuat barang dari kode yang diketik (dokumen internal
  yang sudah dibuat orang di aplikasi); aturan daftar tunggu hanya untuk SKU dari Desty dan pesanan.
- Impor lokasi tidak lagi membuat barang baru: SKU tak dikenal = baris salah.
- Uniknya "Nama Barang" pada duplikasi dibaca sebagai kolom `nama` (Kode Item) bila terisi.
- Paginasi 50 baris; Harga Jual dari Desty untuk barang baru tetap seperti sekarang.
- Tidak membuat opsi "hubungkan SKU ke barang yang ada" (tidak diminta).
- **Soft delete**: hanya boleh bila stok 0, bukan isi bundle / dus barang lain, dan tidak dibutuhkan pesanan yang belum diambil
  (ditolak dengan alasan). Barang terhapus tetap dihitung di riwayat dan laporan lama, tetapi tidak di daftar, pencarian, atau dokumen baru.
  SKU barang terhapus yang muncul lagi (pesanan, Desty, Excel) diperlakukan sebagai belum terdaftar → masuk daftar tunggu / baris "Baru";
  saat Admin mendaftarkannya, **baris lama dihidupkan kembali** (riwayat stoknya tetap), bukan dibuat baris baru (aturan UNIQUE kode+perusahaan).
- **Impor barang/bundle yang menyebut SKU lain** (isi bundle, kolom Kemasan): boleh menunjuk barang yang sudah ada atau barang
  yang didefinisikan di baris lain file yang sama (diproses dua putaran: semua barang dulu, lalu rincian isi/dus, seperti impor lama).
  SKU yang tidak ada di database maupun di file → baris itu salah. Impor tidak pernah memakai daftar tunggu.
- **"Ambil dari Desty" untuk bundle**: isi bundle yang belum terdaftar ikut dibuat dari data Desty yang tersimpan dalam satu aksi;
  konfirmasi menampilkan daftar barang yang akan dibuat. Bila data isi dari Desty tidak lengkap → ditolak, Admin daftarkan manual.
- **Link Foto**: diunduh setelah transaksi data selesai (bukan di dalamnya); foto yang gagal dicatat di hasil impor.

## 8. Diserahkan ke pembangun

Susunan modul dan nama fungsi, bentuk JSON pratinjau, tampilan pop-up (ikut gaya `gaya.css`), batas ukuran ZIP,
dan pembuatan folder `test/` beserta uji untuk: aturan lewati-baris, sel kosong tidak menimpa, daftar tunggu dari Desty/pesanan,
penolakan scan, aksi massal dengan id asing, dan duplikasi yang bentrok.

## 9. Revisi pemilik (4 Desember 2026)
| # | Revisi |
|---|---|
| G1 | Tombol per baris **"+ Masuk", "− Keluar", dan ikon Hapus** di Stok Barang dihapus. Kolom aksi tinggal Edit dan Duplikasi. Hapus hanya lewat centang → bilah aksi massal (khusus Admin). |
| G2 | Halaman baru di menu Gudang: **Stok Masuk** dan **Stok Keluar**, form seperti Pengajuan (pencarian keyboard + tabel barang + catatan per barang). Stok Masuk: keterangan, jumlah, harga beli opsional (kosong = HPP tetap; hanya untuk akun yang boleh melihat HPP). Stok Keluar: alasan wajib + "dicatat sebagai biaya?" untuk semua barang di form, jumlah tidak boleh melebihi stok, bundle ditolak. Semua barang tersimpan bersama atau tidak sama sekali; hasilnya di Riwayat Keluar-Masuk (tanpa nomor dokumen baru). Hak akses: kunci `stok-masuk` / `stok-keluar`, otomatis diberikan ke peran yang sudah punya `stok`. |
| G3 | Menu **Barang Masuk** dipindah dari Gudang ke **Pembelian**, tepat di bawah Purchase Order. Isi dan hak akses tidak berubah. |
