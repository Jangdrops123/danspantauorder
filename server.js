const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const { bukaDb, ambilPengaturan } = require('./src/db');
const { hapusVideoLama, hapusVideoYatim } = require('./src/layanan-video');
const { catat } = require('./src/riwayat');
const { kirimHarianBilaWaktunya, teksRingkasan } = require('./src/telegram');
const { ringkasan } = require('./src/layanan-order');
const { kirimAntrean, daftarTopik } = require('./src/lapor');
const { ambilProfil } = require('./src/layanan-profil');
const { buatRute } = require('./src/rute');
const { lengkapiDariRetur } = require('./src/layanan-rijek');
const { bersihkanFotoYatim } = require('./src/layanan-foto-rijek');
const { tarikBilaWaktunya } = require('./src/layanan-desty');
const { bersihkanBarangTerhapus } = require('./src/layanan-master-barang');

async function buatAplikasi(db, opsi = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Di server, aplikasi berada di belakang Traefik (TRUST_PROXY=1) supaya alamat pengunjung
  // yang asli terbaca; ini dipakai pembatas percobaan masuk.
  app.set('trust proxy', parseInt(process.env.TRUST_PROXY, 10) || 'loopback');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    // Halaman hanya boleh memuat skrip dari aplikasi ini sendiri; huruf dari Google Fonts.
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
    // Kamera hanya boleh dipakai halaman ini sendiri; mikrofon dan lokasi tidak dipakai sama sekali.
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  });
  app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }, await buatRute(db, opsi));
  app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));
  return app;
}

if (require.main === module) {
  (async () => {
    // DATA_DIR boleh relatif di .env; res.sendFile menuntut path absolut.
    const folderData = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
    fs.mkdirSync(folderData, { recursive: true });
    // Nama database aplikasi wajib disebut sendiri: PGDATABASE di .env menunjuk database cadangan.
    if (!process.env.PGDATABASE_APLIKASI) {
      console.error('PGDATABASE_APLIKASI belum diisi: isi dengan nama database aplikasi (bukan database cadangan).');
      process.exit(1);
    }
    const db = await bukaDb({ database: process.env.PGDATABASE_APLIKASI });
    const port = parseInt(process.env.PORT, 10) || 3400;
    // Video bukti disimpan di data/video/packing dan data/video/retur, nama file = nomor resi.
    const folderVideo = path.join(folderData, 'video');
    // Video lama dihapus sesuai pengaturan "simpan video ... hari" (0 = tidak pernah dihapus).
    const bersihkanVideo = async () => {
      try {
        const n = await hapusVideoLama(db, folderVideo, (await ambilPengaturan(db)).simpan_video_hari);
        if (n) await catat(db, 'otomatis', 'Hapus otomatis video lama', `${n} video`);
      } catch (e) { console.error('Pembersihan video gagal:', e.message); }
    };
    // File video yang catatannya sudah tidak ada (pesanan dihapus / data dikosongkan): sekali saat mulai, sebelum ada upload.
    try {
      const yatim = await hapusVideoYatim(db, folderVideo);
      if (yatim) await catat(db, 'otomatis', 'Hapus video tanpa catatan', `${yatim} file`);
    } catch (e) { console.error('Pembersihan video tanpa catatan gagal:', e.message); }
    await bersihkanVideo();
    setInterval(bersihkanVideo, 6 * 60 * 60 * 1000).unref();
    // Ringkasan harian ke Telegram (kalau dinyalakan di Admin > Sambungan), diperiksa tiap 5 menit.
    // Ringkasan masuk ke topik "Report Omzet Harian" kalau topiknya ada; kalau tidak, ke bagian umum grup.
    const kirimHarian = async () => {
      const topikOmzet = (await daftarTopik(db)).find((t) => t.kunci === 'omzet');
      if (topikOmzet && !topikOmzet.aktif) return Promise.resolve(false);
      return await kirimHarianBilaWaktunya(db, async () => teksRingkasan(await ringkasan(db), (await ambilProfil(db)).nama, await require('./src/layanan-hutang-piutang').barisPengingat(db)), fetch, topikOmzet && topikOmzet.nomor ? { topik: topikOmzet.nomor } : {})
        .catch((e) => console.error('Ringkasan Telegram gagal:', e.message));
    };
    setInterval(kirimHarian, 5 * 60 * 1000).unref();
    // Laporan per topik (scan, retur, upload, dst.) dikumpulkan lalu dikirim tiap menit.
    setInterval(async () => await kirimAntrean(db).catch((e) => console.error('Laporan Telegram gagal:', e.message)), 60 * 1000).unref();
    // Sambungan Desty (kalau dinyalakan di Admin > Sambungan Desty): diperiksa tiap menit, menarik sesuai selangnya.
    setInterval(async () => await tarikBilaWaktunya(db).catch((e) => console.error('Tarik Desty gagal:', e.message)), 60 * 1000).unref();
    // Foto bukti barang rijek.
    const folderFoto = path.join(folderData, 'foto-rijek');
    try {
      // Retur rijek dari sebelum menu Barang Rijek ada dibuatkan catatannya (sekali saja).
      const n = await lengkapiDariRetur(db);
      if (n) await catat(db, 'otomatis', 'Catatan rijek dibuat dari retur lama', `${n} pesanan`);
      await bersihkanFotoYatim(db, folderFoto);
    } catch (e) { console.error('Penyiapan barang rijek gagal:', e.message); }
    // Barang "dihapus" cara lama (SKU masih terpegang) dibuang permanen / SKU-nya diarsip; jalan berikutnya tidak mengubah apa pun.
    try { await bersihkanBarangTerhapus(db, path.join(folderData, 'foto-barang')); } catch (e) { console.error('Pembersihan barang terhapus gagal:', e.message); }
    (await buatAplikasi(db, { folderVideo, folderLogo: path.join(folderData, 'logo'), folderFoto, folderLampiran: path.join(folderData, 'lampiran'), folderFotoBarang: path.join(folderData, 'foto-barang') })).listen(port, () => {
      console.log(`Dans Pantau Order berjalan di http://localhost:${port}`);
    });
  })();
}

module.exports = { buatAplikasi };
