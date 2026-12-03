// Pelengkap Purchase Order: pantauan PO aktif per pemasok, dan cetakan ringkasan / sisa PO.
// "Simpan sebagai PDF" dipilih di jendela cetak browser.

/** Halaman pantauan: tiap pemasok dengan PO yang masih berjalan, berapa yang sudah datang dan sisanya. */
async function tampilPantauanPo(isi, { kembali, buka }) {
  const d = await api('/po/pantauan');
  const r = d.ringkas;
  const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
  const persen = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  isi.innerHTML = `
    ${kepala('Pantauan PO aktif', 'PO yang sudah dipesan tetapi barangnya belum datang semua, dikelompokkan per pemasok.')}
    <div class="baris" style="margin-bottom:12px"><button class="tombol" id="kembali-pantau">Kembali ke daftar PO</button></div>
    <div class="kisi">
      ${kartu(r.pemasok, 'Pemasok dengan PO berjalan')}
      ${kartu(r.po, 'PO berjalan')}
      ${kartu(r.sisa, 'Barang belum datang (pcs)')}
      ${kartu(rp(r.nilai_sisa), 'Nilai barang belum datang')}
      ${kartu(r.terlambat, 'PO lewat perkiraan datang', r.terlambat ? 'angka-merah' : '')}
    </div>
    ${d.pemasok.length ? d.pemasok.map((s) => `<div class="kartu">
      <div class="kepala-kartu"><h2>${esc(s.pemasok)}${s.telepon ? ` <span class="redup kecil-teks">· ${esc(s.telepon)}</span>` : ''}</h2>
        <div>${s.terlambat ? `<span class="lencana s-retur">${s.terlambat} PO terlambat</span> ` : ''}<span class="lencana s-packing">${s.jumlah_po} PO · sisa ${s.sisa} pcs · ${rp(s.nilai_sisa)}</span></div></div>
      <div class="bungkus-tabel"><table>
        <tr><th>Nomor PO</th><th>Tanggal</th><th>Perkiraan datang</th><th class="kanan">Dipesan</th><th class="kanan">Sudah datang</th><th class="kanan">Sisa</th><th class="kanan">Nilai sisa</th><th>Keadaan</th><th></th></tr>
        ${s.po.map((p) => `<tr>
          <td><b class="mono">${esc(p.nomor)}</b></td><td>${tgl(p.tanggal, false)}</td>
          <td>${p.tanggal_kirim ? tgl(p.tanggal_kirim, false) : '-'}${p.terlambat_hari ? `<br><span class="lencana s-retur">terlambat ${p.terlambat_hari} hari</span>` : ''}</td>
          <td class="kanan">${p.dipesan}</td><td class="kanan">${p.diterima} <span class="redup kecil-teks">(${persen(p.diterima, p.dipesan)}%)</span></td>
          <td class="kanan"><b>${p.sisa}</b><br><span class="redup kecil-teks">${p.jenis_sisa} jenis</span></td><td class="kanan">${rp(p.nilai_sisa)}</td>
          <td>${esc(p.nama_status)}</td><td class="kanan"><button class="tombol kecil" data-buka="${p.id}">Lihat</button></td></tr>`).join('')}
      </table></div></div>`).join('') : '<div class="kartu"><p class="redup">Tidak ada PO yang sedang berjalan. Semua pesanan sudah datang, ditutup, atau belum diterbitkan.</p></div>'}`;
  document.getElementById('kembali-pantau').onclick = kembali;
  isi.addEventListener('click', function tekan(e) {
    const t = e.target.closest('[data-buka]');
    if (!t || !document.getElementById('kembali-pantau')) return;
    isi.removeEventListener('click', tekan);
    buka(t.dataset.buka);
  });
}

/**
 * Tabel penerimaan satu PO: dipesan, diterima, sisa, dan selisih lebih.
 *   mode 'semua'   = semua barang PO, ditambah barang di luar PO (ringkasan)
 *   mode 'sisa'    = hanya barang yang belum datang semua
 *   mode 'selisih' = yang belum datang semua, yang datang lebih, dan barang di luar PO
 */
function tabelPenerimaanPo(p, mode = 'semua') {
  const baris = p.items.filter((i) => (mode === 'semua' ? true : mode === 'sisa' ? i.sisa > 0 : (i.sisa > 0 || i.lebih > 0)));
  const luar = mode === 'sisa' ? [] : (p.luar_po || []);
  if (!baris.length && !luar.length) return `<p><b>${mode === 'sisa' ? 'Tidak ada sisa: semua barang PO ini sudah datang.' : 'Tidak ada sisa maupun selisih: barang yang datang sama persis dengan PO.'}</b></p>`;
  const jumlah = (k) => baris.reduce((s, i) => s + i[k], 0);
  return `<table>
    <tr><th>No</th><th>Kode barang</th><th class="kanan">Dipesan</th><th class="kanan">Diterima</th><th class="kanan">Sisa (belum datang)</th>${mode === 'sisa' ? '' : '<th class="kanan">Selisih lebih</th>'}<th>Keterangan</th></tr>
    ${baris.map((i, n) => `<tr><td>${n + 1}</td><td><b>${esc(i.kode)}</b></td><td class="kanan">${i.jumlah}</td><td class="kanan">${i.diterima}</td>
      <td class="kanan">${i.sisa || '-'}</td>${mode === 'sisa' ? '' : `<td class="kanan">${i.lebih || '-'}</td>`}
      <td>${i.lebih ? 'Datang lebih dari pesanan' : i.sisa ? (i.diterima ? 'Datang sebagian' : 'Belum datang') : 'Lengkap'}</td></tr>`).join('')}
    ${luar.map((x, n) => `<tr><td>${baris.length + n + 1}</td><td><b>${esc(x.kode)}</b></td><td class="kanan">-</td><td class="kanan">${x.diterima}</td><td class="kanan">-</td><td class="kanan">${x.diterima}</td><td>Tidak ada di PO (ikut datang)</td></tr>`).join('')}
    <tr><th colspan="2">Total</th><th class="kanan">${jumlah('jumlah')}</th><th class="kanan">${jumlah('diterima') + luar.reduce((s, x) => s + x.diterima, 0)}</th><th class="kanan">${jumlah('sisa')}</th>${mode === 'sisa' ? '' : `<th class="kanan">${jumlah('lebih') + luar.reduce((s, x) => s + x.diterima, 0)}</th>`}<th></th></tr>
  </table>`;
}

/** Buka jendela cetak (untuk disimpan sebagai PDF) berisi ringkasan atau sisa satu PO. */
function cetakPenerimaanPo(p, mode) {
  const judul = { semua: 'Ringkasan PO', sisa: 'Sisa PO', selisih: 'Sisa dan Selisih PO' }[mode];
  const kepalaDok = `<dl>
    <dt>Nomor PO</dt><dd>${esc(p.nomor || '(draf)')}</dd>
    <dt>Tanggal PO</dt><dd>${tgl(p.tanggal, false)}</dd>
    <dt>Pemasok</dt><dd><b>${esc(p.pemasok.nama)}</b>${p.pemasok.telepon ? ` · ${esc(p.pemasok.telepon)}` : ''}</dd>
    <dt>Perkiraan datang</dt><dd>${p.tanggal_kirim ? tgl(p.tanggal_kirim, false) : '-'}</dd>
    <dt>Keadaan</dt><dd>${esc(p.nama_status)} · dipesan ${p.total_pcs}, diterima ${p.total_diterima}, sisa ${p.total_sisa}${p.total_lebih ? `, lebih ${p.total_lebih}` : ''}</dd>
    <dt>Barang masuk</dt><dd>${p.penerimaan.filter((t) => t.status === 'selesai').map((t) => `${esc(t.nomor)} (${tgl(t.tanggal, false)})`).join(', ') || 'belum ada'}</dd>
    <dt>Dicetak</dt><dd>${tgl(hariIniTeks(), false)}</dd>
  </dl>`;
  cetakDokumenMilik(p.perusahaan_id, `${judul} ${p.nomor || ''}`, `${kepalaDok}${tabelPenerimaanPo(p, mode)}<div class="ttd"><div>Dibuat oleh</div><div>Diperiksa oleh</div><div>Pemasok</div></div>`);
}
