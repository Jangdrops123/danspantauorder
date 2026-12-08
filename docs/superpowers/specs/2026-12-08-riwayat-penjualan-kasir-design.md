# Riwayat Penjualan di Modul Kasir

## Maksud
Pemilik ingin melihat penjualan kasir yang sudah lewat (bukan hanya giliran jaga yang sedang buka),
lengkap dengan nama pelanggan dan catatan, serta bisa mengubah dan membatalkannya, khusus untuk akun yang
diizinkan di Hak Akses.

Yang ada sekarang dan tidak cukup:
- Layar Kasir > "Penjualan giliran ini": hanya giliran yang sedang buka; batal butuh sandi admin.
- Kasir > Laporan Kasir: semua tanggal, tetapi ikut menampilkan uang laci, selisih, dan laba; tidak bisa ubah/batal.

## Tujuan
- Halaman baru **Kasir > Riwayat Penjualan** (`#/kasir-riwayat`).
- Daftar penjualan dengan saring tanggal dan pencarian (nomor, pelanggan, catatan, kasir, barang); terbaru dulu.
- Kolom: nomor, waktu, toko, kasir, barang, total, cara bayar, **pelanggan**, **catatan** (kosong bila tidak diisi), status batal.
- Tombol **Struk** (cetak ulang) untuk semua yang boleh melihat.
- Tombol **Edit** dan **Batalkan** hanya untuk akun yang diizinkan.

## Bukan tujuan
- Mengubah barang, jumlah, harga, atau cara bayar. Salah barang = batalkan lalu input ulang di kasir.
- Pengembalian uang sebagai pengeluaran hari ini (retur). Pembatalan menghapus di tanggal asli.
- Mengubah layar kasir, jendela "Penjualan giliran ini", atau Laporan Kasir.

## Anti-tujuan
- Akun yang hanya boleh melihat riwayat ikut melihat uang laci, selisih, atau laba/HPP.
- Pembatalan yang membuat stok atau kas tidak seimbang, atau menembus bulan yang sudah tutup buku.
- Akun tanpa izin bisa mengubah/membatalkan lewat API langsung (izin harus dicek di server, bukan hanya tombol disembunyikan).

## Hak akses (diputuskan)
Grup Kasir di Hak Akses mendapat dua centang baru:
1. **Riwayat Penjualan**: boleh membuka halaman, melihat, dan mencetak struk.
2. **Riwayat Penjualan: ubah & batalkan**: boleh Edit dan Batalkan. Centang ini bukan menu (tidak muncul di navigasi);
   Hak Akses saat ini hanya berisi centang menu, jadi perlu satu jenis centang "tindakan".

Admin selalu boleh semuanya (seperti aturan yang ada). Penjualan perusahaan lain tidak terlihat (lingkup perusahaan akun).
Edit/batal tanpa izin ditolak server dengan 403.

## Edit (diputuskan: pelanggan dan catatan saja)
- Pelanggan: pilih dari daftar Pelanggan (seperti di kasir) atau ketik nama bebas; boleh dikosongkan.
  Pelanggan nonaktif tidak bisa dipilih (aturan `pelanggan.untukJual` yang sudah ada).
- Catatan: teks bebas, maksimal 200 karakter, boleh kosong.
- Stok, kas, HPP, dan laporan uang tidak berubah.
- Usulan saya: penjualan yang sudah dibatalkan tidak bisa diedit; perubahan dicatat di Admin > Riwayat Perubahan
  (siapa, kapan, nomor faktur).

## Batalkan (diputuskan: hapus di tanggal asli)
- Memakai `batalJual` yang sudah ada: stok dikembalikan, catatan kas penjualan dihapus, faktur tetap ada bertanda batal.
- Syarat "giliran jaga harus masih buka" tidak berlaku untuk jalur ini; tetap berlaku untuk pembatalan dari layar kasir.
- Bulan yang sudah tutup buku tetap ditolak (aturan `pastikanTerbuka` yang sudah ada).
- Alasan wajib (minimal 3 huruf). `batal_oleh` = nama akun yang membatalkan.
- **Usulan saya: tanpa sandi admin.** Izinnya sudah dari Hak Akses. Pembatalan dari layar kasir tetap butuh sandi admin.
- Angka laci giliran yang sudah ditutup tidak dihitung ulang. Usulan saya: Laporan Kasir menandai giliran itu
  "ada pembatalan setelah tutup" supaya selisihnya bisa dijelaskan.

## Pendekatan
- **A. Halaman baru Kasir > Riwayat Penjualan (dipilih).** Akses lihat terpisah dari akses ubah/batal, dan tidak membuka angka laci/laba.
- B. Tombol Edit/Batal di Laporan Kasir. Paling kecil, tetapi yang boleh melihat riwayat ikut melihat laci dan laba. Ditolak.
- C. Perluas jendela "Penjualan giliran ini" ke tanggal lalu. Terlalu sempit untuk saring tanggal dan pencarian. Ditolak.

## Batasan
- Ikuti pola yang ada: rute di `src/rute-pos.js`, layanan di `src/layanan-pos.js` (`daftarJual`, `detailJual`, `batalJual`),
  halaman di `public/js/hal-kasir-*.js`, menu di `public/js/menu.js`, `cetakStruk` yang sudah ada.
- Penguncian: edit mengunci baris `pos_jual`; batal memakai urutan kunci `batalJual` (pos_jaga lalu pos_jual).
- Daftar dibatasi 500 baris terbaru per permintaan, seperti Laporan Kasir.
- Tes: izin (lihat tanpa ubah → 403 pada edit/batal), edit pelanggan/catatan, batal pada giliran tertutup
  (stok dan kas kembali), batal di bulan tutup buku ditolak.

## Diserahkan ke pembangun
- Cara menambah centang "tindakan" di Hak Akses (bentuk data izin dan tampilannya).
- Tata letak halaman dan dialog Edit/Batalkan, mengikuti gaya Laporan Kasir.
