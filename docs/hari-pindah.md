# Runbook Hari Pindah: SQLite → PostgreSQL

Langkah untuk pemilik. Jalankan di PowerShell, dari folder proyek `C:\Users\dansc\dans-pantau-order`.
Semua perintah PostgreSQL di bawah memakai `"C:\Program Files\PostgreSQL\18\bin\..."` dan pengguna `postgres`;
ganti `-U postgres` bila nama pengguna PostgreSQL Anda (PGUSER di `.env`) berbeda.

Pegangan utama: **file SQLite produksi tidak pernah diubah**. Alat pindah hanya membacanya (lewat backup `VACUUM INTO`),
jadi selama aplikasi belum dibuka untuk pengguna di PostgreSQL, kembali ke versi lama selalu aman.

## 1. Gladi (H-1, disarankan)

Uji alat pindah pada data produksi yang asli, tanpa menyentuh apa pun yang dipakai.

1. Buat database kosong untuk gladi:
   `& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres pantau_gladi`
2. Di `.env`, isi `PGDATABASE_APLIKASI=pantau_gladi`. Anda yang mengetiknya sendiri.
3. Salin data:
   `node --env-file=.env src/salin-ke-pg.js`
   Hasil yang benar diakhiri: `Berhasil: 75 tabel ke database pantau_gladi, semua jumlah baris dan isi per sel sama.`
4. Coba aplikasinya di port lain (aplikasi lama tetap jalan):
   `$env:PORT=3499; node --env-file=.env server.js`
   Buka http://localhost:3499, lihat-lihat, lalu tutup dengan Ctrl+C.
5. Buang database gladi:
   `& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "DROP DATABASE pantau_gladi WITH (FORCE)"`

Bila langkah 3 gagal, simpan pesannya. Tidak ada yang rusak, dan hari H ditunda sampai masalahnya diperbaiki.

## 2. Hari H (di luar jam kerja)

1. **Catat angka pembanding** dari aplikasi lama sebelum dimatikan:

   | Yang dicatat | Angka SQLite | Angka PostgreSQL |
   |---|---|---|
   | Jumlah pesanan di daftar pesanan (tanpa filter) | | |
   | Stok satu barang yang sering dipakai (kode: ____) | | |
   | Total satu laporan, misalnya penjualan bulan lalu | | |

2. **Matikan aplikasi** (tutup jendela/servis yang menjalankan `node server.js`).
3. **Buat database aplikasi yang kosong:**
   `& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres pantau`
4. Di `.env`, isi `PGDATABASE_APLIKASI=pantau`.
5. **Ambil kode versi PostgreSQL:**
   `git checkout fase3-kunci` (atau `master` bila branch sudah digabung), lalu `npm install`.
6. **Salin data:**
   `node --env-file=.env src/salin-ke-pg.js`
   Hasil yang benar diakhiri: `Berhasil: 75 tabel ke database pantau, …`.
   Bila gagal, semuanya otomatis dibatalkan dan database `pantau` tetap kosong. Lanjut ke langkah 4 (Batal).

## 3. Uji asap (belum untuk pengguna)

1. `npm start`
2. Masuk, buka daftar pesanan, stok barang, dan laporan yang sama dengan langkah 2.1. Isi kolom "Angka PostgreSQL".
3. Semua angka sama → **Lanjut** (bagian 5). Ada yang beda atau galat → **Batal** (bagian 4).

## 4. Batal

1. Matikan aplikasi.
2. `git checkout sebelum-postgres`
3. `node server.js` (versi lama memakai SQLite seperti biasa).

Tidak ada data hilang, karena belum ada pengguna yang menulis ke PostgreSQL. Database `pantau` boleh dibuang
(`DROP DATABASE pantau WITH (FORCE)`) sebelum mencoba lagi. Alat pindah hanya mau mengisi database yang kosong.

## 5. Lanjut

1. Buka aplikasi untuk pengguna.
2. Pindahkan file SQLite ke arsip (setelah aplikasi berjalan di PostgreSQL):
   `New-Item -ItemType Directory -Force data\arsip; Move-Item data\pantau-order.db* data\arsip\`

## 6. Backup harian

1. Coba sekali:
   `node --env-file=.env alat/cadangan-pg.js`
   Hasilnya `data\cadangan-pg\pantau-<tanggal>.dump`.
2. Uji pulih file itu:
   `node --env-file=.env alat/cadangan-pg.js --uji-pulih data\cadangan-pg\pantau-<tanggal>.dump`
   Hasil yang benar: `Uji pulih berhasil: …`.
3. Jadwalkan setiap hari pukul 23.00. Path ditulis lengkap karena Task Scheduler tidak memakai folder proyek:
   `schtasks /Create /SC DAILY /ST 23:00 /TN "Pantau cadangan PG" /TR "\"C:\Program Files\nodejs\node.exe\" --env-file=C:\Users\dansc\dans-pantau-order\.env C:\Users\dansc\dans-pantau-order\alat\cadangan-pg.js"`
4. Hanya 14 file terakhir yang disimpan. Salin sesekali ke tempat lain (flashdisk/cloud): backup di komputer yang sama
   tidak menolong bila disknya rusak.

## 7. Sesudah stabil

- Gabung branch ke `master` (minta ke Claude/pengembang).
- Database `pantau_cadangan` (cadangan Tahap 1) dibiarkan sebagai arsip; aplikasi menolak memakainya.
