// Pencarian barang dengan keyboard untuk form isian barang (Pengajuan, PO, Retur, Barang Masuk, Transfer, Rijek).
// Cara kerjanya meniru pencarian di Kasir: Enter menampilkan pilihan, ↑/↓ pindah, Enter memilih, Esc menutup.
// Kode / barcode yang persis sama (hasil scan) langsung dipilih tanpa pop-up.

const rapiCari = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Barang yang cocok dengan teks: `persis` (kode / barcode sama persis) dan `saran` (semua kata ada di kode, Kode Item, barcode). */
function saringBarang(daftar, teks) {
  const k = rapiCari(teks);
  if (!k) return { persis: null, saran: [] };
  const persis = daftar.find((b) => b.barcode && rapiCari(b.barcode) === k) || daftar.find((b) => rapiCari(b.kode) === k) || null;
  const kata = k.split(' ');
  const saran = daftar.filter((b) => { const h = `${rapiCari(b.kode)} ${rapiCari(b.nama)} ${rapiCari(b.barcode)}`; return kata.every((x) => h.includes(x)); }).slice(0, 50);
  return { persis, saran };
}

/**
 * Pasang pop-up pencarian di satu input. `barang()` = daftar barang terbaru [{ kode, nama?, barcode?, stok? }],
 * `pilih(b)` dipanggil saat barang dipilih. Mengembalikan { tutup(), terbuka() }.
 */
function pasangCariBarang(input, { barang, pilih, kosong = 'Barang tidak ditemukan.' }) {
  if (getComputedStyle(input.parentElement).position === 'static') input.parentElement.style.position = 'relative';
  input.setAttribute('autocomplete', 'off');
  const kotak = document.createElement('div');
  kotak.className = 'kasir-saran saran-barang';
  kotak.hidden = true;
  kotak.setAttribute('role', 'listbox');
  const pesan = document.createElement('p');
  pesan.className = 'galat kecil-teks';
  pesan.hidden = true;
  input.after(kotak, pesan);
  let saran = [];
  let ke = 0;

  const tutup = () => { saran = []; kotak.hidden = true; kotak.innerHTML = ''; };
  const gambar = () => {
    kotak.hidden = !saran.length;
    kotak.innerHTML = saran.map((b, n) => `<div class="baris-saran ${n === ke ? 'aktif' : ''}" data-saran="${n}" role="option" aria-selected="${n === ke}">
      <span><b>${esc(b.kode)}</b><br><span class="redup kecil-teks mono">${[b.nama && b.nama !== b.kode ? b.nama : '', b.barcode].filter(Boolean).map(esc).join(' · ')}</span></span>
      ${b.stok !== undefined ? `<span class="kanan redup kecil-teks">stok ${esc(b.stok)}</span>` : ''}</div>`).join('');
    const aktif = kotak.querySelector('.aktif');
    if (aktif) aktif.scrollIntoView({ block: 'nearest' });
  };
  const ambil = (b) => { tutup(); pesan.hidden = true; pilih(b); };
  const cari = () => {
    const h = saringBarang(barang() || [], input.value);
    if (h.persis) { ambil(h.persis); return; }
    saran = h.saran; ke = 0;
    pesan.textContent = kosong;
    pesan.hidden = saran.length > 0;
    gambar();
  };

  input.addEventListener('keydown', (e) => {
    const buka = saran.length > 0;
    if (e.key === 'Enter') {
      e.preventDefault(); // jangan mengirim form
      if (buka) ambil(saran[ke]); else if (input.value.trim()) cari();
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && buka) {
      e.preventDefault();
      ke = (ke + (e.key === 'ArrowDown' ? 1 : -1) + saran.length) % saran.length;
      gambar();
    } else if (e.key === 'Escape' && buka) {
      e.preventDefault(); e.stopPropagation(); // tutup pop-up saja, bukan dialognya
      tutup();
    }
  });
  input.addEventListener('input', () => { tutup(); pesan.hidden = true; });
  input.addEventListener('blur', () => setTimeout(tutup, 150));
  kotak.addEventListener('mousedown', (e) => e.preventDefault()); // input tetap fokus saat baris diklik
  kotak.addEventListener('click', (e) => { const r = e.target.closest('[data-saran]'); if (r) ambil(saran[Number(r.dataset.saran)]); });
  return { tutup, terbuka: () => saran.length > 0 };
}

/**
 * Pencarian untuk tabel isian barang. Barang baru ditambah lewat `tambahBaris(b)` (mengembalikan elemen barisnya),
 * kursor kembali ke pencarian; barang yang sudah ada (menurut `kodeBaris(baris)`) tidak ditambah lagi, kursor ke Qty-nya.
 * Tab dari pencarian -> Qty barang terakhir dipilih; Enter di isian tabel -> kembali ke pencarian.
 * Angka di isian tabel tidak berubah karena ↑/↓ atau roda mouse.
 */
function pasangCariKeTabel(input, badan, { barang, tambahBaris, kodeBaris }) {
  let terakhir = null;
  const angkaPertama = (baris) => baris.querySelector('input[type=number]:not([readonly])');
  const fokusAngka = (baris) => { const a = angkaPertama(baris); if (a) { a.focus(); a.select(); } };
  const cari = pasangCariBarang(input, {
    barang,
    pilih: (b) => {
      const ada = [...badan.children].find((baris) => rapiCari(kodeBaris(baris)) === rapiCari(b.kode));
      input.value = '';
      if (ada) { terakhir = ada; fokusAngka(ada); return; }
      terakhir = tambahBaris(b);
      input.focus();
    },
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey || cari.terbuka() || !terakhir || !badan.contains(terakhir) || !angkaPertama(terakhir)) return;
    e.preventDefault();
    fokusAngka(terakhir);
  });
  badan.addEventListener('keydown', (e) => {
    if (!e.target.matches('input')) return;
    if (e.key === 'Enter') { e.preventDefault(); input.focus(); return; }
    if (e.target.type === 'number' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) e.preventDefault();
  });
  badan.addEventListener('wheel', (e) => { if (e.target.matches('input[type=number]') && document.activeElement === e.target) e.preventDefault(); }, { passive: false });
  return cari;
}
