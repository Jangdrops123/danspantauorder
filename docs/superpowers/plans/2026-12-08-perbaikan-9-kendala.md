# Perbaikan 9 Kendala — Rencana Kerja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membereskan 9 kendala pemilik: bug opname/hapus barang/duplikat/laporan/struk, lalu paginasi, kotak cari, dan pengamanan isian.

**Architecture:** Bug diperbaiki di tempat asalnya (layanan + halaman). Paginasi = satu komponen layar `public/js/paginasi.js` + satu pembaca parameter server `src/halaman.js`; daftar besar dibagi di server (pola `{ total, halaman, perHalaman, baris }` yang sudah ada), sisanya dibagi di layar. Pengamanan isian = satu mekanisme di router (`mulai.js`) yang ditanyai sebelum pindah halaman.

**Tech Stack:** Node 22 + Express, PostgreSQL 17 (`db.prepare`), front-end JS polos (tanpa build), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-08-perbaikan-9-kendala-design.md`

## Global Constraints

- Urutan: bug dulu (3, 2, 8, 9, 7, 4), lalu 1, 5, 6.
- Aturan bisnis dan aturan hitung laporan tidak berubah; hanya bentuk baris laporan.
- Semua kueri lewat `db.prepare`, selalu di-`await`; `test/await-lengkap.test.js` harus hijau.
- Tes: `node --env-file=C:/Users/dansc/AppData/Local/Temp/claude/s/817450043821/scratchpad/uji.env --test <file>` (kontainer `pantau-uji-pg`, port 5433). Seluruh suite: ganti `<file>` dengan `test/*.test.js` (lewat Git Bash).
- Uji tampilan di server `pantau-pg-repro` (`.claude/launch.json`, port 3495, database `pantau_repro` = salinan data asli; akun uji `reproadmin`, sandi di scratchpad `sandi-repro.txt`). Jangan menyentuh database produksi Docker.
- Teks layar Bahasa Indonesia. Pesan pengamanan persis: `Ada isian yang belum disimpan. Tinggalkan halaman ini?`
- Paginasi: angka baris 1–500, bawaan 50, diingat per halaman di `localStorage` dengan kunci `perHalaman:<nama>`.
- Daftar yang dibagi di layar: batas server 500 (atau 300) dinaikkan ke 5.000.
- Kotak cari: maks. 280 px; di layar ≤ 600 px penuh.
- Struk: tegak, isi maks. 72 mm, di tengah.
- Commit per tugas, diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Tidak merge ke master.

## Review Focus

1. Paginasi server dipanggil **tanpa** `halaman` (beranda, Stok Masuk/Keluar, Barang Masuk, PO, kasir) → harus tetap mendapat seluruh daftar seperti sekarang. Tes di Task 8 dan 9.
2. `perHalaman` aneh dari URL (`0`, `-5`, `abc`, `99999`) → dijepit ke 1–500, tidak error. Tes di Task 7.
3. Laporan per toko: pesanan tanpa item tetap muncul (satu baris, Barang kosong) dan Total tidak terhitung dobel. Tes di Task 3.
4. Pengamanan isian: setelah Simpan berhasil, pindah halaman tidak lagi ditanya; batal pindah tidak memuat ulang halaman. Diuji di Task 12 (vm + browser).
5. Stok Barang: saringan + pencarian + halaman bekerja bersama, dan "pilih semua di halaman" hanya mencentang baris halaman itu. Tes di Task 8 + browser.

---

### Task 1: Stok Opname bisa dibuka lagi (no. 3)

**Files:** Modify `src/layanan-opname.js:96-99` · Test: `test/kunci-dokumen-alur.test.js` (tes `opname, lokasi, …` yang sudah ada)

- [ ] **Step 1: Tulis tes gagal** — di tes `opname, lokasi, jaga kasir, akun, peran, jurnal`, setelah `isiHitung`, tambahkan:
  ```js
  const d = await opname.detail(db, o, { lihatSistem: true });
  assert.deepStrictEqual(d.items.map((i) => [i.barang_id, i.hitung]), [[b, 4]]);
  ```
- [ ] **Step 2: Jalankan** `test/kunci-dokumen-alur.test.js` — Expected: FAIL `column "lokasi" does not exist`.
- [ ] **Step 3: Perbaiki ORDER BY** — ganti alias di ekspresi dengan subkueri asli: `ORDER BY (b.lokasi_id IS NULL), (SELECT l.kode FROM lokasi l WHERE l.id = b.lokasi_id), b.kode`.
- [ ] **Step 4: Jalankan lagi** — Expected: PASS.
- [ ] **Step 5: Commit** `Opname: detail sesi tidak error di PostgreSQL (urutan tanpa alias)`.

### Task 2: Hapus/Nonaktif barang terlihat hasilnya (no. 2)

**Files:** Modify `public/js/hal-stok.js` (saringan, `gambar`, `jalankanMassal`) · Uji: browser (port 3495)

- [ ] **Step 1:** Tambah opsi `<option value="nonaktif">Nonaktif</option>` di `#saring-stok` (khusus admin, setelah `tanpa_modal`).
- [ ] **Step 2:** Di `gambar()`, saringan bawaan membuang `!b.aktif`; saringan `nonaktif` menampilkan hanya `!b.aktif`.
- [ ] **Step 3:** `jalankanMassal` menulis pesan hasil (hijau/merah) **ke dalam `#bilah-massal`** sebagai baris di bawah tombol, dan bilah tetap tampil sampai ditutup atau pilihan berubah (bila `dipilih` kosong setelah berhasil, bilah tetap tampil berisi pesan saja + tombol Tutup). `#info-stok` tidak dipakai lagi untuk hasil massal.
- [ ] **Step 4: Verifikasi di browser**: gulir ke halaman 3, centang 1 barang stok ≠ 0 → Hapus → pesan merah terlihat di bilah yang menempel; Nonaktifkan barang lain → barang hilang dari daftar, muncul di saringan "Nonaktif"; Aktifkan dari sana → kembali.
- [ ] **Step 5: Commit** `Stok: barang nonaktif disembunyikan, hasil aksi massal tampil di bilah`.

### Task 3: Penjualan per Toko: Barang dan Qty terpisah (no. 8)

**Files:** Modify `src/layanan-laporan.js` (`laporanMarketplace`, ±315-335) · Test: `test/laporan-marketplace.test.js`

- [ ] **Step 1: Tes gagal** `marketplace satu baris per barang`:
  ```js
  const t = await toko(db, 'T', idP);
  const a = await pesanan(db, t, 300, {}, [['A', 2, 100], ['B', 1, 100]]);
  await pesanan(db, t, 50, {}, []); // tanpa item
  const l = await lap.laporan(db, 'marketplace', HARI);
  assert.deepStrictEqual(l.kolom.map((k) => k.judul), ['No. pesanan', 'Tanggal', 'Marketplace', 'Toko', 'Barang', 'Qty', 'Total', 'Status', 'Tanda']);
  const rows = l.baris.map((b) => [b.barang ?? null, b.qty ?? null, b.total ?? null]);
  assert.deepStrictEqual(rows.sort((x, y) => String(x[0]).localeCompare(String(y[0]))), [['A', 2, 300], ['B', 1, null], [null, null, 50]]);
  assert.strictEqual(l.total_baris, 3);
  assert.strictEqual(angka(l, 'Nilai bersih'), 350); // ringkasan tidak berubah
  ```
- [ ] **Step 2: Jalankan** — Expected: FAIL (kolom `Qty` belum ada).
- [ ] **Step 3: Implementasi** — rincian `FROM orders o LEFT JOIN order_items i ON i.order_id = o.id`, kolom `i.sku AS barang, i.jumlah AS qty`, `CASE WHEN i.id IS NULL OR i.id = (SELECT MIN(x.id) FROM order_items x WHERE x.order_id = o.id) THEN o.total END AS total`, urut `tanggal DESC, o.id, i.id`, `LIMIT ?` = `opsi.batas`; `total_baris` = jumlah baris yang sama tanpa LIMIT. Kolom `k('qty', 'Qty', 'angka')` setelah Barang. Format `rupiah` untuk `null` harus tampil kosong: di `isiSel` (`public/js/hal-laporan.js`) dan Excel (`bukuExcel`) nilai `null` → sel kosong (cek dulu; ubah hanya bila tampil `Rp0`/`0`).
- [ ] **Step 4: Jalankan** `test/laporan-marketplace.test.js` dan `test/laporan-filter.test.js` — Expected: PASS.
- [ ] **Step 5: Commit** `Laporan per toko: satu baris per barang, Qty terpisah`.

### Task 4: Penjualan per Perusahaan dengan pecahan per toko (no. 9)

**Files:** Modify `src/layanan-laporan.js` (`laporanMpPerusahaan`, ±274) · Test: `test/laporan-marketplace.test.js` (tes `mp per perusahaan`)

- [ ] **Step 1: Ubah tes** `mp per perusahaan`: dua toko di `idP` (T1 100, T1b 40) dan satu di `lain` (T2 300):
  ```js
  const l = await lap.laporan(db, 'mp-perusahaan', HARI);
  assert.deepStrictEqual(l.rekap.baris, [['PT Dua', 1, 300], ['Perusahaan Utama', 2, 140]]);
  assert.deepStrictEqual(l.baris.map((b) => [b.perusahaan, b.toko, b.pesanan, b.omzet]), [['PT Dua', 'T2', 1, 300], ['Perusahaan Utama', 'T1', 1, 100], ['Perusahaan Utama', 'T1b', 1, 40]]);
  ```
- [ ] **Step 2: Jalankan** — Expected: FAIL.
- [ ] **Step 3: Implementasi** — `rekap = { judul: 'Per perusahaan', kolom: Perusahaan/Pesanan/Omzet, baris: [[nama, n, omzet]] }`; rincian per (perusahaan, toko) `GROUP BY`, urut omzet perusahaan DESC, nama perusahaan, omzet toko DESC, nama toko. Kolom `k('perusahaan','Perusahaan'), k('toko','Toko'), k('pesanan','Pesanan','angka'), k('omzet','Omzet','rupiah')`. Ringkasan sama seperti sekarang. Pesanan tanpa toko → perusahaan `-`, toko `-`.
- [ ] **Step 4: Jalankan** file laporan-marketplace + laporan-filter — Expected: PASS.
- [ ] **Step 5: Commit** `Laporan per perusahaan: pecahan per toko`.

### Task 5: Struk thermal tegak dan di tengah (no. 7)

**Files:** Modify `public/js/hal-kasir.js:443-444` (CSS `cetakStruk`)

- [ ] **Step 1:** `@page { size: portrait; margin: 2mm; }` dan `body { margin: 0 auto; width: auto; max-width: 72mm; }`; isi lain tetap.
- [ ] **Step 2: Verifikasi** di browser: Riwayat Penjualan → Struk → jendela cetak: struk tegak, rata tengah; pratinjau cetak 58 mm dan 80 mm (pilihan ukuran kertas di dialog cetak) sama-sama di tengah.
- [ ] **Step 3: Commit** `Struk kasir: tegak dan di tengah untuk kertas 58/80 mm`.

### Task 6: Duplikat menyalin SKU, Kode Item, Barcode (no. 4)

**Files:** Modify `public/js/hal-stok.js:149-153` (`formBarangBaru`)

- [ ] **Step 1:** Hapus pengosongan: `const awal = asal;` dan perbarui komentar (SKU, Kode Item, Barcode disalin; harus diubah karena tidak boleh kembar). Judul tetap `Duplikasi dari …`.
- [ ] **Step 2: Verifikasi** di browser: Duplikasi DG00001 → ketiga isian terisi; Simpan tanpa ubah → pesan kembar; ubah SKU+Kode Item, kosongkan Barcode → tersimpan.
- [ ] **Step 3: Commit** `Duplikat barang: SKU, Kode Item, Barcode ikut tersalin`.

### Task 7: Komponen paginasi + pembaca parameter (no. 1, dasar)

**Files:** Create `src/halaman.js`, `public/js/paginasi.js` · Modify `public/index.html` (script setelah `inti.js`), `public/gaya.css` (kelas `.paginasi` sudah ada; tambah gaya kotak angka), rute pesanan/video/riwayat · Test: Create `test/paginasi.test.js`

**Interfaces — Produces:**
- `src/halaman.js`: `bacaHalaman(query) -> { halaman: number>=1, perHalaman: 1..500 }` (bawaan 1 / 50) dan `adaHalaman(query) -> boolean` (true bila `query.halaman` ada).
- `public/js/paginasi.js` (global): `perHalamanTersimpan(nama) -> number`, `simpanPerHalaman(nama, n) -> number` (dijepit), `potongHalaman(baris, halaman, perHalaman) -> { baris, total, halaman, jumlahHalaman }` (halaman dijepit), `pasangPaginasi(el, { nama, total, halaman, perHalaman, ubah(halaman, perHalaman) })` menggambar bilah sesuai Global Constraints dan memanggil `ubah` saat Sebelumnya/Berikutnya/Enter atau blur kotak (kotak → halaman 1).

- [ ] **Step 1: Tes gagal** `test/paginasi.test.js`:
  ```js
  const { bacaHalaman } = require('../src/halaman');
  test('bacaHalaman menjepit', () => {
    assert.deepStrictEqual(bacaHalaman({}), { halaman: 1, perHalaman: 50 });
    assert.deepStrictEqual(bacaHalaman({ halaman: '3', perHalaman: '20' }), { halaman: 3, perHalaman: 20 });
    for (const x of ['0', '-5', 'abc']) assert.strictEqual(bacaHalaman({ perHalaman: x }).perHalaman, 50);
    assert.strictEqual(bacaHalaman({ perHalaman: '99999' }).perHalaman, 500);
    assert.strictEqual(bacaHalaman({ halaman: '-2' }).halaman, 1);
  });
  // potongHalaman dimuat lewat vm seperti test/tabel-kartu.test.js (ctx dengan localStorage tiruan)
  test('potongHalaman', () => {
    const r = ctx.potongHalaman([1, 2, 3, 4, 5], 9, 2);
    assert.deepStrictEqual([[...r.baris], r.total, r.halaman, r.jumlahHalaman], [[5], 5, 3, 3]);
    assert.strictEqual(ctx.simpanPerHalaman('x', 0), 50);
    assert.strictEqual(ctx.perHalamanTersimpan('x'), 50);
    assert.strictEqual(ctx.simpanPerHalaman('x', 25), 25);
    assert.strictEqual(ctx.perHalamanTersimpan('x'), 25);
  });
  ```
- [ ] **Step 2: Jalankan** — Expected: FAIL (modul tidak ada).
- [ ] **Step 3: Implementasi** kedua file. Nilai tidak sah di `simpanPerHalaman` → 50; > 500 → 500.
- [ ] **Step 4: Pakai** `bacaHalaman` di rute `/order` (pesanan, `src/rute.js:255`), `/video-daftar` (`src/rute-video.js:29`), `/riwayat` (`src/rute-admin.js:67`) (layanannya sudah menerima `perHalaman`); ganti bilah buatan sendiri di `hal-pesanan.js`, `hal-video.js`, `hal-admin.js` (riwayat) dengan `pasangPaginasi` (nama `pesanan`, `video`, `riwayat`).
- [ ] **Step 5: Jalankan** `test/paginasi.test.js` + `test/rute-api.test.js` — Expected: PASS. Browser: Pesanan, isi kotak 20 → 20 baris, halaman 1; muat ulang → tetap 20.
- [ ] **Step 6: Commit** `Paginasi: komponen bersama dan jumlah baris bisa diketik`.

### Task 8: Stok Barang dibagi di server

**Files:** Modify `src/layanan-stok.js` (fungsi baru), `src/rute-stok.js:23`, `public/js/hal-stok.js` · Test: `test/tunggu.test.js` atau Create `test/stok-halaman.test.js`

**Interfaces:**
- Consumes: `bacaHalaman`, `adaHalaman` (Task 7), `pasangPaginasi`.
- Produces: `halamanStok(hasil, { saring, kategori, halaman, perHalaman }) -> { ...hasil, baris: halaman ini, total, halaman, perHalaman, kodeDus: string[] }` di `layanan-stok.js` (fungsi murni atas hasil `daftarStok`). `saring` ∈ `'' | kurang | menipis | minus | bundle | tanpa_modal | nonaktif`; `''` = semua yang aktif (sama dengan Task 2).

- [ ] **Step 1: Tes gagal** `halamanStok`: buat 3 barang aktif (A, B stok -1, C bundle) + 1 nonaktif (D); `daftarStok` lalu:
  ```js
  const h = (o) => stok.halamanStok(hasil, { halaman: 1, perHalaman: 2, ...o });
  assert.deepStrictEqual([h({}).total, h({}).baris.length], [3, 2]);
  assert.deepStrictEqual(h({ halaman: 2 }).baris.map((b) => b.kode), ['C']);
  assert.deepStrictEqual(h({ saring: 'nonaktif' }).baris.map((b) => b.kode), ['D']);
  assert.deepStrictEqual(h({ saring: 'minus' }).baris.map((b) => b.kode), ['B']);
  assert.deepStrictEqual(h({}).kodeDus.sort(), ['A', 'B']); // aktif, bukan bundle
  assert.strictEqual(h({}).ringkas.jenis, 3);
  ```
- [ ] **Step 2: Jalankan** — Expected: FAIL.
- [ ] **Step 3: Implementasi** `halamanStok`; rute `/stok`: bila `adaHalaman(req.query)` → `halamanStok(await daftarStok(...), { saring: req.query.saring, kategori: req.query.kategori, ...bacaHalaman(req.query) })`, selain itu jawaban lama tanpa perubahan.
- [ ] **Step 4: Halaman** `hal-stok.js`: kirim `cari, saring, kategori, halaman, perHalaman` ke server; buang penyaringan/pemotongan di layar; `barang(id)` mencari di `data.baris` (halaman ini cukup, tombol hanya ada di baris tampil); `isianProduk(b, data.kodeDus.map((kode) => ({ kode, aktif: 1 })), …)` atau ubah `isianProduk` menerima daftar kode — pilih yang paling kecil dan sesuaikan `stok-form.js` bila perlu. Bilah dengan `pasangPaginasi` (nama `stok`).
- [ ] **Step 5: Jalankan** tes baru + `test/tunggu.test.js test/cari-barang.test.js test/stok-golden.test.js` — PASS. Browser (Review Focus 5): cari "Aulet" + saring Minus + halaman 2 + pilih semua di halaman → hanya baris tampil dicentang; Stok Masuk & beranda tetap memuat.
- [ ] **Step 6: Commit** `Stok Barang: dibagi per halaman di server`.

### Task 9: Riwayat Keluar-Masuk, Kas, Riwayat Penjualan dibagi di server

**Files:** Modify `src/layanan-stok.js` (`semuaMutasi`), `src/layanan-kas.js` (`daftarMutasi`), `src/layanan-pos.js` (`daftarJual`), rute `src/rute-stok.js:24`, `src/rute-kas.js:15-18`, `src/rute-pos.js:75`, halaman `hal-mutasi.js`, `hal-kas.js`, `hal-kasir-riwayat.js` · Test: tambah di `test/stok-gerak.test.js`, `test/kasir-riwayat.test.js`, dan tes kas yang ada (`test/bersamaan-kas.test.js` atau file baru `test/kas-halaman.test.js`)

**Interfaces — Produces:** ketiga fungsi menerima opsi `halaman`, `perHalaman`; bila `halaman` diberikan → `LIMIT perHalaman OFFSET (halaman-1)*perHalaman` dan jawaban ditambah `total` (jumlah semua baris saringan). Tanpa `halaman` → perilaku lama persis (batas lama). `daftarJual` tetap mengembalikan array bila tanpa `halaman` (Laporan Kasir memakainya); dengan `halaman` → `{ baris, total }`.

- [ ] **Step 1: Tes gagal** per fungsi: 3 baris data, `{ halaman: 2, perHalaman: 2 }` → 1 baris, `total` 3; tanpa `halaman` → 3 baris, bentuk jawaban lama. Kas: `masuk`/`keluar` tetap dihitung atas 3 baris walau halaman berisi 1.
- [ ] **Step 2: Jalankan** — FAIL.
- [ ] **Step 3: Implementasi** fungsi + rute (`adaHalaman`/`bacaHalaman`) + tiga halaman memakai `pasangPaginasi` (nama `mutasi`, `kas`, `kasir-riwayat`), halaman kembali ke 1 saat saringan/cari berubah.
- [ ] **Step 4: Jalankan** tes yang disentuh + `test/laporan-offline.test.js` — PASS. Browser: ketiga halaman, ganti angka baris dan halaman.
- [ ] **Step 5: Commit** `Paginasi server: mutasi, kas, riwayat penjualan`.

### Task 10: Daftar lain dibagi di layar, batas 5.000

**Files:** Modify halaman + layanan berikut (minimum; tambah bila ditemukan daftar lain yang bisa > 50 baris di halaman utama, bukan dialog):

| Halaman | Layanan & batas sekarang |
|---|---|
| `hal-kasir-laporan.js` (Penjualan, Giliran jaga) | `layanan-pos.js` `daftarJual batas = 500` dipanggil rute laporan kasir |
| `hal-po.js` | `layanan-po.js:133` |
| `hal-terima.js` | `layanan-terima.js:62` LIMIT 300 |
| `hal-pengeluaran.js` | `layanan-pengeluaran.js:184` LIMIT 1000 |
| `hal-rijek.js` | `layanan-rijek.js:74` LIMIT 500 |
| `hal-tagihan.js`, `hal-retur-beli.js`, `hal-transfer.js`, `hal-pengajuan.js` | layanan masing-masing |
| `hal-pelanggan.js`, `hal-pemasok.js` | (cek batas) |
| `hal-laporan.js` rincian | `laporan batas = 500` untuk layar |

- [ ] **Step 1:** Naikkan batas server daftar di tabel ke 5.000 (konstanta di tiap layanan; jangan ubah urutan/saringan).
- [ ] **Step 2:** Tiap halaman: potong baris dengan `potongHalaman(baris, hal, perHalamanTersimpan(nama))` dan `pasangPaginasi` di bawah tabel; kembali ke halaman 1 saat saringan berubah. Nama = kunci menu halaman.
- [ ] **Step 3: Jalankan** seluruh suite — PASS. Browser: buka tiap halaman di tabel, tidak ada galat konsol; laporan rincian memakai bilah.
- [ ] **Step 4: Commit** `Paginasi layar untuk daftar lain, batas 5.000`.

### Task 11: Kotak cari ramping (no. 5)

**Files:** Modify `public/gaya.css` (setelah aturan `.baris > input` baris 192)

- [ ] **Step 1:** `.baris > input[id^="cari-"] { flex: 0 1 280px; max-width: 280px; }` dan `@media (max-width: 600px) { .baris > input[id^="cari-"] { flex: 1 1 100%; max-width: none; } }`. Kotak cari yang tidak di dalam `.baris` (cek `grep -rn 'id="cari-' public/js`) disamakan dengan membungkus atau menambah aturan yang setara.
- [ ] **Step 2: Verifikasi** browser lebar 1280 dan 375 di Stok, Pesanan, Laporan Kasir.
- [ ] **Step 3: Commit** `Kotak cari maks. 280 px`.

### Task 12: Pengamanan isian belum disimpan (no. 6)

**Files:** Create `public/js/jaga-isian.js` · Modify `public/index.html`, `public/js/mulai.js` (`pindah`), halaman form · Test: Create `test/jaga-isian.test.js` (vm)

**Interfaces — Produces (global):**
- `jagaIsian(adaIsian: () => boolean)` — mendaftarkan pemeriksa untuk halaman aktif (dihapus otomatis saat pindah halaman).
- `jagaForm(form: HTMLFormElement) -> () => void` — tandai kotor pada `input`/`change`; pemeriksanya `kotor && form.isConnected`; mengembalikan fungsi "sudah disimpan" (bersihkan tanda).
- `bolehTinggalkan() -> boolean` — true bila tak ada pemeriksa yang mengembalikan true, atau pengguna menyetujui `confirm('Ada isian yang belum disimpan. Tinggalkan halaman ini?')`.
- `lepasJagaan()` — dipanggil router setelah pindah halaman.

- [ ] **Step 1: Tes gagal** (vm, `confirm` tiruan menghitung panggilan):
  ```js
  ctx.jagaIsian(() => false); assert.strictEqual(ctx.bolehTinggalkan(), true); assert.strictEqual(tanya, 0);
  ctx.jagaIsian(() => true); jawab = false; assert.strictEqual(ctx.bolehTinggalkan(), false); assert.strictEqual(tanya, 1);
  ctx.lepasJagaan(); assert.strictEqual(ctx.bolehTinggalkan(), true);
  ```
- [ ] **Step 2: Jalankan** — FAIL.
- [ ] **Step 3: Implementasi** + `beforeunload` (bila ada pemeriksa true → `e.preventDefault()`). Router `pindah()`: simpan `hashSekarang`; di awal, bila `!bolehTinggalkan()` → `history.replaceState(null, '', hashSekarang)` lalu `return` (tidak memuat ulang); setelah lolos → `lepasJagaan()` sebelum `muat`.
- [ ] **Step 4: Pasang di halaman:** kasir (`jagaIsian(() => keranjang.length > 0)`), Stok Masuk/Keluar (`hal-stok-gerak.js`), Barang Masuk (`hal-terima.js`/`terima-scan.js`), Stok Opname (hasil hitung belum disimpan), PO, Pengajuan, Pengeluaran, Transfer, Retur (`hal-retur.js`, `hal-retur-beli.js`). Tiap Simpan berhasil memanggil fungsi "sudah disimpan" (atau form digambar ulang sehingga `isConnected` false).
- [ ] **Step 5: Jalankan** tes + seluruh suite — PASS. Browser: Stok Masuk isi 1 baris → klik menu Pesanan → konfirmasi; Batal → tetap, isian utuh; Simpan → klik menu → tanpa konfirmasi; kasir dengan keranjang → muat ulang tab → peringatan browser.
- [ ] **Step 6: Commit** `Pengamanan isian belum disimpan saat pindah halaman`.

### Task 13: Pasang ke produksi

- [ ] **Step 1:** Seluruh suite hijau (lihat Global Constraints).
- [ ] **Step 2:** Backup dulu: `docker compose exec -T app node alat/cadangan-pg.js`.
- [ ] **Step 3:** `docker compose up -d --build --wait app`; cek `docker compose logs app --tail 5` dan http://localhost:3400 → 200.
- [ ] **Step 4:** Laporkan ke pemilik apa yang perlu dicoba di produksi (opname, hapus barang, laporan, struk).
