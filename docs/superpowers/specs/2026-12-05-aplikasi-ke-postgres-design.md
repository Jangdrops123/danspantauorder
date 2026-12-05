# Tahap 2: Aplikasi pindah ke PostgreSQL (async + penguncian baris)

Lanjutan dari `2026-12-05-salin-ke-postgres-design.md` (Tahap 1: salinan cadangan, sudah jalan di PostgreSQL 18.7
lokal, database `pantau_cadangan`, 75 tabel identik).

## Maksud dan alasan
Aplikasi dipakai ±15 pengguna bersamaan untuk input data, keluar-masuk barang, kasir, dan laporan. Pemilik ingin
permintaan — **termasuk penyimpanan transaksi** — bisa diproses bersamaan, bukan antre satu per satu seperti sekarang
(`node:sqlite` sinkron, satu proses). Data harus tetap aman dan aturan bisnis tidak berubah.

## Keputusan pemilik
- **Async penuh** dengan driver `pg` + pool koneksi (bukan jembatan sinkron).
- **Penguncian baris manual** (`SELECT … FOR UPDATE`) di setiap alur yang membaca lalu menulis; tanpa mode
  SERIALIZABLE dan tanpa ulang otomatis.
- **Tidak ada salin balik** PostgreSQL → SQLite. Setelah pindah, masalah diperbaiki langsung di PostgreSQL; file
  SQLite lama hanya diarsipkan.

## Tujuan
1. Semua data pindah identik (jumlah baris + isi per sel, seperti Tahap 1) pada hari pindah.
2. Aturan bisnis sama: hitungan stok, HPP, saldo kas, status dokumen, penomoran, hasil pencarian, isi laporan.
3. Dua permintaan bersamaan tidak bisa menghasilkan: stok minus di luar aturan, saldo/HPP salah, nomor dokumen
   ganda, dokumen diproses dua kali (mis. PO diterima dua kali).
4. Semua tes lama lulus di PostgreSQL, ditambah tes bersamaan untuk bahaya pada poin 3.

## Bukan tujuan
- Mengubah tipe uang ke `numeric` (tetap `double precision`, identik dengan SQLite sekarang).
- Mempercepat laporan / tuning query; banyak server; tampilan.
- Salin balik ke SQLite; mendukung SQLite dan PostgreSQL sekaligus setelah Fase 2.

## Anti-tujuan (gagal walau "jalan")
- Pencarian diam-diam jadi peka huruf besar-kecil ("abc" tak lagi menemukan "ABC").
- Angka dari database jadi teks (`1 + "2"` = `"12"`) di perhitungan mana pun.
- Satu alur tulis terlewat dikunci → stok/saldo rusak hanya saat ramai (tidak terlihat di tes biasa).
- Transaksi menahan kunci sambil menunggu jaringan (Telegram, unduh foto) → pengguna lain macet.
- Hari pindah berjalan lama atau data hari itu hilang.

## Pendekatan
- **B. Async + `pg` pool (dipilih pemilik).** Permintaan sungguh bersamaan; harga: hampir semua file `src/` dan tes
  berubah bentuk (`async/await`) dan setiap alur tulis perlu dikunci.
- A. Jembatan sinkron (worker + `Atomics.wait`): perubahan paling sedikit, perilaku antre tetap. Ditolak pemilik:
  penyimpanan transaksi juga harus bersamaan.
- C. `pg-native` `querySync`: hasil sama dengan A, kompilasi native rapuh di Windows. Dicoret.
- Penguncian: **manual `FOR UPDATE` (dipilih pemilik)** vs SERIALIZABLE + ulang otomatis (ditolak).

## Rancangan

### Fase (tiap fase selesai = semua tes lulus)
1. **Fase 1 — async di atas SQLite.** Lapisan database jadi async, semua pemanggil `await`, aplikasi tetap SQLite.
   Bisa dirilis sendiri; membuktikan perubahan ke async tidak mengubah perilaku sebelum database diganti.
2. **Fase 2 — PostgreSQL.** Lapisan database memakai `pg`; skema PostgreSQL; perbaikan SQL; tes jalan di PostgreSQL.
3. **Fase 3 — penguncian.** Peta kunci semua alur tulis, `FOR UPDATE` di tiap alur, tes bersamaan.
4. **Fase 4 — hari pindah.** Salin akhir ke skema aplikasi, validasi identik, aplikasi dinyalakan di PostgreSQL.
Fase 2–4 dirilis bersama pada hari pindah (setelah Fase 2 aplikasi hanya jalan di PostgreSQL).

### Lapisan database (`src/db.js`) — keputusan saya
- Bentuk pemanggilan dipertahankan supaya perubahan di 1.035 titik hanya menambah `await`:
  `await db.prepare(sql).get(...p)` / `.all(...p)` / `.run(...p)`, `await db.exec(sql)`,
  `await transaksi(db, async () => …)`.
- `?` diterjemahkan ke `$1, $2, …` di lapisan ini (tidak menyentuh `?` di dalam literal string `'…'`).
- `.run()` mengembalikan `{ changes, lastInsertRowid }`: `changes` = `rowCount`; untuk `INSERT` ke tabel ber-`id`
  identity tanpa `RETURNING`, lapisan menambahkan `RETURNING id`.
- Tipe hasil: `int8` (COUNT, bigint) dan `numeric` (SUM/AVG atas bigint) di-parse ke `Number` lewat
  `pg.types.setTypeParser`, supaya JS menerima angka seperti sekarang. `double precision` sudah `Number`.
- **Transaksi:** `transaksi()` mengambil satu client dari pool, `BEGIN`, dan menyimpannya di `AsyncLocalStorage`;
  setiap `db.*` di mana pun selama transaksi itu otomatis memakai client tersebut (fungsi pembantu yang menerima
  `db` tidak perlu diubah). Transaksi bersarang = `SAVEPOINT`. Di luar transaksi: query tunggal di pool (autocommit).
  Isolasi: READ COMMITTED (bawaan) + `FOR UPDATE`.
- **Fase 1 (SQLite):** satu koneksi tidak boleh disela permintaan lain saat transaksi terbuka → mutex async: selama
  satu `transaksi()` berjalan, query lain menunggu. (Perilaku antre ini hanya sementara sampai Fase 2.)
- Pool: maksimal 10 koneksi; `lock_timeout` 30 detik (keputusan pemilik: pengguna menunggu, bukan langsung galat).

### Skema PostgreSQL — keputusan saya
- Ditulis ulang di `src/db.js` dalam bentuk akhir (bukan riwayat migrasi SQLite): tipe seperti Tahap 1
  (`bigint`, `double precision`, `text`), `id … GENERATED BY DEFAULT AS IDENTITY`, kunci asing, indeks.
- 14 kolom `COLLATE NOCASE` → `citext` (`CREATE EXTENSION IF NOT EXISTS citext`), supaya `=`, `UNIQUE`, dan
  urutan tetap tidak peka huruf besar-kecil: pengguna.username, orders.no_pesanan, orders.resi, toko.nama,
  lokasi.kode, pemasok.nama, kas_akun.nama, biaya_kategori.nama, pola_bagi.nama, perusahaan.nama, barang.kode,
  desty_retur.no_pesanan, desty_retur.resi_retur, sku_tunggu.sku.
- Migrasi kolom ke depan: `ALTER TABLE … ADD COLUMN IF NOT EXISTS`; `PRAGMA` dihapus semua. Penyusunan ulang tabel
  `barang` (migrasi SQLite lama) tidak dibawa.
- `bundle_isi` dipakai dengan `ORDER BY rowid` (urutan masuk). PostgreSQL tidak punya rowid → tambah kolom
  `urut bigint GENERATED BY DEFAULT AS IDENTITY`; saat pindah diisi dari `rowid` SQLite agar urutan sama.

### Perbaikan SQL (hanya yang tidak kompatibel)
Setiap kategori di bawah dicari di seluruh `src/` dan setiap temuan diperbaiki; daftar temuan masuk rencana.
Daftar ini belum tentu lengkap: ketidakcocokan lain yang ditemukan saat tes dijalankan di PostgreSQL diperbaiki
dengan aturan yang sama (hasil harus sama dengan SQLite).
- `LIKE` (85) → `ILIKE` bila kolomnya teks bebas (SQLite `LIKE` tidak peka huruf untuk ASCII). Kolom citext cukup
  `LIKE`. Pola tanggal (`tanggal LIKE '2026-12%'`) aman dua-duanya.
- `SUM(kondisi)` (mis. `SUM(status = 'hadir')`) → `SUM((kondisi)::int)`; ekspresi perbandingan di `SELECT` yang
  dipakai sebagai 0/1 → `(…)::int`.
- `GROUP BY` (26) yang memilih kolom tanpa agregat → tambahkan ke `GROUP BY` atau bungkus agregat, dengan hasil sama.
- `INSERT OR IGNORE` → `ON CONFLICT DO NOTHING`; `INSERT OR REPLACE` → `ON CONFLICT (kunci) DO UPDATE`.
- `group_concat(x, sep)` (7) → `string_agg(x, sep)`; jika urutan bergantung pada subquery berurut, pakai
  `string_agg(x, sep ORDER BY …)`.
- `typeof()`, `date()`, `CAST`, `GLOB`, `rowid` (masing-masing 1–2) → padanan PostgreSQL.
- **Urutan sama dengan SQLite (keputusan saya):** database aplikasi dan database tes dibuat dengan
  `LC_COLLATE 'C'` / `LC_CTYPE 'C'` (`-T template0`), sehingga urutan teks = urutan byte seperti SQLite. Urutan
  `NULL` (SQLite di depan untuk ASC, PostgreSQL di belakang) dan urutan baris yang nilainya seri (SQLite: urutan
  masuk) diperbaiki di query (`NULLS FIRST`, tambah `id` sebagai pemecah seri) di mana pun tes atau logika
  bergantung padanya. **Isi tes lama tidak diubah:** tes yang gagal hanya karena urutan berarti query-nya yang
  diperbaiki.

### Penguncian (Fase 3) — aturan "kunci induk"
Setiap alur yang **membaca keadaan lalu menulis berdasarkan keadaan itu** harus:
1. berada di dalam satu `transaksi()`;
2. sebelum membaca keadaan, mengunci baris induknya dengan `SELECT … FOR UPDATE`;
3. jika mengunci beberapa baris sejenis, menguncinya berurut `id` naik dalam satu query (`WHERE id = ANY($1)
   ORDER BY id FOR UPDATE`);
4. jika mengunci lintas jenis, berurutan: **dokumen → barang → kas_akun → nomor_dokumen**.

Induk menurut jenis keadaan:
| Keadaan | Dihitung dari | Kunci |
|---|---|---|
| Stok barang, HPP/modal | `mutasi_stok`, `barang.modal` | baris `barang` |
| Saldo kas/bank | `kas_mutasi` | baris `kas_akun` |
| Status dokumen (pengajuan, PO, penerimaan, faktur, tagihan, retur, transfer, opname, rijek, pesanan, POS) | kolom status | baris dokumen itu |
| Nomor dokumen | `nomor_dokumen.terakhir` | baris `nomor_dokumen` (upsert lalu `FOR UPDATE`, atau `UPDATE … RETURNING` atomik) |
| Pengaturan JSON (`nomor_aturan`, dll.) | baris pengaturan | baris pengaturan |
| "Kode belum dipakai" lalu insert | pengecekan | constraint `UNIQUE` (citext); pelanggaran (23505) diterjemahkan ke pesan galat yang sama dengan sekarang |

- **Peta kunci** = daftar lengkap alur tulis (file:fungsi → keadaan yang dibaca → kunci yang diambil). Dibuat
  dengan menelusuri semua `UPDATE/INSERT/DELETE` di `src/`, dan menjadi lampiran rencana Fase 3. Alur yang tidak
  membaca-lalu-menulis dicatat "tidak perlu kunci" beserta alasannya.
- Di dalam `transaksi()` **tidak boleh ada `await` ke luar database** (Telegram, unduh foto, tulis file): dipindah
  ke sebelum/sesudah transaksi.
- **Tulis massal tetap "semua atau tidak sama sekali" (keputusan pemilik):** impor Excel, unggah pesanan, dan
  tarikan Desty (tiap 60 detik) tetap satu transaksi; pengguna lain yang butuh baris yang sama menunggu (sampai
  `lock_timeout` 30 detik). Rencana Fase 3 mengukur lama ketiganya dengan data nyata; bila ada yang lebih dari
  beberapa detik, dibawa kembali ke pemilik sebelum lanjut.
- Pemanggilan `BEGIN`/`SAVEPOINT` langsung (mis. `layanan-impor.js`, migrasi di `db.js`) dialihkan lewat
  `transaksi()` agar ikut `AsyncLocalStorage`.
- Deadlock (40P01) atau `lock_timeout` (55P03) → transaksi batal, pengguna mendapat pesan
  "Data sedang dipakai pengguna lain, silakan coba lagi." Tidak ada ulang otomatis (keputusan pemilik).

### Tes
- `test/bantu.js` → `dbUji()` async, membuat skema PostgreSQL sementara per tes (database tes `pantau_uji`,
  koneksi dari variabel `PG*` di `.env`), dihapus setelah tes. Ke-131 tes lama dipertahankan isinya; yang berubah
  hanya `await`.
- **Tes bersamaan** (Fase 3), masing-masing menjalankan dua permintaan dengan `Promise.all` di dua koneksi:
  - dua penjualan kasir atas stok terakhir barang yang sama → stok akhir sesuai aturan sekarang, tidak minus
    melebihi yang diizinkan;
  - dua penerimaan atas PO yang sama → hanya satu yang diterima;
  - dua dokumen baru jenis sama → dua nomor berbeda berurutan;
  - dua pengeluaran kas atas akun yang sama → saldo akhir = saldo awal − keduanya;
  - dua perubahan HPP atas barang yang sama → HPP akhir sama dengan bila dijalankan berurutan.

### Hari pindah (Fase 4)
1. Di luar jam kerja, aplikasi dimatikan.
2. Backup SQLite (`VACUUM INTO`), lalu salin ke database aplikasi PostgreSQL. Skrip Tahap 1 dipakai ulang dengan satu
   perubahan: tabel dibuat dari skema aplikasi (citext, `bundle_isi.urut`), bukan diterjemahkan dari SQLite.
   Validasi tetap: daftar tabel, jumlah baris, isi per sel; `urut` diisi dari rowid.
3. `npm start` menjadi `node --env-file=.env server.js`.
4. Aplikasi dinyalakan **belum untuk pengguna**; uji asap: masuk, buka daftar pesanan, stok barang, satu laporan;
   total laporan dibandingkan dengan angka dari SQLite sebelum dimatikan.
5. **Lanjut/batal (keputusan saya):** uji asap gagal → versi lama (tag git `sebelum-postgres`) dinyalakan lagi di
   SQLite; tidak ada data hilang karena belum ada yang menulis ke PostgreSQL. Lulus → aplikasi dibuka untuk
   pengguna, file SQLite dipindah ke `data/arsip/`.
6. **Backup harian (keputusan pemilik):** skrip `pg_dump -Fc` ke `data/cadangan-pg/pantau-<tanggal>.dump`,
   menyimpan 14 file terakhir, dijadwalkan lewat Windows Task Scheduler. Skrip disertai satu uji pemulihan
   (`pg_restore` ke database uji, jumlah baris dicocokkan) sebelum hari pindah.

## Diserahkan ke pembangun
Nama fungsi pembantu di dalam `src/db.js`, implementasi mutex Fase 1, mekanisme skema sementara per tes,
pengelompokan tugas di dalam tiap fase, teks pesan galat selain yang disebut di atas.
