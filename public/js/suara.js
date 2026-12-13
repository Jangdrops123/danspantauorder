// Suara pembaca: setelah scan, komputer menyebutkan barangnya supaya karyawan
// tidak perlu melihat layar. Memakai suara bawaan browser (tanpa internet / biaya).
const KUNCI_SUARA = 'dpo_suara';
const MODE_SUARA = {
  otomatis: 'Otomatis (yang paling lengkap)',
  variasi: 'Baca variasi (tulisan biru)',
  sku: 'Baca SKU',
  mati: 'Mati',
};

function modeSuara() {
  try {
    const m = localStorage.getItem(KUNCI_SUARA);
    return MODE_SUARA[m] ? m : 'otomatis';
  } catch (e) { return 'otomatis'; }
}

const ANGKA_UCAP = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh'];

/** Kalimat yang diucapkan untuk daftar barang satu pesanan. */
function teksBarang(items, mode = modeSuara()) {
  if (mode === 'mati' || !items || !items.length) return '';
  const bagian = items.map((it) => {
    const variasi = String(it.variasi || '').trim();
    const sku = String(it.sku || '').trim();
    let teks;
    if (mode === 'variasi') teks = variasi || sku;
    else if (mode === 'sku') teks = sku || variasi;
    // Otomatis: Shopee menulis variasi tanpa nama model ("Cream + Hitam,40"), TikTok
    // menulisnya lengkap. Yang lebih panjang hampir selalu yang menyebut nama modelnya.
    else teks = variasi.length >= sku.length ? variasi : sku;
    if (!teks) teks = String(it.nama_produk || '').slice(0, 60);
    // Tanda baca dibuat enak didengar: "+" jadi "dan", koma diberi jeda.
    teks = teks.replace(/\s*\+\s*/g, ' dan ').replace(/\s*,\s*/g, ', ').replace(/[_/|]+/g, ' ');
    if (it.jumlah > 1) teks += `. ${ANGKA_UCAP[it.jumlah] || it.jumlah} buah`;
    return teks;
  });
  const awal = items.length > 1 ? `${ANGKA_UCAP[items.length] || items.length} macam barang. ` : '';
  return awal + bagian.join('. Lalu, ');
}

let daftarSuara = [];
function muatSuara() {
  try { daftarSuara = window.speechSynthesis.getVoices(); } catch (e) { /* browser tanpa suara */ }
}
if ('speechSynthesis' in window) {
  muatSuara();
  window.speechSynthesis.onvoiceschanged = muatSuara;
}

/** Ucapkan kalimat. Ucapan sebelumnya dihentikan supaya scan cepat tidak menumpuk. */
function ucapkan(teks) {
  if (!teks || modeSuara() === 'mati' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(teks);
    u.lang = 'id-ID';
    const suaraIndo = daftarSuara.find((s) => /^id/i.test(s.lang));
    if (suaraIndo) u.voice = suaraIndo;
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
    return true;
  } catch (e) { return false; }
}

/** Baris kecil "Suara: [pilihan] [Tes]" di bawah kotak scan. */
function pasangPilihanSuara(wadah) {
  const ada = 'speechSynthesis' in window;
  wadah.innerHTML = `<div class="baris kecil-teks" style="margin-top:8px">
    <span>Suara pembaca:</span>
    <select id="pilih-suara" style="flex:0 0 250px;padding:5px 8px" ${ada ? '' : 'disabled'}>
      ${Object.entries(MODE_SUARA).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}
    </select>
    <button type="button" class="tombol kecil" id="tes-suara" ${ada ? '' : 'disabled'}>Tes suara</button>
    <span class="redup">${ada ? '' : 'Browser ini tidak punya suara pembaca.'}</span>
  </div>`;
  const pilih = wadah.querySelector('#pilih-suara');
  pilih.value = modeSuara();
  pilih.addEventListener('change', () => {
    try { localStorage.setItem(KUNCI_SUARA, pilih.value); } catch (e) { /* tidak tersimpan pun tidak apa-apa */ }
  });
  wadah.querySelector('#tes-suara').addEventListener('click', () => {
    if (modeSuara() === 'mati') return beritahu('Suara sedang dimatikan. Ubah pilihannya dulu.');
    ucapkan('Aulet Cream dan Bellina Hitam, 39, 38');
  });
}
