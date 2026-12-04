# Rancangan singkat: Tampilan responsif (Bagian 3)

Tanggal: 4 Desember 2026 · Sumber: `Updater.txt` bagian 3

## Maksud
Di semua ukuran layar isi halaman memenuhi lebar yang tersedia: **tidak ada area kosong** (monitor lebar) dan **tidak ada
isi yang bertumpuk / tersembunyi** (HP). Contoh pemilik: Stok Gudang di monitor ±1600 px berhenti di ±1200 px.

## Keadaan sekarang
- `main`, `.atas`, `.dibuat-oleh` dibatasi `max-width: 1340px` (`public/gaya.css`).
- Di ≤ 820 px menu samping jadi tombol garis tiga, `.dua-kolom` jadi satu kolom. Tabel dibungkus `.bungkus-tabel`
  (gulir ke samping). Pemeriksaan 52 halaman daftar di 375 px: tidak ada yang melebar keluar layar, tetapi di tabel
  lebar hanya kolom pertama yang terlihat (Stok Barang, isian barang PO).

## Pendekatan
| | Cara | Keputusan |
|---|---|---|
| A | Lebar penuh + tabel otomatis jadi kartu di HP (satu aturan CSS + skrip kecil yang memberi label kolom) | **Dipilih pemilik** |
| B | Lebar penuh saja, tabel tetap digeser di HP | Ditolak: masalah HP tetap |
| C | Rombak per halaman | Ditolak: 52 halaman, lama, tidak seragam |

## Rancangan
1. **Lebar penuh:** batas `max-width: 1340px` dihapus dari `main`, `.atas`, `.dibuat-oleh`; isi mengikuti lebar layar.
2. **Tabel jadi kartu di layar ≤ 700 px** (HP), untuk semua tabel di halaman dan dialog:
   - Skrip `public/js/tabel-kartu.js` mengamati perubahan isi halaman; tiap `td` mendapat `data-label` = teks judul kolomnya
     (baris judul pertama tabel, memperhitungkan `colspan`).
   - CSS: baris judul disembunyikan; tiap baris jadi kartu; tiap sel satu baris "label · nilai"; sel tanpa label (foto,
     centang, tombol aksi) tampil penuh tanpa label; baris total (`th`) tampil penuh.
   - Tabel isian di form (berisi `input`) juga jadi kartu: label di atas isian.
   - Pengecualian lewat kelas `tanpa-kartu` bila ada tabel yang lebih jelas tetap tabel (ditentukan saat cek browser).
3. **Tablet (701–1100 px):** tabel tetap tabel dengan gulir ke samping seperti sekarang.
4. Cetakan / faktur / gambar WA tidak berubah (dibuat di jendela terpisah, tidak terkena aturan ini).

## Batasan & anti-sasaran
Tanpa perubahan server dan data. Anti-sasaran: tombol tidak bisa ditekan di HP; isian form tidak bisa diisi;
pencarian keyboard / pop-up hasil terpotong; tampilan PC berubah selain lebar penuh.

## Diserahkan ke pembangun
Detail gaya kartu (ikut warna `.kartu` yang ada), daftar tabel yang dikecualikan, dan pemeriksaan browser di 375 px,
768 px, 1366 px, dan 1920 px pada halaman utama (Stok Barang, Purchase Order + form + detail, Barang Masuk, Pesanan,
Kasir, Laporan Keuangan).
