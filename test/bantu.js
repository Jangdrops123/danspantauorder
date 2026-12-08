const XLSX = require('xlsx');

process.env.PANTAU_TEST = '1';
if (!process.env.PGDATABASE || process.env.PGDATABASE === 'pantau_order') {
  process.env.PGDATABASE = 'pantau_test';
}

const { Pool } = require('pg');
const { bukaDb } = require('../src/db');

async function dbUji() {
  // Pastikan database uji ada.
  const adminPool = new Pool({ database: 'postgres' });
  try { await adminPool.query(`CREATE DATABASE ${process.env.PGDATABASE}`); } catch (e) { /* sudah ada */ }
  await adminPool.end();

  // Reset skema agar tiap berkas uji mulai dari data SQLite yang baru dimigrasi.
  const pool = new Pool();
  await pool.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await pool.end();

  const db = await bukaDb();
  const idP = (await db.prepare('SELECT MIN(id) AS id FROM perusahaan').get()).id;
  return { db, idP };
}

function fileExcel(baris) {
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, XLSX.utils.aoa_to_sheet(baris), 'Data');
  return XLSX.write(buku, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { dbUji, fileExcel };