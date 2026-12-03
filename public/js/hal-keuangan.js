// Keuangan (khusus admin): laba dari pesanan yang uangnya sudah cair, per bulan dan per toko.
HAL.keuangan = {
  admin: true,
  async muat(isi) {
    const daftarToko = await api('/toko');
    isi.innerHTML = `
      ${kepala('Keuangan', 'Laba kotor = uang yang cair − modal barang. Laba usaha = laba kotor − rugi rijek − biaya usaha dari menu Pengeluaran.')}
      <div class="baris" style="margin-bottom:12px">
        <select id="bulan-uang" style="flex:0 0 200px"></select>
        <select id="toko-uang" style="flex:0 0 240px">
          <option value="">Semua toko</option>
          ${daftarToko.map((t) => `<option value="${t.id}">${namaMp(t.marketplace)} · ${esc(t.nama)}</option>`).join('')}
        </select>
      </div>
      <div id="isi-uang"></div>`;

    const pilihBulan = document.getElementById('bulan-uang');
    const pilihToko = document.getElementById('toko-uang');
    const namaBulan = (b) => `${['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][Number(b.slice(5)) - 1]} ${b.slice(0, 4)}`;

    const muat = async (bulan = '') => {
      const d = await api(`/keuangan?bulan=${bulan}&toko=${pilihToko.value}`);
      pilihBulan.innerHTML = d.bulanAda.map((b) => `<option value="${b}">${namaBulan(b)}</option>`).join('');
      pilihBulan.value = d.bulan;
      const t = d.total;
      const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
      const warna = (n) => (n < 0 ? 'galat' : '');

      document.getElementById('isi-uang').innerHTML = `
        ${d.tanpaModal ? `<div class="peringatan kuning"><div><b>${d.tanpaModal} pesanan</b> di bulan ini memuat barang yang modalnya belum diisi, jadi labanya terlihat lebih besar dari sebenarnya.</div><a class="tombol kecil" href="#/stok">Isi modal di Stok Gudang</a></div>` : ''}
        <div class="kisi">
          ${kartu(t.pesanan, t.kasir && t.kasir.transaksi ? 'Pesanan selesai (cair) dan penjualan kasir' : 'Pesanan selesai (cair)')}
          ${t.kasir && t.kasir.transaksi ? kartu(`${t.kasir.transaksi} · ${rp(t.kasir.nilai)}`, 'Di antaranya penjualan kasir') : ''}
          ${kartu(rp(t.nilaiJual), 'Nilai jual')}
          ${kartu(rp(t.potongan), 'Potongan marketplace')}
          ${kartu(rp(t.cair), 'Uang cair')}
          ${kartu(rp(t.hpp), 'Modal barang dan dus')}
          ${kartu(rp(t.laba), 'Laba kotor', t.laba < 0 ? 'angka-merah' : 'angka-hijau')}
          ${kartu(`${t.rijek} · ${rp(t.rugiRijek)}`, t.returUang && t.returUang.pesanan ? `Retur rijek dan uang kembali tanpa barang (rugi modal; ${t.returUang.pesanan} uang kembali = ${rp(t.returUang.rugi)})` : 'Retur rijek (rugi modal)', t.rugiRijek ? 'angka-merah' : '')}
          ${t.bebanKemasan ? kartu(rp(t.bebanKemasan), 'Dus retur (jadi biaya)', 'angka-merah') : ''}
          ${d.rijekGudangIkut ? kartu(`${t.rijekGudang} pcs · ${rp(t.rugiRijekGudang)}`, 'Rijek gudang (rugi modal)', t.rugiRijekGudang ? 'angka-merah' : '') : ''}
          ${kartu(rp(t.labaBersih), 'Laba setelah rijek dan dus retur', t.labaBersih < 0 ? 'angka-merah' : 'angka-hijau')}
          ${d.biayaIkut ? kartu(rp(t.biaya), 'Biaya usaha (Pengeluaran)', t.biaya ? 'angka-merah' : '') : ''}
          ${d.rijekGudangIkut && t.biayaBarangKeluar ? kartu(`${t.barangKeluar} pcs · ${rp(t.biayaBarangKeluar)}`, 'Barang keluar (jadi biaya)', 'angka-merah') : ''}
          ${d.biayaIkut && t.transfer && t.transfer.pcs ? kartu(`${t.transfer.pcs} pcs · ${rp(t.transfer.laba)}`, 'Laba transfer stok ke perusahaan lain', t.transfer.laba < 0 ? 'angka-merah' : 'angka-hijau') : ''}
          ${d.biayaIkut && t.transfer && t.transfer.hilang ? kartu(`${t.transfer.hilang} pcs · ${rp(t.transfer.rugi)}`, 'Barang transfer tidak sampai (rugi pengirim)', 'angka-merah') : ''}
          ${d.biayaIkut ? kartu(rp(t.labaUsaha), 'Laba usaha (setelah biaya)', t.labaUsaha < 0 ? 'angka-merah' : 'angka-hijau') : ''}
        </div>
        <p class="redup kecil-teks">Rugi rijek mengikuti menu <a href="#/rijek">Barang Rijek</a>: barang yang diperbaiki atau dikembalikan ke pemasok tidak dihitung rugi, yang dijual murah dihitung selisihnya, yang dibuang atau masih menunggu keputusan dihitung penuh.${d.rijekGudangIkut ? '' : ' Rijek temuan gudang tidak ditampilkan saat laporan disaring per toko.'}<br>Biaya usaha diambil dari menu <a href="#/pengeluaran">Pengeluaran</a> pada bulan tanggal biayanya${d.rijekGudangIkut ? '' : ' (tidak ditampilkan saat laporan disaring per toko)'}. Retur baik bulan ini: ${t.returBaik} pesanan (barang kembali ke stok).
          Uang yang masih di jalan (dikirim, belum cair): <b>${d.belumCair.pesanan} pesanan, ${rp(d.belumCair.nilai)}</b> nilai jual.</p>
        <div class="kartu" ${d.pajak.aktif ? '' : 'hidden'}>
          <h2>Perkiraan pajak bulan ini</h2>
          <dl class="rinci">
            <dt>PPh final (${d.pajak.pph_final}% dari nilai jual)</dt><dd><b>${rp(d.pajak.pphFinal)}</b></dd>
            <dt>PPN (${d.pajak.ppn}%)</dt><dd>${d.pajak.pkp ? `<b>${rp(d.pajak.ppnNilai)}</b> ${d.pajak.harga_termasuk ? '(harga sudah termasuk PPN)' : '(ditambahkan di atas harga)'}` : 'tidak dipungut (bukan PKP)'}</dd>
            <dt>PPN masukan (dibayar ke pemasok)</dt><dd><b>${rp(d.pajak.ppnMasukan)}</b> <span class="redup kecil-teks">dari tagihan pemasok bulan ini</span></dd>
            ${d.pajak.pkp ? `<dt>${d.pajak.ppnKurangBayar >= 0 ? 'PPN kurang bayar' : 'PPN lebih bayar'}</dt><dd><b class="${d.pajak.ppnKurangBayar > 0 ? 'galat' : ''}">${rp(Math.abs(d.pajak.ppnKurangBayar))}</b> <span class="redup kecil-teks">PPN keluaran dikurangi PPN masukan</span></dd>` : (d.pajak.ppnMasukan ? '<dt></dt><dd class="redup kecil-teks">Usaha bukan PKP tidak bisa mengkreditkan PPN masukan, jadi PPN ini sudah dihitung sebagai bagian dari modal barang.</dd>' : '')}
          </dl>
          <p class="redup kecil-teks" style="margin:0">Hitungan kasar dari nilai jual pesanan yang cair bulan ini, memakai tarif di <a href="#/pajak-atur">Pengaturan Pajak</a>. Bukan pengganti perhitungan konsultan pajak.</p>
        </div>

        ${d.biayaIkut && d.biayaPerKategori.length ? `<div class="kartu"><h2>Biaya usaha bulan ini</h2><div class="bungkus-tabel"><table>
          <tr><th>Kategori</th><th class="kanan">Jumlah</th></tr>
          ${d.biayaPerKategori.map((k) => `<tr><td>${esc(k.nama)}</td><td class="kanan">${rp(k.jumlah)}</td></tr>`).join('')}
          <tr><td><b>Total</b></td><td class="kanan"><b>${rp(t.biaya)}</b></td></tr>
        </table></div></div>` : ''}

        <div class="kartu"><h2>Per toko</h2>
          ${d.perToko.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Toko</th><th class="kanan">Pesanan</th><th class="kanan">Nilai jual</th><th class="kanan">Potongan</th><th class="kanan">Uang cair</th><th class="kanan">Modal</th><th class="kanan">Laba kotor</th><th class="kanan">Rugi rijek</th><th class="kanan">Laba akhir</th></tr>
            ${d.perToko.map((x) => `<tr><td>${lencanaMp(x.marketplace, x.toko || 'tanpa toko')}</td><td class="kanan">${x.pesanan}</td><td class="kanan">${rp(x.nilaiJual)}</td>
              <td class="kanan">${rp(x.potongan)}</td><td class="kanan">${rp(x.cair)}</td><td class="kanan">${rp(x.hpp)}</td>
              <td class="kanan ${warna(x.laba)}">${rp(x.laba)}</td><td class="kanan">${x.rugiRijek ? rp(x.rugiRijek) : '-'}</td><td class="kanan ${warna(x.labaBersih)}"><b>${rp(x.labaBersih)}</b></td></tr>`).join('')}
          </table></div>` : '<p class="redup">Belum ada pesanan yang cair di bulan ini.</p>'}
        </div>

        <div class="kartu"><h2>Pesanan yang cair bulan ini</h2>
          ${d.pesanan.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Tanggal cair</th><th>Toko</th><th>Pesanan / Resi</th><th class="kanan">Nilai jual</th><th class="kanan">Uang cair</th><th class="kanan">Modal</th><th class="kanan">Laba</th></tr>
            ${d.pesanan.map((o) => `<tr><td>${tgl(o.cair_pada, false)}</td><td>${lencanaMp(o.marketplace, o.toko)}</td>
              <td class="mono">${esc(o.no_pesanan)}<br><span class="redup">${esc(o.resi || '-')}</span></td>
              <td class="kanan">${rp(o.total)}</td><td class="kanan">${rp(o.cair_jumlah)}</td>
              <td class="kanan">${o.modal_lengkap ? rp(o.hpp) : `<span class="galat">${o.hpp ? rp(o.hpp) : '-'} *</span>`}</td>
              <td class="kanan ${warna(o.laba)}"><b>${rp(o.laba)}</b></td></tr>`).join('')}
          </table></div>
          <p class="redup kecil-teks">* modal belum lengkap.${d.pesananLain ? ` ${d.pesananLain} pesanan lain tidak ditampilkan (sudah ikut dihitung di atas).` : ''}</p>` : '<p class="redup">Kosong.</p>'}
        </div>`;
    };

    pilihBulan.addEventListener('change', () => muat(pilihBulan.value));
    pilihToko.addEventListener('change', () => muat(pilihBulan.value));
    await muat();
  },
};
