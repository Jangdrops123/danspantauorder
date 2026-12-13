# Pop-up konfirmasi pengganti dialog bawaan browser

Tanggal: 13 Des 2026 · Branch `sinkron`

## Maksud

Dialog bawaan browser (`confirm`, `alert`, `prompt`) menampilkan "localhost:3400 says", tampil di atas layar, dan tidak sesuai tema. Semua diganti dengan pop-up di tengah layar yang mengikuti tema aplikasi. Logika sesudah tombol ditekan tidak berubah.

## Cakupan

- 53 `confirm`, 29 `alert`, dan 8 `prompt` di 33 file `public/js/`. Folder `src/` tidak punya satu pun.
- `prompt` ikut diganti karena juga memunculkan "localhost says". Contohnya alasan batal PO, alasan batal Barang Masuk, alasan batal transfer, alasan tolak pengajuan, sandi baru, dan nama toko/kategori/perusahaan.
- Pengaman isian belum disimpan ikut diganti: pindah halaman (`jaga-isian.js`) dan menutup jendela (`mulai.js`).

**Di luar cakupan:** peringatan Chrome "Tinggalkan situs?" saat tab ditutup atau dimuat ulang (`beforeunload`). Browser tidak mengizinkan peringatan ini diganti.

## Pendekatan

1. **Dipilih: satu pembantu global di `inti.js` dengan `<dialog id="dialog-tanya">` sendiri.** Pop-up ini muncul di atas jendela yang sedang terbuka (`#dialog`). Hasilnya dikembalikan sebagai Promise.
2. Memakai `#dialog` yang sudah ada: ditolak. Banyak konfirmasi muncul dari dalam jendela formulir, sehingga isi jendela itu akan tertimpa.
3. Pustaka luar (SweetAlert dan sejenisnya): ditolak. Menambah dependensi untuk sesuatu yang cukup ditulis sekitar 50 baris.

## Rancangan

Tiga fungsi global di `public/js/inti.js` dipakai semua halaman.

- `tanya(pesan, { judul = 'Konfirmasi', ya = 'Ya, lanjutkan', bahaya = false })` mengembalikan `Promise<boolean>`.
  - `bahaya` membuat tombol utama berwarna merah.
  - Konfirmasi hapus, batal, atau kosongkan memakai `bahaya: true` dengan label tombol seperti "Hapus", "Batalkan", atau "Kosongkan".
- `beritahu(pesan, { judul = 'Perhatian' })` mengembalikan `Promise<void>` dan hanya punya tombol "OK".
- `minta(pesan, { judul, nilai = '', jenis = 'text', wajib = false })` mengembalikan `Promise<string|null>`. Hasilnya `null` kalau dibatalkan.
  - `jenis: 'password'` dipakai untuk sandi baru.
  - Tombol utama baru aktif setelah ada isian bila `wajib`.

**Tampilan:**
- Kartu di tengah layar dengan latar gelap semi-transparan dan sedikit blur (`::backdrop`).
- Isi kartu: ikon peringatan, judul, pesan (baris baru tetap baris baru), lalu tombol "Batal" (sekunder) dan tombol utama.
- Warna dan sudut memakai variabel tema dari `gaya.css`, jadi ikut tema yang aktif.
- Kartu memakai lebar maksimum 420 px; di HP lebarnya penuh dikurangi tepi.

```
┌──────────────────────────────────────┐
│  ⚠  Konfirmasi hapus                 │
│                                      │
│  Hapus 3 barang terpilih?            │
│                                      │
│              [ Batal ]  [ Hapus ]    │
└──────────────────────────────────────┘
```

**Keyboard:**
- Enter = tombol utama, Esc = Batal.
- Fokus awal: tombol utama, atau kotak isian untuk `minta`.
- Setelah pop-up tertutup, fokus kembali ke elemen sebelumnya.

**Penggantian:**
- `if (!confirm(x)) return;` diganti `if (!await tanya(x, {...})) return;`.
- `alert(x)` diganti `beritahu(x)`. Penunggu (`await`) dipakai hanya bila kode sesudahnya bergantung pada pengguna sudah menutup pesan.
- `prompt(x, v)` diganti `await minta(x, { nilai: v })`.
- Handler yang belum `async` dijadikan `async`.

**Pengaman isian:**
- `bolehTinggalkan()` menjadi async. Di `pindah()`, alamat dikembalikan dulu, pengguna ditanya, lalu bila setuju alamat tujuan dibuka.
- Untuk `#dialog`: event `cancel` selalu dicegah bila ada isian; pengguna ditanya, lalu jendela ditutup bila setuju. Klik di luar jendela sama.
- `test/jaga-isian.test.js` disesuaikan dengan versi async.

**Tes:** satu tes `test/tanya.test.js` (vm + DOM tiruan seperti `bukti-terima.test.js`) untuk tiga hal:
- Enter menghasilkan `true` dan Esc menghasilkan `false`;
- `minta` menghasilkan nilai isian, atau `null` kalau dibatalkan;
- pesan ditampilkan sebagai teks, bukan HTML.

Pemeriksaan akhir: `grep` memastikan tidak ada lagi `confirm(`, `alert(`, atau `prompt(` di `public/js`, lalu cek layar untuk Kasir "Kosongkan daftar belanja?", hapus barang di Stok, batal PO (`minta`), dan pengaman pindah halaman.

## Batasan

- Logika bisnis sesudah konfirmasi tidak diubah.
- Setiap file tetap di bawah 600–700 baris.
- Teks pesan yang sudah ada dipertahankan. Hanya judul dan label tombol yang ditambahkan.

## Diserahkan ke pelaksana

- Judul dan label tombol per pemanggilan, sesuai aksinya.
- Pemanggilan `alert` mana yang perlu `await`.
