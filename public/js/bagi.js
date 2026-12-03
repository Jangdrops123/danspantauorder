// Pilihan "untuk perusahaan mana" di formulir keuangan: satu perusahaan, pembagian tersimpan, atau persentase sendiri.
// Kalau akun ini hanya boleh memakai satu perusahaan, pilihannya tidak ditampilkan (server memakai perusahaannya).
let DATA_BAGI = { aktif: 0, perusahaan: [], pola: [] };

/** Muat perusahaan dan pembagian tersimpan yang boleh dipakai akun ini. Dipanggil saat halaman keuangan dibuka. */
async function muatBagi() {
  try { DATA_BAGI = await api('/bagi'); } catch (e) { /* abaikan: formulir tetap bisa dipakai tanpa pilihan */ }
  return DATA_BAGI;
}
const banyakPerusahaan = () => DATA_BAGI.perusahaan.length > 1;

/**
 * Bidang pilihan perusahaan. `awal` = pembagian yang sudah tersimpan ([{ perusahaan_id, persen }]);
 * `kosong` = tulisan untuk pilihan "ikut bawaan" (kalau diisi, boleh tidak memilih).
 */
function htmlBagi(id, { label = 'Untuk perusahaan', awal = null, kosong = '' } = {}) {
  if (!banyakPerusahaan()) return '';
  let pilih = kosong ? '' : String(DATA_BAGI.aktif || '');
  const persen = {};
  if (awal && awal.length === 1) pilih = String(awal[0].perusahaan_id);
  else if (awal && awal.length > 1) { pilih = 'bagi'; for (const b of awal) persen[b.perusahaan_id] = b.persen; }
  return `<div id="${id}">
    <label>${label}<select data-bagi-pilih>
      ${kosong ? `<option value="">${esc(kosong)}</option>` : (pilih ? '' : '<option value="">— pilih perusahaan —</option>')}
      ${DATA_BAGI.perusahaan.map((x) => `<option value="${x.id}" ${pilih === String(x.id) ? 'selected' : ''}>${esc(x.nama)}</option>`).join('')}
      ${DATA_BAGI.pola.map((x) => `<option value="pola-${x.id}">Dibagi: ${esc(x.nama)} (${esc(x.tulisan)})</option>`).join('')}
      <option value="bagi" ${pilih === 'bagi' ? 'selected' : ''}>Dibagi persentase (isi sendiri)…</option>
    </select></label>
    <div class="baris" data-bagi-persen ${pilih === 'bagi' ? '' : 'hidden'}>
      ${DATA_BAGI.perusahaan.map((x) => `<label>${esc(x.nama)} (%)<input type="number" min="0" max="100" step="0.01" data-bagi-p="${x.id}" value="${persen[x.id] ?? ''}"></label>`).join('')}
    </div>
  </div>`;
}

/** Pasang perilaku bidang (menampilkan kotak persentase saat "isi sendiri" dipilih). Panggil sesudah formulir tampil. */
function pasangBagi(id) {
  const w = document.getElementById(id);
  if (!w) return;
  const pilih = w.querySelector('[data-bagi-pilih]');
  pilih.addEventListener('change', () => { w.querySelector('[data-bagi-persen]').hidden = pilih.value !== 'bagi'; });
}

/** Isi bidang untuk dikirim ke server: kosong (ikut bawaan), nomor perusahaan, atau daftar persentase. */
function nilaiBagi(id) {
  const w = document.getElementById(id);
  if (!w) return undefined;
  const v = w.querySelector('[data-bagi-pilih]').value;
  if (!v) return undefined;
  if (v === 'bagi') return [...w.querySelectorAll('[data-bagi-p]')].map((i) => ({ perusahaan_id: Number(i.dataset.bagiP), persen: Number(i.value) || 0 })).filter((x) => x.persen > 0);
  if (v.startsWith('pola-')) return DATA_BAGI.pola.find((x) => `pola-${x.id}` === v).bagi.map((b) => ({ perusahaan_id: b.perusahaan_id, persen: b.persen }));
  return Number(v);
}

/** Pilihan SATU perusahaan (tanpa pembagian), hanya muncul di tampilan "Semua perusahaan". */
function htmlSatuPerusahaan(nama = 'perusahaan_id', label = 'Untuk perusahaan') {
  if (!banyakPerusahaan() || DATA_BAGI.aktif) return '';
  return `<label>${label}<select name="${nama}" required><option value="">— pilih perusahaan —</option>${DATA_BAGI.perusahaan.map((x) => `<option value="${x.id}">${esc(x.nama)}</option>`).join('')}</select></label>`;
}

/** Tulisan kecil nama perusahaan di bawah satu baris tabel (hanya kalau perusahaannya lebih dari satu). */
const ketUntuk = (teks) => (teks ? `<br><span class="redup kecil-teks">untuk ${esc(teks)}</span>` : '');
