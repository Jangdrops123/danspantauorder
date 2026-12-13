# Rincian Buka-Tutup Laporan Penjualan Offline — Rencana Kerja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tab Pelanggan dan Kasir & Shift bisa dibuka sampai barang per nota; PDF/Gambar lewat pratinjau dengan rincian terbuka; Excel keempat tab punya lembar Rincian Barang; tab Detail Penjualan dihapus.

**Architecture:** Server menyertakan `nota` (nota sah + barangnya, sesuai filter, dibatasi `batas` baris barang) di jawaban keempat laporan offline. Layar, PDF, PNG, dan Excel membaca `nota` yang sama; buka-tutup murni di browser (berkas baru `public/js/laporan-rincian.js`).

**Tech Stack:** Node/Express, PostgreSQL 17, JavaScript klasik di browser, `node --test`, SheetJS (`xlsx`).

**Spec:** `docs/superpowers/specs/2026-12-13-laporan-offline-rincian-buka-tutup-design.md`

## Global Constraints
- Branch `sinkron`; tanpa push/merge; commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tanpa tab / dropdown baru. Hanya nota sah (`batal_pada IS NULL`).
- HPP dan Laba Kotor hanya bila `denganHpp`.
- Batas baris barang = `batas` laporan (layar 5.000, Excel 20.000); lewat batas → `nota_terpotong: true` dan keterangan "perkecil periodenya".
- Kolom Excel lembar `Rincian Barang` persis: `Pelanggan, No_Dokumen, Waktu, Nama_Barang, Qty, Harga_Satuan, Subtotal, HPP, Laba_Kotor` (dua terakhir hanya `denganHpp`); nominal bertipe angka.
- Berkas CRLF dipertahankan; tes hanya di DB uji.

## Review Focus
1. Pelanggan bernama bebas dengan beda huruf/spasi (`' Budi '`, `'budi'`) → nota muncul di bawah satu baris "Budi (belum terdaftar)" — tes Task 1.
2. Nota batal di tab Kasir & Shift → tidak bisa dibuka (tidak ada di `nota`) — tes Task 1 + cek layar Task 2.
3. Paginasi layar halaman 2 → baris yang dibuka tetap memuat notanya; PDF memuat semua halaman — cek layar Task 2.
4. Akun tanpa izin modal → tidak ada HPP/Laba di layar, PDF, maupun Excel — tes Task 1.
5. Barang bernama dengan `<` / `&` → tampil sebagai teks (di-`esc`) — tes Task 2.

---

### Task 1: Server — `nota` di laporan offline, lembar Excel, hapus `pos-detail`

**Files:**
- Modify: `src/layanan-laporan.js`
- Test: `test/laporan-offline.test.js`, `test/laporan-filter.test.js`, `test/laporan.test.js`

**Interfaces:**
- Produces (dipakai Task 2):
  - Keempat jenis kelompok `offline` (`pos-barang`, `pos-pelanggan`, `kasir`, `pos-kategori`) mengembalikan tambahan
    `nota: [{ id, nomor, waktu, kasir, bayar, total, kunci, pelanggan, barang: [{ nama, qty, harga, subtotal, hpp?, laba? }] }]`
    (urut `waktu DESC, id DESC`; `waktu` 16 karakter) dan `nota_terpotong: boolean`.
  - `kunci` nota = kunci kelompok pelanggan: `'#<pelanggan_id>'` bila terdaftar, selain itu nama dirapikan (spasi tunggal, trim) huruf kecil; kosong = `''`.
  - Baris `pos-pelanggan` mendapat `kunci` yang sama. Baris `kasir` mendapat `id`.
  - `bukuExcel(l)` menambah lembar `Rincian Barang` bila `l.nota` ada.
  - `JENIS['pos-detail']`, `laporanDetail` dihapus. `namaBerkasLaporan`, `nama_berkas` tetap.

- [ ] **Step 1: Tes gagal.** Di `test/laporan-offline.test.js`: ganti tes `detail penjualan: …` dengan:
```js
test('nota offline: barang per baris, hanya sah, kunci pelanggan sama dengan rekap', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, ' Budi ', [['A', 2, 100, 60], ['B', 1, 50, 20]]); await u.jual(j, 'budi', [['A', 1, 100, 60]]); await u.jual(j, 'Ani', [['A', 5, 100, 60]], true);
  const l = await lap.laporan(u.db, 'pos-pelanggan', HARI);
  assert.strictEqual(l.nota.length, 2);
  assert.ok(l.nota.every((n) => n.kunci === 'budi'));
  assert.strictEqual(l.baris[0].kunci, 'budi');
  const n = l.nota.find((x) => x.barang.length === 2);
  assert.deepStrictEqual(n.barang.map((b) => [b.qty, b.harga, b.subtotal]), [[2, 100, 200], [1, 50, 50]]);
  assert.strictEqual(n.barang[0].hpp, undefined);
  const h = await lap.laporan(u.db, 'kasir', { ...HARI, denganHpp: true });
  assert.ok(h.baris.every((b) => typeof b.id === 'number'));
  assert.deepStrictEqual(h.nota.find((x) => x.barang.length === 2).barang.map((b) => [b.hpp, b.laba]), [[120, 80], [20, 30]]);
  assert.strictEqual(h.nota_terpotong, false);
});
test('nota offline: batas baris barang', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, '', [['A', 1, 100, 0], ['B', 1, 50, 0]]); await u.jual(j, '', [['A', 1, 100, 0]]);
  const l = await lap.laporan(u.db, 'pos-barang', { ...HARI, batas: 2 });
  assert.strictEqual(l.nota_terpotong, true);
  assert.ok(l.nota.reduce((s, x) => s + x.barang.length, 0) <= 2);
});
test('excel: lembar Rincian Barang berisi angka', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, 'Budi', [['A', 2, 100, 60]]);
  const XLSX = require('xlsx');
  const ws = XLSX.read(lap.bukuExcel(await lap.laporan(u.db, 'pos-kategori', { ...HARI, denganHpp: true }))).Sheets['Rincian Barang'];
  assert.deepStrictEqual(XLSX.utils.sheet_to_json(ws, { header: 1 })[0], ['Pelanggan', 'No_Dokumen', 'Waktu', 'Nama_Barang', 'Qty', 'Harga_Satuan', 'Subtotal', 'HPP', 'Laba_Kotor']);
  for (const sel of ['E2', 'F2', 'G2', 'H2', 'I2']) assert.strictEqual(ws[sel].t, 'n', sel);
  assert.deepStrictEqual([ws.E2.v, ws.F2.v, ws.G2.v, ws.H2.v, ws.I2.v], [2, 100, 200, 120, 80]);
});
```
  Hapus tes `filter pelanggan: detail penjualan` di `laporan-filter.test.js` dan ganti dengan: filter `pelanggan: budi` pada `'pos-pelanggan'` → `l.nota.length === 1` (pola tes di atasnya). Di `laporan.test.js` kembalikan daftar tab offline ke `['pos-barang', 'pos-pelanggan', 'kasir', 'pos-kategori']`.
  Catatan: `hpp` item di `pos_jual_item` = HPP per baris (bukan per pcs); `laba = subtotal - hpp`. Nama barang = `COALESCE(i.nama, i.kode)`.
- [ ] **Step 2:** jalankan ketiga berkas tes → FAIL (`nota` undefined).
- [ ] **Step 3: Implementasi** `notaOffline(db, { dari, sampai, perusahaan, denganHpp, batas, ...o }) -> { nota, nota_terpotong }` di `src/layanan-laporan.js` (pakai `saringTanggal`, `syaratLingkup`, `saringJual`; dua kueri: nota sah urut terbaru lalu item `WHERE jual_id = ANY(?)` urut `i.id`; berhenti menambah nota begitu total baris barang melewati `batas`). Kunci pelanggan: satu fungsi `kunciPelanggan(pelanggan_id, nama)` dipakai juga oleh `laporanPelanggan`. Panggil di `laporan()` bila `JENIS[jenis].kelompok === 'offline'`. Tambah `id` ke SELECT `laporanKasir`. `bukuExcel`: lembar ketiga dari `l.nota` (Pelanggan = nama tampil seperti rekap: terdaftar → nama, bebas → nama, kosong → `Tanpa nama`). Hapus `pos-detail`.
- [ ] **Step 4:** tes ketiga berkas → PASS; suite penuh → 0 fail.
- [ ] **Step 5: Commit** `Laporan offline: rincian nota + barang di jawaban dan Excel (lembar Rincian Barang); tab Detail Penjualan dihapus`.

### Task 2: Layar — buka-tutup, Buka/Tutup Semua, PDF & Gambar lewat pratinjau

**Files:**
- Create: `public/js/laporan-rincian.js`, `test/laporan-rincian.test.js`
- Modify: `public/js/hal-laporan.js`, `public/index.html` (script sebelum `hal-laporan.js`), `public/gaya.css`

**Interfaces:**
- Consumes: `l.nota`, `l.nota_terpotong`, baris `kunci` / `id` (Task 1); `cetakDokumen(judul, isi, idP, { namaFile })`.
- Produces:
  - `BUKA_RINCI = { 'pos-pelanggan': 'pelanggan', kasir: 'nota' }` — tab yang bisa dibuka.
  - `htmlAnakBaris(l, baris, { cetak, terbuka: Set<string>, kolom: number }) -> string` — `<tr>` anak untuk satu baris induk: di `pos-pelanggan` daftar nota milik `baris.kunci` (tiap nota lalu barangnya bila `'n<id>'` terbuka); di `kasir` barang nota `baris.id`. `cetak` = semua terbuka, tanpa tombol. Kunci terbuka: `'p<kunci>'` (pelanggan), `'n<id>'` (nota).
  - Tabel barang: kolom Nama Barang | Qty | Harga Satuan | Subtotal (+ HPP | Laba Kotor bila item punya `hpp`). Semua teks di-`esc`.

- [ ] **Step 1: Tes gagal** `test/laporan-rincian.test.js` (vm + stub `esc`, `rp` seperti `test/struk.test.js`):
```js
const l = { jenis: 'pos-pelanggan', nota: [{ id: 7, nomor: 'KS/1', waktu: '2026-12-13 10:00', kasir: 'Sari', bayar: 'tunai', total: 250, kunci: 'budi', pelanggan: 'Budi',
  barang: [{ nama: 'Sepatu <A>', qty: 2, harga: 100, subtotal: 200 }, { nama: 'Kaos', qty: 1, harga: 50, subtotal: 50 }] }] };
// tertutup: tidak ada anak
assert.strictEqual(ctx.htmlAnakBaris(l, { kunci: 'budi' }, { terbuka: new Set(), kolom: 5 }), '');
// pelanggan terbuka: nota tampil, barang belum
let h = ctx.htmlAnakBaris(l, { kunci: 'budi' }, { terbuka: new Set(['pbudi']), kolom: 5 });
assert.ok(h.includes('KS/1') && !h.includes('Kaos'));
// cetak: semua terbuka, satu baris per barang, nama di-esc, qty kolom sendiri
h = ctx.htmlAnakBaris(l, { kunci: 'budi' }, { cetak: true, kolom: 5 });
assert.ok(h.includes('Sepatu &lt;A&gt;') && h.includes('Kaos') && !h.includes('data-buka'));
assert.strictEqual((h.match(/class="baris-barang"/g) || []).length, 2);
// kasir: anak = barang nota id
assert.ok(ctx.htmlAnakBaris({ ...l, jenis: 'kasir' }, { id: 7 }, { terbuka: new Set(['n7']), kolom: 9 }).includes('Kaos'));
```
- [ ] **Step 2:** `node --test test/laporan-rincian.test.js` → FAIL.
- [ ] **Step 3: Implementasi.**
  - `laporan-rincian.js`: `BUKA_RINCI`, `htmlAnakBaris`. Sel induk yang bisa dibuka diawali tombol `▸`/`▾` (`data-buka="<kunci>"`, `aria-expanded`). Anak memakai satu `<td colspan="kolom">` berisi tabel kecil bergeser ke kanan.
  - `hal-laporan.js`: `htmlLaporan(l, cetak, terbuka)` menyisipkan `htmlAnakBaris` sesudah tiap baris rincian bila `BUKA_RINCI[l.jenis]`; sel pertama baris induk diberi tombol (hanya di layar). State `terbuka` (Set) direset saat tab/filter berganti. Klik `[data-buka]` di `#isi-laporan` → toggle lalu `gambarLaporan()`. Tombol kecil **Buka Semua** / **Tutup Semua** di atas tabel rincian (hanya tab di `BUKA_RINCI`): Buka Semua mengisi Set dengan semua kunci pelanggan dan nota. Hapus kode `pos-detail` (`data-nota`, `cetakStruk`).
  - Tombol **Gambar** memanggil `cetakDokumen` yang sama dengan PDF (pratinjau). `nota_terpotong` → keterangan "Rincian barang terpotong; perkecil periodenya." di layar dan PDF.
  - CSS: tabel anak latar sedikit lebih gelap, indentasi, huruf 13 px; ringkas.
- [ ] **Step 4:** tes → PASS; `node --check` berkas JS; suite penuh 0 fail.
- [ ] **Step 5: Cek layar** (server pratinjau, data uji dengan ≥ 2 pelanggan, 1 nota batal, barang bernama `<`): buka/tutup pelanggan dan nota, Buka/Tutup Semua, halaman 2 paginasi, tab Kasir & Shift (nota batal tanpa tombol), PDF dan Gambar membuka pratinjau berisi semua barang, Excel 3 lembar, tab Barang/Kategori tanpa tombol buka, tampilan HP 375 px, konsol bersih.
- [ ] **Step 6:** CHANGELOG 3.4.0: ganti butir "Tab Detail Penjualan" dengan butir rincian buka-tutup + lembar Excel. Suite penuh; hentikan server pratinjau & DB uji; `docker compose up -d --build app`; `curl` `/js/laporan-rincian.js` → 200.
- [ ] **Step 7: Commit** `Laporan offline: rincian buka-tutup pelanggan → nota → barang, Gambar lewat pratinjau; changelog`.
