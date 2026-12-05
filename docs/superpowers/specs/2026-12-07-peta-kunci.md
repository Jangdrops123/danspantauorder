# Peta Kunci Fase 3

Tanggal: 2026-12-07. Cabang: `fase3-kunci`. Dokumen ini hanya peta; tidak ada kode yang diubah.

Dasar:
- Stok = `SUM(mutasi_stok.jumlah)` per barang. HPP = `barang.modal`. Saldo kas = `kas_akun.saldo_awal + SUM(kas_mutasi.jumlah)`.
- Kunci hanya perlu bila kode **membaca** stok, modal, saldo, atau status, lalu **memutuskan/menulis** berdasar bacaan itu. Sisipan polos tanpa keputusan = "tidak perlu kunci".
- Urutan global: **dokumen → barang → kas_akun → nomor_dokumen**. Baris sejenis dikunci dalam satu kueri, id menaik: `WHERE id = ANY(?) ORDER BY id FOR UPDATE`.
- Kolom "tx?": `sendiri` = fungsi membuka `transaksi()` sendiri; `rute` = rute membungkusnya; `pemanggil` = selalu dipanggil dari dalam transaksi fungsi lain; `tidak` = tanpa transaksi.
- `salin-ke-pg.js` dikecualikan sesuai brief.

## Pembantu bersama (dicatat sekali)

| Pembantu | Yang dilakukan | Pemanggil |
|---|---|---|
| `layanan-stok.js:catatMutasi` | INSERT `mutasi_stok` polos. Tidak membaca stok. Kunci menjadi tanggung jawab pemanggil yang memutuskan. | stok.stokMasuk, stok.stokKeluar, stok.stokOpname, stok.sinkronStokOrder, rijek.sisip (catat/sinkronRetur/tindak), retur-beli.kirim, retur-beli.batalkan, transfer.kirim, transfer.batalkan, terima.batalkan, opname.setujui, pos.jual, pos.batalJual, master-barang.simpanBarang (lewat stokOpname) |
| `layanan-stok.js:sinkronStokOrder` | Baca mutasi_stok milik satu order, sisipkan selisih terhadap kebutuhan. Perlu kunci baris `orders` (dokumen) agar dua penyelarasan tidak sama-sama menyisipkan selisih yang sama. Tidak memutuskan cukup-tidaknya stok, jadi tidak perlu kunci barang. | order.segarkanStatus (dipanggil oleh order.simpanOrder, scan.scanTahap/batalScan/kurirAmbil/catatRetur/batalRetur, pencairan.terapkanPencairan, desty-retur.terapkan) |
| `penomoran.js:nomorBerikut` | Baca `nomor_dokumen.terakhir` lalu upsert; belum atomik. **Ditangani Task 2.** | rijek.catat, rijek.sinkronRetur (dalamTransaksi), pengajuan.buat, po.pesan, terima.posting, retur-beli.kirim, transfer.minta, opname.buat, tagihan.buat, hutang-piutang.buat (dalamTransaksi), pengeluaran.buat (dalamTransaksi), buku.buatJurnal (dalamTransaksi), pos.jual (dalamTransaksi), gaji.finalkan/putuskanKasbon (lewat pengeluaran.buat/hutang-piutang.buat) |

Penomoran di semua baris di bawah ini = "ditangani Task 2"; kolom kunci hanya menyebut `nomor_dokumen` untuk menunjukkan posisinya dalam urutan.

## Tabel fungsi penulis

| file:fungsi | dipanggil dari (rute) | keadaan dibaca lalu dipakai | kunci (jenis + id, urutan global) | tx? | await luar DB di dalam tx? | tugas |
|---|---|---|---|---|---|---|
| auth.js:buatPengguna | POST /pengguna (rute-admin), POST /siapkan | username belum dipakai; /siapkan: jumlah pengguna = 0 | UNIQUE `pengguna(username)` citext + 23505; /siapkan tanpa batasan (lihat catatan) | rute (/pengguna); tidak (/siapkan) | tidak | 6 |
| auth.js:ubahPengguna | PUT /pengguna/:id | — | — | tidak | tidak | tidak perlu kunci: menimpa kolom dari masukan, tanpa keputusan atas keadaan |
| auth.js:gantiSandiSendiri | POST /sandi | sandi lama milik sendiri | — | tidak | tidak | tidak perlu kunci: hanya baris sendiri, penimpaan terakhir sah |
| auth.js:masuk | POST /masuk | — | — | tidak | tidak | tidak perlu kunci: sisip sesi polos |
| auth.js:keluar | POST /keluar | — | — | tidak | tidak | tidak perlu kunci: hapus sesi sendiri |
| db.js:bukaDb | awal server | skema/data awal | — | sendiri | tidak | tidak perlu kunci: hanya saat mulai, satu proses |
| db.js:simpanPengaturan | banyak (pengaturan per kunci) | — | — | tidak | tidak | tidak perlu kunci: upsert ON CONFLICT satu kunci tanpa baca; pemanggil baca-ubah-tulis JSON dicatat sendiri |
| kunci-buku.js:aturTutup | POST /buku/tutup (rute-buku) | — (menimpa tanggal tutup) | `perusahaan` id (atau baris pengaturan `buku_tutup_sampai`) FOR UPDATE; `pastikanTerbuka` perlu FOR SHARE | tidak | tidak | 6 |
| lapor.js:simpanTopik | rute-admin telegram | JSON `telegram_topik`/`telegram_lapor_mati` dibaca, diubah, ditulis ulang | baris `pengaturan` kunci itu FOR UPDATE | tidak | tidak | 6 |
| telegram.js:simpanSambungan | rute-admin telegram | — | — | tidak | tidak | tidak perlu kunci: tulis per kunci pengaturan |
| penomoran.js:nomorBerikut | lihat Pembantu | `nomor_dokumen.terakhir` | `nomor_dokumen` | pemanggil/tidak | tidak | tidak perlu kunci di Task 3–6: ditangani Task 2 |
| penomoran.js:simpanAturan | POST /penomoran/:jenis (rute-lanjutan) | JSON `nomor_aturan` dibaca utuh lalu ditulis ulang | baris `pengaturan` `nomor_aturan` FOR UPDATE | tidak | tidak | 6 |
| layanan-bagi.js:simpan | dipanggil saat dokumen induk disimpan (pengeluaran, hutang-piutang, kas) | — (hapus lalu sisip ulang bagian) | ikut kunci dokumen induk | pemanggil | tidak | tidak perlu kunci: ditulis di bawah kunci dokumen induknya |
| layanan-bagi.js:simpanPola | POST /bagi/pola (rute-biaya) | nama pola belum ada | UNIQUE `pola_bagi(nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-buku.js:simpanAkun | POST /buku/akun | kode akun belum ada | PK `akun_buku(kode)` + 23505 | tidak | tidak | 6 |
| layanan-buku.js:buatJurnal | POST /buku/jurnal | keseimbangan baris jurnal sendiri | `nomor_dokumen` (Task 2) | rute | tidak | tidak perlu kunci: hanya memeriksa masukannya sendiri; nomor ditangani Task 2 |
| layanan-buku.js:batalkanJurnal | POST /buku/jurnal/:id/batal | `batal` jurnal | `jurnal` id | tidak | tidak | 5 |
| layanan-desty-produk.js:lengkapi | olah halaman produk Desty (rute-desty) | — (menimpa data dari Desty) | — | rute (per halaman) | tidak | tidak perlu kunci: menimpa data sumber luar |
| layanan-desty-produk.js:simpanTunggu | idem | — | — | rute (per halaman) | tidak | tidak perlu kunci: upsert ON CONFLICT |
| layanan-desty-retur.js:tautkan | desty-retur.tarikRetur | order_id belum tertaut | — | sendiri (bersama terapkan) | tidak | tidak perlu kunci: tautan idempoten, `desty_antre` ON CONFLICT DO NOTHING |
| layanan-desty-retur.js:terapkan | desty-retur.tarikRetur | status banyak order | `orders` id menaik | sendiri | tidak | 5 |
| layanan-desty-retur.js:tarikRetur | server.js (berkala), rute-desty | — (upsert data Desty) | — | tidak (fetch di luar tx) | tidak | tidak perlu kunci: upsert; fetch sudah di luar tx |
| layanan-desty.js:putuskan | POST /desty/putus | — | — | tidak | tidak | tidak perlu kunci: kosongkan pengaturan + antrean |
| layanan-desty.js:kenaliToko | desty.ambilDanSimpan | toko Desty belum ada | PK `desty_toko(platform, store_id)` + ON CONFLICT/23505 | tidak | tidak | 6 |
| layanan-desty.js:pasangkanToko | POST /desty/toko | toko aplikasi aktif & marketplace cocok | — | tidak | tidak | tidak perlu kunci: memeriksa data master yang jarang berubah, penimpaan terakhir sah |
| layanan-desty.js:ambilDanSimpan | server.js (berkala), prosesKabar | — | lewat order.simpanOrder | per toko (simpanOrder) | tidak (fetch di luar tx) | tidak perlu kunci: kunci ada di order.simpanOrder |
| layanan-desty.js:terimaKabar | POST /kait/desty | `kait_jumlah` dibaca lalu +1 | baris `pengaturan` FOR UPDATE (atau `UPDATE … SET x = x + 1`) | tidak | tidak | 6 |
| layanan-foto-barang.js:simpanFoto | rute-stok foto, desty-produk sesudah tx, master-barang.simpanZipFoto | — | — | tidak | fs di luar tx | tidak perlu kunci: tulis berkas lalu satu UPDATE |
| layanan-foto-barang.js:hapusFoto | rute-stok foto | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus berkas + UPDATE |
| layanan-foto-rijek.js:simpanFoto | POST /rijek/:id/foto | jumlah foto < 4 | `rijek` id | tidak | fs (bila dibungkus tx, harus di luar) | 5 |
| layanan-foto-rijek.js:hapusFoto | DELETE /rijek/:id/foto | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus satu foto |
| layanan-foto-rijek.js:bersihkanFotoYatim | server.js, rute /rijek/:id/hapus sesudah tx | — | — | tidak | fs di luar tx | tidak perlu kunci: bersih-bersih idempoten |
| layanan-gaji.js:ajukanKasbon | POST /kasbon | tidak ada kasbon menunggu | `karyawan` id | tidak | tidak | 5 |
| layanan-gaji.js:putuskanKasbon | POST /kasbon/:id/putus | status kasbon | `kasbon_ajuan` id → (hutang_piutang baru) → `nomor_dokumen` | rute | tidak | 5 |
| layanan-gaji.js:batalkanAjuanKasbon | POST /kasbon/:id/batal | status kasbon | `kasbon_ajuan` id | tidak | tidak | 5 |
| layanan-gaji.js:tulisSlip | gaji.siapkanPeriode/ubahSlip | — | ikut `gaji_periode` | pemanggil | tidak | tidak perlu kunci: upsert di bawah kunci periode |
| layanan-gaji.js:siapkanPeriode | POST /gaji/periode | periode bulan itu belum ada | UNIQUE `gaji_periode(bulan)` + 23505 | rute | tidak | 6 |
| layanan-gaji.js:ubahSlip | PUT /gaji/slip/:id | status periode draf | `gaji_periode` id | rute | tidak | 5 |
| layanan-gaji.js:hapusDraf | DELETE /gaji/periode/:id | status draf | `gaji_periode` id | rute | tidak | 5 |
| layanan-gaji.js:finalkan | POST /gaji/periode/:id/final | status periode, sisa kasbon | `gaji_periode` → `hutang_piutang` id menaik → `nomor_dokumen` | rute | tidak | 5 |
| layanan-gaji.js:bukaLagi | POST /gaji/periode/:id/buka | status final | `gaji_periode` id | rute | tidak | 5 |
| layanan-hadir.js:absenSendiri | POST /absen | belum absen hari itu | UNIQUE `absensi(karyawan_id, tanggal)` + 23505 | tidak | tidak | 6 |
| layanan-hadir.js:aturAbsen | PUT /absen | — | — | tidak | tidak | tidak perlu kunci: upsert ON CONFLICT |
| layanan-hadir.js:ajukanCuti | POST /cuti | sisa cuti + tumpang tindih | `karyawan` id | tidak | tidak | 5 |
| layanan-hadir.js:putuskanCuti | POST /cuti/:id/putus | status cuti (+ sisa cuti) | `cuti` id (lalu `karyawan`) | rute | tidak | 5 |
| layanan-hadir.js:batalkanCuti | POST /cuti/:id/batal | status cuti | `cuti` id | rute | tidak | 5 |
| layanan-hadir.js:ajukanLembur | POST /lembur | lembur ganda tanggal itu | `karyawan` id | tidak | tidak | 5 |
| layanan-hadir.js:putuskanLembur | POST /lembur/:id/putus | status lembur | `lembur` id | tidak | tidak | 5 |
| layanan-hadir.js:batalkanLembur | POST /lembur/:id/batal | status lembur | `lembur` id | tidak | tidak | 5 |
| layanan-hutang-piutang.js:buat | POST /hutang-piutang (rute-biaya), gaji.putuskanKasbon | — | `nomor_dokumen` (Task 2); kas.catat polos | rute | tidak | tidak perlu kunci: dokumen baru, nomor Task 2 |
| layanan-hutang-piutang.js:bayar | POST /hutang-piutang/:id/bayar, gaji.finalkan | `sisa` dokumen | `hutang_piutang` id (→ pengeluaran bunga → `nomor_dokumen`) | rute | tidak | 5 |
| layanan-hutang-piutang.js:batalkan | POST /hutang-piutang/:id/batal | status/pembayaran | `hutang_piutang` id | rute | tidak | 5 |
| layanan-info.js:aturPengembang | rute-admin | — | — | tidak | tidak | tidak perlu kunci: tulis per pengguna |
| layanan-info.js:tandaiDibaca | POST /info/:id/baca | — | — | tidak | tidak | tidak perlu kunci: ON CONFLICT DO NOTHING |
| layanan-info.js:simpan | POST /info, PUT /info/:id (rute-info), alat-info terbit | — | — | rute | **ya: fs.writeFileSync (tulisLampiran), fs.unlinkSync (hapusFile)** | 6 |
| layanan-info.js:hapus | DELETE /info/:id | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus baris + berkas |
| layanan-karyawan.js:simpan | POST/PUT /karyawan | NIP unik; NIP otomatis = terbesar + 1 | UNIQUE `karyawan(nip)` + 23505 | rute | tidak | 6 |
| layanan-kas.js:simpanAwal | PUT /kas/awal | — | — | tidak | tidak | tidak perlu kunci: menimpa nilai pengaturan |
| layanan-kas.js:simpanAkun | POST/PUT /kas/akun (rute-kas) | nama unik; saldo_awal/pemilik boleh diubah hanya bila belum ada mutasi | `kas_akun` id FOR UPDATE; UNIQUE `kas_akun(nama)` + 23505 | rute | tidak | 4 |
| layanan-kas.js:tandaiUntuk | PUT /kas/akun/:id/untuk | — | — | tidak | tidak | tidak perlu kunci: menimpa penanda |
| layanan-kas.js:catat | banyak (lihat bagian c) | tidak membaca saldo | — | pemanggil | tidak | tidak perlu kunci: sisip kas_mutasi polos, tanpa cek saldo |
| layanan-kas.js:transfer | POST /kas/transfer, antar.bayar | tidak membaca saldo | — | rute | tidak | tidak perlu kunci: dua sisipan polos |
| layanan-kas.js:hapus | DELETE /kas/mutasi/:id | sumber mutasi manual | — | rute | tidak | tidak perlu kunci: hapus satu mutasi manual |
| layanan-kas.js:hapusDariSumber | pembatalan dokumen | — | ikut kunci dokumen | pemanggil | tidak | tidak perlu kunci: di bawah kunci dokumen pemanggil |
| layanan-lampiran.js:simpan | POST lampiran | jumlah lampiran < batas | dokumen induk id | tidak | fs (bila dibungkus tx, harus di luar) | 5 |
| layanan-lampiran.js:hapus | DELETE lampiran | — | — | tidak | fs di luar tx | tidak perlu kunci: hapus satu lampiran |
| layanan-lokasi.js:pastikanLokasi | lokasi.aturLokasiBarang/aturDariBaris | kode lokasi belum ada | UNIQUE `lokasi(kode)` citext + ON CONFLICT | pemanggil | tidak | 6 |
| layanan-lokasi.js:buatLokasi | POST /lokasi | kode belum ada | UNIQUE `lokasi(kode)` + 23505 | tidak | tidak | 6 |
| layanan-lokasi.js:buatBerurutan | POST /lokasi/berurutan | kode belum ada | UNIQUE `lokasi(kode)` + 23505 | rute | tidak | 6 |
| layanan-lokasi.js:ubahLokasi | PUT /lokasi/:id | kode baru belum ada | UNIQUE `lokasi(kode)` + 23505 | tidak | tidak | 6 |
| layanan-lokasi.js:hapusLokasi | DELETE /lokasi/:id | dipakai n barang | `lokasi` id | tidak | tidak | 5 |
| layanan-lokasi.js:aturLokasiBarang | PUT /stok/barang/:id/lokasi | — | — | rute | tidak | tidak perlu kunci: menimpa relasi barang-lokasi |
| layanan-lokasi.js:aturLokasiLain | PUT lokasi lain | — | — | rute | tidak | tidak perlu kunci: menimpa relasi |
| layanan-lokasi.js:aturDariBaris | impor barang | — | — | pemanggil (impor) | tidak | tidak perlu kunci: menimpa relasi |
| layanan-master-barang.js:simpanBarang | POST /stok/barang, impor, ambilDariDesty | modal (ubahBarang) dan stok (stokOpname) | `barang` id | rute | tidak | 3 |
| layanan-master-barang.js:aksiMassal | POST /stok/barang/massal | hapus hanya bila stok = 0 | `barang` id menaik | rute | tidak | 3 |
| layanan-master-barang.js:ambilDariDesty | POST /stok/desty | lewat simpanBarang | `barang` id | rute (+savepoint) | tidak (foto ditunda ke unduhFotoSusulan) | 3 |
| layanan-opname.js:buat | POST /opname | satu sesi terbuka per perusahaan; stok_sistem dipotret | `perusahaan` id → `barang` id menaik → `nomor_dokumen` | sendiri (cek sesi di luar) | tidak | 3 |
| layanan-opname.js:isiHitung | PUT /opname/:id/hitung, imporHitung | status sesi | `opname` id | sendiri (cek di luar) | tidak | 5 |
| layanan-opname.js:ajukan | POST /opname/:id/ajukan | status | `opname` id | tidak | tidak | 5 |
| layanan-opname.js:kembalikan | POST /opname/:id/kembalikan | status | `opname` id | tidak | tidak | 5 |
| layanan-opname.js:setujui | POST /opname/:id/setujui | status; selisih dari stok_sistem tersimpan | `opname` id | sendiri (cek di luar) | tidak | 5 |
| layanan-opname.js:batalkan | POST /opname/:id/batal | status | `opname` id | tidak | tidak | 5 |
| layanan-order.js:segarkanStatus | lihat sinkronStokOrder | status order | `orders` id | pemanggil | tidak | 5 |
| layanan-order.js:simpanOrder | POST /unggah/order, desty.ambilDanSimpan | order sudah ada? (marketplace, no_pesanan) | `orders` id menaik; UNIQUE `orders(marketplace, no_pesanan)` + 23505 | sendiri | tidak | 5 |
| layanan-order.js:catatKlaim | POST /order/:id/klaim | — | — | tidak | tidak | tidak perlu kunci: menimpa kolom klaim |
| layanan-pelanggan.js:simpan | POST/PUT /pelanggan | HP belum dipakai | tanpa UNIQUE (lihat catatan) | tidak | tidak | 6 |
| layanan-pelunasan.js:catat | pengeluaran.bayar/buat, hutang-piutang.bayar/buat | `sisa` dari pemanggil | dokumen induk (`pengeluaran`/`hutang_piutang`) | pemanggil | tidak | 5 |
| layanan-pelunasan.js:hapus | pembatalan bayar | — | ikut dokumen induk | pemanggil | tidak | tidak perlu kunci: di bawah kunci dokumen induk |
| layanan-pelunasan.js:hapusSemua | pembatalan dokumen | — | ikut dokumen induk | pemanggil | tidak | tidak perlu kunci: di bawah kunci dokumen induk |
| layanan-pemasok.js:simpan | POST/PUT /pemasok | nama belum ada | UNIQUE `pemasok(nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-pencairan-kas.js:aturAkunToko | PUT /toko/:id/akun-kas | — | — | tidak | tidak | tidak perlu kunci: menimpa pengaturan toko |
| layanan-pencairan-kas.js:catatKeKas | POST /unggah/pencairan, PUT /toko/:id/akun-kas | `orders.kas_cair` vs `cair_jumlah` | `orders` id menaik (`FOR UPDATE OF o`) | rute | tidak | 4 |
| layanan-pencairan.js:terapkanPencairan | POST /unggah/pencairan | status banyak order | `orders` id menaik | sendiri | tidak | 5 |
| layanan-pengajuan.js:buat | POST /pengajuan | — (rapikanBarang → pastikanBarang) | `nomor_dokumen` (Task 2) | sendiri (dua tx) | tidak | tidak perlu kunci: dokumen baru; keunikan barang di stok.pastikanBarang |
| layanan-pengajuan.js:putuskan | POST /pengajuan/:id/putus | status | `pengajuan` id | tidak | tidak | 5 |
| layanan-pengajuan.js:batalkan | POST /pengajuan/:id/batal | status | `pengajuan` id | tidak | tidak | 5 |
| layanan-pengeluaran.js:siapkanKategori | awal/rute biaya | kategori bawaan ada? | UNIQUE `biaya_kategori(nama)` + ON CONFLICT | tidak | tidak | 6 |
| layanan-pengeluaran.js:simpanKategori | POST/PUT /biaya/kategori | nama belum ada | UNIQUE `biaya_kategori(nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-pengeluaran.js:buat | POST /biaya, gaji.finalkan, hutang-piutang.bayar (bunga) | — | `nomor_dokumen` (Task 2) | rute | tidak | tidak perlu kunci: dokumen baru, nomor Task 2 |
| layanan-pengeluaran.js:ubah | PUT /biaya/:id | status/dibayar | `pengeluaran` id | tidak | tidak | 5 |
| layanan-pengeluaran.js:bayar | POST /biaya/:id/bayar | `sisa` | `pengeluaran` id | rute | tidak | 5 |
| layanan-pengeluaran.js:batalkan | POST /biaya/:id/batal | status | `pengeluaran` id | rute | tidak | 5 |
| layanan-pengeluaran.js:kategoriBernama | gaji.finalkan, hutang-piutang.bayar | kategori bernama ada? | UNIQUE `biaya_kategori(nama)` + 23505/ON CONFLICT | pemanggil | tidak | 6 |
| layanan-pengeluaran.js:simpanRutin | POST /biaya/rutin | — | — | rute | tidak | tidak perlu kunci: menimpa daftar rutin |
| layanan-peran.js:buatPeran | POST /peran | nama belum ada (lower) | tanpa UNIQUE nama (lihat catatan) | tidak | tidak | 6 |
| layanan-peran.js:ubahPeran | PUT /peran/:kunci | nama belum ada | idem | tidak | tidak | 6 |
| layanan-peran.js:hapusPeran | DELETE /peran/:kunci | dipakai pengguna? | `peran` id | tidak | tidak | 5 |
| layanan-perusahaan.js:buat | POST /perusahaan | nama belum ada | UNIQUE `perusahaan(nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-perusahaan.js:ubah | PUT /perusahaan/:id | nama; minimal satu aktif | UNIQUE + 23505; `perusahaan` aktif dikunci (lihat catatan) | tidak | tidak | 6 |
| layanan-perusahaan.js:simpanLogo | POST /perusahaan/:id/logo | — | — | tidak | fs di luar tx | tidak perlu kunci: tulis berkas + UPDATE |
| layanan-perusahaan.js:hapusLogo | DELETE /perusahaan/:id/logo | — | — | tidak | fs di luar tx | tidak perlu kunci |
| layanan-perusahaan.js:aturAkses | POST/PUT /pengguna | — | — | rute | tidak | tidak perlu kunci: hapus+sisip akses milik satu pengguna |
| pajak.js:simpanPajak | PUT /perusahaan/:id/pajak | JSON `perusahaan.pajak` dibaca-ubah-tulis | `perusahaan` id | tidak | tidak | 6 |
| layanan-po.js:simpanDraf | POST/PUT /po | status draf; pengajuan `disetujui` lalu `jadi_po` | `po` → `pengajuan` id menaik | sendiri | tidak | 5 |
| layanan-po.js:pesan | POST /po/:id/pesan | status draf | `po` → `nomor_dokumen` | tidak | tidak | 5 |
| layanan-po.js:segarkanStatus | terima.posting/batalkan | jumlah diterima | `po` id | pemanggil | tidak | 5 |
| layanan-po.js:tutup | POST /po/:id/tutup | status | `po` id | tidak | tidak | 5 |
| layanan-po.js:batalkan | POST /po/:id/batal | belum ada terima | `po` → `pengajuan` | sendiri (cek di luar) | tidak | 5 |
| layanan-pos.js:mulaiJaga | POST /pos/jaga | tidak ada jaga aktif | `pengguna` id (tanpa UNIQUE) | tidak | tidak | 5 |
| layanan-pos.js:selesaiJaga | POST /pos/jaga/:id/selesai | `tutup_pada` kosong; uang_seharusnya dari penjualan | `pos_jaga` id | tidak | tidak | 5 |
| layanan-pos.js:jual | POST /pos/jual | modal untuk HPP (stok hanya peringatan) | `pos_jaga` → `barang` id menaik → `nomor_dokumen` | sendiri | tidak | 3 |
| layanan-pos.js:batalJual | POST /pos/jual/:id/batal | `batal_pada`, jaga masih buka | `pos_jual` → `pos_jaga` | sendiri (cek di luar) | tidak | 5 |
| layanan-produk.js:tulisIsiBaru | produk.simpanRincian | — | ikut `barang` bundle | pemanggil | tidak | tidak perlu kunci: di bawah kunci barang bundle |
| layanan-produk.js:simpanRincian | PUT /stok/barang/:id | tidak boleh jadi bundle bila ada riwayat stok | `barang` id | rute | tidak | 3 |
| layanan-rekon.js:cocokkanOtomatis | POST /rekon/:akun/cocok | baris bank & mutasi belum tercocok | `kas_akun` id | rute | tidak | 4 |
| layanan-rekon.js:unggah | POST /rekon/:akun/unggah | — | UNIQUE `bank_baris(akun_id, kunci)` ON CONFLICT | rute | tidak | tidak perlu kunci: ON CONFLICT DO NOTHING |
| layanan-rekon.js:cocokkan | POST /rekon/baris/:id/cocok | `kas_mutasi_id` kosong | `kas_akun` id (akun baris) | tidak | tidak | 4 |
| layanan-rekon.js:lepas | POST /rekon/baris/:id/lepas | — | — | tidak | tidak | tidak perlu kunci: menimpa NULL |
| layanan-rekon.js:abaikan | POST /rekon/baris/:id/abaikan | `kas_mutasi_id` kosong | `kas_akun` id | tidak | tidak | 4 |
| layanan-rekon.js:catatDariBank | POST /rekon/baris/:id/catat | `kas_mutasi_id` kosong lalu kas.catat | `kas_akun` id | sendiri | tidak | 4 |
| layanan-rekon.js:kosongkan | DELETE /rekon/:akun | — | — | tidak | tidak | tidak perlu kunci: hapus baris bank akun itu |
| layanan-retur-beli.js:simpanDraf | POST/PUT /retur-beli | status draf; rijek belum dipakai retur lain | `retur_beli` → `rijek` id menaik | sendiri | tidak | 5 |
| layanan-retur-beli.js:kirim | POST /retur-beli/:id/kirim | status draf | `retur_beli` → `nomor_dokumen` | sendiri (cek di luar) | tidak | 5 |
| layanan-retur-beli.js:selesaikan | POST /retur-beli/:id/selesai | status; sisa tagihan | `retur_beli` → `tagihan` id | sendiri | tidak | 5 |
| layanan-retur-beli.js:batalkan | POST /retur-beli/:id/batal | status | `retur_beli` → `tagihan` | sendiri | tidak | 5 |
| layanan-rijek.js:sisip | rijek.catat/sinkronRetur/tindak | — | ikut pemanggil | pemanggil | tidak | tidak perlu kunci: sisip rijek + catatMutasi polos |
| layanan-rijek.js:sinkronRetur | scan.catatRetur, lengkapiDariRetur (server.js) | rijek untuk order ini sudah ada? | `orders` id → `nomor_dokumen` | pemanggil | tidak | 5 |
| layanan-rijek.js:tindak | POST /rijek/:id/tindak | status `baru` (dicek di luar tx) | `rijek` id | sendiri (cek di luar) | tidak | 5 |
| layanan-rijek.js:batalTindak | POST /rijek/:id/batal-tindak | status | `rijek` id | sendiri (cek di luar) | tidak | 5 |
| layanan-rijek.js:hapus | POST /rijek/:id/hapus | status | `rijek` id | sendiri (cek di luar) | tidak (foto dibersihkan sesudah tx) | 5 |
| layanan-scan.js:catatLog | semua rute scan | — | — | tidak | tidak | tidak perlu kunci: sisip log polos |
| layanan-scan.js:scanTahap | POST /scan | status order | `orders` id | sendiri | tidak (lapor sesudah tx, hanya antre memori) | 5 |
| layanan-scan.js:batalScan | POST /scan/batal | status | `orders` id | sendiri | tidak | 5 |
| layanan-scan.js:kurirAmbil | POST /scan/kurir | status banyak order | `orders` id menaik | sendiri | tidak | 5 |
| layanan-scan.js:catatRetur | POST /scan/retur | status retur | `orders` id → `nomor_dokumen` | sendiri | tidak | 5 |
| layanan-scan.js:batalRetur | POST /scan/retur/batal | status retur | `orders` id | sendiri | tidak | 5 |
| layanan-stok.js:pastikanBarang | pengajuan/po/retur-beli (rapikanBarang), terima.simpanDraf, transfer.barangPenerima, desty-produk | barang (kode, perusahaan) ada? | UNIQUE `barang(kode, perusahaan_id)` + 23505 | pemanggil | tidak | 6 |
| layanan-stok.js:barangPesanan | order.simpanOrder/segarkanStatus | isi orders | ikut `orders` | pemanggil | tidak | tidak perlu kunci: di bawah kunci order pemanggil |
| layanan-stok.js:kemasanPesanan | idem | `kemasan_dicatat` | ikut `orders` | pemanggil | tidak | tidak perlu kunci: di bawah kunci order pemanggil |
| layanan-stok.js:sinkronStokOrder | lihat Pembantu | mutasi milik order | `orders` id | pemanggil | tidak | 5 |
| layanan-stok.js:kunciModalLama | stok.ubahBarang | — | ON CONFLICT DO NOTHING | pemanggil | tidak | tidak perlu kunci: idempoten |
| layanan-stok.js:ubahBarang | PUT /stok/barang/:id, master.simpanBarang, terima.batalkan | `barang.modal` lalu kunciModalLama | `barang` id | rute | tidak | 3 |
| layanan-stok.js:catatMutasi | lihat Pembantu | — | ikut pemanggil | pemanggil | tidak | tidak perlu kunci: sisip polos |
| layanan-stok.js:stokMasuk | POST /stok/masuk, stokMasukBanyak, terima.posting, transfer.terima | stok + modal → HPP rata-rata | `barang` id | rute/pemanggil | tidak | 3 |
| layanan-stok.js:stokKeluar | POST /stok/keluar, stokKeluarBanyak | tolak bila n > stok; UPDATE biaya mutasi terakhir | `barang` id | rute/pemanggil | tidak | 3 |
| layanan-stok.js:stokMasukBanyak | POST /stok/masuk-banyak | lewat stokMasuk | `barang` id menaik di awal | sendiri | tidak | 3 |
| layanan-stok.js:stokKeluarBanyak | POST /stok/keluar-banyak | lewat stokKeluar | `barang` id menaik di awal | sendiri | tidak | 3 |
| layanan-stok.js:stokOpname | POST /stok/barang/:id/opname, master.simpanBarang | selisih dari stok | `barang` id | tidak (rute ini) / rute (simpanBarang) | tidak | 3 |
| layanan-tagihan.js:buat | POST /tagihan | status PO | `po` → `nomor_dokumen` | tidak | tidak | 5 |
| layanan-tagihan.js:bayar | POST /tagihan/:id/bayar, retur-beli.selesaikan | `sisa` | `tagihan` id | rute | tidak | 5 |
| layanan-tagihan.js:hapusBayar | DELETE /tagihan/bayar/:id | — | `tagihan` id | rute | tidak | 5 |
| layanan-tagihan.js:batalkan | POST /tagihan/:id/batal | dibayar = 0 | `tagihan` id | tidak | tidak | 5 |
| layanan-terima.js:simpanDraf | POST/PUT /terima | status PO; status draf | `terima` → `po` | sendiri (cek PO di luar) | tidak | 5 |
| layanan-terima.js:posting | POST /terima/:id/posting | status; HPP per barang | `terima` → `po` → `barang` id menaik → `nomor_dokumen` | sendiri (cek & nomor di luar) | tidak | 3 |
| layanan-terima.js:batalkan | POST /terima/:id/batal | status; `b.modal === sesudah` | `terima` → `po` → `barang` id menaik | sendiri | tidak | 3 |
| layanan-toko.js:buatToko | POST /toko, desty.pasangkanToko | nama per marketplace | UNIQUE `toko(marketplace, nama)` citext + 23505 | tidak | tidak | 6 |
| layanan-toko.js:ubahToko | PUT /toko/:id | idem | idem | tidak | tidak | 6 |
| layanan-transfer.js:minta | POST /transfer | — | `nomor_dokumen` (Task 2) | sendiri | tidak | tidak perlu kunci: dokumen baru |
| layanan-transfer.js:kirim | POST /transfer/:id/kirim | status; tolak bila n > stok; modal → hpp_pengirim | `transfer_stok` → `barang` (asal) id menaik | sendiri (status di luar) | tidak | 3 |
| layanan-transfer.js:barangPenerima | transfer.terima | barang tujuan ada? | lewat pastikanBarang | pemanggil | tidak | tidak perlu kunci: keunikan di pastikanBarang |
| layanan-transfer.js:terima | POST /transfer/:id/terima | status; HPP tujuan | `transfer_stok` → `barang` (tujuan) id menaik | sendiri (status di luar) | tidak | 3 |
| layanan-transfer.js:batalkan | POST /transfer/:id/batal | status | `transfer_stok` id | sendiri | tidak | 5 |
| layanan-video.js:simpanVideo | POST /video | jumlah video < batas | `orders` id | tidak | fs stream (bila dibungkus tx, harus di luar) | 5 |
| layanan-video.js:hapusVideoLama | server.js berkala | — | — | tidak | fs di luar tx | tidak perlu kunci: bersih-bersih |
| layanan-antar.js:bayar | POST /antar/bayar | hutang bersih antar perusahaan | `kas_akun` a,b id menaik (atau `perusahaan` debitur) | sendiri (cek di luar) | tidak | 4 |
| layanan-profil.js:simpanLogo | POST /profil/logo | — | — | tidak | fs di luar tx | tidak perlu kunci: berkas + simpanPengaturan |
| layanan-karyawan.js:simpanAturan | PUT /karyawan/aturan | — | — | tidak | tidak | tidak perlu kunci: tulis per kunci pengaturan |
| riwayat.js:catat | res.on('finish') semua rute | — | — | tidak | tidak | tidak perlu kunci: sisip log polos |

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
| absensi | UNIQUE(karyawan_id, tanggal) | pesan "sudah absen" | hadir.absenSendiri |
| desty_toko | PK(platform, store_id) | (tidak ada pesan) | desty.kenaliToko |
| **peran** | **tidak ada** UNIQUE nama (hanya `kunci`) | `Peran "${n}" sudah ada.` | peran.buatPeran, ubahPeran |
| **pelanggan** | **tidak ada** UNIQUE hp | `Nomor HP ${hp} sudah dipakai pelanggan lain.` | pelanggan.simpan |
| **barang** (barcode/nama) | **tidak ada** | pesan periksaUnik | master-barang.periksaUnik, produk.simpanRincian |

Untuk pasangan yang "sisip-atau-pakai-yang-ada" (orders, barang, gaji_periode, desty_toko), 23505 harus diubah jadi baca ulang baris yang sudah ada, bukan galat.

## (b) `await` ke luar DB di dalam transaksi

| Fungsi | Luar DB | Transaksi | Catatan |
|---|---|---|---|
| layanan-info.js:simpan | `fs.writeFileSync` (tulisLampiran), `fs.unlinkSync` (hapusFile) | rute-info POST /info, PUT /info/:id; alat-info terbit | Satu-satunya temuan. Pindahkan tulis/hapus berkas ke sesudah commit (Task 6). |

Diperiksa dan **bersih**: kirimTelegram (hanya dari kirimAntrean/laporan harian/rute uji, tak pernah di tx); `lapor()` hanya mengantre di memori; fetch Desty (ambilDanSimpan, tarikRetur, produk) di luar tx; master.ambilDariDesty menunda foto ke unduhFotoSusulan sesudah tx; rijek /hapus membersihkan foto sesudah tx; foto-barang, foto-rijek, lampiran, video, logo tidak dibungkus tx. Bila Task 5 membungkus foto-rijek.simpanFoto / lampiran.simpan / video.simpanVideo dalam tx untuk kunci hitungan, tulisan berkas harus tetap di luar tx.

## (c) Alur yang mengunci lebih dari satu jenis

Urutan global: dokumen → barang → kas_akun → nomor_dokumen.

| Alur | Urutan kunci yang benar | Urutan alami kode | Melanggar? |
|---|---|---|---|
| terima.posting | terima → po → barang ↑ → nomor | nomor diambil di luar tx; stokMasuk per barang lalu po.segarkanStatus di akhir | **YA**: `po` disentuh sesudah `barang`. Kunci `po` di awal. |
| terima.batalkan | terima → po → barang ↑ | catatMutasi/ubahBarang lalu po.segarkanStatus | **YA**: idem. |
| pos.jual | pos_jaga → barang ↑ (fisik + dus) → nomor | nomorBerikut dulu, lalu baca modal barang | **YA**: nomor sebelum barang. |
| gaji.finalkan | gaji_periode → hutang_piutang ↑ → nomor | biaya.buat (nomor) lalu hp.bayar kasbon | **YA**: nomor sebelum dokumen hutang_piutang. |
| hutang-piutang.bayar (bunga) | hutang_piutang → nomor | kunci dokumen lalu pengeluaran.buat | tidak |
| gaji.putuskanKasbon | kasbon_ajuan → nomor | status lalu hp.buat | tidak |
| transfer.kirim | transfer_stok → barang asal ↑ | status (di luar) lalu barang | tidak (pindahkan cek status ke dalam) |
| transfer.terima | transfer_stok → barang tujuan ↑ | idem | tidak |
| opname.buat | perusahaan → barang ↑ (nomor diambil di luar tx, Task 2) | cek sesi di luar tx, nomorBerikut di luar tx, lalu tx potret stok | tidak (pindahkan cek sesi ke dalam tx; `perusahaan_id` bisa NULL, jadi kunci baris perusahaan tidak selalu ada) |
| scan.catatRetur / rijek.sinkronRetur | orders → nomor | idem | tidak |
| retur-beli.simpanDraf | retur_beli → rijek ↑ | idem | tidak |
| retur-beli.selesaikan | retur_beli → tagihan (→ kas.catat polos) | idem | tidak |
| po.simpanDraf / po.batalkan | po → pengajuan ↑ | idem | tidak |
| pos.batalJual | pos_jual → pos_jaga | cek jaga di luar | tidak |
| antar.bayar | kas_akun a,b ↑ | cek hutang di luar lalu kas.transfer | tidak (sub-urutan perlu diputuskan) |
| order.simpanOrder, scan.kurirAmbil, pencairan.terapkanPencairan, desty-retur.terapkan, pencairan-kas.catatKeKas | orders ↑ dalam satu kueri | iterasi sesuai urutan berkas/masukan | **YA** (urutan id tidak menaik) |

Antar-jenis dokumen yang berbeda (terima vs po, po vs pengajuan, retur_beli vs rijek vs tagihan, transfer_stok, pos_jual vs pos_jaga, gaji_periode vs hutang_piutang) belum punya sub-urutan di spek; tabel di atas memakai "dokumen yang dikenai aksi dulu, lalu induk/terkait".

## Catatan / ragu

- Banyak cek status terjadi **sebelum** `transaksi()` dibuka (rijek.tindak/batalTindak/hapus, terima.posting/simpanDraf, transfer.kirim/terima, opname.isiHitung/setujui, po.batalkan, pos.batalJual, retur-beli.kirim). Task 5 harus memindahkan cek ke dalam tx sesudah `FOR UPDATE`.
- Tidak ada UNIQUE untuk: `peran.nama`, `pelanggan.hp`, `barang.barcode`/nama, `karyawan.pengguna_id`, jaga POS aktif per pengguna, sesi opname terbuka per perusahaan. Task 6 harus memilih: tambah indeks unik (sebagian) atau kunci baris induk.
- UNIQUE `barang(kode, perusahaan_id)` tidak melindungi baris dengan `perusahaan_id` NULL.
- antar.bayar: induk kunci belum jelas (dua akun kas vs perusahaan debitur).
- `pastikanTerbuka` vs `kunci-buku.aturTutup`: balapan, dicatat sebagai Task 6, perlu keputusan apakah masuk lingkup.
- perusahaan.ubah "minimal satu aktif" dan auth /siapkan "jumlah pengguna = 0": balapan tanpa batasan.
- Batas jumlah foto rijek / lampiran / video: balapan hitungan; dicatat Task 5 dengan kunci dokumen induk.
- Tidak ada alur yang memeriksa saldo kas cukup; Task 4 hanya mencakup kas.simpanAkun, rekon, pencairan-kas.catatKeKas, antar.bayar.
