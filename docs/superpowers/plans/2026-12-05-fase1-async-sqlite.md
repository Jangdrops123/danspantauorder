# Fase 1: Kode Async di Atas SQLite — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Seluruh pemanggilan database di `src/`, `server.js`, dan `test/` memakai `await`, dengan database tetap SQLite dan perilaku aplikasi tidak berubah.

**Architecture:** Konversi atas-ke-bawah: pemanggil diberi `await` lebih dulu (aman, karena `await` atas nilai sinkron tidak mengubah apa pun), lalu fungsi layanan dijadikan `async`, dan terakhir lapisan `db` mengembalikan Promise. Promise dari SQLite selesai seketika (hanya microtask), jadi permintaan HTTP lain tidak bisa menyela di tengah transaksi.

**Tech Stack:** Node ≥22.13, `node:sqlite`, Express 5 (menangani handler async yang gagal), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-aplikasi-ke-postgres-design.md` (bagian "Fase", "Lapisan database").

## Global Constraints
- Aturan bisnis, SQL, dan skema **tidak berubah** di fase ini. Yang berubah hanya `async`/`await` dan cara `transaksi`/savepoint dipanggil.
- Bentuk pemanggilan akhir: `await db.prepare(sql).get(...p)` / `.all(...p)` / `.run(...p)`, `await db.exec(sql)`, `await transaksi(db, async () => …)`.
- `bukaDb(lokasi)` tetap sinkron (pembuatan skema saat start memakai koneksi sinkron di dalamnya); yang dikembalikan adalah objek async.
- Callback array (`map/filter/forEach/some/find/sort/reduce/flatMap`) yang memanggil database → `for … of` berurutan. **Tidak boleh `Promise.all`** atas query (urutan harus sama seperti sekarang).
- Tidak ada `await` ke luar database (fetch, Telegram, unduh foto, tulis file) di dalam `transaksi()`.
- Semua 131 tes lama tetap lulus, dengan isi assertion yang sama.

## Review Focus
1. Pemanggilan fungsi async tanpa `await` di jalur yang tidak dites (rute, tugas latar di `server.js`) → hasilnya Promise, bukan data. Ditangkap oleh `test/await-lengkap.test.js` (Task 1) dan detektor runtime (Task 4).
2. `transaksi(db, async () => …)` dengan `transaksi` yang belum menunggu `kerja()` → COMMIT terjadi sebelum isi selesai. Dites di Task 3 (`transaksi menunggu kerja async`).
3. Galat di dalam handler async tidak sampai ke pengguna (respons menggantung). Express 5 meneruskannya; dites lewat uji asap Task 5 (rute yang galat → status 4xx/5xx, bukan menggantung).
4. `r.param(...)` dan middleware yang memanggil database ikut async — kalau lupa, pemeriksaan "barang milik perusahaan lain" selalu lolos (Promise selalu truthy). Dites di Task 2.
5. Permintaan lain menyela di tengah transaksi. Dites di Task 4 (`setImmediate tidak berjalan di dalam transaksi`).

## Keputusan pelaksanaan (menyimpang dari spec, dicatat)
- Spec menyebut mutex untuk Fase 1. **Tidak dibuat**: lapisan SQLite menyelesaikan Promise seketika, sehingga tidak ada titik di mana permintaan lain bisa menyela. Ini dibuktikan oleh tes di Task 4. Mutex tidak diperlukan di Fase 2 karena PostgreSQL memakai koneksi per transaksi.

---

### Task 1: Pemeriksa `await` statis

**Files:**
- Create: `test/await-lengkap.test.js`

**Interfaces:**
- Produces: tes yang gagal bila ada pemanggilan fungsi async (dideklarasikan di `src/`) tanpa `await`/`return` di depannya, di file `src/**/*.js`, `server.js`, `test/**/*.js`.

Aturan pemeriksa:
- Nama fungsi async dikumpulkan dari `src/` dan `server.js` dengan pola `async function NAMA(`, `NAMA: async (`, `NAMA = async (`, `async NAMA(` (metode).
- Pemanggilan `NAMA(` atau `.NAMA(` dilaporkan bila sebelumnya (di baris yang sama) tidak ada `await `, `return `, `=> ` langsung sebelum panggilan, atau definisinya sendiri.
- Pengecualian per baris dengan komentar `// tanpa-await: <alasan>` (mis. tugas latar yang sengaja `.catch(...)`). Pemanggilan yang diakhiri `.catch(` atau `.then(` dianggap sengaja.
- Pesan galat menyebut `file:baris` dan nama fungsi.

- [ ] **Step 1:** Tulis tes. Tambahkan satu kasus uji internal untuk fungsi pemeriksa dengan teks contoh:
  ```js
  assert.deepStrictEqual(periksa('async function a(){}\nfunction b(){ a(); }', 'x.js'), ['x.js:2 a']);
  assert.deepStrictEqual(periksa('async function a(){}\nasync function b(){ await a(); }', 'x.js'), []);
  assert.deepStrictEqual(periksa('async function a(){}\nsetInterval(() => a().catch(f));', 'x.js'), []);
  ```
- [ ] **Step 2:** `node --test test/await-lengkap.test.js`. Expected: kasus internal PASS; pemeriksaan kode nyata boleh melaporkan temuan pada fungsi async yang sudah ada (mis. Telegram, Desty).
- [ ] **Step 3:** Perbaiki setiap temuan kode nyata: tambah `await` bila hasilnya dipakai atau urutannya penting; selain itu tandai `// tanpa-await: <alasan>`.
- [ ] **Step 4:** `npm test` → semua PASS.
- [ ] **Step 5:** Commit `Fase 1: pemeriksa await statis`.

### Task 2: Pemanggil teratas menunggu (rute, server, alat, tes)

**Files:**
- Modify: `src/rute*.js`, `server.js`, `src/alat-info.js`, semua `test/*.test.js`, `test/bantu-po.js`

**Interfaces:**
- Consumes: belum ada perubahan fungsi layanan; semua masih sinkron.
- Produces: setiap handler, middleware, `r.param`, tugas `setInterval`, dan tes yang memanggil fungsi yang menerima `db` (atau `transaksi`) sudah `async` dan memakai `await` di setiap panggilan itu. `dbUji()` tetap sinkron.

- [ ] **Step 1: Tes penanda (gagal dulu)** di `test/await-lengkap.test.js`: tambah pemeriksaan bahwa setiap pemanggilan `<modul layanan>.<fungsi>(db` dan `transaksi(db` di `src/rute*.js`, `server.js`, `test/` diawali `await` atau `return`. Jalankan → FAIL dengan daftar baris.
- [ ] **Step 2:** Ubah handler/middleware/tes menjadi `async` dan tambah `await` sampai tes penanda PASS. Express 5 meneruskan galat dari handler async ke penangan galat yang sudah ada; jangan menambah `try/catch` baru.
- [ ] **Step 3:** `npm test` → 131 tes lama + tes baru PASS (perilaku sama, karena `await` atas nilai sinkron).
- [ ] **Step 4:** Commit `Fase 1: rute, server, dan tes menunggu panggilan database`.

### Task 3: Layanan menjadi async

**Files:**
- Modify: `src/db.js` (`transaksi`, `ambilPengaturan`, `nilaiPengaturan`, `simpanPengaturan`), semua `src/layanan-*.js`, `src/penomoran.js`, `src/riwayat.js`, `src/kunci-buku.js`, `src/lapor.js`, `src/telegram.js`, dan file `src/` lain yang memanggil database.
- Test: `test/transaksi.test.js` (baru)

**Interfaces:**
- Produces:
  - `async transaksi(db, kerja: () => any | Promise<any>): Promise<any>`: `BEGIN`, `await kerja()`, `COMMIT`; galat → `ROLLBACK` lalu lempar ulang.
  - `async titikSimpan(db, nama: string, kerja): Promise<any>` di `src/db.js`: `SAVEPOINT nama`, `await kerja()`, `RELEASE`; galat → `ROLLBACK TO nama` + `RELEASE`, lalu lempar ulang. Menggantikan semua `db.exec('SAVEPOINT …')` langsung (`layanan-impor.js`, `layanan-desty-produk.js`, `layanan-master-barang.js`).
  - `layanan-impor.js:382` yang memanggil `db.exec('BEGIN')` langsung → `transaksi()`, dengan hasil dan pesan galat sama.
  - Setiap fungsi yang menerima `db` atau memanggil fungsi seperti itu → `async`, dan setiap panggilannya `await`.

- [ ] **Step 1: Tes gagal** `test/transaksi.test.js`:
  ```js
  test('transaksi menunggu kerja async', async () => {
    const { db } = dbUji();
    await assert.rejects(transaksi(db, async () => {
      await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('x', 'x')").run();
      await Promise.resolve();
      throw new Error('gagal');
    }), /gagal/);
    assert.strictEqual((await db.prepare('SELECT COUNT(*) AS n FROM unggahan').get()).n, 0);
  });
  test('titikSimpan membatalkan hanya bagiannya', async () => {
    const { db } = dbUji();
    await transaksi(db, async () => {
      await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('a', 'x')").run();
      await assert.rejects(titikSimpan(db, 'uji', async () => {
        await db.prepare("INSERT INTO unggahan (jenis, pada) VALUES ('b', 'x')").run();
        throw new Error('batal');
      }));
    });
    assert.deepStrictEqual((await db.prepare('SELECT jenis FROM unggahan').all()).map((r) => r.jenis), ['a']);
  });
  ```
  Jalankan → FAIL (`titikSimpan` belum ada / baris tetap masuk).
- [ ] **Step 2:** Ubah `transaksi`, tambah `titikSimpan`, lalu konversi semua layanan. Urutannya bebas, asal setiap fungsi yang dijadikan `async` langsung di-`await` di **semua** pemanggilnya (cari dengan grep di `src/`, `server.js`, `test/`) dalam perubahan yang sama.
- [ ] **Step 3:** `node --test test/transaksi.test.js` → PASS; `npm test` → semua PASS (termasuk `await-lengkap`).
- [ ] **Step 4:** Commit `Fase 1: layanan async, transaksi dan titik simpan menunggu kerja`.

### Task 4: Lapisan `db` mengembalikan Promise

**Files:**
- Modify: `src/db.js` (`bukaDb`)
- Test: `test/transaksi.test.js`

**Interfaces:**
- Produces: `bukaDb(lokasi)` (sinkron) mengembalikan objek dengan `prepare(sql)` → `{ get(...p): Promise, all(...p): Promise, run(...p): Promise<{changes, lastInsertRowid}> }` dan `exec(sql): Promise`. Hasil identik dengan `node:sqlite` hari ini. Pernyataan yang sama boleh dipakai berulang.
- **Detektor lupa-await:** setiap Promise yang dikembalikan dicatat bersama stack pembuatnya. Bila `then` tidak dipanggil sebelum `setImmediate` berikutnya, cetak `console.error('Query tanpa await', stack)` dan simpan ke `db.lupaAwait` (array). `test/bantu.js` mengumpulkan `lupaAwait` dari setiap `dbUji()` dan memasang satu `process.on('exit', …)` yang mencetak daftarnya dan menyetel `process.exitCode = 1` bila tidak kosong (tiap file tes berjalan di prosesnya sendiri, jadi file itu gagal).

- [ ] **Step 1: Tes gagal** di `test/transaksi.test.js`:
  ```js
  test('hasil db adalah Promise', async () => {
    const { db } = dbUji();
    assert.ok(db.prepare('SELECT 1 AS x').get() instanceof Promise);
  });
  test('setImmediate tidak berjalan di dalam transaksi', async () => {
    const { db } = dbUji();
    let sela = false;
    await transaksi(db, async () => {
      setImmediate(() => { sela = true; });
      for (let i = 0; i < 50; i++) await db.prepare('SELECT 1').get();
      assert.strictEqual(sela, false);
    });
  });
  test('query tanpa await terdeteksi', async () => {
    const { db } = dbUji();
    db.prepare('SELECT 1').get();
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(db.lupaAwait.length, 1);
    db.lupaAwait.length = 0; // dikosongkan agar pemeriksaan saat exit tidak menggagalkan file ini
  });
  ```
  Jalankan → FAIL.
- [ ] **Step 2:** Implementasi di `bukaDb`.
- [ ] **Step 3:** `npm test` → semua PASS, tanpa catatan `Query tanpa await`. Bila ada tes lama yang gagal: hampir pasti `await` yang terlewat; perbaiki pemanggilnya, bukan tesnya.
- [ ] **Step 4:** Commit `Fase 1: lapisan db async dengan detektor lupa-await`.

### Task 5: Uji asap aplikasi

**Files:** tidak ada perubahan kode (kecuali perbaikan temuan, dengan tes yang gagal dulu).

- [ ] **Step 1:** Salin `data/pantau-order.db` ke folder sementara di scratchpad dengan `VACUUM INTO`; jalankan server dengan `DATA_DIR=<folder itu>` dan `PORT` lain (data asli tidak disentuh).
- [ ] **Step 2:** Buat satu pengguna admin uji di salinan itu (lewat layanan pengguna yang ada), masuk lewat `POST /api/masuk`, lalu panggil: daftar pesanan, `GET /api/stok`, satu laporan, satu rute dengan id barang milik perusahaan lain (Expected: 404), satu permintaan galat (Expected: status 4xx/5xx dengan JSON `pesan`, bukan menggantung).
- [ ] **Step 3:** Expected: semua respons sama bentuknya dengan versi `master` (bandingkan dengan menjalankan `master` pada salinan yang sama); log server tanpa `Query tanpa await`.
- [ ] **Step 4:** Hentikan server, hapus salinan.
