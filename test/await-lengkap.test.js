// Pemeriksa statis: fungsi async dari src/ dan server.js harus dipanggil dengan await/return.
// Pengecualian per baris: komentar `// tanpa-await: <alasan>`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const akar = path.join(__dirname, '..');

function daftarJs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? daftarJs(p) : e.name.endsWith('.js') ? [p] : [];
  });
}

const POLA_DEF = [
  /\basync\s+function\s*\*?\s*([\w$]+)\s*\(/g,
  /\b([\w$]+)\s*:\s*async\s*\(/g,
  /\b([\w$]+)\s*=\s*async\s*\(/g,
  /^\s*async\s+([\w$]+)\s*\(/gm,
];

function namaAsync(teks) {
  const hasil = new Set();
  for (const re of POLA_DEF) for (const m of teks.matchAll(re)) hasil.add(m[1]);
  return hasil;
}

// shortcut: per baris dengan regex, bukan parser; panggilan yang awalnya di baris lain tidak terlihat.
function periksa(teks, namaFile, nama = namaAsync(teks)) {
  const temuan = [];
  teks.split('\n').forEach((baris, i) => {
    if (/\/\/\s*tanpa-await:/.test(baris)) return;
    for (const n of nama) {
      for (const m of baris.matchAll(new RegExp('(?<![\\w$.])' + n + '\\(|\\.' + n + '\\(', 'g'))) {
        // buang penerima (a.b.) lalu lihat kata di depannya
        const sebelum = baris.slice(0, m.index).replace(/[\w$.]*$/, '');
        if (/(\bawait|\breturn|=>)\s*$/.test(sebelum)) continue;
        if (/\basync\s+(function\s*\*?\s*)?$/.test(sebelum) || /\bfunction\s*\*?\s*$/.test(sebelum)) continue; // definisi
        // panggilan yang sengaja .catch( / .then(
        let d = 1;
        let j = m.index + m[0].length;
        for (; j < baris.length && d > 0; j++) d += baris[j] === '(' ? 1 : baris[j] === ')' ? -1 : 0;
        if (/^\s*\.(catch|then)\(/.test(baris.slice(j))) continue;
        temuan.push(`${namaFile}:${i + 1} ${n}`);
      }
    }
  });
  return temuan;
}

test('pemeriksa: kasus internal', () => {
  assert.deepStrictEqual(periksa('async function a(){}\nfunction b(){ a(); }', 'x.js'), ['x.js:2 a']);
  assert.deepStrictEqual(periksa('async function a(){}\nasync function b(){ await a(); }', 'x.js'), []);
  assert.deepStrictEqual(periksa('async function a(){}\nsetInterval(() => a().catch(f));', 'x.js'), []);
});

test('semua pemanggilan fungsi async memakai await/return', () => {
  const sumber = [...daftarJs(path.join(akar, 'src')), path.join(akar, 'server.js')];
  const nama = new Set();
  for (const f of sumber) for (const n of namaAsync(fs.readFileSync(f, 'utf8'))) nama.add(n);
  const temuan = [...sumber, ...daftarJs(path.join(akar, 'test'))]
    .filter((f) => f !== __filename)
    .flatMap((f) => periksa(fs.readFileSync(f, 'utf8'), path.relative(akar, f).replace(/\\/g, '/'), nama));
  assert.deepStrictEqual(temuan, []);
});
