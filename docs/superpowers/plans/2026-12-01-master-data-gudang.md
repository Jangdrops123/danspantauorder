# Master Data Gudang — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Label baru (Nama Barang (SKU) / Barcode / Kode Item), penggabungan 1.103 kembaran, satu jalur simpan barang untuk Excel + Bundle + Desty, pratinjau impor, Harga Marketplace terpisah, pencarian banyak kata, dan aksi massal admin.

**Architecture:** Satu modul baru `src/layanan-master-barang.js` memegang daftar kolom master dan fungsi `simpanBarang` / `simpanBundle`; kerangka Upload Massal (`src/layanan-impor.js`) memakai modul itu untuk jenis `barang` dan `bundle`, dan Desty (`src/layanan-desty-produk.js`) memanggil `simpanBarang` yang sama dengan `sumber: 'desty'`. Semua perubahan database lewat `tambahKolom` / `CREATE TABLE IF NOT EXISTS`. Front-end tetap vanilla JS di `public/js/`.

**Tech Stack:** Node ≥ 22.13, `node:sqlite` (`DatabaseSync`), Express 5, multer, SheetJS `xlsx`, pengujian `node --test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-01-master-data-gudang-design.md`

## Global Constraints

- Folder ini **bukan repo Git**. Tidak ada langkah commit; sebagai ganti, Task 0 membuat cadangan folder, dan tiap task diperiksa dengan `npm test` + `diff` terhadap cadangan.
- Perubahan database hanya `tambahKolom(db, tabel, kolom, jenis)` atau `CREATE TABLE IF NOT EXISTS`. Tidak ada DROP, recreate, atau rename kolom.
- SKU = kolom `barang.kode` (tidak peka huruf besar/kecil, unik per `perusahaan_id`). Label tampilan: **"Nama Barang (SKU)"**. Kolom `barang.nama` berlabel **"Kode Item"**. Urutan tampil: **Nama Barang (SKU) · Barcode · Kode Item** · …
- Kode Item yang sama dengan SKU (`nama = kode`, tidak peka huruf) ditampilkan `-`; data tidak diubah.
- Desty: tidak pernah menulis `harga_jual` dan `nama`; selalu menimpa `harga_marketplace`; `satuan` hanya untuk barang baru; foto hanya bila kosong.
- Harga Marketplace tidak bisa diimpor dari Excel.
- Stok pesanan tetap dipotong saat resi di-scan (`sinkronStokOrder`, tidak diubah). SKU pesanan yang belum ada tetap dibuat otomatis.
- Barang soft-delete yang datang lagi (pesanan, Desty, Excel) → hidup lagi + `riwayat`. Barang dengan `digabung_ke` tidak pernah hidup lagi.
- Pesan dan teks layar berbahasa Indonesia, gaya kalimat seperti kode yang ada.
- Versi rilis **3.2.0**.

## Review Focus

1. File impor lama berjudul "Kode" / "Nama" (dari template lama) → "Kode" dibaca sebagai Nama Barang (SKU), "Nama" sebagai Kode Item; pratinjau tetap jalan. Uji: Task 3 `alias judul lama`.
2. SKU yang beda hanya huruf besar/kecil atau spasi ganda ("chx  merah 39") → cocok dengan barang yang ada, status `diperbarui`, bukan barang baru. Uji: Task 3 `normalisasi sku`.
3. SKU yang sama muncul dua kali di satu file → baris kedua `salah` ("SKU ganda di file, baris N"), baris pertama tetap. Uji: Task 4 `sku ganda di file`.
4. Barcode yang sudah dipakai barang lain → baris itu `salah`, baris lain tetap tersimpan. Uji: Task 4 `barcode bentrok dilewati`.
5. Aksi massal dengan id milik perusahaan lain / tidak ada → 400, tidak ada yang berubah. Uji: Task 7 `id asing ditolak`.

---

### Task 0: Cadangan folder + alat uji

**Files:**
- Create: `test/bantu.js`
- Create: `test/bantu.test.js`

**Interfaces:**
- Produces: `dbUji(): DatabaseSync` (`bukaDb(':memory:')` + satu perusahaan aktif); `barangUji(db, { kode, nama?, barcode?, harga_jual?, ... }): number` (insert langsung, kembalikan id); `aplikasiUji(db): Promise<{ url, tokenAdmin, tokenKaryawan, tutup() }>` (Express + `buatRute(db, {})` di port acak, dua akun lewat `auth.buatPengguna` + `auth.masuk`).

- [ ] **Step 1: Cadangkan folder**
Run (PowerShell): `Copy-Item -Recurse C:\Users\dansc\dans-pantau-order C:\Users\dansc\cadangan-dans-pantau-order-20261201 -Exclude node_modules`
Expected: folder cadangan ada dan memuat `src`, `public`, `data`.

- [ ] **Step 2: Tulis `test/bantu.test.js`**: `dbUji()` punya tabel `barang` dengan kolom `kode`; `aplikasiUji` → `GET /api/stok` dengan kuki `dpo_sesi=<tokenAdmin>` berstatus 200, dengan `tokenKaryawan` (peran `karyawan`, izin `stok`) juga 200.
- [ ] **Step 3: Jalankan** `npm test` → FAIL (modul `bantu` belum ada).
- [ ] **Step 4: Implementasikan `test/bantu.js`.** Izin peran karyawan diatur lewat tabel `peran` bila perlu.
- [ ] **Step 5: Jalankan** `npm test` → PASS.

### Task 1: Migrasi kolom & tabel log impor

**Files:**
- Modify: `src/db.js` (blok `tambahKolom(db, 'barang', …)` sekitar baris 897–906; `SKEMA`)
- Test: `test/migrasi.test.js`

**Interfaces:**
- Produces: kolom `barang.harga_marketplace REAL`, `barang.digabung_ke INTEGER`, `barang.dihapus_pada TEXT`, `barang.dihapus_oleh TEXT`; tabel `impor_log (id INTEGER PRIMARY KEY AUTOINCREMENT, pada TEXT NOT NULL, oleh TEXT, jenis TEXT NOT NULL, sumber TEXT NOT NULL, nama_file TEXT, ringkasan TEXT)`.

- [ ] **Step 1: Tulis uji** `kolom baru ada`, `migrasi dua kali aman` (bukaDb pada file sementara di scratch, isi satu barang, buka ulang → baris dan nilainya utuh, kolom baru NULL), `riwayat lama utuh` (jumlah `riwayat` sama setelah buka ulang).
- [ ] **Step 2: Jalankan** `node --test test/migrasi.test.js` → FAIL.
- [ ] **Step 3: Tambahkan empat `tambahKolom` dan `CREATE TABLE IF NOT EXISTS impor_log` di `SKEMA`.**
- [ ] **Step 4: Jalankan** → PASS; `npm test` → semua PASS.

### Task 2: Alat penggabungan kembaran

**Files:**
- Create: `src/layanan-gabung-kembaran.js`
- Create: `src/alat-gabung-kembaran.js` (CLI: `node src/alat-gabung-kembaran.js <lokasi-db> periksa|jalankan`)
- Test: `test/gabung-kembaran.test.js`

**Interfaces:**
- Produces: `cariPasangan(db): Array<{ a: barang, b: barang, alasanLewati: string|null }>`; `gabung(db, { oleh }): { digabung: number, dilewati: Array<{ a: string, b: string, alasan: string }>, tanpaKembaran: string[] }`.

Aturan (spec §5.2): pasangan = barang A dan B satu perusahaan, `A.kode = B.nama` dan `A.nama = B.kode` (tidak peka huruf), `A.kode` cocok `/^[A-Z]{2,5}\d{3,}$/`. Lewati bila A punya `mutasi_stok`, A dipakai di `bundle_isi` (sebagai bundle atau isi) atau sebagai `kemasan_id` barang lain, atau ada kolom yang keduanya terisi dan berbeda (selain `satuan`). `tanpaKembaran` = barang ber-pola Kode Item di `kode` tanpa pasangan.

- [ ] **Step 1: Tulis uji:**
  - `salin yang kosong`: A {kode 'DG00001', nama 'Chx Merah 39', barcode 'CHX-MRH39', harga_jual 29400, lokasi_id L, kategori 'Heels', satuan 'Pasang', stok_min 2, modal 24500}, B {kode 'Chx Merah 39', nama 'DG00001', satuan 'pcs', modal 24500} → B.barcode 'CHX-MRH39', harga_jual 29400, lokasi_id L, kategori 'Heels', satuan 'Pasang', stok_min 2; A.aktif 0, A.digabung_ke B.id, A.barcode NULL; `riwayat` bertambah 1 baris yang memuat 'CHX-MRH39'.
  - `isi B tidak ditimpa`: B.harga_jual 30000 sudah ada, A 29400 → dilewati dengan alasan 'harga_jual berbeda'.
  - `A bermutasi dilewati`: A punya satu `mutasi_stok` → tidak digabung, alasan memuat 'riwayat stok'.
  - `mutasi B tetap`: jumlah `mutasi_stok` B sama sebelum/sesudah.
  - `tanpa kembaran didaftar`: barang {kode 'TG00999', nama 'X'} tanpa pasangan → ada di `tanpaKembaran`, tidak berubah.
  - `jalankan dua kali aman`: panggilan kedua `digabung = 0`.
- [ ] **Step 2: Jalankan** → FAIL.
- [ ] **Step 3: Implementasikan** kedua fungsi; `gabung` dalam satu `transaksi(db, …)`. CLI: `periksa` mencetak jumlah pasangan, daftar dilewati, `tanpaKembaran`, tanpa menulis; `jalankan` menolak berjalan bila berkas `<lokasi-db>.sebelum-gabung` belum ada dan mencetak perintah salin untuk membuatnya.
- [ ] **Step 4: Jalankan** → PASS.
- [ ] **Step 5: Coba pada salinan database lokal:** salin `data/pantau-order.db` ke scratch, `node src/alat-gabung-kembaran.js <salinan> periksa` → 1.103 pasangan (angka salinan lokal), 6 tanpa kembaran, 0 dilewati.

### Task 3: Modul master barang (`simpanBarang`)

**Files:**
- Create: `src/layanan-master-barang.js`
- Modify: `src/layanan-stok.js` (`pastikanBarang`: hidupkan barang terhapus)
- Test: `test/master-barang.test.js`

**Interfaces:**
- Consumes: `stok.cariBarang`, `stok.pastikanBarang`, `stok.ubahBarang`, `stok.stokOpname`, `produk.simpanRincian`, `riwayat.catat`.
- Produces:
  - `KOLOM_BARANG`, `KOLOM_BUNDLE`: larik kolom format Upload Massal `[kunci, judul, wajib, contoh1, contoh2, penjelasan, alias[]]`. `KOLOM_BARANG` urut: `sku` "Nama Barang (SKU)" (wajib, alias: 'kode', 'kode (sku)', 'kode barang', 'sku', 'kode sku'), `barcode` "Barcode", `kode_item` "Kode Item" (alias: 'nama', 'nama barang lama'), `jenis` "Jenis", `satuan` "Satuan", `kategori` "Kategori", `lokasi` "Lokasi" (kode rak), `modal` "Harga Beli (HPP)", `harga_jual` "Harga Jual", `kemasan` "Kemasan", `isi` "Isi Bundle", `stok` "Stok", `min` "Stok Minimum". `KOLOM_BUNDLE`: `sku_bundle` "Nama Barang (SKU) Bundle" (wajib, alias 'sku bundle'), `kode_item` "Kode Item Bundle" (alias 'nama bundle'), `harga_jual` "Harga Jual", `sku_isi` "Nama Barang (SKU) Isi" (wajib, alias 'kode isi'), `jumlah_isi` "Jumlah Isi".
  - `rapikanSku(teks: string): string` (spasi dirapikan, trim, maks 80).
  - `simpanBarang(db, isian, { sumber: 'excel'|'desty', lingkup: number, oleh: string }): { status: 'baru'|'diperbarui'|'sama', dipulihkan: boolean, stokLama?: number, stokBaru?: number }` — melempar `Error` berpesan Indonesia untuk baris salah.
  - `pulihkanBila(db, idBarang, { sumber, oleh }): boolean` (dipakai juga oleh `pastikanBarang`).

Aturan: kolom kosong tidak menimpa. `sumber: 'desty'` hanya boleh `sku`, `harga_marketplace` (selalu ditimpa), `satuan` (hanya saat `baru`), foto ditangani pemanggil; kunci lain diabaikan. `sumber: 'excel'` boleh semua kunci `KOLOM_BARANG`, mengabaikan `harga_marketplace`. SKU yang cocok dengan barang ber-`digabung_ke` → `Error('SKU ini sudah digabung ke "<sku tujuan>".')`. SKU dengan `+` → Error. Barang terhapus (`dihapus_pada` terisi) → `pulihkanBila` mengosongkan `dihapus_*`, `aktif = 1`, `riwayat.catat(db, oleh, 'Barang dipulihkan', '<sumber> · <sku>')`. Lokasi dicari di tabel `lokasi` lewat `kode`; tidak ada → Error.

- [ ] **Step 1: Tulis uji:**
  - `barang baru dari excel` (status 'baru', kode_item tersimpan di `nama`).
  - `kosong tidak menimpa` (harga_jual 29400 lalu impor dengan harga_jual '' → tetap 29400).
  - `normalisasi sku` (barang 'Chx Merah 39'; isian sku ' chx  merah 39 ' → status 'diperbarui', jumlah barang tetap 1).
  - `desty tidak sentuh harga jual dan kode item` (barang harga_jual 29400, nama 'DG00001'; desty isian {sku, harga_marketplace 31000, nama 'Heels X', harga_jual 1} → harga_jual 29400, nama 'DG00001', harga_marketplace 31000).
  - `desty satuan hanya barang baru` (barang lama satuan 'Pasang' + desty satuan 'pcs' → tetap 'Pasang'; SKU baru → 'pcs').
  - `excel abaikan harga marketplace`.
  - `sku digabung ditolak` (A.digabung_ke terisi; isian sku 'DG00001' → throws /sudah digabung/).
  - `terhapus hidup lagi lewat excel` dan `terhapus hidup lagi lewat pesanan` (`pastikanBarang` pada SKU terhapus → aktif 1, `dihapus_pada` NULL, `riwayat` +1).
  - `stok lewat opname` (isian stok 10 → `stokBaru` 10, satu `mutasi_stok` jenis 'opname').
- [ ] **Step 2: Jalankan** `node --test test/master-barang.test.js` → FAIL.
- [ ] **Step 3: Implementasikan.** Pindahkan logika per baris dari handler `POST /stok/unggah` (`src/rute-stok.js:123-174`) ke `simpanBarang`; `simpanBundle` memakai isi `produk.imporBundle` (dipindah, bukan ditulis ulang; `produk.imporBundle` memanggilnya agar tidak ada dua salinan).
- [ ] **Step 4: Jalankan** → PASS; `npm test` → PASS.

### Task 4: Impor terpadu di kerangka Upload Massal + ekspor + route lama dihapus

**Files:**
- Modify: `src/layanan-impor.js` (`JENIS`, `proses`, `fileContoh`)
- Modify: `src/rute-impor.js`
- Modify: `src/rute-stok.js` (hapus `/stok/unggah`, `/stok/contoh`, `/stok/unduh`, `/stok/bundle/*`)
- Modify: `src/layanan-produk.js` (`eksporExcel`, `eksporBundleExcel` memakai `KOLOM_*`; hapus `KOLOM`, `contohExcel`, `contohBundleExcel`)
- Modify: `src/riwayat.js` (pola route: `/impor/barang/simpan` 'Impor barang dari file', `/impor/bundle/simpan` 'Impor bundle dari file'; pola lama dibiarkan agar riwayat lama tetap terbaca labelnya)
- Test: `test/impor-barang.test.js`

**Interfaces:**
- Consumes: Task 3 `KOLOM_*`, `simpanBarang`, `simpanBundle`.
- Produces:
  - Jenis `barang` dan `bundle` di `JENIS` dengan `izin: 'admin'` (hanya admin; `jenisSah` di `rute-impor.js` memeriksa `req.pengguna.peran === 'admin'` untuk izin `'admin'`), `lewatiYangSalah: true`, `simpan` memanggil Task 3.
  - `proses(...)` mengembalikan tambahan `baris: Array<{ baris: number, sku: string, status: 'baru'|'diperbarui'|'sama'|'kosong'|'salah', pesan: string, stokLama?, stokBaru? }>` dan `dilewati: number`. Untuk jenis `lewatiYangSalah`, simpan → COMMIT walau ada galat (savepoint per baris sudah ada); jenis lain tetap semua-atau-tidak.
  - Setiap `simpan` (bukan periksa) jenis `barang`/`bundle` → satu baris `impor_log` (`sumber 'excel'`, `nama_file` dari multer, `ringkasan` JSON {baru, diperbarui, dilewati, galat}).
  - `GET /impor/:jenis/ekspor` (admin) → xlsx dari `produk.eksporExcel` / `eksporBundleExcel`, judul = `KOLOM_*`.
  - `GET /impor/:jenis/contoh` untuk `barang`/`bundle` → `fileContoh` otomatis dari `KOLOM_*`, judul kolom wajib diberi akhiran " *" dan lembar Petunjuk menyebut "Wajib".

- [ ] **Step 1: Tulis uji** (pakai `aplikasiUji` + xlsx yang dibuat di uji dengan `XLSX.utils.aoa_to_sheet`):
  - `periksa tidak menyimpan` (jumlah barang tetap; `baris` berisi status per baris).
  - `peringatan per baris`: file dengan baris SKU kosong (status 'kosong'), stok 'abc' (status 'salah'), SKU yang sudah ada (status 'diperbarui'), SKU baru ('baru'); ringkasan baru 1, diperbarui 1, salah+kosong 2.
  - `simpan melewati yang salah` (yang benar tersimpan, `dilewati` 2, satu baris `impor_log`).
  - `sku ganda di file` (dua baris SKU sama → baris kedua 'salah' dengan pesan memuat 'ganda').
  - `barcode bentrok dilewati`.
  - `alias judul lama` (judul 'Kode','Nama' → tersimpan sebagai SKU dan Kode Item).
  - `contoh mengikuti kolom` (judul baris pertama file contoh = `KOLOM_BARANG.map(k => k[1])` dengan " *" pada yang wajib; dua baris contoh).
  - `ekspor urutan baru` (judul ekspor diawali 'Nama Barang (SKU)', 'Barcode', 'Kode Item').
  - `karyawan ditolak` (`POST /api/impor/barang/periksa` dengan token karyawan → 403).
  - `route lama hilang` (`POST /api/stok/unggah` → 404).
  - `jenis lain tetap semua-atau-tidak` (jenis `pemasok` dengan satu baris salah → tidak ada yang tersimpan).
- [ ] **Step 2: Jalankan** → FAIL.
- [ ] **Step 3: Implementasikan** sesuai Interfaces.
- [ ] **Step 4: Jalankan** → PASS; `npm test` → PASS.

### Task 5: Desty memakai `simpanBarang` + Harga Marketplace

**Files:**
- Modify: `src/layanan-desty-produk.js` (`olahSku`, `lengkapi`, `buatSatuan`; ringkasan ke `impor_log` sumber 'desty' di akhir `tarikProduk`)
- Test: `test/desty-produk.test.js`

**Interfaces:**
- Consumes: Task 3 `simpanBarang(db, isian, { sumber: 'desty', lingkup, oleh })`.
- Produces: hasil tarik tetap berbentuk sama (kunci `baru`, `dilengkapi` diganti arti menjadi "diperbarui", `sama`), ditambah `diperbarui`.

- [ ] **Step 1: Tulis uji** dengan `tarikProduk(db, { ambil: palsu, ambilFoto: palsu, jedaMs: 0, jedaFotoMs: 0 })`; `palsu` mengembalikan respons JSON halaman produk sesuai yang dibaca `klien.daftarProduk` / `halamanDari` di `src/desty-klien.js`; siapkan `desty_kunci` di `pengaturan` dan satu `desty_toko` terpasang ke `toko` perusahaan uji.
  - `harga jual tidak berubah` (barang harga_jual 29400; Desty salesPrice 31000 → harga_jual 29400, harga_marketplace 31000).
  - `harga marketplace selalu terbaru` (tarik kedua dengan 32000 → 32000).
  - `kode item tidak disentuh` (nama 'DG00001' tetap).
  - `sku baru dibuat` (kode = skuNumber, nama = kode → tampil '-', satuan dari baseUnit, harga_jual 0).
  - `excel dan desty identik` (SKU sama lewat Excel dengan kolom satuan kosong lalu lewat Desty → `kode`, `harga_jual`, `satuan`, `nama` sama dengan hasil urutan sebaliknya).
  - `terhapus hidup lagi lewat desty`.
- [ ] **Step 2: Jalankan** → FAIL.
- [ ] **Step 3: Implementasikan.** Isi bundle Desty tetap lewat `produk.simpanRincian` seperti sekarang.
- [ ] **Step 4: Jalankan** → PASS; `npm test` → PASS.

### Task 6: Pencarian banyak kata + saring kembaran/terhapus

**Files:**
- Modify: `src/layanan-stok.js` (`daftarStok`)
- Modify: `src/rute-pembelian.js:24` (`kodeBarang`), `src/layanan-pos.js` (daftar produk kasir) — barang `dihapus_pada` atau `digabung_ke` tidak ikut
- Test: `test/cari-stok.test.js`

**Interfaces:**
- Produces: `daftarStok(db, { cari, denganModal, perusahaan, terhapus = false })`; baris tambahan `kode_item` (= `nama`, atau `''` bila sama dengan kode), `harga_marketplace`, `dihapus_pada`.

Aturan: `cari` dipecah pada spasi/koma; barang cocok bila **setiap** kata ada di `kode`, `nama`, `barcode`, atau `kategori` (LIKE, tidak peka huruf). Bawaan menyembunyikan `digabung_ke IS NOT NULL` dan `dihapus_pada IS NOT NULL`; `terhapus: true` menampilkan hanya yang terhapus.

- [ ] **Step 1: Tulis uji** `banyak kata` ('chx 39' menemukan 'Chx Merah 39', tidak menemukan 'Chx Merah 40'), `cari kode item` ('DG00001'), `cari barcode`, `kembaran disembunyikan`, `terhapus disembunyikan`, `kode item sama dengan sku jadi kosong`.
- [ ] **Step 2: Jalankan** → FAIL.
- [ ] **Step 3: Implementasikan.**
- [ ] **Step 4: Jalankan** → PASS; `npm test` → PASS.

### Task 7: API aksi massal (admin)

**Files:**
- Modify: `src/rute-stok.js`, `src/layanan-stok.js` (fungsi `aksiMassal`)
- Modify: `src/riwayat.js` (pola `/stok/barang/massal` → 'Aksi massal barang')
- Test: `test/aksi-massal.test.js`

**Interfaces:**
- Produces: `POST /api/stok/barang/massal` body `{ aksi: 'hapus'|'nonaktifkan'|'aktifkan'|'edit', ids: number[], kolom?: 'kategori'|'satuan'|'stok_min'|'lokasi'|'harga_jual'|'aktif', nilai? }` → `{ jumlah: number }`; dijaga `khususAdmin`. `stok.aksiMassal(db, { aksi, ids, kolom, nilai, lingkup, oleh }): number`.

Aturan: semua `ids` harus ada dan milik `perusahaan.kerja(db, lingkup)` (atau semua perusahaan bila lingkup 0); kalau satu saja tidak → `Error`, 400, tidak ada yang berubah. Satu `transaksi`. `hapus` = `aktif 0`, `dihapus_pada = sekarang()`, `dihapus_oleh = oleh`. `aktifkan` juga mengosongkan `dihapus_*`, kecuali barang ber-`digabung_ke` (Error). `edit` memakai `stok.ubahBarang` / `produk.simpanRincian` per barang (aturan HPP dan barcode yang ada tetap berlaku). Satu `riwayat.catat` per panggilan: aksi, kolom/nilai, daftar SKU (dipotong 400 karakter, ditambah "dan N lainnya").

- [ ] **Step 1: Tulis uji** `admin bisa hapus` (dua barang → `dihapus_pada` terisi, baris tetap ada, `mutasi_stok` utuh), `karyawan 403`, `tanpa login 401/403`, `id asing ditolak` (salah satu id perusahaan lain → 400, barang pertama tidak berubah), `aktifkan memulihkan`, `edit kategori massal`, `log tercatat` (satu baris `riwayat` memuat kedua SKU).
- [ ] **Step 2: Jalankan** → FAIL.
- [ ] **Step 3: Implementasikan.**
- [ ] **Step 4: Jalankan** → PASS; `npm test` → PASS.

### Task 8: Halaman Stok — label, kolom, aksi massal, dialog Impor/Ekspor, pratinjau

**Files:**
- Modify: `public/js/hal-stok.js`
- Modify: `public/gaya.css` (gaya status baris pratinjau, kolom checkbox)
- Modify: `public/js/hal-impor.js` (menu Upload Massal: tampilkan status per baris untuk jenis `barang`/`bundle`)

**Interfaces:**
- Consumes: `GET /api/stok` (Task 6), `POST /api/stok/barang/massal` (Task 7), `/api/impor/barang|bundle/{contoh,ekspor,periksa,simpan}` (Task 4).

- [ ] **Step 1: Tabel Stok**: kolom urut `☐ · foto · Nama Barang (SKU) · Barcode · Kode Item · Lokasi · Stok · Dibutuhkan · Stok min. · Harga jual · Harga marketplace · HPP (admin) · aksi`. Kode Item kosong tampil `-`. Placeholder cari: "Cari Nama Barang (SKU), Kode Item, atau Barcode (boleh beberapa kata)…". Saringan admin "Terhapus" memakai `?terhapus=1`.
- [ ] **Step 2: Form tambah/ubah barang**: label "Nama Barang (SKU)", "Barcode" tepat setelahnya, "Kode Item", "Harga marketplace (dari Desty)" baca-saja.
- [ ] **Step 3: Aksi massal (admin saja dirender)**: checkbox per baris + "pilih semua" (baris yang tampil); bilah aksi muncul bila ≥1 dipilih: Edit (pilih kolom + nilai), Nonaktifkan, Aktifkan, Hapus. `confirm(\`Hapus ${n} barang? Riwayatnya tetap tersimpan.\`)` dan `confirm(\`Nonaktifkan ${n} barang?\`)` sebelum kirim.
- [ ] **Step 4: Satu tombol "Impor/Ekspor"** menggantikan lima tombol lama; dialog: pilihan jenis (Excel biasa / Bundle) dan aksi (Impor / Ekspor / Unduh Contoh). Impor: unggah → `periksa` → halaman pratinjau (ringkasan baru / sudah ada / kosong-salah; tabel per baris berwarna; kolom stok lama → baru) → tombol **Lanjutkan** (`simpan` dengan berkas yang sama) / **Batal**; setelah simpan tampilkan ringkasan dan muat ulang daftar.
- [ ] **Step 5: Periksa di peramban**: jalankan aplikasi lokal dengan salinan database (bukan `data/` asli) dan pastikan langkah 1–4 tampil dan berfungsi sebagai admin; sebagai karyawan checkbox dan tombol Impor/Ekspor tidak tampil.

### Task 9: Sapu label di seluruh aplikasi

**Files:**
- Modify: setiap berkas di `public/js/` dan `src/` yang menampilkan kolom `kode`/`nama` barang sebagai "Kode", "Kode barang", "Kode (SKU)", "Nama" (termasuk `pembelian-bersama.js`, `hal-terima.js`, `terima-scan.js`, `hal-po.js`, `hal-pengajuan.js`, `hal-retur-beli.js`, `hal-rijek.js`, `hal-mutasi.js`, `hal-kasir.js`, `hal-kasir-laporan.js`, `hal-opname.js`, `hal-lokasi.js`, cetakan di `gudang-bersama.js` pemanggil, `layanan-impor.js` jenis `daftar-barang`, ekspor/laporan di `src/`)
- Test: `test/label.test.js`

- [ ] **Step 1: Tulis uji** `tidak ada label lama`: memindai `public/js/*.js` dan `src/*.js` dengan pola `/>\s*Kode( barang)?\s*</`, `/'Kode( barang| \(SKU\))?'/`, `/placeholder="Kode barang"/`, `/aria-label="Kode barang"/` → nol temuan (daftar pengecualian eksplisit di uji untuk "Kode" yang bukan barang, mis. kode rak, kode toko, kode akun — tiap pengecualian berkomentar alasannya).
- [ ] **Step 2: Jalankan** → FAIL dengan daftar temuan.
- [ ] **Step 3: Ganti label** satu per satu (judul tabel, placeholder, aria-label, pesan galat, judul ekspor/cetak). Jenis Upload Massal `daftar-barang`: judul 'Nama Barang (SKU)' dengan alias lama 'Kode'.
- [ ] **Step 4: Jalankan** → PASS; `npm test` → PASS.

### Task 10: CHANGELOG, versi, verifikasi akhir pada salinan database

**Files:**
- Create: `CHANGELOG.md` (belum ada di folder ini)
- Modify: `package.json` (`"version": "3.2.0"`)

- [ ] **Step 1: Tulis `CHANGELOG.md`**: judul, lalu entri `## 3.2.0 — 2026-12-xx` dengan subjudul Ditambah, Diubah (label & urutan), Diperbaiki (kembaran, Desty menimpa Kode Item, Harga Jual tertimpa Desty), Catatan migrasi (empat kolom `barang`, tabel `impor_log`, langkah `node src/alat-gabung-kembaran.js <db> periksa` lalu `jalankan` setelah cadangan), Route dihapus/diganti.
- [ ] **Step 2: Naikkan versi** di `package.json`.
- [ ] **Step 3: Uji migrasi pada salinan** `data/pantau-order.db` di scratch: catat jumlah baris `barang`, `mutasi_stok`, `order_items`, `riwayat`, dan total stok + HPP per barang; buka dengan kode baru; jalankan `periksa` lalu `jalankan`; bandingkan → jumlah baris sama, stok & HPP per barang tidak berubah (kecuali B yang memperoleh HPP dari A saat B kosong), `PRAGMA foreign_key_check` kosong.
- [ ] **Step 4: Jalankan** `npm test` → semua PASS.
- [ ] **Step 5: Daftar berkas berubah**: `diff -rq` terhadap cadangan Task 0 (tanpa `node_modules`, `data`) → tulis daftar berkas yang berubah ke ringkasan akhir untuk pemilik dan Muezzacorp.
