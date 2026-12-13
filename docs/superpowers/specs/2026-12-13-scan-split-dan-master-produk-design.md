# Scan Gudang / Retur dua kolom, dan aksi Master Produk lewat centang — Rancangan singkat

Tanggal: 2026-12-13 · Disetujui pemilik (contoh interaktif "Ya. Sesuai"; urutan: Master Produk dulu)

## A. Master Produk (tabel Stok Gudang) — dikerjakan dulu

- Maksud: tabel lebih lega; aksi per barang lewat centang.
- Kolom ikon Edit (✎) dan Duplikasi (⧉) di kanan baris dihapus.
- Centang kiri + "pilih semua di halaman ini" dan bilah aksi massal sudah ada (khusus Admin) — dipakai.
- Bilah aksi: "N barang dipilih". Tepat 1 dipilih → Edit, Duplikat, Aktifkan, Nonaktifkan, Hapus, Batal pilih.
  Lebih dari 1 → tanpa Edit/Duplikat. Tidak ada yang dipilih → bilah hilang.
- Edit dan Duplikat memanggil form yang sama seperti tombol lama, dengan data barang yang dicentang (juga bila
  barangnya dicentang di halaman lain: data barang disimpan saat dicentang).
- Klik baris tetap membuka detail + kartu stok.
- Bukan tujuan: tabel lain (Pemasok, Pelanggan, Lokasi, dll.) — tombolnya hanya "Ubah", bukan Edit + Duplikat.

## B. Scan Gudang dan Retur dua kolom (berikutnya)

- Komputer (≥ 1024 px): judul + tombol tahap selebar layar; bawahnya kiri 60% (kotak scan, suara, hasil, daftar),
  kanan 40% panel kamera yang menempel saat digulir. Di bawah 1024 px satu kolom (kamera di bawah).
- Scan Gudang: kamera hanya di tahap 2; tahap 1, 3, 4 satu kolom penuh. Halaman Retur ikut dua kolom (revisi pemilik).
- Panel kamera (`kamera.js`, dipakai keduanya): video selebar kartu 16:9, tinggi minimal 280 px; tanda di pojok
  video **SIAP** / **● MEREKAM mm:ss** (merah) / **KAMERA MATI**; pilihan kamera, kualitas, tombol **Putar video**
  (hanya tampilan, 180°, diingat di browser), nyala/matikan, teks status, riwayat simpan.
- Tidak berubah: rekam otomatis saat resi di-scan, suara pembaca, pengiriman video ke server.

## Pendekatan

- Dipilih: memakai yang sudah ada (bilah massal Stok, `Kamera.pasang`) dan menata ulang dengan CSS grid.
- Ditolak: Putar yang ikut mengubah video tersimpan (perlu olah gambar sebelum rekam; mengubah logika rekam).
