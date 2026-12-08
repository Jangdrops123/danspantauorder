// Laporan Kasir: semua giliran jaga dan penjualan kasir pada rentang tanggal.
HAL['kasir-laporan'] = {
  async muat(isi) {
    const st = { dari: hariIniTeks().slice(0, 8) + '01', sampai: '', cari: '' };
    isi.innerHTML = `
      ${kepala('Laporan Kasir', 'Penjualan toko offline: per giliran jaga dan per faktur. Selisih uang laci tiap giliran tercatat di sini.')}
      <div class="baris" style="margin-bottom:12px"><input id="cari-lapkasir" placeholder="Cari nomor faktur, pelanggan, kasir, atau barang…"></div>
      <div id="tgl-lapkasir"></div>
      <div id="kartu-lapkasir"></div>
      <div class="kartu"><h2>Giliran jaga</h2><div id="jaga-lapkasir"></div></div>
      <div class="kartu"><h2>Penjualan</h2><div id="jual-lapkasir"></div></div>`;
    let d = { jaga: [], jual: [], ringkas: {} };
    const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
    const muat = async () => {
      d = await api(`/pos/laporan?${new URLSearchParams(st)}`);
      const r = d.ringkas;
      document.getElementById('kartu-lapkasir').innerHTML = `<div class="kisi">
        ${kartu(r.transaksi, 'Penjualan')}${kartu(r.qty, 'Barang terjual')}${kartu(rp(r.nilai), 'Nilai penjualan')}
        ${kartu(rp(r.tunai), 'Tunai')}${kartu(rp(r.transfer), 'Transfer / QRIS')}
        ${d.bolehHpp ? kartu(rp(r.nilai - r.hpp), 'Laba kotor', r.nilai - r.hpp < 0 ? 'angka-merah' : 'angka-hijau') : ''}
        ${r.hargaDiubah ? kartu(`${r.hargaDiubah} · ${r.selisihHarga < 0 ? '−' : '+'}${rp(Math.abs(r.selisihHarga))}`, 'Penjualan dengan harga diubah', 'angka-kuning') : ''}
        ${r.batal ? kartu(r.batal, 'Dibatalkan', 'angka-kuning') : ''}</div>`;
      const pgJaga = potongLayar('kasir-laporan-jaga', d.jaga, muat);
      document.getElementById('jaga-lapkasir').innerHTML = d.jaga.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Mulai</th><th>Selesai</th><th>Toko</th><th>Kasir</th><th class="kanan">Penjualan</th><th class="kanan">Tunai</th><th class="kanan">Transfer</th><th class="kanan">Laci awal</th><th class="kanan">Seharusnya</th><th class="kanan">Dihitung</th><th class="kanan">Selisih</th></tr>
        ${pgJaga.baris.map((j) => `<tr><td>${tgl(j.buka_pada)}</td><td>${j.tutup_pada ? tgl(j.tutup_pada) : '<span class="lencana s-packing">masih buka</span>'}</td><td>${esc(j.toko || '')}</td><td>${esc(j.kasir || '')}</td>
          <td class="kanan">${j.ringkas.transaksi}${j.ringkas.batal ? ` <span class="redup kecil-teks">(+${j.ringkas.batal} batal)</span>` : ''}${j.ringkas.batal_setelah_tutup ? `<br><span class="redup kecil-teks">${j.ringkas.batal_setelah_tutup} dibatalkan setelah tutup</span>` : ''}</td><td class="kanan">${rp(j.ringkas.tunai)}</td><td class="kanan">${rp(j.ringkas.transfer)}</td>
          <td class="kanan">${rp(j.uang_awal)}</td><td class="kanan">${rp(j.tutup_pada ? j.uang_seharusnya : j.ringkas.uang_seharusnya)}</td><td class="kanan">${j.tutup_pada ? rp(j.uang_hitung) : '-'}</td>
          <td class="kanan">${!j.tutup_pada ? '-' : j.selisih === 0 ? '<span class="lencana s-selesai">pas</span>' : `<b class="galat">${j.selisih > 0 ? '+' : '−'}${rp(Math.abs(j.selisih))}</b>`}${j.catatan ? `<br><span class="redup kecil-teks">${esc(j.catatan)}</span>` : ''}</td></tr>`).join('')}
      </table></div>${pgJaga.html}` : '<p class="redup">Tidak ada giliran jaga pada rentang tanggal ini.</p>';
      pgJaga.pasang();
      const pgJual = potongLayar('kasir-laporan-jual', d.jual, muat);
      document.getElementById('jual-lapkasir').innerHTML = d.jual.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Waktu</th><th>Toko</th><th>Kasir</th><th>Barang</th><th class="kanan">Jumlah</th><th class="kanan">Total</th>${d.bolehHpp ? '<th class="kanan">Laba</th>' : ''}<th>Bayar</th><th></th></tr>
        ${pgJual.baris.map((j) => `<tr ${j.batal_pada ? 'style="opacity:.55"' : ''}><td class="mono">${esc(j.nomor)}</td><td>${tgl(j.waktu)}</td><td>${esc(j.toko || '')}</td><td>${esc(j.kasir || '')}</td>
          <td>${esc(j.barang || '')}${j.pelanggan ? `<br><span class="redup kecil-teks">${esc(j.pelanggan)}</span>` : ''}</td><td class="kanan">${j.total_qty}</td><td class="kanan"><b>${rp(j.total)}</b>${j.harga_diubah ? `<br><span class="lencana s-dikirim">harga diubah ${j.selisih_harga < 0 ? '−' : '+'}${rp(Math.abs(j.selisih_harga))}</span>` : ''}</td>
          ${d.bolehHpp ? `<td class="kanan">${j.batal_pada ? '-' : rp(j.total - (j.hpp || 0))}</td>` : ''}
          <td>${j.batal_pada ? `<span class="lencana s-batal">Dibatalkan</span><br><span class="redup kecil-teks">${esc(j.batal_alasan || '')} · ${esc(j.batal_oleh || '')}</span>` : `${esc(j.nama_cara)}${j.akun ? `<br><span class="redup kecil-teks">${esc(j.akun)}</span>` : ''}`}</td>
          <td class="kanan"><button class="tombol kecil" data-struk="${j.id}">Struk</button></td></tr>`).join('')}
      </table></div>${pgJual.html}${d.jual.length >= 5000 ? '<p class="redup kecil-teks">Menampilkan 5.000 penjualan terbaru. Persempit dengan tanggal.</p>' : ''}` : '<p class="redup">Tidak ada penjualan pada rentang tanggal ini.</p>';
      pgJual.pasang();
    };
    document.getElementById('jual-lapkasir').addEventListener('click', async (e) => { const t = e.target.closest('[data-struk]'); if (t) cetakStruk(await api(`/pos/jual/${t.dataset.struk}`)); });
    let tunda;
    document.getElementById('cari-lapkasir').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
    pasangSaringTanggal(document.getElementById('tgl-lapkasir'), st, muat);
    await muat();
  },
};
