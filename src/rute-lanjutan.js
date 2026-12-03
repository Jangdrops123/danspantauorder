const nomor = require('./penomoran');
const pajak = require('./pajak');
const telegram = require('./telegram');
const laporan = require('./lapor');
const order = require('./layanan-order');
const { ambilProfil } = require('./layanan-profil');

/** Menu Admin lanjutan: Penomoran Dokumen, Pengaturan Pajak, Sambungan. Semuanya khusus admin. */
function pasangRuteLanjutan(r, db, khususAdmin) {
  const denganContoh = () => {
    const aturan = nomor.ambilAturan(db);
    for (const k of Object.keys(aturan)) aturan[k].contoh = nomor.contohNomor(db, k);
    return { aturan, reset: nomor.RESET };
  };

  // ---------- Penomoran dokumen ----------
  r.get('/penomoran', khususAdmin, (req, res) => res.json(denganContoh()));
  r.post('/penomoran/:jenis', khususAdmin, (req, res) => {
    nomor.simpanAturan(db, req.params.jenis, { format: req.body.format, digit: req.body.digit, reset: req.body.reset });
    res.json(denganContoh());
  });

  // ---------- Pajak ----------
  // Di tampilan satu perusahaan: pengaturan pajak perusahaan itu. Di tampilan semua perusahaan: pengaturan bawaan.
  const namaLingkup = (req) => (req.lingkup > 0 ? (db.prepare('SELECT nama FROM perusahaan WHERE id = ?').get(req.lingkup) || {}).nama || '' : '');
  r.get('/pajak', khususAdmin, (req, res) => res.json({ ...pajak.ambilPajak(db, req.lingkup > 0 ? req.lingkup : 0), perusahaan: namaLingkup(req), banyak: db.prepare('SELECT COUNT(*) AS n FROM perusahaan WHERE aktif = 1').get().n > 1 }));
  r.post('/pajak', khususAdmin, (req, res) => res.json(pajak.simpanPajak(db, req.body, req.lingkup > 0 ? req.lingkup : 0)));

  // ---------- Sambungan: Telegram ----------
  const teksHarian = () => telegram.teksRingkasan(order.ringkasan(db), ambilProfil(db).nama, require('./layanan-hutang-piutang').barisPengingat(db));
  r.get('/sambungan', khususAdmin, (req, res) => res.json({ telegram: telegram.ambilSambungan(db), contohRingkasan: teksHarian(), topik: laporan.daftarTopik(db) }));

  // Topik grup: nomor topik dan nyala/mati tiap jenis laporan.
  r.post('/sambungan/telegram/topik', khususAdmin, (req, res) => res.json({ topik: laporan.simpanTopik(db, req.body.topik) }));
  // Bot membuat sendiri topik yang belum ada.
  r.post('/sambungan/telegram/buat-topik', khususAdmin, async (req, res) => res.json(await laporan.buatTopikYangBelumAda(db)));
  // Topik bernama bebas (untuk obrolan atau catatan manual; tidak diisi laporan otomatis).
  r.post('/sambungan/telegram/topik-baru', khususAdmin, async (req, res) => res.json(await laporan.buatTopikBebas(db, req.body.nama)));
  // Kirim satu pesan percobaan ke setiap topik yang sudah punya nomor.
  r.post('/sambungan/telegram/tes-topik', khususAdmin, async (req, res) => {
    let terkirim = 0;
    for (const t of laporan.daftarTopik(db)) {
      if (!t.nomor) continue;
      await telegram.kirimTelegram(db, `Tes: laporan "${t.nama}" akan muncul di topik ini.`, fetch, { topik: t.nomor });
      terkirim++;
    }
    res.json({ terkirim });
  });
  r.post('/sambungan/telegram', khususAdmin, (req, res) => res.json({ telegram: telegram.simpanSambungan(db, req.body) }));
  r.post('/sambungan/telegram/tes', khususAdmin, async (req, res) => {
    await telegram.kirimTelegram(db, `Tes dari ${ambilProfil(db).nama || 'aplikasi ERP'}: sambungan Telegram berhasil.`);
    res.json({ ok: true });
  });
  r.post('/sambungan/telegram/kirim-ringkasan', khususAdmin, async (req, res) => {
    await telegram.kirimTelegram(db, teksHarian());
    res.json({ ok: true });
  });
}

module.exports = { pasangRuteLanjutan };
