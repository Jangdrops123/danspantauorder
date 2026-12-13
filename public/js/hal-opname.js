// Gudang > Stok Opname: hitung fisik dengan persetujuan admin sebelum stok dikoreksi.
HAL.opname = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const LENCANA = { hitung: 's-dikirim', menunggu: 's-packing', selesai: 's-selesai', batal: 's-batal' };
    const lencana = (o) => `<span class="lencana ${LENCANA[o.status] || ''}">${esc(o.nama_status)}</span>`;
    const tanda = (n) => (n > 0 ? `+${n}` : String(n));
    const st = { dari: '', sampai: '', status: '' };

    // ---------- Daftar sesi ----------
    const tampilDaftar = async () => {
      const d = await api(`/opname?${new URLSearchParams(st)}`);
      isi.innerHTML = `
        ${kepala('Stok Opname', 'Hitung fisik berkala. Petugas menghitung tanpa melihat angka di sistem, lalu admin memeriksa selisihnya sebelum stok dikoreksi.')}
        <div class="baris" style="margin-bottom:12px">
          <select id="status-opname" style="flex:0 0 230px"><option value="">Semua status</option><option value="hitung">Sedang dihitung</option><option value="menunggu">Menunggu persetujuan</option><option value="selesai">Selesai</option><option value="batal">Dibatalkan</option></select>
          ${admin ? '<button class="tombol utama" id="opname-baru">+ Mulai opname baru</button>' : ''}
          <a class="tombol" href="/api/opname/contoh">Contoh file impor</a>
        </div>
        <div id="tgl-opname"></div>
        <div class="kartu">${d.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Nomor</th><th>Tanggal</th><th>Cakupan</th><th class="kanan">Sudah dihitung</th><th class="kanan">Berselisih</th><th>Status</th><th>Dibuat oleh</th><th></th></tr>
          ${d.map((o) => `<tr>
            <td><b class="mono">${esc(o.nomor)}</b></td><td>${tgl(o.tanggal, false)}</td><td>${esc(o.cakupan || '')}${o.catatan ? `<br><span class="redup kecil-teks">${esc(o.catatan)}</span>` : ''}</td>
            <td class="kanan">${o.sudah_dihitung} / ${o.jumlah_barang}</td><td class="kanan">${o.berselisih === undefined ? '-' : o.berselisih}</td>
            <td>${lencana(o)}</td><td>${esc(o.dibuat_oleh || '')}</td>
            <td class="kanan"><button class="tombol kecil ${o.status === 'hitung' || (admin && o.status === 'menunggu') ? 'utama' : ''}" data-buka="${o.id}">${o.status === 'hitung' ? 'Isi hitungan' : o.status === 'menunggu' && admin ? 'Periksa' : 'Lihat'}</button></td>
          </tr>`).join('')}
        </table></div>` : `<p class="redup">${st.dari || st.sampai || st.status ? 'Tidak ada sesi opname yang cocok dengan saringan.' : `Belum ada sesi opname.${admin ? '' : ' Admin yang memulai sesi baru.'}`}</p>`}</div>`;
      isi.querySelector('.kartu').addEventListener('click', (e) => { if (e.target.dataset.buka) tampilSesi(e.target.dataset.buka); });
      const pilihStatus = document.getElementById('status-opname');
      pilihStatus.value = st.status;
      pilihStatus.onchange = () => { st.status = pilihStatus.value; tampilDaftar(); };
      pasangSaringTanggal(document.getElementById('tgl-opname'), st, tampilDaftar);
      const baru = document.getElementById('opname-baru');
      if (baru) baru.onclick = async () => {
        const lokasi = (await api('/lokasi')).filter((l) => l.aktif && l.jumlah_barang);
        bukaDialog(`<form id="form-opname">
          <h2>Mulai opname baru</h2>
          <p class="redup">Angka stok di sistem dipotret saat sesi dimulai. Barang tetap boleh keluar-masuk selama penghitungan; koreksinya tetap benar.</p>
          <label>Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
          <label>Yang dihitung<select name="cakupan"><option value="semua">Semua barang aktif</option>${lokasi.length ? '<option value="lokasi">Satu lokasi / rak saja</option>' : ''}</select></label>
          <label id="baris-lokasi" hidden>Lokasi<select name="lokasi_id">${lokasi.map((l) => `<option value="${l.id}">${esc(l.kode)} (${l.jumlah_barang} barang)</option>`).join('')}</select></label>
          <label>Catatan (opsional)<input name="catatan" maxlength="300" placeholder="misalnya: opname akhir bulan"></label>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Mulai</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
        </form>`);
        const f = document.getElementById('form-opname');
        f.cakupan.onchange = () => { document.getElementById('baris-lokasi').hidden = f.cakupan.value !== 'lokasi'; };
        document.getElementById('batal-dialog').onclick = tutupDialog;
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          try {
            const h = await api('/opname', { data: { tanggal: f.tanggal.value, cakupan: f.cakupan.value, lokasi_id: f.lokasi_id.value, catatan: f.catatan.value } });
            tutupDialog();
            tampilSesi(h.id);
          } catch (err) { galatDiDialog(err); }
        };
      };
    };

    // ---------- Satu sesi ----------
    const tampilSesi = async (id) => {
      const o = await api(`/opname/${id}`);
      const r = o.ringkas;
      const menghitung = o.status === 'hitung';
      const nilai = r.nilai_selisih !== undefined;
      const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
      const barisTabel = (i) => `<tr data-kode="${esc(i.kode.toLowerCase())}" data-belum="${i.hitung === null ? 1 : 0}" data-selisih="${i.selisih ? 1 : 0}">
        <td class="mono">${esc(i.lokasi || '-')}</td><td>${kodeBerfoto(i.kode)}</td>
        ${o.terbuka ? `<td class="kanan">${i.stok_sistem}</td>` : ''}
        <td class="kanan">${menghitung ? `<input type="number" min="0" data-barang="${i.barang_id}" value="${i.hitung === null ? '' : i.hitung}" style="width:110px;text-align:right" aria-label="Hasil hitung ${esc(i.kode)}">` : (i.hitung === null ? '<span class="redup">tidak dihitung</span>' : `<b>${i.hitung}</b>`)}</td>
        ${o.terbuka ? `<td class="kanan">${i.selisih === null ? '-' : `<b class="${i.selisih < 0 ? 'galat' : ''}" style="${i.selisih > 0 ? 'color:var(--hijau-terang)' : ''}">${i.selisih === 0 ? 'cocok' : tanda(i.selisih)}</b>`}</td>` : ''}
        ${o.terbuka && nilai ? `<td class="kanan">${i.nilai_selisih ? rp(i.nilai_selisih) : '-'}</td>` : ''}
        ${menghitung ? '' : `<td>${esc(i.dihitung_oleh || '')}</td>`}</tr>`;
      const kepalaTabel = `<tr><th>Lokasi</th><th>Barang</th>${o.terbuka ? '<th class="kanan">Stok sistem</th>' : ''}<th class="kanan">Hasil hitung</th>${o.terbuka ? '<th class="kanan">Selisih</th>' : ''}${o.terbuka && nilai ? '<th class="kanan">Nilai selisih</th>' : ''}${menghitung ? '' : '<th>Dihitung oleh</th>'}</tr>`;

      isi.innerHTML = `
        ${kepala(`Stok Opname ${o.nomor}`, `${o.cakupan || ''} · ${tgl(o.tanggal, false)}${o.catatan ? ` · ${o.catatan}` : ''}`)}
        <div class="kisi">
          ${kartu(`${r.dihitung} / ${r.barang}`, 'Barang sudah dihitung', r.belum ? 'angka-kuning' : 'angka-hijau')}
          ${o.terbuka ? kartu(r.berselisih, 'Barang berselisih', r.berselisih ? 'angka-merah' : 'angka-hijau') : ''}
          ${o.terbuka ? kartu(`+${r.lebih}`, 'Lebih dari sistem (pcs)') : ''}
          ${o.terbuka ? kartu(`-${r.kurang}`, 'Kurang dari sistem (pcs)', r.kurang ? 'angka-merah' : '') : ''}
          ${o.terbuka && nilai ? kartu(rp(r.nilai_selisih), 'Nilai selisih (modal)', r.nilai_selisih < 0 ? 'angka-merah' : '') : ''}
        </div>
        ${menghitung && !o.terbuka ? '<div class="peringatan biru"><div>Isi jumlah barang yang benar-benar ada di rak. Angka stok di sistem sengaja tidak ditampilkan supaya hasil hitung tidak terpengaruh.</div></div>' : ''}
        ${o.status === 'menunggu' && !admin ? '<div class="peringatan kuning"><div>Hasil hitung sudah diajukan dan sedang menunggu persetujuan admin.</div></div>' : ''}
        ${o.status === 'menunggu' && admin && r.belum ? `<div class="peringatan kuning"><div><b>${r.belum} barang tidak dihitung.</b> Stok barang itu tidak akan diubah.</div></div>` : ''}
        <div class="baris" style="margin-bottom:12px">
          <input id="cari-opname" placeholder="Cari kode barang…">
          <select id="saring-opname" style="flex:0 0 220px"><option value="">Semua barang</option><option value="belum">Belum dihitung</option>${o.terbuka ? '<option value="selisih">Yang berselisih saja</option>' : ''}</select>
        </div>
        <div class="kartu"><div class="bungkus-tabel"><table><thead>${kepalaTabel}</thead><tbody id="badan-opname">${o.items.map(barisTabel).join('')}</tbody></table></div></div>
        <p class="galat" id="galat-opname" hidden></p><p id="info-opname" class="redup"></p>
        <div class="baris">
          <button class="tombol" id="kembali-opname">Kembali ke daftar</button>
          <button class="tombol" id="cetak-opname">${menghitung ? 'Cetak lembar hitung' : 'Cetak hasil'}</button>
          <a class="tombol" href="/api/opname/${o.id}/unduh">Export Excel</a>
          ${menghitung ? '<button class="tombol" id="impor-opname">Impor hasil hitung</button><input type="file" id="file-opname" accept=".xlsx,.xls,.csv" hidden>' : ''}
          ${menghitung ? '<button class="tombol utama" id="simpan-opname">Simpan hitungan</button><button class="tombol hijau" id="ajukan-opname">Selesai menghitung, ajukan</button>' : ''}
          ${o.status === 'menunggu' && admin ? '<button class="tombol hijau" id="setujui-opname">Setujui & koreksi stok</button><button class="tombol" id="ulang-opname">Minta hitung ulang</button>' : ''}
          ${admin && (menghitung || o.status === 'menunggu') ? '<button class="tombol merah" id="batal-opname" style="margin-left:auto">Batalkan sesi</button>' : ''}
        </div>`;

      const badan = document.getElementById('badan-opname');
      const galat = document.getElementById('galat-opname');
      const infoTeks = document.getElementById('info-opname');
      const gagal = (err) => { galat.textContent = err.message; galat.hidden = false; };
      const saringBaris = () => {
        const kata = document.getElementById('cari-opname').value.trim().toLowerCase();
        const s = document.getElementById('saring-opname').value;
        for (const tr of badan.children) {
          const input = tr.querySelector('input');
          const belum = input ? input.value === '' : tr.dataset.belum === '1';
          tr.hidden = !!((kata && !tr.dataset.kode.includes(kata)) || (s === 'belum' && !belum) || (s === 'selisih' && tr.dataset.selisih !== '1'));
        }
      };
      document.getElementById('cari-opname').addEventListener('input', saringBaris);
      document.getElementById('saring-opname').addEventListener('change', saringBaris);
      document.getElementById('kembali-opname').onclick = tampilDaftar;
      document.getElementById('cetak-opname').onclick = () => cetakDokumen(`${menghitung ? 'Lembar Hitung' : 'Hasil'} Stok Opname ${o.nomor}`, `
        <dl><dt>Tanggal</dt><dd>${tgl(o.tanggal, false)}</dd><dt>Cakupan</dt><dd>${esc(o.cakupan || '')}</dd><dt>Status</dt><dd>${esc(o.nama_status)}</dd></dl>
        <table><tr><th>No</th><th>Lokasi</th><th>Barang</th>${menghitung ? '<th class="kosong">Hasil hitung</th><th class="kosong">Catatan</th>' : '<th class="kanan">Sistem</th><th class="kanan">Hitung</th><th class="kanan">Selisih</th>'}</tr>
        ${o.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.lokasi || '-')}</td><td>${kodeBerfoto(i.kode)}</td>
          ${menghitung ? '<td></td><td></td>' : `<td class="kanan">${i.stok_sistem ?? ''}</td><td class="kanan">${i.hitung ?? '-'}</td><td class="kanan">${i.selisih === null || i.selisih === undefined ? '-' : tanda(i.selisih)}</td>`}</tr>`).join('')}</table>
        <div class="ttd"><div>Dihitung oleh</div><div>Diperiksa oleh</div><div>Disetujui oleh</div></div>`);

      // Impor hasil hitung dari Excel: hitungan yang sudah diketik disimpan dulu supaya tidak tertimpa data lama saat layar dimuat ulang.
      const fileOpname = document.getElementById('file-opname');
      if (fileOpname) {
        document.getElementById('impor-opname').onclick = () => fileOpname.click();
        fileOpname.onchange = async () => {
          const file = fileOpname.files[0];
          fileOpname.value = '';
          if (!file) return;
          galat.hidden = true;
          try {
            await simpan();
            const h = await api(`/opname/${o.id}/unggah`, { file });
            await tampilSesi(o.id);
            const pesan = [`${h.terisi} barang terisi dari file.`];
            if (h.kosong) pesan.push(`${h.kosong} baris tanpa hasil hitung dilewati.`);
            if (h.jumlahTidakAda) pesan.push(`${h.jumlahTidakAda} kode bukan bagian sesi ini: ${h.tidakAda.join(', ')}${h.jumlahTidakAda > h.tidakAda.length ? ', …' : ''}.`);
            if (h.jumlahSalah) pesan.push(`${h.jumlahSalah} hasil hitung bukan angka bulat: ${h.salah.join(', ')}${h.jumlahSalah > h.salah.length ? ', …' : ''}.`);
            document.getElementById('info-opname').textContent = pesan.join(' ');
          } catch (err) { gagal(err); }
        };
      }

      let belumDisimpan = false; // hasil hitung diketik tapi belum disimpan
      badan.addEventListener('input', () => { belumDisimpan = true; });
      jagaIsian(() => belumDisimpan && badan.isConnected);
      const simpan = async () => {
        const baris = [...badan.querySelectorAll('input[data-barang]')].map((x) => ({ barang_id: Number(x.dataset.barang), hitung: x.value === '' ? null : Number(x.value) }));
        await api(`/opname/${o.id}/hitung`, { data: { baris } });
        belumDisimpan = false;
      };
      const tombol = (idTombol, kerja) => { const t = document.getElementById(idTombol); if (t) t.onclick = async () => { galat.hidden = true; t.disabled = true; try { await kerja(); } catch (err) { gagal(err); } t.disabled = false; }; };
      tombol('simpan-opname', async () => { await simpan(); infoTeks.textContent = `Hitungan tersimpan pukul ${new Date().toLocaleTimeString('id-ID')}.`; });
      tombol('ajukan-opname', async () => {
        await simpan();
        const belum = [...badan.querySelectorAll('input[data-barang]')].filter((x) => x.value === '').length;
        if (!await tanya(`${belum ? `${belum} barang belum dihitung dan tidak akan dikoreksi.\n` : ''}Ajukan hasil hitung ke admin? Setelah diajukan, angka tidak bisa diubah kecuali admin meminta hitung ulang.`, { ya: 'Ajukan' })) return;
        await api(`/opname/${o.id}/ajukan`, { data: {} });
        await tampilSesi(o.id);
      });
      tombol('setujui-opname', async () => {
        if (!await tanya(`Setujui opname ini? Stok ${r.berselisih} barang akan dikoreksi sesuai hasil hitung. Tindakan ini tidak bisa dibatalkan.`, { ya: 'Setujui' })) return;
        await api(`/opname/${o.id}/setujui`, { data: {} });
        await tampilSesi(o.id);
      });
      tombol('ulang-opname', async () => { await api(`/opname/${o.id}/kembalikan`, { data: {} }); await tampilSesi(o.id); });
      tombol('batal-opname', async () => {
        if (!await tanya('Batalkan sesi opname ini? Stok tidak berubah.', { ya: 'Batalkan', bahaya: true })) return;
        await api(`/opname/${o.id}/batal`, { data: {} });
        await tampilDaftar();
      });
    };

    await tampilDaftar();
  },
};
