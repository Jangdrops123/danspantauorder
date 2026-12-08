// Backup harian database aplikasi PostgreSQL: pg_dump -Fc ke <data>/cadangan-pg/pantau-<tanggal>.dump, simpan 14 terakhir.
// Jalankan:  node --env-file=.env alat/cadangan-pg.js                       (cadangkan PGDATABASE_APLIKASI)
//            node --env-file=.env alat/cadangan-pg.js --uji-pulih <berkas>   (pulihkan ke pantau_uji_pulih, cocokkan jumlah baris)
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { bukaPool, cekNamaDb } = require('../src/db-pg');

const PG_BIN = process.env.PG_BIN || 'C:\\Program Files\\PostgreSQL\\18\\bin';
const SIMPAN = 14;
const POLA = /^pantau-\d{8}\.dump$/;
const DB_PULIH = 'pantau_uji_pulih'; // tetap di kode: uji pulih tidak boleh bisa diarahkan ke database lain

const dua = (n) => String(n).padStart(2, '0');
const namaBerkas = (t) => `pantau-${t.getFullYear()}${dua(t.getMonth() + 1)}${dua(t.getDate())}.dump`;

/** File dump yang melebihi `simpan` terbaru (urut nama = urut tanggal). File lain di folder tidak pernah dipilih. */
function pilihHapus(daftar, simpan = SIMPAN) {
  return daftar.filter((f) => POLA.test(f)).sort().reverse().slice(simpan);
}

const jalankanPg = async (program, args) => {
  try {
    await execFile(path.join(PG_BIN, program), args, { maxBuffer: 16 * 1024 * 1024 });
  } catch (e) {
    throw new Error(`${program} gagal: ${(e.stderr || e.message).trim()}`);
  }
};

/** Dump ke file .tmp dulu; hanya bila berhasil diganti nama (menimpa dump hari yang sama) lalu dump lama dirotasi. */
async function cadangkan({ database, folder }) {
  cekNamaDb(database);
  fs.mkdirSync(folder, { recursive: true });
  const akhir = path.join(folder, namaBerkas(new Date()));
  const sementara = `${akhir}.tmp`;
  try {
    await jalankanPg('pg_dump', ['-Fc', '-d', database, '-f', sementara]);
  } catch (e) {
    fs.rmSync(sementara, { force: true });
    throw e;
  }
  fs.renameSync(sementara, akhir);
  for (const f of pilihHapus(fs.readdirSync(folder))) fs.rmSync(path.join(folder, f));
  return akhir;
}

async function jumlahBaris(db) {
  const hasil = {};
  for (const { t } of await db.prepare("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1").all())
    hasil[t] = (await db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get()).n;
  return hasil;
}

/** Pulihkan `berkas` ke database uji sementara, lalu cocokkan jumlah baris tiap tabel dengan `database`. */
async function ujiPulih({ berkas, database }) {
  cekNamaDb(database);
  const admin = await bukaPool({ database });
  try {
    await admin.exec(`DROP DATABASE IF EXISTS ${DB_PULIH} WITH (FORCE)`);
    await admin.exec(`CREATE DATABASE ${DB_PULIH}`);
    await jalankanPg('pg_restore', ['--exit-on-error', '-d', DB_PULIH, berkas]);
    const pulih = await bukaPool({ database: DB_PULIH });
    let b;
    try { b = await jumlahBaris(pulih); } finally { await pulih.tutup(); }
    const a = await jumlahBaris(admin);
    const beda = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((t) => a[t] !== b[t])
      .map((t) => `${t}: asli ${a[t] ?? 'tidak ada'}, pulihan ${b[t] ?? 'tidak ada'}`);
    return { sama: beda.length === 0, beda };
  } finally {
    await admin.exec(`DROP DATABASE IF EXISTS ${DB_PULIH} WITH (FORCE)`);
    await admin.tutup();
  }
}

module.exports = { PG_BIN, namaBerkas, pilihHapus, cadangkan, ujiPulih };

if (require.main === module) {
  (async () => {
    const database = process.env.PGDATABASE_APLIKASI;
    const i = process.argv.indexOf('--uji-pulih');
    if (i >= 0) {
      const berkas = process.argv[i + 1];
      if (!berkas) throw new Error('Sebutkan file dump: --uji-pulih <berkas>');
      const { sama, beda } = await ujiPulih({ berkas, database });
      if (!sama) throw new Error(`Uji pulih GAGAL, jumlah baris beda:\n${beda.join('\n')}`);
      console.log(`Uji pulih berhasil: ${berkas} lengkap, jumlah baris semua tabel sama.`);
    } else {
      const folder = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'cadangan-pg');
      console.log(`Backup: ${await cadangkan({ database, folder })}`);
    }
  })().catch((e) => {
    console.error(e.message || String(e));
    process.exitCode = 1;
  });
}
