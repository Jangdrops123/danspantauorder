// Membuat database uji (bila belum ada) dengan aturan yang sama dengan aplikasi, lalu ekstensi citext.
// Jalankan: node --env-file=.env alat/siapkan-db-uji.js [nama-database]
const { Client } = require('pg');
const { cekNamaDb } = require('../src/db-pg');

async function siapkan(nama) {
  cekNamaDb(nama);
  if (!/^[a-z_][a-z0-9_]*$/.test(nama)) throw new Error(`Nama database tidak valid: ${nama}`);
  const admin = new Client({ database: 'postgres' });
  await admin.connect();
  try {
    const ada = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [nama]);
    if (!ada.rowCount) await admin.query(`CREATE DATABASE ${nama} ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
  } finally { await admin.end(); }
  const c = new Client({ database: nama });
  await c.connect();
  try { await c.query('CREATE EXTENSION IF NOT EXISTS citext'); } finally { await c.end(); }
}

module.exports = { siapkan };

if (require.main === module) {
  const nama = process.argv[2] || process.env.PGDATABASE_UJI || 'pantau_uji';
  siapkan(nama).then(() => console.log(`Database ${nama} siap.`)).catch((e) => {
    // Gagal konek (mis. ECONNREFUSED) datang sebagai AggregateError tanpa pesan.
    console.error(e.message || `Tidak bisa terhubung ke PostgreSQL (${e.code || e}). Cek PostgreSQL berjalan dan isi .env.`);
    process.exitCode = 1;
  });
}
