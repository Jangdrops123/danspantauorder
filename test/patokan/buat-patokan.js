// Potret skema SQLite versi bukaDb sebelum Fase 2. Dijalankan sekali (node test/patokan/buat-patokan.js); bukan bagian tes.
const fs = require('node:fs');
const path = require('node:path');
const { bukaDb } = require('../../src/db');

const db = bukaDb(':memory:').mentah;
const sql = db.prepare("SELECT sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY (type = 'table') DESC, rowid").all().map((r) => r.sql + ';\n').join('');
const tabel = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
const kolom = {};
for (const { name } of tabel) kolom[name] = db.prepare(`PRAGMA table_info("${name}")`).all().map(({ name, type, notnull, dflt_value, pk }) => ({ name, type, notnull, dflt_value, pk }));
fs.writeFileSync(path.join(__dirname, 'skema-sqlite.sql'), sql);
fs.writeFileSync(path.join(__dirname, 'kolom-sqlite.json'), JSON.stringify(kolom, null, 2) + '\n');
console.log(Object.keys(kolom).length + ' tabel');
