# Fase 3: Penguncian Baris — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 15 pengguna yang menulis bersamaan di PostgreSQL tidak bisa merusak stok, HPP, saldo, status dokumen, atau nomor dokumen.

**Architecture:** Aturan "kunci induk" dari spec. Satu primitif `kunciBaris` di `src/db-pg.js` dipanggil di awal setiap alur
baca-lalu-tulis, di dalam `transaksi()`. Galat kunci (40P01/55P03) dan unik (23505) diterjemahkan di satu tempat. Nomor dokumen
diambil dengan satu `UPDATE … RETURNING` atomik. Peta kunci (Task 1) adalah daftar kerja Task 3–5.

**Tech Stack:** Node ≥22.13, Express 5, `pg` (pool 10), PostgreSQL 18, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-05-aplikasi-ke-postgres-design.md` (bagian "Penguncian (Fase 3)" dan "Tes").
Dasar: branch `fase3-kunci` dari `fase2-postgres` (579673c). Catatan bawaan Fase 2: `.superpowers/sdd/2026-12-06-fase2-postgres/progress.md`.

## Global Constraints
- Isolasi READ COMMITTED (bawaan) + `SELECT … FOR UPDATE`. **Tanpa SERIALIZABLE, tanpa ulang otomatis.**
- Urutan kunci lintas jenis: **dokumen → barang → kas_akun → nomor_dokumen**; beberapa baris sejenis dikunci dalam satu query
  berurut `id` naik (`WHERE id = ANY(?) ORDER BY id FOR UPDATE`).
- `lock_timeout` 30 detik; pool maksimal 10.
- 40P01 / 55P03 → HTTP 409, pesan persis: `Data sedang dipakai pengguna lain, silakan coba lagi.`
- 23505 pada alur "cek belum dipakai lalu insert" → pesan galat yang sama dengan pesan pengecekan sekarang.
- Di dalam `transaksi()` tidak boleh ada `await` ke luar database (fetch/Telegram, tulis/hapus file).
- Tulis massal (impor Excel, unggah pesanan, tarik Desty) tetap satu transaksi "semua atau tidak sama sekali".
- Logika bisnis tidak berubah; assertion tes lama tidak diubah. Pemeriksa await statis tetap hijau.
- Tes hanya ke `pantau_uji`. Jangan pernah ke `pantau_cadangan` atau `data/pantau-order.db`. Jangan baca `.env`.
- Commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. Kunci di luar transaksi tidak mengunci apa pun (autocommit melepasnya seketika). `kunciBaris` harus menolak dipanggil di luar
   `transaksi()`. Dites di Task 2 (`kunciBaris di luar transaksi ditolak`).
2. Kunci yang diambil sesudah membaca keadaan tidak berguna: pembacaan stok/status harus terjadi sesudah kunci. Dites lewat tes
   bersamaan Task 3–5: tiap tes menahan transaksi pertama sesudah ia memegang kunci.
3. Dua alur yang mengunci barang dan akun dalam urutan berlawanan bisa deadlock. Urutan wajib diperiksa reviewer terhadap peta
   kunci; deadlock yang tetap terjadi harus keluar sebagai 409, bukan 500. Dites di Task 2 (`deadlock jadi 409`).
4. Pengguna yang menunggu lebih dari 30 detik harus mendapat pesan 409 yang ramah, bukan 500. Dites di Task 2 (`lock_timeout jadi 409`).
5. Nomor dokumen tidak boleh dobel atau loncat walau dua dokumen dibuat bersamaan, dan pratinjau `contohNomor` tidak boleh
   memesan nomor. Dites di Task 2 (`dua nomor bersamaan berurutan`).

---

### Task 1: Peta kunci

**Files:** Create: `docs/superpowers/specs/2026-12-07-peta-kunci.md`

**Interfaces:**
- Produces: tabel dengan satu baris per fungsi yang menulis (setiap `INSERT/UPDATE/DELETE` di `src/`, kecuali
  `salin-ke-pg.js`). Kolom: `file:fungsi` | dipanggil dari (rute) | keadaan yang dibaca lalu dipakai | kunci (jenis + id yang
  dikunci, dalam urutan global) | sudah dalam `transaksi()`? | `await` ke luar DB di dalam transaksi? | tugas (3/4/5/6 atau
  "tidak perlu kunci: <alasan>").
- Bagian terpisah: (a) daftar pasangan "cek unik lalu insert": tabel, constraint UNIQUE-nya, pesan galat sekarang;
  (b) daftar `await` ke luar DB di dalam transaksi; (c) alur yang mengunci lebih dari satu jenis, dengan urutannya.

- [ ] **Step 1:** Telusuri semua penulisan (`grep -nE "INSERT INTO|UPDATE [a-z_]+ SET|DELETE FROM" src/*.js`, sekitar 330
  baris di 47 file) sampai ke pemanggilnya. Fungsi yang dipanggil di dalam transaksi pemanggil (mis. `stok.catatMutasi`) dicatat
  sekali beserta semua pemanggilnya.
- [ ] **Step 2:** Isi kolom "tugas" sesuai Task 3 (stok/HPP), Task 4 (saldo kas), Task 5 (status dokumen), Task 6 (unik,
  pengaturan, `await` keluar). Expected: tidak ada baris kosong.
- [ ] **Step 3:** Commit `Fase 3: peta kunci`.

### Task 2: Primitif kunci, terjemahan galat, nomor atomik, sisa Fase 2

**Files:** Modify `src/db-pg.js`, `src/rute.js` (penangan galat), `src/penomoran.js`, `src/layanan-desty.js`;
Test `test/kunci.test.js` (baru).

**Interfaces:**
- Produces (`src/db-pg.js`, juga diteruskan oleh `src/db.js`):
  - `async kunciBaris(db, tabel: string, ids: number|number[]): Promise<void>`: `SELECT id FROM <tabel> WHERE id = ANY(?)
    ORDER BY id FOR UPDATE`. `tabel` harus cocok `/^[a-z_]+$/`. Melempar `Error('kunciBaris harus di dalam transaksi')` bila
    tidak ada transaksi aktif. `ids` kosong → tidak melakukan apa-apa.
  - `PESAN_SIBUK = 'Data sedang dipakai pengguna lain, silakan coba lagi.'`
- `src/rute.js` penangan galat: `err.code` `40P01`/`55P03` → `409 { pesan: PESAN_SIBUK }`.
- `nomorBerikut` memakai satu pernyataan:
  `INSERT INTO nomor_dokumen (jenis, periode, terakhir) VALUES (?, ?, 1) ON CONFLICT (jenis, periode) DO UPDATE SET
  terakhir = nomor_dokumen.terakhir + 1 RETURNING terakhir`. Nilai kembalian dan format nomornya tetap sama.
- Sisa Fase 2:
  - `pool.on('error')` mencatat `console.error('Koneksi database:', e.message)`.
  - Pool `connectionTimeoutMillis: 30000`. Waktu habis → galat dengan `code = '55P03'` supaya keluar sebagai 409.
  - `titikSimpan`: bila `ROLLBACK TO` gagal, galat asli yang dilempar.
  - `tarik(db, null)` tidak meninggalkan `sedangJalan` menyala.
  - Desty: `hasil` ditulis sebelum `sedangJalan` dilepas, dan penulisan `hasil` yang gagal tetap melepas tanda itu.

- [ ] **Step 1: Tes gagal** di `test/kunci.test.js` (dua transaksi di dua koneksi, transaksi A ditahan dengan janji yang
  dilepas tes):
  - `kunciBaris di luar transaksi ditolak`: `assert.rejects(kunciBaris(db, 'barang', 1), /di dalam transaksi/)`.
  - `kunci menahan transaksi kedua`: A mengunci barang 1 lalu menunggu; B mencoba mengunci barang 1; B baru selesai sesudah A
    commit (catat urutan `['A selesai', 'B dapat']`).
  - `lock_timeout jadi 409`: B menjalankan `SET LOCAL lock_timeout = '200ms'` lalu mengunci baris yang dipegang A → galat
    `code === '55P03'`; galat itu lewat penangan galat Express (aplikasi uji `buatApp` seperti tes rute yang ada, atau penangan
    yang diekspor) → status 409, `pesan` = `PESAN_SIBUK`.
  - `deadlock jadi 409`: A kunci 1 lalu 2, B kunci 2 lalu 1 (sengaja salah urut) → tepat satu galat `code === '40P01'`, yang
    lain berhasil; penangan galat memetakan 40P01 → 409.
  - `dua nomor bersamaan berurutan`: `Promise.all` dua `transaksi` yang masing-masing `nomorBerikut(db, 'po', …,
    { dalamTransaksi: true })` → dua nomor berbeda, selisih 1. `contohNomor` dua kali tidak mengubah `nomor_dokumen`.
  - Tes sisa Fase 2: titik simpan dengan `ROLLBACK TO` gagal melempar galat asli; `tarik(db, null)` lalu `sibuk` = false;
    Desty dengan tulis `hasil` gagal tetap melepas tanda.
- [ ] **Step 2:** `node --env-file=.env --test test/kunci.test.js` → FAIL.
- [ ] **Step 3:** Implementasi.
- [ ] **Step 4:** Tes itu → PASS; `npm test` → semua PASS.
- [ ] **Step 5:** Commit `Fase 3: kunciBaris, galat sibuk 409, nomor dokumen atomik`.

### Task 3: Kunci stok dan HPP

**Files:** Sesuai baris "tugas 3" di peta kunci. Paling tidak: `src/layanan-stok.js` (`stokMasuk`, `stokKeluar`, `stokOpname`,
`ubahBarang`, `sinkronStokOrder`), `src/layanan-pos.js`, `src/layanan-opname.js`, `src/layanan-terima.js`,
`src/layanan-transfer.js`, `src/layanan-retur-beli.js`, `src/layanan-rijek.js`, `src/layanan-order.js`/`layanan-scan.js`.
Test: `test/bersamaan-stok.test.js` (baru).

**Interfaces:**
- Consumes: `kunciBaris(db, 'barang', ids)`.
- Aturan: setiap alur memanggil `kunciBaris(db, 'barang', <semua id barang yang akan dibaca stok/modalnya>)` **sebelum**
  membaca `ambilBarang`/stok/modal. Bundle dikunci lewat barang isinya. Alur yang belum di dalam `transaksi()` dibungkus.

- [ ] **Step 1: Tes gagal** (`Promise.all`, dua koneksi):
  - `dua penjualan kasir atas stok terakhir`: barang stok 1, dua penjualan POS @1 → stok akhir sama dengan bila dijalankan
    berurutan menurut aturan sekarang. Bila POS menolak stok kurang, tepat satu yang berhasil; bila mengizinkan, stok −1 dan
    dua mutasi tercatat.
  - `dua stok keluar manual atas stok terakhir`: stok 5, dua `stokKeluar` @3 → satu berhasil, satu galat `Stok … hanya 2`.
  - `dua perubahan HPP bersamaan`: dua `stokMasuk` dengan harga → `barang.modal` akhir = hasil bila dijalankan berurutan
    (`rataRata` dua kali).
- [ ] **Step 2:** Jalankan → FAIL (atau hasil salah).
- [ ] **Step 3:** Pasang kunci di semua alur "tugas 3" di peta.
- [ ] **Step 4:** Tes itu → PASS; `npm test` → PASS.
- [ ] **Step 5:** Commit `Fase 3: kunci barang untuk stok dan HPP`.

### Task 4: Kunci saldo kas

**Files:** Sesuai baris "tugas 4" di peta (mis. `src/layanan-kas.js`, `layanan-pengeluaran.js`, `layanan-pencairan-kas.js`,
`layanan-pelunasan.js`, `layanan-tagihan.js`, `layanan-rekon.js`). Test: `test/bersamaan-kas.test.js` (baru).

- [ ] **Step 1: Tes gagal:**
  - `dua pengeluaran kas atas akun yang sama`: saldo akhir = saldo awal − keduanya.
  - Satu tes per alur di peta yang membaca saldo lalu memutuskan (mis. menolak saldo kurang atau mengubah saldo awal hanya bila
    belum ada mutasi): dua permintaan bersamaan menghasilkan keadaan yang sama dengan bila dijalankan berurutan.
- [ ] **Step 2:** Jalankan → FAIL (atau hasil salah). Bila peta menyatakan tidak ada alur kas yang membaca-lalu-memutuskan,
  tes pertama tetap ditulis dan boleh langsung lulus; catat itu di laporan.
- [ ] **Step 3:** `kunciBaris(db, 'kas_akun', ids)` sesudah kunci dokumen/barang, sebelum membaca saldo.
- [ ] **Step 4:** PASS; `npm test` → PASS.
- [ ] **Step 5:** Commit `Fase 3: kunci akun kas`.

### Task 5: Kunci status dokumen

**Files:** Sesuai baris "tugas 5" di peta (pengajuan, PO, penerimaan, faktur, tagihan, retur, transfer, opname, rijek, pesanan,
POS). Test: `test/bersamaan-dokumen.test.js` (baru).

- [ ] **Step 1: Tes gagal:**
  - `dua penerimaan atas PO yang sama`: hanya satu yang diterima; yang lain mendapat galat status yang sama dengan sekarang.
  - `dua pembatalan dokumen yang sama`: mutasi pembalik (stok/kas) hanya tercatat sekali.
- [ ] **Step 2:** Jalankan → FAIL.
- [ ] **Step 3:** Di setiap alur, kunci baris dokumen (`kunciBaris(db, '<tabel dokumen>', id)`) sebagai kunci pertama,
  sebelum membaca `status`.
- [ ] **Step 4:** PASS; `npm test` → PASS.
- [ ] **Step 5:** Commit `Fase 3: kunci status dokumen`.

### Task 6: Kode unik, pengaturan, dan `await` keluar dari transaksi

**Files:** Sesuai bagian (a) dan (b) peta dan baris "tugas 6". Test: `test/bersamaan-unik.test.js` (baru).

**Interfaces:**
- Produces: tabel `constraint → pesan` di `src/db-pg.js`: `PESAN_UNIK = { '<nama constraint>': '<pesan sekarang>' , … }`.
  Penangan galat di `src/rute.js` memetakan `23505` dengan `err.constraint` yang ada di tabel → `400 { pesan }`. Constraint yang
  tidak ada di tabel tetap 500.

- [ ] **Step 1: Tes gagal:**
  - `dua pengguna username sama bersamaan`: `Promise.all` dua `buatPengguna` 'Budi'/'budi' → satu berhasil, satu galat
    `/sudah dipakai/` (bukan galat 23505 mentah).
  - Satu tes yang sama untuk setiap pasangan lain di bagian (a) peta.
  - `tidak ada await keluar di dalam transaksi`: pemeriksa statis baru di `test/await-lengkap.test.js` menandai `fetch(`,
    `kirim…Telegram`, dan `fs.` (tulis/hapus) yang berada di dalam blok `transaksi(`/`titikSimpan(`.
- [ ] **Step 2:** Jalankan → FAIL.
- [ ] **Step 3:** Isi `PESAN_UNIK`. Pengaturan JSON yang dibaca lalu ditulis (mis. `nomor_aturan`) dikunci di baris
  `pengaturan`. Setiap `await` ke luar dipindah ke sebelum (siapkan data) atau sesudah (kirim/tulis file) transaksi. Urutan
  hasil yang tampak ke pengguna tidak berubah.
- [ ] **Step 4:** PASS; `npm test` → PASS.
- [ ] **Step 5:** Commit `Fase 3: pesan unik, kunci pengaturan, I/O di luar transaksi`.

### Task 7: Ukur lama tulis massal

**Files:** Create `alat/ukur-massal.js` (tidak dijalankan tes).

- [ ] **Step 1:** Skrip membuat database `pantau_ukur` lewat `alat/siapkan-db-uji.js pantau_ukur`, mengisi data sebesar
  produksi (7.831 pesanan, 2.543 barang, isi rata-rata seperti produksi), lalu mengukur tiga hal: (1) impor Excel 1.000 baris,
  (2) unggah pesanan 500 baris, (3) satu putaran sinkron Desty dengan respons tiruan 200 pesanan. Cetak lama transaksi
  masing-masing dalam detik. Hapus `pantau_ukur` di akhir.
- [ ] **Step 2:** Jalankan. Expected: tiga angka. Bila ada yang lebih dari 5 detik, **berhenti dan laporkan ke pemilik**
  (spec: "dibawa kembali ke pemilik sebelum lanjut").
- [ ] **Step 3:** Commit `Fase 3: alat ukur tulis massal` dan tulis tiga angkanya di pesan commit.
