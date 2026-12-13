# Pratinjau Cetak + Detail Penjualan — Rencana Kerja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Semua tombol Cetak dokumen membuka pratinjau (A4 tegak/mendatar, Cetak / Save PDF, Simpan Gambar PNG), dan Laporan Penjualan Offline mendapat tab Detail Penjualan dengan nama berkas ekspor `[Judul_Tab]_[Dari]_sd_[Sampai]`.

**Architecture:** `cetakDokumen` pindah dari `gudang-bersama.js` ke berkas baru `pratinjau-cetak.js` dan membuka `<dialog id="dialog-cetak">` sendiri; pemanggil tidak berubah. Laporan baru `pos-detail` di server; server juga mengirim `nama_berkas` agar Excel, PDF, dan PNG memakai nama yang sama.

**Tech Stack:** Node/Express, PostgreSQL 17, JavaScript klasik di browser (tanpa build), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-13-pratinjau-cetak-dan-detail-penjualan-design.md`

## Global Constraints
- Branch `sinkron`; tanpa push/merge. Commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tanpa pustaka baru; tanpa `.tsx`; `public/js/pratinjau-cetak.js` < 500 baris.
- Struk kasir (`public/js/struk.js`) tidak diubah. Tombol WA/Gambar PO dan tombol Gambar laporan tetap ada.
- Pratinjau memakai `#dialog-cetak`, **bukan** `#dialog`. Esc / Tutup hanya menutup pratinjau.
- `localStorage` kunci `dpo_kertas`: `'tegak'` (bawaan) | `'mendatar'`.
- PNG lebar 900 px (tegak) / 1200 px (mendatar), skala `skalaGambar`.
- Berkas CRLF: sunting dengan skrip yang mempertahankan `\r\n`.
- Tes hanya di DB uji (lihat catatan DB uji di sesi); jangan menyentuh `.env`/`.env.uji`.

## Review Focus
1. Cetak dari dalam `#dialog` (Barang Datang di PO, Slip Gaji): jendela asal harus tetap terbuka setelah pratinjau ditutup — dicek di layar (Task 1 Step 6).
2. Judul berisi `/ : * ? " < > |` (nomor PO `PO/2026/12/0001`) → nama PNG aman — tes `namaBerkasCetak` (Task 1).
3. Tab Detail tanpa izin modal → tanpa kolom/ringkasan HPP & Laba — tes (Task 2).
4. Nota batal tidak ikut di Detail Penjualan, filter pelanggan/toko berlaku — tes (Task 2).
5. Gaya aplikasi bocor ke pratinjau (pelajaran struk) — isi dirender di `<iframe>`; dicek di layar (Task 1 Step 6).

---

### Task 1: Pratinjau cetak dokumen

**Files:**
- Create: `public/js/pratinjau-cetak.js`, `test/pratinjau-cetak.test.js`
- Modify: `public/js/gudang-bersama.js` (hapus `cetakDokumen`; pisahkan pembuat gambar dari `kirimGambarDokumen`), `public/index.html` (`<dialog id="dialog-cetak">`, `<script src="js/pratinjau-cetak.js">` sesudah `gudang-bersama.js`), `public/gaya.css`

**Interfaces:**
- Consumes: `htmlDokumen(judul, isiHtml, idPerusahaan, { logo })`, `skalaGambar`, `jadiDataUrl`, `kepalaCetak`, `beritahu` (sudah ada).
- Produces:
  - `namaBerkasCetak(judul: string) -> string` — `[\\/:*?"<>|]+` → `-`, spasi beruntun → `_`, kosong → `Dokumen`, + `.png`.
  - `ukuranKertas(arah: 'tegak'|'mendatar') -> { lebarPx: 900|1200, page: 'A4 portrait'|'A4 landscape' }`; nilai lain = tegak.
  - `buatGambarDokumen(judul, isiHtml, idPerusahaan, lebarPx = 900) -> Promise<Blob>` (di `gudang-bersama.js`; `kirimGambarDokumen` memakainya, perilaku bagikan/unduh tetap; pesan galat "terlalu panjang… Pakai Cetak lalu simpan sebagai PDF." tetap).
  - `cetakDokumen(judul, isiHtml, idPerusahaan, { namaFile } = {})` — tanda tangan lama tetap kompatibel.

- [ ] **Step 1: Tes gagal** — `test/pratinjau-cetak.test.js`, jalankan berkas di `vm` dengan stub `esc` (pola `test/struk.test.js`):
```js
assert.strictEqual(ctx.namaBerkasCetak('Purchase Order PO/2026/12/0001'), 'Purchase_Order_PO-2026-12-0001.png');
assert.strictEqual(ctx.namaBerkasCetak('A:B*C  D'), 'A-B-C_D.png');
assert.strictEqual(ctx.namaBerkasCetak(''), 'Dokumen.png');
assert.deepStrictEqual({ ...ctx.ukuranKertas('mendatar') }, { lebarPx: 1200, page: 'A4 landscape' });
assert.deepStrictEqual({ ...ctx.ukuranKertas('aneh') }, { lebarPx: 900, page: 'A4 portrait' });
```
- [ ] **Step 2:** `node --test test/pratinjau-cetak.test.js` → FAIL (berkas belum ada).
- [ ] **Step 3: Implementasi.**
  - `cetakDokumen` membuka `#dialog-cetak` (`showModal`): kepala = judul + tombol Tutup; radio `name=kertas-cetak` A4 Tegak / A4 Mendatar (dari/ke `dpo_kertas`); `<iframe>` `srcdoc = htmlDokumen(...)` lebar `lebarPx`, diperkecil dengan `transform: scale(lebarWadah / lebarPx)` dan tinggi iframe = tinggi isi (ukur `contentDocument.documentElement.scrollHeight` saat `load`), wadah bergulir vertikal; tombol **Cetak / Save PDF**, **Simpan Gambar (PNG)**.
  - Cetak: `window.open` (diblokir → `beritahu('Jendela cetak diblokir browser. Izinkan pop-up untuk alamat ini, lalu coba lagi.')`), tulis `htmlDokumen` dengan `@page { size: A4 portrait; margin: 12mm; }` diganti sesuai `ukuranKertas(arah).page`, `focus`, `setTimeout(print, 250)`.
  - PNG: `buatGambarDokumen(..., lebarPx)` → unduh `<a download>` bernama `namaFile || namaBerkasCetak(judul)`; galat tampil di `beritahu`; tombol dinonaktifkan selama proses.
  - Tutup / Esc (`cancel`) menutup `#dialog-cetak` saja (`stopPropagation`), dan iframe dikosongkan.
  - CSS: bingkai seperti `#dialog-tanya` (gelap, ringkas), lebar `min(980px, 96vw)`, wadah kertas latar `#2a2f3a`, `max-height: 70vh; overflow:auto`.
- [ ] **Step 4:** `node --test test/pratinjau-cetak.test.js` → PASS; `node --check` untuk tiga berkas JS.
- [ ] **Step 5:** Suite penuh di DB uji → 0 fail.
- [ ] **Step 6: Cek layar** (server pratinjau `pantau-layar-e2e`): PO → Cetak (pratinjau tampil, mendatar mengubah lebar, Cetak menulis `size: A4 landscape`, PNG terunduh dengan nama aman); PO → Barang datang → Cetak → Tutup → dialog Barang datang **masih terbuka**; Laporan → PDF tampil pratinjau berisi semua baris; tampilan HP 375 px tanpa luber samping; konsol tanpa galat.
- [ ] **Step 7: Commit** `Pratinjau cetak untuk semua dokumen: A4 tegak/mendatar, Cetak / Save PDF, Simpan Gambar`.

### Task 2: Laporan `pos-detail` + nama berkas ekspor

**Files:**
- Modify: `src/layanan-laporan.js`, `src/rute-laporan.js`
- Test: `test/laporan-offline.test.js`, `test/laporan.test.js` (bila ada tes nama Excel / daftar jenis yang perlu ditambah)

**Interfaces:**
- Produces:
  - `JENIS['pos-detail'] = { judul: 'Detail Penjualan', izin: 'kasir-laporan', kelompok: 'offline' }`, disisipkan **sesudah** `'pos-kategori'`.
  - Baris: `{ id, nomor, waktu, pelanggan, kasir, barang, qty, bayar, omzet, hpp?, laba? }`; kolom (urutan): Nomor Nota, Waktu, Pelanggan, Kasir, Barang, Qty (angka), Metode Bayar, Omzet (rupiah), HPP (rupiah), Laba Kotor (rupiah). `barang` = `string_agg(i.kode || ' ×' || i.jumlah, ', ' ORDER BY i.id)`.
  - Ringkasan: `Transaksi`, `Terjual (qty)`, `Omzet`, lalu `HPP`, `Laba kotor` bila `denganHpp`.
  - `namaBerkasLaporan(l, ext) -> string` = judul dengan `[^A-Za-z0-9]+` → `_` (tanpa `_` di ujung) + `_${dari}_sd_${sampai}.${ext}`; diekspor.
  - Hasil `laporan()` membawa `nama_berkas` **tanpa** ekstensi, mis. `Detail_Penjualan_2026-12-04_sd_2026-12-04`.
  - Rute Excel memakai `${l.nama_berkas}.xlsx`.

- [ ] **Step 1: Tes gagal** di `test/laporan-offline.test.js` (pakai `siap()`/`u.jual` yang ada):
```js
test('detail penjualan: per nota, tanpa batal, HPP hanya dengan izin', async () => {
  const u = await siap(); const j = await u.jaga('Sari');
  await u.jual(j, 'Budi', [['A', 2, 100, 60], ['B', 1, 50, 20]]); await u.jual(j, 'Ani', [['A', 5, 100, 60]], true);
  const l = await lap.laporan(u.db, 'pos-detail', HARI);
  assert.deepStrictEqual(l.baris.map((b) => [b.pelanggan, b.barang, b.qty, b.omzet]), [['Budi', 'A ×2, B ×1', 3, 250]]);
  assert.strictEqual(l.baris[0].hpp, undefined); assert.strictEqual(angka(l, 'HPP'), undefined);
  assert.strictEqual(angka(l, 'Transaksi'), 1); assert.strictEqual(angka(l, 'Omzet'), 250);
  const h = await lap.laporan(u.db, 'pos-detail', { ...HARI, denganHpp: true });
  assert.deepStrictEqual([h.baris[0].hpp, h.baris[0].laba, angka(h, 'Laba kotor')], [140, 110, 110]);
  assert.strictEqual(h.nama_berkas, 'Detail_Penjualan_2026-12-04_sd_2026-12-04');
  assert.ok(typeof h.baris[0].id === 'number');
});
test('detail penjualan: saring pelanggan', async () => { /* dua nota beda pelanggan; filter pelanggan id → satu nota (pola tes filter yang ada di laporan-filter.test.js) */ });
test('nama berkas: per Kasir & Shift', () => assert.strictEqual(lap.namaBerkasLaporan({ judul: 'Penjualan per Kasir & Shift', periode: { dari: '2026-12-01', sampai: '2026-12-13' } }, 'xlsx'), 'Penjualan_per_Kasir_Shift_2026-12-01_sd_2026-12-13.xlsx'));
```
  Tes saring pelanggan: tiru bentuk pemanggilan filter pelanggan di `test/laporan-filter.test.js`.
- [ ] **Step 2:** jalankan → FAIL (`pos-detail` tidak dikenal).
- [ ] **Step 3: Implementasi** `laporanDetail(db, { dari, sampai, perusahaan, denganHpp, batas, ...o })` meniru `laporanKasir` (`saringTanggal`, `syaratLingkup`, `saringJual(o)`), hanya `batal_pada IS NULL`, urut `j.waktu DESC, j.id DESC`, `LIMIT batas`, `total_baris` = jumlah nota sah; daftarkan di `PEMBUAT`; `namaBerkasLaporan` + `nama_berkas`; rute Excel memakai `nama_berkas`.
- [ ] **Step 4:** tes berkas → PASS; suite penuh → 0 fail (tes lain yang memeriksa daftar tab/jenis offline atau nama Excel lama disesuaikan).
- [ ] **Step 5: Commit** `Laporan Penjualan Offline: tab Detail Penjualan, nama berkas ekspor [Tab]_[Dari]_sd_[Sampai]`.

### Task 3: Layar laporan, CHANGELOG, pasang

**Files:**
- Modify: `public/js/hal-laporan.js`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `data.nama_berkas` (Task 2), `cetakDokumen(..., { namaFile })` (Task 1), `cetakStruk`, `api`.

- [ ] **Step 1:** `htmlLaporan(l, cetak)`: bila `!cetak && l.jenis === 'pos-detail'`, sel kolom `nomor` dirender `<button type="button" class="tombol kecil" data-nota="${b.id}">${esc(nomor)}</button>`; PDF/PNG tetap teks biasa.
- [ ] **Step 2:** klik `[data-nota]` di `#isi-laporan` → `cetakStruk(await api('/pos/jual/' + id))`, galat ke `#galat-laporan`.
- [ ] **Step 3:** `namaBerkas(ext)` = `${data.nama_berkas}.${ext}`; tombol PDF memanggil `cetakDokumen(judulCetak(), htmlLaporan(data, true), perusahaanCetak(), { namaFile: namaBerkas('png') })`.
- [ ] **Step 4:** `node --check public/js/hal-laporan.js`; cek layar: Laporan Penjualan Offline → tab Detail Penjualan tampil terakhir, filter toko/pelanggan mengubah isi, klik nomor nota membuka struk, Excel terunduh bernama `Detail_Penjualan_…_sd_….xlsx` (cek header `Content-Disposition` lewat `fetch`), PDF membuka pratinjau.
- [ ] **Step 5:** CHANGELOG 3.4.0 "Ditambah"/"Diubah": satu butir pratinjau cetak, satu butir Detail Penjualan + nama berkas.
- [ ] **Step 6:** suite penuh 0 fail; hentikan server pratinjau & kontainer DB uji yang saya jalankan; `docker compose up -d --build app`; `curl` `127.0.0.1:3400/js/pratinjau-cetak.js` → 200 dan `index.html` memuatnya.
- [ ] **Step 7: Commit** `Laporan: tab Detail Penjualan di layar, nota bisa diklik; changelog`.
