// Keuangan > Laporan Keuangan: Laba Rugi, Neraca, dan Arus Kas untuk satu bulan atau satu tahun.
HAL['laporan-keuangan'] = {
  async muat(isi) {
    const st = { periode: hariIniTeks().slice(0, 7), tab: 'laba' };
    let d = null;
    const NAMA = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const namaBulan = (b) => `${NAMA[Number(b.slice(5)) - 1]} ${b.slice(0, 4)}`;
    const tglId = (t) => t.split('-').reverse().join('-');
    // Angka minus ditulis dalam kurung, seperti kebiasaan laporan keuangan.
    const angka = (n) => (n < 0 ? `(${rp(-n)})` : rp(n));

    isi.innerHTML = `
      ${kepala('Laporan Keuangan', 'Laba Rugi, Neraca, dan Arus Kas. Laba Rugi dan Neraca dihitung dari Buku Besar; Arus Kas dari mutasi Kas & Bank.')}
      <div class="baris" style="margin-bottom:12px">
        <select id="pilih-periode" style="flex:0 0 260px" aria-label="Periode"></select>
        <button class="tombol" id="cetak-laporan" style="margin-left:auto">Cetak</button>
      </div>
      <div class="saring" id="tab-laporan"></div>
      <div id="isi-laporan"></div>`;
    const wadah = document.getElementById('isi-laporan');

    /** Tabel laporan dua kolom angka: periode ini dan pembandingnya. `baris` = [[label, kini, lalu, gaya]]. */
    const tabel = (kepalaKini, kepalaLalu, baris, cetak = false) => `<${cetak ? 'table' : 'div class="bungkus-tabel"><table'}>
      <tr><th></th><th class="kanan">${esc(kepalaKini)}</th>${kepalaLalu ? `<th class="kanan">${esc(kepalaLalu)}</th>` : ''}</tr>
      ${baris.map(([label, kini, lalu, gaya]) => {
        if (gaya === 'judul') return `<tr><td colspan="${kepalaLalu ? 3 : 2}"><b>${esc(label)}</b></td></tr>`;
        const tebal = gaya === 'total' ? ['<b>', '</b>'] : ['', ''];
        return `<tr><td ${gaya === 'total' ? '' : 'style="padding-left:24px"'}>${tebal[0]}${esc(label)}${tebal[1]}</td><td class="kanan">${tebal[0]}${kini === null ? '' : angka(kini)}${tebal[1]}</td>
          ${kepalaLalu ? `<td class="kanan redup">${lalu === null || lalu === undefined ? '' : angka(lalu)}</td>` : ''}</tr>`;
      }).join('')}
    </table>${cetak ? '' : '</div>'}`;

    /** Gabungkan baris akun dua periode menurut kode + nama. */
    const gabung = (kini, lalu) => {
      const peta = new Map();
      for (const b of kini) peta.set(b.kode + b.nama, [b.nama, b.jumlah, 0]);
      for (const b of lalu) { const k = b.kode + b.nama; if (peta.has(k)) peta.get(k)[2] = b.jumlah; else peta.set(k, [b.nama, 0, b.jumlah]); }
      return [...peta.values()];
    };

    const barisLaba = () => {
      const a = d.labaRugi; const b = d.labaRugiSebelum;
      return [
        ['Pendapatan', null, null, 'judul'], ...gabung(a.pendapatan, b.pendapatan),
        ...gabung(a.potongan, b.potongan).map(([n, x, y]) => [`Dikurangi: ${n}`, -x, -y]),
        ['Penjualan bersih', a.penjualanBersih, b.penjualanBersih, 'total'],
        ['Beban pokok penjualan', null, null, 'judul'], ...gabung(a.hpp, b.hpp),
        ['Laba kotor', a.labaKotor, b.labaKotor, 'total'],
        ['Beban usaha', null, null, 'judul'], ...gabung(a.beban, b.beban),
        ['Jumlah beban usaha', a.totalBeban, b.totalBeban, 'total'],
        ['LABA BERSIH', a.labaBersih, b.labaBersih, 'total'],
      ];
    };
    const barisNeraca = () => {
      const a = d.neraca; const b = d.neracaSebelum;
      return [
        ['Aset', null, null, 'judul'], ...gabung(a.aset, b.aset), ['Jumlah aset', a.totalAset, b.totalAset, 'total'],
        ['Kewajiban', null, null, 'judul'], ...gabung(a.kewajiban, b.kewajiban), ['Jumlah kewajiban', a.totalKewajiban, b.totalKewajiban, 'total'],
        ['Modal', null, null, 'judul'], ...gabung(a.modal, b.modal), ['Jumlah modal', a.totalModal, b.totalModal, 'total'],
        ['JUMLAH KEWAJIBAN + MODAL', a.totalKewajiban + a.totalModal, b.totalKewajiban + b.totalModal, 'total'],
      ];
    };
    const barisKas = () => {
      const k = d.arusKas;
      return [
        ['Saldo kas & bank awal periode', k.saldoAwal, null, 'total'],
        ['Kegiatan usaha (operasi)', null, null, 'judul'], ...k.operasi.map((b) => [b.nama, b.jumlah, null]), ['Kas bersih dari kegiatan usaha', k.totalOperasi, null, 'total'],
        ['Pendanaan (modal & pinjaman)', null, null, 'judul'], ...k.pendanaan.map((b) => [b.nama, b.jumlah, null]), ['Kas bersih dari pendanaan', k.totalPendanaan, null, 'total'],
        ...(k.antar && k.antar.length ? [['Dengan perusahaan lain (bukan kegiatan usaha)', null, null, 'judul'], ...k.antar.map((b) => [b.nama, b.jumlah, null]), ['Kas bersih dengan perusahaan lain', k.totalAntar, null, 'total']] : []),
        ...(k.akunBaru.length ? [['Akun baru dicatat', null, null, 'judul'], ...k.akunBaru.map((b) => [b.nama, b.jumlah, null])] : []),
        ['Kenaikan (penurunan) kas', k.kenaikan, null, 'total'],
        ['SALDO KAS & BANK AKHIR PERIODE', k.saldoAkhir, null, 'total'],
      ];
    };
    const judulNeraca = () => [`per ${tglId(d.neraca.sampai)}`, `per ${tglId(d.neracaSebelum.sampai)}`];

    const gambar = () => {
      const pilih = document.getElementById('pilih-periode');
      pilih.innerHTML = `<optgroup label="Per tahun">${d.tahunAda.map((t) => `<option value="${t}">Tahun ${t}</option>`).join('')}</optgroup>
        <optgroup label="Per bulan">${d.bulanAda.map((b) => `<option value="${b}">${namaBulan(b)}</option>`).join('')}</optgroup>`;
      pilih.value = d.periode.kunci;
      // Tab "Gabungan" hanya untuk direktur / admin, kalau perusahaannya lebih dari satu.
      const bisaGabungan = !!(SAYA.perusahaan && SAYA.perusahaan.semua && SAYA.perusahaan.daftar.length > 1);
      document.getElementById('tab-laporan').innerHTML = `${SAYA.perusahaan && SAYA.perusahaan.daftar.length > 1 ? `<p class="redup" style="margin:0 0 8px;flex-basis:100%">Laporan untuk: <b>${esc(d.perusahaan ? d.perusahaan.nama : 'Semua perusahaan (dijumlah apa adanya)')}</b></p>` : ''}${pilSaring([['laba', 'Laba Rugi'], ['toko', 'Laba per toko'], ['neraca', 'Neraca'], ['kas', 'Arus Kas'], ...(bisaGabungan ? [['gabungan', 'Gabungan (direktur)']] : [])], st.tab)}`;
      const c = d.catatan;
      if (st.tab === 'gabungan') {
        gambarGabungan();
      } else if (st.tab === 'laba') {
        wadah.innerHTML = `<div class="kartu"><h2>Laba Rugi · ${esc(d.periode.nama)}</h2>${tabel(d.periode.nama, d.sebelum.nama, barisLaba())}
          <p class="redup kecil-teks">Penjualan marketplace diakui saat uangnya cair, sama dengan menu Laba Penjualan. Biaya diakui pada tanggal biayanya walaupun belum dibayar.</p></div>`;
      } else if (st.tab === 'toko') {
        const jumlah = (k) => d.perToko.reduce((s, t) => s + t[k], 0);
        wadah.innerHTML = `<div class="kartu"><h2>Laba per toko · ${esc(d.periode.nama)}</h2>
          ${d.perToko.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Toko</th><th class="kanan">Pesanan</th><th class="kanan">Nilai jual</th><th class="kanan">Potongan</th><th class="kanan">Modal</th><th class="kanan">Rugi rijek</th><th class="kanan">Laba</th><th class="kanan">Bagian</th></tr>
            ${d.perToko.map((t) => `<tr><td>${lencanaMp(t.marketplace, t.toko || 'tanpa toko')}</td><td class="kanan">${t.pesanan}</td><td class="kanan">${rp(t.nilaiJual)}</td><td class="kanan">${rp(t.potongan)}</td>
              <td class="kanan">${rp(t.hpp)}</td><td class="kanan">${t.rugiRijek ? rp(t.rugiRijek) : '-'}</td><td class="kanan"><b>${angka(t.labaBersih)}</b></td><td class="kanan">${jumlah('nilaiJual') ? Math.round((t.nilaiJual / jumlah('nilaiJual')) * 100) : 0}%</td></tr>`).join('')}
            <tr><td><b>Jumlah</b></td><td class="kanan"><b>${jumlah('pesanan')}</b></td><td class="kanan"><b>${rp(jumlah('nilaiJual'))}</b></td><td class="kanan"><b>${rp(jumlah('potongan'))}</b></td><td class="kanan"><b>${rp(jumlah('hpp'))}</b></td><td class="kanan"><b>${rp(jumlah('rugiRijek'))}</b></td><td class="kanan"><b>${angka(jumlah('labaBersih'))}</b></td><td></td></tr>
          </table></div>` : '<p class="redup">Belum ada pesanan yang cair pada periode ini.</p>'}
          <p class="redup kecil-teks">Laba per toko = uang cair − modal barang − rugi retur rijek toko itu. Biaya usaha dan rijek temuan gudang tidak dibagi ke toko, jadi jumlahnya lebih besar daripada laba bersih di tab Laba Rugi.</p></div>`;
      } else if (st.tab === 'neraca') {
        const [kini, lalu] = judulNeraca();
        wadah.innerHTML = `<div class="kartu"><h2>Neraca · ${esc(kini)}</h2>
          ${d.neraca.seimbang ? '' : '<div class="peringatan merah"><div><b>Neraca tidak seimbang.</b> Ini tidak seharusnya terjadi; mohon laporkan.</div></div>'}
          ${tabel(kini, lalu, barisNeraca())}</div>
          <div class="kartu"><h2>Catatan</h2>
            <dl class="rinci">
              <dt>Persediaan di buku</dt><dd>${angka(c.persediaanBuku)} <span class="redup kecil-teks">saat ini</span></dd>
              <dt>Nilai stok gudang</dt><dd>${angka(c.nilaiStok)} <span class="redup kecil-teks">jumlah stok × modal, saat ini</span></dd>
              <dt>Selisih</dt><dd><b class="${c.selisihPersediaan ? 'galat' : ''}">${angka(c.selisihPersediaan)}</b></dd>
              <dt>Piutang marketplace</dt><dd>${rp(c.piutangMarketplace)} <span class="redup kecil-teks">${c.pesananBelumCair} pesanan terkirim belum cair; belum masuk Neraca karena penjualan diakui saat cair</span></dd>
            </dl>
            <p class="redup kecil-teks" style="margin:0">Persediaan di buku bertambah dari Tagihan Pemasok dan berkurang oleh HPP serta rugi rijek. Selisih dengan stok gudang biasanya berasal dari stok awal yang belum dibukukan, barang datang tanpa tagihan, atau hasil stok opname.
              ${boleh('buku-besar') ? 'Samakan dengan <a href="#/buku-besar">jurnal manual</a>: untuk stok awal, debit Persediaan barang dan kredit Saldo awal.' : 'Minta akuntan menyamakannya dengan jurnal manual di Buku Besar.'}</p>
          </div>`;
      } else {
        wadah.innerHTML = `<div class="kartu"><h2>Arus Kas · ${esc(d.periode.nama)}</h2>${tabel(d.periode.nama, '', barisKas())}
          <p class="redup kecil-teks">Uang yang benar-benar masuk dan keluar di semua akun Kas & Bank. Transfer antar akun tidak dihitung.</p></div>`;
      }
    };
    // Laporan gabungan: tiap perusahaan berdampingan, kolom "dikeluarkan" (transaksi antar perusahaan), lalu gabungan.
    let g = null;
    const gambarGabungan = async () => {
      wadah.innerHTML = '<p class="redup">Memuat…</p>';
      try {
        if (!g || g.periode.kunci !== d.periode.kunci) g = await api(`/laporan-gabungan?periode=${encodeURIComponent(d.periode.kunci)}`);
      } catch (err) { wadah.innerHTML = `<div class="peringatan merah"><div>${esc(err.message)}</div></div>`; return; }
      const P = g.perusahaan;
      const sel = (n, tebal) => `<td class="kanan">${n ? (tebal ? `<b>${angka(n)}</b>` : angka(n)) : ''}</td>`;
      const baris = (b) => `<tr><td style="padding-left:24px">${b.kode ? `<span class="mono redup kecil-teks">${esc(b.kode)}</span> ` : ''}${esc(b.nama)}${b.catatan ? `<br><span class="redup kecil-teks">${esc(b.catatan)}</span>` : ''}</td>
        ${P.map((p) => sel(b.per[p.id])).join('')}<td class="kanan ${b.keluar ? 'galat' : ''}">${b.keluar ? angka(b.keluar) : ''}</td>${sel(b.gabungan, true)}</tr>`;
      const total = (r) => `<tr style="border-top:2px solid var(--garis, #8884)"><td><b>${esc(r.nama)}</b></td>${P.map((p) => sel(r.per[p.id], true)).join('')}<td class="kanan ${r.keluar ? 'galat' : ''}">${r.keluar ? angka(r.keluar) : ''}</td>${sel(r.gabungan, true)}</tr>`;
      const judul = (t) => `<tr><td colspan="${P.length + 3}" style="padding-top:12px"><b>${t}</b></td></tr>`;
      const kepalaTabel = `<tr><th>Akun</th>${P.map((p) => `<th class="kanan">${esc(p.nama)}</th>`).join('')}<th class="kanan">Dikeluarkan</th><th class="kanan">Gabungan</th></tr>`;
      const L = g.labaRugi; const N = g.neraca;
      wadah.innerHTML = `
        <div class="peringatan biru"><div>Tiap perusahaan berdampingan. Kolom <b>Dikeluarkan</b> memuat transaksi di antara perusahaan sendiri (hutang-piutang antar perusahaan dan penjualan antar perusahaan sebesar modalnya), supaya angka gabungan tidak terhitung dua kali. Untung transfer stok tetap dihitung sebagai laba perusahaan yang punya barang.</div></div>
        ${g.antar.length ? `<div class="kisi">${g.antar.map((a) => `<div class="angka ${a.jumlah ? 'angka-kuning' : ''}"><b>${rp(a.jumlah)}</b><span>${esc(a.debitur)} berhutang ke ${esc(a.kreditur)}</span></div>`).join('')}</div>` : ''}
        <div class="kartu"><h2>Laba Rugi gabungan · ${esc(g.periode.nama)}</h2><div class="bungkus-tabel"><table>${kepalaTabel}
          ${judul('Pendapatan')}${L.pendapatan.map(baris).join('')}${total(L.totalPendapatan)}
          ${L.potongan.length ? `${judul('Potongan penjualan')}${L.potongan.map(baris).join('')}${total(L.totalPotongan)}` : ''}
          ${judul('Beban pokok penjualan')}${L.hpp.map(baris).join('')}${total(L.totalHpp)}${total(L.labaKotor)}
          ${judul('Beban usaha')}${L.beban.map(baris).join('')}${total(L.totalBeban)}${total(L.labaBersih)}
        </table></div></div>
        <div class="kartu"><h2>Neraca gabungan · per ${esc(tglId(g.periode.sampai))}</h2>
          ${N.antarSeimbang ? '' : '<div class="peringatan merah"><div><b>Piutang dan hutang antar perusahaan tidak sama besar.</b> Ini tidak seharusnya terjadi; mohon laporkan.</div></div>'}
          <div class="bungkus-tabel"><table>${kepalaTabel}
          ${judul('Aset')}${N.aset.map(baris).join('')}${total(N.totalAset)}
          ${judul('Kewajiban')}${N.kewajiban.map(baris).join('')}${total(N.totalKewajiban)}
          ${judul('Modal')}${N.modal.map(baris).join('')}${total(N.totalModal)}
        </table></div></div>`;
    };
    const muat = async () => { d = await api(`/laporan-keuangan?periode=${encodeURIComponent(st.periode)}`); gambar(); };

    document.getElementById('pilih-periode').onchange = (e) => { st.periode = e.target.value; muat(); };
    document.getElementById('tab-laporan').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.tab = b.dataset.saring; gambar(); } });
    document.getElementById('cetak-laporan').onclick = () => {
      const [kini, lalu] = judulNeraca();
      cetakDokumen(`Laporan Keuangan ${d.periode.nama}`, `
        <h2 style="font-size:15px;margin:14px 0 0">Laba Rugi · ${esc(d.periode.nama)}</h2>${tabel(d.periode.nama, d.sebelum.nama, barisLaba(), true)}
        <h2 style="font-size:15px;margin:22px 0 0">Neraca · ${esc(kini)}</h2>${tabel(kini, lalu, barisNeraca(), true)}
        <h2 style="font-size:15px;margin:22px 0 0">Arus Kas · ${esc(d.periode.nama)}</h2>${tabel(d.periode.nama, '', barisKas(), true)}`);
    };
    await muat();
  },
};
