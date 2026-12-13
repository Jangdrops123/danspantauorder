# Pratinjau cetak semua dokumen + tab Detail Penjualan

Disetujui pemilik 13 Des 2026 ("Ya, sesuai"). Dua bagian, dikerjakan berurutan: **B dulu, lalu A**.

## Tujuan
Pemilik bisa melihat dokumen persis seperti hasil cetak sebelum mencetak, menyimpan PDF, atau mengirim gambar PNG
tanpa mencetak dulu. Laporan Penjualan Offline mendapat rincian per nota beserta HPP dan laba kotor.

Bukan tujuan: mengubah struk kasir (sudah punya pratinjau sendiri, `public/js/struk.js`); label pesanan marketplace
(tidak dicetak dari aplikasi ini); tombol WA/Gambar yang sudah ada di PO dan Laporan (tetap seperti sekarang);
pustaka baru (html2canvas / html-to-image); berkas `.tsx` (aplikasi memakai JavaScript biasa tanpa build).

Gagal bila: jendela asal (mis. rincian Barang Datang di PO, Slip Gaji) tertutup saat pratinjau dibuka; menu/sidebar
ikut tercetak; tabel panjang terpotong di PDF atau gambar.

## Pendekatan
Satu tempat: `cetakDokumen(judul, isiHtml, idPerusahaan)` di `public/js/gudang-bersama.js` adalah satu-satunya jalan
cetak dokumen (PO, Barang Masuk, Retur Beli, Slip/Rekap Gaji, Opname, Laporan, Laporan Keuangan — ±12 pemanggil,
langsung atau lewat `cetakDokumenMilik`). Fungsi itu diubah agar membuka pratinjau; pemanggil tidak diubah.
Alternatif yang ditolak: menambah pratinjau di tiap halaman (12 salinan); komponen modal umum yang juga dipakai struk
(struk sudah selesai dan teruji, menyatukannya hanya memindah kode).

## B. Pratinjau cetak (`public/js/pratinjau-cetak.js`, < 500 baris)
- `cetakDokumen` dipindah ke berkas baru ini dan membuka **jendela pratinjau terpisah** (`<dialog id="dialog-cetak">`
  di `index.html`, seperti `#dialog-tanya`), bukan `#dialog`, karena beberapa tombol Cetak ada di dalam `#dialog`.
  Esc / Tutup hanya menutup pratinjau.
- Bingkai gelap seperti dialog lain; isi = `htmlDokumen(...)` di dalam `<iframe>` (gaya aplikasi tidak bocor),
  kertas putih, diperkecil agar muat lebar layar; gulir vertikal untuk dokumen panjang.
- Pilihan kertas **A4 Tegak** (bawaan) / **A4 Mendatar**, diingat di `localStorage` `dpo_kertas`.
- Tombol: **Cetak / Save PDF** (jendela baru seperti sekarang, `@page { size: A4 portrait|landscape; margin: 12mm }`,
  pop-up diblokir → `beritahu`), **Simpan Gambar (PNG)**, **Tutup**.
- PNG: lebar 900 px (tegak) / 1200 px (mendatar), skala 2 lewat `skalaGambar`, langsung diunduh. Pembuatan gambar
  di `kirimGambarDokumen` dipisah jadi fungsi yang mengembalikan blob, dipakai keduanya; alur bagikan WA yang ada tetap.
  Nama berkas: argumen opsional ke-4 `cetakDokumen(..., { namaFile })`; tanpa itu = judul, karakter terlarang → `-`,
  spasi → `_`, `.png`. Terlalu panjang (`skalaGambar` = 0) → pesan "pakai PDF" seperti sekarang.
- Semua baris yang dikirim pemanggil ikut tergambar; pratinjau tidak memotong.

## A. Tab Detail Penjualan (Laporan Penjualan Offline)
- Jenis laporan baru `pos-detail` di `src/layanan-laporan.js`: judul "Detail Penjualan", izin `kasir-laporan`,
  kelompok `offline`, tab **terakhir** (tab bawaan tetap Penjualan per Barang). Mengikuti Dari, Sampai, Toko,
  Pelanggan (`saringJual`), perusahaan aktif.
- Hanya nota sah (bukan batal). Kolom: Nomor Nota, Waktu, Pelanggan, Kasir, Barang ("KODE ×2, KODE ×3"),
  Qty, Metode Bayar, Omzet, HPP, Laba Kotor. HPP dan Laba Kotor hanya bila akun boleh melihat modal (`denganHpp`).
- Ringkasan: Transaksi, Terjual (qty), Omzet, HPP, Laba Kotor (dua terakhir hanya `denganHpp`).
- Klik nomor nota → `cetakStruk(await api('/pos/jual/<id>'))` (endpoint sudah mengizinkan `kasir-laporan`).
- Nama Excel semua tab: `[Judul_Tab]_[Dari]_sd_[Sampai].xlsx`, mis. `Detail_Penjualan_2026-12-01_sd_2026-12-13.xlsx`;
  PDF/PNG laporan memakai nama yang sama berakhiran `.png`. Kolom angka/rupiah di Excel berupa angka (bukan teks).
- Layar, PDF, Gambar, dan Excel tetap dari satu data server (sudah begitu); PDF/Gambar memuat semua baris yang dimuat
  (hingga 5.000), bukan hanya halaman layar.

## Diserahkan ke pembangun
Cara memperkecil iframe agar muat; urutan kolom persis; cara sel nomor nota bisa diklik di `htmlLaporan` (hanya di
layar, bukan di PDF/PNG).
