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

// Peta file -> { async: nama async yang dideklarasikan di file itu, alias: x -> file, impor: nama -> [file, namaAsli] }.
function petaModul(berkas) {
  const peta = new Map();
  const cari = (dariFile, spec) => {
    const dasar = path.posix.join(path.posix.dirname(dariFile), spec);
    return [dasar, dasar + '.js', dasar + '/index.js'].find((k) => berkas.has(k));
  };
  for (const [file, teks] of berkas) {
    const alias = new Map();
    const impor = new Map();
    for (const m of teks.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*require\('(\.[^']*)'\)/g)) {
      const f = cari(file, m[2]);
      if (f) alias.set(m[1], f);
    }
    for (const m of teks.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\('(\.[^']*)'\)/g)) {
      const f = cari(file, m[2]);
      if (!f) continue;
      for (const butir of m[1].split(',')) {
        const [asli, lokal = asli] = butir.split(':').map((x) => x.trim());
        if (asli) impor.set(lokal, [f, asli]);
      }
    }
    peta.set(file, { async: namaAsync(teks), alias, impor });
  }
  return peta;
}

// Panggilan hanya dihitung bila terselesaikan ke fungsi async: x.nama( lewat require x, nama( lokal atau hasil destructuring require.
// Yang tak terselesaikan (res.json, Map.get, dst.) tidak dilaporkan.
// shortcut: per baris dengan regex, bukan parser; panggilan yang awalnya di baris lain tidak terlihat.
function periksa(teks, namaFile, berkas = new Map([[namaFile, teks]]), peta = petaModul(berkas)) {
  const modul = peta.get(namaFile);
  const asyncDi = (f, n) => peta.get(f)?.async.has(n);
  const temuan = [];
  teks.split('\n').forEach((baris, i) => {
    if (/\/\/\s*tanpa-await:/.test(baris) || /^\s*(\/\/|\*|\/\*)/.test(baris)) return;
    for (const m of baris.matchAll(/(?<![\w$.])(?:([\w$]+)\.)?([\w$]+)\(/g)) {
      const [, penerima, n] = m;
      let async;
      if (penerima) async = modul.alias.has(penerima) && asyncDi(modul.alias.get(penerima), n);
      else if (modul.impor.has(n)) async = asyncDi(...modul.impor.get(n));
      else async = modul.async.has(n);
      if (!async) continue;
      const sebelum = baris.slice(0, m.index);
      if (/(\bawait|\breturn)\s*$/.test(sebelum)) continue;
      if (/\basync\s*(\([^)]*\)|[\w$]+)\s*=>\s*$/.test(sebelum)) continue; // arrow async langsung mengembalikan promise
      if (!penerima && (/\basync\s+(function\s*\*?\s*)?$/.test(sebelum) || /\bfunction\s*\*?\s*$/.test(sebelum))) continue; // definisi
      // panggilan yang sengaja .catch( / .then(
      let d = 1;
      let j = m.index + m[0].length;
      for (; j < baris.length && d > 0; j++) d += baris[j] === '(' ? 1 : baris[j] === ')' ? -1 : 0;
      if (/^\s*\.(catch|then)\(/.test(baris.slice(j))) continue;
      temuan.push(`${namaFile}:${i + 1} ${n}`);
    }
  });
  return temuan;
}

test('pemeriksa: kasus internal', () => {
  assert.deepStrictEqual(periksa('async function a(){}\nfunction b(){ a(); }', 'x.js'), ['x.js:2 a']);
  assert.deepStrictEqual(periksa('async function a(){}\nasync function b(){ await a(); }', 'x.js'), []);
  assert.deepStrictEqual(periksa('async function a(){}\nsetInterval(() => a().catch(f));', 'x.js'), []);
  // tabrakan nama antar file: p.js async, q.js sinkron
  const berkas = new Map([
    ['src/p.js', 'async function daftar(){}'],
    ['src/q.js', 'function daftar(){}'],
    ['src/r.js', "const p = require('./p');\nconst q = require('./q');\nfunction f(){ q.daftar(); p.daftar(); }"],
  ]);
  assert.deepStrictEqual(periksa(berkas.get('src/r.js'), 'src/r.js', berkas), ['src/r.js:3 daftar']);
  // destructuring require
  const b2 = new Map([['src/p.js', 'async function daftar(){}'], ['src/r.js', "const { daftar: d } = require('./p');\nfunction f(){ d(); }"]]);
  assert.deepStrictEqual(periksa(b2.get('src/r.js'), 'src/r.js', b2), ['src/r.js:2 d']);
  // panah biasa di callback map ditandai; panah async tidak
  assert.deepStrictEqual(periksa('async function a(){}\nfunction f(l){ l.map((x) => a(x)); }', 'x.js'), ['x.js:2 a']);
  assert.deepStrictEqual(periksa('async function a(){}\nconst f = async () => a();', 'x.js'), []);
  assert.deepStrictEqual(periksa('async function a(){}\nr.get("/", async (req, res) => a(req));', 'x.js'), []);
  // penerima tak terselesaikan tidak dilaporkan; return dan penanda per baris diterima
  assert.deepStrictEqual(periksa('async function a(){}\nres.a(); function f(){ return a(); }', 'x.js'), []);
  assert.deepStrictEqual(periksa('async function a(){}\nfunction f(){ a(); // tanpa-await: latar', 'x.js'), []);
});

test('semua pemanggilan fungsi async memakai await/return', () => {
  const sumber = [...daftarJs(path.join(akar, 'src')), path.join(akar, 'server.js'), ...daftarJs(path.join(akar, 'test'))]
    .filter((f) => f !== __filename);
  const rel = (f) => path.relative(akar, f).replaceAll('\\', '/');
  const berkas = new Map(sumber.map((f) => [rel(f), fs.readFileSync(f, 'utf8')]));
  const peta = petaModul(berkas);
  const temuan = [...berkas].flatMap(([f, teks]) => periksa(teks, f, berkas, peta));
  assert.deepStrictEqual(temuan, []);
});

// Tugas 2: setiap panggilan yang argumen pertamanya `db` di rute, server, alat-info, dan tes harus di-await.
// shortcut: per baris dengan regex; panggilan yang awalnya di baris lain tidak terlihat.
function periksaDb(teks, namaFile) {
  const temuan = [];
  teks.split('\n').forEach((baris, i) => {
    if (/\/\/\s*tanpa-await:/.test(baris) || /^\s*(\/\/|\*|\/\*)/.test(baris)) return;
    for (const m of baris.matchAll(/(?<![\w$.])((?:require\('[^']*'\)\.)?[\w$]+(?:\.[\w$]+)*)\(\s*db\s*[,)]/g)) {
      const sebelum = baris.slice(0, m.index);
      if (/(\bawait|\breturn)\s*$/.test(sebelum)) continue;
      if (/\basync\s*(\([^)]*\)|[\w$]+)\s*=>\s*$/.test(sebelum)) continue;
      if (/\bfunction\s*\*?\s*$/.test(sebelum)) continue; // definisi
      temuan.push(`${namaFile}:${i + 1} ${m[1]}`);
    }
  });
  return temuan;
}

test('pemeriksa db: kasus internal', () => {
  assert.deepStrictEqual(periksaDb('function f(){ stok.daftar(db, 1); }', 'x.js'), ['x.js:1 stok.daftar']);
  assert.deepStrictEqual(periksaDb('async function f(){ await transaksi(db, () => 1); return a(db); }', 'x.js'), []);
  assert.deepStrictEqual(periksaDb('function f(db){ }', 'x.js'), []);
  assert.deepStrictEqual(periksaDb("async function f(){ await require('./a').g(db); require('./a').g(db); }", 'x.js'), ["x.js:1 require('./a').g"]);
  assert.deepStrictEqual(periksaDb('r.get("/", async (q) => a(db, q));', 'x.js'), []);
});

test('pemanggilan dengan argumen pertama db di-await di rute, server, alat, dan tes', () => {
  const sumber = [
    ...daftarJs(path.join(akar, 'src')).filter((f) => /[\\/](rute[\w-]*|alat-info)\.js$/.test(f)),
    path.join(akar, 'server.js'),
    ...daftarJs(path.join(akar, 'test')),
  ].filter((f) => f !== __filename);
  const temuan = sumber.flatMap((f) => periksaDb(fs.readFileSync(f, 'utf8'), path.relative(akar, f).replaceAll('\\', '/')));
  assert.deepStrictEqual(temuan, []);
});
