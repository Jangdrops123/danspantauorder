# Runbook Hari Pindah: SQLite → PostgreSQL (Docker)

Langkah untuk pemilik. Jalankan di PowerShell, dari folder proyek `C:\Users\dansc\dans-pantau-order`, dengan
Docker Desktop menyala. Aplikasi dan PostgreSQL 17 berjalan di Docker (`docker-compose.yml`); tidak ada PostgreSQL
yang dipasang langsung di Windows.

Pegangan utama: **file SQLite produksi (`data\pantau-order.db`) tidak pernah diubah.** Alat pindah hanya membacanya
(lewat backup `VACUUM INTO` di `data\cadangan\`), jadi selama aplikasi belum dibuka untuk pengguna, kembali ke
versi lama selalu aman.

Yang ikut pindah: database (pesanan, stok, kas, dan lainnya) disalin ke PostgreSQL. Video, foto barang, lampiran,
dan logo **tidak disalin**: aplikasi di Docker langsung memakai folder `data` yang sama (lewat `FOLDER_DATA`).

## 1. Gladi (H-1, disarankan)

Uji alat pindah pada salinan data produksi, di proyek Docker terpisah (`pantau-gladi`, port 3401). Aplikasi coba
di port 3400 dan databasenya tidak disentuh.

1. Salin data (tanpa video) ke folder gladi:
   ```powershell
   New-Item -ItemType Directory -Force C:\gladi-data
   Copy-Item data\pantau-order.db*, data\foto-barang, data\lampiran, data\logo C:\gladi-data -Recurse
   ```
2. Arahkan Docker ke folder gladi dan port 3401 (hanya untuk jendela PowerShell ini):
   ```powershell
   $env:FOLDER_DATA = "C:\gladi-data"; $env:PORT = "3401"
   ```
3. Nyalakan database gladi yang kosong, lalu salin data:
   ```powershell
   docker compose -p pantau-gladi up -d --build --wait db
   docker compose -p pantau-gladi run --rm --no-deps app node src/salin-ke-pg.js
   ```
   Hasil yang benar diakhiri: `Berhasil: 75 tabel ke database pantau_order, semua jumlah baris dan isi per sel sama.`
4. Nyalakan aplikasi gladi, buka http://localhost:3401, masuk dengan akun lama, lihat-lihat:
   `docker compose -p pantau-gladi up -d app`
5. Coba backup dan uji pulih:
   ```powershell
   docker compose -p pantau-gladi exec -T app node alat/cadangan-pg.js
   docker compose -p pantau-gladi exec -T app node alat/cadangan-pg.js --uji-pulih /data/cadangan-pg/pantau-<tanggal>.dump
   ```
   Hasil yang benar: `Uji pulih berhasil: …`.
6. Buang gladi:
   ```powershell
   docker compose -p pantau-gladi down -v
   Remove-Item -Recurse -Force C:\gladi-data
   Remove-Item Env:FOLDER_DATA, Env:PORT
   ```

Bila langkah 3 gagal, simpan pesannya. Tidak ada yang rusak, dan hari H ditunda sampai masalahnya diperbaiki.

## 2. Hari H (di luar jam kerja)

1. **Catat angka pembanding** dari aplikasi lama sebelum dimatikan:

   | Yang dicatat | Angka SQLite | Angka PostgreSQL |
   |---|---|---|
   | Jumlah pesanan di daftar pesanan (tanpa filter) | | |
   | Stok satu barang yang sering dipakai (kode: ____) | | |
   | Total satu laporan, misalnya penjualan bulan lalu | | |

2. **Matikan aplikasi lama** (jendela/servis yang menjalankan `node server.js` versi SQLite).
3. **Matikan Docker aplikasi coba dan buang database coba-cobanya.** Isinya (barang, penjualan, akun coba) hilang;
   akun lama ikut tersalin di langkah 6.
   ```powershell
   docker compose down
   docker volume rm dans-pantau-order_postgres_data
   ```
4. **Di `.env`, tambahkan** (Anda yang mengetiknya sendiri): `FOLDER_DATA=./data`
5. **Nyalakan database yang kosong:**
   `docker compose up -d --build --wait db`
6. **Salin data:**
   `docker compose run --rm --no-deps app node src/salin-ke-pg.js`
   Hasil yang benar diakhiri: `Berhasil: 75 tabel ke database pantau_order, …`.
   Bila gagal, semuanya otomatis dibatalkan dan database tetap kosong. Lanjut ke bagian 4 (Batal).

## 3. Uji asap (belum untuk pengguna)

1. `docker compose up -d app`
2. Buka http://localhost:3400, masuk dengan akun lama. Buka daftar pesanan, stok barang, dan laporan yang sama
   dengan langkah 2.1. Isi kolom "Angka PostgreSQL". Buka juga satu video bukti dan satu foto barang.
3. Semua angka sama dan file tampil → **Lanjut** (bagian 5). Ada yang beda atau galat → **Batal** (bagian 4).

## 4. Batal

1. `docker compose down`
2. Hapus baris `FOLDER_DATA=./data` dari `.env`.
3. Jalankan versi lama dari folder terpisah supaya branch PostgreSQL tidak terganggu:
   ```powershell
   git worktree add ..\pantau-lama sebelum-postgres
   cd ..\pantau-lama; npm install
   $env:DATA_DIR = "C:\Users\dansc\dans-pantau-order\data"; node server.js
   ```

Tidak ada data hilang, karena belum ada pengguna yang menulis ke PostgreSQL. Sebelum mencoba lagi, buang database
PostgreSQL yang setengah jadi: `docker volume rm dans-pantau-order_postgres_data`. Alat pindah hanya mau mengisi
database yang kosong.

## 5. Lanjut

1. Buka aplikasi untuk pengguna.
2. Pindahkan file SQLite ke arsip (setelah aplikasi berjalan di PostgreSQL):
   `New-Item -ItemType Directory -Force data\arsip; Move-Item data\pantau-order.db* data\arsip\`

## 6. Backup harian

Backup ditulis ke `data\cadangan-pg\pantau-<tanggal>.dump` (lewat `FOLDER_DATA`, jadi ada di komputer ini).

1. Coba sekali:
   `docker compose exec -T app node alat/cadangan-pg.js`
2. Uji pulih file itu (dipulihkan ke database sementara, lalu jumlah baris tiap tabel dicocokkan):
   `docker compose exec -T app node alat/cadangan-pg.js --uji-pulih /data/cadangan-pg/pantau-<tanggal>.dump`
   Hasil yang benar: `Uji pulih berhasil: …`.
3. Jadwalkan setiap hari pukul 23.00 (Docker Desktop harus menyala; path ditulis lengkap karena Task Scheduler
   tidak memakai folder proyek):
   `schtasks /Create /SC DAILY /ST 23:00 /TN "Pantau cadangan PG" /TR "docker compose -f C:\Users\dansc\dans-pantau-order\docker-compose.yml exec -T app node alat/cadangan-pg.js"`
4. Hanya 14 file terakhir yang disimpan. Salin sesekali ke tempat lain (flashdisk/cloud): backup di komputer yang
   sama tidak menolong bila disknya rusak. Ingat juga folder `data\video`, `data\foto-barang`, `data\lampiran`,
   dan `data\logo`: file-file itu tidak ada di dalam backup database.

## 7. Sesudah stabil

- Gabung branch ke `master` (minta ke Claude/pengembang).
- Volume Docker `dans-pantau-order_app_data` (folder data aplikasi coba) tidak dipakai lagi dan boleh dibuang:
  `docker volume rm dans-pantau-order_app_data`
