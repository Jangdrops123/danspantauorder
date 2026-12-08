// Keuangan > Pajak: rekap per masa pajak (bulan) dalam satu tahun.
// Ini kertas kerja untuk menyiapkan setoran dan laporan. TIDAK tersambung ke sistem pajak pemerintah,
// dan bukan pengganti perhitungan konsultan pajak. Tarifnya dari Admin > Pengaturan Pajak.
const { hariIni } = require('./waktu');
const { ambilPajak, perkiraanPajak } = require('./pajak');
const tagihan = require('./layanan-tagihan');

const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
// Nama kategori pengeluaran yang dianggap setoran pajak.
const KATEGORI_PAJAK = 'Pajak & perizinan';

async function rekap(db, tahun, { perusahaan = 0 } = {}) {
  const idP = parseInt(perusahaan, 10) || 0;
  const lingkup = require('./layanan-perusahaan').sqlLingkup(idP);
  const persen = require('./layanan-bagi').sqlPersen('pengeluaran', 'p', idP);
  const thn = /^\d{4}$/.test(String(tahun || '')) ? String(tahun) : hariIni().slice(0, 4);
  const pajak = await ambilPajak(db, idP);
  const omzetBulan = new Map((await db.prepare(`SELECT substr(cair_pada, 1, 7) AS bulan, COALESCE(SUM(total), 0) AS omzet, COUNT(*) AS pesanan
    FROM orders WHERE status = 'selesai' AND cair_pada ILIKE ? ESCAPE '' ${lingkup} GROUP BY bulan`).all(`${thn}%`)).map((r) => [r.bulan, r]));
  let kumulatif = 0;
  const bulanIni = hariIni().slice(0, 7);
  const masa = [];
  for (const [i, nama] of NAMA_BULAN.entries()) {
    const bulan = `${thn}-${String(i + 1).padStart(2, '0')}`;
    const o = omzetBulan.get(bulan) || { omzet: 0, pesanan: 0 };
    const p = perkiraanPajak(pajak, o.omzet);
    const ppnMasukan = await tagihan.ppnMasukan(db, bulan, idP);
    kumulatif += o.omzet;
    masa.push({
      bulan, nama, pesanan: o.pesanan, omzet: o.omzet, omzetKumulatif: kumulatif, pphFinal: p.pphFinal,
      ppnKeluaran: p.ppnNilai, ppnMasukan,
      // Hanya usaha PKP yang menyetor PPN; selisih negatif = lebih bayar (dikompensasikan ke masa berikutnya).
      ppnKurangBayar: pajak.pkp ? p.ppnNilai - ppnMasukan : null,
      berjalan: bulan === bulanIni, akanDatang: bulan > bulanIni,
    });
  }
  const jumlah = (k) => masa.reduce((s, m) => s + (m[k] || 0), 0);
  // Setoran pajak yang sudah dicatat sebagai pengeluaran kategori "Pajak & perizinan".
  // Per perusahaan: setoran yang dibagi hanya dihitung porsinya.
  const setoran = (await db.prepare(`SELECT p.id, p.nomor, p.tanggal, p.keterangan, ROUND((p.jumlah * ${persen} / 100.0)::numeric) AS jumlah FROM pengeluaran p JOIN biaya_kategori k ON k.id = p.kategori_id
    WHERE p.batal = 0 AND k.nama = ? AND p.tanggal ILIKE ? ESCAPE '' ORDER BY p.tanggal, p.id`).all(KATEGORI_PAJAK, `${thn}%`)).filter((x) => x.jumlah !== 0);
  const dataP = idP ? await db.prepare('SELECT id, nama, npwp FROM perusahaan WHERE id = ?').get(idP) : null;
  const tahunAda = (await db.prepare("SELECT DISTINCT substr(cair_pada, 1, 4) AS t FROM orders WHERE cair_pada IS NOT NULL ORDER BY t DESC").all()).map((r) => r.t);
  if (!tahunAda.includes(hariIni().slice(0, 4))) tahunAda.unshift(hariIni().slice(0, 4));
  if (!tahunAda.includes(thn)) tahunAda.push(thn);
  return {
    tahun: thn, tahunAda, pajak, masa, perusahaan: dataP, kategoriSetoran: KATEGORI_PAJAK,
    total: { omzet: jumlah('omzet'), pphFinal: jumlah('pphFinal'), ppnKeluaran: jumlah('ppnKeluaran'), ppnMasukan: jumlah('ppnMasukan'), ppnKurangBayar: pajak.pkp ? jumlah('ppnKeluaran') - jumlah('ppnMasukan') : null },
    setoran, totalSetoran: setoran.reduce((s, x) => s + x.jumlah, 0),
  };
}

module.exports = { rekap, KATEGORI_PAJAK };
