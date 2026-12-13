// Keuangan > Pengeluaran: biaya usaha di luar pembelian barang, pembayarannya, dan biaya rutin bulanan.
HAL.pengeluaran = {
  async muat(isi, param) {
    const admin = SAYA.peran === 'admin';
    const st = { bulan: hariIniTeks().slice(0, 7), kategori: '', status: param.get('status') === 'terbuka' ? 'terbuka' : '', cari: '' };
    let d = { baris: [], ringkas: { perKategori: [] }, hitung: {}, kategori: [], rutin: [] };

    isi.innerHTML = `
      ${kepala('Pengeluaran', 'Biaya usaha di luar pembelian barang: gaji, iklan, sewa, listrik, kemasan, dan lainnya. Biaya di sini mengurangi laba dan saldo Kas & Bank.')}
      <div id="kartu-biaya"></div>
      <div id="rutin-biaya"></div>
      <div class="baris" style="margin-bottom:12px">
        <button class="tombol utama" id="biaya-baru">+ Catat pengeluaran</button>
        ${tombolImpor('pengeluaran')}
        ${admin ? '<button class="tombol" id="atur-rutin" style="margin-left:auto">Biaya rutin</button><button class="tombol" id="atur-kategori">Kategori</button>' : ''}
      </div>
      <div class="baris" style="margin-bottom:12px">
        <input id="saring-bulan" type="month" style="flex:0 0 190px" value="${st.bulan}" aria-label="Bulan">
        <select id="saring-kategori" style="flex:0 0 240px" aria-label="Kategori"></select>
        <input id="cari-biaya" placeholder="Cari nomor, keterangan, atau penerima…">
      </div>
      <div class="saring" id="saring-biaya"></div>
      <div class="kartu" id="tabel-biaya"></div>
      <div class="kartu" id="rinci-kategori"></div>`;
    const tabel = document.getElementById('tabel-biaya');
    const namaBulan = (b) => `${['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][Number(b.slice(5)) - 1]} ${b.slice(0, 4)}`;

    const gambar = () => {
      const r = d.ringkas;
      const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
      document.getElementById('kartu-biaya').innerHTML = `<div class="kisi">
        ${kartu(rp(r.total), `Total biaya ${st.status === 'terbuka' ? 'pada daftar ini' : esc(namaBulan(st.bulan))} (${r.jumlah} catatan)`)}
        ${kartu(rp(r.hutang), `Biaya belum dibayar (${r.jumlahHutang})`, r.jumlahHutang ? 'angka-kuning' : '')}
        ${kartu(rp(r.lewat), `Lewat jatuh tempo (${r.jumlahLewat})`, r.jumlahLewat ? 'angka-merah' : '')}
      </div>`;
      document.getElementById('rutin-biaya').innerHTML = d.rutin.length ? `<div class="peringatan biru"><div style="flex:1">
        <b>${d.rutin.length} biaya rutin bulan ini belum dicatat.</b>
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px">${d.rutin.map((x) => `<button class="tombol kecil" data-rutin="${x.id}">${esc(x.nama)} · ${rp(x.jumlah)} · tgl ${x.tanggal_hari}</button>`).join('')}</div>
        <div class="redup kecil-teks" style="margin-top:6px">Klik salah satu untuk mencatatnya. Jumlahnya bisa disesuaikan dengan tagihan yang sebenarnya.</div></div></div>` : '';
      const pilih = document.getElementById('saring-kategori');
      pilih.innerHTML = `<option value="">Semua kategori</option>${d.kategori.map((k) => `<option value="${k.id}">${esc(k.nama)}${k.aktif ? '' : ' (nonaktif)'}</option>`).join('')}`;
      pilih.value = st.kategori;
      document.getElementById('saring-biaya').innerHTML = pilSaring([['', 'Per bulan'], ['terbuka', 'Belum lunas (semua bulan)', d.hitung.terbuka], ['batal', 'Dibatalkan', d.hitung.batal]], st.status);
      const pg = potongLayar('pengeluaran', d.baris, gambar);
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th class="kanan">Jumlah</th><th class="kanan">Sisa</th><th>Status</th><th></th></tr>
        ${pg.baris.map((p) => `<tr ${p.batal ? 'style="opacity:.55"' : ''}>
          <td><b class="mono">${esc(p.nomor)}</b>${p.lampiran ? `<br><span class="redup kecil-teks">${p.lampiran} lampiran</span>` : ''}</td>
          <td>${tgl(p.tanggal, false)}</td><td>${esc(p.kategori)}</td>
          <td>${esc(p.keterangan || '')}${p.penerima ? `<br><span class="redup kecil-teks">ke ${esc(p.penerima)}</span>` : ''}${ketUntuk(p.untuk)}${p.untuk && p.bagian_saya !== p.jumlah ? ` <span class="redup kecil-teks">· bagian di sini ${rp(p.bagian_saya)}</span>` : ''}</td>
          <td class="kanan">${rp(p.jumlah)}</td>
          <td class="kanan">${p.sisa && !p.batal ? `<b>${rp(p.sisa)}</b>${p.jatuh_tempo ? `<br><span class="redup kecil-teks">tempo ${tgl(p.jatuh_tempo, false)}</span>` : ''}${p.terlambat ? `<br><span class="lencana s-retur">lewat ${p.terlambat} hari</span>` : ''}` : '-'}</td>
          <td>${lencanaDok(p.status, p.nama_status, WARNA_LUNAS)}</td>
          <td class="kanan"><button class="tombol kecil ${p.sisa && !p.batal ? 'utama' : ''}" data-buka="${p.id}">${p.sisa && !p.batal ? 'Bayar / lihat' : 'Lihat'}</button></td>
        </tr>`).join('')}
      </table></div>${pg.html}` : '<p class="redup">Belum ada pengeluaran pada pilihan ini.</p>';
      pg.pasang();
      document.getElementById('rinci-kategori').innerHTML = `<h2>Per kategori</h2>${r.perKategori.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Kategori</th><th class="kanan">Jumlah</th><th class="kanan">Bagian</th></tr>
        ${r.perKategori.map((k) => `<tr><td>${esc(k.nama)}</td><td class="kanan">${rp(k.jumlah)}</td><td class="kanan">${r.total ? Math.round((k.jumlah / r.total) * 100) : 0}%</td></tr>`).join('')}
      </table></div>` : '<p class="redup">Kosong.</p>'}`;
    };
    const muat = async () => { d = await api(`/pengeluaran?${new URLSearchParams(st)}`); gambar(); };

    // ---------- Catat pengeluaran baru (bisa berasal dari biaya rutin) ----------
    const formBaru = async (rutin = null) => {
      const akunKas = await api('/kas/pilihan');
      const aktif = d.kategori.filter((k) => k.aktif);
      bukaDialog(`<form id="form-biaya">
        <h2>${rutin ? `Catat biaya rutin: ${esc(rutin.nama)}` : 'Catat pengeluaran'}</h2>
        <div class="baris"><label>Tanggal biaya<input name="tanggal" type="date" required value="${esc(rutin && rutin.tanggal <= hariIniTeks() ? rutin.tanggal : hariIniTeks())}"></label>
          <label>Jumlah (Rp)<input name="jumlah" type="number" min="1" required value="${rutin ? rutin.jumlah : ''}" ${rutin ? '' : 'autofocus'}></label></div>
        <label>Kategori<select name="kategori_id" required>${rutin ? '' : '<option value="">— pilih kategori —</option>'}${aktif.map((k) => `<option value="${k.id}" ${rutin && rutin.kategori_id === k.id ? 'selected' : ''}>${esc(k.nama)}</option>`).join('')}</select></label>
        <label>Keterangan<input name="keterangan" required minlength="2" maxlength="200" value="${esc(rutin ? `${rutin.nama} ${namaBulan(hariIniTeks().slice(0, 7))}` : '')}" placeholder="misalnya: Listrik November, iklan Shopee minggu 2"></label>
        <label>Dibayar ke (opsional)<input name="penerima" maxlength="80" value="${esc(rutin ? rutin.penerima || '' : '')}" placeholder="misalnya: PLN, Pak Haji, Meta"></label>
        ${htmlBagi('bagi-biaya', { label: 'Biaya untuk perusahaan', kosong: rutin ? `Ikut biaya rutinnya (${rutin.untuk})` : '' })}
        <div ${PAJAK_AKTIF ? '' : 'hidden'}><div class="baris"><label>Bagian PPN di dalamnya (Rp, opsional)<input name="ppn" type="number" min="0"></label>
          <label>Nomor faktur pajak (opsional)<input name="no_faktur_pajak" maxlength="40"></label></div>
        <p class="redup kecil-teks" style="margin-top:-6px">Diisi hanya kalau notanya memuat PPN. Dipakai untuk rekap PPN masukan di menu Pajak.</p></div>
        <label>Pembayaran<select name="bayar"><option value="lunas">Sudah dibayar</option><option value="nanti">Belum dibayar (jadi hutang biaya)</option></select></label>
        <div id="bagian-lunas"><label>Dibayar dari akun<select name="akun_id">${pilihanAkunKas(akunKas)}</select></label>
          ${akunKas.length ? '' : '<p class="redup kecil-teks" style="margin-top:-6px">Belum ada akun di menu Kas & Bank, jadi biaya ini tidak mengurangi saldo mana pun.</p>'}</div>
        <div id="bagian-nanti" hidden><label>Jatuh tempo<input name="jatuh_tempo" type="date"></label>
          <p class="redup kecil-teks" style="margin-top:-6px">Biaya tetap dihitung pada bulan tanggal biayanya. Sisanya tampil di menu Hutang & Piutang sampai dibayar.</p></div>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-biaya');
      pasangBagi('bagi-biaya');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.bayar.onchange = () => {
        document.getElementById('bagian-lunas').hidden = f.bayar.value !== 'lunas';
        document.getElementById('bagian-nanti').hidden = f.bayar.value !== 'nanti';
      };
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('button');
        tombol.disabled = true; // cegah tercatat dua kali
        try {
          const h = await api('/pengeluaran', { data: { tanggal: f.tanggal.value, jumlah: f.jumlah.value, kategori_id: f.kategori_id.value, keterangan: f.keterangan.value, penerima: f.penerima.value, ppn: f.ppn.value, no_faktur_pajak: f.no_faktur_pajak.value,
            bayar: f.bayar.value, akun_id: f.akun_id.value, jatuh_tempo: f.jatuh_tempo.value, rutin_id: rutin ? rutin.id : '', bagi: nilaiBagi('bagi-biaya') } });
          st.bulan = f.tanggal.value.slice(0, 7);
          document.getElementById('saring-bulan').value = st.bulan;
          await muat();
          await bukaSatu(h.id, '', 'Tersimpan. Foto notanya bisa dilampirkan di bawah.');
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    // ---------- Satu pengeluaran: rincian, pembayaran, lampiran ----------
    const bukaSatu = async (id, pesan = '', kabar = '') => {
      const [p, lamp, akunKas] = await Promise.all([api(`/pengeluaran/${id}`), api(`/pengeluaran/${id}/lampiran`), api('/kas/pilihan')]);
      const segarkan = (galat = '') => bukaSatu(p.id, galat);
      bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Pengeluaran ${esc(p.nomor)}</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
        ${kabar ? `<div class="peringatan hijau"><div>${esc(kabar)}</div></div>` : ''}
        <dl class="rinci">
          <dt>Tanggal</dt><dd>${tgl(p.tanggal, false)}</dd>
          <dt>Kategori</dt><dd><b>${esc(p.kategori)}</b></dd>
          <dt>Keterangan</dt><dd>${esc(p.keterangan || '-')}</dd>
          <dt>Dibayar ke</dt><dd>${esc(p.penerima || '-')}</dd>
          ${banyakPerusahaan() || p.bagi.length > 1 ? `<dt>Untuk perusahaan</dt><dd>${esc(p.untuk)}</dd>` : ''}
          <dt>Jumlah</dt><dd>${rp(p.jumlah)}${p.ppn ? ` <span class="redup kecil-teks">termasuk PPN ${rp(p.ppn)}${p.no_faktur_pajak ? ` · faktur pajak ${esc(p.no_faktur_pajak)}` : ''}</span>` : ''}</dd>
          <dt>Sudah dibayar</dt><dd>${rp(p.dibayar)}</dd>
          <dt>Sisa</dt><dd><b class="${p.sisa && !p.batal ? 'galat' : ''}">${rp(p.batal ? 0 : p.sisa)}</b> ${lencanaDok(p.status, p.nama_status, WARNA_LUNAS)}
            ${p.sisa && !p.batal && p.jatuh_tempo ? `<span class="redup kecil-teks">jatuh tempo ${tgl(p.jatuh_tempo, false)}</span>` : ''}${p.terlambat ? ` <span class="lencana s-retur">lewat ${p.terlambat} hari</span>` : ''}</dd>
          <dt>Dicatat oleh</dt><dd>${esc(p.dibuat_oleh || '-')} · ${tgl(p.dibuat)}</dd>
        </dl>
        ${p.batal ? '' : '<p style="margin:0 0 6px"><button class="tombol kecil" id="ubah-biaya">Perbaiki keterangan / kategori</button></p>'}
        <h2>Pembayaran</h2>
        ${htmlPembayaran(p.pembayaran, { admin, arah: 'dari' })}
        ${!p.batal && p.sisa > 0 ? htmlFormBayar(p.sisa, akunKas) : ''}
        ${htmlLampiran(lamp, 'Lampiran nota')}
        <p class="galat" id="galat-dialog" ${pesan ? '' : 'hidden'}>${esc(pesan)}</p>
        ${admin && !p.batal ? '<p style="margin:14px 0 0"><button class="tombol merah kecil" id="batal-biaya">Batalkan pengeluaran ini</button></p>' : ''}`);
      document.getElementById('batal-dialog').onclick = () => { tutupDialog(); muat(); };
      pasangPembayaran({ urlBayar: `/pengeluaran/${p.id}/bayar`, urlHapus: (b) => `/pengeluaran/bayar/${b}/hapus`, tanyaHapus: 'Hapus catatan pembayaran ini? Uangnya kembali ke saldo akun dan sisa biaya bertambah lagi.', segarkan });
      pasangLampiran(`/pengeluaran/${p.id}/lampiran`, segarkan);
      const ubah = document.getElementById('ubah-biaya');
      if (ubah) ubah.onclick = () => formUbah(p);
      const batal = document.getElementById('batal-biaya');
      if (batal) batal.onclick = async () => {
        if (!await tanya(`Batalkan pengeluaran ini? Biayanya tidak lagi dihitung${p.dibayar ? `, dan ${rp(p.dibayar)} yang sudah dibayar kembali ke saldo akun` : ''}.`, { ya: 'Batalkan', bahaya: true })) return;
        try { await api(`/pengeluaran/${p.id}/batal`, { data: {} }); tutupDialog(); await muat(); } catch (err) { await segarkan(err.message); }
      };
    };

    const formUbah = (p) => {
      const pilihan = d.kategori.filter((k) => k.aktif || k.id === p.kategori_id);
      bukaDialog(`<form id="form-ubah-biaya">
        <h2>Perbaiki ${esc(p.nomor)}</h2>
        <p class="redup">Tanggal dan jumlah tidak bisa diubah. Kalau salah, batalkan pengeluarannya lalu catat ulang.</p>
        <label>Kategori<select name="kategori_id">${pilihan.map((k) => `<option value="${k.id}" ${k.id === p.kategori_id ? 'selected' : ''}>${esc(k.nama)}</option>`).join('')}</select></label>
        <label>Keterangan<input name="keterangan" required minlength="2" maxlength="200" value="${esc(p.keterangan || '')}"></label>
        <label>Dibayar ke<input name="penerima" maxlength="80" value="${esc(p.penerima || '')}"></label>
        ${p.sisa > 0 ? `<label>Jatuh tempo<input name="jatuh_tempo" type="date" value="${esc(p.jatuh_tempo || '')}"></label>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Kembali</button></div>
      </form>`);
      const f = document.getElementById('form-ubah-biaya');
      document.getElementById('batal-dialog').onclick = () => bukaSatu(p.id);
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const data = { kategori_id: f.kategori_id.value, keterangan: f.keterangan.value, penerima: f.penerima.value };
        if (f.jatuh_tempo) data.jatuh_tempo = f.jatuh_tempo.value;
        try { await api(`/pengeluaran/${p.id}`, { data }); await bukaSatu(p.id); } catch (err) { galatDiDialog(err); }
      };
    };

    // ---------- Kategori biaya (admin) ----------
    const aturKategori = () => {
      bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Kategori biaya</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
        <form id="form-kategori" class="baris" style="margin:12px 0"><input name="nama" required minlength="2" maxlength="40" placeholder="Nama kategori baru"><button class="tombol utama">Tambah</button></form>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="bungkus-tabel"><table>
          <tr><th>Kategori</th><th class="kanan">Dipakai</th><th></th></tr>
          ${d.kategori.map((k) => `<tr ${k.aktif ? '' : 'style="opacity:.55"'}><td>${esc(k.nama)}${k.aktif ? '' : ' <span class="redup kecil-teks">(nonaktif)</span>'}</td><td class="kanan">${k.dipakai}×</td>
            <td class="kanan"><button class="tombol kecil" data-nama-kat="${k.id}">Ganti nama</button> <button class="tombol kecil" data-aktif-kat="${k.id}">${k.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button></td></tr>`).join('')}
        </table></div>
        <p class="redup kecil-teks">Kategori yang dinonaktifkan tidak bisa dipilih lagi untuk biaya baru, tetapi catatan lamanya tetap ada.</p>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const kirim = async (url, data) => { try { await api(url, { data }); await muat(); aturKategori(); } catch (err) { galatDiDialog(err); } };
      document.getElementById('form-kategori').onsubmit = (ev) => { ev.preventDefault(); kirim('/pengeluaran/kategori', { nama: ev.target.nama.value }); };
      for (const b of document.querySelectorAll('[data-nama-kat]')) {
        b.onclick = async () => {
          const k = d.kategori.find((x) => String(x.id) === b.dataset.namaKat);
          const nama = await minta('Nama kategori:', { judul: 'Ganti nama kategori', nilai: k.nama, wajib: true });
          if (nama && nama.trim() !== k.nama) kirim(`/pengeluaran/kategori/${k.id}`, { nama, aktif: !!k.aktif });
        };
      }
      for (const b of document.querySelectorAll('[data-aktif-kat]')) {
        b.onclick = () => { const k = d.kategori.find((x) => String(x.id) === b.dataset.aktifKat); kirim(`/pengeluaran/kategori/${k.id}`, { nama: k.nama, aktif: !k.aktif }); };
      }
    };

    // ---------- Biaya rutin (admin) ----------
    const aturRutin = async (galat = '') => {
      const rutin = await api('/pengeluaran/rutin');
      bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Biaya rutin bulanan</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
        <p class="redup">Biaya yang muncul tiap bulan (sewa, internet, langganan). Tiap bulan aplikasi mengingatkan, lalu tinggal diklik untuk dicatat.</p>
        ${rutin.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Nama</th><th>Kategori</th><th class="kanan">Perkiraan</th><th>Tiap tanggal</th><th></th></tr>
          ${rutin.map((x) => `<tr ${x.aktif ? '' : 'style="opacity:.55"'}><td>${esc(x.nama)}${x.penerima ? `<br><span class="redup kecil-teks">ke ${esc(x.penerima)}</span>` : ''}${banyakPerusahaan() ? ketUntuk(x.untuk) : ''}</td><td>${esc(x.kategori)}</td>
            <td class="kanan">${rp(x.jumlah)}</td><td>${x.tanggal_hari}${x.aktif ? '' : ' · nonaktif'}</td><td class="kanan"><button class="tombol kecil" data-ubah-rutin="${x.id}">Ubah</button></td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada biaya rutin.</p>'}
        <p class="galat" id="galat-dialog" ${galat ? '' : 'hidden'}>${esc(galat)}</p>
        <p style="margin:12px 0 0"><button class="tombol utama" id="rutin-baru">+ Biaya rutin baru</button></p>`);
      document.getElementById('batal-dialog').onclick = () => { tutupDialog(); muat(); };
      document.getElementById('rutin-baru').onclick = () => formRutin(null);
      for (const b of document.querySelectorAll('[data-ubah-rutin]')) b.onclick = () => formRutin(rutin.find((x) => String(x.id) === b.dataset.ubahRutin));
    };
    const formRutin = (x) => {
      const pilihan = d.kategori.filter((k) => k.aktif || (x && k.id === x.kategori_id));
      bukaDialog(`<form id="form-rutin">
        <h2>${x ? `Ubah ${esc(x.nama)}` : 'Biaya rutin baru'}</h2>
        <label>Nama<input name="nama" required minlength="2" maxlength="80" value="${esc(x ? x.nama : '')}" placeholder="misalnya: Sewa gudang, Internet" autofocus></label>
        <label>Kategori<select name="kategori_id">${pilihan.map((k) => `<option value="${k.id}" ${x && x.kategori_id === k.id ? 'selected' : ''}>${esc(k.nama)}</option>`).join('')}</select></label>
        <div class="baris"><label>Perkiraan jumlah (Rp)<input name="jumlah" type="number" min="1" required value="${x ? x.jumlah : ''}"></label>
          <label>Tiap tanggal (1–28)<input name="tanggal_hari" type="number" min="1" max="28" required value="${x ? x.tanggal_hari : 1}"></label></div>
        <label>Dibayar ke (opsional)<input name="penerima" maxlength="80" value="${esc(x ? x.penerima || '' : '')}"></label>
        ${htmlBagi('bagi-rutin', { label: 'Biaya untuk perusahaan', awal: x ? x.bagi : null })}
        ${x ? `<label><input type="checkbox" name="aktif" style="width:auto" ${x.aktif ? 'checked' : ''}> Masih berjalan (aktif)</label>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Kembali</button></div>
      </form>`);
      const f = document.getElementById('form-rutin');
      pasangBagi('bagi-rutin');
      document.getElementById('batal-dialog').onclick = () => aturRutin();
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const data = { nama: f.nama.value, kategori_id: f.kategori_id.value, jumlah: f.jumlah.value, tanggal_hari: f.tanggal_hari.value, penerima: f.penerima.value, bagi: nilaiBagi('bagi-rutin') };
        if (x) data.aktif = f.aktif.checked;
        try { await api(x ? `/pengeluaran/rutin/${x.id}` : '/pengeluaran/rutin', { data }); await aturRutin(); } catch (err) { galatDiDialog(err); }
      };
    };

    document.getElementById('biaya-baru').onclick = () => formBaru();
    if (admin) {
      document.getElementById('atur-kategori').onclick = aturKategori;
      document.getElementById('atur-rutin').onclick = () => aturRutin();
    }
    document.getElementById('rutin-biaya').addEventListener('click', (e) => { const b = e.target.closest('[data-rutin]'); if (b) formBaru(d.rutin.find((x) => String(x.id) === b.dataset.rutin)); });
    document.getElementById('saring-bulan').addEventListener('change', (e) => { if (e.target.value) { st.bulan = e.target.value; muat(); } });
    document.getElementById('saring-kategori').addEventListener('change', (e) => { st.kategori = e.target.value; muat(); });
    document.getElementById('saring-biaya').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });
    let tunda;
    document.getElementById('cari-biaya').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
    tabel.addEventListener('click', (e) => { if (e.target.dataset.buka) bukaSatu(e.target.dataset.buka); });

    await muatBagi();
    await muat();
    const buka = parseInt(param.get('buka'), 10);
    if (buka) { history.replaceState(null, '', '#/pengeluaran'); try { await bukaSatu(buka); } catch (err) { beritahu(err.message); } }
  },
};
