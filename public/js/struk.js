// Struk kasir untuk kertas gulung 80 / 58 mm: pratinjau, cetak / Save PDF sepanjang struk, dan simpan PNG.

/** Isi struk (dengan gayanya sendiri) selebar kertas `lebar` mm. */
function htmlStruk(f, lebar, usaha) {
  const kecil = lebar === 58;
  const baris = (kiri, kanan, kelas = '') => `<tr${kelas ? ` class="${kelas}"` : ''}><td>${kiri}</td><td class="k">${kanan}</td></tr>`;
  return `<style>
    .struk { box-sizing: border-box; width: ${lebar - 4}mm; background: #fff; color: #000; font: ${kecil ? 10.5 : 12}px/1.35 "Courier New", monospace; }
    .struk * { color: #000; font-family: inherit; letter-spacing: 0; }
    .struk h1 { font-size: ${kecil ? 12 : 14}px; text-align: center; margin: 0; line-height: 1.35; font-weight: 700; }
    .struk .t { text-align: center; } .struk .k { text-align: right; white-space: nowrap; padding-left: 6px; }
    .struk hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
    .struk table { width: 100%; border-collapse: collapse; font-size: inherit; margin: 0; } .struk td { vertical-align: top; padding: 0; border: 0; font-size: inherit; line-height: inherit; word-break: break-word; }
    .struk .b td { font-weight: 700; font-size: ${kecil ? 12 : 13}px; }
    .struk .batal { text-align: center; font-weight: 700; border: 1px solid #000; margin: 4px 0; }
  </style><div class="struk lebar-${lebar}">
    <h1>${esc(usaha)}</h1>${f.toko ? `<div class="t">${esc(f.toko)}</div>` : ''}<hr>
    <div>${esc(f.nomor)}</div><div>${esc(tgl(f.waktu))} · ${esc(f.kasir || '')}</div>${f.pelanggan ? `<div>Pelanggan: ${esc(f.pelanggan)}</div>` : ''}
    ${f.batal_pada ? '<div class="batal">DIBATALKAN</div>' : ''}<hr>
    <table class="tanpa-kartu">${f.items.map((i) => `<tr><td colspan="2">${esc(i.nama)}</td></tr>${baris(`${i.jumlah} x ${rp(i.harga)}`, rp(i.jumlah * i.harga))}`).join('')}</table><hr>
    <table class="tanpa-kartu">${baris('Jumlah barang', f.total_qty)}${baris('TOTAL', rp(f.total), 'b')}${baris(esc(f.nama_cara || ''), rp(f.dibayar))}${f.cara_bayar === 'tunai' ? baris('Kembali', rp(f.kembali)) : ''}</table>
    ${f.catatan ? `<hr><div>Catatan: ${esc(f.catatan)}</div>` : ''}<hr><div class="t">Terima kasih</div>
  </div>`;
}

/** Nama berkas gambar struk: Struk_POS-2026-12-0012.png */
function namaFileStruk(nomor) {
  return `Struk_${String(nomor).replace(/[\\/:*?"<>|\s]+/g, '-')}.png`;
}

/** Pratinjau struk: pilih lebar kertas, lalu Cetak Struk (cetak / Save PDF) atau ▾ Simpan Gambar (PNG). */
function cetakStruk(f) {
  const usaha = kepalaCetak(f.perusahaan_id).nama || (document.querySelector('[data-nama-usaha]') || {}).textContent || '';
  let lebar = 80;
  try { lebar = localStorage.getItem('dpo_lebar_struk') === '58' ? 58 : 80; } catch (e) { /* abaikan */ }
  bukaDialog(`<div id="pratinjau-struk"><div class="baris" style="justify-content:space-between"><h2 style="margin:0">Struk <span class="mono">${esc(f.nomor)}</span></h2>
      <button type="button" class="tombol kecil" id="tutup-struk">Tutup</button></div>
    <div class="baris" style="margin:10px 0" role="radiogroup" aria-label="Lebar kertas">Lebar kertas:
      ${[80, 58].map((l) => `<label class="pilih-lebar"><input type="radio" name="lebar-struk" value="${l}" ${l === lebar ? 'checked' : ''}> ${l} mm</label>`).join('')}</div>
    <div class="wadah-struk" id="wadah-struk"></div>
    <div class="baris" style="margin-top:12px;justify-content:flex-end"><div class="tombol-gabung">
      <button type="button" class="tombol utama" id="cetak-struk">Cetak Struk</button><button type="button" class="tombol utama" id="menu-struk" aria-haspopup="menu" aria-expanded="false" aria-label="Pilihan lain">▾</button>
      <div class="menu-gabung" id="pilihan-struk" role="menu" hidden>
        <button type="button" role="menuitem" data-struk-aksi="cetak">Cetak / Save PDF</button>
        <button type="button" role="menuitem" data-struk-aksi="png">Simpan Gambar (PNG)</button>
      </div></div></div></div>`);
  // Pendengar dipasang di pembungkus pratinjau (ikut hilang saat isi jendela diganti), bukan di #isi-dialog.
  const kotak = document.getElementById('pratinjau-struk');
  const wadah = kotak.querySelector('#wadah-struk'), menu = kotak.querySelector('#pilihan-struk'), panah = kotak.querySelector('#menu-struk');
  const gambar = () => { wadah.innerHTML = htmlStruk(f, lebar, usaha); };
  const bukaMenu = (buka) => { menu.hidden = !buka; panah.setAttribute('aria-expanded', String(buka)); };
  gambar();

  const cetak = () => {
    const j = window.open('', '_blank', 'width=380,height=640');
    if (!j) { beritahu('Jendela cetak diblokir browser. Izinkan pop-up untuk alamat ini, lalu coba lagi.'); return; }
    j.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Struk ${esc(f.nomor)}</title>
      <style>html, body { margin: 0; padding: 0; background: #fff; }</style></head><body>${htmlStruk(f, lebar, usaha)}</body></html>`);
    j.document.close();
    // Kertas sepanjang struk: tinggi diukur (px -> mm), karena "auto" tidak berlaku untuk @page.
    const tinggi = Math.ceil(j.document.body.scrollHeight * 25.4 / 96);
    const g = j.document.createElement('style');
    g.textContent = `@page { size: ${lebar}mm ${tinggi + 4}mm; margin: 2mm; }`;
    j.document.head.append(g);
    j.focus();
    j.print();
  };

  const simpanPng = async () => {
    const px = Math.round(lebar / 25.4 * 96);
    const doc = new DOMParser().parseFromString(`<!doctype html><html><head></head><body style="margin:0">${htmlStruk(f, lebar, usaha)}</body></html>`, 'text/html');
    const bingkai = document.createElement('iframe');
    bingkai.style.cssText = `position:fixed;left:-10000px;top:0;width:${px}px;height:10px;border:0`;
    document.body.append(bingkai);
    bingkai.contentDocument.open(); bingkai.contentDocument.write('<!doctype html>' + doc.documentElement.outerHTML); bingkai.contentDocument.close();
    const tinggi = Math.ceil(bingkai.contentDocument.body.scrollHeight);
    bingkai.remove();
    const isi = new XMLSerializer().serializeToString(doc.body).replace(/^<body[^>]*>/, '').replace(/<\/body>$/, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${tinggi}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${isi}</div></foreignObject></svg>`;
    const skala = skalaGambar(px, tinggi) || 1;
    const img = new Image();
    await new Promise((ok, gagal) => { img.onload = ok; img.onerror = () => gagal(new Error('Gambar struk gagal dibuat.')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
    const kanvas = document.createElement('canvas');
    kanvas.width = Math.floor(px * skala); kanvas.height = Math.floor(tinggi * skala);
    const k = kanvas.getContext('2d');
    k.scale(skala, skala); k.fillStyle = '#fff'; k.fillRect(0, 0, px, tinggi); k.drawImage(img, 0, 0);
    const blob = await new Promise((ok) => kanvas.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('Gambar struk gagal dibuat.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = namaFileStruk(f.nomor); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  kotak.querySelector('#tutup-struk').onclick = tutupDialog;
  for (const r of kotak.querySelectorAll('[name=lebar-struk]')) {
    r.onchange = () => {
      lebar = Number(r.value);
      try { localStorage.setItem('dpo_lebar_struk', String(lebar)); } catch (e) { /* abaikan */ }
      gambar();
    };
  }
  kotak.querySelector('#cetak-struk').onclick = cetak;
  panah.onclick = () => bukaMenu(menu.hidden);
  // Menu tertutup bila klik di luarnya atau Esc (Esc tidak ikut menutup jendela pratinjau).
  kotak.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('#menu-struk, #pilihan-struk')) bukaMenu(false); });
  kotak.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { e.preventDefault(); e.stopPropagation(); bukaMenu(false); panah.focus(); } });
  menu.onclick = async (e) => {
    const aksi = e.target.dataset.strukAksi;
    if (!aksi) return;
    bukaMenu(false);
    if (aksi === 'cetak') cetak();
    else { try { await simpanPng(); } catch (err) { beritahu(err.message); } }
  };
}
