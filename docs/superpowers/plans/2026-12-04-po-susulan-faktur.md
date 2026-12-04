# Fitur PO: Susulan, Aturan Selesai, Faktur Gabungan, Gambar WA — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PO susulan yang menempel ke PO induk, PO hanya otomatis selesai bila datang pas, catatan per barang dan barcode di faktur, faktur gabungan induk + susulan, dan gambar faktur yang bisa dibagikan ke WhatsApp.

**Architecture:** Server: dua kolom tambahan (`po.induk_id`, `po_item.catatan`), aturan baru di `segarkanStatus`, validasi susulan di `simpanDraf`, fungsi `gabungan` di `src/layanan-po.js`. Browser: `cetakDokumen` dipecah menjadi `htmlDokumen` (HTML faktur lengkap) yang dipakai untuk jendela cetak dan untuk gambar PNG (`gambarDokumen`, SVG foreignObject → canvas), lalu tombol PO memakai keduanya.

**Tech Stack:** Node ≥ 22.13, `node:sqlite`, Express 5, vanilla JS, uji `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-04-po-susulan-faktur-design.md`

## Global Constraints

- Database hanya `tambahKolom` (tanpa DROP / rename). PO lama tidak dimigrasi.
- Susulan: pemasok dan PPN (`ppn_persen`, `harga_termasuk_ppn`) mengikuti induk; induk harus PO biasa (`induk_id` kosong), status `dipesan` / `sebagian` / `selesai`, perusahaan sama.
- Selesai otomatis hanya bila setiap barang `diterima === jumlah` dan tidak ada barang di luar PO.
- Alasan tutup manual: **"Periode PO expired"** atau **"PO selesai"** + catatan opsional, disimpan "<alasan>: <catatan>" (atau alasan saja).
- Catatan per barang + catatan PO tampil di Cetak PO, tiga PDF penerimaan, dan faktur gabungan. Pilihan "Tampilkan barcode" (default mati) dan tombol **"Kirim gambar (WA)"** hanya di Cetak PO dan faktur gabungan.
- Nama gambar: `PO-<nomor>.png` dan `Faktur-gabungan-<nomor>.png`, `/` pada nomor diganti `-`.
- Tanpa dependensi baru. Teks layar berbahasa Indonesia.

## Review Focus

1. Susulan dibuat lewat API dengan `induk_id` milik susulan lain / PO draf / pemasok lain → ditolak. Uji: Task 2 `susulan tidak sah ditolak`.
2. Draf susulan disimpan ulang (lanjutkan draf) → `induk_id` tetap, pemasok tetap terkunci. Uji: Task 2 `simpan ulang draf susulan`.
3. PO dengan barang di luar PO tetapi semua barang PO pas → tidak selesai otomatis. Uji: Task 1 `luar po tidak selesai`.
4. Logo perusahaan tidak ada / gagal dimuat → gambar tetap jadi tanpa logo. Diperiksa di Task 5 langkah browser.
5. Browser tanpa `navigator.canShare` (PC) → gambar terunduh, ada pesan. Diperiksa di Task 5 langkah browser.

---

### Task 1: Aturan selesai dan alasan tutup

**Files:** Modify `src/layanan-po.js` (`segarkanStatus` baris 182–191, `tutup` 195–201); Create `test/po.test.js`

**Interfaces:**
- Produces: `test/po.test.js` helper `buatPo(db, idP, items, { induk_id } = {}) -> idPo` (pemasok "CV Uji", `simpanDraf` + `pesan`) dan `terimaBarang(db, idPo, items)` (dokumen Barang Masuk lewat `layanan-terima.simpanDraf` + `posting`).
- Produces: `tutup(db, id, { alasan, catatan }, oleh)` — `alasan ∈ ['Periode PO expired', 'PO selesai']`, selain itu error "Pilih alasan menutup PO.". Rute `POST /po/:id/tutup` meneruskan `req.body` (`{ alasan, catatan }`).

- [ ] **Step 1: Uji gagal:** `pas selesai` (pesan 10, terima 10 → `selesai`); `lebih tidak selesai` (pesan 10, terima 12 → `sebagian`); `kurang tidak selesai` (terima 7 → `sebagian`); `luar po tidak selesai` (pesan A 10, terima A 10 + B 2 → `sebagian`); `tutup dengan alasan` (`tutup(db,id,{alasan:'PO selesai',catatan:'sisa tidak dikirim'})` → `alasan_tutup === 'PO selesai: sisa tidak dikirim'`, status `selesai`); `alasan bebas ditolak` (`{alasan:'lain'}` → throws /Pilih alasan/).
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implementasi (pakai `luarPo(db, id).length`). **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `git commit -m "PO selesai otomatis hanya bila datang pas; alasan tutup pilihan"`

### Task 2: Data susulan dan catatan per barang

**Files:** Modify `src/db.js` (`tambahKolom(db,'po','induk_id','INTEGER')`, `tambahKolom(db,'po_item','catatan','TEXT')`), `src/layanan-po.js` (`simpanDraf`, `barisItem`, `detail`, `daftar`), `src/rute-pembelian.js`; Test `test/po.test.js`

**Interfaces:**
- Produces: `simpanDraf(db, id, isian, oleh)` menerima `isian.induk_id`; untuk susulan `pemasok_id`, `ppn_persen`, `harga_termasuk_ppn` diambil dari induk (isian diabaikan). Draf yang dilanjutkan mempertahankan `induk_id` lamanya. Item menyimpan `catatan` (dari `rapikanBarang`, maks 120).
- Produces: `barisItem` mengembalikan juga `catatan`, `barcode`. `detail(db,id)` menambah `induk: { id, nomor } | null` dan `susulan: [{ id, nomor, status, nama_status }]` (urut id). `daftar` menambah `induk_nomor`, `jumlah_terima` (dokumen Barang Masuk terposting), `terima_terakhir` (tanggal terakhir).
- Produces: `gabungan(db, id) -> { po: Detail[], total: { pcs, diterima, sisa, lebih, nilai, nilai_diterima } }` — `po[0]` induk lalu susulan non-draf/non-batal; `nilai` = Σ `total_nilai`, `nilai_diterima` = Σ `nilai_diterima`. Bila `id` adalah susulan → pakai induknya. Rute `GET /po/:id/gabungan` (izin sama dengan `GET /po/:id`).

- [ ] **Step 1: Uji gagal:** `susulan ikut pemasok dan ppn induk` (induk PPN 11 pemasok X; simpan susulan dengan pemasok Y + PPN 0 → tersimpan pemasok X, PPN 11, `induk_id` = induk); `susulan tidak sah ditolak` (induk = susulan → /susulan tidak bisa/; induk draf → throws; induk batal → throws); `simpan ulang draf susulan` (simpan lagi tanpa `induk_id` → `induk_id` tetap); `catatan per barang` (item catatan "warna sesuai contoh" → `detail().items[0].catatan`); `detail menampilkan susulan` (`detail(induk).susulan.length === 1`, `detail(susulan).induk.id === induk`); `gabungan menjumlah` (induk 10×1000, susulan 5×2000 → `total.pcs === 15`, `total.nilai === 20000`); `daftar penerimaan` (2 Barang Masuk → `jumlah_terima === 2`).
- [ ] **Step 2:** FAIL. **Step 3:** implementasi. **Step 4:** PASS.
- [ ] **Step 5: Commit** `git commit -m "PO susulan dan catatan per barang (data dan API)"`

### Task 3: Faktur sebagai HTML, gambar PNG, dan bagikan

**Files:** Modify `public/js/gudang-bersama.js` (`cetakDokumen` baris 36–59)

**Interfaces:**
- Produces: `htmlDokumen(judul, isiHtml, idPerusahaan, { logo } = {}) -> string` — dokumen HTML lengkap yang sama persis dengan isi jendela cetak sekarang; `logo` = data URL pengganti alamat logo (untuk gambar). `cetakDokumen` memakainya (perilaku cetak tidak berubah).
- Produces: `async kirimGambarDokumen(judul, isiHtml, idPerusahaan, namaFile) -> 'dibagikan'|'diunduh'` — logo diambil (`fetch` → data URL; gagal → tanpa logo), HTML dimasukkan ke SVG `foreignObject` lebar 900 px, digambar ke canvas skala 2, `toBlob('image/png')`; bila `navigator.canShare && navigator.canShare({ files: [file] })` → `navigator.share({ files: [file], title: judul })`; selain itu unduh dan `alert('Gambar terunduh. Lampirkan di WhatsApp Web.')`. Tinggi gambar = tinggi isi (ukur dulu di iframe tersembunyi).

- [ ] **Step 1:** Implementasi. **Step 2: Browser:** dari konsol, `kirimGambarDokumen('Uji', '<p>Halo</p>', 1, 'uji.png')` di PC → berkas terunduh, gambar berisi kop + "Halo". Perusahaan tanpa logo → tetap jadi.
- [ ] **Step 3:** `npm test` → PASS. **Commit** `git commit -m "Faktur: HTML bersama untuk cetak dan gambar PNG yang bisa dibagikan"`

### Task 4: Layar PO — susulan, tutup, daftar, catatan

**Files:** Modify `public/js/hal-po.js`, `public/js/hal-terima.js`

**Interfaces:** Consumes rute dan field dari Task 1–2.

- [ ] **Step 1:** Form PO: `pasangIsianBarang` dengan `catatan: true`. `tampilForm(dok, aju, induk)` — bila `induk` (atau `dok.induk_id`): judul "PO susulan dari <nomor>", pemasok terkunci (select `disabled` + nilai induk), PPN dan centang termasuk PPN terkunci, termin dan tanggal kirim boleh diubah; kirim `induk_id`.
- [ ] **Step 2:** Detail PO: "Susulan dari <nomor induk>" (tautan) atau daftar susulan; tombol **"Buat PO susulan"** bila `!p.induk` dan status `dipesan|sebagian|selesai`; tombol tutup "Tutup PO" membuka dialog dengan pilihan alasan (radio "Periode PO expired" / "PO selesai") + catatan, menggantikan `prompt`.
- [ ] **Step 3:** Daftar PO: kolom **Penerimaan** (`2× · 03/12/2026`, atau `-`) dan lencana "Susulan" di nomor.
- [ ] **Step 4:** Barang Masuk: setelah PO dipilih, kotak ringkasan isi PO (barang, dipesan, sudah datang, sisa) dari `GET /po/:id` (hanya bila akun boleh membuka PO; selain itu dari `items` PO terbuka: barang + sisa).
- [ ] **Step 5: Browser:** buat PO induk, terbitkan, buat susulan (pemasok terkunci), terbitkan; daftar menampilkan lencana; Barang Masuk induk menampilkan ringkasan; terima lebih → PO tetap "Datang sebagian"; tutup dengan "PO selesai" → alasan tampil.
- [ ] **Step 6:** `npm test` → PASS. **Commit** `git commit -m "Layar PO: susulan, tutup dengan alasan, kolom penerimaan, ringkasan di Barang Masuk"`

### Task 5: Faktur PO, faktur gabungan, kirim gambar

**Files:** Modify `public/js/hal-po.js` (tombol cetak baris ~150–165), `public/js/po-pantau.js` (`tabelPenerimaanPo`, `cetakPenerimaanPo`)

**Interfaces:** Consumes `htmlDokumen`, `kirimGambarDokumen` (Task 3), `GET /po/:id/gabungan` (Task 2).

- [ ] **Step 1:** Tabel barang Cetak PO dan `tabelPenerimaanPo` mendapat kolom **Catatan** (hanya bila ada item bercatatan) dan catatan PO di bawah tabel ("Catatan: …").
- [ ] **Step 2:** Centang **"Tampilkan barcode di faktur"** (default mati) di detail PO; bila dicentang kolom Barcode ikut di Cetak PO dan faktur gabungan.
- [ ] **Step 3:** Tombol **"Kirim gambar (WA)"** di samping Cetak PO → `kirimGambarDokumen(..., 'PO-<nomor>.png')` dengan isi yang sama.
- [ ] **Step 4:** Tombol **"Faktur gabungan"** + **"Kirim gambar gabungan (WA)"** di detail induk yang punya susulan (dan di susulan, memakai induknya): satu bagian per PO (nomor, tanggal, status; tabel barang dipesan/datang/sisa/lebih/catatan, barang di luar PO), lalu tabel total (pcs, datang, sisa, lebih, nilai dipesan, nilai datang).
- [ ] **Step 5: Browser:** cetak PO dengan catatan + barcode; faktur gabungan induk + susulan, totalnya cocok dengan jumlah tiap PO; kirim gambar di PC → `PO-PO-2026-12-0001.png` terunduh, isinya sama dengan cetakan; perusahaan dengan logo → logo ada di gambar.
- [ ] **Step 6:** `npm test` → PASS. **Commit** `git commit -m "Faktur PO dan faktur gabungan: catatan, barcode, kirim gambar WA"`

### Task 6: CHANGELOG

- [ ] Tambah entri Bagian 2a dan 2b di `CHANGELOG.md` (bagian 3.2.0), `npm test` → PASS, commit `git commit -m "CHANGELOG: pencarian keyboard dan fitur PO"`.
