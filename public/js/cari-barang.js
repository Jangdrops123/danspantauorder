// Pencarian barang dengan keyboard untuk form isian barang (Pengajuan, PO, Retur, Barang Masuk, Transfer, Rijek).
// Aturannya sama dengan pencarian di Kasir: Enter menampilkan pilihan (5 terlihat, sisanya digulir), ↑/↓ pindah,
// Enter memilih, Esc menutup pilihan / mengosongkan kotak cari, tidak ketemu = bunyi tolak. Kode / barcode yang persis
// sama (hasil scan) langsung dipilih; barang yang sudah ada di daftar jumlahnya +1.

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

/** Teks baris pilihan seperti di Kasir: nama tebal, di bawahnya kode · barcode. */
function labelSaran(b) {
  const judul = b.nama && b.nama !== b.kode ? b.nama : b.kode;
  return { judul, bawah: [judul !== b.kode ? b.kode : '', b.barcode].filter(Boolean).join(' · ') };
}

/** Jumlah di isian +1 (barang yang sama di-scan / dipilih lagi); event input supaya total ikut dihitung. */
function tambahSatu(isian) {
  isian.value = String((Number(isian.value) || 0) + 1);
  isian.dispatchEvent(new Event('input', { bubbles: true }));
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
    kotak.innerHTML = saran.map((b, n) => { const l = labelSaran(b); return `<div class="baris-saran ${n === ke ? 'aktif' : ''}" data-saran="${n}" role="option" aria-selected="${n === ke}">
      <span><b>${esc(l.judul)}</b><br><span class="redup kecil-teks mono">${esc(l.bawah)}</span></span>
      ${b.stok !== undefined ? `<span class="kanan redup kecil-teks">stok ${esc(b.stok)}</span>` : ''}</div>`; }).join('');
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
    if (!saran.length && typeof bunyi === 'function') bunyi('tolak');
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
    } else if (e.key === 'Escape' && input.value) {
      e.preventDefault(); e.stopPropagation(); // seperti Kasir: Esc mengosongkan kotak cari
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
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
 * Qty-nya 1 (bila kosong), kursor kembali ke pencarian; barang yang sudah ada (menurut `kodeBaris(baris)`) tidak ditambah lagi, Qty-nya +1.
 * Tab dari pencarian -> Qty barang terakhir dipilih; Enter di isian tabel -> kembali ke pencarian.
 * Angka di isian tabel tidak berubah karena ↑/↓ atau roda mouse.
 * Tombol seperti Kasir (kotak cari kosong): ↑/↓ pilih baris, ketik angka = jumlah baris itu, Delete hapus baris,
 * F4 ke Harga, F2 ke kolom Pemasok form-nya, F8 = tombol utama form-nya setelah konfirmasi.
 */
function pasangCariKeTabel(input, badan, { barang, tambahBaris, kodeBaris }) {
  const form = input.closest('form');
  const pemasok = () => form && form.querySelector('[name=pemasok_id], [name=pemasok]');
  const simpan = () => form && form.querySelector('button.tombol.utama:not([type=button])'); // tombol simpan (submit), bukan tombol bantu seperti "Mulai scan"
  let terakhir = null;
  let pilih = null; // baris terpilih dengan ↑/↓
  let ketik = ''; // angka yang sedang diketik untuk baris terpilih
  const barisIsi = () => [...badan.children].filter((b) => (b.querySelector('[name=kode]') || {}).value);
  const tandai = (b) => {
    for (const x of badan.querySelectorAll('.isian-terpilih')) x.classList.remove('isian-terpilih');
    pilih = b; ketik = '';
    if (b) { b.classList.add('isian-terpilih'); b.scrollIntoView({ block: 'nearest' }); }
  };
  const angkaPertama = (baris) => baris.querySelector('input[type=number]:not([readonly])');
  const fokusAngka = (baris) => { const a = angkaPertama(baris); if (a) { a.focus(); a.select(); } };
  const cari = pasangCariBarang(input, {
    barang,
    pilih: (b) => {
      const ada = [...badan.children].find((baris) => rapiCari(kodeBaris(baris)) === rapiCari(b.kode));
      input.value = '';
      terakhir = ada || tambahBaris(b);
      const a = terakhir && angkaPertama(terakhir);
      if (a && (ada || !a.value)) tambahSatu(a); // seperti Kasir: baru = 1, dipilih / di-scan lagi = +1
      tandai(null);
      input.focus();
    },
  });
  input.addEventListener('input', () => tandai(null));
  input.addEventListener('keydown', (e) => {
    if (cari.terbuka() || input.value) return;
    const daftar = barisIsi();
    if (pilih && !badan.contains(pilih)) tandai(null);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!daftar.length) return;
      e.preventDefault();
      const n = daftar.indexOf(pilih);
      tandai(daftar[n < 0 ? (e.key === 'ArrowDown' ? 0 : daftar.length - 1) : (n + (e.key === 'ArrowDown' ? 1 : -1) + daftar.length) % daftar.length]);
    } else if (e.key === 'Escape' && pilih) {
      tandai(null);
    } else if (pilih && /^[0-9]$/.test(e.key)) {
      const a = angkaPertama(pilih);
      if (!a) return;
      e.preventDefault();
      ketik = `${ketik}${e.key}`.replace(/^0+/, '').slice(0, 6);
      a.value = ketik || '';
      a.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (pilih && e.key === 'Backspace' && ketik) {
      e.preventDefault();
      ketik = ketik.slice(0, -1);
      const a = angkaPertama(pilih);
      a.value = ketik; a.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (pilih && e.key === 'Delete') {
      e.preventDefault();
      const n = daftar.indexOf(pilih);
      const tombol = pilih.querySelector('[data-buang]');
      if (tombol) tombol.click(); // hapus dengan cara form itu sendiri (ikut hitung ulang)
      const sisa = barisIsi();
      tandai(sisa.length ? sisa[Math.min(n, sisa.length - 1)] : null);
    }
  });
  // F4 / F2 / F8 berlaku di seluruh halaman selama form ini tampil (bukan saat dialog lain terbuka).
  const tombolFungsi = async (e) => {
    if (!document.body.contains(input)) { document.removeEventListener('keydown', tombolFungsi); return; }
    const dialog = document.querySelector('dialog[open]');
    if (dialog && !dialog.contains(input)) return;
    if (e.key === 'F4') {
      const b = pilih && badan.contains(pilih) ? pilih : barisIsi().pop();
      const h = b && b.querySelector('[name=harga]:not([readonly])');
      if (h) { e.preventDefault(); h.focus(); h.select(); }
    } else if (e.key === 'F2') {
      const el = pemasok();
      if (el && !el.disabled) { e.preventDefault(); el.focus(); }
    } else if (e.key === 'F8') {
      const t = simpan();
      if (!t || t.disabled) return;
      e.preventDefault();
      if (await tanya(`${t.textContent.trim()}?`)) t.click();
    }
  };
  document.addEventListener('keydown', tombolFungsi);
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
