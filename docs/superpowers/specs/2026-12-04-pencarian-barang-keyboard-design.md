# Rancangan singkat: Pencarian barang dengan keyboard (Bagian 2a)

Tanggal: 4 Desember 2026 · Sumber: `Updater.txt` bagian 2.a–b · Bagian 2b (fitur PO) dirancang terpisah.

## Maksud
Hambatan utama tim pembelian: **input barang di PO** lambat. Tujuannya mengisi barang sepenuhnya dengan keyboard,
dengan satu cara yang sama di semua form yang punya isian barang.

## Keputusan pemilik
- Kolom **pencarian terpisah** dari tabel barang yang sudah dipilih.
- Hasil muncul saat **Enter**, dalam pop-up; **maks 10 baris terlihat**, sisanya digulir otomatis mengikuti pilihan.
- **↑/↓** pindah pilihan, **Enter** memilih. Kursor kembali ke kolom pencarian setelah memilih.
- Pindah ke Qty/Harga dengan **Tab** (Tab → Qty barang yang baru dipilih, Tab → Harga, **Enter** → kembali ke pencarian).
- Qty/Harga diubah dengan **mengetik angka**; ↑/↓ dan roda mouse **tidak** mengubah angkanya.
- Berlaku di semua form yang memakai kolom pencarian barang.

## Keputusan Claude (disetujui pemilik)
- Kode/barcode yang diketik **persis sama** (hasil scan) langsung masuk tanpa pop-up.
- Pencarian membaca SKU, Kode Item, barcode; beberapa kata sekaligus ("aulet 40").
- Barang yang sudah ada di tabel dipilih lagi → tidak dibuat baris baru; kursor lompat ke Qty-nya.
- Dipasang di: Pengajuan, Purchase Order, Retur ke Pemasok (lewat `pasangIsianBarang`), Barang Masuk (isian barang +
  "barang di luar PO"), Transfer, Rijek. **Kasir tidak diubah.**
- Tombol "+ Baris" dan "Isi dari file" tetap.
- Esc menutup pop-up; tidak ada hasil → pesan "tidak ditemukan" di bawah kolom.

## Pendekatan
| | Cara | Keputusan |
|---|---|---|
| A | Satu komponen bersama `public/js/cari-barang.js`, logikanya diambil dari pencarian Kasir | **Dipilih** |
| B | Salinan per form | Ditolak: 6 salinan yang lama-lama berbeda |
| C | Pustaka luar | Ditolak: logika sudah ada di aplikasi, tanpa dependensi baru |

## Batasan
Tanpa perubahan database dan rute server; data barang memakai daftar yang sudah dimuat tiap form. Bukan sasaran:
Kasir, fitur PO (2b), tampilan responsif (Bagian 3). Anti-sasaran: barang terpilih ganda tanpa sengaja; angka Qty/Harga
berubah karena panah/roda mouse; form tidak bisa lagi diisi dengan mouse.

## Diserahkan ke pembangun
Bentuk fungsi komponen, gaya pop-up (ikut `.baris-saran` yang ada), dan pemeriksaan di browser per form.

## Revisi pemilik (4 Desember 2026, setelah uji ulang)
- Pop-up hasil pencarian menampilkan **5 baris** (bukan 10); sisanya digulir. Berlaku di semua form.

## Revisi pemilik (5 Desember 2026): semua aturan mengikuti Kasir
Pencarian barang di Purchase Order (dan semua form yang memakai komponen yang sama: Pengajuan, Retur ke Pemasok,
Barang Masuk, Transfer, Rijek) memakai **logika Kasir**. Menggantikan keputusan "barang yang sudah ada → kursor ke
Qty-nya" di atas.

| Aturan | Sesudah revisi (sama dengan Kasir) |
|---|---|
| Barang baru dipilih / di-scan | masuk dengan **Qty 1** (bila Qty-nya kosong), kursor tetap di pencarian |
| Barang yang sudah ada dipilih / di-scan lagi | **Qty +1**, tidak ada baris baru |
| Esc tanpa pop-up terbuka | **mengosongkan** kotak cari |
| Tidak ditemukan | **bunyi tolak** + pesan |
| Tampilan baris pilihan | **nama (Kode Item) tebal**, di bawahnya SKU · barcode, stok di kanan |

**Kasir** ikut berubah: pop-up hasil pencarian **5 baris terlihat** (sebelumnya ±10); lebih dari 5 → baris pertama
langsung tersorot dan daftar **menggulir otomatis** mengikuti ↑/↓. Tab ke Qty / Harga dan Enter kembali ke pencarian
tetap seperti sebelumnya.
