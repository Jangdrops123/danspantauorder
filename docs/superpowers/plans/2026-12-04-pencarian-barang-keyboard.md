# Pencarian Barang dengan Keyboard — Rencana Implementasi

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Satu kolom pencarian barang yang bisa dipakai penuh dengan keyboard, dipasang di Pengajuan, PO, Retur ke Pemasok, Barang Masuk, Transfer, dan Rijek.

**Architecture:** Berkas baru `public/js/cari-barang.js` (skrip biasa, fungsi global seperti berkas lain di `public/js/`) berisi penyaring murni `saringBarang`, pop-up `pasangCariBarang`, dan perekat ke tabel isian `pasangCariKeTabel`. Logika Enter / ↑↓ / gulir diambil dari pencarian Kasir (`public/js/hal-kasir.js:128-170`); Kasir sendiri tidak diubah.

**Tech Stack:** Vanilla JS di browser, CSS `public/gaya.css`, uji `node --test` dengan `node:vm` untuk fungsi murni.

**Spec:** `docs/superpowers/specs/2026-12-04-pencarian-barang-keyboard-design.md`

## Global Constraints

- Tanpa perubahan database dan rute server.
- Pop-up: muncul saat **Enter**, maks **10 baris terlihat** (tinggi baris `.baris-saran` = 56px → `max-height: 560px`), gulir otomatis ke pilihan.
- **↑/↓** pindah pilihan, **Enter** pilih, **Esc** tutup. Kode/barcode persis sama → langsung dipilih tanpa pop-up.
- Setelah memilih: kursor kembali ke kolom pencarian. **Tab** dari pencarian → Qty barang terakhir dipilih; Tab → Harga (urutan alami); **Enter** di Qty/Harga → kembali ke pencarian (tidak mengirim form).
- Qty/Harga: ↑/↓ dan roda mouse **tidak** mengubah angka.
- Barang yang sudah ada di tabel dipilih lagi → tidak ada baris baru; kursor ke Qty baris itu.
- Kasir tidak diubah. Tombol "+ Baris" dan "Isi dari file" tetap.
- Teks layar berbahasa Indonesia.

## Review Focus

1. Enter di kolom pencarian / Qty tidak boleh mengirim form (semua form ini `<form>` dengan tombol submit). Diperiksa di Task 2–4 langkah browser.
2. Pencarian beda huruf besar/kecil dan spasi ganda tetap ketemu ("AULET  40"). Uji: Task 1 `tidak peka huruf dan spasi`.
3. Barang yang sama dipilih dua kali → satu baris. Diperiksa di Task 2 langkah browser.
4. Daftar berubah setelah form dibuka (Transfer: daftar muncul setelah memilih pengirim) → pencarian memakai daftar terbaru (opsi `barang` berupa fungsi). Diperiksa di Task 4.
5. Lebih dari 10 hasil → pilihan ke-11 tetap terlihat (tergulir). Diperiksa di Task 2 langkah browser.

---

### Task 1: Komponen `cari-barang.js`

**Files:**
- Create: `public/js/cari-barang.js`, `test/cari-barang.test.js`
- Modify: `public/index.html` (muat `js/cari-barang.js` sebelum `js/pembelian-bersama.js`), `public/gaya.css`

**Interfaces:**
- Produces: `saringBarang(daftar, teks) -> { persis: Barang|null, saran: Barang[] }` — `Barang = { kode, nama?, barcode?, stok? }`. `persis` = barcode atau kode sama persis (tidak peka huruf, spasi dirapikan). `saran` = semua kata cocok di `kode + nama + barcode`, maks 50.
- Produces: `pasangCariBarang(input, { barang: () => Barang[], pilih: (b) => void }) -> { tutup() }` — pop-up `.kasir-saran.saran-barang` disisipkan setelah input (pembungkus `.kasir-cari`); tiap baris `.baris-saran` menampilkan kode, Kode Item bila beda, barcode, stok bila ada. Klik baris juga memilih. Tidak ada hasil → pesan kecil "Barang tidak ditemukan." di bawah input.
- Produces: `pasangCariKeTabel(input, badan, { barang, tambahBaris: (b) => HTMLTableRowElement|HTMLElement, kodeBaris: (tr) => string })` — memakai `pasangCariBarang`; mengatur Tab/Enter/↑↓/roda sesuai Global Constraints untuk `input[type=number]` di dalam `badan`; baris yang sudah ada (dibandingkan lewat `kodeBaris`, tidak peka huruf) tidak ditambah lagi.

- [ ] **Step 1: Tulis uji gagal** `test/cari-barang.test.js` — muat berkas dengan `vm.runInNewContext(fs.readFileSync('public/js/cari-barang.js','utf8'), ctx)` lalu panggil `ctx.saringBarang`:
  `persis dari barcode` (`[{kode:'Aulet Cream 40', barcode:'899001'}]`, teks `' 899001 '` → `persis.kode === 'Aulet Cream 40'`);
  `tidak peka huruf dan spasi` (teks `'AULET  40'` → `saran.length === 1`, `persis === null`);
  `beberapa kata di kode dan nama` (`{kode:'Chx Merah 39', nama:'DG001'}`, teks `'merah dg001'` → 1);
  `maks 50` (60 barang "A n", teks `'a'` → 50).
- [ ] **Step 2:** `npm test` → FAIL (berkas belum ada).
- [ ] **Step 3:** Implementasi. Fungsi lain di berkas boleh menyentuh `document` hanya saat dipanggil (agar bisa dimuat di `vm`). CSS: `.saran-barang { max-height: 560px; overflow-y: auto; }`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `git commit -m "Komponen pencarian barang dengan keyboard"`

### Task 2: Pengajuan, PO, Retur ke Pemasok

**Files:** Modify `public/js/pembelian-bersama.js` (`pasangIsianBarang`), `src/rute-pembelian.js:24` (`kodeBarang` ikut kirim `nama`, `barcode`)

**Interfaces:** Consumes `pasangCariKeTabel` (Task 1). `pasangIsianBarang` tetap mengembalikan `{ kumpulkan, isi, tambah }`.

- [ ] **Step 1:** Di atas tabel: `<div class="kasir-cari"><input data-cari-barang placeholder="Cari barang: SKU / Kode Item / barcode, lalu Enter" aria-label="Cari barang"></div>`. Hapus `<datalist>` dan atribut `list` di kolom kode baris. `tambahBaris` = sisip baris baru berisi kode (ganti baris kosong pertama bila ada), jalankan `isiSaran` dan `hitung`.
- [ ] **Step 2:** `kodeBarang` di `rute-pembelian.js` mengirim `{ kode, nama, barcode, stok }`.
- [ ] **Step 3:** `npm test` → PASS (tidak ada uji yang rusak).
- [ ] **Step 4: Browser** (server uji, data kosong + ≥ 15 barang): di PO baru — ketik "uji", Enter → pop-up ≤ 10 baris terlihat, ↓ 11 kali → pilihan ke-11 terlihat; Enter → baris masuk, kursor di pencarian; Tab → Qty; ketik 12; ↑ tidak mengubah angka; Tab → Harga; Enter → kembali ke pencarian dan form **tidak** terkirim; pilih barang yang sama → tidak ada baris baru, kursor di Qty-nya; scan/ketik barcode persis → langsung masuk. Ulangi singkat di Pengajuan dan Retur.
- [ ] **Step 5: Commit** `git commit -m "Pencarian keyboard di Pengajuan, PO, Retur ke Pemasok"`

### Task 3: Barang Masuk

**Files:** Modify `public/js/hal-terima.js` (tabel `#baris-terima` baris 60–103, kolom "Barang di luar PO" baris 87–90)

- [ ] **Step 1:** Tambah kolom pencarian di atas tabel "Daftar barang", pakai `pasangCariKeTabel` dengan `barisHtml` yang ada; hapus `datalist#daftar-kode` dan `list=` di baris.
- [ ] **Step 2:** "Barang di luar PO": `pasangCariBarang(#cari-luar-po, { pilih })` di mana `pilih` mengisi input lalu menjalankan aksi tombol `#tambah-luar-po` yang ada; hapus `datalist#daftar-luar-po` dan pengisiannya.
- [ ] **Step 3: Browser:** barang masuk baru tanpa PO → alur Tab/Enter seperti Task 2; dengan PO → "Barang di luar PO" bisa dicari dan ditambah dengan Enter.
- [ ] **Step 4: Commit** `git commit -m "Pencarian keyboard di Barang Masuk"`

### Task 4: Transfer dan Rijek

**Files:** Modify `public/js/hal-transfer.js` (form permintaan baris 50–100), `public/js/hal-rijek.js` (form baris 62–75)

- [ ] **Step 1:** Transfer: simpan daftar stok pengirim di variabel (sekarang hanya mengisi `datalist#daftar-kode-transfer` baris 79–80); kolom pencarian di atas `#baris-transfer` memakai `pasangCariKeTabel` dengan `barang: () => daftarPengirim` dan `tambahBaris` memakai `barisBarang()`; hapus datalist.
- [ ] **Step 2:** Rijek: `pasangCariBarang(f.kode, { barang: () => barang, pilih: (b) => { f.kode.value = b.kode; f.jumlah.focus(); } })`; hapus datalist.
- [ ] **Step 3: Browser:** Transfer (butuh 2 perusahaan di data uji) — pilih pengirim, cari, Enter, Tab ke Jumlah; ganti pengirim → hasil pencarian ikut berganti. Rijek — cari, Enter → kode terisi, kursor di Jumlah.
- [ ] **Step 4:** `npm test` → PASS. **Commit** `git commit -m "Pencarian keyboard di Transfer dan Rijek"`

---

## Revisi 5 Desember 2026: aturan Kasir (branch `revisi/cari-barang`)

**Files:** `public/js/cari-barang.js`, `public/gaya.css`, `test/cari-barang.test.js`

- [x] **Uji gagal → lulus:** `tampilan pilihan seperti kasir` (`labelSaran({kode:'DG001', nama:'Sepatu Aulet', barcode:'899'})` → `{ judul: 'Sepatu Aulet', bawah: 'DG001 · 899' }`; pelanggan tanpa nama → judul = kode); `barang yang sama lagi = jumlah +1` (`tambahSatu`: '4' → '5' + event `input`; '' → '1').
- [x] `pasangCariKeTabel.pilih`: baris baru dengan Qty kosong → `tambahSatu` (jadi 1); baris yang sudah ada → `tambahSatu` (+1); kursor tetap di pencarian. Qty = input angka pertama yang tidak readonly (Jumlah di PO / Pengajuan / Retur, Barang Masuk, Transfer).
- [x] `pasangCariBarang`: Esc tanpa pop-up mengosongkan input (event `input` dikirim supaya pemakai seperti pemilih pelanggan ikut reset); tidak ketemu → `bunyi('tolak')`; baris pilihan memakai `labelSaran`.
- [x] CSS: `.kasir-saran` `max-height: 280px` (5 × 56 px) untuk Kasir dan semua form; aturan `.saran-barang` terpisah dihapus.
- [x] Browser: PO — scan barcode 1×/2× + pilih dari daftar → Qty 1/2/3; Esc mengosongkan; "zzz" → pesan. Kasir — 8 hasil, 5 terlihat, ↓ 6× → baris ke-7 tetap terlihat.
- [x] `npm test` PASS → commit → CHANGELOG.

## Revisi 5 Desember 2026: tombol Kasir di halaman Pembelian (branch `revisi/cari-barang`)

**Files:** `public/js/cari-barang.js` (`pasangCariKeTabel`), `public/js/pembelian-bersama.js`, `public/js/hal-terima.js` (petunjuk), `public/gaya.css` (`.isian-terpilih`)

- [x] `pasangCariKeTabel`: keydown di kotak cari (pop-up tertutup, kotak kosong) → ↑/↓ pilih baris berisi kode, angka / Backspace ubah input angka pertama, Delete klik `[data-buang]` baris itu, Esc lepas pilihan. Pilihan dilepas saat barang dipilih atau kotak cari diketik.
- [x] Listener `document` untuk F4 / F2 / F8; melepas diri sendiri bila kotak cari sudah tidak ada di halaman; diam bila ada dialog lain terbuka. F8 = `confirm("<teks tombol>?")` lalu klik tombol submit `.tombol.utama` di form.
- [x] Petunjuk tombol di bawah kotak cari (F4 hanya bila ada Harga, F2 hanya bila ada Pemasok).
- [x] Browser: PO — ↓↓, ketik 12 → Backspace → 5 = 15, Delete, F4 → Harga, F2 → Pemasok, F8 → "Simpan & terbitkan PO?". Barang Masuk — F8 "Simpan & posting (stok bertambah)?" (bukan "Mulai scan"), F2 → pemasok. Retur — F8 "Simpan & kirim ke pemasok…?". Pengajuan — F8 + ya → pengajuan tersimpan.
- [x] `npm test` PASS → commit → CHANGELOG.
