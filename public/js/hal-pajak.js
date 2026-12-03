// Keuangan > Pajak: rekap per masa pajak (bulan) dalam satu tahun. Kertas kerja, bukan pelaporan ke pemerintah.
HAL.pajak = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    let d = null;
    isi.innerHTML = `
      ${kepala('Pajak', 'Rekap per bulan untuk menyiapkan setoran dan laporan pajak. Kertas kerja saja: tidak tersambung ke sistem pajak pemerintah.')}
      <div class="baris" style="margin-bottom:12px"><select id="tahun-pajak" style="flex:0 0 160px" aria-label="Tahun"></select></div>
      <div id="isi-pajak"></div>`;

    const gambar = () => {
      const pilih = document.getElementById('tahun-pajak');
      pilih.innerHTML = d.tahunAda.map((t) => `<option value="${esc(t)}">Tahun ${esc(t)}</option>`).join('');
      pilih.value = d.tahun;
      const p = d.pajak; const t = d.total;
      const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
      const belum = p.aktif ? '' : `<div class="peringatan kuning"><div><b>Usaha ini ditandai belum menjalankan pajak.</b> Karena itu isian PPN dan hitungan pajak disembunyikan di menu lain. Tabel di bawah hanya gambaran: berapa kira-kira pajaknya kalau nanti sudah dijalankan.</div>${admin ? '<a class="tombol kecil" href="#/profil">Ubah di Profil Perusahaan</a>' : ''}</div>`;
      const siapa = SAYA.perusahaan && SAYA.perusahaan.daftar.length > 1 ? `<p class="redup" style="margin:0 0 8px">Rekap pajak untuk: <b>${esc(d.perusahaan ? d.perusahaan.nama : 'Semua perusahaan (dijumlah)')}</b>${d.perusahaan ? ` · NPWP ${esc(d.perusahaan.npwp || 'belum diisi')}` : ' · pilih satu perusahaan di atas layar untuk rekap pajaknya sendiri'}</p>` : '';
      document.getElementById('isi-pajak').innerHTML = `${siapa}${belum}
        <div class="kisi">
          ${kartu(rp(t.omzet), `Omzet ${esc(d.tahun)} (nilai jual yang cair)`)}
          ${kartu(rp(t.pphFinal), `PPh final ${p.pph_final}% setahun`)}
          ${p.pkp ? kartu(rp(Math.abs(t.ppnKurangBayar)), t.ppnKurangBayar >= 0 ? 'PPN kurang bayar setahun' : 'PPN lebih bayar setahun', t.ppnKurangBayar > 0 ? 'angka-kuning' : '') : kartu(rp(t.ppnMasukan), 'PPN dibayar ke pemasok (bukan PKP)')}
          ${kartu(rp(d.totalSetoran), `Setoran pajak tercatat (${d.setoran.length})`)}
        </div>
        <div class="peringatan biru"><div>Status usaha: <b>${p.pkp ? 'PKP (memungut PPN)' : 'bukan PKP'}</b> · PPh final ${p.pph_final}% · PPN ${p.ppn}%${p.pkp ? ` · harga jual ${p.harga_termasuk ? 'sudah termasuk' : 'belum termasuk'} PPN` : ''}.</div>
          ${admin ? '<a class="tombol kecil" href="#/pajak-atur">Ubah di Pengaturan Pajak</a>' : ''}</div>
        <div class="kartu"><h2>Rekap per masa pajak</h2>
          <div class="bungkus-tabel"><table>
            <tr><th>Masa</th><th class="kanan">Pesanan cair</th><th class="kanan">Omzet</th><th class="kanan">Omzet kumulatif</th><th class="kanan">PPh final</th>
              ${p.pkp ? '<th class="kanan">PPN keluaran</th>' : ''}<th class="kanan">PPN masukan</th>${p.pkp ? '<th class="kanan">PPN kurang (lebih) bayar</th>' : ''}</tr>
            ${d.masa.map((m) => `<tr ${m.akanDatang ? 'style="opacity:.45"' : ''}>
              <td>${esc(m.nama)}${m.berjalan ? ' <span class="lencana s-packing">berjalan</span>' : ''}</td>
              <td class="kanan">${m.pesanan || '-'}</td><td class="kanan">${m.omzet ? rp(m.omzet) : '-'}</td><td class="kanan redup">${m.akanDatang ? '' : rp(m.omzetKumulatif)}</td>
              <td class="kanan"><b>${m.pphFinal ? rp(m.pphFinal) : '-'}</b></td>
              ${p.pkp ? `<td class="kanan">${m.ppnKeluaran ? rp(m.ppnKeluaran) : '-'}</td>` : ''}
              <td class="kanan">${m.ppnMasukan ? rp(m.ppnMasukan) : '-'}</td>
              ${p.pkp ? `<td class="kanan"><b>${m.ppnKurangBayar ? (m.ppnKurangBayar > 0 ? rp(m.ppnKurangBayar) : `(${rp(-m.ppnKurangBayar)})`) : '-'}</b></td>` : ''}
            </tr>`).join('')}
            <tr><td><b>Jumlah</b></td><td></td><td class="kanan"><b>${rp(t.omzet)}</b></td><td></td><td class="kanan"><b>${rp(t.pphFinal)}</b></td>
              ${p.pkp ? `<td class="kanan"><b>${rp(t.ppnKeluaran)}</b></td>` : ''}<td class="kanan"><b>${rp(t.ppnMasukan)}</b></td>
              ${p.pkp ? `<td class="kanan"><b>${t.ppnKurangBayar >= 0 ? rp(t.ppnKurangBayar) : `(${rp(-t.ppnKurangBayar)})`}</b></td>` : ''}</tr>
          </table></div>
          <p class="redup kecil-teks">Omzet = nilai jual pesanan yang uangnya cair pada bulan itu. PPN masukan diambil dari Tagihan Pemasok dan nota Pengeluaran yang kolom PPN-nya diisi.
            ${p.pkp ? 'Angka dalam kurung berarti lebih bayar.' : 'Usaha bukan PKP tidak menyetor PPN; PPN yang dibayar ke pemasok menjadi bagian harga barang dan biaya.'}</p>
        </div>
        <div class="kartu"><h2>Setoran pajak yang sudah dicatat</h2>
          ${d.setoran.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Tanggal</th><th>Nomor</th><th>Keterangan</th><th class="kanan">Jumlah</th></tr>
            ${d.setoran.map((s) => `<tr><td>${tgl(s.tanggal, false)}</td><td class="mono">${boleh('pengeluaran') ? `<a href="#/pengeluaran?buka=${s.id}">${esc(s.nomor)}</a>` : esc(s.nomor)}</td><td>${esc(s.keterangan || '')}</td><td class="kanan">${rp(s.jumlah)}</td></tr>`).join('')}
            <tr><td colspan="3"><b>Jumlah</b></td><td class="kanan"><b>${rp(d.totalSetoran)}</b></td></tr>
          </table></div>` : '<p class="redup">Belum ada setoran pajak yang dicatat pada tahun ini.</p>'}
          <p class="redup kecil-teks" style="margin-bottom:0">Setoran pajak dicatat di menu ${boleh('pengeluaran') ? '<a href="#/pengeluaran">Pengeluaran</a>' : 'Pengeluaran'} dengan kategori "${esc(d.kategoriSetoran)}", supaya saldo Kas & Bank ikut berkurang.</p>
        </div>
        <div class="kartu"><h2>Yang perlu diingat</h2>
          <ul class="daftar-rencana">
            <li>Angka di halaman ini adalah <b>perkiraan</b> dari data aplikasi. Sebelum menyetor, cocokkan dengan konsultan pajak atau petugas pajak.</li>
            <li>Tarif, batas omzet, dan tenggat setor / lapor ditetapkan pemerintah dan bisa berubah. Tarif di halaman ini mengikuti Pengaturan Pajak.</li>
            <li>PPh 21 karyawan belum dihitung; menunggu menu Kepegawaian.</li>
            <li>Penjualan di luar marketplace hanya ikut dihitung kalau dicatat sebagai pesanan. Uang masuk "Penjualan" di Kas & Bank belum masuk omzet di sini.</li>
          </ul>
        </div>`;
    };
    const muat = async (tahun = '') => { d = await api(`/pajak-rekap?tahun=${encodeURIComponent(tahun)}`); gambar(); };
    document.getElementById('tahun-pajak').onchange = (e) => muat(e.target.value);
    await muat();
  },
};
