# Master Data Gudang — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Semua impor barang lewat pratinjau (baris salah dilewati), SKU baru dari Desty/pesanan masuk daftar tunggu Admin, scan ditolak untuk SKU yang belum terdaftar, dan halaman Stok dirapikan.

**Architecture:** Kerangka Upload Massal (`src/layanan-impor.js`) jadi satu-satunya jalur impor; jenis `barang`, `bundle`, `lokasi` ditambahkan ke `JENIS`, dan jenis `foto` (ZIP) punya rute sendiri. Satu modul baru `src/layanan-master-barang.js` memegang `simpanBarang`, daftar tunggu, aksi massal. Daftar tunggu untuk SKU pesanan **dihitung dari query** (SKU di `order_items` yang tidak ada di `barang`), tabel `sku_tunggu` hanya menyimpan data produk Desty.

**Tech Stack:** Node ≥ 22.13, `node:sqlite` (`DatabaseSync`), Express 5, multer, SheetJS `xlsx` (termasuk `XLSX.CFB` untuk ZIP), front-end vanilla JS di `public/js/`, uji `node --test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-04-master-data-gudang-impor-design.md`

## Global Constraints

- Perubahan database hanya `tambahKolom(db, tabel, kolom, jenis)` atau `CREATE TABLE IF NOT EXISTS`. Tidak ada DROP, recreate, atau ganti nama kolom.
- Sel kosong di file **tidak** menimpa data lama.
- Baris salah dilewati, baris benar tersimpan (keputusan K2). Pratinjau dan simpan memakai kode yang sama (`proses` dengan `simulasi`).
- Daftar tunggu, aksi massal, dan semua impor barang: **khusus Admin**, diperiksa di server (`khususAdmin`).
- SKU dirapikan seperti `cariBarang`: spasi ganda jadi satu, di-trim; kolom `kode` sudah `COLLATE NOCASE`.
- Barang yang sudah ada (±2.212) tidak dimigrasi (K7). Pengajuan, Barang Masuk, transfer tetap boleh memakai `pastikanBarang`.
- Pesan dan teks layar berbahasa Indonesia, gaya kalimat seperti kode yang ada.
- Tidak ada dependensi baru.
- Uji memakai `bukaDb(':memory:')` lalu `INSERT INTO perusahaan (nama, dibuat) VALUES ('PT Uji', '2026-12-04')`.

## Keputusan rencana (dari ponytail ultra, bisa dikoreksi)

- **Impor opname tidak dipindah ke kerangka**: file opname hanya mengisi hitungan di dokumen opname yang masih draf dan baru berlaku setelah Admin menyetujui, jadi sudah ada pemeriksaan sebelum stok berubah.
- **Daftar tunggu pesanan dihitung lewat query**, bukan dicatat ke tabel di setiap jalur pesanan: lebih sedikit titik sentuh, tidak bisa basi.
- Rincian isi bundle / kemasan diproses di putaran kedua seperti impor lama; bila putaran kedua gagal, barangnya tetap tersimpan dan barisnya dilaporkan "rincian tidak disimpan".

## Review Focus

1. File dari template lama (judul "Kode", "Nama", "Stok") tetap terbaca di jenis `barang`. Uji: Task 2 `alias judul lama`.
2. SKU beda huruf besar/kecil atau spasi ganda ("chx  merah 39") → `diperbarui`, bukan barang baru. Uji: Task 2 `normalisasi sku`.
3. SKU yang sama dua kali di satu file → baris kedua salah ("SKU ganda di file, baris N"). Uji: Task 2 `sku ganda di file`.
4. Pesanan dengan SKU gabungan `A+B` di mana hanya B belum terdaftar → scan ditolak dan menyebut B. Uji: Task 5 `sku gabungan`.
5. Aksi massal dengan id milik perusahaan lain → seluruh aksi ditolak, tidak ada yang berubah. Uji: Task 6 `id asing ditolak`.

---

### Task 1: Kerangka impor melewati baris salah + hasil per baris

**Files:**
- Modify: `src/layanan-impor.js` (komentar kepala baris 1–9, `proses` baris 322–356)
- Modify: `public/js/hal-impor.js` (gambar hasil baris 56–78)
- Create: `test/bantu.js`, `test/impor.test.js`

**Interfaces:**
- Produces: `test/bantu.js` → `dbUji(): { db, idP }`.
- Produces: `simpan(db, isi, oleh, lingkup)` di tiap jenis boleh mengembalikan string `'baru'|'diperbarui'` (seperti sekarang) **atau** `{ status: 'baru'|'diperbarui', ubah: [{ kolom, lama, baru }] }`.
- Produces: `proses(...)` mengembalikan `{ jenis, nama, total, siap, baru, diperbarui, dilewati, galat:[{baris,pesan,isi}], galatLain, rincian:[{baris,status,ubah}], tersimpan }` — `tersimpan = !simulasi`.

- [ ] **Step 1: Tulis uji gagal** `test/impor.test.js`:
  `lewati baris salah`: jenis `pemasok`, file 3 baris (baris 2 nama kosong) → `proses(...,{simulasi:false})` → `tersimpan === true`, `baru === 2`, `dilewati === 1`, `galat[0].baris === 3`, dan `SELECT COUNT(*) FROM pemasok` = 2.
  `simulasi tidak menyimpan`: file sama, `simulasi:true` → hitungan pemasok 0.
  Buat file uji dengan `XLSX.utils.aoa_to_sheet` + `XLSX.write({type:'buffer',bookType:'xlsx'})`.
- [ ] **Step 2:** `npm test` → FAIL (`tersimpan` false karena ada galat).
- [ ] **Step 3:** Ubah `proses`: `simpan = !simulasi`; kumpulkan `rincian` per baris dari nilai balik `simpan` (string dibungkus jadi `{status}`); tambah `dilewati = galat.length`. Bila tersimpan, `riwayat.catat(db, oleh, 'Upload massal', '<nama jenis>: <baru> baru, <diperbarui> diperbarui, <dilewati> dilewati')` (uji: satu baris `riwayat` setelah simpan, nol setelah periksa). Perbarui komentar kepala (aturan baru). Batas `rincian` 2000 = `BARIS_MAKS`.
- [ ] **Step 4:** `hal-impor.js`: pratinjau menampilkan tabel status per baris (Baru / Diperbarui + `kolom: lama → baru` / Salah + alasan) dan tombol "Simpan N baris (M dilewati)" walau ada galat; setelah simpan tampil ringkasan + daftar baris yang dilewati.
- [ ] **Step 5:** `npm test` → PASS. Buka `#/impor`, unggah file pemasok dengan 1 baris salah → pratinjau + simpan berjalan.
- [ ] **Step 6: Commit** `git commit -m "Upload Massal: baris salah dilewati, pratinjau per baris"`

### Task 2: `simpanBarang` + jenis impor `barang` dan `bundle`

**Files:**
- Create: `src/layanan-master-barang.js`
- Modify: `src/layanan-impor.js` (hapus `stok` dari `HANYA_CONTOH`, tambah `barang`, `bundle` ke `JENIS`; dukung putaran kedua)
- Modify: `src/rute-stok.js` (hapus `POST /stok/unggah`, `POST /stok/bundle/unggah`, `GET /stok/contoh`, `GET /stok/bundle/contoh`; `/stok/unduh` dan `/stok/bundle/unduh` tetap)
- Modify: `src/db.js` (`tambahKolom` `barang.dihapus_pada TEXT`, `barang.dihapus_oleh TEXT`)
- Test: `test/master-barang.test.js`

**Interfaces:**
- Produces: `simpanBarang(db, isian, { perusahaan, oleh, sumber }) -> { id, status: 'baru'|'diperbarui', ubah:[{kolom,lama,baru}] }`. `isian` memakai kunci kolom `KOLOM` lama: `kode, nama, stok, modal, min, barcode, satuan, kategori, harga_jual, jenis, kemasan, isi, foto_link`. Sel `''` diabaikan. Stok memakai `stok.stokOpname(..., {catatan: 'Dari file upload'})`. Barang dengan `dihapus_pada` dihidupkan lagi (`dihapus_pada=NULL, aktif=1`, catat `riwayat`). Validasi: kode wajib, tanpa `+`, ≤ 80, barcode tidak dipakai barang lain di perusahaan yang sama.
- Produces: `rapikanSku(kode) -> string` (spasi dirapikan, trim, `slice(0,80)` tidak dipakai — >80 = galat).
- Produces: jenis kerangka boleh punya `rincian(db, isi, oleh, lingkup)` yang dijalankan di putaran kedua per baris (savepoint sendiri; galat → `galat` dengan pesan diawali "Rincian tidak disimpan: ").
- Produces: jenis kerangka boleh punya `izin: 'admin'` → `rute-impor.js` hanya mengizinkan `req.pengguna.peran === 'admin'`.

- [ ] **Step 1: Tulis uji gagal**: `normalisasi sku` (barang "Chx Merah 39" ada; impor "chx  merah 39" → status `diperbarui`, jumlah barang tetap 1); `sel kosong tidak menimpa` (modal 85000, impor modal kosong → tetap 85000); `stok lama baru` (stok 3, impor stok 10 → `ubah` memuat `{kolom:'stok', lama:3, baru:10}`); `barcode bentrok dilewati`; `sku ganda di file`; `alias judul lama` (judul "Kode","Nama","Stok"); `kemasan menunjuk baris berikut` (baris 2 kemasan "Dus A", baris 3 mendefinisikan "Dus A" → keduanya tersimpan, `kemasan_id` terisi); `kemasan tak dikenal` → galat "Rincian tidak disimpan"; `hidup lagi` (barang `dihapus_pada` terisi, diimpor → `dihapus_pada` NULL).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementasi `layanan-master-barang.js`; pindahkan logika per baris dari `POST /stok/unggah` (rute-stok.js:139–170) ke `simpanBarang` dan `rincian` (pakai `produk.simpanRincian`). Jenis `bundle` memakai `KOLOM_BUNDLE` dan logika `produk.imporBundle` per baris. SKU ganda di file dideteksi di `proses` lewat kunci `samakan(isi.kode)` untuk jenis yang punya `kunciUnik: 'kode'`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `git commit -m "Impor barang & bundle lewat kerangka, satu simpanBarang"`

### Task 3: Impor foto (Link Foto + ZIP)

**Files:**
- Modify: `src/layanan-master-barang.js`, `src/rute-impor.js`, `src/layanan-desty-produk.js` (ekspor `unduhFoto`)
- Test: `test/foto.test.js`

**Interfaces:**
- Consumes: `unduhFoto(ambilFoto, alamat) -> Promise<Buffer|null>` (sudah ada di `layanan-desty-produk.js`, diekspor), `fotoBarang.simpanFoto(db, folder, id, buf)`.
- Produces: `periksaZipFoto(db, buffer, idP) -> { rincian:[{nama, sku, status:'cocok'|'sku_tak_dikenal'|'bukan_gambar'}] }` dan `simpanZipFoto(db, folder, buffer, idP, oleh) -> { tersimpan, dilewati }`. Gambar dikenali dari ekstensi `.jpg .jpeg .png .webp`.
- Produces: rute `POST /impor/foto/periksa` dan `/impor/foto/simpan` (khusus Admin, didaftarkan **sebelum** `/impor/:jenis/...`), `GET /impor/foto/contoh` (xlsx petunjuk: nama file = SKU).
- Produces: setelah `POST /impor/barang/simpan`, rute mengunduh `foto_link` tiap baris yang tersimpan (di luar transaksi, satu per satu) dan menambah `fotoGagal:[{baris, alasan}]` ke jawaban. Pratinjau hanya memeriksa bentuk alamat (`https://`).

- [ ] **Step 1: Tulis uji gagal**: ZIP dibuat di uji dengan `XLSX.CFB.utils.cfb_new()`, `cfb_add(cfb, 'Chx Merah 39.jpg', buf)`, `XLSX.CFB.write(cfb, {type:'buffer', fileType:'zip'})`; `cocok tanpa peka huruf` ("chx merah 39.JPG" → cocok); `sku tak dikenal`; `bukan gambar` (`a.txt`); `simpan menimpa foto lama` (folder sementara `fs.mkdtempSync`).
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implementasi. **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `git commit -m "Impor foto barang: kolom Link Foto dan ZIP"`

### Task 4: Impor lokasi lewat kerangka

**Files:**
- Modify: `src/layanan-impor.js` (pindahkan `lokasi` dari `HANYA_CONTOH` ke `JENIS`), `src/layanan-lokasi.js:124-143` (`aturDariDaftar` tidak lagi `pastikanBarang`), `src/rute-gudang.js:62` (hapus `POST /lokasi/unggah`), `public/js/hal-lokasi.js` (tombol "Upload dari file" → `tombolImpor('lokasi')` dari `hal-impor.js:97`)
- Test: `test/lokasi.test.js`

**Interfaces:**
- Consumes: `lokasi.pastikanLokasi`, `aturLokasiBarang`, `aturLokasiLain`.
- Produces: jenis `lokasi.simpan` → SKU tak dikenal = `throw new Error('SKU "<kode>" belum terdaftar.')`.

- [ ] **Step 1:** uji gagal `sku tak dikenal salah` + `rak utama dan lain` ("A-01-1, B-03-1"). **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.
- [ ] **Step 5: Commit** `git commit -m "Impor lokasi rak lewat kerangka, tanpa membuat barang"`

### Task 5: Daftar tunggu SKU + scan ditolak

**Files:**
- Modify: `src/db.js` (`CREATE TABLE IF NOT EXISTS sku_tunggu (perusahaan_id INTEGER, sku TEXT NOT NULL COLLATE NOCASE, data TEXT NOT NULL, pada TEXT NOT NULL, UNIQUE (sku, perusahaan_id))`)
- Modify: `src/layanan-stok.js` (hapus `daftarkanBarangDariOrder` dan pemanggilannya di `daftarStok`; `kebutuhanOrder` tidak pernah membuat barang — perlakukan `buat` sebagai `false`, SKU tak dikenal dilewati; barang `dihapus_pada` dianggap tak dikenal)
- Modify: `src/layanan-desty-produk.js` (`olahSku`: SKU baru — satuan, bundle, atau bundle yang isinya belum terdaftar — disimpan ke `sku_tunggu` dengan `data` JSON `{nama, harga, satuan, foto, bundle, isi:[{kode,nama,jumlah}]}`; tambah `hasil.menunggu`; barang yang sudah ada tetap `lengkapi`)
- Modify: `src/layanan-master-barang.js`, `src/rute-stok.js`, `src/layanan-scan.js`
- Test: `test/tunggu.test.js`

**Interfaces:**
- Produces: `skuBelumTerdaftar(db, orderId) -> string[]` (pakai `pecahSku`, perusahaan dari `perusahaan.milikPesanan`).
- Produces: `daftarTunggu(db, idP) -> [{ sku, sumber:'pesanan'|'desty'|'keduanya', jumlah_pesanan, ada_data_desty }]` = SKU dari `order_items` pesanan status `masuk` yang belum terdaftar ∪ `sku_tunggu` yang belum terdaftar.
- Produces: `ambilDariDesty(db, skus, idP, oleh) -> { dibuat:[sku], ditolak:[{sku, alasan}] }` — memakai `simpanBarang`; bundle membuat isinya dari `data.isi`; tanpa data Desty → ditolak "Tidak ada data Desty, daftarkan manual."
- Produces: rute `GET /stok/tunggu`, `POST /stok/tunggu/desty` `{skus}` (keduanya `khususAdmin`); `daftarStok` menambah `ringkas.menunggu` (jumlah).
- Produces: `scanTahap` untuk `tahap === 'ambil'`: sebelum `UPDATE`, bila `skuBelumTerdaftar` tidak kosong → `catatLog(..., 'sku_belum_terdaftar')` dan kembalikan `{ hasil: 'sku_belum_terdaftar', tahap, kode, sku: [...] }`. `public/js/hal-scan.js` menampilkan "SKU <daftar> belum didaftarkan Admin. Minta Admin memproses di Stok > SKU Menunggu."

- [ ] **Step 1: Tulis uji gagal**: `pesanan tidak membuat barang` (order dengan SKU "Baru 1", panggil `daftarStok` → tidak ada barang "Baru 1"; `daftarTunggu` memuat "Baru 1"); `scan ditolak` (stok tidak berubah, `ambil_pada` tetap NULL); `sku gabungan` ("Lama 1+Baru 1" → `sku` = ["Baru 1"]); `desty masuk tunggu` (panggil `olahSku` dengan SKU baru → tidak ada barang, `sku_tunggu` 1 baris); `ambil dari desty bundle` (bundle + 2 isi dibuat); `tanpa data desty ditolak`; `scan setelah didaftarkan berhasil`.
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** `npm test` → PASS (semua uji sebelumnya juga).
- [ ] **Step 5: Commit** `git commit -m "Daftar tunggu SKU dari Desty/pesanan, scan ditolak bila belum terdaftar"`

### Task 6: Soft delete, aksi massal, duplikasi

**Files:**
- Modify: `src/layanan-master-barang.js`, `src/rute-stok.js`, `src/layanan-stok.js` (`daftarStok` menyaring `dihapus_pada IS NULL`; `buatBarang` dan `POST /stok/barang/:id` menolak Kode Item / barcode kembar)
- Test: `test/massal.test.js`

**Interfaces:**
- Produces: `aksiMassal(db, ids, aksi, idP, oleh) -> { jumlah }`, `aksi ∈ 'aktifkan'|'nonaktifkan'|'hapus'`. Semua id harus milik `idP` (bila `idP` = 0: milik perusahaan mana saja yang ada) — satu saja asing/tidak ada → `throw` tanpa perubahan. `hapus` ditolak per barang bila stok ≠ 0, dipakai di `bundle_isi`, dipakai sebagai `kemasan_id`, atau dibutuhkan pesanan status `masuk`; seluruh aksi gagal dengan daftar alasannya. Satu baris `riwayat.catat` per aksi.
- Produces: `POST /stok/barang/massal` `{ids, aksi}` (`khususAdmin`), didaftarkan sebelum `POST /stok/barang/:id`.
- Produces: `periksaUnik(db, { kode, nama, barcode }, idP, kecualiId=0)` — kode, nama (bila terisi dan ≠ kode), barcode (bila terisi) tidak boleh sama dengan barang lain yang belum dihapus; dipakai `buatBarang`, ubah barang, dan `simpanBarang`.

- [ ] **Step 1: Tulis uji gagal**: `id asing ditolak`; `hapus stok tidak nol ditolak`; `hapus isi bundle ditolak`; `hapus lalu tidak tampil` (`daftarStok` tidak memuat); `duplikasi nama kembar ditolak`; `nonaktifkan massal` (2 barang → `aktif` 0, `riwayat` 1 baris).
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.
- [ ] **Step 5: Commit** `git commit -m "Aksi massal admin, hapus lunak, cek kembar saat duplikasi"`

### Task 7: Halaman Stok

**Files:**
- Modify: `public/js/hal-stok.js`, `public/js/stok-form.js`, `public/gaya.css`
- (tanpa uji otomatis; diperiksa di browser)

**Interfaces:**
- Consumes: `/impor/:jenis/{contoh,periksa,simpan}`, `/impor/foto/*`, `/stok/unduh`, `/stok/bundle/unduh`, `/stok/tunggu`, `/stok/tunggu/desty`, `/stok/barang/massal`, `/stok/barang/:id/mutasi`.

- [ ] **Step 1:** Ganti 5 tombol impor/ekspor dengan satu tombol **"Impor / Ekspor"** → `bukaDialog` berisi pilihan jenis (Barang, Bundle, Foto) dan aksi (Impor, Ekspor, Unduh contoh); Impor memakai alur pratinjau yang sama dengan `hal-impor.js` (ambil fungsi gambarnya menjadi fungsi bersama di `hal-impor.js`, jangan disalin). Foto tidak punya Ekspor.
- [ ] **Step 2:** Klik baris (selain tombol/centang/foto) → dialog detail barang (semua isian, foto, lokasi) + kartu stok dari `/stok/barang/:id/mutasi`. Hapus tombol "Riwayat".
- [ ] **Step 3:** Tombol aksi jadi ikon dengan `title` dan `aria-label`: Edit, Duplikasi, Hapus (Admin). "+ Masuk / − Keluar" tetap. Duplikasi membuka form barang baru berisi salinan isian dengan SKU, Kode Item, Barcode dikosongkan.
- [ ] **Step 4:** Admin: kolom centang + centang semua (halaman ini); bilah aksi "N dipilih: Aktifkan · Nonaktifkan · Hapus" dengan konfirmasi menyebut jumlah.
- [ ] **Step 5:** Penanda "N SKU menunggu" (Admin, bila `ringkas.menunggu > 0`) → dialog daftar tunggu: centang, "Ambil dari Desty", dan per baris "Daftarkan manual" (form barang baru dengan SKU terisi).
- [ ] **Step 6:** Paginasi 50 baris setelah saringan + pencarian; lebar kolom `width:auto`, tabel `width:100%`, teks panjang tidak memaksa lebar (CSS di `gaya.css`).
- [ ] **Step 7:** Jalankan `npm start`, periksa di browser sebagai Admin dan non-Admin: tombol Admin tidak tampil untuk non-Admin; impor barang dengan 1 baris salah → pratinjau, simpan, baris salah dilewati; paginasi; klik baris.
- [ ] **Step 8: Commit** `git commit -m "Halaman Stok: satu tombol Impor/Ekspor, detail klik baris, ikon, centang, paginasi"`

### Task 8: CHANGELOG + versi

- [ ] Tambah entri di `CHANGELOG.md` bagian "[Belum dirilis]" (ringkasan Task 1–7), naikkan `package.json` `version` ke `3.2.0`, `npm test` → PASS, commit `git commit -m "Catat perubahan Master Data Gudang (3.2.0)"`.
