# Halaman Laporan — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Satu halaman `#/laporan` dengan empat laporan (Pembelian PO, Penjualan Kasir, Stok Masuk & Keluar, Penjualan Marketplace), ekspor Excel, PDF, dan gambar.

**Architecture:** Modul `src/layanan-laporan.js` menghasilkan satu bentuk data untuk keempat laporan; rute JSON dan Excel memakai fungsi yang sama; satu halaman umum `public/js/hal-laporan.js` menggambar ringkasan, rekap, dan rincian, lalu PDF/gambar lewat `cetakDokumen` / `kirimGambarDokumen`.

**Tech Stack:** Node ≥ 22.13, `node:sqlite`, Express 5, SheetJS `xlsx`, vanilla JS, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-halaman-laporan-design.md`

## Global Constraints

- Tanggal: PO `po.tanggal` (non-draf); Kasir `substr(pos_jual.waktu,1,10)`; Stok `substr(mutasi_stok.pada,1,10)`; Marketplace `substr(COALESCE(NULLIF(orders.waktu_pesanan,''), orders.dibuat),1,10)`. Batas `dari`/`sampai` ikut (inklusif), lewat `syaratTanggal`.
- Lingkup perusahaan: PO `po.perusahaan_id`; Stok `barang.perusahaan_id`; Kasir & Marketplace `syaratLingkup(lingkup, 'j.' | 'o.')`.
- HPP / laba hanya bila `denganHpp` (= `bolehModal(req)`), di JSON maupun Excel.
- Marketplace: batal = `mp_batal = 1 OR status = 'batal'`; belum dibayar = `mp_belum_bayar = 1` (dan bukan batal); nilai bersih = jumlah `total` selain keduanya.
- Ringkasan dari SEMUA baris periode; `baris` maks 500 di JSON (`terpotong: true` bila lebih), Excel maks 20.000.
- Izin menu: `laporan`; tab: PO `purchase-order`, Kasir `kasir-laporan`, Stok `mutasi`, Marketplace `pesanan`.
- Tanpa dependensi baru. Teks Indonesia.

## Review Focus

1. Pesanan dengan `waktu_pesanan` kosong → tetap masuk periode menurut `dibuat`. Uji: Task 1 `marketplace tanpa waktu pesanan`.
2. Perusahaan lain tidak ikut saat satu perusahaan dibuka. Uji: Task 1 `lingkup perusahaan`.
3. Rentang tanggal: hari pertama dan terakhir ikut. Uji: Task 1 `batas periode`.
4. Format `waktu_pesanan` di data asli (bukan `YYYY-MM-DD…`) → salah periode. Diperiksa di Task 3 langkah 1 (baca-saja).
5. Akun tanpa izin HPP mengunduh Excel → tidak ada kolom / angka HPP. Uji: Task 2 `excel tanpa hpp`.

---

### Task 1: Modul laporan — `src/layanan-laporan.js`, `test/laporan.test.js`

**Interfaces:**
- Produces: `JENIS = { po: { judul: 'Pembelian PO', izin: 'purchase-order' }, kasir: { judul: 'Penjualan Kasir', izin: 'kasir-laporan' }, stok: { judul: 'Stok Masuk & Keluar', izin: 'mutasi' }, marketplace: { judul: 'Penjualan Marketplace', izin: 'pesanan' } }`.
- Produces: `laporan(db, jenis, { dari, sampai, perusahaan = 0, denganHpp = false, batas = 500 }) -> { jenis, judul, periode:{dari,sampai}, dicetak, ringkasan:[{label,nilai,format}], rekap?:{judul,kolom:[{judul,format}],baris:[[...]]}, kolom:[{kunci,judul,format}], baris:[{...}], total_baris, terpotong }`. `format ∈ 'angka'|'rupiah'|'teks'`. Jenis tak dikenal → `Error('Jenis laporan tidak dikenal.')`. Tanggal wajib (`dari`, `sampai` sah) → else `Error('Pilih periode laporan.')`.
- Produces: `NAMA_MUTASI` (dipindah dari `public/js/hal-stok.js`; halaman itu tetap memakai salinannya sendiri) untuk kolom "Jenis" dan rekap Stok.

- [ ] **Step 1: Uji gagal** (pakai `test/bantu.js`, `test/bantu-po.js`, `master.simpanBarang`, `stok.stokMasukBanyak/KeluarBanyak`, insert langsung `orders`/`order_items`, `pos_jual` lewat INSERT minimal):
  `po ringkasan` (2 PO terbit + 1 draf → `PO terbit` 2, nilai dipesan = jumlah `total_nilai`, satu PO datang sebagian → `masih menunggu` 2);
  `kasir batal tidak dihitung` (2 jual, 1 batal → transaksi 1, total = jual sah; `hpp` hanya bila `denganHpp`);
  `stok per jenis` (stok masuk 10, keluar 3 → rekap `Stok masuk` +10, `Keluar manual` −3, ringkasan perubahan bersih 7);
  `marketplace batal dan belum bayar` (4 pesanan: biasa 100, `mp_batal` 50, `status='batal'` 30, `mp_belum_bayar` 20 → pesanan 4, nilai bersih 100, batal 2, belum dibayar 1; rekap per toko);
  `marketplace tanpa waktu pesanan`; `lingkup perusahaan`; `batas periode` (`dari=sampai=2026-12-04` memuat data 2026-12-04 00:00 dan 23:59);
  `ringkasan semua baris` (`batas: 2`, 3 baris → `baris.length` 2, `total_baris` 3, `terpotong` true, ringkasan tetap dari 3).
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implementasi (satu fungsi per jenis; ringkasan lewat SQL agregat terpisah dari rincian yang dibatasi). **Step 4:** PASS.
- [ ] **Step 5: Commit** `git commit -m "Modul laporan: PO, kasir, stok, marketplace"`

### Task 2: Rute, Excel, izin — `src/rute-laporan.js` (baru), `src/rute.js`, `src/db.js`, `src/riwayat.js`?, `test/laporan.test.js`

**Interfaces:**
- Consumes: `laporan`, `JENIS` (Task 1).
- Produces: `bukuExcel(lap) -> Buffer` di `src/layanan-laporan.js`: lembar "Ringkasan" (judul, periode, dicetak, ringkasan, rekap) dan "Rincian" (kolom judul + semua baris).
- Produces: `GET /laporan` → `[{ kunci, judul }]` tab yang boleh dibuka akun; `GET /laporan/:jenis?dari&sampai` → JSON; `GET /laporan/:jenis/excel?dari&sampai` → berkas `Laporan-<jenis>-<dari>_<sampai>.xlsx` (`batas: 20000`). Izin: `butuh('laporan')` + izin `JENIS[jenis].izin` (bukan → 403). `perusahaan: req.lingkup`, `denganHpp: bolehModal(req)`.
- Produces: migrasi sekali (penanda pengaturan `migrasi_izin_laporan`, pola `migrasi_izin_stok_gerak`): peran yang punya salah satu izin tab mendapat `laporan`.

- [ ] **Step 1: Uji gagal:** `excel dua lembar` (`XLSX.read(bukuExcel(lap)).SheetNames` = `['Ringkasan','Rincian']`, baris rincian = `total_baris` + 1 judul); `excel tanpa hpp` (laporan kasir `denganHpp:false` → tidak ada sel berisi "HPP" di kedua lembar).
- [ ] **Step 2:** FAIL. **Step 3:** implementasi + pasang rute di `src/rute.js` (pola `pasangRuteImpor`). **Step 4:** PASS. **Commit** `git commit -m "Rute laporan, ekspor Excel, izin menu Laporan"`

### Task 3: Halaman — `public/js/hal-laporan.js` (baru), `public/js/menu.js`, `public/index.html`

- [ ] **Step 1 (baca-saja):** periksa format `waktu_pesanan` di salinan data asli: `node -e` membuka `data/pantau-order.db` dengan `new DatabaseSync(p, { readOnly: true })`, `SELECT waktu_pesanan FROM orders WHERE waktu_pesanan <> '' LIMIT 5` dan hitung yang tidak cocok `^\d{4}-\d{2}-\d{2}`. Tidak cocok → tambahkan perapian di Task 1 dengan uji, dan catat ruling.
- [ ] **Step 2:** Menu tingkat atas `{ judul: 'Laporan', ikon: 'keuangan', href: '#/laporan' }` di bawah Keuangan.
- [ ] **Step 3:** `HAL.laporan`: tab dari `GET /laporan`; periode Hari ini / Minggu ini (Senin–Minggu) / Bulan ini (tgl 1 – hari ini) / rentang; ringkasan `.kisi .angka`; rekap + rincian tabel (`.bungkus-tabel`), catatan "Menampilkan 500 dari N baris — Excel memuat semua" bila `terpotong`; tombol **Excel** (`<a href=/api/laporan/:jenis/excel?…>`), **PDF** (`cetakDokumen`), **Gambar** (`kirimGambarDokumen`, nama `Laporan-<jenis>-<dari>_<sampai>.png`). PDF/gambar = judul, perusahaan (kop), periode, dicetak, ringkasan, rekap, rincian.
- [ ] **Step 4: Browser** (data uji): tiap tab di 3 periode; Excel terunduh dan berisi dua lembar; PDF dan gambar memuat ringkasan; akun karyawan (izin `stok`, `mutasi`) hanya melihat tab Stok; HP 375 px rapi. `npm test` → PASS. **Commit** `git commit -m "Halaman Laporan dengan ekspor Excel, PDF, gambar"`

### Task 4: CHANGELOG
- [ ] Entri "Halaman Laporan" di `CHANGELOG.md`, `npm test` → PASS, commit.
