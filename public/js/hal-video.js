// Video Bukti: daftar semua rekaman QC & packing dan retur, bisa dicari lewat nomor resi.
HAL.video = {
  async muat(isi, param) {
    const st = { jenis: param.get('jenis') || '', cari: param.get('cari') || '', halaman: 1 };
    const ringkas = await api('/video-ringkasan');
    const ukuran = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${(b / 1048576).toFixed(1)} MB`);
    const lama = (d) => `${String(Math.floor(d / 60)).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`;

    isi.innerHTML = `
      ${kepala('Video Bukti', `Rekaman webcam saat QC & packing dan saat memeriksa barang retur. Tersimpan ${ringkas.jumlah} video, ${ukuran(ringkas.ukuran)}.`)}
      <div class="saring" id="saring-video">
        <button data-jenis="">Semua</button><button data-jenis="packing">QC &amp; packing</button><button data-jenis="retur">Retur</button>
      </div>
      <div class="baris" style="margin-bottom:12px"><input id="cari-video" placeholder="Cari nomor resi atau nomor pesanan…" value="${esc(st.cari)}"></div>
      <div class="kartu" id="tabel-video"></div>`;

    const tabel = document.getElementById('tabel-video');
    const muat = async () => {
      for (const b of document.querySelectorAll('#saring-video button')) b.classList.toggle('aktif', b.dataset.jenis === st.jenis);
      const d = await api(`/video-daftar?${new URLSearchParams(st)}`);
      const akhir = Math.max(1, Math.ceil(d.total / d.perHalaman));
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Waktu</th><th>Jenis</th><th>File</th><th>Toko</th><th>Pesanan</th><th class="kanan">Lama</th><th class="kanan">Ukuran</th><th>Oleh</th><th></th></tr>
        ${d.baris.map((v) => `<tr>
          <td>${tgl(v.pada)}</td>
          <td><span class="lencana ${v.jenis === 'retur' ? 's-retur' : 's-packing'}">${v.jenis === 'retur' ? 'Retur' : 'QC & packing'}</span></td>
          <td class="mono">${esc(v.nama_file)}</td>
          <td>${lencanaMp(v.marketplace, v.toko)}</td>
          <td class="mono">${esc(v.no_pesanan)}</td>
          <td class="kanan">${lama(v.durasi)}</td><td class="kanan">${ukuran(v.ukuran)}</td><td>${esc(v.oleh || '-')}</td>
          <td class="kanan" style="white-space:nowrap">
            <button class="tombol kecil utama" data-putar="${v.id}" data-nama="${esc(v.nama_file)}">Putar</button>
            <a class="tombol kecil" href="/api/video/${v.id}/file?unduh=1">Unduh</a>
            <button class="tombol kecil" data-pesanan="${v.order_id}">Pesanan</button>
          </td>
        </tr>`).join('')}
      </table></div>
      <div class="baris" style="justify-content:space-between;margin-top:12px">
        <span class="redup kecil-teks">${d.total} video · halaman ${d.halaman} dari ${akhir}</span>
        <span><button class="tombol kecil" id="v-sebelum" ${d.halaman <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
        <button class="tombol kecil" id="v-berikut" ${d.halaman >= akhir ? 'disabled' : ''}>Berikutnya ›</button></span>
      </div>` : '<p class="redup">Belum ada video. Video direkam otomatis di tab "QC & Packing" dan di menu Retur saat kamera dinyalakan.</p>';
    };

    document.getElementById('saring-video').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      st.jenis = b.dataset.jenis; st.halaman = 1;
      muat();
    });
    let tunda;
    document.getElementById('cari-video').addEventListener('input', (e) => {
      clearTimeout(tunda);
      tunda = setTimeout(() => { st.cari = e.target.value; st.halaman = 1; muat(); }, 300);
    });
    tabel.addEventListener('click', (e) => {
      const t = e.target;
      if (t.id === 'v-sebelum') { st.halaman--; return muat(); }
      if (t.id === 'v-berikut') { st.halaman++; return muat(); }
      if (t.dataset.pesanan) return bukaRincianPesanan(t.dataset.pesanan);
      if (t.dataset.putar) {
        bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 class="mono" style="margin:0">${esc(t.dataset.nama)}</h2><button class="tombol kecil" id="tutup-video">Tutup</button></div>
          <div class="daftar-video"><video controls autoplay src="/api/video/${Number(t.dataset.putar)}/file"></video></div>`);
        document.getElementById('tutup-video').onclick = tutupDialog;
      }
    });
    // Video berhenti saat jendelanya ditutup.
    document.getElementById('dialog').onclose = () => {
      const v = document.querySelector('#isi-dialog video');
      if (v) v.pause();
    };
    await muat();
  },
};
