// E2E: satu bulan usaha lewat HTTP (kas, pembelian, kasir, marketplace, biaya, hutang, stok, jurnal), lalu angka
// buku besar, Laporan Keuangan, Kas & Bank, dan menu Laporan harus saling cocok.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji, fileExcel } = require('./bantu');
const { buatAplikasi } = require('../server');
const auth = require('../src/auth');
const { hariIni } = require('../src/waktu');

/** Aplikasi di port acak + admin sudah masuk. `api` menggagalkan tes bila status bukan 200 (kecuali `harap` diisi). */
async function siapkan() {
  const { db } = await dbUji();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pantau-e2e-'));
  const app = await buatAplikasi(db, { folderVideo: folder, folderLogo: folder, folderFoto: folder, folderLampiran: folder, folderFotoBarang: folder });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((ok, gagal) => { server.once('listening', ok); server.once('error', gagal); });
  const asal = `http://127.0.0.1:${server.address().port}`;
  await auth.buatPengguna(db, { username: 'bos', nama: 'Bos', sandi: 'rahasia123', peran: 'admin' });
  const r0 = await fetch(`${asal}/api/masuk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'bos', sandi: 'rahasia123' }) });
  assert.strictEqual(r0.status, 200);
  const kuki = String(r0.headers.get('set-cookie') || '').split(';')[0];
  let aktif = ''; // perusahaan yang dibuka (header x-perusahaan), kosong = semua
  const kepala = (lain = {}) => ({ cookie: kuki, ...(aktif ? { 'x-perusahaan': String(aktif) } : {}), ...lain });
  const api = async (alamat, data, harap = 200) => {
    const r = await fetch(`${asal}/api${alamat}`, data === undefined ? { headers: kepala() }
      : { method: 'POST', headers: kepala({ 'content-type': 'application/json' }), body: JSON.stringify(data) });
    const isi = await r.json();
    assert.strictEqual(r.status, harap, `${alamat}: ${JSON.stringify(isi)}`);
    return isi;
  };
  const unggah = async (alamat, berkas, lain = {}) => {
    const f = new FormData();
    f.append('file', new Blob([berkas]), 'uji.xlsx');
    for (const [k, v] of Object.entries(lain)) f.append(k, String(v));
    const r = await fetch(`${asal}/api${alamat}`, { method: 'POST', headers: kepala(), body: f });
    const isi = await r.json();
    assert.strictEqual(r.status, 200, `${alamat}: ${JSON.stringify(isi)}`);
    return isi;
  };
  return { db, api, unggah, buka: (id) => { aktif = id; }, tutup: () => server.close() };
}

/** Laporan Keuangan bulan ini + pemeriksaan yang harus selalu benar: neraca seimbang dan neraca saldo debit = kredit. */
async function periksaBuku(api, bulan) {
  const lk = await api(`/laporan-keuangan?periode=${bulan}`);
  assert.ok(lk.neraca.seimbang, `neraca tidak seimbang: ${JSON.stringify(lk.neraca)}`);
  const ns = (await api('/buku-besar')).neracaSaldo;
  assert.strictEqual(ns.debit, ns.kredit);
  const akun = (kode) => (lk.neraca.aset.concat(lk.neraca.kewajiban, lk.neraca.modal).find((a) => a.kode === kode) || { jumlah: 0 }).jumlah;
  return { lk, akun };
}

test('siklus usaha lengkap lewat HTTP: buku, laporan keuangan, kas, dan laporan saling cocok', async () => {
  const { api, unggah, tutup } = await siapkan();
  const hari = hariIni();
  const bulan = hari.slice(0, 7);
  try {
    // Akun kas: bank dengan saldo awal 2 jt, laci kasir.
    const bank = (await api('/kas/akun', { nama: 'BCA', jenis: 'bank', saldo_awal: 2000000 })).id;
    const laci = (await api('/kas/akun', { nama: 'Laci Kios', jenis: 'kas' })).id;
    await api('/kas', { tanggal: hari, akun_id: bank, arah: 'masuk', jumlah: 5000000, kategori: 'modal', keterangan: 'Setoran modal' });

    // Pembelian: PO 100 pcs @10.000 -> barang masuk -> tagihan -> dibayar dari bank.
    const brg = (await api('/stok/barang', { kode: 'A1', nama: 'Aulet', modal: 0 })).id;
    const pemasok = (await api('/pemasok', { nama: 'CV Pemasok' })).id;
    const po = (await api('/po', { pemasok_id: pemasok, tanggal: hari, items: [{ kode: 'A1', jumlah: 100, harga: 10000 }] })).id;
    await api(`/po/${po}/pesan`, {});
    const tr = (await api('/terima', { po_id: po, tanggal: hari, items: [{ kode: 'A1', jumlah: 100, harga: 10000 }] })).id;
    await api(`/terima/${tr}/posting`, {});
    const tg = (await api('/tagihan', { pemasok_id: pemasok, po_id: po, tanggal: hari, jumlah: 1000000, no_faktur: 'F-1' })).id;
    await api(`/tagihan/${tg}/bayar`, { tanggal: hari, jumlah: 1000000, cara: 'transfer', akun_id: bank });

    // Kasir: 10 pcs @15.000 tunai.
    await api('/toko', { marketplace: 'offline', nama: 'Kios' });
    const tokoList = await api('/toko');
    const kios = (tokoList.toko || tokoList).find((t) => t.nama === 'Kios').id;
    await api(`/toko/${kios}/akun-kas`, { akun_id: laci, mulai: hari });
    await api(`/stok/barang/${brg}`, { nama: 'Aulet', harga_jual: 15000 });
    await api('/pos/jaga/mulai', { toko_id: kios, uang_awal: 0 });
    await api('/pos/jual', { items: [{ barang_id: brg, jumlah: 10 }], cara_bayar: 'tunai', dibayar: 150000 });

    // Marketplace: 2 pcs @20.000, cair 36.000 ke bank.
    await api('/toko', { marketplace: 'shopee', nama: 'Toko S' });
    const tokoS = ((await api('/toko')).toko || await api('/toko')).find((t) => t.nama === 'Toko S').id;
    await api(`/toko/${tokoS}/akun-kas`, { akun_id: bank, mulai: hari });
    const fileOrder = (status) => fileExcel([
      ['No. Pesanan', 'Status Pesanan', 'No. Resi', 'Nama Produk', 'Nomor Referensi SKU', 'Jumlah', 'Harga Setelah Diskon'],
      ['MP1', status, 'SPX1', 'Aulet', 'A1', 2, 20000],
    ]);
    await unggah('/unggah/order', fileOrder('Perlu Dikirim'), { toko_id: tokoS });
    for (const tahap of ['ambil', 'packing', 'siap']) assert.strictEqual((await api('/scan/tahap', { kode: 'SPX1', tahap })).hasil, 'ok', tahap);
    await unggah('/unggah/order', fileOrder('Selesai'), { toko_id: tokoS });
    await unggah('/unggah/pencairan', fileExcel([['No. Pesanan', 'Jumlah', 'Tanggal Dana Dilepaskan'], ['MP1', 36000, hari]]));

    // Stok keluar dicatat biaya: 1 pcs.
    await api('/stok/keluar', { alasan: 'Contoh foto', biaya: true, items: [{ kode: 'A1', jumlah: 1 }] });

    // Biaya: listrik dibayar langsung; sewa dibayar nanti lalu dilunasi.
    const kat = (await api('/pengeluaran/kategori', { nama: 'Listrik' })).id;
    await api('/pengeluaran', { tanggal: hari, kategori_id: kat, jumlah: 200000, keterangan: 'Listrik bulan ini', akun_id: bank });
    const sewa = (await api('/pengeluaran', { tanggal: hari, kategori_id: kat, jumlah: 50000, keterangan: 'Sewa gudang', bayar: 'nanti' })).id;
    await api(`/pengeluaran/${sewa}/bayar`, { tanggal: hari, jumlah: 50000, akun_id: bank });

    // Pinjaman bank 1 jt masuk bank, dicicil 300.000 + bunga 10.000.
    const hp = (await api('/hutang-piutang', { jenis: 'hutang', kategori: 'pinjaman_bank', pihak: 'Bank X', tanggal: hari, jumlah: 1000000, akun_id: bank })).id;
    await api(`/hutang-piutang/${hp}/bayar`, { tanggal: hari, jumlah: 300000, bunga: 10000, akun_id: bank });

    // Jurnal manual penyusutan 5.000.
    await api('/buku-besar/jurnal', { tanggal: hari, keterangan: 'Penyusutan', baris: [{ akun: '6910', debit: 5000, kredit: 0 }, { akun: '1590', debit: 0, kredit: 5000 }] });

    // ---------- Pemeriksaan ----------
    const { lk, akun } = await periksaBuku(api, bulan);
    const lr = lk.labaRugi;
    assert.deepStrictEqual(
      { pendapatan: lr.totalPendapatan, potongan: lr.totalPotongan, hpp: lr.totalHpp, beban: lr.totalBeban, laba: lr.labaBersih },
      { pendapatan: 190000, potongan: 4000, hpp: 120000, beban: 275000, laba: -209000 },
    );
    assert.deepStrictEqual([lk.catatan.persediaanBuku, lk.catatan.nilaiStok, lk.catatan.selisihPersediaan], [870000, 870000, 0]);

    assert.deepStrictEqual([akun('2100'), akun('2110'), akun('2200')], [0, 0, 700000]); // pemasok & biaya lunas, sisa pinjaman
    assert.strictEqual(akun(`1100-${bank}`), 2000000 + 5000000 - 1000000 + 36000 - 200000 - 50000 + 1000000 - 310000);
    assert.strictEqual(akun(`1100-${laci}`), 150000);

    // Saldo menurut menu Kas & Bank sama dengan buku.
    const k = await api('/kas');
    const saldo = (id) => (k.akun.find((a) => a.id === id) || {}).saldo;
    assert.deepStrictEqual([saldo(bank), saldo(laci)], [akun(`1100-${bank}`), akun(`1100-${laci}`)]);

    // Arus kas: kenaikan kas = jumlah semua kelompok, dan saldo akhirnya = saldo semua akun.
    const ak = lk.arusKas;
    assert.strictEqual(ak.kenaikan, ak.totalOperasi + ak.totalPendanaan + ak.totalAkunBaru);
    assert.strictEqual(ak.saldoAkhir, saldo(bank) + saldo(laci));

    // Menu Laporan: semua jenis terbuka, angkanya sama dengan transaksi dan buku.
    const L = {};
    for (const j of await api('/laporan')) L[j.kunci] = await api(`/laporan/${j.kunci}?dari=${bulan}-01&sampai=${hari}`);
    const n = (jenis, label) => (L[jenis].ringkasan.find((x) => x.label === label) || {}).nilai;
    assert.deepStrictEqual([n('posisi-stok', 'Nilai stok'), n('posisi-stok', 'Total stok (pcs)')], [870000, 87]);
    assert.strictEqual(n('beli-barang', 'Nilai barang datang'), 1000000);
    assert.strictEqual(n('marketplace', 'Nilai bersih'), 40000);
    assert.deepStrictEqual([n('kasir', 'Total penjualan'), n('kasir', 'HPP')], [150000, 100000]);
  } finally {
    tutup();
  }
});

test('pembatalan, retur ke pemasok, opname, dan transfer antar perusahaan: buku tetap seimbang dan kembali benar', async () => {
  const { api, tutup } = await siapkan();
  const hari = hariIni();
  const bulan = hari.slice(0, 7);
  try {
    const bank = (await api('/kas/akun', { nama: 'BCA', jenis: 'bank', saldo_awal: 10000000 })).id;
    const laci = (await api('/kas/akun', { nama: 'Laci', jenis: 'kas' })).id;
    const brg = (await api('/stok/barang', { kode: 'A1', nama: 'Aulet', modal: 0 })).id;
    await api(`/stok/barang/${brg}`, { nama: 'Aulet', harga_jual: 15000 });
    const pemasok = (await api('/pemasok', { nama: 'CV Pemasok' })).id;
    const po = (await api('/po', { pemasok_id: pemasok, tanggal: hari, items: [{ kode: 'A1', jumlah: 50, harga: 10000 }] })).id;
    await api(`/po/${po}/pesan`, {});
    await api(`/terima/${(await api('/terima', { po_id: po, tanggal: hari, items: [{ kode: 'A1', jumlah: 50, harga: 10000 }] })).id}/posting`, {});
    const tg = (await api('/tagihan', { pemasok_id: pemasok, po_id: po, tanggal: hari, jumlah: 500000, no_faktur: 'F-1' })).id;
    const awal = await periksaBuku(api, bulan);
    const stokA1 = async () => (await api('/laporan/posisi-stok')).ringkasan.find((x) => x.label === 'Total stok (pcs)').nilai;

    // a. Bayar tagihan lalu hapus pembayarannya: hutang pemasok dan bank kembali.
    const byr = (await api(`/tagihan/${tg}/bayar`, { tanggal: hari, jumlah: 500000, cara: 'transfer', akun_id: bank })).id;
    await api(`/tagihan/bayar/${byr}/hapus`, {});
    let b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([b.akun('2100'), b.akun(`1100-${bank}`)], [500000, 10000000]);

    // b. Jual di kasir lalu batal: stok, kas laci, pendapatan, dan HPP kembali nol.
    await api('/toko', { marketplace: 'offline', nama: 'Kios' });
    const kios = (await api('/toko')).find((t) => t.nama === 'Kios').id;
    await api(`/toko/${kios}/akun-kas`, { akun_id: laci, mulai: hari });
    await api('/pos/jaga/mulai', { toko_id: kios, uang_awal: 0 });
    const f = (await api('/pos/jual', { items: [{ barang_id: brg, jumlah: 5 }], cara_bayar: 'tunai', dibayar: 75000 })).faktur;
    assert.strictEqual(await stokA1(), 45);
    await api(`/pos/jual/${f.id}/batal`, { alasan: 'salah input barang', pengelola: 'bos', sandi: 'rahasia123' });
    assert.strictEqual(await stokA1(), 50);
    b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([b.akun(`1100-${laci}`), b.lk.labaRugi.totalPendapatan, b.lk.labaRugi.totalHpp], [0, 0, 0]);

    // c. Biaya dibayar lalu dibatalkan; d. pinjaman lewat bank lalu dibatalkan.
    const kat = (await api('/pengeluaran/kategori', { nama: 'Listrik' })).id;
    const biaya = (await api('/pengeluaran', { tanggal: hari, kategori_id: kat, jumlah: 100000, keterangan: 'Listrik', akun_id: bank })).id;
    await api(`/pengeluaran/${biaya}/batal`, {});
    const hp = (await api('/hutang-piutang', { jenis: 'hutang', kategori: 'pinjaman_bank', pihak: 'Bank X', tanggal: hari, jumlah: 1000000, akun_id: bank })).id;
    await api(`/hutang-piutang/${hp}/batal`, {});
    b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([b.lk.labaRugi.totalBeban, b.akun('2200'), b.akun(`1100-${bank}`)], [0, 0, 10000000]);
    assert.strictEqual((await api('/kas')).akun.find((a) => a.id === bank).saldo, 10000000);

    // e. Retur 5 pcs ke pemasok, uang dikembalikan ke bank 50.000: persediaan dan stok turun bersama.
    const rb = (await api('/retur-beli', { pemasok_id: pemasok, po_id: po, tanggal: hari, alasan: 'Cacat produksi', items: [{ kode: 'A1', jumlah: 5, harga: 10000 }] })).id;
    await api(`/retur-beli/${rb}/kirim`, {});
    await api(`/retur-beli/${rb}/selesai`, { penyelesaian: 'uang_kembali', nilai: 50000, akun_id: bank });
    b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([await stokA1(), b.akun('1300'), b.lk.catatan.selisihPersediaan, b.akun(`1100-${bank}`)], [45, 450000, 0, 10050000]);

    // f. Opname: dihitung 44 (sistem 45). Stok gudang ikut hasil hitung; selisihnya tampil di catatan neraca.
    const op = (await api('/opname', { tanggal: hari })).id;
    await api(`/opname/${op}/hitung`, { baris: [{ barang_id: brg, hitung: 44 }] });
    await api(`/opname/${op}/ajukan`, {});
    await api(`/opname/${op}/setujui`, {});
    b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([await stokA1(), b.lk.catatan.nilaiStok, b.lk.catatan.selisihPersediaan], [44, 440000, -10000]);

    // g. Transfer 10 pcs ke perusahaan kedua @12.000, diterima 10.
    const daftarP = await api('/perusahaan', { nama: 'Kedua' });
    const p1 = awal.lk.perusahaan ? awal.lk.perusahaan.id : (Array.isArray(daftarP) ? daftarP : daftarP.perusahaan).find((p) => p.nama !== 'Kedua').id;
    const p2 = (Array.isArray(daftarP) ? daftarP : daftarP.perusahaan).find((p) => p.nama === 'Kedua').id;
    const t = (await api('/transfer-stok', { dari_id: p1, ke_id: p2, tanggal: hari, items: [{ kode: 'A1', jumlah: 10 }] })).id;
    const rinci = await api(`/transfer-stok/${t}`);
    const baris = (rinci.items || rinci.transfer.items).map((i) => ({ id: i.id, dikirim: 10, harga: 12000 }));
    await api(`/transfer-stok/${t}/kirim`, { items: baris });
    await api(`/transfer-stok/${t}/terima`, { items: baris.map((i) => ({ id: i.id, diterima: 10 })) });
    for (const [p, harap] of [[p1, { '1250': 120000, '4150': 120000, '5150': 100000 }], [p2, { '1300': 120000, '2250': 120000 }]]) {
      const lk = await api(`/laporan-keuangan?periode=${bulan}&perusahaan=${p}`);
      assert.ok(lk.neraca.seimbang, `neraca perusahaan ${p} tidak seimbang`);
      const semua = [...lk.neraca.aset, ...lk.neraca.kewajiban, ...lk.labaRugi.pendapatan, ...lk.labaRugi.hpp];
      for (const [kode, n] of Object.entries(harap)) assert.strictEqual((semua.find((a) => a.kode === kode) || {}).jumlah, n, `perusahaan ${p} akun ${kode}`);
    }
    const gab = await api(`/laporan-gabungan?periode=${bulan}`);
    assert.ok(gab, 'laporan gabungan terbuka');
    b = await periksaBuku(api, bulan);
    assert.strictEqual(b.akun('1250'), b.akun('2250')); // piutang dan hutang antar perusahaan sama besar
  } finally {
    tutup();
  }
});

test('retur marketplace, PPN usaha PKP, kasbon dan gaji, bayar antar perusahaan, tutup buku', async () => {
  const { api, unggah, buka, tutup } = await siapkan();
  const hari = hariIni();
  const bulan = hari.slice(0, 7);
  try {
    const p1 = (await api('/perusahaan')).find((p) => p.aktif).id;
    const p2 = (await api('/perusahaan', { nama: 'Kedua' })).find((p) => p.nama === 'Kedua').id;
    buka(p2);
    const bank2 = (await api('/kas/akun', { nama: 'BRI Kedua', jenis: 'bank', saldo_awal: 5000000 })).id;
    buka(p1);
    const bank = (await api('/kas/akun', { nama: 'BCA', jenis: 'bank', saldo_awal: 20000000 })).id;

    // Beli 30 pcs @10.000 lewat PO + tagihan, supaya persediaan buku = nilai stok gudang.
    await api('/stok/barang', { kode: 'A1', nama: 'Aulet', modal: 0 });
    const pemasok = (await api('/pemasok', { nama: 'CV Pemasok' })).id;
    const po = (await api('/po', { pemasok_id: pemasok, tanggal: hari, items: [{ kode: 'A1', jumlah: 30, harga: 10000 }] })).id;
    await api(`/po/${po}/pesan`, {});
    await api(`/terima/${(await api('/terima', { po_id: po, tanggal: hari, items: [{ kode: 'A1', jumlah: 30, harga: 10000 }] })).id}/posting`, {});
    await api('/tagihan', { pemasok_id: pemasok, po_id: po, tanggal: hari, jumlah: 300000, no_faktur: 'F-1' });

    // Retur marketplace: MP2 (2 pcs) kembali rusak, MP3 (1 pcs) kembali baik.
    await api('/toko', { marketplace: 'shopee', nama: 'Toko S' });
    const tokoS = (await api('/toko')).find((t) => t.nama === 'Toko S').id;
    const fileOrder = (status) => fileExcel([
      ['No. Pesanan', 'Status Pesanan', 'No. Resi', 'Nama Produk', 'Nomor Referensi SKU', 'Jumlah', 'Harga Setelah Diskon'],
      ['MP2', status, 'SPX2', 'Aulet', 'A1', 2, 20000],
      ['MP3', status, 'SPX3', 'Aulet', 'A1', 1, 20000],
    ]);
    await unggah('/unggah/order', fileOrder('Perlu Dikirim'), { toko_id: tokoS });
    for (const resi of ['SPX2', 'SPX3']) for (const tahap of ['ambil', 'packing', 'siap']) assert.strictEqual((await api('/scan/tahap', { kode: resi, tahap })).hasil, 'ok');
    await unggah('/unggah/order', fileOrder('Pengembalian'), { toko_id: tokoS });
    for (const [resi, kondisi] of [['SPX2', 'rijek'], ['SPX3', 'baik']]) {
      const o = (await api('/scan/retur', { kode: resi })).order;
      await api(`/retur/${o.id}`, { kondisi, catatan: 'uji' });
    }
    let b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([b.lk.catatan.nilaiStok, b.akun('1300'), b.lk.catatan.selisihPersediaan], [280000, 280000, 0]);
    assert.strictEqual((b.lk.labaRugi.hpp.find((a) => a.kode === '5200') || {}).jumlah, 20000); // rugi rijek = modal 2 pcs

    // PPN: perusahaan PKP, biaya 111.000 termasuk PPN 11.000 -> beban 100.000 + PPN masukan 11.000.
    await api(`/pajak`, { aktif: true, pkp: true, ppn: 11 });
    const kat = (await api('/pengeluaran/kategori', { nama: 'ATK' })).id;
    await api(`/pengeluaran`, { tanggal: hari, kategori_id: kat, jumlah: 111000, ppn: 11000, keterangan: 'Kertas', akun_id: bank });
    b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([b.akun('1400'), b.lk.labaRugi.totalBeban], [11000, 100000]);

    // Kasbon 500.000 lalu gaji 3.000.000 dipotong kasbon.
    const kry = (await api(`/karyawan`, { nama: 'Budi', gaji_pokok: 3000000, tanggal_masuk: `${bulan}-01`, status: 'tetap' })).id;
    const kb = (await api('/kasbon', { karyawan_id: kry, jumlah: 500000, cicilan: 500000, alasan: 'Keperluan keluarga' })).id;
    await api(`/kasbon/${kb}/putuskan`, { setuju: true, akun_id: bank, tanggal: hari });
    buka(''); // penggajian dikelola dari tampilan semua perusahaan
    const per = (await api('/penggajian', { bulan })).id;
    const gaji = await api(`/penggajian/${per}/final`, { akun_id: bank, tanggal: hari });
    buka(p1);
    assert.deepStrictEqual([gaji.bruto, gaji.pot_kasbon, gaji.bersih], [3000000, 500000, 2500000]);
    b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([b.akun('1210'), b.akun('2110'), b.akun('3400')], [0, 0, 0]); // kasbon lunas, gaji lunas, tak ada sisa di luar kas
    assert.strictEqual(b.lk.labaRugi.totalBeban, 100000 + gaji.bruto);
    assert.strictEqual(b.akun(`1100-${bank}`), 20000000 - 111000 - 500000 - gaji.bersih);

    // Perusahaan kedua membayari 50.000 biaya perusahaan pertama, lalu perusahaan pertama melunasinya.
    await api(`/pengeluaran`, { tanggal: hari, kategori_id: kat, jumlah: 50000, keterangan: 'Dibayari Kedua', akun_id: bank2, bagi: [{ perusahaan_id: p1, persen: 100 }] });
    const ap = await api('/antar-perusahaan');
    assert.deepStrictEqual(ap.saldo.map((x) => [x.debitur, x.kreditur, x.jumlah]), [[p1, p2, 50000]]);
    await api('/antar-perusahaan/bayar', { dari_perusahaan: p1, ke_perusahaan: p2, akun_dari: bank, akun_ke: bank2, jumlah: 50000, tanggal: hari });
    b = await periksaBuku(api, bulan);
    assert.deepStrictEqual([b.akun('1250'), b.akun('2250')], [0, 0]);

    // Tutup buku sampai hari ini: transaksi baru di tanggal itu ditolak, laporan tetap terbuka.
    await api('/buku-besar/tutup', { tanggal: hari, perusahaan_id: p1 });
    const tolak = await api(`/pengeluaran`, { tanggal: hari, kategori_id: kat, jumlah: 1000, keterangan: 'Telat', akun_id: bank }, 400);
    assert.match(tolak.pesan, /sudah ditutup/);
    await periksaBuku(api, bulan);
  } finally {
    tutup();
  }
});
