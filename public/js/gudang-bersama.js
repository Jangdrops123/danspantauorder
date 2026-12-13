// Alat bersama halaman Gudang (Lokasi & Rak, Barang Masuk, Stok Opname, Barang Rijek).

/**
 * Saringan rentang tanggal untuk daftar transaksi. Mengisi `wadah` dengan dua kotak tanggal; tiap perubahan
 * disimpan ke `st.dari` / `st.sampai` lalu `muat()` dipanggil. Kosong = tidak disaring.
 */
function pasangSaringTanggal(wadah, st, muat) {
  if (!wadah) return;
  wadah.className = 'saring-tanggal';
  wadah.innerHTML = `<label>Dari<input type="date" data-tgl="dari" value="${esc(st.dari || '')}"></label>
    <label>Sampai<input type="date" data-tgl="sampai" value="${esc(st.sampai || '')}"></label>
    <button type="button" class="tombol kecil" data-tgl-hapus ${st.dari || st.sampai ? '' : 'hidden'}>Semua tanggal</button>`;
  const hapus = wadah.querySelector('[data-tgl-hapus]');
  for (const k of wadah.querySelectorAll('[data-tgl]')) {
    k.addEventListener('change', () => { st[k.dataset.tgl] = k.value; hapus.hidden = !(st.dari || st.sampai); muat(); });
  }
  hapus.onclick = () => { st.dari = ''; st.sampai = ''; for (const k of wadah.querySelectorAll('[data-tgl]')) k.value = ''; hapus.hidden = true; muat(); };
}

/**
 * Kepala dokumen cetak: nama, alamat, telepon, NPWP, dan logo perusahaan pemilik dokumennya (`idPerusahaan`);
 * kalau tidak disebut, perusahaan yang sedang dibuka. Kalau tidak bisa ditentukan, nama usaha di aplikasi.
 */
function kepalaCetak(idPerusahaan) {
  const p = typeof profilPerusahaan === 'function' ? profilPerusahaan(idPerusahaan) : null;
  const usaha = (document.querySelector('[data-nama-usaha]') || {}).textContent || '';
  if (!p) return { nama: usaha, rincian: '', logo: '' };
  return {
    nama: p.nama,
    rincian: [p.alamat, p.telepon ? `Telp ${p.telepon}` : '', p.email, p.npwp ? `NPWP ${p.npwp}` : ''].filter(Boolean).join(' · '),
    logo: p.logo ? `${location.origin}/api/perusahaan/${p.id}/logo?v=${encodeURIComponent(p.logo)}` : '',
  };
}

/**
 * HTML lengkap satu dokumen cetak (kop perusahaan + isi). Dipakai jendela cetak dan gambar PNG, supaya isinya sama persis.
 * `isiHtml` harus sudah di-esc() oleh pemanggil. `logo` = pengganti alamat logo (data URL untuk gambar).
 */
function htmlDokumen(judul, isiHtml, idPerusahaan, { logo } = {}) {
  const kop = kepalaCetak(idPerusahaan);
  const gambarLogo = logo === undefined ? kop.logo : logo;
  isiHtml = String(isiHtml).replace(/<a class="tautan-foto"[^>]*>[ \t\r\n]*<img[^>]*>[ \t\r\n]*<\/a>/g, '');
  const usaha = (document.querySelector('[data-nama-usaha]') || {}).textContent || '';
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(judul)}</title><style>
    body { font: 13px/1.45 Arial, sans-serif; color: #111; margin: 24px; background: #fff; }
    h1 { font-size: 18px; margin: 0 0 2px; } .usaha { font-size: 15px; font-weight: 700; }
    .atas { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111; padding-bottom: 8px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #999; padding: 5px 7px; text-align: left; vertical-align: top; }
    th { background: #eee; } .kanan { text-align: right; } .kosong { width: 90px; }
    dl { display: grid; grid-template-columns: 130px 1fr; gap: 2px 10px; margin: 0; } dt { color: #555; } dd { margin: 0; }
    .ttd { display: flex; gap: 40px; margin-top: 46px; } .ttd div { flex: 1; text-align: center; border-top: 1px solid #111; padding-top: 4px; }
    @page { size: A4; margin: 12mm; }
    thead { display: table-header-group; } tr, dl, .ttd { break-inside: avoid; } h3 { break-after: avoid; }
    @media print { body { margin: 0; } }
  </style></head><body>
    <div class="atas"><div style="display:flex;gap:12px;align-items:center">${gambarLogo ? `<img src="${esc(gambarLogo)}" alt="" style="max-height:54px;max-width:120px">` : ''}<div><div class="usaha">${esc(kop.nama || usaha)}</div>${kop.rincian ? `<div style="font-size:11px;color:#444">${esc(kop.rincian)}</div>` : ''}<h1>${esc(judul)}</h1></div></div><div>Dicetak ${esc(new Date().toLocaleString('id-ID'))}</div></div>
    ${isiHtml}
  </body></html>`;
}

/** Buka jendela cetak berisi satu dokumen. `isiHtml` harus sudah di-esc() oleh pemanggil. */
function cetakDokumen(judul, isiHtml, idPerusahaan) {
  const j = window.open('', '_blank');
  if (!j) { beritahu('Jendela cetak diblokir browser. Izinkan pop-up untuk alamat ini, lalu coba lagi.'); return; }
  j.document.write(htmlDokumen(judul, isiHtml, idPerusahaan));
  j.document.close();
  j.focus();
  setTimeout(() => j.print(), 250);
}

/** Gambar dari alamat (logo) sebagai data URL, supaya ikut tergambar di PNG. Gagal -> ''. */
async function jadiDataUrl(alamat) {
  if (!alamat) return '';
  try {
    const b = await (await fetch(alamat, { credentials: 'same-origin' })).blob();
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(''); r.readAsDataURL(b); });
  } catch (e) { return ''; }
}

/**
 * Jadikan dokumen cetak gambar PNG (lebar 900 px, skala 2), lalu bagikan lewat menu bagikan bawaan (HP: pilih WhatsApp)
 * atau unduh bila browser tidak bisa membagikan berkas (PC). Tanpa pustaka: HTML -> SVG foreignObject -> canvas.
 * @returns {Promise<'siap'|'diunduh'>} 'siap' = dialog Bagikan sudah tampil
 */
async function kirimGambarDokumen(judul, isiHtml, idPerusahaan, namaFile) {
  const LEBAR = 900;
  const logo = await jadiDataUrl(kepalaCetak(idPerusahaan).logo);
  const doc = new DOMParser().parseFromString(htmlDokumen(judul, isiHtml, idPerusahaan, { logo }), 'text/html');
  // Ukur tinggi isi di bingkai tersembunyi selebar gambar.
  const bingkai = document.createElement('iframe');
  bingkai.style.cssText = `position:fixed;left:-10000px;top:0;width:${LEBAR}px;height:10px;border:0`;
  document.body.append(bingkai);
  bingkai.contentDocument.open(); bingkai.contentDocument.write(doc.documentElement.outerHTML); bingkai.contentDocument.close();
  await new Promise((ok) => setTimeout(ok, 150));
  const tinggi = Math.ceil(bingkai.contentDocument.documentElement.scrollHeight);
  bingkai.remove();
  const gaya = [...doc.querySelectorAll('style')].map((g) => g.textContent).join(' ');
  const badan = new XMLSerializer().serializeToString(doc.body).replace(/<body/, '<div').replace(/<\/body>$/, '</div>');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LEBAR}" height="${tinggi}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${gaya.replace(/body \{/g, 'div.badan-faktur {')}</style>${badan.replace('<div', '<div class="badan-faktur"')}</div></foreignObject></svg>`;
  const skala = skalaGambar(LEBAR, tinggi);
  if (!skala) throw new Error('Faktur terlalu panjang untuk dijadikan gambar. Pakai Cetak lalu simpan sebagai PDF.');
  const gambar = new Image();
  await new Promise((ok, gagal) => { gambar.onload = ok; gambar.onerror = () => gagal(new Error('Gambar faktur gagal dibuat.')); gambar.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
  const kanvas = document.createElement('canvas');
  kanvas.width = Math.floor(LEBAR * skala); kanvas.height = Math.floor(tinggi * skala);
  const k = kanvas.getContext('2d');
  k.scale(skala, skala); k.fillStyle = '#fff'; k.fillRect(0, 0, LEBAR, tinggi); k.drawImage(gambar, 0, 0);
  const blob = await new Promise((ok) => kanvas.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('Faktur terlalu panjang untuk dijadikan gambar. Pakai Cetak lalu simpan sebagai PDF.');
  const berkas = new File([blob], namaFile, { type: 'image/png' });
  const unduh = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = namaFile; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  if (navigator.canShare && navigator.canShare({ files: [berkas] })) {
    // HP (terutama iPhone) hanya mengizinkan menu bagikan langsung dari ketukan; gambar sudah jadi, jadi minta satu ketukan lagi.
    const pratinjau = URL.createObjectURL(blob);
    bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">${esc(judul)}</h2><button type="button" class="tombol kecil" id="batal-dialog">Tutup</button></div>
      <img src="${pratinjau}" alt="Gambar ${esc(judul)}" style="width:100%;max-height:50vh;object-fit:contain;background:#fff;border-radius:8px;margin:10px 0">
      <div class="baris"><button type="button" class="tombol utama" id="bagikan-gambar">Bagikan (pilih WhatsApp)</button><button type="button" class="tombol" id="unduh-gambar">Unduh</button></div>`);
    document.getElementById('batal-dialog').onclick = () => { tutupDialog(); URL.revokeObjectURL(pratinjau); };
    document.getElementById('unduh-gambar').onclick = unduh;
    document.getElementById('bagikan-gambar').onclick = () => navigator.share({ files: [berkas], title: judul }).then(tutupDialog).catch((e) => { if (e.name !== 'AbortError') unduh(); });
    return 'siap';
  }
  unduh();
  beritahu('Gambar terunduh. Lampirkan di WhatsApp Web.');
  return 'diunduh';
}

/**
 * Skala gambar faktur (biasanya 2 agar tajam), diperkecil supaya kanvas tetap di bawah batas browser
 * (tinggi ≤ 16.000 px dan luas ≤ 16 juta piksel, batas iPhone). 0 = terlalu panjang untuk dijadikan gambar.
 */
function skalaGambar(lebar, tinggi) {
  const s = Math.min(2, Math.sqrt(16e6 / (lebar * tinggi)), 16000 / tinggi);
  return s < 0.5 ? 0 : s;
}

/** Sama dengan cetakDokumen, tetapi perusahaan pemilik dokumennya disebut di depan. */
const cetakDokumenMilik = (idPerusahaan, judul, isiHtml) => cetakDokumen(judul, isiHtml, idPerusahaan);

/** Tampilkan pesan kesalahan di dalam dialog yang sedang terbuka. */
function galatDiDialog(e) {
  const g = document.getElementById('galat-dialog');
  if (g) { g.textContent = e.message; g.hidden = false; } else beritahu(e.message);
}

/** Tombol saringan berbentuk pil. `pilihan` = [[nilai, label, angka?]]. */
function pilSaring(pilihan, aktif) {
  return pilihan.map(([nilai, label, n]) => `<button type="button" data-saring="${esc(nilai)}" class="${nilai === aktif ? 'aktif' : ''}">${esc(label)}${n === undefined ? '' : `<i>${esc(n)}</i>`}</button>`).join('');
}

const hariIniTeks = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
