# Pop-up Konfirmasi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ganti semua `confirm` / `alert` / `prompt` bawaan browser di `public/js` dengan pop-up tema aplikasi di tengah layar.

**Architecture:**
- Markup `<dialog id="dialog-tanya">` statis di `index.html`.
- File baru `public/js/tanya.js` berisi tiga fungsi global yang mengembalikan Promise, dimuat tepat setelah `inti.js`.
- Semua pemanggil diubah ke `await`. Pengaman isian (`jaga-isian.js`, `mulai.js`) dijadikan async.

**Tech Stack:** JavaScript biasa (classic script, global bersama), `<dialog>` HTML, `node:test` + `vm` dengan DOM tiruan.

**Spec:** `docs/superpowers/specs/2026-12-13-pop-up-konfirmasi-design.md`

## Global Constraints

- **Logika bisnis sesudah konfirmasi tidak diubah.** Teks pesan yang ada dipertahankan; yang ditambahkan hanya judul dan label tombol.
- **Tanda tangan fungsi:**
  - `tanya(pesan, { judul = 'Konfirmasi', ya = 'Ya, lanjutkan', bahaya = false }) → Promise<boolean>`
  - `beritahu(pesan, { judul = 'Perhatian' }) → Promise<void>`
  - `minta(pesan, { judul = 'Isi data', nilai = '', jenis = 'text', wajib = false }) → Promise<string|null>`
- **Keyboard:** Enter = tombol utama, Esc = Batal. Fokus awal ada di tombol utama, atau di kotak isian untuk `minta`. Setelah tertutup, fokus kembali ke elemen sebelumnya.
- **Pesan dipasang sebagai `textContent`**, tidak pernah `innerHTML`. Baris baru tetap baris baru lewat `white-space: pre-line`.
- **Tampilan:** lebar maksimum 420 px, latar `::backdrop` gelap dengan blur, warna dari variabel `gaya.css`, dan ikon ⚠.
- **Ukuran file:** setiap file di bawah 600–700 baris.
- **Teknis:** CRLF dipertahankan (edit lewat skrip node yang menormalkan dan mengembalikan `\r\n`). Commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Branch `sinkron`, tanpa push.

## Review Focus

1. **Dua pemanggilan beruntun**, misalnya `tanya` lalu `beritahu` di handler yang sama. Panggilan kedua harus menunggu yang pertama tertutup, bukan menimpa jawabannya. (Task 1: tes urutan.)
2. **Pop-up di atas `#dialog` yang sedang terbuka.** Esc di pop-up hanya menutup pop-up, bukan jendela formulir di bawahnya. (Task 1: `oncancel` memanggil `preventDefault` dan menghentikan rambatan; dicek di layar pada Task 4.)
3. **Handler yang dijadikan async kehilangan `e.preventDefault()`.** Semua `preventDefault` harus tetap dipanggil sebelum `await` pertama. (Task 3: diperiksa per file saat mengganti.)
4. **Pindah halaman saat ada isian.** Alamat dikembalikan dulu. Kalau pengguna setuju, halaman tujuan dibuka sekali saja, tanpa ditanya dua kali. (Task 2: tes.)
5. **Pesan berisi `<`, `&`, atau nama barang dari data** tampil apa adanya. (Task 1: tes `textContent`.)

---

### Task 1: Pembantu `tanya` / `beritahu` / `minta`

**Files:**
- Create: `public/js/tanya.js`
- Modify: `public/index.html` — markup dialog sebelum `<script src="js/inti.js">`, dan `<script src="js/tanya.js"></script>` tepat sesudah `inti.js`
- Modify: `public/gaya.css` — gaya `#dialog-tanya` ditambahkan di akhir
- Test: `test/tanya.test.js`

**Interfaces:**
- Produces: `tanya`, `beritahu`, `minta` (Global Constraints) sebagai global script.
- Markup yang dipakai, dengan id yang tetap:
  ```html
  <dialog id="dialog-tanya"><form id="form-tanya" method="dialog">
    <h2><span class="ikon-tanya">⚠</span> <span id="judul-tanya"></span></h2>
    <p id="pesan-tanya"></p><input id="isian-tanya" hidden>
    <div class="baris"><button type="button" class="tombol" id="batal-tanya">Batal</button>
    <button class="tombol utama" id="ya-tanya"></button></div>
  </form></dialog>
  ```

- [ ] **Step 1: Tulis tes yang gagal** — `test/tanya.test.js` memuat `tanya.js` lewat `vm` dengan DOM tiruan.
  - DOM tiruan: `getElementById` mengembalikan objek dengan `textContent`, `value`, `hidden`, `type`, `disabled`, `classList.toggle`, `focus()`. Dialog punya `showModal()`, `close()`, `open`, dan `oncancel`. Form punya `onsubmit`. `document.activeElement` diisi.
  - `tanya: Enter (submit) → true, Esc (cancel) → false, Batal → false` — memanggil `form.onsubmit({preventDefault(){}})`, `dlg.oncancel({preventDefault(){}, stopPropagation(){}})`, dan `batal.onclick()`.
  - `tanya: bahaya memberi kelas merah dan label ya` — `assert.ok(ya.kelas.merah)` dan `ya.textContent === 'Hapus'`.
  - `minta: mengembalikan isian, null bila batal, jenis password dipakai` — `isian.type === 'password'`.
  - `minta wajib: tombol ya nonaktif saat isian kosong` — `ya.disabled === true` sebelum diisi, lalu `false` setelah `isian.oninput()`.
  - `beritahu: tombol Batal disembunyikan, selesai setelah submit`.
  - `pesan dipasang sebagai teks` — `pesan.textContent === '<b>x</b> & y'`, dan tidak ada `innerHTML` yang diisi.
  - `dua panggilan beruntun antre` — `const a = tanya('1'); const b = tanya('2');`. Sebelum `a` dijawab, `pesan.textContent === '1'`. Setelah `a` di-submit, pesan menjadi `'2'`, dan `a` selesai `true`.
  - `fokus kembali ke elemen sebelumnya` — `activeElement.focus` dipanggil setelah selesai.
- [ ] **Step 2: Jalankan, pastikan gagal.** `node --test --test-reporter=tap test/tanya.test.js` → Expected: FAIL, ENOENT `public/js/tanya.js`.
- [ ] **Step 3: Tulis `tanya.js`.**
  - Satu antrean Promise (`let antre = Promise.resolve()`) agar panggilan berurutan.
  - Satu fungsi dalam `buka({ judul, pesan, ya, bahaya, batal, isian })` dipakai ketiga fungsi.
  - `oncancel` memanggil `preventDefault()` dan `stopPropagation()`, lalu menyelesaikan dengan batal.
- [ ] **Step 4: Tambah markup ke `index.html` dan gaya ke `gaya.css`** sesuai Global Constraints. Tombol `.merah` sudah ada di `gaya.css`; kalau belum, pakai `var(--merah)`.
- [ ] **Step 5: Jalankan, pastikan lulus.** Expected: semua tes di `test/tanya.test.js` PASS.
- [ ] **Step 6: Commit.** Pesan: "Pop-up tanya/beritahu/minta pengganti dialog bawaan browser".

### Task 2: Pengaman isian menjadi async

**Files:**
- Modify: `public/js/jaga-isian.js` — `bolehTinggalkan()` → `async`, memakai `tanya('Ada isian yang belum disimpan. Tinggalkan halaman ini?', { judul: 'Isian belum disimpan', ya: 'Tinggalkan', bahaya: true })`
- Modify: `public/js/mulai.js` — `pindah()` dan penutup `#dialog`
- Test: `test/jaga-isian.test.js`

**Interfaces:**
- Consumes: `tanya` (Task 1).
- Produces: `bolehTinggalkan(): Promise<boolean>`.

- [ ] **Step 1: Ubah tes.** Konteks `vm` diberi `tanya: async () => { tanyaN++; return jawab; }` sebagai pengganti `confirm`. Tes pertama menjadi `async` dan memakai `await ctx.bolehTinggalkan()`. Nilai yang diharapkan sama (true / false / jumlah tanya).
- [ ] **Step 2: Jalankan, pastikan gagal.** Expected: FAIL, karena `bolehTinggalkan` masih memanggil `confirm`, yang tidak ada di konteks.
- [ ] **Step 3: Ubah `jaga-isian.js`** sesuai Files.
- [ ] **Step 4: Ubah `mulai.js`.**
  - `pindah()`: kalau ada isian belum disimpan, simpan dulu `const tujuan = location.hash`, lalu `history.replaceState(null, '', hashSekarang)`. Kalau `await bolehTinggalkan()` benar, `lepasJagaan()` dan bersihkan `data-diisi` pada `#dialog` supaya tidak ditanya dua kali, lalu `location.hash = tujuan`. Kalau salah, berhenti.
  - `#dialog`: `cancel` selalu memanggil `e.preventDefault()` bila `dlg.dataset.diisi`, lalu `if (await tanya(...)) tutupDialog()`. Klik di luar memakai alur yang sama. Pesannya 'Ada isian yang belum disimpan. Tutup jendela ini?' dengan `{ judul: 'Isian belum disimpan', ya: 'Tutup', bahaya: true }`.
- [ ] **Step 5: Jalankan `test/jaga-isian.test.js`.** Expected: PASS.
- [ ] **Step 6: Commit.** Pesan: "Pengaman isian memakai pop-up tanya".

### Task 3: Ganti semua pemanggilan di halaman

**Files (Modify), dikerjakan per kelompok dengan satu commit per kelompok:**
- **Gudang & penjualan:** `cari-barang.js`, `gudang-bersama.js`, `hal-kasir.js`, `hal-lokasi.js`, `hal-opname.js`, `hal-retur.js`, `hal-rijek.js`, `hal-scan.js`, `hal-stok-gerak.js`, `hal-stok.js`, `stok-admin.js`, `suara.js`, `terima-scan.js`, `hal-desty.js`, `kelola-toko.js`
- **Pembelian:** `hal-po.js`, `hal-terima.js`, `hal-tagihan.js`, `hal-retur-beli.js`, `hal-transfer.js`, `pembelian-bersama.js`
- **Keuangan, SDM & admin:** `hal-buku.js`, `hal-kas.js`, `hal-hutang-piutang.js`, `hal-pengeluaran.js`, `hal-rekon.js`, `keuangan-bersama.js`, `hal-gaji.js`, `hal-hadir.js`, `hal-pengajuan.js`, `hal-admin.js`, `hal-info.js`, `hal-lanjutan.js`, `hal-pengguna.js`, `hal-peran.js`, `hal-perusahaan.js`

**Interfaces:**
- Consumes: `tanya`, `beritahu`, `minta` (Task 1).

**Aturan penggantian:**
- `if (!confirm(x)) return;` → `if (!await tanya(x, { judul, ya, bahaya })) return;`.
  - Aksi hapus / batal / kosongkan / tolak memakai `bahaya: true` dan label tombol kerja, misalnya "Hapus", "Batalkan", "Kosongkan".
  - Kasir "Kosongkan daftar belanja?" → `{ judul: 'Kosongkan daftar belanja', ya: 'Kosongkan', bahaya: true }`.
- `alert(x)` → `beritahu(x)`. Pakai `await` hanya bila kode sesudahnya bergantung pada pesan itu sudah ditutup, misalnya fokus atau pindah halaman.
- `prompt(x, v)` → `await minta(x, { judul, nilai: v, wajib })`.
  - Alasan batal atau tolak memakai `wajib: true` bila kode lama menolak alasan kosong.
  - Sandi baru di `hal-pengguna.js` memakai `jenis: 'password'`.
  - Pemeriksaan `null` / kosong yang lama tetap dipertahankan.
- Handler yang belum `async` dijadikan `async`. Setiap `e.preventDefault()` / `e.stopPropagation()` tetap dipanggil sebelum `await` pertama.
- Fungsi yang mengembalikan nilai sinkron dari `confirm` diubah menjadi async, termasuk semua pemanggilnya (grep nama fungsinya).

- [ ] **Step 1: Kelompok Gudang & penjualan.** Ganti, lalu jalankan `node --check` untuk setiap file. Expected: tanpa galat.
- [ ] **Step 2: Commit.** "Gudang & penjualan: pop-up pengganti confirm/alert/prompt".
- [ ] **Step 3: Kelompok Pembelian.** Ganti dan `node --check`, lalu commit "Pembelian: …".
- [ ] **Step 4: Kelompok Keuangan, SDM & admin.** Ganti dan `node --check`, lalu commit "Keuangan, SDM & admin: …".
- [ ] **Step 5: Pastikan tidak ada sisa.** Run: `grep -nE "(^|[^.\w])(window\.)?(confirm|alert|prompt)\(" public/js/*.js` → Expected: tidak ada baris.
- [ ] **Step 6: Seluruh tes.** Run: suite lengkap di DB uji → Expected: semua lulus (patokan saat ini 280 lulus / 0 gagal / 2 dilewati, ditambah tes Task 1).

### Task 4: Cek layar, pasang

- [ ] **Step 1: Cek di preview `pantau-layar-e2e`.**
  - Kasir: "Kosongkan daftar belanja?" di tengah layar, Esc batal, Enter mengosongkan.
  - Stok: hapus barang terpilih dengan tombol merah "Hapus".
  - PO: batal PO lewat `minta`, alasan wajib.
  - Formulir yang sudah diisi: pindah menu → pop-up muncul, Batal tetap di halaman, Tinggalkan pindah sekali.
  - Esc pada pop-up di atas jendela formulir hanya menutup pop-up.
  - Tampilan lebar 375 px.
  - Console tanpa galat.
- [ ] **Step 2: Pasang dan cek.** `docker compose up -d --build app`. Pastikan `/js/tanya.js` tersaji dan `index.html` memuatnya.
- [ ] **Step 3: Tambah catatan di `CHANGELOG.md`** bagian 13 Des: pop-up konfirmasi, ikon tab, Pengajuan di Retur, Stok Gudang centang, Scan/Retur dua kolom. Commit.
