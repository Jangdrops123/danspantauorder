// Struk kasir untuk kertas gulung 80 / 58 mm: pratinjau, cetak / Save PDF sepanjang struk, dan simpan PNG.

/** Isi struk (dengan gayanya sendiri) selebar kertas `lebar` mm. */
function htmlStruk(f, lebar, usaha) {
  const kecil = lebar === 58;
  const baris = (kiri, kanan, kelas = '') => `<tr${kelas ? ` class="${kelas}"` : ''}><td>${kiri}</td><td class="k">${kanan}</td></tr>`;
  return `<style>
    .struk { box-sizing: border-box; width: ${lebar - 4}mm; background: #fff; color: #000; font: ${kecil ? 10.5 : 12}px/1.35 "Courier New", monospace; }
    .struk * { color: #000; }
    .struk h1 { font-size: ${kecil ? 12 : 14}px; text-align: center; margin: 0; }
    .struk .t { text-align: center; } .struk .k { text-align: right; white-space: nowrap; padding-left: 6px; }
    .struk hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
    .struk table { width: 100%; border-collapse: collapse; } .struk td { vertical-align: top; padding: 0; word-break: break-word; }
    .struk .b td { font-weight: 700; font-size: ${kecil ? 12 : 13}px; }
    .struk .batal { text-align: center; font-weight: 700; border: 1px solid #000; margin: 4px 0; }
  </style><div class="struk lebar-${lebar}">
    <h1>${esc(usaha)}</h1>${f.toko ? `<div class="t">${esc(f.toko)}</div>` : ''}<hr>
    <div>${esc(f.nomor)}</div><div>${esc(tgl(f.waktu))} · ${esc(f.kasir || '')}</div>${f.pelanggan ? `<div>Pelanggan: ${esc(f.pelanggan)}</div>` : ''}
    ${f.batal_pada ? '<div class="batal">DIBATALKAN</div>' : ''}<hr>
    <table>${f.items.map((i) => `<tr><td colspan="2">${esc(i.nama)}</td></tr>${baris(`${i.jumlah} x ${rp(i.harga)}`, rp(i.jumlah * i.harga))}`).join('')}</table><hr>
    <table>${baris('Jumlah barang', f.total_qty)}${baris('TOTAL', rp(f.total), 'b')}${baris(esc(f.nama_cara || ''), rp(f.dibayar))}${f.cara_bayar === 'tunai' ? baris('Kembali', rp(f.kembali)) : ''}</table>
    ${f.catatan ? `<hr><div>Catatan: ${esc(f.catatan)}</div>` : ''}<hr><div class="t">Terima kasih</div>
  </div>`;
}

/** Nama berkas gambar struk: Struk_POS-2026-12-0012.png */
function namaFileStruk(nomor) {
  return `Struk_${String(nomor).replace(/[\\/:*?"<>|\s]+/g, '-')}.png`;
}
