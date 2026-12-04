// Tabel jadi kartu di HP: tiap sel <td> diberi data-label = judul kolomnya, lalu CSS (layar ≤ 700 px) menampilkan
// tiap baris sebagai kartu "label · nilai". Berlaku otomatis untuk semua tabel, termasuk yang dibuat ulang (paginasi, dialog).

/** Label tiap kolom dari sel judul [{ teks, colspan }]; sel yang melebar beberapa kolom mengisi semua kolomnya. */
function labelKolom(judul) {
  const hasil = [];
  for (const j of judul) {
    const teks = String(j.teks || '').replace(/\s+/g, ' ').trim();
    for (let n = 0; n < (j.colspan || 1); n++) hasil.push(teks);
  }
  return hasil;
}

/** Pasang data-label pada sel-sel satu tabel. Judul = baris pertama yang berisi <th> dan tanpa <td>. */
function pasangLabel(tabel) {
  const baris = [...tabel.rows];
  const judul = baris.find((r) => r.querySelector('th') && !r.querySelector('td'));
  if (!judul) return;
  judul.classList.add('baris-judul');
  const label = labelKolom([...judul.cells].map((c) => ({ teks: c.textContent, colspan: c.colSpan })));
  for (const r of baris) {
    if (r === judul) continue;
    let kolom = 0;
    for (const c of r.cells) {
      // Baris total memakai <th>: sel angkanya ikut diberi label; sel judul yang melebar ("Total") tetap tanpa label.
      if (c.colSpan === 1 && label[kolom] && c.textContent.trim() !== label[kolom]) c.dataset.label = label[kolom]; else delete c.dataset.label;
      kolom += c.colSpan || 1;
    }
  }
}

// Isi halaman dibuat ulang terus (pindah halaman, paginasi, pencarian): pasang ulang label sekali per frame.
let jadwalLabel = 0;
const pasangSemuaLabel = () => { jadwalLabel = 0; for (const t of document.querySelectorAll('main table, dialog table')) pasangLabel(t); };
function mulaiTabelKartu() {
  new MutationObserver(() => { if (!jadwalLabel) jadwalLabel = requestAnimationFrame(pasangSemuaLabel); })
    .observe(document.body, { childList: true, subtree: true });
  pasangSemuaLabel();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mulaiTabelKartu); else mulaiTabelKartu();
