// Keuangan > Buku Besar: pembukuan berpasangan (debit = kredit).
//
// Jurnal dari menu lain TIDAK disimpan sendiri. Setiap kali dibuka, jurnal disusun ulang dari dokumen aslinya,
// sehingga buku tidak mungkin berbeda dengan dokumennya. Yang disimpan hanya jurnal manual (penyesuaian).
//
// KEBIJAKAN PEMBUKUAN (sama dengan menu Laba Penjualan):
//   - Penjualan marketplace diakui saat uangnya CAIR (dari file pencairan), sebesar nilai jual; selisihnya
//     dengan uang cair adalah potongan marketplace. Modal barangnya (HPP) diakui pada tanggal yang sama.
//   - Pembelian barang masuk Persediaan saat TAGIHAN PEMASOK dicatat (bukan saat barang datang).
//   - Biaya diakui pada tanggal biayanya, walaupun belum dibayar.
//   - Usaha PKP: PPN di tagihan / nota dicatat sebagai PPN masukan, bukan harga barang / biaya.
//   - Pembayaran yang tidak memilih akun Kas & Bank dicatat ke akun "Transaksi di luar Kas & Bank".
//   - Dua perusahaan: tiap jurnal masuk buku perusahaan pemilik dokumennya (dokumen yang dibagi, jurnalnya dipecah).
//     Transaksi di antara perusahaan sendiri memakai akun 1250 Piutang antar perusahaan dan 2250 Hutang antar
//     perusahaan, yang jumlahnya selalu sama besar di kedua buku. Transfer stok dicatat sebagai penjualan antar
//     perusahaan (4150) dengan HPP-nya sendiri (5150); untungnya milik perusahaan yang punya barang.
//   - Persediaan di buku TIDAK otomatis sama dengan nilai stok gudang (stok awal, barang datang tanpa tagihan,
//     selisih opname). Selisihnya ditampilkan di Neraca dan diselesaikan dengan jurnal manual.
const { denganKunci } = require('./db');
const { sekarang, hariIni } = require('./waktu');
const { nomorBerikut } = require('./penomoran');
const { ambilPajak } = require('./pajak');
const { penghitungHpp } = require('./layanan-keuangan');
const rijek = require('./layanan-rijek');
const { pastikanTerbuka } = require('./kunci-buku');
const perusahaan = require('./layanan-perusahaan');
const bagi = require('./layanan-bagi');
const kas = require('./layanan-kas');

const KELOMPOK = {
  aset: { nama: 'Aset', normal: 'debit' },
  kewajiban: { nama: 'Kewajiban', normal: 'kredit' },
  modal: { nama: 'Modal', normal: 'kredit' },
  pendapatan: { nama: 'Pendapatan', normal: 'kredit' },
  potongan: { nama: 'Potongan penjualan', normal: 'debit' },
  hpp: { nama: 'Beban pokok penjualan', normal: 'debit' },
  beban: { nama: 'Beban usaha', normal: 'debit' },
};
// Akun baku. Akun Kas & Bank (1100-n) dan beban per kategori (6nnn) dibuat otomatis dari datanya.
const AKUN_BAKU = [
  ['1190', 'Uang dalam perpindahan (transfer)', 'aset'],
  ['1200', 'Dana marketplace belum masuk kas', 'aset'],
  ['1210', 'Piutang lain', 'aset'],
  ['1250', 'Piutang antar perusahaan', 'aset'],
  ['1300', 'Persediaan barang', 'aset'],
  ['1400', 'PPN masukan', 'aset'],
  ['1500', 'Peralatan & aset tetap', 'aset'],
  ['1590', 'Akumulasi penyusutan', 'aset'],
  ['2100', 'Hutang pemasok', 'kewajiban'],
  ['2110', 'Hutang biaya', 'kewajiban'],
  ['2200', 'Hutang lain & pinjaman', 'kewajiban'],
  ['2250', 'Hutang antar perusahaan', 'kewajiban'],
  ['2300', 'Hutang pajak', 'kewajiban'],
  ['3100', 'Modal pemilik', 'modal'],
  ['3200', 'Penarikan pemilik (prive)', 'modal'],
  ['3300', 'Saldo awal', 'modal'],
  ['3400', 'Transaksi di luar Kas & Bank', 'modal'],
  ['4100', 'Penjualan marketplace', 'pendapatan'],
  ['4110', 'Penjualan lain', 'pendapatan'],
  ['4150', 'Penjualan antar perusahaan (transfer stok)', 'pendapatan'],
  ['4200', 'Potongan marketplace', 'potongan'],
  ['4900', 'Pendapatan lain', 'pendapatan'],
  ['5100', 'Harga pokok penjualan (HPP)', 'hpp'],
  ['5150', 'HPP penjualan antar perusahaan', 'hpp'],
  ['5200', 'Rugi barang rijek', 'hpp'],
  ['5250', 'Barang transfer tidak sampai', 'hpp'],
  ['6900', 'Beban lain', 'beban'],
  ['6920', 'Barang keluar di luar penjualan', 'beban'],
  ['6910', 'Beban penyusutan', 'beban'],
];
const SUMBER = {
  saldo_awal: 'Saldo awal', kas: 'Kas & Bank', penjualan: 'Penjualan (pencairan)', pembelian: 'Tagihan Pemasok', biaya: 'Pengeluaran',
  hp: 'Hutang & Piutang', rijek: 'Barang Rijek', stok: 'Stok Barang', transfer: 'Transfer Stok', manual: 'Jurnal manual',
};
// Lawan mutasi Kas & Bank yang dicatat manual, menurut kategorinya.
const LAWAN_KAS = {
  penjualan: '4110', pencairan: '1200', modal: '3100', lain_masuk: '4900', prive: '3200', pembelian: '1300',
  retur_beli: '1300', pinjaman: '2200', terima_piutang: '1210', bayar_hutang: '2200', beri_pinjaman: '1210',
};
const akunKas = (id) => `1100-${id}`;
const akunBeban = (idKategori) => `6${String(idKategori).padStart(3, '0')}`;
const bulat = (n) => Math.round(Number(n) || 0);
const teks = require('./teks');

/** Semua akun yang ada saat ini: baku + Kas & Bank + beban per kategori + akun tambahan. */
async function daftarAkun(db) {
  const akun = [];
  for (const a of await db.prepare('SELECT id, nama, aktif FROM kas_akun ORDER BY id').all()) akun.push({ kode: akunKas(a.id), nama: `Kas & Bank · ${a.nama}`, kelompok: 'aset', asal: 'kas', aktif: a.aktif });
  for (const [kode, nama, kelompok] of AKUN_BAKU) akun.push({ kode, nama, kelompok, asal: 'baku', aktif: 1 });
  for (const k of await db.prepare('SELECT id, nama, aktif FROM biaya_kategori ORDER BY id').all()) akun.push({ kode: akunBeban(k.id), nama: `Beban · ${k.nama}`, kelompok: 'beban', asal: 'biaya', aktif: k.aktif });
  for (const a of await db.prepare('SELECT kode, nama, kelompok, aktif FROM akun_buku ORDER BY kode').all()) akun.push({ ...a, asal: 'tambahan' });
  return akun.sort((a, b) => a.kode.localeCompare(b.kode)).map((a) => ({ ...a, nama_kelompok: KELOMPOK[a.kelompok].nama, normal: KELOMPOK[a.kelompok].normal }));
}

/** Tambah akun sendiri (misalnya "Kendaraan" atau "Beban sewa dibayar di muka") untuk dipakai di jurnal manual. */
async function simpanAkun(db, isian) {
  const kode = teks(isian.kode, 10);
  if (!/^[1-9]\d{3}$/.test(kode)) throw new Error('Kode akun harus 4 angka, misalnya 1510.');
  const nama = teks(isian.nama, 60);
  if (nama.length < 2) throw new Error('Nama akun minimal 2 karakter.');
  if (!KELOMPOK[isian.kelompok]) throw new Error('Pilih kelompok akun.');
  const sudah = (await daftarAkun(db)).find((a) => a.kode === kode);
  if (sudah && sudah.asal !== 'tambahan') throw new Error(`Kode ${kode} sudah dipakai akun "${sudah.nama}".`);
  if (sudah) {
    // Kelompok akun yang sudah dipakai tidak boleh diganti: laporan lama akan berubah arti.
    const dipakai = await db.prepare('SELECT 1 AS x FROM jurnal_baris WHERE akun = ?').get(kode);
    if (dipakai && sudah.kelompok !== isian.kelompok) throw new Error('Kelompok akun yang sudah dipakai di jurnal tidak bisa diganti.');
    await db.prepare('UPDATE akun_buku SET nama = ?, kelompok = ?, aktif = ? WHERE kode = ?').run(nama, isian.kelompok, isian.aktif === undefined ? sudah.aktif : (isian.aktif ? 1 : 0), kode);
  } else if (!(await db.prepare('INSERT INTO akun_buku (kode, nama, kelompok) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(kode, nama, isian.kelompok)).changes) {
    return await simpanAkun(db, isian); // kode yang sama baru ditambahkan pengguna lain: ulangi, kini lewat cabang ubah
  }
  return kode;
}

/**
 * Susun seluruh jurnal dari dokumen. Hasil: [{ p, tanggal, sumber, ref, keterangan, baris: [{ akun, debit, kredit }] }]
 * urut tanggal; `p` = perusahaan pemilik jurnalnya. Setiap entri dijamin seimbang (jumlah debit = jumlah kredit).
 * `perusahaan` > 0 = hanya jurnal perusahaan itu; 0 = semua perusahaan (belum dikurangi transaksi antar perusahaan).
 */
async function susunJurnal(db, { perusahaan: hanya = 0 } = {}) {
  const entri = [];
  const utama = await perusahaan.utama(db);
  /** `pasangan` = [[akun, nilai]]; nilai positif = debit, negatif = kredit. `p` = perusahaan pemilik jurnalnya. */
  const catat = (p, tanggal, sumber, ref, keterangan, pasangan) => {
    const baris = [];
    let selisih = 0;
    for (const [akun, nilai] of pasangan) {
      const n = bulat(nilai);
      if (!n) continue;
      selisih += n;
      baris.push({ akun, debit: n > 0 ? n : 0, kredit: n < 0 ? -n : 0 });
    }
    if (!baris.length) return;
    if (selisih !== 0) throw new Error(`Jurnal tidak seimbang (${sumber} ${ref}).`);
    entri.push({ p: p || utama, tanggal: String(tanggal).slice(0, 10), sumber, ref: ref || '', keterangan: keterangan || '', baris });
  };
  // Status PKP dilihat per perusahaan pemilik jurnalnya. Bukan PKP: PPN menjadi bagian harga / biaya.
  const pkpPeta = new Map();
  const pkp = async (p) => { const id = p || utama; if (!pkpPeta.has(id)) pkpPeta.set(id, (await ambilPajak(db, id)).pkp); return pkpPeta.get(id); };
  const ppnKredit = async (ppn, p) => (await pkp(p) ? bulat(ppn) : 0);
  /** Pembagian satu dokumen: [{ perusahaan_id, persen }]. */
  const bagian = async (jenis, id) => await bagi.ambil(db, jenis, id);

  // 1. Saldo awal tiap akun Kas & Bank. Rekening bersama: tiap perusahaan mencatat bagiannya.
  const akunKasPeta = new Map();
  for (const a of await db.prepare('SELECT id, nama, saldo_awal, dibuat, bersama, perusahaan_id FROM kas_akun').all()) {
    akunKasPeta.set(a.id, a);
    const awal = a.bersama ? await db.prepare('SELECT perusahaan_id, jumlah FROM kas_awal WHERE akun_id = ?').all(a.id) : [];
    if (awal.length) for (const x of awal) catat(x.perusahaan_id, a.dibuat, 'saldo_awal', a.nama, `Saldo awal ${a.nama}`, [[akunKas(a.id), bulat(x.jumlah)], ['3300', -bulat(x.jumlah)]]);
    else catat(a.bersama ? utama : a.perusahaan_id, a.dibuat, 'saldo_awal', a.nama, `Saldo awal ${a.nama}`, [[akunKas(a.id), bulat(a.saldo_awal)], ['3300', -bulat(a.saldo_awal)]]);
  }

  // 2. Mutasi Kas & Bank. Lawannya ditentukan asal mutasinya; bukunya ditentukan "untuk perusahaan mana" mutasinya.
  const jenisHp = new Map((await db.prepare('SELECT id, jenis FROM hutang_piutang').all()).map((h) => [h.id, h.jenis]));
  const hpDariLunas = new Map((await db.prepare("SELECT id, ref_id FROM pelunasan WHERE jenis = 'hp'").all()).map((l) => [l.id, l.ref_id]));
  const semuaMutasi = await db.prepare('SELECT m.*, a.nama AS akun FROM kas_mutasi m JOIN kas_akun a ON a.id = m.akun_id ORDER BY m.id').all();
  const mutasiPeta = new Map(semuaMutasi.map((m) => [m.id, m]));
  for (const m of semuaMutasi) {
    const a = akunKasPeta.get(m.akun_id) || {};
    const pemilik = a.bersama ? 0 : (a.perusahaan_id || utama);
    const untuk = await kas.untukMutasi(db, m);
    const ket = m.keterangan || m.kategori;
    if (m.sumber === 'transfer') {
      // Pindah uang antar akun. Kalau pihak asal dan tujuan berbeda perusahaan, itu pembayaran antar perusahaan:
      // yang membayar mengurangi hutangnya (2250), yang menerima mengurangi piutangnya (1250).
      const pihak = untuk[0].perusahaan_id;
      const pasangan = mutasiPeta.get(m.pasangan_id);
      const pihakLawan = pasangan ? (await kas.untukMutasi(db, pasangan))[0].perusahaan_id : pihak;
      const n = bulat(m.jumlah);
      catat(pihak, m.tanggal, 'kas', m.akun, ket, [[akunKas(m.akun_id), n], [pihakLawan === pihak ? '1190' : (n < 0 ? '2250' : '1250'), -n]]);
      continue;
    }
    let lawan;
    if (m.sumber === 'tagihan') lawan = '2100';
    else if (m.sumber === 'pengeluaran') lawan = '2110';
    else if (m.sumber === 'hp') lawan = jenisHp.get(hpDariLunas.get(m.ref_id)) === 'piutang' ? '1210' : '2200';
    else if (m.sumber === 'hp_awal') lawan = jenisHp.get(m.ref_id) === 'piutang' ? '1210' : '2200';
    else lawan = LAWAN_KAS[m.kategori] || (m.jumlah > 0 ? '4900' : '6900');
    for (const u of untuk) {
      const n = bulat(u.jumlah);
      if (!n) continue;
      if (a.bersama || u.perusahaan_id === pemilik) {
        // Uang perusahaan itu sendiri (rekeningnya sendiri, atau bagiannya di rekening bersama).
        catat(u.perusahaan_id, m.tanggal, 'kas', m.akun, ket, [[akunKas(m.akun_id), n], [lawan, -n]]);
      } else if (n < 0) {
        // Rekening pemilik membayari keperluan perusahaan lain: pemilik berpiutang, yang dibayari berhutang.
        catat(pemilik, m.tanggal, 'kas', m.akun, ket, [[akunKas(m.akun_id), n], ['1250', -n]]);
        catat(u.perusahaan_id, m.tanggal, 'kas', m.akun, `${ket} · dibayar dari ${m.akun}`, [[lawan, -n], ['2250', n]]);
      } else {
        // Uang perusahaan lain masuk ke rekening pemilik: pemilik berhutang, yang punya uang berpiutang.
        catat(pemilik, m.tanggal, 'kas', m.akun, ket, [[akunKas(m.akun_id), n], ['2250', -n]]);
        catat(u.perusahaan_id, m.tanggal, 'kas', m.akun, `${ket} · masuk ke ${m.akun}`, [['1250', n], [lawan, -n]]);
      }
    }
  }

  // 2b. Bagian yang minus di rekening bersama: perusahaan itu memakai uang perusahaan lain di rekening tersebut.
  //     Di buku, kas-nya dikembalikan ke nol dan selisihnya menjadi hutang / piutang antar perusahaan (per hari ini),
  //     sama dengan yang tampil di menu Hutang Antar Perusahaan.
  for (const m of await kas.minusBersama(db)) {
    const ket = `Bagian ${m.nama_debitur} di ${m.akun} minus (memakai uang ${m.nama_kreditur})`;
    catat(m.debitur, hariIni(), 'kas', m.akun, ket, [[akunKas(m.akun_id), m.jumlah], ['2250', -m.jumlah]]);
    catat(m.kreditur, hariIni(), 'kas', m.akun, ket, [['1250', m.jumlah], [akunKas(m.akun_id), -m.jumlah]]);
  }

  // 3. Pengeluaran: beban diakui pada tanggal biayanya, lawannya hutang biaya (lunas saat dibayar).
  //    Biaya yang dibagi dicatat di buku tiap perusahaan sebesar porsinya.
  for (const p of await db.prepare('SELECT * FROM pengeluaran WHERE batal = 0 ORDER BY id').all()) {
    const b = await bagian('pengeluaran', p.id);
    const jumlah = bagi.pecah(p.jumlah, b);
    const ppn = bagi.pecah(bulat(p.ppn), b);
    for (const [i, x] of jumlah.entries()) { const n = await ppnKredit(ppn[i].jumlah, x.perusahaan_id); catat(x.perusahaan_id, p.tanggal, 'biaya', p.nomor, p.keterangan, [[akunBeban(p.kategori_id), x.jumlah - n], ['1400', n], ['2110', -x.jumlah]]); }
  }
  // 4. Hutang & piutang lain. Yang uangnya lewat Kas & Bank sudah tercatat di langkah 2.
  const adaKasAwal = new Set((await db.prepare("SELECT ref_id FROM kas_mutasi WHERE sumber = 'hp_awal'").all()).map((m) => m.ref_id));
  const perusahaanHp = new Map();
  for (const h of await db.prepare('SELECT * FROM hutang_piutang ORDER BY id').all()) {
    perusahaanHp.set(h.id, h.perusahaan_id || utama);
    if (h.batal || adaKasAwal.has(h.id)) continue;
    if (h.jenis === 'hutang') catat(h.perusahaan_id, h.tanggal, 'hp', h.nomor, `Hutang · ${h.pihak}`, [['3400', h.jumlah], ['2200', -h.jumlah]]);
    else catat(h.perusahaan_id, h.tanggal, 'hp', h.nomor, `Piutang · ${h.pihak}`, [['1210', h.jumlah], [h.kategori === 'penjualan' ? '4110' : '3400', -h.jumlah]]);
  }
  // Pelunasan yang TIDAK memilih akun Kas & Bank.
  for (const l of await db.prepare(`SELECT l.* FROM pelunasan l WHERE NOT EXISTS (SELECT 1 FROM kas_mutasi m WHERE m.sumber = l.jenis AND m.ref_id = l.id) ORDER BY l.id`).all()) {
    if (l.jenis === 'pengeluaran') for (const x of bagi.pecah(l.jumlah, await bagian('pengeluaran', l.ref_id))) catat(x.perusahaan_id, l.tanggal, 'biaya', '', 'Bayar biaya di luar Kas & Bank', [['2110', x.jumlah], ['3400', -x.jumlah]]);
    else if (jenisHp.get(l.ref_id) === 'piutang') catat(perusahaanHp.get(l.ref_id), l.tanggal, 'hp', '', 'Terima piutang di luar Kas & Bank', [['3400', l.jumlah], ['1210', -l.jumlah]]);
    else catat(perusahaanHp.get(l.ref_id), l.tanggal, 'hp', '', 'Bayar hutang di luar Kas & Bank', [['2200', l.jumlah], ['3400', -l.jumlah]]);
  }

  // 5. Tagihan pemasok: barang masuk Persediaan, lawannya hutang pemasok.
  for (const t of await db.prepare('SELECT t.*, s.nama AS pemasok FROM tagihan t JOIN pemasok s ON s.id = t.pemasok_id WHERE t.batal = 0 ORDER BY t.id').all()) {
    const ppn = await ppnKredit(t.ppn, t.perusahaan_id);
    catat(t.perusahaan_id, t.tanggal, 'pembelian', t.nomor, `Tagihan ${t.pemasok}`, [['1300', t.jumlah - ppn], ['1400', ppn], ['2100', -t.jumlah]]);
  }
  // Pembayaran tagihan tanpa akun Kas & Bank, dan potongan dari Retur ke Pemasok.
  for (const b of await db.prepare(`SELECT b.*, t.nomor, t.perusahaan_id FROM tagihan_bayar b JOIN tagihan t ON t.id = b.tagihan_id
      WHERE NOT EXISTS (SELECT 1 FROM kas_mutasi m WHERE m.sumber = 'tagihan' AND m.ref_id = b.id) ORDER BY b.id`).all()) {
    if (b.retur_beli_id) catat(b.perusahaan_id, b.tanggal, 'pembelian', b.nomor, 'Potongan retur ke pemasok', [['2100', b.jumlah], ['1300', -b.jumlah]]);
    else catat(b.perusahaan_id, b.tanggal, 'pembelian', b.nomor, 'Bayar tagihan di luar Kas & Bank', [['2100', b.jumlah], ['3400', -b.jumlah]]);
  }

  // 6. Penjualan: diakui saat cair, digabung per tanggal dan toko supaya jurnalnya tidak ribuan baris.
  //    Masuk buku perusahaan pemilik tokonya.
  const hpp = await penghitungHpp(db);
  const perusahaanOrder = (o) => o.perusahaan_id || utama;
  const jual = new Map();
  for (const o of await db.prepare(`SELECT o.id, o.total, o.cair_jumlah, substr(o.cair_pada, 1, 10) AS tanggal, o.marketplace,
      (SELECT t.nama FROM toko t WHERE t.id = o.toko_id) AS toko, (SELECT t.perusahaan_id FROM toko t WHERE t.id = o.toko_id) AS perusahaan_id
    FROM orders o WHERE o.status = 'selesai' AND o.cair_pada IS NOT NULL`).all()) {
    const kunci = `${o.tanggal}|${o.marketplace}|${o.toko || ''}`;
    if (!jual.has(kunci)) jual.set(kunci, { p: perusahaanOrder(o), tanggal: o.tanggal, nama: `${o.marketplace}${o.toko ? ` · ${o.toko}` : ''}`, n: 0, total: 0, cair: 0, hpp: 0 });
    const w = jual.get(kunci);
    w.n++; w.total += o.total; w.cair += o.cair_jumlah || 0; w.hpp += (await hpp(o.id)).total;
  }
  for (const w of jual.values()) {
    const [total, cair, modal] = [bulat(w.total), bulat(w.cair), bulat(w.hpp)];
    catat(w.p, w.tanggal, 'penjualan', w.nama, `Penjualan cair ${w.nama} (${w.n} pesanan)`, [['1200', cair], ['4200', total - cair], ['4100', -total]]);
    catat(w.p, w.tanggal, 'penjualan', w.nama, `HPP ${w.nama} (${w.n} pesanan)`, [['5100', modal], ['1300', -modal]]);
  }

  // 7. Rugi barang rijek: retur rijek (tanggal barang diterima) dan rijek temuan gudang.
  const SQL_P_ORDER = '(SELECT t.perusahaan_id FROM toko t WHERE t.id = orders.toko_id) AS perusahaan_id';
  for (const o of await db.prepare(`SELECT id, no_pesanan, resi, substr(retur_diterima_pada, 1, 10) AS tanggal, ${SQL_P_ORDER} FROM orders WHERE retur_diterima_pada IS NOT NULL AND retur_kondisi = 'rijek'`).all()) {
    const rugi = await rijek.rugiRetur(db, o.id) ?? (await hpp(o.id)).total;
    catat(perusahaanOrder(o), o.tanggal, 'rijek', o.resi || o.no_pesanan, 'Rugi retur rijek', [['5200', rugi], ['1300', -rugi]]);
  }
  // Uang kembali tanpa barang kembali (retur dari Desty): modal barangnya rugi pada tanggal returnya selesai.
  for (const o of await db.prepare(`SELECT id, no_pesanan, resi, substr(retur_tb_pada, 1, 10) AS tanggal, ${SQL_P_ORDER} FROM orders WHERE ${require('./layanan-keuangan').syaratRugiUang('')}`).all()) {
    const rugi = (await hpp(o.id)).total;
    if (rugi) catat(perusahaanOrder(o), o.tanggal, 'rijek', o.resi || o.no_pesanan, 'Rugi uang kembali tanpa barang', [['5200', rugi], ['1300', -rugi]]);
  }
  // Dus pesanan retur (baik maupun rijek) tidak kembali ke stok: nilainya menjadi beban.
  for (const o of await db.prepare(`SELECT id, no_pesanan, resi, substr(retur_diterima_pada, 1, 10) AS tanggal, ${SQL_P_ORDER} FROM orders WHERE retur_diterima_pada IS NOT NULL AND kemasan_dicatat = 1`).all()) {
    const dus = (await hpp(o.id)).kemasan;
    if (dus) catat(perusahaanOrder(o), o.tanggal, 'rijek', o.resi || o.no_pesanan, 'Dus retur tidak terpakai lagi', [['5200', dus], ['1300', -dus]]);
  }
  for (const r of await db.prepare(`SELECT r.nomor, r.tanggal, r.jumlah, r.nilai, r.hasil, r.status, (SELECT b.perusahaan_id FROM barang b WHERE b.id = r.barang_id) AS perusahaan_id
    FROM rijek r WHERE r.sumber <> 'retur'`).all()) {
    const rugi = rijek.rugiBaris(r);
    catat(r.perusahaan_id, r.tanggal, 'rijek', r.nomor, 'Rugi rijek gudang', [['5200', rugi], ['1300', -rugi]]);
  }

  // HPP penjualan kasir (toko offline), per hari dan toko. Pendapatannya sudah tercatat lewat Kas & Bank (kategori Penjualan).
  for (const w of await require('./layanan-pos').hppHarian(db)) {
    const modal = bulat(w.hpp);
    if (modal) catat(w.perusahaan_id, w.tanggal, 'penjualan', `Kasir ${w.toko || ''}`, `HPP penjualan kasir ${w.toko || ''} (${w.n} transaksi)`, [['5100', modal], ['1300', -modal]]);
  }

  // Barang keluar manual yang dicatat sebagai biaya (contoh foto, dipakai sendiri, hilang, dan sejenisnya).
  for (const m of await db.prepare(`SELECT m.id, substr(m.pada, 1, 10) AS tanggal, -m.jumlah AS pcs, COALESCE(m.modal, 0) AS modal, m.catatan, b.kode, b.perusahaan_id
    FROM mutasi_stok m JOIN barang b ON b.id = m.barang_id WHERE m.jenis = 'keluar_manual' AND m.biaya = 1`).all()) {
    const nilai = bulat(m.pcs * m.modal);
    if (nilai) catat(m.perusahaan_id, m.tanggal, 'stok', `KM-${m.id}`, `Barang keluar: ${m.kode} x${m.pcs} (${m.catatan || ''})`, [['6920', nilai], ['1300', -nilai]]);
  }

  // Transfer stok antar perusahaan yang sudah diterima: jual beli di antara perusahaan sendiri.
  //   Pengirim: piutang antar perusahaan dan penjualan antar perusahaan sebesar nilai yang DITERIMA; persediaannya
  //             berkurang sebesar HPP-nya; barang yang dikirim tetapi tidak sampai menjadi rugi pengirim.
  //   Penerima: persediaan bertambah, hutang antar perusahaan bertambah.
  for (const t of await db.prepare(`SELECT t.id, t.nomor, t.dari_id, t.ke_id, substr(t.diterima_pada, 1, 10) AS tanggal,
      (SELECT p.nama FROM perusahaan p WHERE p.id = t.dari_id) AS dari, (SELECT p.nama FROM perusahaan p WHERE p.id = t.ke_id) AS ke,
      COALESCE((SELECT SUM(i.diterima * i.harga) FROM transfer_stok_item i WHERE i.transfer_id = t.id), 0) AS nilai,
      COALESCE((SELECT SUM(i.diterima * COALESCE(i.hpp_pengirim, 0)) FROM transfer_stok_item i WHERE i.transfer_id = t.id), 0) AS hpp,
      COALESCE((SELECT SUM((COALESCE(i.dikirim, 0) - COALESCE(i.diterima, 0)) * COALESCE(i.hpp_pengirim, 0)) FROM transfer_stok_item i WHERE i.transfer_id = t.id), 0) AS hilang
    FROM transfer_stok t WHERE t.status = 'diterima' ORDER BY t.id`).all()) {
    const [nilai, modal, hilang] = [bulat(t.nilai), bulat(t.hpp), bulat(t.hilang)];
    catat(t.dari_id, t.tanggal, 'transfer', t.nomor, `Transfer stok ke ${t.ke}`, [['1250', nilai], ['4150', -nilai]]);
    catat(t.dari_id, t.tanggal, 'transfer', t.nomor, `HPP transfer stok ke ${t.ke}`, [['5150', modal], ['1300', -modal]]);
    if (hilang) catat(t.dari_id, t.tanggal, 'transfer', t.nomor, `Barang transfer ke ${t.ke} tidak sampai`, [['5250', hilang], ['1300', -hilang]]);
    catat(t.ke_id, t.tanggal, 'transfer', t.nomor, `Transfer stok dari ${t.dari}`, [['1300', nilai], ['2250', -nilai]]);
  }

  // 8. Jurnal manual.
  const barisManual = db.prepare('SELECT akun, debit, kredit FROM jurnal_baris WHERE jurnal_id = ? ORDER BY id');
  for (const j of await db.prepare('SELECT * FROM jurnal WHERE batal = 0 ORDER BY id').all()) {
    entri.push({ p: j.perusahaan_id || utama, tanggal: j.tanggal, sumber: 'manual', ref: j.nomor, keterangan: j.keterangan, id: j.id, baris: (await barisManual.all(j.id)).map((b) => ({ ...b })) });
  }

  // Urut tanggal; urutan penyusunan dipertahankan untuk tanggal yang sama.
  const idHanya = parseInt(hanya, 10) || 0;
  return entri.filter((e) => idHanya === 0 || e.p === idHanya).map((e, i) => ({ ...e, urut: i })).sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.urut - b.urut);
}

/** Jumlah debit dan kredit tiap akun pada rentang tanggal (keduanya termasuk; kosong = tanpa batas). */
function mutasiAkun(entri, { dari = '', sampai = '' } = {}) {
  const hasil = new Map();
  for (const e of entri) {
    if ((dari && e.tanggal < dari) || (sampai && e.tanggal > sampai)) continue;
    for (const b of e.baris) {
      if (!hasil.has(b.akun)) hasil.set(b.akun, { debit: 0, kredit: 0 });
      const w = hasil.get(b.akun);
      w.debit += b.debit; w.kredit += b.kredit;
    }
  }
  return hasil;
}

/** Saldo satu akun menurut sisi normalnya (aset: debit - kredit; hutang, modal, pendapatan: kredit - debit). */
const saldoNormal = (akun, m) => (m ? (akun.normal === 'debit' ? m.debit - m.kredit : m.kredit - m.debit) : 0);

/** Neraca saldo: semua akun yang bersaldo atau bergerak sampai `sampai`. */
async function neracaSaldo(db, { sampai = '', perusahaan: idP = 0, entri } = {}) {
  if (entri === undefined) entri = await susunJurnal(db, { perusahaan: idP });
  const m = mutasiAkun(entri, { sampai });
  const baris = (await daftarAkun(db)).filter((a) => m.has(a.kode)).map((a) => {
    const w = m.get(a.kode);
    const s = w.debit - w.kredit;
    return { kode: a.kode, nama: a.nama, kelompok: a.kelompok, nama_kelompok: a.nama_kelompok, debit: s > 0 ? s : 0, kredit: s < 0 ? -s : 0 };
  });
  return { baris, debit: baris.reduce((s, b) => s + b.debit, 0), kredit: baris.reduce((s, b) => s + b.kredit, 0) };
}

/** Daftar jurnal satu bulan (terbaru di bawah), bisa disaring sumber dan kata. */
async function daftarJurnal(db, { bulan = '', sumber = '', cari = '', perusahaan: idP = 0, entri } = {}) {
  if (entri === undefined) entri = await susunJurnal(db, { perusahaan: idP });
  const namaP = new Map((await db.prepare('SELECT id, nama FROM perusahaan').all()).map((p) => [p.id, p.nama]));
  const banyak = namaP.size > 1;
  const bln = /^\d{4}-\d{2}$/.test(String(bulan)) ? bulan : hariIni().slice(0, 7);
  const nama = new Map((await daftarAkun(db)).map((a) => [a.kode, a.nama]));
  const kata = String(cari || '').trim().toLowerCase();
  const cocok = entri.filter((e) => e.tanggal.startsWith(bln) && (!SUMBER[sumber] || e.sumber === sumber)
    && (!kata || `${e.ref} ${e.keterangan}`.toLowerCase().includes(kata)));
  const total = cocok.reduce((s, e) => s + e.baris.reduce((x, b) => x + b.debit, 0), 0);
  return {
    bulan: bln, jumlah: cocok.length, total,
    baris: cocok.slice(-500).map((e) => ({ ...e, nama_sumber: SUMBER[e.sumber], perusahaan: banyak ? namaP.get(e.p) || '' : undefined, baris: e.baris.map((b) => ({ ...b, nama: nama.get(b.akun) || b.akun })) })),
    lain: Math.max(0, cocok.length - 500),
  };
}

/** Buku besar satu akun: saldo awal sebelum `dari`, lalu tiap gerakannya dengan saldo berjalan. */
async function bukuBesar(db, { akun, dari = '', sampai = '', perusahaan: idP = 0, entri } = {}) {
  if (entri === undefined) entri = await susunJurnal(db, { perusahaan: idP });
  const a = (await daftarAkun(db)).find((x) => x.kode === String(akun || ''));
  if (!a) throw new Error('Pilih akun.');
  const tanda = a.normal === 'debit' ? 1 : -1;
  let saldo = 0;
  const baris = [];
  let awal = 0;
  for (const e of entri) {
    if (sampai && e.tanggal > sampai) continue;
    for (const b of e.baris) {
      if (b.akun !== a.kode) continue;
      saldo += tanda * (b.debit - b.kredit);
      if (dari && e.tanggal < dari) awal = saldo;
      else baris.push({ tanggal: e.tanggal, sumber: SUMBER[e.sumber], ref: e.ref, keterangan: e.keterangan, debit: b.debit, kredit: b.kredit, saldo });
    }
  }
  return { akun: a, saldoAwal: awal, saldoAkhir: saldo, baris: baris.slice(-1000), lain: Math.max(0, baris.length - 1000) };
}

// ---------- Jurnal manual ----------
async function buatJurnal(db, isian, oleh = '') {
  const tanggal = String(isian.tanggal || hariIni());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || Number.isNaN(Date.parse(tanggal))) throw new Error('Tanggal tidak sah.');
  // Jurnal manual dicatat di buku SATU perusahaan: yang dikirim rute (perusahaan yang sedang dibuka), atau satu-satunya perusahaan.
  const idP = await perusahaan.untukDokumen(db, isian.perusahaan_id);
  await pastikanTerbuka(db, tanggal, idP);
  const keterangan = teks(isian.keterangan, 200);
  if (keterangan.length < 3) throw new Error('Isi keterangan jurnalnya.');
  const akun = new Map((await daftarAkun(db)).map((a) => [a.kode, a]));
  const baris = [];
  for (const b of Array.isArray(isian.baris) ? isian.baris : []) {
    const debit = bulat(b.debit); const kredit = bulat(b.kredit);
    if (!debit && !kredit) continue;
    const a = akun.get(String(b.akun || ''));
    if (!a) throw new Error('Ada baris yang akunnya belum dipilih.');
    if (!a.aktif) throw new Error(`Akun "${a.nama}" sudah dinonaktifkan.`);
    if (debit < 0 || kredit < 0 || (debit && kredit)) throw new Error('Tiap baris diisi debit ATAU kredit, dengan angka lebih dari 0.');
    baris.push({ akun: a.kode, debit, kredit });
  }
  if (baris.length < 2) throw new Error('Jurnal minimal dua baris: satu debit dan satu kredit.');
  const debit = baris.reduce((s, b) => s + b.debit, 0);
  const kredit = baris.reduce((s, b) => s + b.kredit, 0);
  if (debit !== kredit) throw new Error(`Jurnal belum seimbang: debit Rp${debit.toLocaleString('id-ID')}, kredit Rp${kredit.toLocaleString('id-ID')}.`);
  const nomor = await nomorBerikut(db, 'jurnal', tanggal, { dalamTransaksi: true });
  const id = Number((await db.prepare('INSERT INTO jurnal (nomor, tanggal, keterangan, dibuat_oleh, dibuat, perusahaan_id) VALUES (?, ?, ?, ?, ?, ?)').run(nomor, tanggal, keterangan, oleh, sekarang(), idP)).lastInsertRowid);
  const tambah = db.prepare('INSERT INTO jurnal_baris (jurnal_id, akun, debit, kredit) VALUES (?, ?, ?, ?)');
  for (const b of baris) await tambah.run(id, b.akun, b.debit, b.kredit);
  return id;
}

async function batalkanJurnal(db, id) {
  return denganKunci(db, 'jurnal', id, async () => {
    const j = await db.prepare('SELECT * FROM jurnal WHERE id = ?').get(parseInt(id, 10) || 0);
    if (!j) throw new Error('Jurnal tidak ditemukan.');
    if (j.batal) throw new Error('Jurnal ini sudah dibatalkan.');
    await pastikanTerbuka(db, j.tanggal, j.perusahaan_id);
    await db.prepare('UPDATE jurnal SET batal = 1 WHERE id = ?').run(j.id);
    return true;
  });
}

module.exports = { KELOMPOK, SUMBER, AKUN_BAKU, akunKas, akunBeban, daftarAkun, simpanAkun, susunJurnal, mutasiAkun, saldoNormal, neracaSaldo, daftarJurnal, bukuBesar, buatJurnal, batalkanJurnal };
