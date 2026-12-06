# Fase 4: Persiapan Hari Pindah — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Siapkan semua alat untuk hari pindah: salin data SQLite ke database aplikasi PostgreSQL dengan skema aplikasi, backup harian beserta uji pulih, tanda versi lama, dan runbook hari H. Hari H sendiri tidak dijalankan di rencana ini.

**Architecture:** `src/salin-ke-pg.js` (alat Tahap 1) diubah: tabel tidak lagi diterjemahkan dari SQLite, melainkan dibuat dari `src/skema.sql`. Data disalin dalam urutan tabel di skema itu, lalu divalidasi sel per sel, semuanya dalam satu transaksi. Backup harian berupa skrip node baru yang memanggil `pg_dump`/`pg_restore`. Runbook dan tag git menutup rencana.

**Tech Stack:** Node ≥22.13 (`node:sqlite`, `node:test`), `pg`, PostgreSQL 18 (`C:\Program Files\PostgreSQL\18\bin`), Windows Task Scheduler.

**Spec:** `docs/superpowers/specs/2026-12-05-aplikasi-ke-postgres-design.md`, bagian "Hari pindah (Fase 4)".

## Global Constraints

- Jangan pernah menulis ke `data/pantau-order.db` (produksi) atau ke database `pantau_cadangan`. Tes hanya memakai database uji (`PGDATABASE_UJI`, bawaan `pantau_uji`) atau database sementara bernama `pantau_uji_*` yang dibuang di akhir.
- Jangan membaca atau menampilkan isi `.env`. Koneksi diambil dari env (`PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE_APLIKASI`).
- Nama database aplikasi selalu lewat `cekNamaDb` (`src/db-pg.js`): menolak nama kosong dan `pantau_cadangan`.
- Validasi salin tetap tiga lapis: daftar tabel, jumlah baris, isi per sel. Satu beda → semuanya dibatalkan (ROLLBACK).
- `bundle_isi.urut` diisi dari `rowid` SQLite.
- Backup: `pg_dump -Fc` ke `data/cadangan-pg/pantau-<tanggal>.dump` (folder data = `DATA_DIR` bila diisi), menyimpan 14 file terakhir.
- Tag git `sebelum-postgres` ditaruh di `master` (= 455e4d0, versi SQLite yang berjalan di produksi).
- Pesan ke pengguna dan komentar dalam Bahasa Indonesia. Commit diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tidak ada merge, push, penjadwalan Task Scheduler, atau langkah hari H yang dijalankan oleh pelaksana. Langkah-langkah itu hanya ditulis di runbook.

## Review Focus

1. Alat pindah dijalankan dua kali atau ke database yang sudah berisi data → harus menolak tanpa menyentuh apa pun (tes `tujuan tidak kosong ditolak`, Task 1).
2. Kolom citext berisi huruf besar-kecil campur (username `Budi`/`budi` di perusahaan lain, `sku_tunggu.sku`) → validasi tidak boleh melaporkan "BEDA" palsu karena urutan (tes `pindahkan menyalin dan memvalidasi`, Task 1).
3. ID terakhir yang sudah dihapus di SQLite → baris baru di PostgreSQL tidak memakai ulang ID itu (tes `id lanjut setelah id terakhir`, Task 1).
4. `pg_dump` gagal di tengah jalan (database salah, disk penuh) → backup lama tetap utuh, tidak ada file setengah jadi, dan proses keluar dengan kode ≠ 0 (tes `cadangkan gagal tidak meninggalkan file`, Task 2).
5. Backup dijalankan dua kali pada hari yang sama, atau folder berisi file lain → file hari itu ditimpa, file asing tidak dihapus, tetap 14 dump (tes `pilihHapus simpan 14 terbaru…`, Task 2).

---

### Task 1: Alat pindah memakai skema aplikasi

**Files:**
- Modify: `src/salin-ke-pg.js`
- Modify: `test/salin-ke-pg.test.js`

**Interfaces:**
- Consumes: `cekNamaDb(nama)` dari `src/db-pg.js`; isi `src/skema.sql`.
- Produces:
  - `urutanTabel(skemaSql: string) -> string[]`: nama tabel sesuai urutan `CREATE TABLE IF NOT EXISTS` di skema (75 tabel).
  - `pindahkan(src: DatabaseSync, client: pg.Client) -> Promise<Array<{tabel, 'baris SQLite', 'baris PostgreSQL', isi}>>`: bekerja di `current_schema()` milik client dan menjalankan `BEGIN … COMMIT` sendiri. Bila ada galat, semuanya di-ROLLBACK, termasuk pembuatan tabel.
  - `jalankan()`: backup `VACUUM INTO` seperti sekarang, lalu `cekTipe`, lalu `new pg.Client({ database: process.env.PGDATABASE_APLIKASI })` setelah `cekNamaDb`, lalu `pindahkan`.

Isi `pindahkan`, berurutan:
1. Bila `current_schema()` sudah punya tabel, lempar `Database tujuan tidak kosong (<n> tabel). Pindah hanya ke database baru yang kosong.` sebelum BEGIN.
2. `BEGIN`, `CREATE EXTENSION IF NOT EXISTS citext SCHEMA public`, lalu jalankan isi `skema.sql`.
3. Cek kolom: untuk setiap tabel, kolom PostgreSQL harus sama dengan kolom SQLite ditambah `bundle_isi.urut`, dan daftar tabel kedua sisi harus sama. Bila beda, lempar `Skema beda: …` dengan daftar bedanya.
4. Sisipkan data per tabel menurut `urutanTabel`, supaya induk kunci asing masuk lebih dulu. Ambil dari SQLite dengan `SELECT *` (untuk `bundle_isi`: `SELECT *, rowid AS urut`). Pemotongan batch tetap seperti sekarang.
5. Untuk setiap kolom identity di skema tujuan, jalankan `setval`: kolom `id` memakai `nomorAkhir(src, t)`, kolom `bundle_isi.urut` memakai `MAX(rowid)`. Lewati bila nilainya 0. Nama tabel di `pg_get_serial_sequence` diberi awalan `current_schema()`.
6. Validasi seperti `jalankan` sekarang: daftar tabel, jumlah baris, sel per sel. Pengurutan kolom teks di sisi pg memakai `"kol"::text COLLATE "C" NULLS FIRST`, karena citext mengabaikan `COLLATE "C"`. Ubah `klausaUrut` sisi pg dengan cara itu. Sel `bundle_isi.urut` ikut dibandingkan dengan `rowid`.
7. `COMMIT` lalu kembalikan ringkasan.

Hapus `ddlTabel`, `ddlSetelah`, `adaIdentity` beserta tesnya (`ddl semua tabel…`, `identity hanya…`, `unik dan kunci asing ikut`), karena tabel kini dibuat dari skema aplikasi. `jenisPg`, `cekTipe`, `samaSel`, `nomorAkhir` tetap ada (`jenisPg` juga dipakai `test/skema-pg.test.js`). Ganti komentar baris 1–2 dengan cara jalan yang baru: `node --env-file=.env src/salin-ke-pg.js` ke `PGDATABASE_APLIKASI`.

Tes integrasi memakai skema sendiri di database uji. Buka `pg.Client({ database: process.env.PGDATABASE_UJI || 'pantau_uji', options: '-c search_path=<skema>,public' })` setelah `CREATE SCHEMA uji_pindah_<pid>_<n>`, lalu `DROP SCHEMA … CASCADE` di `after`. Sumbernya `dbPatokan()` yang sudah ada.

- [ ] **Step 1: Tulis tes yang gagal** di `test/salin-ke-pg.test.js`:

```js
test('urutanTabel ikut skema, induk lebih dulu', () => {
  const urut = s.urutanTabel(fs.readFileSync(path.join(__dirname, '..', 'src', 'skema.sql'), 'utf8'));
  assert.strictEqual(urut.length, 75);
  assert.ok(urut.indexOf('orders') < urut.indexOf('order_items'));
  assert.ok(urut.indexOf('barang') < urut.indexOf('bundle_isi'));
});

test('pindahkan menyalin dan memvalidasi', async () => {
  const src = dbPatokan();
  // isi contoh: citext campur huruf, bundle_isi masuk tidak urut PK, kunci asing orders → order_items
  // (pengguna 'Budi' & 'budi' tidak boleh bersamaan karena unik; pakai sku_tunggu A/a/B/b seperti tes urutan yang ada,
  //  pengguna 'Budi', perusahaan, orders + order_items, barang 1..3, bundle_isi (1,3) lalu (1,2))
  const client = await klienUji();
  const ringkas = await s.pindahkan(src, client);
  assert.ok(ringkas.every((r) => r.isi === 'sama'));
  const urut = (await client.query('SELECT barang_id FROM bundle_isi ORDER BY urut')).rows.map((r) => Number(r.barang_id));
  assert.deepStrictEqual(urut, [3, 2]);
  assert.strictEqual((await client.query("SELECT COUNT(*) AS n FROM pengguna WHERE username = 'BUDI'")).rows[0].n, '1'); // citext
});

test('id lanjut setelah id terakhir', async () => {
  const src = dbPatokan();
  const tambah = () => src.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('x', 'x')").run().lastInsertRowid;
  tambah(); const akhir = Number(tambah());
  src.prepare('DELETE FROM unggahan WHERE id = ?').run(akhir);
  const client = await klienUji();
  await s.pindahkan(src, client);
  const baru = (await client.query("INSERT INTO unggahan (jenis, pada) VALUES ('y', 'y') RETURNING id")).rows[0].id;
  assert.strictEqual(Number(baru), akhir + 1);
});

test('tujuan tidak kosong ditolak', async () => {
  const client = await klienUji();
  await client.query('CREATE TABLE sisa (x int)');
  await assert.rejects(s.pindahkan(dbPatokan(), client), /tidak kosong/); // tanpa-await: assert.rejects menunggu
  const n = (await client.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = current_schema()')).rows[0].n;
  assert.strictEqual(n, '1');
});

test('skema beda dibatalkan seluruhnya', async () => {
  const src = dbPatokan();
  src.exec('ALTER TABLE unggahan ADD COLUMN liar TEXT');
  const client = await klienUji();
  await assert.rejects(s.pindahkan(src, client), /Skema beda/); // tanpa-await: assert.rejects menunggu
  const n = (await client.query('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = current_schema()')).rows[0].n;
  assert.strictEqual(n, '0');
});
```

Ubah juga harapan tes `klausaUrut pg…` menjadi `'ORDER BY "token"::text COLLATE "C" NULLS FIRST'`. `klienUji()` adalah pembantu di file tes yang membuat skema baru dan client seperti dijelaskan di atas. Klien ditutup dan skema dibuang di `after`.

- [ ] **Step 2: Jalankan tes, pastikan gagal.**
Run: `node --env-file=.env --test test/salin-ke-pg.test.js`
Expected: FAIL (`s.urutanTabel is not a function`, `s.pindahkan is not a function`, harapan klausaUrut).

- [ ] **Step 3: Implementasikan `urutanTabel`, `pindahkan`, `klausaUrut` sisi pg, dan `jalankan`. Hapus fungsi lama** seperti dijelaskan di Interfaces.

- [ ] **Step 4: Tambah tes NOT NULL dan kunci primer** di `test/skema-pg.test.js` (catatan Fase 2: "cek skema lebih dari nama/tipe"):

```js
test('NOT NULL dan kunci primer sama dengan patokan SQLite', async () => {
  const { db } = await dbUji();
  const patokan = require('./patokan/kolom-sqlite.json');
  const kolom = await db.prepare("SELECT table_name AS t, column_name AS c, is_nullable AS n FROM information_schema.columns WHERE table_schema = current_schema()").all();
  const pk = await db.prepare("SELECT k.table_name AS t, k.column_name AS c FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage k USING (constraint_schema, constraint_name) WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = current_schema()").all();
  const harapWajib = Object.entries(patokan).flatMap(([t, ks]) => ks.filter((k) => k.notnull || k.pk > 0).map((k) => `${t}.${k.name}`));
  const harapPk = Object.entries(patokan).flatMap(([t, ks]) => ks.filter((k) => k.pk > 0).map((k) => `${t}.${k.name}`));
  assert.deepStrictEqual(kolom.filter((r) => r.n === 'NO' && !(r.t === 'bundle_isi' && r.c === 'urut')).map((r) => `${r.t}.${r.c}`).sort(), harapWajib.sort());
  assert.deepStrictEqual(pk.map((r) => `${r.t}.${r.c}`).sort(), harapPk.sort());
});
```

Bila tes ini menemukan beda, perbaiki `src/skema.sql` supaya sama dengan patokan SQLite, karena SQLite adalah sumber kebenaran. Catat bedanya di laporan.

- [ ] **Step 5: Jalankan tes, pastikan lulus.**
Run: `node --env-file=.env --test test/salin-ke-pg.test.js test/skema-pg.test.js`
Expected: PASS semua.

- [ ] **Step 6:** `npm test` → PASS semua. Commit `Fase 4: alat pindah memakai skema aplikasi`.

---

### Task 2: Backup harian dan uji pulih

**Files:**
- Create: `alat/cadangan-pg.js`
- Create: `test/cadangan-pg.test.js`

**Interfaces:**
- Consumes: `cekNamaDb` dari `src/db-pg.js`; `bukaDb` dari `src/db.js` (hanya di tes); `bukaPool` dari `src/db-pg.js`.
- Produces:
  - `namaBerkas(tanggal: Date) -> string`: `pantau-YYYYMMDD.dump` (waktu lokal).
  - `pilihHapus(daftar: string[], simpan = 14) -> string[]`: hanya nama yang cocok `/^pantau-\d{8}\.dump$/`. Diurut dari terbaru menurut nama, lalu dikembalikan yang melebihi `simpan`.
  - `cadangkan({ database, folder }) -> Promise<string>`: `pg_dump -Fc -d <database> -f <folder>/<nama>.tmp`. Bila berhasil, rename ke nama akhir (menimpa dump hari yang sama), lalu hapus file dari `pilihHapus`, lalu kembalikan path. Bila gagal, hapus `.tmp` dan lempar galat berisi stderr pg_dump. File lama tidak disentuh.
  - `ujiPulih({ berkas, database }) -> Promise<{ sama: boolean, beda: string[] }>`: `DROP DATABASE IF EXISTS pantau_uji_pulih WITH (FORCE)`, `CREATE DATABASE pantau_uji_pulih`, `pg_restore -d pantau_uji_pulih <berkas>`. Lalu cocokkan `COUNT(*)` setiap tabel di skema `public` antara `database` dan `pantau_uji_pulih`. Database uji dibuang di `finally`. Nama `pantau_uji_pulih` ditulis tetap di kode, tidak bisa diatur.
  - CLI: `node --env-file=.env alat/cadangan-pg.js` untuk mencadangkan `PGDATABASE_APLIKASI` ke `<DATA_DIR atau data>/cadangan-pg`. `node --env-file=.env alat/cadangan-pg.js --uji-pulih <berkas>` untuk uji pulih terhadap `PGDATABASE_APLIKASI`. Bila gagal, cetak pesan dan `process.exitCode = 1`.
  - Folder bin PostgreSQL: `process.env.PG_BIN || 'C:\\Program Files\\PostgreSQL\\18\\bin'`. Dipanggil lewat `execFile` (tanpa shell). Env proses diteruskan supaya `PGPASSWORD` dll. ikut terbawa.

- [ ] **Step 1: Tulis tes yang gagal** di `test/cadangan-pg.test.js`:

```js
test('namaBerkas', () => {
  assert.strictEqual(c.namaBerkas(new Date(2026, 11, 7, 23, 5)), 'pantau-20261207.dump');
});

test('pilihHapus simpan 14 terbaru, abaikan file lain', () => {
  const dump = Array.from({ length: 16 }, (_, i) => `pantau-202612${String(i + 1).padStart(2, '0')}.dump`);
  const hapus = c.pilihHapus([...dump, 'catatan.txt', 'pantau-20261201.dump.tmp'].reverse());
  assert.deepStrictEqual(hapus.sort(), ['pantau-20261201.dump', 'pantau-20261202.dump']);
  assert.deepStrictEqual(c.pilihHapus(dump.slice(0, 3)), []);
});

test('cadangkan lalu uji pulih: jumlah baris sama', async () => {
  // database sementara pantau_uji_cadangan_<pid> dibuat dengan bukaDb (berisi data awal), dibuang di after
  const berkas = await c.cadangkan({ database: dbSementara, folder: folderSementara });
  assert.match(path.basename(berkas), /^pantau-\d{8}\.dump$/);
  assert.deepStrictEqual(await c.ujiPulih({ berkas, database: dbSementara }), { sama: true, beda: [] });
});

test('cadangkan gagal tidak meninggalkan file', async () => {
  fs.writeFileSync(path.join(folderSementara, 'pantau-20200101.dump'), 'lama');
  await assert.rejects(c.cadangkan({ database: 'pantau_uji_tidak_ada_xyz', folder: folderSementara })); // tanpa-await: assert.rejects menunggu
  assert.deepStrictEqual(fs.readdirSync(folderSementara).filter((f) => f.endsWith('.tmp')), []);
  assert.strictEqual(fs.readFileSync(path.join(folderSementara, 'pantau-20200101.dump'), 'utf8'), 'lama');
});
```

Tes ketiga membuat database sementara lewat pool admin ke `PGDATABASE_UJI` (`CREATE DATABASE pantau_uji_cadangan_<pid>`), lalu menjalankan `bukaDb({ database })` dan menutupnya. `after` menjalankan `DROP DATABASE IF EXISTS … WITH (FORCE)`. `folderSementara` dibuat dengan `fs.mkdtempSync(os.tmpdir())`. Bila `pg_dump.exe` tidak ada di `PG_BIN`, dua tes terakhir di-skip dengan `{ skip: 'pg_dump tidak ditemukan' }`.

- [ ] **Step 2: Jalankan tes, pastikan gagal.**
Run: `node --env-file=.env --test test/cadangan-pg.test.js`
Expected: FAIL (`Cannot find module '../alat/cadangan-pg'`).

- [ ] **Step 3: Implementasikan `alat/cadangan-pg.js`** sesuai Interfaces.

- [ ] **Step 4: Jalankan tes, pastikan lulus.**
Run: `node --env-file=.env --test test/cadangan-pg.test.js`
Expected: PASS 4 tes, 0 skip.

- [ ] **Step 5:** `npm test` → PASS semua. Commit `Fase 4: backup harian pg_dump dan uji pulih`.

---

### Task 3: Runbook hari pindah dan tag versi lama

**Files:**
- Create: `docs/hari-pindah.md`

**Interfaces:**
- Consumes: perintah CLI dari Task 1 (`src/salin-ke-pg.js`) dan Task 2 (`alat/cadangan-pg.js`).
- Produces: runbook yang dijalankan pemilik pada hari H; tag `sebelum-postgres`.

Isi runbook (Bahasa Indonesia, berupa langkah bernomor dengan perintah PowerShell siap salin):
1. **Gladi (H-1, opsional tetapi disarankan):** pemilik mengisi `PGDATABASE_APLIKASI=pantau_gladi` di `.env`, membuat database `pantau_gladi` yang kosong, menjalankan `node --env-file=.env src/salin-ke-pg.js`, lalu `npm start` di port lain untuk melihat-lihat. Sesudahnya `DROP DATABASE pantau_gladi WITH (FORCE)`.
2. **Hari H:**
   - matikan aplikasi;
   - buat database kosong `pantau` (`createdb`);
   - isi `PGDATABASE_APLIKASI=pantau` di `.env` (diketik pemilik);
   - `git checkout fase3-kunci` (atau master setelah digabung);
   - `npm install`;
   - `node --env-file=.env src/salin-ke-pg.js`. Hasil yang diharapkan: "Berhasil: 75 tabel …".
3. **Uji asap belum untuk pengguna:** `npm start`, lalu masuk, buka daftar pesanan, stok barang, dan satu laporan. Bandingkan totalnya dengan angka yang dicatat dari aplikasi SQLite sebelum dimatikan. Isi tabel kecil untuk mencatat angka sebelum/sesudah.
4. **Batal:** `git checkout sebelum-postgres`, lalu `node server.js`. SQLite tidak tersentuh, sehingga tidak ada data hilang. Database `pantau` boleh dibuang.
5. **Lanjut:** buka untuk pengguna, lalu pindahkan `data/pantau-order.db*` ke `data/arsip/`.
6. **Backup harian:**
   - jalankan sekali `node --env-file=.env alat/cadangan-pg.js`;
   - uji pulih dengan `node --env-file=.env alat/cadangan-pg.js --uji-pulih <file>`;
   - daftarkan jadwal: `schtasks /Create /SC DAILY /ST 23:00 /TN "Pantau cadangan PG" /TR "\"<path node.exe>\" --env-file=<path proyek>\.env <path proyek>\alat\cadangan-pg.js"`. Path ditulis absolut karena Task Scheduler tidak memakai folder kerja.
7. **Sesudah stabil:** gabung branch ke master (diminta pemilik). `pantau_cadangan` dibiarkan sebagai arsip Tahap 1.

- [ ] **Step 1:** Tulis `docs/hari-pindah.md` dengan isi di atas.
- [ ] **Step 2:** `git tag sebelum-postgres master`, lalu `git rev-parse sebelum-postgres` → harus menghasilkan `455e4d0…`.
- [ ] **Step 3:** Commit `Fase 4: runbook hari pindah`.

---

## Tidak dikerjakan (dengan alasan)

- **Docker `npm start` butuh `.env`:** repo ini tidak punya Dockerfile, jadi tidak ada yang perlu diubah.
- **Celah start pertama (pengisian data awal bersamaan):** hanya terjadi bila dua proses membuka database kosong pada saat yang sama. Setelah pindah, databasenya sudah berisi dan aplikasi berjalan satu proses.
- **Langkah hari H, penjadwalan, dan merge:** dijalankan pemilik dengan runbook, bukan oleh pelaksana rencana ini.
