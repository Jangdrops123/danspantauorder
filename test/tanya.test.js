// Pop-up pengganti confirm / alert / prompt: Enter, Esc, Batal, isian, teks apa adanya, antrean.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function siapkan() {
  const el = (id) => ({ id, textContent: '', value: '', hidden: false, type: 'text', disabled: false, kelas: {}, fokus: 0,
    classList: { toggle(k, v) { this.kelas[k] = v; } }, focus() { this.fokus++; } });
  const e = {};
  for (const id of ['judul-tanya', 'pesan-tanya', 'isian-tanya', 'batal-tanya', 'ya-tanya', 'form-tanya']) e[id] = el(id);
  e['ya-tanya'].classList.kelas = e['ya-tanya'].kelas;
  e['dialog-tanya'] = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
  const sebelum = { focus() { this.n = (this.n || 0) + 1; } };
  const ctx = { document: { getElementById: (id) => e[id], activeElement: sebelum }, setTimeout, Promise };
  vm.runInNewContext(fs.readFileSync('public/js/tanya.js', 'utf8'), ctx);
  const tunggu = () => new Promise((r) => setTimeout(r, 0));
  const kirim = () => e['form-tanya'].onsubmit({ preventDefault() {} });
  const esc = () => e['dialog-tanya'].oncancel({ preventDefault() {}, stopPropagation() {} });
  return { ctx, e, sebelum, tunggu, kirim, esc };
}

test('tanya: Enter (submit) → true, Esc → false, Batal → false', async () => {
  const { ctx, e, tunggu, kirim, esc } = siapkan();
  let p = ctx.tanya('Lanjut?'); await tunggu();
  assert.strictEqual(e['dialog-tanya'].open, true);
  kirim(); assert.strictEqual(await p, true); assert.strictEqual(e['dialog-tanya'].open, false);
  p = ctx.tanya('Lanjut?'); await tunggu(); esc(); assert.strictEqual(await p, false);
  p = ctx.tanya('Lanjut?'); await tunggu(); e['batal-tanya'].onclick(); assert.strictEqual(await p, false);
});

test('tanya: bawaan judul/label; bahaya memberi kelas merah dan label sendiri', async () => {
  const { ctx, e, tunggu, kirim } = siapkan();
  let p = ctx.tanya('x'); await tunggu();
  assert.strictEqual(e['judul-tanya'].textContent, 'Konfirmasi');
  assert.strictEqual(e['ya-tanya'].textContent, 'Ya, lanjutkan');
  assert.ok(!e['ya-tanya'].kelas.merah);
  assert.strictEqual(e['isian-tanya'].hidden, true);
  kirim(); await p;
  p = ctx.tanya('Hapus barang?', { judul: 'Konfirmasi hapus', ya: 'Hapus', bahaya: true }); await tunggu();
  assert.strictEqual(e['ya-tanya'].textContent, 'Hapus');
  assert.strictEqual(e['ya-tanya'].kelas.merah, true);
  kirim(); await p;
});

test('minta: mengembalikan isian, null bila batal, jenis password dipakai', async () => {
  const { ctx, e, tunggu, kirim, esc } = siapkan();
  let p = ctx.minta('Nama toko:', { nilai: 'Lama' }); await tunggu();
  assert.strictEqual(e['isian-tanya'].hidden, false);
  assert.strictEqual(e['isian-tanya'].value, 'Lama');
  assert.ok(e['isian-tanya'].fokus > 0);
  e['isian-tanya'].value = 'Baru'; kirim();
  assert.strictEqual(await p, 'Baru');
  p = ctx.minta('Alasan:'); await tunggu(); esc(); assert.strictEqual(await p, null);
  p = ctx.minta('Sandi baru:', { jenis: 'password' }); await tunggu();
  assert.strictEqual(e['isian-tanya'].type, 'password');
  e['isian-tanya'].value = 'rahasia123'; kirim(); assert.strictEqual(await p, 'rahasia123');
  p = ctx.minta('Lagi:'); await tunggu();
  assert.strictEqual(e['isian-tanya'].type, 'text');
  esc(); await p;
});

test('minta wajib: tombol ya nonaktif saat isian kosong', async () => {
  const { ctx, e, tunggu, kirim } = siapkan();
  const p = ctx.minta('Alasan batal:', { wajib: true }); await tunggu();
  assert.strictEqual(e['ya-tanya'].disabled, true);
  e['isian-tanya'].value = '  '; e['isian-tanya'].oninput();
  assert.strictEqual(e['ya-tanya'].disabled, true);
  e['isian-tanya'].value = 'Pemasok tutup'; e['isian-tanya'].oninput();
  assert.strictEqual(e['ya-tanya'].disabled, false);
  kirim(); assert.strictEqual(await p, 'Pemasok tutup');
});

test('beritahu: tanpa tombol Batal, selesai setelah OK', async () => {
  const { ctx, e, tunggu, kirim } = siapkan();
  const p = ctx.beritahu('Tersimpan.'); await tunggu();
  assert.strictEqual(e['batal-tanya'].hidden, true);
  assert.strictEqual(e['judul-tanya'].textContent, 'Perhatian');
  assert.strictEqual(e['ya-tanya'].textContent, 'OK');
  kirim(); assert.strictEqual(await p, undefined);
});

test('pesan dipasang sebagai teks apa adanya', async () => {
  const { ctx, e, tunggu, kirim } = siapkan();
  const p = ctx.tanya('<b>x</b> & y'); await tunggu();
  assert.strictEqual(e['pesan-tanya'].textContent, '<b>x</b> & y');
  assert.strictEqual(e['pesan-tanya'].innerHTML, undefined);
  kirim(); await p;
});

test('dua panggilan beruntun antre; fokus kembali ke elemen sebelumnya', async () => {
  const { ctx, e, sebelum, tunggu, kirim, esc } = siapkan();
  const a = ctx.tanya('1'); const b = ctx.tanya('2'); await tunggu();
  assert.strictEqual(e['pesan-tanya'].textContent, '1');
  kirim(); assert.strictEqual(await a, true); await tunggu();
  assert.strictEqual(e['pesan-tanya'].textContent, '2');
  esc(); assert.strictEqual(await b, false);
  assert.ok(sebelum.n >= 2);
});
