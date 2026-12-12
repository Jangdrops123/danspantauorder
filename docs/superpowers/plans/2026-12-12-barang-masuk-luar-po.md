# Barang Masuk: barang di luar PO boleh masuk dengan tanda — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scan barang di luar PO diterima dengan tanda "Di Luar PO", lencana di Daftar barang dan dokumen, dan scan ganda diabaikan.

**Architecture:** Server menambah dua data: `kode_po` (semua kode barang PO, termasuk yang sisanya 0) di daftar PO terbuka,
dan `luar_po` per baris di detail dokumen. Logika tanda dan penahan scan ganda jadi fungsi murni di `public/js/terima-scan.js`
(diuji lewat `vm`), dipakai panel scan dan Daftar barang di `public/js/hal-terima.js`.

**Tech Stack:** Node/Express, PostgreSQL, JS polos di peramban, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-12-barang-masuk-luar-po-design.md`

## Global Constraints
- Aturan status PO TIDAK diubah (pilihan C): selesai otomatis hanya bila datang pas.
- Tidak ada kolom database baru.
- Teks info scan luar PO persis: `${kode} ditambahkan sebagai barang di luar PO.`; kode di luar master: `${kode} barang baru, dibuat saat posting.`
- Lencana: `<span class="lencana s-batal">Di Luar PO</span>`; lebih: `<span class="lencana s-retur">lebih N dari sisa PO</span>`.
- Scan ganda: kode sama dalam 400 ms diabaikan.
- Berkas sumber CRLF; tes dijalankan di DB uji saja.

## Review Focus
1. Barang PO yang sisanya sudah 0 lalu di-scan lagi → harus "lebih", BUKAN "Di Luar PO" (Task 1 menguji `kode_po`, Task 2 menguji `tandaPo`).
2. Kode dicocokkan tanpa beda huruf besar/kecil dan spasi (Task 2 menguji `tandaPo(p, ' a1 ', …)`).
3. Tidak ada PO dipilih → tidak ada lencana sama sekali (Task 2).
4. Scan kode yang sama lewat 400 ms, dan kode berbeda dalam 400 ms → tetap dihitung (Task 2).
5. Dokumen tanpa PO → `luar_po` false untuk semua baris (Task 1).

---

### Task 1: Data server — `kode_po` dan `luar_po`

**Files:**
- Modify: `src/layanan-po.js` (`terbuka`), `src/layanan-terima.js` (`detail`)
- Test: `test/po.test.js`

**Interfaces:**
- Produces: tiap PO dari `po.terbuka()` punya `kode_po: string[]` (kode semua barang PO). Tiap item `terima.detail()` punya `luar_po: boolean`.

- [ ] **Step 1: Tes gagal** `test('kode_po dan luar_po', …)` di `test/po.test.js`:
  PO berisi A1 ×2 dan B1 ×1 → `terimaBarang(A1 ×2, C1 ×1)`.
  `assert.deepStrictEqual(p.kode_po.sort(), ['A1','B1'])` dan `p.items.map(i=>i.kode)` = `['B1']` (A1 sisa 0 tetap di `kode_po`);
  `detail` dokumen itu: A1 `luar_po === false`, C1 `luar_po === true`; dokumen tanpa PO: semua `luar_po === false`.
- [ ] **Step 2:** jalankan `node --env-file=<uji.env> --test test/po.test.js` → gagal.
- [ ] **Step 3:** `terbuka`: tambah `kode_po` dari `barisItem` sebelum disaring `sisa > 0`. `detail`: kolom SQL
  `(t.po_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM po_item p WHERE p.po_id = ? AND p.barang_id = i.barang_id)) AS luar_po`.
- [ ] **Step 4:** tes lulus.
- [ ] **Step 5:** commit.

### Task 2: Fungsi murni tanda dan penahan scan ganda

**Files:**
- Modify: `public/js/terima-scan.js`
- Test: `test/terima-scan.test.js` (baru, muat berkas lewat `vm.runInNewContext`)

**Interfaces:**
- Produces: `tandaPo(p, kode, jumlah) -> { luar: boolean, lebih: number }` — `p` = PO terbuka (`items`, `kode_po`) atau null.
  `luar` = p ada dan kode tidak ada di `kode_po`; `lebih` = max(0, jumlah − sisa) untuk barang PO (sisa dari `p.items`, 0 bila tidak ada di `items`).
  `lencanaPo(t) -> string` HTML lencana (kosong bila tidak ada tanda).
  `penahanScanGanda(ms = 400, jam = Date.now) -> (kode) => boolean` true = proses, false = abaikan.
- [ ] **Step 1: Tes gagal:** `tandaPo(null,'X',5)` → `{luar:false,lebih:0}`; PO `{items:[{kode:'B1',jumlah:1}], kode_po:['A1','B1']}`:
  `'C1',1` → luar; `' a1 ',1` → `{luar:false,lebih:1}`; `'B1',3` → lebih 2; `'B1',1` → tanpa tanda.
  Penahan dengan jam palsu: `'A'`@0 true, `'A'`@300 false, `'B'`@350 true, `'A'`@800 true.
- [ ] **Step 2:** `node --test test/terima-scan.test.js` → gagal.
- [ ] **Step 3:** tulis ketiga fungsi di atas di puncak `terima-scan.js` (pakai normalisasi `rapi` yang sama).
- [ ] **Step 4:** tes lulus. **Step 5:** commit.

### Task 3: Pakai di layar

**Files:**
- Modify: `public/js/terima-scan.js` (`scan`, Enter di kotak scan, tabel panel), `public/js/hal-terima.js` (baris Daftar barang, `tampilDokumen`)

**Interfaces:**
- Consumes: Task 1 (`kode_po`, `luar_po`), Task 2 (`tandaPo`, `lencanaPo`, `penahanScanGanda`).

- [ ] **Step 1:** `scan()`: kode tidak ada di PO → tambah/+1 baris, `bunyi('awas')`, info kuning sesuai Global Constraints
  (teks "barang baru" bila kode tidak ada di `daftarBarang`). Enter di kotak scan: lewati bila `penahanScanGanda` menolak.
  Panel memakai `kode_po` untuk "dalam PO".
- [ ] **Step 2:** Daftar barang: sel kode tiap baris punya `<span class="tanda-po">` diisi `lencanaPo(tandaPo(po, kode, jumlah))`,
  diperbarui di `hitung()` (dipanggil pada input, scan, ganti PO).
- [ ] **Step 3:** `tampilDokumen`: lencana Di Luar PO di samping kode bila `i.luar_po` (ikut cetak).
- [ ] **Step 4:** seluruh tes lulus; cek layar di salinan uji: scan kode luar PO, kode lebih, scan ganda cepat, dokumen terposting.
- [ ] **Step 5:** commit, pasang (`docker compose up -d --build app`).
