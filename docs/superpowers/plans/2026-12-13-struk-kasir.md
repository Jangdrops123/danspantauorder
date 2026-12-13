# Struk Kasir 80/58 mm Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tombol Struk membuka pratinjau struk (80 / 58 mm) dengan tombol gabungan Cetak Struk ▾. Hasil cetak / PDF pas sepanjang struk, dan struk bisa diunduh sebagai PNG.

**Architecture:**
- File baru `public/js/struk.js` berisi `htmlStruk` (murni), `namaFileStruk` (murni), dan `cetakStruk` (pratinjau, cetak, PNG).
- `cetakStruk` yang lama dihapus dari `hal-kasir.js`. Ketiga pemanggil tidak berubah.
- Cetak lewat jendela kecil yang hanya berisi struk. Tinggi struk diukur, lalu ditulis sebagai ukuran `@page`.
- PNG memakai SVG foreignObject → kanvas, seperti `kirimGambarDokumen`.

**Tech Stack:** JavaScript biasa (classic script), `node:test` + `vm`.

**Spec:** `docs/superpowers/specs/2026-12-13-struk-kasir-design.md`

## Global Constraints

- Lebar: `80` (bawaan) atau `58` mm, disimpan di `localStorage` dengan kunci `dpo_lebar_struk`.
- Cetak: `@page { size: <lebar>mm <tinggi+4>mm; margin: 2mm }` dengan tinggi diukur. Jangan pernah `auto`.
- `html, body { width: <lebar-4>mm; margin: 0 }`.
- Huruf `"Courier New", monospace`, warna `#000`.
- PNG: skala 2, latar putih, lebar kertas (`lebar / 25.4 * 96` px), nama `Struk_<nomor>.png`, di mana `/` dan karakter tidak sah menjadi `-`.
- Isi struk sama seperti sekarang: kop usaha dan toko, nomor, waktu · kasir, pelanggan, DIBATALKAN, barang, jumlah barang, TOTAL, cara bayar, Kembali bila tunai, catatan, "Terima kasih".
- Pemanggil tetap `cetakStruk(f)`. Tanpa dependensi baru. `struk.js` di bawah 400 baris.
- Teknis: CRLF dipertahankan. Commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Branch `sinkron`, tanpa push.

## Review Focus

1. **Nama barang sangat panjang** di 58 mm terbungkus ke baris berikut, tidak terpotong dan tidak melebar keluar kertas. (Task 1: CSS `word-break: break-word`; dicek di layar pada Task 2.)
2. **Nama barang atau catatan berisi `<` / `&`** tampil apa adanya. (Task 1: tes esc.)
3. **Pop-up diblokir** → pesan `beritahu`, tanpa galat. (Task 2: jalur `!j`.)
4. **Menu ▾ terbuka lalu pratinjau ditutup** → pendengar klik di dokumen tidak tertinggal. (Task 2: pendengar dipasang di dalam kotak dialog saja.)
5. **Nomor nota berisi `/`** (`POS/2026/12/0012`) → nama file `Struk_POS-2026-12-0012.png`. (Task 1: tes.)

---

### Task 1: `htmlStruk` dan `namaFileStruk`

**Files:**
- Create: `public/js/struk.js`
- Modify: `public/index.html` — `<script src="js/struk.js"></script>` sesudah `gudang-bersama.js`
- Test: `test/struk.test.js`

**Interfaces:**
- Produces:
  - `htmlStruk(f, lebar: 80|58, usaha: string) → string` mengembalikan `<style>` dan isi struk. Pembungkusnya `<div class="struk lebar-<lebar>">`.
  - `namaFileStruk(nomor: string) → string`.
- `f` berbentuk seperti hasil `/api/pos/jual/:id`: `nomor, waktu, kasir, toko, pelanggan, batal_pada, items[{nama, jumlah, harga}], total_qty, total, nama_cara, cara_bayar, dibayar, kembali, catatan`.

- [ ] **Step 1: Tes gagal** — `test/struk.test.js` memuat `struk.js` via `vm` dengan stub `esc`, `tgl`, `rp` (seperti `bukti-terima.test.js`).
  - `htmlStruk: isi lengkap, tunai` — dengan `items: [{ nama: 'Aulet', jumlah: 2, harga: 15000 }]`, `cara_bayar: 'tunai'`, `kembali: 5000`. HTML memuat `'POS/2026/12/0012'`, `'Aulet'`, `'2 x Rp15000'`, `'Rp30000'`, `'TOTAL'`, `'Kembali'`, `'Terima kasih'`, `'lebar-80'`.
  - `htmlStruk: non-tunai tanpa Kembali, batal tampil` — `cara_bayar: 'qris'`, `batal_pada: '2026-12-13'` → tidak memuat `'Kembali'`, memuat `'DIBATALKAN'`; `htmlStruk(f, 58, 'X')` memuat `'lebar-58'`.
  - `htmlStruk: nama barang dan catatan di-esc` — nama `'<b>A&B</b>'` → memuat `'&lt;b&gt;A&amp;B'` dan tidak memuat `'<b>A&B'`.
  - `namaFileStruk` — `namaFileStruk('POS/2026/12/0012') === 'Struk_POS-2026-12-0012.png'` dan `namaFileStruk('A:B*C') === 'Struk_A-B-C.png'`.
- [ ] **Step 2: Jalankan, pastikan gagal.** `node --test --test-reporter=tap test/struk.test.js` → Expected: FAIL, ENOENT `struk.js`.
- [ ] **Step 3: Tulis `htmlStruk` dan `namaFileStruk`** di `struk.js`.
  - `<style>` di-scope ke `.struk`: monospace `#000`, latar putih, `width: <lebar-4>mm`, `font-size` 12 px untuk 80 mm dan 10.5 px untuk 58 mm.
  - `td` diberi `word-break: break-word`.
  - Garis `hr` putus-putus, TOTAL tebal.
  - Setiap barang: baris nama (`colspan=2`), lalu `qty x harga` | subtotal rata kanan.
  - `namaFileStruk` mengganti `/[\\/:*?"<>|\s]+/g` menjadi `-`.
- [ ] **Step 4: Tambah `<script>` di `index.html`.**
- [ ] **Step 5: Jalankan tes.** Expected: PASS.
- [ ] **Step 6: Commit.** Pesan: "Struk: isi HTML 80/58 mm dan nama file PNG".

### Task 2: Pratinjau, cetak, PNG; ganti `cetakStruk` lama

**Files:**
- Modify: `public/js/struk.js` — tambah `cetakStruk(f)`
- Modify: `public/js/hal-kasir.js` — hapus `cetakStruk` lama beserta komentarnya
- Modify: `public/gaya.css` — `.tombol-gabung`, `.menu-gabung`, `.wadah-struk`

**Interfaces:**
- Consumes: `htmlStruk`, `namaFileStruk` (Task 1); `bukaDialog`, `tutupDialog`, `beritahu`, `kepalaCetak`, `skalaGambar` (sudah ada).
- Produces: `cetakStruk(f) → void` dengan nama yang sama seperti sebelumnya.

- [ ] **Step 1: `cetakStruk(f)` membuka `bukaDialog`.**
  - Isi dialog:
    - kepala "Struk <nomor>" dengan tombol Tutup;
    - pilihan radio `80 mm` / `58 mm` (nilai dari `localStorage`, bawaan 80);
    - `.wadah-struk` (latar abu gelap, padding, gulir, struk di tengah) berisi `htmlStruk(...)`;
    - tombol gabungan: `<div class="tombol-gabung"><button class="tombol utama" id="cetak-struk">Cetak Struk</button><button class="tombol utama" id="menu-struk" aria-haspopup="menu" aria-expanded="false">▾</button><div class="menu-gabung" role="menu" hidden>` berisi dua tombol: "Cetak / Save PDF" dan "Simpan Gambar (PNG)".
  - Ganti lebar → simpan ke `localStorage`, gambar ulang isi `.wadah-struk`.
  - Klik ▾ membuka/menutup menu. Klik di mana pun di dalam `#isi-dialog` selain ▾ menutupnya. Esc saat menu terbuka menutup menu saja (pendengar `keydown` di `#isi-dialog`, `stopPropagation`).
  - Usaha: `kepalaCetak(f.perusahaan_id).nama`, atau `[data-nama-usaha]`, seperti kode lama.
- [ ] **Step 2: Fungsi cetak di dalam `cetakStruk`.**
  - `window.open('', '_blank', 'width=380,height=640')`. Kalau `null`, `beritahu` dengan pesan lama.
  - Tulis dokumen berisi `htmlStruk` dan `html,body{margin:0}`.
  - Sesudah `load`, ukur `document.body.scrollHeight` (px → mm: `× 25.4 / 96`), sisipkan `<style>@page{size:<lebar>mm <ceil(tinggi)+4>mm;margin:2mm}</style>`, lalu `focus()` dan `print()`.
- [ ] **Step 3: Fungsi PNG di dalam `cetakStruk`.**
  - Lebar px = `Math.round(lebar / 25.4 * 96)`.
  - Ukur tinggi pada salinan struk di `iframe` tersembunyi, seperti `kirimGambarDokumen`.
  - SVG foreignObject → `Image` → kanvas skala 2 (`skalaGambar(lebarPx, tinggi) || 1`), latar putih.
  - `toBlob`, lalu unduh `<a download=namaFileStruk(f.nomor)>`. Galat → `beritahu(err.message)`.
- [ ] **Step 4: Hapus `cetakStruk` lama dari `hal-kasir.js`** dan tambah CSS:
  - `.tombol-gabung{display:inline-flex;position:relative}`, dengan sudut tombol menyatu dan `#menu-struk` diberi garis pemisah kiri.
  - `.menu-gabung` diposisikan `absolute`, `right:0;top:100%`, berlatar `var(--panel)` dengan garis tepi; butirnya satu per baris.
  - `.wadah-struk{background:#2a2f3a;padding:14px;border-radius:10px;max-height:60vh;overflow:auto;display:flex;justify-content:center}`.
- [ ] **Step 5: Cek sintaks dan tes.**
  - `node --check public/js/struk.js public/js/hal-kasir.js` → tanpa galat.
  - `grep -n "function cetakStruk" public/js/*.js` → hanya `struk.js`.
  - Suite penuh → semua lulus.
- [ ] **Step 6: Commit.** Pesan: "Struk kasir: pratinjau 80/58 mm, tombol Cetak Struk ▾, cetak pas sepanjang struk, simpan PNG".

### Task 3: Cek layar dan pasang

- [ ] **Step 1: Preview `pantau-layar-e2e`.**
  - Buat satu penjualan kasir uji lewat API; satu barang bernama sangat panjang.
  - Buka Riwayat Penjualan → Struk. Pastikan:
    - pratinjau tampil dengan 80 mm terpilih;
    - pindah ke 58 mm mengubah lebar kartu;
    - ▾ membuka menu dan klik di luar menutupnya.
  - Cegat `window.open` untuk mengambil HTML cetak. Pastikan ada `@page{size:80mm <angka>mm` dan tinggi > 0.
  - Simpan PNG: pastikan berkas `Struk_…png` terbentuk, dengan memeriksa ukuran kanvas.
  - Cek tampilan 375 px dan console tanpa galat.
- [ ] **Step 2: Pasang.** `docker compose up -d --build app`. Pastikan `/js/struk.js` tersaji.
- [ ] **Step 3: Tambah satu butir ke CHANGELOG 3.4.0, bagian Diubah.** Commit.
