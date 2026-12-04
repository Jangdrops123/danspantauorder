# Rancangan: Fitur PO — susulan, aturan selesai, faktur gabungan, gambar faktur via WA (Bagian 2b)

Tanggal: 4 Desember 2026 · Sumber: `Updater.txt` bagian 2.c · Bagian 2a (pencarian keyboard) sudah selesai.

## 1. Maksud
Tim pembelian sering menambah pesanan ke pemasok yang sama setelah PO awal dikirim. Mereka butuh PO **susulan** yang
menempel ke PO awal, laporan yang menggabungkan keduanya, dan cara cepat mengirim faktur ke pemasok lewat WhatsApp.
Selain itu PO tidak boleh tertutup otomatis bila barang datang **tidak pas**.

## 2. Keputusan pemilik
| # | Keputusan |
|---|---|
| K1 | **PO susulan = pesanan tambahan** ke pemasok yang sama, menempel pada PO awal (induk). Susulan hanya dibuat dari PO induk; susulan tidak bisa punya susulan. |
| K2 | Induk dan susulan **tetap terpisah**: Barang Masuk memilih salah satu; masing-masing punya sisa dan status sendiri. Faktur gabungan hanya laporan. |
| K3 | PO **otomatis Selesai hanya bila barang datang pas** dengan PO. Lebih atau kurang → tetap terbuka, ditutup manual dengan alasan. |
| K4 | Kirim faktur via WA berupa **gambar (PNG)**. HP: menu bagikan bawaan → WhatsApp. PC: gambar diunduh, dilampirkan sendiri. |
| K5 | Gambar dibuat dari **tampilan faktur cetak yang sudah ada** (cara A): satu desain untuk cetak, PDF, dan gambar. |

## 3. Sasaran / bukan sasaran / anti-sasaran
**Sasaran:** membuat susulan dari detail PO induk; faktur status gabungan induk + susulan; catatan per barang dan
catatan PO tampil di semua faktur; opsi kolom barcode; gambar faktur dikirim lewat menu bagikan; kolom riwayat
penerimaan di daftar PO; ringkasan PO di Barang Masuk setelah PO dipilih.

**Bukan sasaran:** sambungan WhatsApp API; mengirim otomatis ke nomor pemasok; menggabungkan penerimaan induk dan
susulan (K2); mengubah status PO lama yang sudah "Selesai" karena datang lebih (tidak dimigrasi); tampilan responsif (Bagian 3).

**Anti-sasaran:** susulan berbeda pemasok dari induknya; susulan dari susulan (lewat API pun ditolak); PO tertutup
otomatis padahal ada barang lebih atau barang di luar PO; gambar faktur berbeda isi dari versi cetak; tagihan, HPP,
atau riwayat penerimaan PO lama berubah.

## 4. Keadaan sekarang
- `src/layanan-po.js`: status `draf → dipesan → sebagian → selesai | batal`; `segarkanStatus` (baris 182) menandai
  selesai bila semua `diterima >= jumlah` (jadi lebih pun selesai); `tutup(db,id,alasan,oleh)` butuh alasan ≥ 3 huruf;
  `detail` memuat `items` (dipesan/diterima/sisa/lebih), `luar_po`, `penerimaan`, `tagihan`; `daftar` untuk tabel PO;
  `pantauan` = PO berjalan per pemasok.
- Tabel `po` punya `catatan` (catatan umum); `po_item` belum punya catatan.
- Cetak: `cetakDokumen(judul, isiHtml, idPerusahaan)` di `public/js/gudang-bersama.js` membuka jendela cetak berisi
  kop (logo dari `/api/perusahaan/:id/logo`) + isi; "PDF" = Cetak → Simpan sebagai PDF. `cetakPenerimaanPo(p, mode)`
  di `public/js/po-pantau.js` mencetak ringkasan / sisa / selisih. Tombol "Cetak PO" di `public/js/hal-po.js:161`.
- Barang Masuk (`public/js/hal-terima.js`) memilih PO dari `/terima/po-terbuka` (status dipesan / sebagian).

## 5. Rancangan
### 5.1 Data (tambahan saja)
`tambahKolom`: `po.induk_id INTEGER` (kosong = PO biasa / induk), `po_item.catatan TEXT`.

### 5.2 PO susulan
- Tombol **"Buat PO susulan"** di detail PO yang `induk_id` kosong dan status `dipesan` / `sebagian` / `selesai`
  (belum batal, bukan draf). Membuka form PO baru: pemasok, termin, PPN, harga termasuk PPN disalin dari induk dan
  pemasok **tidak bisa diganti**; barang diisi dengan pencarian keyboard (kosong di awal).
- Server menolak `induk_id` yang menunjuk susulan, PO draf / batal, PO perusahaan lain, atau pemasok berbeda.
- Susulan mengikuti alur PO biasa (draf → dipesan → …), nomor sendiri. Detail dan daftar PO menampilkan
  "Susulan dari PO/…" (tautan ke induk); detail induk menampilkan daftar susulannya.

### 5.3 Aturan selesai (K3)
- `segarkanStatus`: selesai otomatis hanya bila **setiap** barang `diterima === jumlah` **dan** tidak ada barang di luar PO.
  Selain itu `sebagian` (ada penerimaan) atau `dipesan`.
- Tutup manual: pilihan alasan **"Periode PO expired"** atau **"PO selesai"** + catatan opsional; tersimpan di
  `alasan_tutup` sebagai "<alasan>: <catatan>". Tombol tutup memakai teks "Tutup PO".

### 5.4 Faktur
- **Cetak PO** (untuk pemasok) dan **faktur status** menampilkan catatan per barang (kolom Catatan, hanya bila ada isi)
  dan catatan PO (di bawah tabel). Form PO mendapat kolom Catatan per barang (`pasangIsianBarang` opsi `catatan`).
- Pilihan **"Tampilkan barcode"** (centang, default mati) menambah kolom Barcode di faktur yang dicetak / digambar.
- **Faktur status gabungan** (tombol di detail PO induk yang punya susulan): satu bagian per PO (induk, lalu susulan
  urut nomor) berisi barang, dipesan, datang, sisa, lebih, status PO; lalu total keseluruhan (pcs dan nilai).

### 5.5 Gambar faktur & WA (K4, K5)
- Fungsi bersama membuat **PNG** dari HTML faktur yang sama dengan isi `cetakDokumen` (kop + isi), tanpa pustaka:
  SVG `foreignObject` → `canvas` → PNG. Logo dimuat dulu menjadi data URL agar ikut tergambar; gaya ditulis di dalam faktur.
- Tombol **"Kirim gambar (WA)"** di samping tombol cetak faktur: bila `navigator.canShare({files})` → menu bagikan
  bawaan; selain itu unduh `PO-<nomor>.png` dan tampilkan pesan "Gambar terunduh. Lampirkan di WhatsApp Web."
- Simpan PDF tetap lewat Cetak (sudah ada).

### 5.6 Daftar PO & Barang Masuk
- Daftar PO: kolom **Penerimaan** = jumlah dokumen Barang Masuk terposting + tanggal terakhir ("2× · 03/12").
- Barang Masuk: setelah PO dipilih, kotak ringkasan isi PO (barang, dipesan, sudah datang, sisa) di bawah pilihan PO.

## 6. Pendekatan
| | Cara | Keputusan |
|---|---|---|
| Data | Kolom `po.induk_id` | Satu-satunya yang masuk akal; tabel terpisah tidak perlu |
| Gambar A | HTML faktur cetak → SVG foreignObject → canvas → PNG | **Dipilih**: satu desain, kode kecil; risiko logo / huruf → logo jadi data URL, gaya di dalam faktur, dicek di browser |
| Gambar B | Gambar ulang faktur dengan canvas | Ditolak: kode banyak, desain dobel |
| Gambar C | Dibuat di server | Ditolak: butuh pustaka berat |

## 7. Keputusan Claude (bisa dikoreksi)
- Susulan boleh dibuat dari induk yang sudah Selesai (pemesanan tambahan setelah barang awal lengkap).
- Barang di luar PO dihitung "tidak pas" → PO tidak tertutup otomatis.
- PO lama yang sudah Selesai karena barang lebih tidak dibuka lagi.
- Kolom barcode di faktur default mati.
- Nama berkas gambar `<Jenis>-<nomor>.png`, misalnya `PO-PO-2026-12-0001.png`, `Faktur-gabungan-PO-2026-12-0001.png`
  (garis miring nomor diganti tanda minus).
- **Dokumen yang tercakup:** catatan per barang + catatan PO tampil di **semua** cetakan PO (Cetak PO, PDF ringkasan /
  sisa / sisa & selisih, faktur gabungan) karena semuanya memakai tabel barang PO. Pilihan **barcode** dan tombol
  **"Kirim gambar (WA)"** hanya di **Cetak PO** (untuk pemasok) dan **faktur gabungan**; tiga PDF penerimaan tetap
  seperti sekarang (dokumen internal).
- **Nilai di faktur gabungan:** tiap bagian memakai angka PO itu sendiri (sudah termasuk PPN masing-masing:
  `total_nilai` dipesan dan `nilai_diterima` datang); total keseluruhan = jumlah angka per PO. Barang di luar PO
  ditampilkan di bagian PO-nya seperti cetakan "sisa & selisih", tidak ikut nilai.
- **PO lama yang Selesai karena barang lebih tidak perlu dilindungi khusus:** status hanya dihitung ulang saat Barang
  Masuk PO itu diposting atau dibatalkan. PO Selesai tidak bisa dipilih di Barang Masuk, jadi hanya pembatalan
  penerimaan yang menghitung ulang, dan saat itu memang datanya berubah sehingga status baru yang benar.
- Termin dan tanggal kirim susulan boleh diubah; pemasok dan PPN mengikuti induk.

## 8. Diserahkan ke pembangun
Susunan fungsi, tampilan tombol dan kotak ringkasan (ikut gaya yang ada), ukuran gambar (lebar ±900 px, skala 2 untuk
ketajaman), uji untuk: aturan selesai (pas / lebih / kurang / luar PO), validasi `induk_id`, daftar susulan di detail.

## 9. Revisi pemilik (4 Desember 2026, setelah uji ulang)
| # | Revisi | Menggantikan |
|---|---|---|
| R1 | Pilihan **"Tampilkan barcode di faktur" dihapus** beserta kolom barcode. | §5.4 pilihan barcode, §7 "kolom barcode default mati" |
| R2 | **Faktur gabungan = satu tabel barang**: barang yang sama dari induk + susulan dijumlahkan per baris (dipesan, datang, sisa, lebih, catatan). Di atasnya daftar PO yang ikut (nomor, status, nilai); di bawahnya total. Daftar PO di layar tetap terpisah. | §5.4 "satu bagian per PO" |
| R3 | **Rincian tiap barang datang**: kartu "Barang masuk untuk PO ini" memberi urutan ke-1, ke-2, …; klik membuka pop-up barang + jumlah kiriman itu. Data ikut di `GET /po/:id` (tanpa izin Barang Masuk tambahan). | baru |
| R4 | **Aksi detail PO dikelompokkan**: satu tombol menu per kelompok — Proses (Catat barang datang, Catat tagihan, Buat PO susulan), Cetak (Cetak PO, Faktur gabungan, PDF ringkasan / sisa / sisa & selisih), Kirim WA (Gambar PO, Gambar faktur gabungan), Tutup (Tutup PO, Batalkan PO). Isi menu mengikuti status. | §5.2/§5.5 tombol terpisah |
| R5 | **Daftar PO: susulan tepat di bawah PO induknya** (menjorok), walau nomornya lebih baru. | §5.6 |
| R6 | Pilihan PO di Barang Masuk memberi tanda "susulan dari <nomor induk>". | temuan uji ulang |
| R7 | Perbaikan bug: kolom catatan per barang bernama `catatan_barang` agar catatan umum PO / keperluan Pengajuan tidak tersimpan kosong. | temuan uji ulang |
| R8 | Menu aksi per kelompok membuka **ke bawah**, atau **ke atas** bila ruang di bawah layar tidak cukup dan ruang di atas lebih lega. | R4 (arah menu) |
