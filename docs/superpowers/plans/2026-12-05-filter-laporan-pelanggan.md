# Filter Laporan + Pelanggan Kasir — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Filter toko / pemasok / pelanggan di Laporan, dan daftar pelanggan kasir yang bisa dicari.

**Architecture:** `src/layanan-pelanggan.js` (daftar, simpan) + rute di `src/rute-pos.js`; `laporan()` menerima
`toko`, `pemasok`, `pelanggan` (id) dan mengembalikan `saring` (teks filter); halaman memakai `pasangCariBarang` untuk
mencari pelanggan.

**Spec:** `docs/superpowers/specs/2026-12-05-filter-laporan-pelanggan-design.md`

## Global Constraints
- Skema hanya ditambah (`CREATE TABLE IF NOT EXISTS`, `tambahKolom`). Data lama tidak diubah.
- Pelanggan tidak dihapus; HP dibandingkan sebagai angka saja; nama 2–80 karakter.
- Izin: lihat & tambah = `pelanggan` atau `kasir`; ubah = `pelanggan`.
- Filter kosong / 0 = semua.

## Review Focus
1. HP "0812-3456" dan "08123456" → ditolak kembar. Uji: Task 1 `hp kembar`.
2. Penjualan lama "budi" + penjualan terdaftar "Budi" → dua baris (lama bertanda). Uji: Task 2 `pelanggan terdaftar dan lama`.
3. Filter toko di Kasir & Shift juga menyaring rekap shift. Uji: Task 2 `filter toko offline`.
4. Pelanggan nonaktif ditolak saat jual. Uji: Task 1 `jual dengan pelanggan`.
5. Filter id tak dikenal → laporan kosong, tidak error.

### Task 1: Pelanggan — `src/db.js`, `src/layanan-pelanggan.js`, `src/layanan-pos.js`, `src/rute-pos.js`, `test/pelanggan.test.js`
- [ ] Uji gagal: `simpan dan daftar` (stat transaksi / total / terakhir dari penjualan sah), `hp kembar`, `jual dengan pelanggan` (simpan id + nama; nonaktif ditolak).
- [ ] Implementasi: `daftar(db, {cari})`, `simpan(db, id, isian)`; `jual` menerima `pelanggan_id`; rute `GET/POST /pelanggan`, `POST /pelanggan/:id`; migrasi izin.
- [ ] PASS → commit.

### Task 2: Filter laporan — `src/layanan-laporan.js`, `src/rute-laporan.js`, `test/laporan-filter.test.js`
- [ ] Uji gagal: `filter toko marketplace`, `filter pemasok`, `filter toko offline` (rekap shift ikut), `filter pelanggan`, `pelanggan terdaftar dan lama`, `saring ditulis`.
- [ ] Implementasi + rute `GET /laporan/pilihan?kelompok=` (toko sesuai lingkup, pemasok, pelanggan) sebelum `/laporan/:jenis`.
- [ ] PASS → commit.

### Task 3: Layar — `public/js/hal-pelanggan.js`, `public/js/hal-kasir.js`, `public/js/hal-laporan.js`, `public/js/menu.js`, `public/index.html`
- [ ] Menu Kasir › Pelanggan; halaman daftar + dialog; pencarian pelanggan + "+ Pelanggan baru" di kasir; baris filter di laporan.
- [ ] Browser (desktop + HP 375 px) → commit. CHANGELOG → review akhir.
