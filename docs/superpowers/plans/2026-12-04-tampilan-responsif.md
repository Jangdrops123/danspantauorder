# Tampilan Responsif — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Isi memenuhi lebar layar di semua ukuran; tabel jadi kartu di HP (≤ 700 px).
**Spec:** `docs/superpowers/specs/2026-12-04-tampilan-responsif-design.md`

## Review Focus
1. Tabel dengan `colspan` di baris judul / baris total → label tetap cocok dengan kolomnya. Uji: Task 2 `label ikut colspan`.
2. Tabel yang dibuat ulang (paginasi, pencarian, dialog) → label ikut terpasang. Diperiksa di browser.
3. Pop-up pencarian barang di dalam tabel isian tetap terlihat di HP. Diperiksa di browser.

### Task 1: Lebar penuh — `public/gaya.css`
- [ ] Hapus `max-width: 1340px` dari `.atas`, `main`, `.dibuat-oleh`. Browser 1920 px: tidak ada area kosong di kanan. Commit.

### Task 2: Tabel jadi kartu — `public/js/tabel-kartu.js`, `public/index.html`, `public/gaya.css`, `test/tabel-kartu.test.js`
- [ ] Uji gagal (`node:vm`, fungsi murni): `labelKolom(judul)` → `labelKolom([{teks:'No',colspan:1},{teks:'Barang',colspan:2}])` = `['No','Barang','Barang']`.
- [ ] `tabel-kartu.js`: `labelKolom`, `pasangLabel(tabel)` (judul = baris pertama yang berisi `th`; tiap `td` di baris lain dapat `data-label` sesuai posisi kolom, memperhitungkan `colspan`), dan `MutationObserver` pada `document.body` yang memanggil `pasangLabel` untuk tabel baru / berubah (dijadwalkan sekali per frame).
- [ ] CSS `@media (max-width: 700px)`: tabel bukan `.tanpa-kartu` → `thead`/baris judul disembunyikan; `tr` jadi kartu; `td` = baris flex "label · nilai" (`td[data-label]::before`); `td` tanpa label atau berisi tombol/centang/foto penuh; baris total penuh; `input` di sel lebar penuh dengan label di atas.
- [ ] Browser 375 / 768 / 1366 / 1920 px di halaman pada spec; tandai `tanpa-kartu` bila perlu. Commit.
