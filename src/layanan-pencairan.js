const { transaksi, kunciBaris } = require('./db');
const { segarkanStatus } = require('./layanan-order');
const { sekarang } = require('./waktu');

/**
 * Terapkan hasil baca file pencairan: order yang uangnya sudah cair menjadi "selesai".
 * Upload file yang sama dua kali aman (hasilnya tetap sama, tidak dobel).
 */
async function terapkanPencairan(db, hasil, { oleh = '', namaFile = '' } = {}) {
  const cari = db.prepare('SELECT id, status, cair_pada FROM orders WHERE no_pesanan = ?');
  const ubah = db.prepare('UPDATE orders SET cair_pada = ?, cair_jumlah = ? WHERE id = ?');

  return transaksi(db, async () => {
    const kini = sekarang();
    let cocok = 0;
    let jadiSelesai = 0;
    let tetapRetur = 0;
    let tanpaUang = 0;
    let totalUang = 0;
    const takDikenal = [];
    // Seluruh order di berkas dikunci sekaligus (id menaik) sebelum loop; statusnya dibaca di bawah kunci.
    await kunciBaris(db, 'orders', (await db.prepare('SELECT id FROM orders WHERE no_pesanan = ANY(?::text[])').all(hasil.cair.map((c) => String(c.no_pesanan)))).map((o) => o.id));

    for (const c of hasil.cair) {

      const daftar = await cari.all(c.no_pesanan);
      if (!daftar.length) { takDikenal.push(c.no_pesanan); continue; }
      for (const o of daftar) {
        cocok++;
        const jumlah = Math.round(c.jumlah);
        await ubah.run(c.tanggal ? `${c.tanggal}:00`.slice(0, 19) : kini, jumlah, o.id);
        const status = await segarkanStatus(db, o.id);
        if (jumlah <= 0) tanpaUang++;
        else if (status === 'selesai') { totalUang += jumlah; if (o.status !== 'selesai') jadiSelesai++; }
        else tetapRetur++;
      }
    }

    await db.prepare('INSERT INTO unggahan (jenis, marketplace, nama_file, baris, baru, diperbarui, tak_dikenal, oleh, pada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('pencairan', hasil.marketplace, namaFile, hasil.baris, jadiSelesai, cocok, takDikenal.length, oleh, kini);

    return {
      marketplace: hasil.marketplace,
      pesananDiFile: hasil.cair.length,
      cocok,
      jadiSelesai,
      tetapRetur,
      tanpaUang,
      totalUang,
      takDikenal: takDikenal.length,
      contohTakDikenal: takDikenal.slice(0, 30),
    };
  });
}

module.exports = { terapkanPencairan };
