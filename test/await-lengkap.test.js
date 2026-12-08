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

// Tugas 6: di dalam transaksi tidak boleh ada I/O ke luar database (fetch, kirim Telegram, tulis/hapus berkas).
// Blok = argumen panggilan transaksi( / titikSimpan( / denganKunci*( / tx( (pembungkus di rute) sampai kurung tutupnya. Yang ditandai: I/O langsung di
// blok itu, atau panggilan (lewat require, seperti pemeriksa di atas) ke fungsi tingkat atas yang melakukan I/O, langsung
// maupun lewat fungsi lain. shortcut: fungsi = baris dari definisinya di kolom 0 sampai `}` di kolom 0; kurung di dalam
// teks/regex yang tidak seimbang bisa menggeser ujung blok. Cukup untuk gaya kode ini; ganti parser bila mulai salah.
const POLA_IO = /(?<![\w$.])fetch\(|\b(?:kirim\w*Telegram|kirimAntrean|panggilTelegram)\(|\b(?:fs|require\('node:fs'\))\.(?:writeFile|appendFile|unlink|rm|rmdir|rename|copyFile|mkdir|createWriteStream)(?:Sync)?\(/;
const POLA_FUNGSI = /^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(|^(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[\w$]+)\s*=>/;
const tanpaKomentar = (t) => t.split('\n').map((b) => (/^\s*(\/\/|\*|\/\*)/.test(b) ? '' : b)).join('\n'); // nomor baris tetap

function fungsiAtas(teks) {
  const hasil = new Map();
  let nama = null; let isi = [];
  const tutup = () => { if (nama) hasil.set(nama, isi.join('\n')); nama = null; isi = []; };
  for (const b of teks.split('\n')) {
    const m = POLA_FUNGSI.exec(b);
    if (m) { tutup(); nama = m[1] || m[2]; }
    if (nama) isi.push(b);
    if (/^\}/.test(b)) tutup();
  }
  tutup();
  return hasil;
}

function panggilan(teks, modul) { // [file, nama] tiap panggilan yang terselesaikan
  const hasil = [];
  for (const m of teks.matchAll(/(?<![\w$.])(?:([\w$]+)\.)?([\w$]+)\(/g)) {
    const [, penerima, n] = m;
    if (penerima) { if (modul.alias.has(penerima)) hasil.push([modul.alias.get(penerima), n]); } else if (modul.impor.has(n)) hasil.push(modul.impor.get(n)); else hasil.push([null, n]);
  }
  return hasil;
}

/** Peta file -> Set nama fungsi tingkat atas yang (langsung atau tidak) melakukan I/O ke luar database. */
function petaIo(berkas, peta) {
  const fungsi = new Map([...berkas].map(([f, t]) => [f, fungsiAtas(tanpaKomentar(t))]));
  const io = new Map([...fungsi].map(([f, fs2]) => [f, new Set([...fs2].filter(([, isi]) => POLA_IO.test(isi)).map(([n]) => n))]));
  for (let berubah = true; berubah;) {
    berubah = false;
    for (const [f, fs2] of fungsi) {
      for (const [n, isi] of fs2) {
        if (io.get(f).has(n)) continue;
        if (panggilan(isi, peta.get(f)).some(([g, m]) => io.get(g || f)?.has(m))) { io.get(f).add(n); berubah = true; }
      }
    }
  }
  return io;
}

function blokTransaksi(teks) {
  const hasil = [];
  for (const m of teks.matchAll(/(?<![\w$.])(?:transaksi|titikSimpan|denganKunci\w*|tx)\(/g)) {
    if (/\bfunction\s*$/.test(teks.slice(Math.max(0, m.index - 20), m.index))) continue; // definisi
    let d = 1; let j = m.index + m[0].length;
    for (; j < teks.length && d > 0; j++) d += teks[j] === '(' ? 1 : teks[j] === ')' ? -1 : 0;
    hasil.push({ baris: teks.slice(0, m.index).split('\n').length, isi: teks.slice(m.index + m[0].length, j) });
  }
  return hasil;
}

function periksaIo(namaFile, berkas, peta = petaModul(berkas), io = petaIo(berkas, peta)) {
  const teks = tanpaKomentar(berkas.get(namaFile));
  const temuan = [];
  for (const { baris, isi } of blokTransaksi(teks)) {
    const langsung = POLA_IO.exec(isi);
    const lewat = panggilan(isi, peta.get(namaFile)).find(([g, n]) => io.get(g || namaFile)?.has(n));
    if (langsung || lewat) temuan.push(`${namaFile}:${baris} ${langsung ? langsung[0] : lewat[1]}`);
  }
  return temuan;
}

test('pemeriksa I/O: kasus internal', () => {
  const satu = (t) => periksaIo('src/x.js', new Map([['src/x.js', t]]));
  assert.deepStrictEqual(satu("async function f(db){ await transaksi(db, async () => { fs.writeFileSync('a', b); }); }"), ['src/x.js:1 fs.writeFileSync(']);
  assert.deepStrictEqual(satu('async function f(db){ await titikSimpan(db, "s", async () => await fetch(u)); }'), ['src/x.js:1 fetch(']);
  assert.deepStrictEqual(satu('async function f(db){ await transaksi(db, async () => 1);\n  fs.unlinkSync(a);\n}'), []);
  // lewat fungsi di file lain, dua tingkat
  const berkas = new Map([
    ['src/t.js', 'async function kirimTelegram(db, s) {\n  return 1;\n}\nasync function lapor(db) {\n  await kirimTelegram(db, 1);\n}'],
    ['src/r.js', "const t = require('./t');\nasync function f(db){\n  await transaksi(db, async () => {\n    await t.lapor(db);\n  });\n}"],
  ]);
  assert.deepStrictEqual(periksaIo('src/r.js', berkas), ['src/r.js:3 lapor']);
  // pembungkus tx( di rute dan keluarga denganKunci*
  assert.deepStrictEqual(satu("function f(db){\n  const tx = async (k) => await transaksi(db, k);\n  r.post('/a', async () => await tx(async () => fs.rmSync(a)));\n}"), ['src/x.js:3 fs.rmSync(']);
  assert.deepStrictEqual(satu("async function f(db){ await denganKunciPengaturan(db, 'k', async () => await fetch(u)); }"), ['src/x.js:1 fetch(']);
});

test('tidak ada await keluar di dalam transaksi', () => {
  const sumber = [...daftarJs(path.join(akar, 'src')), path.join(akar, 'server.js')];
  const rel = (f) => path.relative(akar, f).replaceAll('\\', '/');
  const berkas = new Map(sumber.map((f) => [rel(f), fs.readFileSync(f, 'utf8')]));
  const peta = petaModul(berkas);
  const io = petaIo(berkas, peta);
  assert.deepStrictEqual([...berkas.keys()].flatMap((f) => periksaIo(f, berkas, peta, io)), []);
});
