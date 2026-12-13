# Pratinjau dan cetak Struk Kasir (80 / 58 mm)

Tanggal: 13 Des 2026 · Branch `sinkron` · Disetujui pemilik

## Maksud

Struk kasir dicetak sebagai halaman A4 dengan isi 72 mm di tengah, sehingga hasil cetak dan PDF-nya kecil dan banyak ruang kosong. Struk harus pas seukuran kertas thermal, bisa dicetak atau disimpan sebagai PDF, dan bisa disimpan sebagai gambar untuk dikirim ke pembeli.

## Keadaan sekarang

- `cetakStruk(f)` di `public/js/hal-kasir.js` membuka jendela baru, lalu langsung `print()`.
  - `@page { size: portrait }` membuat halamannya A4.
  - Isinya hanya selebar 72 mm.
- Dipanggil dari tiga tempat:
  - layar sesudah bayar (`#struk-kasir`);
  - riwayat di halaman Kasir (`data-struk`);
  - Riwayat Penjualan (`hal-kasir-riwayat.js`).
- Gambar dokumen sudah dibuat tanpa pustaka (`kirimGambarDokumen`, HTML → SVG foreignObject → kanvas).

## Pendekatan

1. **Dipilih: pratinjau di jendela aplikasi (`bukaDialog`), lalu cetak lewat jendela kecil terpisah yang hanya berisi struk.** UI aplikasi otomatis tidak ikut tercetak.
2. **Ditolak: cetak dari halaman yang sama dengan `@media print` menyembunyikan seluruh aplikasi.** Rawan dialog, menu, atau halaman lain ikut tercetak, dan memengaruhi gaya cetak global.
3. **Ditolak: `html2canvas` / `html-to-image`.** Menambah dependensi, padahal aplikasi tanpa build sudah punya cara SVG → kanvas.

**Catatan teknis:** `@page { size: 80mm auto }` tidak sah, sehingga Chrome kembali ke A4. Tingginya harus angka. Karena itu tinggi isi struk diukur di jendela cetak, lalu ditulis `@page { size: <lebar>mm <tinggi>mm; margin: 2mm }`.

## Rancangan

**File baru `public/js/struk.js` (< 400 baris), dimuat sesudah `gudang-bersama.js`:**
- `htmlStruk(f, lebar)` mengembalikan HTML isi struk (bagian dalam `<body>`). Fungsi ini murni, jadi bisa dites.
- `cetakStruk(f)` membuka pratinjau dan menggantikan fungsi lama di `hal-kasir.js`. Nama fungsinya tetap, supaya ketiga pemanggil tidak berubah.

**Pratinjau (`bukaDialog`):**
- Judul "Struk <nomor>" dan tombol Tutup.
- Pilihan lebar **80 mm** (bawaan) atau **58 mm**. Pilihan diingat di `localStorage` dengan kunci `dpo_lebar_struk`.
- Kartu putih selebar kertas sebenarnya (`<lebar>mm`) menampilkan struk dengan gaya yang sama seperti hasil cetak.
- **Tombol gabungan `Cetak Struk` | `▾`:**
  - Bagian utama langsung mencetak.
  - `▾` membuka menu dengan dua pilihan: "Cetak / Save PDF" dan "Simpan Gambar (PNG)".
  - Menu tertutup saat klik di luar atau Esc.
- Frame dan tombol memakai gaya `gaya.css` (gelap, ringkas).

**Cetak:**
- Jendela `window.open` berisi struk saja, dengan `html, body { width: <lebar - 4>mm; margin: 0 }`.
- Sesudah dirender, tinggi `body` diukur dalam mm, lalu `<style>@page { size: <lebar>mm <tinggi + 4>mm; margin: 2mm }</style>` ditambahkan, lalu `print()`.
- Kalau pop-up diblokir, tampilkan `beritahu` seperti sekarang.

**PNG:**
- Struk saja, skala 2, latar putih, tanpa tepi kosong, lebar sesuai kertas (80 mm ≈ 302 px, 58 mm ≈ 219 px).
- Langsung diunduh dengan nama `Struk_<nomor>.png`, di mana `/` dan karakter tidak sah diganti `-`.
- Memakai cara SVG → kanvas yang sudah ada. Bila perlu, bagian umum dipisah dari `kirimGambarDokumen` tanpa mengubah perilakunya.

**Tipografi:**
- `"Courier New", monospace`, warna `#000`, 11–12 px; di 58 mm sedikit lebih kecil.
- Kop berisi nama usaha dan toko, rata tengah.
- Setiap barang: nama di baris sendiri, lalu "qty x harga" di kiri dan subtotal rata kanan.
- Garis putus-putus sebagai pemisah. TOTAL tebal. Tanda DIBATALKAN dipertahankan.
- Isi struk (field yang ditampilkan) sama seperti sekarang.

## Batasan

- Isi dan data struk tidak berubah.
- Pemanggil tetap `cetakStruk(f)`.
- Tanpa dependensi baru.
- Pemeriksaan pengganti `tsc` / `npm run build` (yang tidak ada di proyek ini): `node --check` dan seluruh tes.

## Tes

`test/struk.test.js` (vm) untuk `htmlStruk`:
- memuat nomor, nama barang, "2 x", subtotal, TOTAL, dan Kembali hanya bila tunai;
- menampilkan DIBATALKAN bila batal;
- nama barang di-esc.

Nama file PNG dites lewat fungsi kecil `namaFileStruk(nomor)`.

## Diserahkan ke pelaksana

Ukuran huruf persis per lebar, dan letak menu ▾ (di bawah tombol, rata kanan).
