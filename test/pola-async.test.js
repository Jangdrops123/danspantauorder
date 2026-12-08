// Penjaga regresi untuk bug class "hasil panggilan async dipakai tanpa await".
// Migrasi SQLite -> PostgreSQL sempat memunculkan puluhan kegagalan karena pola ini:
//
//   1. db.prepare(sql).run(a).lastInsertRowid   -> properti dibaca dari Promise (NaN)
//   2. await f(x).prop                          -> `.prop` menempel ke promise, bukan hasilnya
//   3. rows.map(async ...) tanpa Promise.all    -> array Promise, bukan array hasil
//   4. db.prepare(sql).run(a);                  -> pernyataan terbuang: tak di-await,
//      (atau `tambah.run(...)` di dalam loop)      jalan tanpa urutan dan galatnya hilang
//   5. const r = tambah.run(a);                 -> variabelnya berisi Promise, bukan hasil;
//      (atau `let lama = cari.get(a);`)            `r.lastInsertRowid` jadi NaN dan
//                                                  `lama` selalu truthy
//   6. await cari.get(id) || {}.nama            -> kurung `(await ... || {}).nama` hilang,
//                                                  properti dibaca dari objek kosong
//   7. (t.run(x) || {}).changes                 -> promise ikut masuk ke ekspresi yang lebih
//      (atau `pakai(t.get(1))`)                    besar; yang dipakai nilai Promise-nya
//
// Tes ini membaca isi berkas (bukan menjalankan kodenya), jadi cepat dan tidak butuh
// koneksi database. Kalau polanya muncul lagi, tes gagal dengan daftar lokasinya.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const AKAR = path.join(__dirname, '..');
// Berkas yang memang tidak memakai adapter async: adapter itu sendiri dan pemakai
// better-sqlite3 (sinkron). Berkas tes ini juga dilewati (berisi contoh kode di string).
const LEWATI = new Set([
  'src/db.js',
  'src/salin-ke-pg.js',
  'test/salin-ke-pg.test.js',
  'test/pola-async.test.js',
]);

// Pemanggilan adapter db yang mengembalikan Promise (prepare() sendiri sinkron).
const METODE_DB = new Set(['run', 'get', 'all', 'query']);
// Method Promise: membaca properti ini dari promise memang sah.
const METODE_PROMISE = new Set(['then', 'catch', 'finally']);

/**
 * Kosongkan isi string, template (termasuk `${...}` bersarang), komentar, dan literal
 * regex — sisakan kode saja — tanpa mengubah panjang teks, supaya posisi/baris akurat.
 */
function topeng(teks) {
  const hasil = teks.split('');
  const n = teks.length;
  const kosongkan = (awal, akhir) => {
    for (let k = awal; k < akhir && k < n; k++) if (hasil[k] !== '\n') hasil[k] = ' ';
  };
  const bisaRegex = (i) => {
    let j = i - 1;
    while (j >= 0 && /\s/.test(teks[j])) j--;
    if (j < 0) return true;
    if ('=(:,;[!&|?{}<>+-*%~^'.includes(teks[j])) return true;
    const akhirKata = j + 1;
    while (j >= 0 && /[\w$]/.test(teks[j])) j--;
    const kata = teks.slice(j + 1, akhirKata);
    return ['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'new', 'throw'].includes(kata);
  };
  // { jenis: 'kode', kurung, interpolasi } atau { jenis: 'template' }
  const tumpuk = [{ jenis: 'kode', kurung: 0, interpolasi: false }];
  let i = 0;
  while (i < n) {
    const c = teks[i];
    const d = teks[i + 1];
    const st = tumpuk[tumpuk.length - 1];
    if (st.jenis === 'template') {
      if (c === '\\') { kosongkan(i, i + 2); i += 2; continue; }
      if (c === '`') { kosongkan(i, i + 1); tumpuk.pop(); i += 1; continue; }
      if (c === '$' && d === '{') {
        kosongkan(i, i + 2);
        tumpuk.push({ jenis: 'kode', kurung: 0, interpolasi: true });
        i += 2;
        continue;
      }
      kosongkan(i, i + 1);
      i += 1;
      continue;
    }
    if (c === '/' && d === '/') {
      let j = i;
      while (j < n && teks[j] !== '\n') j++;
      kosongkan(i, j);
      i = j;
      continue;
    }
    if (c === '/' && d === '*') {
      let j = i + 2;
      while (j < n && !(teks[j] === '*' && teks[j + 1] === '/')) j++;
      j = Math.min(n, j + 2);
      kosongkan(i, j);
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n) {
        if (teks[j] === '\\') { j += 2; continue; }
        if (teks[j] === c) { j++; break; }
        j++;
      }
      kosongkan(i, Math.min(j, n));
      i = Math.min(j, n);
      continue;
    }
    if (c === '`') {
      kosongkan(i, i + 1);
      tumpuk.push({ jenis: 'template' });
      i += 1;
      continue;
    }
    if (c === '/' && bisaRegex(i)) {
      let j = i + 1;
      let dalamKelas = false;
      while (j < n) {
        if (teks[j] === '\\') { j += 2; continue; }
        if (teks[j] === '\n') break;
        if (teks[j] === '[') dalamKelas = true;
        else if (teks[j] === ']') dalamKelas = false;
        else if (teks[j] === '/' && !dalamKelas) { j++; break; }
        j++;
      }
      while (j < n && /[a-z]/i.test(teks[j])) j++;
      kosongkan(i, Math.min(j, n));
      i = Math.min(j, n);
      continue;
    }
    if (c === '{') {
      st.kurung++;
      i += 1;
      continue;
    }
    if (c === '}') {
      if (st.kurung === 0 && st.interpolasi) {
        kosongkan(i, i + 1);
        tumpuk.pop();
        i += 1;
        continue;
      }
      if (st.kurung > 0) st.kurung--;
      i += 1;
      continue;
    }
    i += 1;
  }
  return hasil.join('');
}

/** Index ')' pasangan dari '(' pada `buka`. */
function tutupParen(teks, buka) {
  let dalam = 0;
  for (let i = buka; i < teks.length; i++) {
    if (teks[i] === '(') dalam++;
    else if (teks[i] === ')') {
      dalam--;
      if (dalam === 0) return i;
    }
  }
  return -1;
}

/** Awal rantai callee yang berakhir di `namaAwal`, mis. index `db` pada `db.prepare(sql).run`. */
function awalCallee(teks, namaAwal) {
  let j = namaAwal - 1;
  while (j >= 0 && /\s/.test(teks[j])) j--;
  if (j < 0 || teks[j] !== '.') return namaAwal; // tanpa penerima
  j -= 1; // lewati titiknya
  for (;;) {
    while (j >= 0 && /\s/.test(teks[j])) j--;
    if (j < 0) return 0;
    if (teks[j] === ')') {
      let dalam = 0;
      let k = j;
      for (; k >= 0; k--) {
        if (teks[k] === ')') dalam++;
        else if (teks[k] === '(') {
          dalam--;
          if (dalam === 0) break;
        }
      }
      if (k < 0) return 0;
      j = k - 1;
      continue;
    }
    if (/[\w$]/.test(teks[j])) {
      const akhir = j;
      while (j >= 0 && /[\w$.]/.test(teks[j])) j--;
      const kata = teks.slice(j + 1, akhir + 1).split('.').pop();
      // Kata kunci bukan callee: berhenti sesudahnya, supaya `await` tetap terbaca.
      if (KATA_BUKAN_CALLEE.has(kata)) return akhir + 1;
      return j + 1;
    }
    return j + 1;
  }
}

/**
 * Keadaan await di depan sebuah ekspresi. `dibungkus` = await-nya membungkus ekspresi
 * itu (`(await f(x)).prop`), bukan menempel langsung (`await f(x).prop`).
 */
function awaitDi(teks, awal) {
  let j = awal - 1;
  let dibungkus = false;
  while (j >= 0 && /\s/.test(teks[j])) j--;
  while (j >= 0 && teks[j] === '(') {
    dibungkus = true;
    j--;
    while (j >= 0 && /\s/.test(teks[j])) j--;
  }
  return { awaited: j >= 4 && teks.slice(j - 4, j + 1) === 'await', dibungkus };
}

const BUKAN_PANGGILAN = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'typeof', 'return']);
// Kata kunci yang bisa mendahului sebuah ekspresi; bukan bagian dari rantai callee.
const KATA_BUKAN_CALLEE = new Set(['await', 'return', 'typeof', 'new', 'delete', 'void', 'throw', 'in', 'of', 'case', 'yield']);

/** Semua pemanggilan `nama(...)` di teks bertopeng, lengkap dengan batas rantai callee-nya. */
function semuaPanggilan(teks) {
  const hasil = [];
  const re = /([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = re.exec(teks)) !== null) {
    if (BUKAN_PANGGILAN.has(m[1])) continue;
    const buka = teks.indexOf('(', m.index);
    const tutup = tutupParen(teks, buka);
    if (tutup < 0) continue;
    hasil.push({ nama: m[1], namaAwal: m.index, awal: awalCallee(teks, m.index), buka, tutup });
  }
  return hasil;
}

/**
 * Pola 1 & 2: properti dibaca langsung dari panggilan yang belum tentu menghasilkan nilai.
 *   db.prepare(sql).run(a).lastInsertRowid   -> properti dibaca dari Promise
 *   await f(x).prop                          -> await hanya mengikat f(x)
 * Bentuk benar: `(await f(x)).prop`.
 */
function propertiDariPromise(teks, namaAsync, namaLokal) {
  const temuan = [];
  const namaSiap = namaSiapDi(teks);
  for (const c of semuaPanggilan(teks)) {
    const pm = /^\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)/.exec(teks.slice(c.tutup + 1));
    if (!pm || METODE_PROMISE.has(pm[1])) continue;
    if (/^\s*\(/.test(teks.slice(c.tutup + 1 + pm[0].length))) continue; // memanggil method hasilnya
    const { awaited, dibungkus } = awaitDi(teks, c.awal);
    if (awaited && !dibungkus) {
      temuan.push({ posisi: c.awal, pesan: `await ${c.nama}(...).${pm[1]} — seharusnya (await ...).${pm[1]}` });
      continue;
    }
    if (awaited) continue;
    const dasar = teks.slice(c.awal, c.namaAwal).trim().replace(/\.$/, '');
    if (/\.\s*(?:prepare|query)\s*\(/.test(teks.slice(c.awal, c.buka + 1)) || namaSiap.has(dasar)) {
      temuan.push({ posisi: c.awal, pesan: `hasil .${c.nama}() db dibaca tanpa await (.${pm[1]})` });
      continue;
    }
    const penerima = teks.slice(c.awal, c.namaAwal).trim();
    const lewatRequire = /^require\s*\(.*\)\s*\.$/.test(penerima);
    // Nama yang sama pada objek lain (mis. res.status) bukan fungsi layanan kita.
    if (lewatRequire ? namaAsync.has(c.nama) : penerima === '' && namaLokal.has(c.nama)) {
      temuan.push({ posisi: c.awal, pesan: `hasil ${c.nama}() (async) dibaca tanpa await (.${pm[1]})` });
    }
  }
  return temuan;
}

/** Rentang argumen setiap pemanggilan `Promise.all(...)` di teks. */
function spanPromiseAll(teks) {
  const span = [];
  const re = /\bPromise\s*\.\s*all\s*\(/g;
  let m;
  while ((m = re.exec(teks)) !== null) {
    const buka = teks.indexOf('(', m.index);
    const tutup = tutupParen(teks, buka);
    if (tutup > 0) span.push([buka, tutup]);
  }
  return span;
}

/**
 * Pola 3: `.map(async ...)` yang hasilnya array Promise dan tidak dibungkus Promise.all,
 * baik langsung (`await Promise.all(x.map(async ...))`) maupun dua langkah
 * (`const baris = ....map(async ...)` lalu `Promise.all(baris)`).
 */
function mapAsyncTanpaPromiseAll(teks) {
  const temuan = [];
  const spanAll = spanPromiseAll(teks);
  const re = /\.map\s*\(\s*async\b/g;
  let m;
  while ((m = re.exec(teks)) !== null) {
    const posisi = m.index;
    // (a) berada di dalam argumen Promise.all(...), atau
    if (spanAll.some(([buka, tutup]) => posisi > buka && posisi < tutup)) continue;
    // (b) dua langkah: `const baris = ....map(async ...)` lalu `Promise.all(baris)`.
    const asm = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?[^;{}]*$/.exec(teks.slice(0, posisi));
    if (asm) {
      const nama = asm[1].replace(/[$]/g, '\\$');
      if (new RegExp('Promise\\s*\\.\\s*all\\s*\\(\\s*' + nama + '\\b').test(teks.slice(posisi))) continue;
    }
    temuan.push({ posisi, pesan: '.map(async ...) dipakai tanpa Promise.all (array Promise)' });
  }
  return temuan;
}

/** Nama variabel yang menyimpan hasil `db.prepare(...)` di satu berkas. */
function namaSiapDi(teks) {
  const nama = new Set();
  const re = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*db\s*\.\s*prepare\s*\(/g;
  let m;
  while ((m = re.exec(teks)) !== null) nama.add(m[1]);
  return nama;
}

/** Apakah `c` pemanggilan adapter db (`db.prepare(...).run(...)`, `db.exec(...)`, atau
 * variabel hasil `db.prepare()`) yang hasilnya sebuah Promise. */
function panggilanDb(teks, c, namaSiap) {
  if (!METODE_DB.has(c.nama) && c.nama !== 'exec') return false;
  const dasar = teks.slice(c.awal, c.namaAwal).trim().replace(/\.$/, '');
  if (c.nama === 'exec') return dasar === 'db';
  if (/\.\s*(?:prepare|query)\s*\(/.test(teks.slice(c.awal, c.buka + 1))) return true;
  return namaSiap.has(dasar);
}

/**
 * Pola 4: panggilan db yang hasilnya dibuang — tidak di-await, tidak dipakai.
 * Termasuk loop `for (...) tambah.run(...)`: tidak ada urutan yang dijamin dan
 * galatnya menjadi unhandled rejection.
 */
function panggilanTerbuang(teks) {
  const temuan = [];
  const namaSiap = namaSiapDi(teks);
  for (const c of semuaPanggilan(teks)) {
    if (!panggilanDb(teks, c, namaSiap) || awaitDi(teks, c.awal).awaited) continue; // hasilnya dipakai
    const sebelum = teks.slice(0, c.awal);
    if (/for\s*\([^()]*\bof\s*$/.test(sebelum)) {
      temuan.push({ posisi: c.awal, pesan: `hasil .${c.nama}() dipakai for-of tanpa await` });
      continue;
    }
    if (/^\s*[.[(,]/.test(teks.slice(c.tutup + 1))) continue; // nilainya dipakai
    const sebelumnya = sebelum.trim();
    const batasPernyataan = sebelumnya === '' || /[;{}]$/.test(sebelumnya) || /\)$/.test(sebelumnya) || /\belse$/.test(sebelumnya);
    if (!batasPernyataan) continue;
    temuan.push({ posisi: c.awal, pesan: `hasil .${c.nama}() tidak di-await (pernyataan terbuang)` });
  }
  return temuan;
}

/**
 * Nama variabel yang menerima hasil ekspresi di `posisi`, atau null kalau ekspresi itu
 * bukan nilai yang disimpan (pernyataan, argumen, isi blok, badan panah).
 */
function namaTersimpan(teks, posisi) {
  let dalam = 0;
  for (let j = posisi - 1; j >= 0; j--) {
    const ch = teks[j];
    if (ch === ')' || ch === ']') dalam++;
    else if (ch === '(' || ch === '[') {
      if (dalam > 0) { dalam--; continue; }
      // Kurung pembuka milik pemanggil/index (`f(`, `a[`) menutup ekspresinya; kurung
      // pengelompokan sesudah `=`/operator masih bagian nilai yang disimpan.
      let k = j - 1;
      while (k >= 0 && /\s/.test(teks[k])) k--;
      if (k < 0 || /[\w$)\]]/.test(teks[k])) return null;
    } else if (dalam === 0) {
      if (ch === ';' || ch === '{' || ch === '}') return null;
      if (ch === '=') {
        const prev = teks[j - 1];
        const next = teks[j + 1];
        if (next === '>') return null; // badan panah, bukan nilai yang disimpan
        // Lewati `==`, `===`, `!=`, `<=`, `>=`.
        if (prev === '=' || prev === '!' || prev === '<' || prev === '>' || next === '=') continue;
        const nama = /([A-Za-z_$][\w$]*)\s*$/.exec(teks.slice(Math.max(0, j - 200), j));
        return nama ? nama[1] : null;
      }
    }
  }
  return null;
}

/** Index `}` yang menutup blok tempat `posisi` berada (batas pencarian nama variabel). */
function akhirBlok(teks, posisi) {
  let dalam = 0;
  for (let i = posisi; i < teks.length; i++) {
    if (teks[i] === '{') dalam++;
    else if (teks[i] === '}' && dalam-- === 0) return i;
  }
  return teks.length;
}

/**
 * Pola 5: hasil panggilan db disimpan ke variabel tanpa await.
 *   const r = tambah.run(...); Number(r.lastInsertRowid)  -> r adalah Promise (NaN)
 *   let lama = cari.get(...)                              -> lama selalu truthy
 * Dibiarkan lolos kalau promise-nya memang dipakai: `await r` / `return r` di blok yang
 * sama, atau `.then/.catch/.finally` (gaya rangkaian promise).
 */
function hasilDisimpanTanpaAwait(teks) {
  const temuan = [];
  const namaSiap = namaSiapDi(teks);
  for (const c of semuaPanggilan(teks)) {
    if (!panggilanDb(teks, c, namaSiap) || awaitDi(teks, c.awal).awaited) continue;
    if (/^\s*\.\s*(?:then|catch|finally)\s*\(/.test(teks.slice(c.tutup + 1))) continue;
    const nama = namaTersimpan(teks, c.awal);
    if (!nama) continue;
    const pola = new RegExp('(?:\\bawait|\\breturn)\\s+' + nama.replace(/\$/g, '\\$') + '\\b');
    // Hanya blok yang sama: `return r` di fungsi lain bukan bukti promise ini dipakai.
    if (pola.test(teks.slice(c.tutup + 1, akhirBlok(teks, c.awal)))) continue;
    temuan.push({ posisi: c.awal, pesan: `hasil .${c.nama}() disimpan ke variabel tanpa await` });
  }
  return temuan;
}

/**
 * Pola 6: kurung hilang pada nilai cadangan, sehingga propertinya dibaca dari literal kosong.
 *   await cari.get(id) || {}.nama   -> `{}` yang dibaca `.nama` (undefined), dan kalau
 *   x || [].panjang                    barisnya ada yang terpakai malah objek row-nya
 * Bentuk benar: `(await cari.get(id) || {}).nama`, `(x || []).panjang`.
 */
function propertiDariCadanganKosong(teks) {
  const temuan = [];
  const re = /(?:\|\||\?\?)\s*(?:\{\s*\}|\[\s*\])\s*(?:\?\.|\.)\s*[A-Za-z_$]/g;
  let m;
  while ((m = re.exec(teks)) !== null) {
    temuan.push({ posisi: m.index, pesan: 'properti dibaca dari {} / [] cadangan tanpa kurung — seharusnya (x || {}).prop' });
  }
  return temuan;
}

/**
 * Pola 7: hasil panggilan db dipakai di dalam ekspresi yang lebih besar tanpa await.
 *   (t.run(x) || {}).changes   -> `.changes` dibaca dari Promise
 *   pakai(t.get(1))            -> yang diteruskan Promise, bukan barisnya
 *   t.get(1) ? a : b
 * Dibiarkan lolos: di-await, properti dibaca langsung (pola 1, termasuk `.then(...)`),
 * pernyataan terbuang & nilai yang disimpan (pola 4 & 5, `return t.run(1)`), for-of
 * (pola 4), dan pengumpulan lewat `Promise.all(...)`.
 */
function hasilDalamEkspresi(teks) {
  const temuan = [];
  const namaSiap = namaSiapDi(teks);
  const spanAll = spanPromiseAll(teks);
  for (const c of semuaPanggilan(teks)) {
    if (!panggilanDb(teks, c, namaSiap) || awaitDi(teks, c.awal).awaited) continue;
    const sesudah = teks.slice(c.tutup + 1);
    // Pernyataan terbuang (pola 4 & 5) dan properti dari promise (pola 1) bukan urusan pola ini.
    if (!sesudah.trim() || /^\s*(?:;|\.|\?\.)/.test(sesudah)) continue;
    if (spanAll.some(([buka, tutup]) => c.awal > buka && c.awal < tutup)) continue; // dikumpulkan Promise.all
    if (/for\s*\([^()]*\bof\s*$/.test(teks.slice(0, c.awal))) continue; // sudah dilaporkan pola 4
    temuan.push({ posisi: c.awal, pesan: `hasil .${c.nama}() dipakai di dalam ekspresi tanpa await` });
  }
  return temuan;
}

const POLA_DEKLARASI_ASYNC = [
  /async\s+function\s+([A-Za-z_$][\w$]*)/g,
  /async\s+([A-Za-z_$][\w$]*)\s*\(/g, // method singkat: `async gabungan(db, periode) {`
  /([A-Za-z_$][\w$]*)\s*=\s*async\b/g, // const f = async () => ...
];

function namaAsyncDi(teks) {
  const nama = new Set();
  const bertopeng = topeng(teks);
  for (const re of POLA_DEKLARASI_ASYNC) {
    let m;
    while ((m = re.exec(bertopeng)) !== null) nama.add(m[1]);
  }
  return nama;
}

/** Nama fungsi async seluruh repo (untuk panggilan lewat require) dan per berkas. */
function kumpulkanNamaAsync(daftar) {
  const semua = new Set();
  const perBerkas = new Map();
  for (const { relatif, teks } of daftar) {
    const nama = namaAsyncDi(teks);
    perBerkas.set(relatif, nama);
    for (const n of nama) semua.add(n);
  }
  return { semua, perBerkas };
}

function lokasiTemuan(teks, t) {
  let baris = 1;
  for (let i = 0; i < t.posisi; i++) if (teks[i] === '\n') baris++;
  const awal = teks.lastIndexOf('\n', t.posisi) + 1;
  const akhir = teks.indexOf('\n', t.posisi);
  return { baris, pesan: t.pesan, cuplikan: teks.slice(awal, akhir < 0 ? teks.length : akhir).trim().slice(0, 120) };
}

function periksaBerkas(teks, namaAsync = new Set(), namaLokal = namaAsync) {
  const bertopeng = topeng(teks);
  const temuan = [
    ...propertiDariPromise(bertopeng, namaAsync, namaLokal),
    ...mapAsyncTanpaPromiseAll(bertopeng),
    ...panggilanTerbuang(bertopeng),
    ...hasilDisimpanTanpaAwait(bertopeng),
    ...propertiDariCadanganKosong(bertopeng),
    ...hasilDalamEkspresi(bertopeng),
  ];
  return temuan.map((t) => lokasiTemuan(teks, t));
}

function daftarBerkas() {
  const hasil = [];
  const tambah = (folder) => {
    for (const nama of fs.readdirSync(path.join(AKAR, folder)).sort()) {
      if (!nama.endsWith('.js')) continue;
      const relatif = `${folder}/${nama}`;
      if (LEWATI.has(relatif)) continue;
      hasil.push(relatif);
    }
  };
  tambah('src');
  tambah('test');
  if (!LEWATI.has('server.js')) hasil.push('server.js');
  return hasil;
}

// --- Pemeriksaan diri: pemeriksa harus menangkap pola salah dan meloloskan yang benar.
const BENAR = [
  '(await db.prepare(sql).run(a)).lastInsertRowid',
  '((await (db.prepare(sql).run(a)))).changes',
  'const r = await db.prepare(sql).run(a); r.lastInsertRowid',
  'await (db.prepare(sql)).run(a)', // await mengikat seluruh (X).run(a)
  '(await f(x)).prop',
  'const t = db.prepare(q); (await t.all(1)).length',
  'await f(x)',
  'await db.query(sql, args)',
  'await (await db.prepare(sql).get(a)).nama',
  'Promise.all(rows.map(async (r) => await ambil(r)))',
  'const baris = rows.map(async (r) => await ambil(r)); return await Promise.all(baris);',
  'const peta = new Map(); peta.get(kunci) || [];',
];

const SALAH = [
  'db.prepare(sql).run(a).lastInsertRowid',
  'Number(db.prepare(sql).run(a).lastInsertRowid)',
  'db.query(sql).rows[0]',
  'const t = db.prepare(q); t.all(1).rows[0]',
  'const t = db.prepare(q); await t.get(1).nama',
  'await db.prepare(sql).run(a).lastInsertRowid', // `.lastInsertRowid` menempel ke promise
  'await f(x).prop',
  'await lap.laporan(db, j, o).saring',
  'return rows.map(async (r) => await ambil(r))',
  'return Promise.resolve(rows.map(async (r) => await ambil(r)))',
];

const CONTOH_ASYNC = new Set(['ikhtisar', 'minta']);

const BENAR_ASYNC = [
  '(await ikhtisar(db)).saldo.map((s) => s.jumlah)',
  "await minta('x', req)",
  'await ikhtisar(db)',
];

const SALAH_ASYNC = [
  'ikhtisar(db).saldo.map((s) => s.jumlah)',
  "require('./layanan-antar').ikhtisar(db).saldo",
  'const x = ikhtisar(db).saldo',
];

const BENAR_BUANG = [
  'const t = db.prepare(q); await t.run(1);',
  'const t = db.prepare(q); const r = await t.run(1); r.lastInsertRowid',
  'const t = db.prepare(q); return t.run(1)',
  'await db.prepare(q).run(1);',
  'const t = db.prepare(q); await Promise.all(rows.map((x) => t.run(x)));',
  'const t = db.prepare(q); const r = t.run(1); await r;',
];

const SALAH_BUANG = [
  'const t = db.prepare(q); t.run(1);',
  'db.prepare(q).run(1);',
  'const t = db.prepare(q); for (const x of daftar) t.run(x);',
  'const t = db.prepare(q); { t.run(1) }',
  'const t = db.prepare(q); if (siap) t.run(1);',
  'const t = db.prepare(q); for (const r of t.all()) { pakai(r); }',
];

// Pola 5: hasil panggilan db yang disimpan ke variabel tanpa await.
const BENAR_SIMPAN = [
  'const t = db.prepare(q); const r = await t.run(1); r.lastInsertRowid',
  'const t = db.prepare(q); const r = t.run(1); await r;',
  'const t = db.prepare(q); const r = t.run(1); return r;',
  'const t = db.prepare(q); const p = t.run(1).then(selesai);',
  'const t = db.prepare(q); const siap = (x) => t.run(x);',
  'const peta = new Map(); const x = peta.get(kunci) || [];',
  'const r = await db.prepare(q).run(1); r.changes',
];

const SALAH_SIMPAN = [
  'const tambah = db.prepare(q); const r = tambah.run(1); Number(r.lastInsertRowid)',
  'const cari = db.prepare(q); let lama = cari.get(1); if (lama) pakai(lama);',
  'const cari = db.prepare(q); const dulu = ada ? cari.get(1) : null; pakai(dulu);',
  'const rows = db.prepare(q).all(1); rows.map((r) => r.id);',
  'const t = db.prepare(q); const r = (ada ? t.run(1) : null); pakai(r);',
  // `return r` di fungsi lain tidak boleh meloloskan ini.
  'const t = db.prepare(q); const a = async () => { const r = t.run(1); pakai(r); }; const b = () => r.changes > 0;',
];

test('pemeriksa menangkap hasil db yang disimpan ke variabel tanpa await', () => {
  for (const kode of BENAR_SIMPAN) {
    assert.deepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya lolos: ${kode}`);
  }
  for (const kode of SALAH_SIMPAN) {
    assert.notDeepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya ditangkap: ${kode}`);
  }
});

// Pola 6: `|| {}` kehilangan kurung sehingga properti dibaca dari literal kosong.
const BENAR_KURUNG = [
  "const nama = (await cari.get(id) || {}).nama || '';",
  'const nomor = po_id ? (await db.prepare(q).get(po_id) || {}).nomor : null;',
  'const pengembang = !!(await cari.get(id) || {}).pengembang;',
  'const jumlah = (o.anak || []).length;',
  'const d = peta.get(kunci) || {}; d.nama;',
  'const kosong = {}; kosong.nama = 1;',
  'const a = [[], {}].length;',
];

const SALAH_KURUNG = [
  "const nama = (await cari.get(id) || {}.nama || '');",
  'const nomor = po_id ? await db.prepare(q).get(po_id) || {}.nomor : null;',
  'const pengembang = !!(await cari.get(id) || {}.pengembang);',
  'const jumlah = (o.anak || [].panjang).length;',
  'const x = o.anak ?? {}.nama;',
];

test('pemeriksa menangkap properti yang dibaca dari {} / [] cadangan', () => {
  for (const kode of BENAR_KURUNG) {
    assert.deepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya lolos: ${kode}`);
  }
  for (const kode of SALAH_KURUNG) {
    assert.notDeepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya ditangkap: ${kode}`);
  }
});

// Pola 7: promise ikut masuk ke ekspresi yang lebih besar tanpa await.
const BENAR_EKSPRESI = [
  "const t = db.prepare(q); const c = (await t.run(x) || {}).changes || 0;",
  'const t = db.prepare(q); const o = { a: await t.run(1) };',
  'const t = db.prepare(q); const c = (await t.run(x)).changes;',
  'const n = (await db.prepare(q).get(id) || {}).nama;',
  'const t = db.prepare(q); await Promise.all(rows.map((x) => t.run(x)));',
  'const t = db.prepare(q); await Promise.all([t.run(1), t.run(2)]);',
  'const t = db.prepare(q); return t.run(1);',
  'const t = db.prepare(q); const r = t.run(1); await r;',
  'const t = db.prepare(q); t.run(1).then(siap);',
  'const t = db.prepare(q); const x = pakai(await t.get(1));',
  'const t = db.prepare(q); for (const r of await t.all(1)) pakai(r);',
];

const SALAH_EKSPRESI = [
  'const t = db.prepare(q); const c = (t.run(x) || {}).changes;',
  'const t = db.prepare(q); if (t.get(1) || {}) pakai();',
  'const t = db.prepare(q); const n = pakai(t.get(1));',
  'const t = db.prepare(q); const a = [t.all(1)];',
  'const t = db.prepare(q); const a = [t.all(1), []];', // elemen array sebelum koma
  'const t = db.prepare(q); const o = { a: t.run(1) };', // nilai properti objek
  'const t = db.prepare(q); const c = (t.run(x)).changes;', // kurung berlebih sebelum properti
  'const t = db.prepare(q); const v = t.get(1) ? 1 : 2;',
  "const t = db.prepare(q); const s = (t.run(1) && 'ok') || 'no';",
  'const t = db.prepare(q); pakai(t.run(1));',
];

test('pemeriksa menangkap hasil db yang dipakai di dalam ekspresi tanpa await', () => {
  for (const kode of BENAR_EKSPRESI) {
    assert.deepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya lolos: ${kode}`);
  }
  for (const kode of SALAH_EKSPRESI) {
    assert.notDeepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya ditangkap: ${kode}`);
  }
});

test('pemeriksa menangkap pola salah dan meloloskan pola benar', () => {
  for (const kode of BENAR) {
    assert.deepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya lolos: ${kode}`);
  }
  for (const kode of SALAH) {
    assert.notDeepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya ditangkap: ${kode}`);
  }
});

test('pemeriksa menangkap sifat async dari fungsi layanan', () => {
  for (const kode of BENAR_ASYNC) {
    assert.deepStrictEqual(periksaBerkas(kode, CONTOH_ASYNC).map((t) => t.pesan), [], `seharusnya lolos: ${kode}`);
  }
  for (const kode of SALAH_ASYNC) {
    assert.notDeepStrictEqual(periksaBerkas(kode, CONTOH_ASYNC).map((t) => t.pesan), [], `seharusnya ditangkap: ${kode}`);
  }
  // Nama yang sama pada objek lain (mis. res.status) bukan fungsi layanan kita.
  for (const kode of ['res.status(403).json({})', 'bagi.ambil(db, x).slice()', 'await res.status(200).json({})']) {
    assert.deepStrictEqual(periksaBerkas(kode, CONTOH_ASYNC).map((t) => t.pesan), [], `seharusnya lolos: ${kode}`);
  }
});

test('pemeriksa menangkap panggilan db yang hasilnya dibuang', () => {
  for (const kode of BENAR_BUANG) {
    assert.deepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya lolos: ${kode}`);
  }
  for (const kode of SALAH_BUANG) {
    assert.notDeepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), [], `seharusnya ditangkap: ${kode}`);
  }
});

test('komentar, string, dan regex tidak menimbulkan temuan palsu', () => {
  const kode = [
    '// db.prepare(sql).run(a).lastInsertRowid',
    "const x = 'db.prepare(sql).run(a).lastInsertRowid';",
    'const r = /db\\.prepare\\(sql\\)\\.run/;',
    '/* await f(x).prop */',
    '// const t = db.prepare(q); t.run(1);',
  ].join('\n');
  assert.deepStrictEqual(periksaBerkas(kode).map((t) => t.pesan), []);
});

test('seluruh src/, test/, dan server.js bebas dari pemakaian hasil async tanpa await', () => {
  const berkas = daftarBerkas();
  const isi = berkas.map((relatif) => ({ relatif, teks: fs.readFileSync(path.join(AKAR, relatif), 'utf8') }));
  const { semua, perBerkas } = kumpulkanNamaAsync(isi);
  const temuan = [];
  for (const { relatif, teks } of isi) {
    for (const t of periksaBerkas(teks, semua, perBerkas.get(relatif))) temuan.push(`${relatif}:${t.baris} — ${t.pesan}\n    ${t.cuplikan}`);
  }
  assert.deepStrictEqual(temuan, [], `Hasil panggilan async dipakai tanpa await:\n${temuan.join('\n')}`);
});
