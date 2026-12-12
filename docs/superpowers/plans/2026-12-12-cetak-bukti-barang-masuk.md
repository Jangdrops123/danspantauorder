# Cetak Bukti Rincian Barang Masuk — Rencana Kerja

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Setiap kedatangan barang (BM) bisa dicetak sebagai "Bukti Rincian Barang Masuk" A4 dari halaman PO dan halaman Barang Masuk, dengan barang di luar PO terlihat jelas.

**Architecture:** Server menambah `ke` (urutan kedatangan) di `terima.detail` dan membuka `GET /api/terima/:id` untuk izin PO/tagihan. Satu fungsi isi dokumen di file baru `public/js/bukti-terima.js` dipakai kedua halaman lewat `cetakDokumenMilik`. `htmlDokumen` mendapat aturan A4 dan anti-terbelah.

**Tech Stack:** Node/Express, PostgreSQL 17, JS polos di browser, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-12-cetak-bukti-barang-masuk-design.md`

## Global Constraints

- Judul dokumen persis: `Bukti Rincian Barang Masuk` (judul jendela: `Bukti Rincian Barang Masuk <nomor>`).
- Tanda barang persis: `Sesuai PO` / `Di Luar PO`; kolom Tanda hanya ada bila dokumen punya PO.
- Catatan bagian luar PO persis: `Tidak dipesan di PO. Pastikan ikut ditagih atau dikembalikan ke pemasok.`
- Status: `selesai` → `Sudah diposting`, `draf` → `Draf`, `batal` → `Dibatalkan`.
- Tanda tangan: `Penerima / Gudang`, `Pemeriksa`.
- Harga hanya tampil bila server mengirim `total_nilai` (aturan `bolehModal` yang ada).
- File sumber CRLF; semua teks dan komentar Bahasa Indonesia; commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tes hanya di DB uji (`uji-5434.env`).

## Review Focus

- Dokumen tanpa PO (sumber "lainnya"): tanpa baris "Untuk PO", "Kedatangan ke", kolom Tanda, bagian luar PO — ditest di Task 2.
- Pengguna tanpa izin harga: tidak ada kolom Harga/Subtotal maupun harga di bagian luar PO — ditest di Task 2.
- Teks isian pengguna (catatan, surat jalan, nama barang) berisi `<`: harus di-escape — ditest di Task 2.
- Dokumen BM yang dibatalkan tidak ikut dihitung `ke` dokumen sesudahnya — ditest di Task 1.
- Pengguna hanya izin kasir tetap ditolak `GET /api/terima/:id` — ditest di Task 1.

---

### Task 1: Server — `ke` dan izin baca

**Files:**
- Modify: `src/layanan-terima.js` (`detail`)
- Modify: `src/rute-gudang.js:72`
- Test: `test/po.test.js`, Create: `test/terima-rute.test.js`

**Interfaces:**
- Produces: `terima.detail(db, id)` → objek dengan `ke: number | null` (null bila tanpa `po_id`); `GET /api/terima/:id` untuk izin `barang-masuk`, `purchase-order`, `tagihan-pemasok`.

- [ ] **Step 1: Tes gagal di `test/po.test.js`** — `test('ke: urutan kedatangan per PO, dokumen batal tidak dihitung')`: buat PO A1×3; terima 1 (A1×1), terima 2 (A1×1), batalkan dokumen 1 via `terima.batal(db, d1, 'uji', 'salah')` (cek nama fungsi di layanan), terima 3 (A1×1). Assert `(await terima.detail(db, d2)).ke === 1`, `(await terima.detail(db, d3)).ke === 2`; dokumen tanpa PO → `ke === null`.
- [ ] **Step 2: Tes gagal `test/terima-rute.test.js`** — pola `kasir-riwayat-rute.test.js`: peran `PO Saja` izin `['purchase-order']`, peran `Kasir Uji` izin `['kasir']`; satu dokumen BM. Assert PO Saja → status 200 dan `isi.nomor` sama; Kasir Uji → status 403.
- [ ] **Step 3: Jalankan** `node --env-file=<uji-5434.env> --test test/po.test.js test/terima-rute.test.js` — Expected: 2 tes gagal (`ke` undefined, 403).
- [ ] **Step 4: Implementasi** — di `detail`: `t.ke = t.po_id && t.status !== 'batal' ? COUNT(*) FROM terima WHERE po_id = t.po_id AND status <> 'batal' AND id <= t.id : null` (dokumen batal: `null`). Rute: `butuh('barang-masuk', 'purchase-order', 'tagihan-pemasok')`.
- [ ] **Step 5: Jalankan ulang** — Expected: PASS.
- [ ] **Step 6: Commit** `Barang masuk: urutan kedatangan (ke) dan rincian boleh dibaca dari PO`.

### Task 2: Isi dokumen bersama

**Files:**
- Create: `public/js/bukti-terima.js`; Modify: `public/index.html` (script sesudah `gudang-bersama.js`)
- Test: Create `test/bukti-terima.test.js` (muat via `vm` dengan stub `esc`, `tgl`, `rp`)

**Interfaces:**
- Consumes: data `GET /api/terima/:id` (Task 1): `nomor, nomor_po, ke, tanggal, pemasok, referensi, catatan, status, items[{kode, nama, lokasi, jumlah, harga?, luar_po}], total_pcs, total_nilai?, perusahaan_id`.
- Produces: `isiBuktiTerima(d) -> string` (HTML isi, sudah di-escape) dan `cetakBuktiTerima(d) -> void` (= `cetakDokumenMilik(d.perusahaan_id, 'Bukti Rincian Barang Masuk ' + (d.nomor || ''), isiBuktiTerima(d))`).

- [ ] **Step 1: Tes gagal** `test/bukti-terima.test.js`, stub `esc` (escape `<>&"`), `tgl = (x) => x`, `rp = (n) => 'Rp' + n`:
  - Dengan PO + harga, item `A1` (luar_po false, 34) dan `X9` (luar_po true, 6, harga 1000): HTML memuat `ke-1`, `Sudah diposting`, `Sesuai PO`, `Di Luar PO`, `Barang di Luar PO`, catatan persis Global Constraints, `Sesuai PO 1 · Di Luar PO 1`, `Sesuai PO 34 · Di Luar PO 6`, `Harga`, `Penerima / Gudang`, `Pemeriksa`, `<thead>`.
  - Tanpa PO (`nomor_po: null, ke: null`, tanpa `total_nilai`): tidak memuat `Sesuai PO`, `Barang di Luar PO`, `Kedatangan`, `Harga`.
  - Catatan `<b>x</b>` muncul sebagai `&lt;b&gt;x`.
- [ ] **Step 2: Jalankan** `node --test test/bukti-terima.test.js` — Expected: FAIL (`isiBuktiTerima` tidak ada).
- [ ] **Step 3: Implementasi** `isiBuktiTerima` — `<dl>` (Nomor, Untuk PO + Kedatangan ke-N bila PO, Tanggal datang, Pemasok, Surat jalan / nota, Catatan, Status); tabel dengan `<thead>` (No, Kode, Nama barang, Lokasi, [Tanda], Jumlah, [Harga beli, Subtotal]) dan baris Total; bagian luar PO bila ada; ringkasan; `<div class="ttd">` dua kolom. Tanpa foto (`kodeBerfoto` tidak dipakai).
- [ ] **Step 4: Jalankan** — Expected: PASS.
- [ ] **Step 5: Commit** `Isi dokumen Bukti Rincian Barang Masuk`.

### Task 3: Pasang di halaman + A4

**Files:**
- Modify: `public/js/hal-po.js` (jendela "Barang datang ke-N" dan menu Cetak), `public/js/hal-terima.js:279` (`cetak-terima` → `cetakBuktiTerima(d)`), `public/js/gudang-bersama.js` (`htmlDokumen` CSS)

**Interfaces:**
- Consumes: `cetakBuktiTerima(d)` (Task 2), `GET /api/terima/:id` (Task 1). `p.penerimaan[n].id` sudah ada dari `/api/po/:id`.

- [ ] **Step 1:** `hal-po.js` — jendela ke-N mendapat tombol `Cetak` (`id="cetak-bm"`); menu Cetak mendapat `<button class="tombol" data-cetak-bm="<n>">Bukti barang masuk ke-<n+1></button>` per penerimaan. Keduanya: `cetakBuktiTerima(await api('/terima/' + t.id))`, galat ke `galat-po` lewat `pasangAksi`-gaya try/catch.
- [ ] **Step 2:** `hal-terima.js` — tombol `Cetak` memanggil `cetakBuktiTerima(d)`; hapus isi cetak lama.
- [ ] **Step 3:** `htmlDokumen` CSS tambah: `@page { size: A4; margin: 12mm }`, `thead { display: table-header-group }`, `tr, .ttd, dl { break-inside: avoid }`, `@media print { body { margin: 0 } }` (ganti `margin: 10mm` karena `@page` sudah memberi margin).
- [ ] **Step 4: Tes penuh** — DB uji, `node --env-file=<uji-5434.env> --test --test-reporter=tap test/*.test.js` — Expected: fail 0.
- [ ] **Step 5: Cek layar** (preview `pantau-layar-e2e`, akun uji): PO dengan 2 kedatangan, salah satunya ada barang di luar PO → klik Rincian → Cetak, dan menu Cetak → "Bukti barang masuk ke-2": jendela cetak berisi kop, ke-N, tanda, bagian luar PO, ringkasan; tidak ada error console. Halaman Barang Masuk → Cetak memberi dokumen yang sama.
- [ ] **Step 6: Commit** `Cetak Bukti Rincian Barang Masuk dari halaman PO dan Barang Masuk; cetak A4 rapi`, lalu pasang `docker compose up -d --build app` dan cek HTTP 200.

### Task 4: Formulir Barang Masuk — satu tabel terpadu

**Files:**
- Modify: `src/layanan-po.js` (`terbuka`: item tambah `dipesan`, `diterima`), `public/js/terima-scan.js`, `public/js/hal-terima.js` (`tampilForm`)
- Test: `test/po.test.js`, `test/terima-scan.test.js`

**Interfaces:**
- Produces: `po.terbuka()` item `{ kode, jumlah /*sisa*/, dipesan, diterima, harga? }`; `tandaPo(p, kode, jumlah)` → `{ luar, lebih, kurang, sesuai }`; `lencanaPo(t)` → `Di Luar PO` (s-batal) / `lebih N dari sisa PO` (s-retur) / `kurang N` (s-packing) / `Sesuai PO` (s-selesai) / `''`.
- `pasangScanPo({ form, badan, barisHtml, poTerbuka, daftarBarang, hitung })` tetap, tanpa tabel dan tanpa kotak luar PO; mengembalikan `{ aktif, segarkan }`.

- [ ] **Step 1: Tes gagal** — `test/po.test.js` (tes `kode_po…`): `p.items[0]` untuk B1 punya `dipesan === 1`, `diterima === 0`. `test/terima-scan.test.js`: `t(p, 'B1', 1)` → `{ luar: false, lebih: 0, kurang: 0, sesuai: true }`; PO `{ items: [{ kode: 'B1', jumlah: 3 }] }`, `t(p, 'B1', 1)` → `kurang: 2, sesuai: false`; `t(p, 'C1', 1)` → `sesuai: false`; `t(null, …)` semua false/0; `lencanaPo({ sesuai: true })` cocok `/s-selesai">Sesuai PO</`, `lencanaPo({ kurang: 2 })` cocok `/s-packing">kurang 2</`. Ubah assert deepStrictEqual lama mengikuti bentuk baru.
- [ ] **Step 2: Jalankan** kedua tes — Expected: FAIL.
- [ ] **Step 3: Implementasi** `terbuka` dan `tandaPo` / `lencanaPo` (kurang = sisa − jumlah bila 0 < jumlah < sisa; jumlah 0/kosong → tanpa tanda).
- [ ] **Step 4: Jalankan** — Expected: PASS. Commit `Barang masuk: data dipesan/diterima di PO terbuka; tanda Sesuai PO dan kurang`.
- [ ] **Step 5: Formulir** (`hal-terima.js`):
  - Hapus `#ringkas-po`/`tampilRingkasPo`. `barisHtml(it)` membawa `data-po="1"` untuk baris dari PO, sel Dipesan/Sudah datang/Sisa (`-` bila bukan barang PO), isian jumlah, harga + `<small class="redup harga-po">` bila beda dari `it.harga_po`, sel Subtotal, sel `.tanda-po`.
  - Kolom PO dan Tanda disembunyikan lewat kelas pada `<table>` (mis. `tanpa-po`) saat PO tidak dipilih; `pakaiPo` mengganti kelas itu.
  - `kumpulkan()` melewati baris `data-po` dengan jumlah kosong/0 (menggantikan filter mode scan).
  - `hitung()` mengisi Subtotal, tanda, keterangan harga PO, dan ringkasan sesuai spec.
- [ ] **Step 6: Panel scan** (`terima-scan.js` + markup di `hal-terima.js`): panel jadi bilah di atas tabel (tombol `Scan barang` / `Selesai scan` + kotak scan + pesan); hapus `#tabel-scan-po`, `#cari-luar-po`, `#tambah-luar-po`, `gambar()` tabel. Baris baru dari scan memakai `barisHtml` dengan data PO bila barang ada di PO.
- [ ] **Step 7: Tes penuh + cek layar** (1600 px dan 375 px): pilih PO → baris PO terisi sisa; scan B1 dua kali cepat → +1; scan X9 → baris Di Luar PO; ketik C2 lebih dari sisa → `lebih 1 dari sisa PO`; kosongkan satu baris PO → tidak ikut tersimpan; ubah harga → `PO: Rp…`; posting → persetujuan harga muncul; tanpa PO → kolom PO tersembunyi; tidak ada error console.
- [ ] **Step 8: Commit** `Barang masuk: isi PO, scan, dan daftar barang jadi satu tabel`, pasang ulang dan cek HTTP 200.
