// Alat baris perintah: gabungkan barang kembar (lihat src/layanan-gabung-kembaran.js).
//   node src/alat-gabung-kembaran.js <lokasi-db> periksa   -> daftar pasangan, TIDAK menyimpan apa pun
//   node src/alat-gabung-kembaran.js <lokasi-db> jalankan  -> menggabung (butuh cadangan <lokasi-db>.sebelum-gabung)
const fs = require('node:fs');
const { bukaDb } = require('./db');
const { cariPasangan, gabung, POLA_KODE_ITEM } = require('./layanan-gabung-kembaran');

const [lokasi, perintah] = process.argv.slice(2);
if (!lokasi || !['periksa', 'jalankan'].includes(perintah)) {
  console.log('Pakai: node src/alat-gabung-kembaran.js <lokasi-db> periksa|jalankan');
  process.exit(1);
}
if (!fs.existsSync(lokasi)) { console.log(`Database tidak ditemukan: ${lokasi}`); process.exit(1); }

if (perintah === 'jalankan' && !fs.existsSync(`${lokasi}.sebelum-gabung`)) {
  console.log('Buat cadangan dulu (aplikasi sebaiknya dimatikan), misalnya:');
  console.log(`  sqlite3 "${lokasi}" ".backup '${lokasi}.sebelum-gabung'"`);
  console.log('atau salin berkas .db beserta -wal dan -shm-nya ke nama itu.');
  process.exit(1);
}

const db = bukaDb(lokasi);
if (perintah === 'periksa') {
  const p = cariPasangan(db);
  const siap = p.filter((x) => !x.alasanLewati);
  console.log(`Pasangan kembar: ${p.length} (siap digabung ${siap.length}, dilewati ${p.length - siap.length})`);
  for (const x of p.filter((y) => y.alasanLewati)) console.log(`  dilewati: ${x.a.kode} ↔ ${x.b.kode}: ${x.alasanLewati}`);
  const pasangan = new Set(p.map((x) => x.a.id));
  const sendiri = db.prepare('SELECT id, kode FROM barang WHERE digabung_ke IS NULL').all().filter((b) => POLA_KODE_ITEM.test(b.kode) && !pasangan.has(b.id));
  console.log(`Ber-Kode Item tanpa kembaran (tidak diubah): ${sendiri.length}${sendiri.length ? ` → ${sendiri.map((b) => b.kode).join(', ')}` : ''}`);
  for (const x of siap.slice(0, 5)) console.log(`  contoh: ${x.a.kode} → ${x.b.kode}`);
} else {
  const h = gabung(db, { oleh: 'alat-gabung-kembaran' });
  console.log(`Digabung: ${h.digabung}. Dilewati: ${h.dilewati.length}. Tanpa kembaran: ${h.tanpaKembaran.length}.`);
  for (const d of h.dilewati) console.log(`  dilewati: ${d.a} ↔ ${d.b}: ${d.alasan}`);
}
db.close();
