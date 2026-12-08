# Riwayat Penjualan Kasir Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Halaman Kasir > Riwayat Penjualan: lihat penjualan lama (pelanggan, catatan), ubah pelanggan/catatan, dan batalkan, dengan izin terpisah di Hak Akses.

**Architecture:** Dua fungsi layanan baru/diperluas di `src/layanan-pos.js`, tiga rute di `src/rute-pos.js` yang dijaga izin `kasir-riwayat` (lihat) dan `kasir-riwayat-ubah` (ubah & batal), satu halaman `public/js/hal-kasir-riwayat.js`. Hak Akses mendapat satu centang "tindakan" yang bukan menu.

**Tech Stack:** Node ≥22.13, Express 5, PostgreSQL (`pg`), `node --test`, JavaScript tanpa framework di `public/`.

**Spec:** `docs/superpowers/specs/2026-12-08-riwayat-penjualan-kasir-design.md`

## Global Constraints
- Kunci izin: `kasir-riwayat` (menu, alamat `#/kasir-riwayat`) dan `kasir-riwayat-ubah` (tindakan, tidak tampil di navigasi).
- Label Hak Akses: "Riwayat Penjualan" dan "Riwayat Penjualan: ubah & batalkan".
- Edit hanya `pelanggan_id` / `pelanggan` / `catatan`; catatan maks 200 karakter, pelanggan teks maks 80 (sama dengan `jual`).
- Batal dari halaman ini: tanpa sandi admin, boleh untuk giliran tertutup, alasan minimal 3 huruf, bulan tutup buku ditolak.
- Batal dari layar kasir (`POST /pos/jual/:id/batal`) tidak berubah.
- Penjualan yang sudah batal tidak bisa diedit.
- Akun lihat-saja tidak menerima HPP/laba atau angka laci.
- Daftar maksimal 500 baris (bawaan `daftarJual`).
- Izin dicek di server; rute ubah/batal tanpa `kasir-riwayat-ubah` → 403.
- Pesan dan komentar berbahasa Indonesia; setiap pemanggilan async di-`await` (pemeriksa `test/await-lengkap.test.js`).

## Review Focus
1. Penjualan perusahaan lain diubah/dibatalkan lewat id langsung → harus 404 (seperti `GET /pos/jual/:id`).
2. Dua pembatalan bersamaan atas penjualan yang sama → satu berhasil, satu "sudah dibatalkan" (kunci baris `pos_jual`).
3. Edit memilih pelanggan nonaktif → ditolak (`pelanggan.untukJual`).
4. Akun lihat-saja membuka struk penjualan giliran lama → boleh (bukan 403 seperti kasir biasa).
5. Akun ubah-saja tanpa izin Pelanggan/Kasir memuat daftar pelanggan untuk dialog Edit → `GET /pelanggan` harus boleh.

---

### Task 1: Layanan: ubah dan batal dari riwayat

**Files:**
- Modify: `src/layanan-pos.js` (`batalJual`, `daftarJual`, `ringkasanJaga`, tambah `ubahJual`, export)
- Test: `test/kasir-riwayat.test.js` (baru)

**Interfaces:**
- Produces:
  - `ubahJual(db, id, { pelanggan_id, pelanggan, catatan }) -> detailJual`
  - `batalJual(db, id, { alasan }, oleh, { bolehTertutup = false } = {}) -> detailJual`
  - `daftarJual(..., cari)` juga mencocokkan `j.catatan`
  - `ringkasanJaga(...).batal_setelah_tutup` (angka: penjualan giliran ini yang `batal_pada > pos_jaga.tutup_pada`)

- [ ] **Step 1: Tulis tes gagal** di `test/kasir-riwayat.test.js`. Siapkan toko, laci, barang, dan giliran seperti `test/kasir-kas-order.test.js:14-22`, lalu:

```js
test('ubahJual: pelanggan dan catatan berubah, uang dan stok tidak', async () => {
  // jual 1 barang; ubahJual(db, f.id, { pelanggan: 'Bu Ani', catatan: 'titip' })
  // detail: pelanggan 'Bu Ani', pelanggan_id null, catatan 'titip'; total, stok, kasPos sama seperti sebelum
  // ubahJual(..., { pelanggan_id: idPlg }) -> pelanggan = nama pelanggan itu, pelanggan_id = idPlg
  // ubahJual(..., { pelanggan: '', catatan: '' }) -> pelanggan null/'' dan catatan '' (kosong boleh)
  // pelanggan nonaktif -> rejects /tidak aktif/
});
test('ubahJual ditolak untuk penjualan yang sudah dibatalkan', async () => { /* rejects /sudah dibatalkan/ */ });
test('batalJual bolehTertutup: giliran tertutup bisa dibatalkan, stok dan kas kembali', async () => {
  // jual, selesaiJaga(db, jaga, { uang_hitung: total }, kasir)
  // batalJual tanpa opsi -> rejects /sudah ditutup/
  // batalJual(db, f.id, { alasan: 'salah input' }, 'Admin', { bolehTertutup: true }) -> batal_pada terisi
  // stok kembali, kasPos = 0, ringkasanJaga(db, jaga).batal_setelah_tutup === 1
});
test('batalJual bolehTertutup tetap ditolak bila buku sudah ditutup', async () => {
  // UPDATE pengaturan SET nilai = '2999-12-31' WHERE kunci = 'buku_tutup_sampai' -> rejects /Buku sudah ditutup/
});
test('daftarJual mencari catatan', async () => { /* catatan 'titip ambil sore' -> daftarJual({ cari: 'ambil sore' }) memuat penjualan itu */ });
```

- [ ] **Step 2:** `node --env-file=<env uji> --test test/kasir-riwayat.test.js` → FAIL (`pos.ubahJual is not a function`).
- [ ] **Step 3: Implementasi.**
  - `ubahJual`: `transaksi` + `kunciBaris(db, 'pos_jual', id)`. Tolak bila `batal_pada`. Pelanggan dari `pelanggan.untukJual(db, pelanggan_id)` bila id ada; kalau tidak, `teks(pelanggan, 80)`. `catatan` = `teks(catatan, 200)`. Kembalikan `detailJual`.
  - `batalJual`: cek giliran tertutup hanya bila `!bolehTertutup`. Sisanya tetap.
  - `daftarJual`: tambah `OR j.catatan ILIKE ?` pada syarat cari.
  - `ringkasanJaga`: tambah hitungan `batal_setelah_tutup`.
- [ ] **Step 4:** Tes Task 1 dan `test/kasir-kas-order.test.js` → PASS.
- [ ] **Step 5: Commit** `Riwayat kasir: ubah pelanggan/catatan dan batal giliran tertutup`.

### Task 2: Rute dan izin

**Files:**
- Modify: `src/rute-pos.js`, `src/riwayat.js` (daftar `AKSI`)
- Test: `test/kasir-riwayat-rute.test.js` (baru; pola `aplikasiUji` dari `test/rute-api.test.js`)

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `GET /api/pos/riwayat?dari&sampai&cari` (izin `kasir-riwayat`) → `{ jual: [...daftarJual tanpa hpp], bolehUbah: boolean }`
  - `POST /api/pos/jual/:id/ubah` `{ pelanggan_id?, pelanggan?, catatan? }` (izin `kasir-riwayat-ubah`) → detail
  - `POST /api/pos/jual/:id/batal-riwayat` `{ alasan }` (izin `kasir-riwayat-ubah`) → detail
  - `GET /api/pos/jual/:id` juga boleh untuk `kasir-riwayat`, tanpa batasan "giliran yang sedang berjalan"
  - `GET /api/pelanggan` juga boleh untuk `kasir-riwayat-ubah`

- [ ] **Step 1: Tulis tes gagal.**
  - Buat peran `Lihat` dengan izin `['kasir-riwayat']` dan peran `Ubah` dengan izin `['kasir-riwayat', 'kasir-riwayat-ubah']` (`peran.buatPeran`). Buat akun untuk masing-masing (`auth.buatPengguna`, `peran: <kunci>`) dan login.
  - Satu penjualan dibuat lewat layanan.
  - Akun Lihat: `GET /api/pos/riwayat` 200 dengan `bolehUbah === false`; baris tidak punya `hpp`; `GET /api/pos/jual/:id` 200; `POST .../ubah` 403; `POST .../batal-riwayat` 403.
  - Akun Ubah: `bolehUbah === true`; `POST .../ubah` `{ catatan: 'x' }` 200; `POST .../batal-riwayat` `{ alasan: 'salah input' }` 200; `GET /api/pelanggan` 200.
  - Penjualan milik perusahaan lain (toko perusahaan kedua, akun dengan lingkup perusahaan pertama) → `ubah` 404.
  - `SELECT aksi FROM riwayat` memuat "Kasir: ubah pelanggan/catatan penjualan" dan "Kasir: batalkan penjualan (riwayat)".
- [ ] **Step 2:** Jalankan → FAIL (404 pada `/api/pos/riwayat`).
- [ ] **Step 3: Implementasi.**
  - Helper lingkup di `rute-pos.js`: `detailJual`; bila `req.lingkup !== 0 && f.perusahaan_id !== req.lingkup`, jawab 404 "Penjualan tidak ditemukan.". Dipakai di `GET /pos/jual/:id`, `ubah`, dan `batal-riwayat`.
  - `batal-riwayat` memanggil `batalJual(..., req.pengguna.nama, { bolehTertutup: true })`.
  - `riwayat.js` `AKSI`: `[/^\/pos\/jual\/\d+\/ubah$/, 'Kasir: ubah pelanggan/catatan penjualan']` dan `[/^\/pos\/jual\/\d+\/batal-riwayat$/, 'Kasir: batalkan penjualan (riwayat)']`.
- [ ] **Step 4:** Tes Task 2, `test/rute-api.test.js`, dan `test/await-lengkap.test.js` → PASS.
- [ ] **Step 5: Commit** `Riwayat kasir: rute dan izin`.

### Task 3: Halaman, menu, dan Hak Akses

**Files:**
- Create: `public/js/hal-kasir-riwayat.js` (`HAL['kasir-riwayat']`)
- Modify: `public/index.html` (script setelah `hal-kasir-laporan.js`), `public/js/menu.js`, `public/js/hal-kasir-laporan.js`

**Interfaces:**
- Consumes: rute Task 2; `pasangSaringTanggal`, `bukaDialog`, `tutupDialog`, `cetakStruk`, `api`, `rp`, `tgl`, `esc`, `kepala`, `pesan`, `pelangganUntukCari`.

- [ ] **Step 1: Menu dan Hak Akses** (`menu.js`)
  - Kasir `anak` mendapat `['Riwayat Penjualan', '#/kasir-riwayat']` setelah 'Kasir'.
  - Tambah `const IZIN_TINDAKAN = { Kasir: [{ kunci: 'kasir-riwayat-ubah', nama: 'Riwayat Penjualan: ubah & batalkan' }] };`.
  - `menuUntukCeklis` menambahkan butir itu ke grup yang sama. Navigasi (`menuYangBoleh`) tidak berubah, jadi butir itu tidak tampil sebagai menu.
- [ ] **Step 2: Halaman.**
  - Kepala "Riwayat Penjualan"; pencarian (nomor, pelanggan, catatan, kasir, barang); `pasangSaringTanggal` (bawaan: tanggal 1 bulan ini).
  - Tabel kolom: Nomor, Waktu, Toko, Kasir, Barang, Total, Bayar, Pelanggan, Catatan, aksi. Baris batal redup dengan lencana "Dibatalkan" dan alasannya.
  - Tombol Struk selalu ada. Edit dan Batalkan hanya bila `bolehUbah` dan penjualan belum batal.
  - Dialog Edit: pilih pelanggan dari daftar `/pelanggan` aktif (pola layar kasir) atau ketik nama, plus catatan (maks 200).
  - Dialog Batalkan: alasan wajib. Teks: "Stok dikembalikan dan uangnya dihapus dari kas di tanggal penjualan. Faktur tetap tersimpan dengan tanda batal."
- [ ] **Step 3: Laporan Kasir.** Di sel Penjualan tabel giliran, bila `j.ringkas.batal_setelah_tutup`, tampilkan `<span class="redup kecil-teks">${n} dibatalkan setelah tutup</span>`.
- [ ] **Step 4: Verifikasi di peramban** (preview dev server dengan database uji):
  - akun Ubah: daftar tampil, Edit mengubah catatan, Batalkan membuat baris redup;
  - akun Lihat: tanpa tombol Edit/Batal;
  - Hak Akses menampilkan dua centang baru di grup Kasir;
  - konsol tanpa galat.
- [ ] **Step 5:** Suite penuh `node --env-file=<env uji> --test` → semua PASS. **Commit** `Riwayat kasir: halaman, menu, dan hak akses`.
