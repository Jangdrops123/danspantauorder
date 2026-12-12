# Barang Masuk dari PO: barang di luar PO boleh masuk dengan tanda

Disetujui pemilik 2026-12-12 (rancangan singkat).

## Maksud
Saat barang datang untuk sebuah PO, barang yang tidak ada di PO itu tetap boleh dicatat masuk, tapi harus jelas
ditandai, supaya gudang tidak perlu berhenti scan dan pengelola bisa melihat mana yang di luar pesanan.

## Sudah berjalan (tidak diubah)
- Sisa PO per barang (dipesan - sudah datang); penerimaan bertahap; PO "datang sebagian" sampai selesai / ditutup.
- Barang di luar PO tidak mengurangi sisa barang PO.
- Harga beli beda dari PO: jendela persetujuan sebelum posting.
- Draf tidak mengubah stok / HPP; posting satu transaksi: stok, barang baru, HPP rata-rata tertimbang, status PO.
- **Aturan status PO tetap (pilihan C):** selesai otomatis hanya bila datang pas; ada barang di luar PO atau lebih
  → ditutup manual dengan alasan.

## Pendekatan
- A: PO selesai otomatis bila semua barang PO terpenuhi (luar PO / lebih tidak menghalangi).
- B: luar PO tidak menghalangi, lebih tetap tutup manual.
- C: aturan lama. **Dipilih pemilik: C.**

## Yang dibuat
1. Scan di panel scan PO: kode yang tidak ada di PO **diterima** (+1 di Daftar barang), bunyi "awas", info kuning
   non-blocking "KODE ditambahkan sebagai barang di luar PO". Kode yang belum ada di master: diterima, info
   "barang baru, dibuat saat posting". Kotak "Barang di luar PO" tetap ada.
2. Daftar barang (form): lencana merah "Di Luar PO" bila PO dipilih dan barangnya tidak ada di PO; lencana kuning
   "lebih N dari sisa PO" bila jumlah > sisa. Diperbarui saat jumlah berubah, scan, atau PO diganti.
3. Dokumen yang sudah diposting / cetak: lencana "Di Luar PO" di tabel barang (dari `detail()` → `luar_po`).
4. Scan ganda: kode yang sama dalam 400 ms diabaikan.

## Bukan bagian
- Kolom penanda di database (`is_out_of_po`): tanda dihitung dari isi PO (`po_item`), selalu sama, tidak basi.
- Perubahan status PO, perhitungan sisa, HPP, posting.

## Diserahkan ke pembuat
Letak lencana di baris, teks persis info, warna lencana dari kelas yang sudah ada (`s-batal`, `s-retur`).
