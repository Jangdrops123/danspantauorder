// Pratinjau cetak dokumen (PO, barang masuk, retur beli, gaji, opname, laporan): kertas A4 tegak / mendatar,
// lalu Cetak / Save PDF atau Simpan Gambar (PNG). Struk kasir punya pratinjau sendiri (struk.js).

/** Nama berkas PNG dari judul dokumen: karakter terlarang -> '-', spasi -> '_'. */
function namaBerkasCetak(judul) {
  const dasar = String(judul || '').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '_');
  return `${dasar || 'Dokumen'}.png`;
}

/** Lebar gambar (px) dan ukuran @page untuk arah kertas; selain 'mendatar' = tegak. */
function ukuranKertas(arah) {
  return arah === 'mendatar' ? { lebarPx: 1200, page: 'A4 landscape' } : { lebarPx: 900, page: 'A4 portrait' };
}

/** Isi jendela cetak / pratinjau: dokumen lengkap dengan ukuran kertas sesuai arah. */
const htmlCetakArah = (judul, isiHtml, idPerusahaan, arah) =>
  htmlDokumen(judul, isiHtml, idPerusahaan).replace('size: A4;', `size: ${ukuranKertas(arah).page};`);

/**
 * Buka pratinjau satu dokumen di jendela sendiri (#dialog-cetak), di atas dialog lain yang mungkin sedang terbuka.
 * `isiHtml` harus sudah di-esc() oleh pemanggil. `namaFile` = nama PNG (bawaan dari judul).
 */
function cetakDokumen(judul, isiHtml, idPerusahaan, { namaFile } = {}) {
  const dlg = document.getElementById('dialog-cetak');
  let arah = localStorage.getItem('dpo_kertas') === 'mendatar' ? 'mendatar' : 'tegak';
  dlg.innerHTML = `<div class="kepala-cetak"><h2>${esc(judul)}</h2><button type="button" class="tombol kecil" data-c="tutup">Tutup</button></div>
    <div class="baris pilih-lebar">Kertas:
      <label><input type="radio" name="kertas-cetak" value="tegak"> A4 Tegak</label>
      <label><input type="radio" name="kertas-cetak" value="mendatar"> A4 Mendatar</label></div>
    <div class="wadah-cetak"><div class="kertas-cetak"><iframe title="Pratinjau ${esc(judul)}"></iframe></div></div>
    <div class="baris" style="justify-content:flex-end">
      <button type="button" class="tombol" data-c="png">Simpan Gambar (PNG)</button>
      <button type="button" class="tombol utama" data-c="cetak">Cetak / Save PDF</button></div>`;
  const bingkai = dlg.querySelector('iframe');
  const wadah = dlg.querySelector('.wadah-cetak');
  const kertas = dlg.querySelector('.kertas-cetak');
  // Kertas digambar selebar aslinya lalu diperkecil agar muat; tinggi wadah mengikuti hasil perkecilan.
  const pas = () => {
    const d = bingkai.contentDocument;
    if (!d || !d.documentElement) return;
    const { lebarPx } = ukuranKertas(arah);
    const skala = Math.min(1, (wadah.clientWidth - 24) / lebarPx);
    const tinggi = d.documentElement.scrollHeight;
    bingkai.style.cssText = `width:${lebarPx}px;height:${tinggi}px;transform:scale(${skala});transform-origin:top left`;
    kertas.style.setProperty('--tinggi', `${Math.ceil(tinggi * skala)}px`);
    kertas.style.setProperty('--lebar', `${Math.ceil(lebarPx * skala)}px`);
  };
  const gambar = () => {
    for (const r of dlg.querySelectorAll('[name=kertas-cetak]')) r.checked = r.value === arah;
    bingkai.style.width = `${ukuranKertas(arah).lebarPx}px`;
    bingkai.srcdoc = htmlCetakArah(judul, isiHtml, idPerusahaan, arah);
  };
  bingkai.onload = pas;
  const tutup = () => { if (dlg.open) dlg.close(); };
  dlg.onclose = () => { dlg.innerHTML = ''; window.removeEventListener('resize', pas); };
  dlg.oncancel = (e) => { e.stopPropagation(); }; // Esc menutup pratinjau saja, bukan dialog di bawahnya
  window.addEventListener('resize', pas);
  dlg.onchange = (e) => { if (e.target.name === 'kertas-cetak') { arah = e.target.value; localStorage.setItem('dpo_kertas', arah); gambar(); } };
  dlg.onclick = async (e) => {
    const c = e.target.closest('[data-c]');
    if (!c) return;
    if (c.dataset.c === 'tutup') tutup();
    if (c.dataset.c === 'cetak') {
      const j = window.open('', '_blank');
      if (!j) { beritahu('Jendela cetak diblokir browser. Izinkan pop-up untuk alamat ini, lalu coba lagi.'); return; }
      j.document.write(htmlCetakArah(judul, isiHtml, idPerusahaan, arah));
      j.document.close();
      j.focus();
      setTimeout(() => j.print(), 250);
    }
    if (c.dataset.c === 'png') {
      c.disabled = true;
      try {
        const blob = await buatGambarDokumen(judul, isiHtml, idPerusahaan, ukuranKertas(arah).lebarPx);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = namaFile || namaBerkasCetak(judul); a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } catch (err) { beritahu(err.message); }
      c.disabled = false;
    }
  };
  gambar();
  if (!dlg.open) dlg.showModal();
}

