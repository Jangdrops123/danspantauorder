# Rencana Reset Database — Dans Pantau Order

Disusun: 27 November 2026, oleh Claude, untuk Pak Wildan
Status: **RENCANA SAJA — BELUM DIJALANKAN.** Tidak ada yang diubah di server.

---

## 1. Apa yang dimaksud "reset"

Sama seperti 25 Nov 2026 pukul 19:43: **data kegiatan dikosongkan, data pokok tetap.**
Hasilnya aplikasi seperti baru mulai dipakai, tapi daftar barang, karyawan, toko, pengguna, dan pengaturan tidak perlu diisi ulang.

## 2. Yang DISIMPAN (tidak disentuh)

| Kelompok | Isi sekarang |
|---|---|
| Perusahaan | 3 perusahaan |
| Pengguna, peran, hak akses, sesi masuk | 4 pengguna, 4 peran (tidak ada yang ter-logout) |
| Pengaturan (termasuk sambungan Desty & Telegram) | 51 pengaturan — tidak dibuka, tidak diubah |
| Barang, bundle, lokasi rak, kemasan | 2.212 barang, 3 lokasi |
| Toko & toko Desty | 16 toko, 15 toko Desty |
| Pembagian per perusahaan | 23 baris |
| Pemasok | 1 |
| Karyawan | 23 |
| Kategori biaya, biaya rutin, daftar akun buku | 13 kategori |
| Akun kas/bank (beserta saldo awalnya) | 1 akun |
| Pengumuman (Info) beserta lampirannya | 1 pengumuman |
| Riwayat aktivitas | 65 catatan — disimpan sebagai jejak (lihat Keputusan 3) |

## 3. Yang DIKOSONGKAN

| Bagian | Tabel | Isi sekarang |
|---|---|---|
| Pesanan & gudang | orders, order_items, kebutuhan_pesanan, kemasan_pesanan, modal_pesanan, video, log_scan, unggahan | 2 log scan, sisanya 0 |
| Desty (salinan pesanan/retur) | desty_pesanan, desty_antre, desty_retur | 0 |
| Stok | mutasi_stok, opname, opname_item, transfer_stok, transfer_stok_item | 2 mutasi |
| Pembelian | pengajuan, pengajuan_item, po, po_item, terima, terima_item, tagihan, tagihan_bayar, retur_beli, retur_beli_item, rijek, rijek_foto, lampiran | 0 |
| Kasir | pos_jaga, pos_jual, pos_jual_item, pos_keluar | 1 giliran jaga, 1 penjualan |
| Keuangan | kas_mutasi, kas_bagi, bank_baris, pengeluaran, pelunasan, hutang_piutang, jurnal, jurnal_baris | 1 mutasi kas |
| Kepegawaian | absensi, cuti, lembur, kasbon_ajuan, gaji_periode, gaji_slip, gaji_potong | 0 |

Catatan: sejak reset 25 Nov baru sedikit sekali data kegiatan (terlihat seperti uji coba kasir). Jadi yang akan hilang sekarang kecil — tapi tetap dicadangkan dulu.

## 4. KEPUTUSAN yang perlu Pak Wildan jawab dulu

1. **Stok semua barang jadi 0.** Di aplikasi ini stok dihitung dari catatan keluar-masuk barang. Kalau catatannya dikosongkan, stok = 0, lalu diisi lagi lewat Stok Opname atau Barang Masuk.
   (Saat ini stok hampir semua barang memang sudah 0, karena baru ada 2 catatan.)
   → Setuju stok jadi 0? **Ya / Tidak**
2. **Nomor dokumen mulai dari 1 lagi** (nomor PO, struk, opname, dll.)?
   Saran: **Ya**.
3. **Riwayat aktivitas** disimpan atau dikosongkan?
   Saran: **Disimpan**, supaya tetap ada jejak siapa melakukan apa, termasuk catatan bahwa reset ini dilakukan.
4. **Desty.** Setiap kali menarik, aplikasi mengambil pesanan **14 hari terakhir** dari Desty. Jadi kalau tarik Desty menyala, pesanan 14 hari terakhir akan masuk lagi setelah reset.
   → Mau pesanan 14 hari terakhir masuk lagi (biasanya ini yang diinginkan kalau mulai dipakai sungguhan), atau tarik Desty dimatikan dulu dari menu Admin > Sambungan Desty?
5. **Kapan.** Aplikasi akan **mati ±5 menit** (seluruh proses ±20 menit). Pilih jam sepi, dan tim diberi tahu agar tidak memakai aplikasi saat itu.
6. **Muezzacorp sudah dikabari** dan tidak sedang memasang apa pun di waktu yang sama? **Ya / Belum**

## 5. Langkah-langkahnya (setelah Pak Wildan memberi perintah)

| No | Langkah | Aplikasi | Bisa dibatalkan? |
|---|---|---|---|
| 1 | Catat jumlah data tiap tabel (foto keadaan sebelum) | menyala | — |
| 2 | **Cadangan A**: salin database dengan cara yang benar (`backup()` dari node:sqlite, lalu `wal_checkpoint(TRUNCATE)`), periksa salinannya utuh (`integrity_check`) dan jumlah datanya sama | menyala | — |
| 3 | Hentikan aplikasi sebentar: `docker compose stop app` (**bukan** `down`, dan tanpa `-v`) | **mati** | ya |
| 4 | **Cadangan B**: bungkus seluruh folder data (database, logo, lampiran, video) ke `/root/arsip/dans-pantau-order/` seperti 25 Nov | mati | — |
| 5 | Kosongkan tabel di bagian 3 dalam **satu transaksi**: kalau ada satu saja yang gagal, semuanya otomatis dibatalkan dan database kembali seperti sebelumnya | mati | otomatis |
| 6 | Periksa: jumlah data sesudah, `integrity_check`, `foreign_key_check` | mati | ya, dari Cadangan A |
| 7 | Nyalakan aplikasi: `docker compose start app`, tunggu status "healthy" | menyala | ya, dari Cadangan A |
| 8 | Periksa dari luar: https://tempunygroup.com terbuka, bisa masuk, barang/karyawan/toko masih ada, pesanan kosong | menyala | — |
| 9 | Laporkan ke Pak Wildan: yang berhasil, yang belum dicek, dan lokasi cadangannya | — | — |

File video, foto rijek, dan lampiran **tidak dihapus** dari folder (saat ini memang kosong, kecuali 1 lampiran pengumuman yang tetap dipakai).

## 6. Kalau ada masalah — cara mengembalikan

1. Hentikan aplikasi (`docker compose stop app`).
2. Kembalikan file database dari Cadangan A, lalu hapus file `-wal` dan `-shm` milik database yang gagal (yang lama tetap ada di Cadangan B).
3. Nyalakan aplikasi, lalu periksa jumlah data sama dengan foto keadaan di langkah 1.

Waktu yang dibutuhkan: ±5 menit.

## 7. Yang TIDAK akan dilakukan

- Tidak mengubah `docker-compose.yml`, Traefik, firewall, atau pengaturan SSH.
- Tidak menjalankan `docker compose down -v`, `docker volume rm`, atau `docker system prune`.
- Tidak membuka atau menampilkan kata sandi, kunci Desty, atau token Telegram.
- Tidak memanggil Desty sama sekali.
- Tidak memasang versi baru aplikasi.

## 8. Catatan untuk Muezzacorp

- Reset ini meniru reset 25 Nov berdasarkan perbandingan data. Daftar tabel di bagian 3 adalah susunan Claude. Mohon dikoreksi kalau reset 25 Nov dilakukan dengan cara lain atau ada tabel yang harus diperlakukan berbeda.
- Belum ada cadangan otomatis di server. Ini sebaiknya dipasang sebelum atau segera sesudah reset.

---

## Lampiran teknis (untuk dicek Muezzacorp)

Langkah 5 dijalankan di wadah sementara yang memakai image dan volume yang sama, saat aplikasi berhenti:

```
docker run --rm -i --user node -v dans-pantau-order_dans_data:/app/data dans-pantau-order:3.1.5 node - < reset.js
```

Isi `reset.js`, dengan urutan anak dulu baru induk supaya aturan hubungan antartabel tidak dilanggar:

```js
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('/app/data/pantau-order.db');
db.exec('PRAGMA foreign_keys = ON');
const kosongkan = [
  'gaji_potong','gaji_slip','gaji_periode',
  'tagihan_bayar','retur_beli_item','retur_beli','tagihan',
  'rijek_foto','rijek','terima_item','terima','po_item','po','pengajuan_item','pengajuan',
  'opname_item','opname','transfer_stok_item','transfer_stok',
  'pos_keluar','pos_jual_item','pos_jual','pos_jaga',
  'video','order_items','kebutuhan_pesanan','kemasan_pesanan','modal_pesanan','orders',
  'log_scan','unggahan','desty_antre','desty_pesanan','desty_retur',
  'mutasi_stok','kas_bagi','bank_baris','kas_mutasi','pengeluaran','pelunasan','hutang_piutang',
  'jurnal_baris','jurnal','absensi','cuti','lembur','kasbon_ajuan','lampiran',
  // 'nomor_dokumen',  <- hanya kalau Keputusan 2 = Ya
];
db.exec('BEGIN IMMEDIATE');
try {
  for (const t of kosongkan) db.exec(`DELETE FROM "${t}"`);
  const salah = db.prepare('PRAGMA foreign_key_check').all();
  if (salah.length) throw new Error('Hubungan antartabel rusak: ' + JSON.stringify(salah.slice(0, 5)));
  db.exec('COMMIT');
} catch (e) { db.exec('ROLLBACK'); console.error('DIBATALKAN:', e.message); process.exit(1); }
db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
console.log('integrity_check =', db.prepare('PRAGMA integrity_check').get().integrity_check);
db.close();
```

Lalu dicatat ke riwayat: "Reset data kegiatan atas perintah Pak Wildan, cadangan di …".
