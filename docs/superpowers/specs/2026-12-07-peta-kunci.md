# Peta Kunci Fase 3

Tanggal: 2026-12-07. Cabang: `fase3-kunci`. Dokumen ini hanya peta; tidak ada kode yang diubah.

## Dasar

- Stok = `SUM(mutasi_stok.jumlah)` per barang. HPP = `barang.modal`. Saldo kas = `kas_akun.saldo_awal + SUM(kas_mutasi.jumlah)`.
- Kunci hanya perlu bila kode **membaca** stok, modal, saldo, atau status, lalu **memutuskan/menulis** berdasar bacaan itu. Sisipan polos tanpa keputusan = "tidak perlu kunci".
- Urutan global: **dokumen → barang → kas_akun → nomor_dokumen**.
- Keputusan pengendali (progress.md, "Task 1: Ruling"):
  - Antar-tabel dokumen yang berbeda: **urut abjad nama tabel**. Baris `pengguna` dan `perusahaan` yang dipakai sebagai induk kunci termasuk tingkat dokumen (ikut abjad).
  - **Semua kunci diambil di awal alur**, sesuai urutan global, sebelum loop/keputusan apa pun. `nomor_dokumen` (UPDATE atomik, Task 2) selalu paling akhir.
  - Baris sejenis dikunci dalam satu kueri, id menaik: `WHERE id = ANY(?) ORDER BY id FOR UPDATE`. Alur yang berjalan atas banyak baris mengunci seluruh himpunan id sebelum loop.
  - **Tidak ada UNIQUE baru** di Fase 3. Cek-lalu-sisip tanpa batasan: kunci baris induk alami bila ada; bila tidak ada, balapan diterima dan dicatat di laporan Task 6 sebagai batasan yang diketahui.
- Kolom "kunci" menulis urutan lengkap yang harus diambil di awal alur. `↑` = id menaik dalam satu kueri.
- Kolom "tx?": `sendiri` = fungsi membuka `transaksi()` sendiri; `rute` = rute membungkusnya; `pemanggil` = selalu di dalam transaksi fungsi lain; `tidak` = tanpa transaksi. Task yang mengunci harus memastikan ada transaksi.
- Catatan FK: INSERT ke `mutasi_stok` / `kas_mutasi` mengambil kunci FK `KEY SHARE` pada baris `barang` / `kas_akun` induknya. Kunci itu tidak bentrok dengan sisipan lain, tetapi **mengantre di belakang `FOR UPDATE`** pada baris induk yang sama. Jadi sisipan polos (catatMutasi, kas.catat) otomatis menunggu alur yang sedang mengunci barang/akun itu; tidak perlu kunci tambahan, tetapi urutan kunci induk tetap berlaku.
- Rute di kolom "dipanggil dari" diperiksa dengan grep pada `src/rute*.js`, `src/alat-info.js`, dan `server.js` (berkas:baris disebut).
- `salin-ke-pg.js` dikecualikan sesuai brief.

## Pembantu bersama (dicatat sekali)

| Pembantu | Yang dilakukan | Pemanggil |
|---|---|---|
| `layanan-stok.js:catatMutasi` | INSERT `mutasi_stok` polos. Tidak membaca stok. Kunci menjadi tanggung jawab pemanggil yang memutuskan. | stok.stokMasuk, stok.stokKeluar, stok.stokOpname, stok.sinkronStokOrder, rijek.catat/tindak/batalTindak/hapus, retur-beli.kirim/batalkan, transfer.kirim/batalkan, terima.batalkan, opname.setujui, pos.jual, pos.batalJual |
| `layanan-stok.js:sinkronStokOrder` | Baca mutasi_stok milik satu order, sisipkan selisih terhadap kebutuhan. Perlu kunci baris `orders` (dokumen). Tidak memutuskan cukup-tidaknya stok, jadi tidak perlu kunci barang. | order.segarkanStatus, yang dipanggil oleh order.simpanOrder, scan.scanTahap/batalScan/kurirAmbil/catatRetur/batalRetur, pencairan.terapkanPencairan, desty-retur.terapkan |
| `penomoran.js:nomorBerikut` | Baca `nomor_dokumen.terakhir` lalu upsert; belum atomik. **Ditangani Task 2.** | rijek.catat, rijek.sinkronRetur, pengajuan.buat, po.pesan, terima.posting, retur-beli.kirim, transfer.minta, opname.buat, tagihan.buat, hutang-piutang.buat, pengeluaran.buat, buku.buatJurnal, pos.jual; tidak langsung lewat gaji.finalkan/putuskanKasbon, hutang-piutang.bayar (bunga), impor (pengeluaran/hutang-piutang) |

Penomoran di semua baris = "ditangani Task 2"; kolom kunci menyebut `nomor_dokumen` hanya untuk menunjukkan posisinya (terakhir).

## Tabel fungsi penulis

| file:fungsi | dipanggil dari (rute) | keadaan dibaca lalu dipakai | kunci (jenis + id, urutan global) | tx? | await luar DB di dalam tx? | tugas |
|---|---|---|---|---|---|---|
| auth.js:buatPengguna | POST /pengguna (rute.js:369), POST /siapkan (rute.js:98) | username belum dipakai; /siapkan: jumlah pengguna = 0 | UNIQUE `pengguna(username)` citext + 23505; /siapkan tanpa induk alami: balapan diterima | rute (/pengguna); tidak (/siapkan) | tidak | 6 |
| auth.js:ubahPengguna | POST /pengguna/:id (rute.js:379) | baris pengguna dibaca, lalu sandi/aktif/peran lama ditulis balik; cek "tidak menurunkan akun sendiri" | `pengguna` id | tidak | tidak | 5 |
| auth.js:gantiSandiSendiri | POST /sandi-saya (rute-admin.js:26) | sandi lama milik sendiri | — | tidak | tidak | tidak perlu kunci: hanya kolom sandi baris sendiri, penimpaan terakhir sah |
| auth.js:masuk | POST /masuk (rute.js:106), /siapkan | — | — | tidak | tidak | tidak perlu kunci: sisip sesi polos |
| auth.js:keluar | POST /keluar (rute.js:116) | — | — | tidak | tidak | tidak perlu kunci: hapus sesi sendiri |
| db.js:bukaDb | awal server | skema/data awal | — | sendiri | tidak | tidak perlu kunci: hanya saat mulai, satu proses |
| db.js:simpanPengaturan | POST /pengaturan (rute.js:384) dan banyak pembantu | — | — | tidak | tidak | tidak perlu kunci: upsert ON CONFLICT satu kunci tanpa baca; pemanggil baca-ubah-tulis JSON dicatat sendiri |
| kunci-buku.js:aturTutup | POST /buku-besar/tutup (rute-buku.js:45) | — (menimpa tanggal tutup) | tanpa kunci (menimpa, tidak membaca-memutuskan). Task 6: `pastikanTerbuka` **tidak** diberi FOR SHARE, jadi balapan dengan dokumen yang dibuat bersamaan diterima (laporan Task 6) | tidak | tidak | 6 |
| lapor.js:simpanTopik | POST /sambungan/telegram/topik (rute-lanjutan.js:34) | JSON `telegram_topik`/`telegram_lapor_mati` dibaca, diubah, ditulis ulang | baris `pengaturan` `telegram_lapor_mati`, `telegram_topik` FOR UPDATE (`denganKunciPengaturan`) | sendiri | tidak | 6 |
| telegram.js:simpanSambungan | POST /sambungan/telegram (rute-lanjutan.js:49) | — | — | tidak | tidak | tidak perlu kunci: tulis per kunci pengaturan |
| penomoran.js:nomorBerikut | lihat Pembantu | `nomor_dokumen.terakhir` | `nomor_dokumen` | pemanggil/tidak | tidak | tidak perlu kunci di Task 3–6: ditangani Task 2 |
| penomoran.js:simpanAturan | POST /penomoran/:jenis (rute-lanjutan.js:18) | JSON `nomor_aturan` dibaca utuh lalu ditulis ulang | baris `pengaturan` `nomor_aturan` FOR UPDATE (`denganKunciPengaturan`) | sendiri | tidak | 6 |
| pajak.js:simpanPajak | POST /pajak (rute-lanjutan.js:27) | JSON `perusahaan.pajak` dibaca-ubah-tulis | `perusahaan` id (cabang per perusahaan, `denganKunci`); cabang bawaan menulis kunci terpisah tanpa membaca, tanpa kunci | sendiri | tidak | 6 |
| riwayat.js:catat | res.on('finish') semua rute | — | — | tidak | tidak | tidak perlu kunci: sisip log polos |
| layanan-antar.js:bayar | POST /antar-perusahaan/bayar (rute-antar.js:20) | hutang bersih antar perusahaan (transfer_stok + kas_bagi + minusBersama) | `perusahaan` dua baris ↑ → `kas_akun` dua baris ↑ | sendiri (cek hutang di luar tx) | tidak | 4 |
| layanan-bagi.js:simpan | dipanggil saat dokumen induk disimpan (pengeluaran, hutang-piutang, kas, karyawan) | — (hapus lalu sisip ulang bagian) | ikut kunci dokumen induk | pemanggil | tidak | tidak perlu kunci: ditulis di bawah kunci dokumen induknya |
| layanan-bagi.js:simpanPola | POST /bagi/pola, POST /bagi/pola/:id (rute-antar.js:29-30) | nama pola belum ada | UNIQUE `pola_bagi(nama)` citext + 23505 → `PESAN_UNIK` | tidak | tidak | 6 |
| layanan-buku.js:simpanAkun | POST /buku-besar/akun (rute-buku.js:43) | kode akun belum ada | PK `akun_buku(kode)` + `ON CONFLICT DO NOTHING`; kalah balapan = ulangi lewat cabang ubah (sama dengan urutan berurutan) | tidak | tidak | 6 |
| layanan-buku.js:buatJurnal | POST /buku-besar/jurnal (rute-buku.js:36) | keseimbangan baris jurnal sendiri | `nomor_dokumen` (Task 2) | rute | tidak | tidak perlu kunci: hanya memeriksa masukannya sendiri; nomor ditangani Task 2 |
| layanan-buku.js:batalkanJurnal | POST /buku-besar/jurnal/:id/batal (rute-buku.js:37) | `batal` jurnal | `jurnal` id | tidak | tidak | 5 |
| layanan-desty-produk.js:lengkapi | produkDesty.tarikDiLatar ← POST /sambungan/desty/produk (rute-desty.js:7) | — (menimpa data dari Desty) | — | sendiri (per halaman, layanan-desty-produk.js:167) | tidak | tidak perlu kunci: menimpa data sumber luar |
| layanan-desty-produk.js:simpanTunggu | idem | — | — | sendiri (per halaman) | tidak | tidak perlu kunci: upsert ON CONFLICT |
| layanan-desty-retur.js:tautkan | desty-retur.tarikRetur | order_id belum tertaut | — | sendiri (bersama terapkan, :162) | tidak | tidak perlu kunci: tautan idempoten, `desty_antre` ON CONFLICT DO NOTHING |
| layanan-desty-retur.js:terapkan | desty-retur.tarikRetur | status banyak order | `orders` ↑ (seluruh himpunan sebelum loop) | sendiri | tidak | 5 |
| layanan-desty-retur.js:tarikRetur | desty.js:331 (alur tarik: server.js berkala, POST /sambungan/desty/tarik rute-desty.js:23) | — (upsert data Desty) | — | tidak (fetch di luar tx) | tidak | tidak perlu kunci: upsert; fetch sudah di luar tx |
| layanan-desty.js:simpanSambungan | POST /sambungan/desty (rute-desty.js:12) | — | — | tidak | tidak | tidak perlu kunci: tulis per kunci pengaturan |
| layanan-desty.js:putuskan | POST /sambungan/desty/putuskan (rute-desty.js:21) | — | — | tidak | tidak | tidak perlu kunci: kosongkan pengaturan + antrean |
| layanan-desty.js:kenaliToko | desty.ambilDanSimpan (layanan-desty.js:308, :393) | toko Desty belum ada | PK `desty_toko(platform, store_id)` + `ON CONFLICT DO NOTHING` lalu baca ulang | tidak | tidak | 6 |
| layanan-desty.js:pasangkanToko | POST /sambungan/desty/toko (rute-desty.js:22) | toko aplikasi aktif & marketplace cocok | — | tidak | tidak | tidak perlu kunci: memeriksa data master yang jarang berubah, penimpaan terakhir sah |
| layanan-desty.js:ambilDanSimpan | layanan-desty.js:326 (tarik: server.js berkala, POST /sambungan/desty/tarik), :442 (prosesKabar ← POST /kait/desty rute.js:54) | — | lewat order.simpanOrder | per toko (simpanOrder) | tidak (fetch di luar tx) | tidak perlu kunci: kunci ada di order.simpanOrder |
| layanan-desty.js:terimaKabar | POST /kait/desty (rute.js:54) | `kait_jumlah` dibaca lalu +1 | baris `pengaturan` `desty_kait_jumlah`, `desty_kait_terakhir` FOR UPDATE (`denganKunciPengaturan`, transaksi sendiri) | sendiri | tidak | 6 |
| layanan-foto-barang.js:simpanFoto | POST /stok/barang/:id/foto (rute-stok.js:41), unduhFotoSusulan sesudah tx (rute-stok.js:48, rute-impor.js:68), master.simpanZipFoto | — | — | tidak | fs di luar tx | tidak perlu kunci: tulis berkas lalu satu UPDATE |
| layanan-foto-barang.js:hapusFoto | POST /stok/barang/:id/foto/hapus (rute-stok.js:42) | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus berkas + UPDATE |
| layanan-foto-rijek.js:simpanFoto | POST /rijek/:id/foto (rute-gudang.js:146) | jumlah foto < 4 | `rijek` id | tidak | fs (bila dibungkus tx, berkas harus ditulis di luar) | 5 |
| layanan-foto-rijek.js:hapusFoto | POST /rijek/foto/:id/hapus (rute-gudang.js:154) | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus satu foto |
| layanan-foto-rijek.js:bersihkanFotoYatim | server.js:79, POST /rijek/:id/hapus sesudah tx (rute-gudang.js:140) | — | — | tidak | fs di luar tx | tidak perlu kunci: bersih-bersih idempoten |
| layanan-gaji.js:ajukanKasbon | POST /kasbon (rute-pegawai.js:121) | tidak ada kasbon menunggu | `karyawan` id | tidak | tidak | 5 |
| layanan-gaji.js:putuskanKasbon | POST /kasbon/:id/putuskan (rute-pegawai.js:123) | status kasbon | `kasbon_ajuan` id → `nomor_dokumen` (hutang_piutang baru) | rute | tidak | 5 |
| layanan-gaji.js:batalkanAjuanKasbon | POST /kasbon/:id/batal (rute-pegawai.js:124) | status kasbon | `kasbon_ajuan` id | tidak | tidak | 5 |
| layanan-gaji.js:tulisSlip | gaji.siapkanPeriode/ubahSlip | — | ikut `gaji_periode` | pemanggil | tidak | tidak perlu kunci: upsert di bawah kunci periode |
| layanan-gaji.js:siapkanPeriode | POST /penggajian (rute-pegawai.js:140) | periode bulan itu belum ada | UNIQUE `gaji_periode(bulan)` + `ON CONFLICT DO NOTHING`, baca id, lalu `gaji_periode` id FOR UPDATE dan baca ulang status | rute | tidak | 6 |
| layanan-gaji.js:ubahSlip | POST /penggajian/slip/:id (rute-pegawai.js:138) | status periode draf | `gaji_periode` id | rute | tidak | 5 |
| layanan-gaji.js:hapusDraf | POST /penggajian/:id/hapus (rute-pegawai.js:144) | status draf | `gaji_periode` id | rute | tidak | 5 |
| layanan-gaji.js:finalkan | POST /penggajian/:id/final (rute-pegawai.js:142) | status periode, sisa kasbon | `gaji_periode` → `hutang_piutang` ↑ (semua kasbon berjalan, dikunci sebelum siapkanPeriode menghitung potongan; Task 5) → `nomor_dokumen` (pengeluaran gaji baru) | rute | tidak | 5 |
| layanan-gaji.js:bukaLagi | POST /penggajian/:id/buka (rute-pegawai.js:143) | status final; pelunasan potongan; pengeluaran gaji masih aktif; bunga tiap pelunasan | `gaji_periode` → `hutang_piutang` ↑ → `pengeluaran` ↑ (gaji + bunga). Id hp/bunga diketahui dari `gaji_potong`/`pelunasan` yang dibaca tanpa kunci, lalu kunci, lalu baca ulang | rute | tidak | 5 |
| layanan-hadir.js:absenSendiri | POST /absensi/masuk, POST /absensi/pulang (rute-pegawai.js:80-81) | baris absensi hari ini: sudah masuk/pulang? status? lalu UPDATE | `karyawan` id (induk alami; menutup cabang ubah dan cabang sisip sekaligus, sama dengan ajukanCuti/ajukanLembur/putuskanCuti). Diubah Task 5 dari "`absensi` id + 23505": baris absensi belum ada saat sisip, jadi kunci induk lebih sederhana. Sisa balapan: hadir.aturAbsen (pengelola, upsert ON CONFLICT) tidak mengunci karyawan | tidak | tidak | 5 |
| layanan-hadir.js:aturAbsen | POST /absensi/atur (rute-pegawai.js:82) | — | — | tidak | tidak | tidak perlu kunci: upsert ON CONFLICT oleh pengelola |
| layanan-hadir.js:ajukanCuti | POST /cuti (rute-pegawai.js:91) | sisa cuti + tumpang tindih | `karyawan` id | tidak | tidak | 5 |
| layanan-hadir.js:putuskanCuti | POST /cuti/:id/putuskan (rute-pegawai.js:92) | status cuti (+ sisa cuti) | `cuti` id → `karyawan` id | rute | tidak | 5 |
| layanan-hadir.js:batalkanCuti | POST /cuti/:id/batal (rute-pegawai.js:93) | status cuti | `cuti` id | rute | tidak | 5 |
| layanan-hadir.js:ajukanLembur | POST /lembur (rute-pegawai.js:105) | lembur ganda tanggal itu | `karyawan` id | tidak | tidak | 5 |
| layanan-hadir.js:putuskanLembur | POST /lembur/:id/putuskan (rute-pegawai.js:106) | status lembur | `lembur` id | tidak | tidak | 5 |
| layanan-hadir.js:batalkanLembur | POST /lembur/:id/batal (rute-pegawai.js:107) | status lembur | `lembur` id | tidak | tidak | 5 |
| layanan-hutang-piutang.js:buat | POST /hutang-piutang (rute-biaya.js:64), gaji.putuskanKasbon, impor | — | `nomor_dokumen` (Task 2); kas.catat polos | rute | tidak | tidak perlu kunci: dokumen baru, nomor Task 2 |
| layanan-hutang-piutang.js:bayar | POST /hutang-piutang/:id/bayar (rute-biaya.js:65), gaji.finalkan | `sisa` dokumen | `hutang_piutang` id → `nomor_dokumen` (pengeluaran bunga baru) | rute | tidak | 5 |
| layanan-hutang-piutang.js:hapusBayar | POST /hutang-piutang/bayar/:id/hapus (rute-biaya.js:62), gaji.bukaLagi | pelunasan ada; `bunga_id`; pengeluaran bunga masih aktif | baca `pelunasan.ref_id`/`bunga_id` tanpa kunci → `hutang_piutang` id → `pengeluaran` (bunga) id → baca ulang pelunasan | rute | tidak | 5 |
| layanan-hutang-piutang.js:batalkanBunga | hp.hapusBayar, hp.batalkan | pengeluaran bunga `batal = 0` | `pengeluaran` id (sudah dikunci di awal alur pemanggil) | pemanggil | tidak | 5 |
| layanan-hutang-piutang.js:batalkan | POST /hutang-piutang/:id/batal (rute-biaya.js:66) | `batal`; semua pelunasan + bunganya | `hutang_piutang` id → `pengeluaran` ↑ (bunga semua pelunasan) | rute | tidak | 5 |
| layanan-impor.js:proses | POST /impor/:jenis/simpan (rute-impor.js:74; /periksa :73 = simulasi, dibatalkan) | barang: modal/stok lewat master.simpanBarang/simpanBundle per baris; pengeluaran/hutang-piutang/kas: `sudahAda` lalu sisip | barang/bundle: semua id barang yang sudah ada untuk kode di berkas diselesaikan dulu, dikunci `barang` ↑ satu kueri, lalu loop baris (barang baru tidak perlu kunci). `sudahAda` tanpa UNIQUE: balapan diterima | sendiri (satu tx + savepoint per baris) | tidak (unduh foto sesudah tx, rute-impor.js:68) | 3 |
| layanan-info.js:aturPengembang | alat-info.js:24 | — | — | tidak | tidak | tidak perlu kunci: tulis per pengguna |
| layanan-info.js:tandaiDibaca | POST /info/baca (rute-info.js:21) | — | — | tidak | tidak | tidak perlu kunci: ON CONFLICT DO NOTHING |
| layanan-info.js:simpan | POST /info, POST /info/:id (rute-info.js:31-32), alat-info.js:32 terbit | — | — | sendiri (rute/alat tidak lagi membungkus) | Task 6: berkas baru ditulis sebelum transaksi (dibuang bila gagal), berkas lama dihapus sesudah commit | 6 |
| layanan-info.js:hapus | POST /info/:id/hapus (rute-info.js:33) | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus baris + berkas |
| layanan-karyawan.js:simpan | POST /karyawan, POST /karyawan/:id (rute-pegawai.js:63-64) | NIP unik; NIP otomatis = terbesar + 1; pengguna_id belum ditautkan karyawan lain | UNIQUE `karyawan(nip)` + 23505 → `PESAN_UNIK`; tautan pengguna: `pengguna` id (induk alami) | sendiri (titik simpan di bawah rute) | tidak | 6 |
| layanan-karyawan.js:simpanAturan | POST /karyawan/aturan (rute-pegawai.js:62) | — | — | tidak | tidak | tidak perlu kunci: tulis per kunci pengaturan |
| layanan-kas.js:simpanAwal | kas.simpanAkun | — | ikut `kas_akun` | pemanggil | tidak | tidak perlu kunci: di bawah kunci akun |
| layanan-kas.js:simpanAkun | POST /kas/akun, POST /kas/akun/:id (rute-kas.js:26-27) | nama unik; saldo_awal/pemilik boleh diubah hanya bila belum ada mutasi | `kas_akun` id; UNIQUE `kas_akun(nama)` + 23505 | rute | tidak | 4 |
| layanan-kas.js:tandaiUntuk | kas.catat, kas.transfer | — | — | pemanggil | tidak | tidak perlu kunci: sisip kas_bagi milik mutasi baru |
| layanan-kas.js:catat | POST /kas (rute-kas.js:28) dan banyak alur | tidak membaca saldo | — (FK KEY SHARE pada kas_akun) | rute/pemanggil | tidak | tidak perlu kunci: sisip kas_mutasi polos, tanpa cek saldo |
| layanan-kas.js:transfer | POST /kas/transfer (rute-kas.js:36), antar.bayar | tidak membaca saldo | — | rute/pemanggil | tidak | tidak perlu kunci: dua sisipan polos |
| layanan-kas.js:hapus | POST /kas/:id/hapus (rute-kas.js:42) | sumber mutasi manual | — | rute | tidak | tidak perlu kunci: hapus satu mutasi manual |
| layanan-kas.js:hapusDariSumber | pembatalan dokumen | — | ikut kunci dokumen | pemanggil | tidak | tidak perlu kunci: di bawah kunci dokumen pemanggil |
| layanan-lampiran.js:simpan | POST /pengeluaran/:id/lampiran (rute-biaya.js:50), POST /tagihan/:id/lampiran (rute-pembelian.js:85) | jumlah lampiran < batas | dokumen induk (`pengeluaran`/`tagihan`) id | tidak | fs (bila dibungkus tx, berkas harus ditulis di luar) | 5 |
| layanan-lampiran.js:hapus | POST /lampiran/:id/hapus (rute-pembelian.js:108) | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus satu lampiran |
| layanan-lokasi.js:pastikanLokasi | lokasi.aturDariBaris | kode lokasi belum ada | UNIQUE `lokasi(kode)` citext + `ON CONFLICT DO NOTHING` lalu baca ulang | pemanggil | tidak | 6 |
| layanan-lokasi.js:buatLokasi | POST /lokasi (rute-gudang.js:57) | kode belum ada | UNIQUE `lokasi(kode)` + 23505 | tidak | tidak | 6 |
| layanan-lokasi.js:buatBerurutan | POST /lokasi/berurutan (rute-gudang.js:58) | kode belum ada | UNIQUE `lokasi(kode)` + `ON CONFLICT DO NOTHING` (yang dibuat bersamaan ikut dilewati, bukan galat) | rute | tidak | 6 |
| layanan-lokasi.js:ubahLokasi | POST /lokasi/:id (rute-gudang.js:61) | kode baru belum ada | UNIQUE `lokasi(kode)` + 23505 | tidak | tidak | 6 |
| layanan-lokasi.js:hapusLokasi | POST /lokasi/:id/hapus (rute-gudang.js:62) | dipakai n barang | `lokasi` id | tidak | tidak | 5 |
| layanan-lokasi.js:aturLokasiBarang | POST /lokasi/barang/:id (rute-gudang.js:59) | — | — | rute | tidak | tidak perlu kunci: menimpa relasi barang-lokasi |
| layanan-lokasi.js:aturLokasiLain | POST /lokasi/barang/:id/lain (rute-gudang.js:60) | — | — | rute | tidak | tidak perlu kunci: menimpa relasi |
| layanan-lokasi.js:aturDariBaris | impor jenis lokasi (layanan-impor.js:301) | — | — | pemanggil (impor) | tidak | tidak perlu kunci: menimpa relasi |
| layanan-master-barang.js:simpanBarang | POST /stok/barang (rute-stok.js:55), impor barang/bundle, ambilDariDesty | modal (ubahBarang) dan stok (stokOpname); barcode/nama unik (periksaUnik, tanpa UNIQUE) | `barang` id (barang lama); barcode/nama untuk barang baru: tanpa induk alami, balapan diterima | rute | tidak | 3 |
| layanan-master-barang.js:aksiMassal | POST /stok/barang/massal (rute-stok.js:63) | hapus hanya bila stok = 0 | `barang` ↑ | rute | tidak | 3 |
| layanan-master-barang.js:ambilDariDesty | POST /stok/tunggu/desty (rute-stok.js:46) | lewat simpanBarang | `barang` ↑ (barang lama yang disentuh, sebelum loop) | rute (+savepoint) | tidak (foto ditunda ke unduhFotoSusulan) | 3 |
| layanan-opname.js:buat | POST /opname (rute-gudang.js:122) | satu sesi terbuka per perusahaan; stok_sistem dipotret | `perusahaan` id → `barang` ↑ (nomor diambil di luar tx, Task 2). `perusahaan_id` NULL: tanpa induk, balapan diterima | sendiri (cek sesi di luar tx) | tidak | 3 |
| layanan-opname.js:isiHitung | POST /opname/:id/hitung (rute-gudang.js:123), imporHitung ← POST /opname/:id/unggah (rute-gudang.js:112) | status sesi | `opname` id | sendiri (cek di luar) | tidak | 5 |
| layanan-opname.js:ajukan | POST /opname/:id/ajukan (rute-gudang.js:124) | status | `opname` id | tidak | tidak | 5 |
| layanan-opname.js:kembalikan | POST /opname/:id/kembalikan (rute-gudang.js:125) | status | `opname` id | tidak | tidak | 5 |
| layanan-opname.js:setujui | POST /opname/:id/setujui (rute-gudang.js:126) | status; selisih dari stok_sistem tersimpan | `opname` id | sendiri (cek di luar) | tidak | 5 |
| layanan-opname.js:batalkan | POST /opname/:id/batal (rute-gudang.js:127) | status | `opname` id | tidak | tidak | 5 |
| layanan-order.js:segarkanStatus | lihat sinkronStokOrder | status order | `orders` id (sudah dikunci pemanggil) | pemanggil | tidak | 5 |
| layanan-order.js:simpanOrder | POST /unggah/order (rute.js:206), desty.ambilDanSimpan | order sudah ada? (marketplace, no_pesanan) | `orders` ↑ untuk semua order lama di berkas, satu kueri sebelum loop; order baru: UNIQUE `orders(marketplace, no_pesanan)` + 23505 (baca ulang yang ada) | sendiri | tidak | 5 |
| layanan-order.js:catatKlaim | POST /order/:id/klaim (rute.js:266) | — | — | tidak | tidak | tidak perlu kunci: menimpa kolom klaim |
| layanan-pelanggan.js:simpan | POST /pelanggan, POST /pelanggan/:id (rute-pos.js:69-70) | HP belum dipakai | tanpa UNIQUE dan tanpa induk alami: balapan diterima (dicatat di laporan Task 6) | tidak | tidak | 6 |
| layanan-pelunasan.js:catat | pengeluaran.bayar/buat, hutang-piutang.bayar/buat | `sisa` dari pemanggil | dokumen induk (`hutang_piutang`/`pengeluaran`) id, dikunci pemanggil | pemanggil | tidak | 5 |
| layanan-pelunasan.js:hapus | hp.hapusBayar, pengeluaran.hapusBayar | baris pelunasan ada; `ref_id` = induk | induk (`hutang_piutang`/`pengeluaran`) dikunci pemanggil sesudah membaca `ref_id` tanpa kunci; lalu baca ulang | pemanggil | tidak | 5 |
| layanan-pelunasan.js:hapusSemua | hp.batalkan, pengeluaran.batalkan | — | ikut dokumen induk | pemanggil | tidak | tidak perlu kunci: di bawah kunci dokumen induk |
| layanan-pemasok.js:simpan | POST /pemasok, POST /pemasok/:id (rute-pembelian.js:35-36) | nama belum ada | UNIQUE `pemasok(nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-pencairan-kas.js:aturAkunToko | POST /toko/:id/akun-kas (rute.js:324) | — | — | rute | tidak | tidak perlu kunci: menimpa pengaturan toko |
| layanan-pencairan-kas.js:catatKeKas | POST /unggah/pencairan (rute.js:222), POST /toko/:id/akun-kas (rute.js:324) | `orders.kas_cair` vs `cair_jumlah` lalu sisip kas_mutasi selisih | `orders` ↑ calon (`FOR UPDATE OF o`, satu kueri sebelum loop) | rute | tidak | 5 |
| layanan-pencairan.js:terapkanPencairan | POST /unggah/pencairan (rute.js:222) | status banyak order | `orders` ↑ (seluruh himpunan sebelum loop) | sendiri | tidak | 5 |
| layanan-pengajuan.js:buat | POST /pengajuan (rute-pembelian.js:42) | — (rapikanBarang → pastikanBarang) | `nomor_dokumen` (Task 2) | sendiri (dua tx) | tidak | tidak perlu kunci: dokumen baru; keunikan barang di stok.pastikanBarang |
| layanan-pengajuan.js:putuskan | POST /pengajuan/:id/putuskan (rute-pembelian.js:43) | status | `pengajuan` id | tidak | tidak | 5 |
| layanan-pengajuan.js:batalkan | POST /pengajuan/:id/batal (rute-pembelian.js:44) | status | `pengajuan` id | tidak | tidak | 5 |
| layanan-pengeluaran.js:siapkanKategori | db.js:87 (awal), layanan-pengeluaran.js:271 | kategori bawaan ada? | UNIQUE `biaya_kategori(nama)` + `ON CONFLICT DO NOTHING` | tidak | tidak | 6 |
| layanan-pengeluaran.js:simpanKategori | POST /pengeluaran/kategori, POST /pengeluaran/kategori/:id (rute-biaya.js:35-36) | nama belum ada | UNIQUE `biaya_kategori(nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-pengeluaran.js:buat | POST /pengeluaran (rute-biaya.js:43), gaji.finalkan, hutang-piutang.bayar (bunga), impor | — | `nomor_dokumen` (Task 2) | rute/pemanggil | tidak | tidak perlu kunci: dokumen baru, nomor Task 2 |
| layanan-pengeluaran.js:ubah | POST /pengeluaran/:id (rute-biaya.js:44) | status/dibayar | `pengeluaran` id | tidak | tidak | 5 |
| layanan-pengeluaran.js:bayar | POST /pengeluaran/:id/bayar (rute-biaya.js:45) | `sisa` | `pengeluaran` id | rute | tidak | 5 |
| layanan-pengeluaran.js:hapusBayar | POST /pengeluaran/bayar/:id/hapus (rute-biaya.js:40) | pelunasan ada | baca `pelunasan.ref_id` tanpa kunci → `pengeluaran` id → baca ulang | rute | tidak | 5 |
| layanan-pengeluaran.js:batalkan | POST /pengeluaran/:id/batal (rute-biaya.js:46), hp.batalkanBunga, gaji.bukaLagi | `batal` | `pengeluaran` id | rute/pemanggil | tidak | 5 |
| layanan-pengeluaran.js:kategoriBernama | gaji.finalkan (layanan-gaji.js:241), layanan-pengeluaran.js:209/271 | kategori bernama ada? | UNIQUE `biaya_kategori(nama)` + `ON CONFLICT DO NOTHING` lalu baca ulang | pemanggil | tidak | 6 |
| layanan-pengeluaran.js:simpanRutin | POST /pengeluaran/rutin, POST /pengeluaran/rutin/:id (rute-biaya.js:38-39) | — | — | rute | tidak | tidak perlu kunci: menimpa daftar rutin |
| layanan-peran.js:buatPeran | POST /peran (rute-admin.js:41) | nama belum ada (lower) | tanpa UNIQUE nama dan tanpa induk alami: balapan diterima (laporan Task 6) | tidak | tidak | 6 |
| layanan-peran.js:ubahPeran | POST /peran/:id (rute-admin.js:45) | nama belum ada | `peran` id (baris sendiri, `denganKunci`); nama: balapan diterima | sendiri | tidak | 6 |
| layanan-peran.js:hapusPeran | POST /peran/:id/hapus (rute-admin.js:49) | dipakai pengguna? | `peran` id. Catatan Task 5: `pengguna.peran` bukan FK dan buat/ubahPengguna tidak mengunci `peran`, jadi hapus peran bersamaan dengan memberi peran itu ke akun masih bisa balapan (diterima) | tidak | tidak | 5 |
| layanan-perusahaan.js:buat | POST /perusahaan (rute.js:355) | nama belum ada | UNIQUE `perusahaan(nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-perusahaan.js:ubah | POST /perusahaan/:id (rute.js:356) | nama; minimal satu perusahaan aktif | `perusahaan` aktif + baris sendiri ↑ (satu kueri) + UNIQUE nama + 23505 → `PESAN_UNIK` | sendiri | tidak | 6 |
| layanan-perusahaan.js:simpanLogo | POST /perusahaan/:id/logo (rute.js:367) | — | — | tidak | fs di luar tx | tidak perlu kunci: tulis berkas + UPDATE |
| layanan-perusahaan.js:hapusLogo | POST /perusahaan/:id/logo/hapus (rute.js:368) | — | — | tidak | fs di luar tx | tidak perlu kunci |
| layanan-perusahaan.js:aturAkses | POST /pengguna (rute.js:369, tx), POST /pengguna/:id/perusahaan (rute.js:349) | — | — | rute / tidak | tidak | tidak perlu kunci: hapus+sisip akses milik satu pengguna |
| layanan-po.js:simpanDraf | POST /po, POST /po/:id (rute-pembelian.js:57-58) | status draf; pengajuan `disetujui` lalu `jadi_po` | `pengajuan` ↑ → `po` id | sendiri | tidak | 5 |
| layanan-po.js:pesan | POST /po/:id/pesan (rute-pembelian.js:59) | status draf | `po` → `nomor_dokumen` | tidak | tidak | 5 |
| layanan-po.js:segarkanStatus | terima.posting/batalkan | jumlah diterima | `po` id (dikunci di awal alur pemanggil) | pemanggil | tidak | 5 |
| layanan-po.js:tutup | POST /po/:id/tutup (rute-pembelian.js:60) | status | `po` id | tidak | tidak | 5 |
| layanan-po.js:batalkan | POST /po/:id/batal (rute-pembelian.js:61) | belum ada terima | `pengajuan` ↑ → `po` id | sendiri (cek di luar) | tidak | 5 |
| layanan-pos.js:mulaiJaga | POST /pos/jaga/mulai (rute-pos.js:24) | tidak ada jaga aktif | `pengguna` id (induk alami) | tidak | tidak | 5 |
| layanan-pos.js:selesaiJaga | POST /pos/jaga/selesai (rute-pos.js:28) | `tutup_pada` kosong; uang_seharusnya dari penjualan | `pos_jaga` id | tidak | tidak | 5 |
| layanan-pos.js:jual | POST /pos/jual (rute-pos.js:34) | modal untuk HPP (stok hanya peringatan) | `pos_jaga` → `barang` ↑ (fisik + dus) → `nomor_dokumen` | sendiri | tidak | 3 |
| layanan-pos.js:batalJual | POST /pos/jual/:id/batal (rute-pos.js:57) | `batal_pada`, jaga masih buka | `pos_jaga` → `pos_jual` (abjad) | sendiri (cek di luar) | tidak | 5 |
| layanan-produk.js:tulisIsiBaru | produk.simpanRincian | — | ikut `barang` bundle | pemanggil | tidak | tidak perlu kunci: di bawah kunci barang bundle |
| layanan-produk.js:simpanRincian | POST /stok/barang, POST /stok/barang/:id (rute-stok.js:55, :64), master.simpanBundle, desty-produk.olahSku (layanan-desty-produk.js:118; kunci diambil per SKU di dalam loop tarik produk, bukan di awal: tiap bundle satu barang, risiko deadlock kecil → 409) | tidak boleh jadi bundle bila ada riwayat stok | `barang` id | rute | tidak | 3 |
| layanan-profil.js:simpanProfil | POST /profil (rute-admin.js:56) | — | — | tidak | tidak | tidak perlu kunci: tulis per kunci pengaturan |
| layanan-profil.js:simpanLogo | POST /profil/logo (rute-admin.js:57) | — | — | tidak | fs di luar tx | tidak perlu kunci: berkas + simpanPengaturan |
| layanan-profil.js:hapusLogo | POST /profil/logo/hapus (rute-admin.js:61) | — | — | tidak | fs di luar tx | tidak perlu kunci |
| layanan-rekon.js:cocokkanOtomatis | POST /rekonsiliasi/otomatis (rute-pegawai.js:166) | baris bank & mutasi belum tercocok | `kas_akun` id | rute | tidak | 4 |
| layanan-rekon.js:unggah | POST /rekonsiliasi/unggah (rute-pegawai.js:162) | — | UNIQUE `bank_baris(akun_id, kunci)` ON CONFLICT | rute | tidak | tidak perlu kunci: ON CONFLICT DO NOTHING |
| layanan-rekon.js:cocokkan | POST /rekonsiliasi/:id/cocok (rute-pegawai.js:168) | `kas_mutasi_id` kosong | `kas_akun` id (akun baris) | tidak | tidak | 4 |
| layanan-rekon.js:lepas | POST /rekonsiliasi/:id/lepas (rute-pegawai.js:169) | — | — | tidak | tidak | tidak perlu kunci: menimpa NULL |
| layanan-rekon.js:abaikan | POST /rekonsiliasi/:id/abaikan (rute-pegawai.js:170) | `kas_mutasi_id` kosong | `kas_akun` id | tidak | tidak | 4 |
| layanan-rekon.js:catatDariBank | POST /rekonsiliasi/:id/catat (rute-pegawai.js:171) | `kas_mutasi_id` kosong lalu kas.catat | `kas_akun` id | rute | tidak | 4 |
| layanan-rekon.js:kosongkan | POST /rekonsiliasi/kosongkan (rute-pegawai.js:167) | — | — | tidak | tidak | tidak perlu kunci: hapus baris bank akun itu |
| layanan-retur-beli.js:simpanDraf | POST /retur-beli, POST /retur-beli/:id (rute-pembelian.js:119-120) | status draf; rijek belum dipakai retur lain | `retur_beli` → `rijek` ↑ (abjad) | sendiri | tidak | 5 |
| layanan-retur-beli.js:kirim | POST /retur-beli/:id/kirim (rute-pembelian.js:121) | status draf | `retur_beli` → `nomor_dokumen` | sendiri (cek di luar) | tidak | 5 |
| layanan-retur-beli.js:selesaikan | POST /retur-beli/:id/selesai (rute-pembelian.js:122) | status; sisa tagihan | `retur_beli` → `tagihan` id (abjad) | sendiri | tidak | 5 |
| layanan-retur-beli.js:batalkan | POST /retur-beli/:id/batal (rute-pembelian.js:123) | status | `retur_beli` → `tagihan` | sendiri | tidak | 5 |
| layanan-rijek.js:sisip | rijek.catat/sinkronRetur/tindak | `barang.modal` dibaca sebagai potret `nilai` rijek | ikut pemanggil | pemanggil | tidak | tidak perlu kunci: potret nilai, bukan keputusan; bisa tertinggal satu stokMasuk yang sedang berjalan (READ COMMITTED). Bila Task 3 ingin persis, pemanggil mengunci `barang` |
| layanan-rijek.js:catat | POST /rijek (rute-gudang.js:135) | — (tanpa cek stok) | `nomor_dokumen` (diambil di luar tx, Task 2) | sendiri | tidak | tidak perlu kunci: sisip + catatMutasi polos |
| layanan-rijek.js:sinkronRetur | scan.catatRetur, rijek.lengkapiDariRetur (server.js:77) | rijek untuk order ini sudah ada? | `orders` id → `nomor_dokumen` | pemanggil | tidak | 5 |
| layanan-rijek.js:tindak | POST /rijek/:id/tindak (rute-gudang.js:136) | status `baru` (dicek di luar tx) | `rijek` id | sendiri (cek di luar) | tidak | 5 |
| layanan-rijek.js:batalTindak | POST /rijek/:id/batal-tindak (rute-gudang.js:137) | status | `rijek` id | sendiri (cek di luar) | tidak | 5 |
| layanan-rijek.js:hapus | POST /rijek/:id/hapus (rute-gudang.js:138) | status | `rijek` id | sendiri (cek di luar) | tidak (foto dibersihkan sesudah tx) | 5 |
| layanan-scan.js:catatLog | semua rute scan | — | — | tidak | tidak | tidak perlu kunci: sisip log polos |
| layanan-scan.js:scanTahap | POST /scan/tahap (rute.js:273) | status order | `orders` id | sendiri | tidak (lapor sesudah tx, hanya antre memori) | 5 |
| layanan-scan.js:batalScan | POST /scan/tahap/:tahap/:id/batal (rute.js:280) | status | `orders` id | sendiri | tidak | 5 |
| layanan-scan.js:kurirAmbil | POST /scan/kurir-ambil (rute.js:281) | status banyak order | `orders` ↑ (seluruh himpunan sebelum loop) | sendiri | tidak | 5 |
| layanan-scan.js:catatRetur | POST /retur/:id (rute.js:295) | status retur | `orders` id → `nomor_dokumen` | sendiri | tidak | 5 |
| layanan-scan.js:batalRetur | POST /retur/:id/batal (rute.js:303) | status retur | `orders` id | sendiri | tidak | 5 |
| layanan-stok.js:pastikanBarang | rapikanBarang (pengajuan/po/retur-beli), terima.simpanDraf, transfer.barangPenerima, desty-produk | barang (kode, perusahaan) ada? | UNIQUE `barang(kode, perusahaan_id)` + `ON CONFLICT DO NOTHING` lalu baca ulang. `perusahaan_id` NULL tidak terlindungi: balapan diterima | pemanggil | tidak | 6 |
| layanan-stok.js:barangPesanan | stok.sinkronStokOrder (layanan-stok.js:138) | isi orders | ikut `orders` | pemanggil | tidak | tidak perlu kunci: di bawah kunci order pemanggil |
| layanan-stok.js:kemasanPesanan | stok.sinkronStokOrder (layanan-stok.js:140) | `kemasan_dicatat` | ikut `orders` | pemanggil | tidak | tidak perlu kunci: di bawah kunci order pemanggil |
| layanan-stok.js:sinkronStokOrder | lihat Pembantu | mutasi milik order | `orders` id | pemanggil | tidak | 5 |
| layanan-stok.js:kunciModalLama | stok.ubahBarang (layanan-stok.js:321) | — | ON CONFLICT DO NOTHING | pemanggil | tidak | tidak perlu kunci: idempoten |
| layanan-stok.js:ubahBarang | POST /stok/barang/:id (rute-stok.js:64), master.simpanBarang, terima.batalkan | `barang.modal` lalu kunciModalLama | `barang` id | rute/pemanggil | tidak | 3 |
| layanan-stok.js:catatMutasi | lihat Pembantu | — | ikut pemanggil (FK KEY SHARE pada barang) | pemanggil | tidak | tidak perlu kunci: sisip polos |
| layanan-stok.js:stokMasuk | stokMasukBanyak, terima.posting, transfer.terima | stok + modal → HPP rata-rata | `barang` id | pemanggil | tidak | 3 |
| layanan-stok.js:stokKeluar | stokKeluarBanyak | tolak bila n > stok; `UPDATE mutasi_stok SET biaya … WHERE id = (SELECT MAX(id) … barang_id)` bergantung pada kunci barang | `barang` id | pemanggil | tidak | 3 |
| layanan-stok.js:stokMasukBanyak | POST /stok/masuk (rute-stok.js:69) | lewat stokMasuk | `barang` ↑ di awal | sendiri | tidak | 3 |
| layanan-stok.js:stokKeluarBanyak | POST /stok/keluar (rute-stok.js:73) | lewat stokKeluar | `barang` ↑ di awal | sendiri | tidak | 3 |
| layanan-stok.js:stokOpname | POST /stok/barang/:id/opname (rute-stok.js:74), master.simpanBarang | selisih dari stok | `barang` id | tidak (rute ini) / rute (simpanBarang) | tidak | 3 |
| layanan-tagihan.js:buat | POST /tagihan (rute-pembelian.js:74) | status PO | `po` → `nomor_dokumen` | tidak | tidak | 5 |
| layanan-tagihan.js:bayar | POST /tagihan/:id/bayar (rute-pembelian.js:75), retur-beli.selesaikan | `sisa` | `tagihan` id | rute | tidak | 5 |
| layanan-tagihan.js:hapusBayar | POST /tagihan/bayar/:id/hapus (rute-pembelian.js:81) | pembayaran ada | baca `tagihan_bayar.tagihan_id` tanpa kunci → `tagihan` id → baca ulang | rute | tidak | 5 |
| layanan-tagihan.js:batalkan | POST /tagihan/:id/batal (rute-pembelian.js:109) | dibayar = 0 | `tagihan` id | tidak | tidak | 5 |
| layanan-terima.js:simpanDraf | POST /terima, POST /terima/:id (rute-gudang.js:84-85) | status PO; status draf | `po` → `terima` (abjad) | sendiri (cek PO di luar) | tidak | 5 |
| layanan-terima.js:posting | POST /terima/:id/posting (rute-gudang.js:86) | status; HPP per barang | `po` → `terima` → `barang` ↑ → `nomor_dokumen`, semua di awal | sendiri (cek & nomor di luar) | tidak | 3 |
| layanan-terima.js:batalkan | POST /terima/:id/batal (rute-gudang.js:92) | status; `b.modal === sesudah` | `po` → `terima` → `barang` ↑, semua di awal | sendiri | tidak | 3 |
| layanan-toko.js:buatToko | POST /toko (rute.js:330), desty.pasangkanToko | nama per marketplace | UNIQUE `toko(marketplace, nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-toko.js:ubahToko | POST /toko/:id (rute.js:334) | idem | idem | tidak | tidak | 6 |
| layanan-transfer.js:minta | POST /transfer-stok (rute-transfer.js:35) | — | `nomor_dokumen` (Task 2) | sendiri | tidak | tidak perlu kunci: dokumen baru |
| layanan-transfer.js:kirim | POST /transfer-stok/:id/kirim (rute-transfer.js:40) | status; tolak bila n > stok; modal → hpp_pengirim | `transfer_stok` → `barang` (asal) ↑ | sendiri (status di luar) | tidak | 3 |
| layanan-transfer.js:barangPenerima | transfer.terima | barang tujuan ada? | lewat pastikanBarang | pemanggil | tidak | tidak perlu kunci: keunikan di pastikanBarang |
| layanan-transfer.js:terima | POST /transfer-stok/:id/terima (rute-transfer.js:44) | status; HPP tujuan; `UPDATE mutasi_stok SET jenis='transfer_masuk' WHERE id = (SELECT MAX(id) … barang_id)` (:172) bergantung pada kunci barang | `transfer_stok` → `barang` (tujuan) ↑: id tujuan diselesaikan/dibuat dulu (barangPenerima), lalu dikunci satu kueri, lalu loop | sendiri (status di luar) | tidak | 3 |
| layanan-transfer.js:batalkan | POST /transfer-stok/:id/batal (rute-transfer.js:48) | status | `transfer_stok` id | sendiri | tidak | 5 |
| layanan-video.js:simpanVideo | POST /video/:jenis/:id (rute-video.js:15) | jumlah video < batas | `orders` id | tidak | fs stream (bila dibungkus tx, berkas harus ditulis di luar) | 5 |
| layanan-video.js:hapusVideoLama | server.js:54 berkala | — | — | tidak | fs di luar tx | tidak perlu kunci: bersih-bersih |

## (a) Pasangan "cek unik lalu sisip"

| Tabel | Batasan UNIQUE | Pesan galat sekarang | Fungsi |
|---|---|---|---|
| pengguna | UNIQUE(username) citext | `Username itu sudah dipakai.` | auth.buatPengguna |
| kas_akun | UNIQUE(nama) citext | `Akun "${nama}" sudah ada.` | kas.simpanAkun |
| biaya_kategori | UNIQUE(nama) citext | `Kategori "${nama}" sudah ada.` | pengeluaran.simpanKategori, kategoriBernama, siapkanKategori |
| perusahaan | UNIQUE(nama) citext | `Perusahaan "${n}" sudah ada.` | perusahaan.buat, ubah |
| karyawan | UNIQUE(nip) | `Nomor karyawan ${nip} sudah dipakai.` | karyawan.simpan |
| lokasi | UNIQUE(kode) citext | `Lokasi "${k}" sudah ada.` | lokasi.buatLokasi, buatBerurutan, ubahLokasi, pastikanLokasi |
| toko | UNIQUE(marketplace, nama) citext | `Toko ${NAMA_MP[..]} bernama "${n}" sudah ada.` | toko.buatToko, ubahToko |
| pemasok | UNIQUE(nama) citext | `Pemasok "${d.nama}" sudah ada.` | pemasok.simpan |
| pola_bagi | UNIQUE(nama) citext | `Pembagian "${nama}" sudah ada.` | bagi.simpanPola |
| akun_buku | PK(kode) | pesan "sudah ada" di buku.simpanAkun | buku.simpanAkun |
| orders | UNIQUE(marketplace, no_pesanan) | (tidak ada pesan; order lama diperbarui) | order.simpanOrder |
| barang | UNIQUE(kode, perusahaan_id) | (tidak ada pesan; barang lama dipakai) | stok.pastikanBarang |
| gaji_periode | UNIQUE(bulan) | (periode lama dipakai) | gaji.siapkanPeriode |
| absensi | UNIQUE(karyawan_id, tanggal) | `Sudah absen masuk hari ini pukul …` | hadir.absenSendiri |
| desty_toko | PK(platform, store_id) | (tidak ada pesan) | desty.kenaliToko |

Untuk pasangan "sisip-atau-pakai-yang-ada" (orders, barang, gaji_periode, desty_toko), 23505 diubah menjadi baca ulang baris yang sudah ada, bukan galat.

Tanpa UNIQUE (keputusan: tidak ada UNIQUE baru):

| Cek | Induk alami | Penanganan |
|---|---|---|
| peran nama (`Peran "${n}" sudah ada.`) | tidak ada | balapan diterima, laporan Task 6 |
| pelanggan hp (`Nomor HP ${hp} sudah dipakai pelanggan lain.`) | tidak ada | balapan diterima, laporan Task 6 |
| barang barcode/nama (master.periksaUnik, produk.simpanRincian) | barang lama: baris itu sendiri; barang baru: tidak ada | balapan untuk barang baru diterima |
| karyawan.pengguna_id (satu akun satu karyawan) | `pengguna` | kunci `pengguna` id |
| jaga POS aktif per pengguna (pos.mulaiJaga) | `pengguna` | kunci `pengguna` id |
| sesi opname terbuka per perusahaan (opname.buat) | `perusahaan` | kunci `perusahaan` id; NULL: balapan diterima |
| barang dengan perusahaan_id NULL | tidak ada | balapan diterima |
| /siapkan "jumlah pengguna = 0" | tidak ada | balapan diterima |
| impor `sudahAda` (pengeluaran/hutang-piutang/kas) | tidak ada | balapan diterima |

## (b) `await` ke luar DB di dalam transaksi

| Fungsi | Luar DB | Transaksi | Catatan |
|---|---|---|---|
| layanan-info.js:simpan | `fs.writeFileSync` (tulisLampiran), `fs.unlinkSync` (hapusFile) | rute-info.js:31-32 (POST /info, /info/:id); alat-info.js:32 terbit | Satu-satunya temuan. **Selesai (Task 6):** berkas baru ditulis sebelum transaksi dan dibuang bila gagal; berkas lama dihapus sesudah commit; `info.simpan` membuka transaksinya sendiri. Dijaga pemeriksa statis `tidak ada await keluar di dalam transaksi` (test/await-lengkap.test.js). |

Diperiksa dan **bersih**: kirimTelegram (hanya dari kirimAntrean/laporan harian/rute uji rute-lanjutan.js:40/50/54, tak pernah di tx); `lapor()` hanya mengantre di memori; fetch Desty (ambilDanSimpan, tarikRetur, produk) di luar tx; master.ambilDariDesty dan impor menunda foto ke unduhFotoSusulan sesudah tx (rute-stok.js:48, rute-impor.js:68); rijek /hapus membersihkan foto sesudah tx; foto-barang, foto-rijek, lampiran, video, logo tidak dibungkus tx. Bila Task 5 membungkus foto-rijek.simpanFoto / lampiran.simpan / video.simpanVideo dalam tx untuk kunci hitungan, tulisan berkas harus tetap di luar tx.

## (c) Alur yang mengunci lebih dari satu jenis

Urutan global: dokumen (abjad antar-tabel; termasuk `pengguna`/`perusahaan`) → barang → kas_akun → nomor_dokumen. Semua kunci diambil di awal alur.

| Alur | Urutan kunci (semua di awal) | Urutan alami kode | Melanggar urutan alami? |
|---|---|---|---|
| terima.posting | `po` → `terima` → `barang` ↑ → nomor | nomor di luar tx; stokMasuk per barang, po.segarkanStatus di akhir | **YA**: po disentuh sesudah barang. Ambil semua kunci di awal. |
| terima.batalkan | `po` → `terima` → `barang` ↑ | catatMutasi/ubahBarang lalu po.segarkanStatus | **YA**: idem |
| terima.simpanDraf | `po` → `terima` | cek PO di luar tx | tidak (pindahkan cek ke dalam) |
| pos.jual | `pos_jaga` → `barang` ↑ (fisik + dus) → nomor | nomorBerikut dulu, lalu baca modal barang | **YA**: nomor sebelum barang |
| pos.batalJual | `pos_jaga` → `pos_jual` | cek jual/jaga di luar | tidak (cek pos_jual lalu jaga di luar tx; kunci pos_jaga dulu sesuai abjad, lalu baca ulang keduanya) |
| gaji.finalkan | `gaji_periode` → `hutang_piutang` ↑ → nomor | biaya.buat (nomor) lalu hp.bayar kasbon | **YA**: nomor sebelum hutang_piutang |
| gaji.bukaLagi | `gaji_periode` → `hutang_piutang` ↑ → `pengeluaran` ↑ (gaji + bunga) | loop hp.hapusBayar (hp lalu bunga pengeluaran per pelunasan), lalu biaya.batalkan gaji | **YA**: hp dan pengeluaran saling selang dalam loop. Baca id tanpa kunci, kunci semua di awal, baca ulang |
| gaji.putuskanKasbon | `kasbon_ajuan` → nomor | status lalu hp.buat | tidak |
| hutang-piutang.bayar (bunga) | `hutang_piutang` → nomor | kunci dokumen lalu pengeluaran.buat | tidak |
| hutang-piutang.hapusBayar | baca pelunasan tanpa kunci → `hutang_piutang` → `pengeluaran` (bunga) → baca ulang | lunas.hapus lalu batalkanBunga | tidak (induk hanya diketahui sesudah membaca pelunasan) |
| hutang-piutang.batalkan | `hutang_piutang` → `pengeluaran` ↑ (bunga semua pelunasan) | hapusSemua lalu batalkanBunga per pelunasan | tidak bila id bunga dibaca dulu |
| pengeluaran.hapusBayar | baca pelunasan tanpa kunci → `pengeluaran` → baca ulang | lunas.hapus | tidak |
| tagihan.hapusBayar | baca tagihan_bayar tanpa kunci → `tagihan` → baca ulang | idem | tidak |
| po.simpanDraf / po.batalkan | `pengajuan` ↑ → `po` | cabang ubah: UPDATE po lalu baca/UPDATE pengajuan | **YA**: abjad menaruh pengajuan lebih dulu |
| tagihan.buat | `po` → nomor | status PO lalu nomor | tidak |
| retur-beli.simpanDraf | `retur_beli` → `rijek` ↑ | idem | tidak |
| retur-beli.selesaikan / batalkan | `retur_beli` → `tagihan` | idem | tidak |
| transfer.kirim | `transfer_stok` → `barang` asal ↑ | status di luar lalu barang per item | tidak (pindahkan cek status ke dalam; kunci barang di awal) |
| transfer.terima | `transfer_stok` → `barang` tujuan ↑ | barangPenerima + stokMasuk per item | **YA** (kunci per item dalam loop): selesaikan/buat id tujuan dulu, kunci satu kueri, lalu loop |
| opname.buat | `perusahaan` → `barang` ↑ (nomor di luar tx) | cek sesi di luar, nomor di luar, tx potret stok | tidak (pindahkan cek sesi ke dalam) |
| impor.proses (barang/bundle) | `barang` ↑ (semua barang lama di berkas) | simpanBarang per baris dalam loop | **YA** (kunci per baris): selesaikan id dulu, kunci satu kueri, lalu loop |
| scan.catatRetur / rijek.sinkronRetur | `orders` → nomor | idem | tidak |
| antar.bayar | `perusahaan` ×2 ↑ → `kas_akun` ×2 ↑ | cek hutang bersih di luar lalu kas.transfer | tidak (pindahkan cek ke dalam sesudah kunci) |
| hadir.putuskanCuti | `cuti` → `karyawan` | idem | tidak |
| order.simpanOrder, scan.kurirAmbil, pencairan.terapkanPencairan, desty-retur.terapkan, pencairan-kas.catatKeKas | `orders` ↑ seluruh himpunan dalam satu kueri sebelum loop | iterasi sesuai urutan berkas/masukan | **YA** (urutan id tidak menaik) |

## Catatan / ragu

- Banyak cek status terjadi **sebelum** `transaksi()` dibuka (rijek.tindak/batalTindak/hapus, terima.posting/simpanDraf, transfer.kirim/terima, opname.buat/isiHitung/setujui, po.batalkan, pos.batalJual, retur-beli.kirim, antar.bayar). Task 5 harus memindahkan cek ke dalam tx sesudah `FOR UPDATE`.
- Batasan yang diterima (tanpa UNIQUE baru) tercantum di tabel kedua bagian (a); Task 6 mencantumkannya di laporan.
- `pastikanTerbuka` vs `kunci-buku.aturTutup`: balapan; bila diperbaiki, kunci `perusahaan` harus diambil di awal alur (tingkat dokumen).
- Batas jumlah foto rijek / lampiran / video: balapan hitungan; dicatat Task 5 dengan kunci dokumen induk.
- Tidak ada alur yang memeriksa saldo kas cukup; Task 4 mencakup kas.simpanAkun, rekon (cocokkanOtomatis/cocokkan/abaikan/catatDariBank), dan antar.bayar.
