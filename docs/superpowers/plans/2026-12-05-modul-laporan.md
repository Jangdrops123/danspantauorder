# Modul Laporan (17 laporan, 4 sub-menu) — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Memperluas halaman Laporan (branch `fitur/laporan`) menjadi 17 laporan dalam 4 kelompok: Inventaris, Pembelian, Penjualan Marketplace, Penjualan Offline.

**Architecture:** Tiap laporan = satu fungsi di `src/layanan-laporan.js` yang mengembalikan bentuk seragam yang sudah ada (`ringkasan`, `rekap?`, `kolom`, `baris`, `total_baris`); `JENIS` mendapat `kelompok` dan `snapshot`. Rute, Excel, PDF, gambar, dan halaman memakai ulang yang ada; halaman menerima `?kelompok=`.

**Tech Stack:** Node ≥ 22.13, `node:sqlite`, Express 5, SheetJS, vanilla JS, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-modul-laporan-design.md` (+ `2026-12-05-halaman-laporan-design.md` untuk aturan yang tetap)

## Global Constraints

- Kelompok & kunci: `inventaris` = `posisi-stok`, `stok-menipis`, `mutasi`, `opname`; `pembelian` = `beli-barang`, `beli-pemasok`, `beli-perusahaan`, `po`; `marketplace` = `mp-barang`, `marketplace`, `mp-perusahaan`, `mp-batal`, `mp-retur`; `offline` = `pos-barang`, `pos-pelanggan`, `kasir`, `pos-kategori`. Kunci lama `stok` = alias `mutasi`.
- Izin: `posisi-stok`, `stok-menipis` → `stok`; `mutasi` → `mutasi`; `opname` → `opname`; pembelian → `purchase-order`; `mp-retur` → `retur`; marketplace lain → `pesanan`; offline → `kasir-laporan`.
- Snapshot (`posisi-stok`, `stok-menipis`): periode diabaikan, `periode = { dari: hari ini, sampai: hari ini }`, judul cetak "per <tanggal>".
- Marketplace bersih = bukan `(mp_batal = 1 OR status = 'batal')` dan bukan `mp_belum_bayar = 1` (sudah ada). Batal & Gagal: jenis "Paket sisa (gagal kirim)" bila `batal_gudang_pada` terisi, selain itu "Dibatalkan marketplace"; hanya status `batal`. Retur: status `retur`, periode `substr(retur_sejak,1,10)`.
- Opname: hanya `status = 'selesai'`; `hitung IS NULL` = tanpa selisih; tanpa nilai rupiah.
- Pembelian per barang/pemasok/perusahaan: PO non-draf non-batal menurut `po.tanggal`; nilai = `po_item.harga × jumlah` (label "Nilai barang", sebelum PPN tambahan); datang = semua penerimaan terposting (kapan pun).
- Pelanggan: kunci kelompok `lower(trim(pelanggan))` dengan spasi ganda dirapikan; kosong → "Tanpa nama"; nama tampil = nama pertama yang muncul.
- HPP hanya bila `denganHpp`. Ringkasan dari semua data; rincian ≤ `batas`.

## Review Focus

1. SKU gabungan "A+B" di Marketplace per Barang → satu baris "A+B", tidak dipecah. Uji: Task 3 `mp barang sku gabungan`.
2. Pelanggan " Budi " dan "budi" → satu baris. Uji: Task 4 `pelanggan dikelompokkan`.
3. Opname berstatus hitung / batal tidak ikut. Uji: Task 1 `opname hanya selesai`.
4. Akun dengan izin `retur` saja → hanya tab Retur di kelompok Marketplace. Uji: Task 5 `tab per kelompok mengikuti izin`.
5. Tautan / Excel lama dengan kunci `stok` tetap jalan. Uji: Task 1 `alias stok`.

---

### Task 1: Inventaris — `src/layanan-laporan.js`, `test/laporan-inventaris.test.js`
**Interfaces:** Produces `JENIS[k] = { judul, izin, kelompok, snapshot? }`; `KELOMPOK = { inventaris: 'Inventaris', pembelian: 'Pembelian', marketplace: 'Penjualan Marketplace', offline: 'Penjualan Offline' }`; `laporan(db, 'stok', …)` = `laporan(db, 'mutasi', …)` (judul "Kartu Stok & Mutasi").
- [ ] Uji gagal: `posisi stok` (2 barang stok 5 & 0 + 1 dihapus → baris 2, total pcs 5, nilai hanya bila `denganHpp`, kolom Rak); `snapshot tanpa periode` (`laporan(db,'posisi-stok',{})` tidak melempar); `stok menipis` (min 5 stok 2 → kurang 3; min 0 tidak ikut); `opname hanya selesai` (dok selesai selisih +2/−1, dok hitung diabaikan → selisih + 2, − 1); `alias stok`.
- [ ] FAIL → implementasi → PASS → commit "Laporan inventaris".

### Task 2: Pembelian — `src/layanan-laporan.js`, `test/laporan-pembelian.test.js`
- [ ] Uji gagal: `beli per barang` (2 PO: A 10×1000 + A 5×1000, B 2×500 → A 15 pcs Rp15.000, datang dari penerimaan); `beli per pemasok`; `beli per perusahaan` (2 perusahaan); `po kolom penerimaan` (`baris[0].penerimaan` = "2× · 2026-12-04").
- [ ] FAIL → implementasi → PASS → commit "Laporan pembelian".

### Task 3: Marketplace — `src/layanan-laporan.js`, `test/laporan-marketplace.test.js`
- [ ] Uji gagal: `mp barang sku gabungan` (item "A+B" ×2 harga 100 → satu baris "A+B" pcs 2 omzet 200; pesanan batal tidak ikut); `mp per perusahaan`; `mp batal jenis` (`status='batal'` + `batal_gudang_pada` → "Paket sisa (gagal kirim)", `mp_batal` → "Dibatalkan marketplace", `mp_batal` + dikirim (status retur) tidak ikut); `mp retur` (3 retur: diterima baik, `retur_tanpa_barang`, belum → ringkasan 1/1/1, periode menurut `retur_sejak`).
- [ ] FAIL → implementasi → PASS → commit "Laporan penjualan marketplace".

### Task 4: Offline — `src/layanan-laporan.js`, `test/laporan-offline.test.js`
- [ ] Uji gagal: `pos per barang` (2 jual, 1 batal → hanya sah; HPP bila boleh); `pelanggan dikelompokkan` (" Budi ", "budi", "" → 2 baris: Budi, Tanpa nama); `pos per kategori` (kategori kosong → "Tanpa kategori"); `kasir rekap per shift` (2 jaga → `rekap.baris.length` 2 dengan selisih laci).
- [ ] FAIL → implementasi → PASS → commit "Laporan penjualan offline".

### Task 5: Rute, menu, halaman — `src/rute-laporan.js`, `src/db.js`, `public/js/menu.js`, `public/js/hal-laporan.js`, `test/laporan.test.js`
**Interfaces:** `GET /laporan?kelompok=<k>` → tab kelompok itu yang boleh; `GET /laporan` tanpa kelompok → `[{ kunci, judul, ada: bool }]` per kelompok (untuk menu). Migrasi izin `laporan` kedua (penanda `migrasi_izin_laporan_2`): peran dengan `stok`, `opname`, `retur`.
- [ ] Uji gagal `tab per kelompok mengikuti izin` (izin `['laporan','retur']`, kelompok marketplace → `['mp-retur']`).
- [ ] Menu: `{ judul: 'Laporan', ikon: 'keuangan', anak: [['Inventaris','#/laporan?kelompok=inventaris'], …] }`; izin anak dicek lewat `kunciIzin` → buat `kunciIzin` mengembalikan `laporan` untuk alamat `#/laporan…` bila belum (cek `public/js/menu.js:87`).
- [ ] Halaman: baca `kelompok` dari param (default inventaris), judul "Laporan <kelompok>", tab kelompok itu, periode disembunyikan untuk laporan snapshot, nama berkas & judul cetak "per <tanggal>" untuk snapshot.
- [ ] Browser: 4 sub-menu, tiap tab tampil + Excel/PDF/Gambar satu kali per kelompok, HP 375 px. `npm test` PASS → commit "Laporan: 4 sub-menu".

### Task 6: CHANGELOG + review akhir
- [ ] Entri 17 laporan di `CHANGELOG.md`; `npm test` PASS; commit; review seluruh branch (pemeriksa terpisah).
