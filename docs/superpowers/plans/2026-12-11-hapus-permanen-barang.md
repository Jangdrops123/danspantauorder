# Hapus Permanen Master Barang Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Barang yang dihapus dibuang permanen bila tanpa riwayat, atau SKU-nya dibebaskan (`KODE~dihapus-<id>`) bila berriwayat, supaya SKU bisa dipakai lagi di semua jalur.

**Architecture:** Satu fungsi inti di `src/layanan-master-barang.js` mencoba `DELETE` di dalam titik simpan (`transaksi` bersarang = SAVEPOINT); galat foreign key `23503` berarti ada riwayat → ganti SKU. Aksi massal dan pembersihan saat mulai memakai fungsi yang sama. Foto dihapus dari disk sesudah transaksi.

**Tech Stack:** Node 22, Express 5, PostgreSQL 17 (`pg`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-11-hapus-permanen-barang-design.md`

## Global Constraints

- Akhiran SKU arsip persis: `~dihapus-<id>` (contoh `A1~dihapus-12`).
- Syarat boleh-hapus (`alasanTidakBolehHapus`) tidak diubah.
- Kartu stok, HPP, laporan, buku besar tidak berubah: baris berriwayat tidak pernah dibuang.
- Tes hanya di DB uji (`pantau_uji`); jalankan: `node --env-file=C:/Users/dansc/AppData/Local/Temp/claude/s/817450043821/scratchpad/uji.env --test test/*.test.js`.
- Commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; branch `sinkron`, tanpa push.

## Review Focus

- Barang berriwayat yang SKU-nya sudah diarsip lalu SKU itu didaftarkan & dihapus lagi → arsip kedua dapat id berbeda, tidak bentrok UNIQUE (dicakup tes Task 1 "hapus dua kali").
- Galat selain `23503` di dalam DELETE (mis. putus koneksi) tidak boleh berubah jadi "arsip" diam-diam → harus dilempar.
- Bundle yang dihapus: baris `bundle_isi` miliknya ikut terbuang, isinya (barang lain) tidak tersentuh (tes Task 1).
- Pembersihan saat mulai gagal (mis. DB sibuk) tidak boleh menghentikan aplikasi → dibungkus try/catch seperti `lengkapiDariRetur`.
- Barang `dihapus_pada` lama yang dipakai `kemasan_id` barang aktif → DELETE ditolak FK, jatuh ke arsip (aman).

---

### Task 1: Hapus permanen atau arsip SKU di aksi massal

**Files:**
- Modify: `src/layanan-master-barang.js` (fungsi baru `buangAtauArsip`, `aksiMassalTerkunci` cabang hapus, `simpanBarang` cabang hidupkan-lagi dibuang)
- Modify: `src/layanan-stok.js:26-35` (`pastikanBarang`: buang lemparan "sudah dihapus")
- Modify: `src/rute-stok.js:68` (hapus file foto sesudah transaksi)
- Test: `test/massal.test.js`

**Interfaces:**
- Produces: `buangAtauArsip(db, b: {id, kode}, kini: string, oleh: string) -> Promise<{ dibuang: boolean, foto: string|null }>`
- Produces: `aksiMassal(...)` untuk `hapus` mengembalikan `{ jumlah, dibuang, diarsip, foto: string[] }`; aksi lain tetap `{ jumlah }`.

- [ ] **Step 1: Tulis tes gagal di `test/massal.test.js`** (ganti tes "hapus lalu tidak tampil" baris 36-41)

```js
test('hapus tanpa riwayat: baris hilang, SKU bisa dipakai lagi', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1', { barcode: '111' });
  const h = await master.aksiMassal(db, [a], 'hapus', idP, 'uji');
  assert.strictEqual(h.dibuang, 1); assert.strictEqual(h.diarsip, 0);
  assert.strictEqual(await db.prepare('SELECT id FROM barang WHERE id = ?').get(a), undefined);
  const baru = await stok.pastikanBarang(db, 'A1', idP);
  assert.notStrictEqual(baru, a);
  assert.strictEqual((await stok.ambilBarang(db, baru)).barcode ?? null, null);
});

test('hapus berriwayat: SKU diarsip, riwayat utuh, SKU bebas', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1', { stok: 3 });
  await stok.stokOpname(db, a, { stok: 0, catatan: 'nol' }, 'uji');
  const h = await master.aksiMassal(db, [a], 'hapus', idP, 'uji');
  assert.strictEqual(h.diarsip, 1);
  assert.strictEqual((await db.prepare('SELECT kode FROM barang WHERE id = ?').get(a)).kode, `A1~dihapus-${a}`);
  assert.ok((await db.prepare('SELECT count(*)::int AS n FROM mutasi_stok WHERE barang_id = ?').get(a)).n >= 2);
  const baru = await stok.pastikanBarang(db, 'A1', idP);
  assert.notStrictEqual(baru, a);
  await master.aksiMassal(db, [baru], 'hapus', idP, 'uji'); // hapus dua kali, tidak bentrok
});

test('hapus bundle: isi bundle miliknya ikut terbuang, isinya tetap', async () => {
  // buat isi I1 + bundle B1 berisi I1 (pakai pola tes bundle yang sudah ada di file ini), hapus B1:
  // bundle_isi WHERE bundle_id = B1 kosong, barang I1 masih ada dan tidak berubah.
});
```

- [ ] **Step 2: Jalankan, pastikan gagal**

Run: `node --env-file=<uji.env> --test test/massal.test.js`
Expected: FAIL (`h.dibuang` undefined, baris masih ada).

- [ ] **Step 3: Implementasi**
  - `buangAtauArsip`: di dalam `transaksi(db, …)` (jadi SAVEPOINT): `DELETE FROM barang_lokasi_lain WHERE barang_id = ?`, `DELETE FROM bundle_isi WHERE bundle_id = ?`, `DELETE FROM barang WHERE id = ?` → `{dibuang: true, foto}`. Tangkap galat: bila `e.code === '23503'` → `UPDATE barang SET kode = kode || '~dihapus-' || id, aktif = 0, dihapus_pada = ?, dihapus_oleh = ? WHERE id = ?` → `{dibuang: false, foto: null}`; galat lain dilempar ulang. Baca `foto` sebelum DELETE.
  - `aksiMassalTerkunci` cabang `hapus` memakai `buangAtauArsip`, mengumpulkan `dibuang`, `diarsip`, `foto[]`; riwayat: `Hapus barang`, rincian `"<n> barang (<d> permanen, <r> diarsip): KODE, …"`.
  - `pastikanBarang`: buang baris lemparan "sudah dihapus" (kolom `dihapus_pada` tak perlu dipilih).
  - `simpanBarang`: buang cabang "Barang dihidupkan lagi" dan komentar terkait; `cariLama` hanya `dihapus_pada IS NULL`.
  - `rute-stok.js:68`: ambil hasil `transaksi`, lalu untuk tiap nama di `hasil.foto` yang cocok `^barang-\d+-\d+\.(png|jpg|webp)$` → `fs.rmSync(path.join(folderFotoBarang, f), { force: true })`; kirim `{ jumlah, dibuang, diarsip }`.

- [ ] **Step 4: Jalankan seluruh tes**

Run: `node --env-file=<uji.env> --test test/*.test.js`
Expected: semua lulus (perbaiki tes lain yang masih mengharapkan `/sudah dihapus/` atau `{ jumlah: 1 }` untuk hapus).

- [ ] **Step 5: Commit** — `git commit -m "Hapus barang permanen; barang berriwayat SKU-nya diarsip supaya bebas dipakai lagi"`

### Task 2: Pembersihan barang "dihapus" lama saat aplikasi mulai

**Files:**
- Modify: `src/layanan-master-barang.js` (fungsi baru, ekspor)
- Modify: `server.js` (panggil saat mulai, dekat `lengkapiDariRetur`)
- Test: `test/massal.test.js`

**Interfaces:**
- Consumes: `buangAtauArsip` (Task 1)
- Produces: `bersihkanBarangTerhapus(db, folderFotoBarang: string) -> Promise<{ dibuang: number, diarsip: number }>`

- [ ] **Step 1: Tes gagal**

```js
test('pembersihan awal: barang dihapus lama dibuang/diarsip, jalan kedua tidak mengubah apa pun', async () => {
  const { db, idP } = await dbUji();
  const a = await buat(db, idP, 'A1'); const b = await buat(db, idP, 'B1', { stok: 1 });
  await stok.stokOpname(db, b, { stok: 0, catatan: 'nol' }, 'uji');
  await db.prepare("UPDATE barang SET aktif = 0, dihapus_pada = '2026-12-01 10:00:00' WHERE id IN (?, ?)").run(a, b); // cara lama
  assert.deepStrictEqual(await master.bersihkanBarangTerhapus(db, os.tmpdir()), { dibuang: 1, diarsip: 1 });
  assert.deepStrictEqual(await master.bersihkanBarangTerhapus(db, os.tmpdir()), { dibuang: 0, diarsip: 0 });
});
```

- [ ] **Step 2: Jalankan, pastikan gagal** — Expected: FAIL `bersihkanBarangTerhapus is not a function`.

- [ ] **Step 3: Implementasi** — pilih `id, kode, dihapus_pada, dihapus_oleh` dari `barang WHERE dihapus_pada IS NOT NULL AND kode NOT LIKE '%~dihapus-%'`; satu `transaksi` untuk semua; per barang `buangAtauArsip(db, b, b.dihapus_pada, b.dihapus_oleh || 'otomatis')` (tanggal hapus asli dipertahankan); sesudah transaksi hapus file foto seperti Task 1; bila ada yang diproses, `riwayat.catat(db, 'otomatis', 'Bersihkan barang terhapus', '<d> permanen, <r> diarsip')`. Di `server.js`: `try { await bersihkanBarangTerhapus(db, path.join(folderData, 'foto-barang')) } catch (e) { console.error('Pembersihan barang terhapus gagal:', e.message) }` (pakai nama folder foto barang yang sama dengan yang diteruskan ke `buatRute`).

- [ ] **Step 4: Seluruh tes lulus** — `node --env-file=<uji.env> --test test/*.test.js`.

- [ ] **Step 5: Commit** — `git commit -m "Bersihkan barang terhapus lama saat aplikasi mulai"`

### Task 3: Pasang di Docker lokal dan periksa

- [ ] Cadangkan DB utama dulu: `pg_dump -Fc` ke `data/cadangan-pg/pantau-20261211-sebelum-hapus-permanen.dump`.
- [ ] `docker compose up -d --build app`; tunggu halaman `http://127.0.0.1:3400/` 200.
- [ ] Hitung (baca saja): `SELECT count(*) FILTER (WHERE dihapus_pada IS NOT NULL AND kode NOT LIKE '%~dihapus-%') FROM barang` → 0; riwayat terakhir "Bersihkan barang terhapus" berisi angkanya.
