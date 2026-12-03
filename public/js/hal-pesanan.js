// Lacak pesanan: daftar semua pesanan dengan saringan status, dan rincian per pesanan.
HAL.pesanan = {
  async muat(isi, param) {
    const st = {
      status: param.get('status') || '',
      khusus: param.get('khusus') || '',
      marketplace: param.get('mp') || '',
      toko: param.get('toko') || '',
      cari: param.get('cari') || '',
      halaman: 1,
    };
    const [r, daftarToko] = await Promise.all([api('/ringkasan'), api('/toko')]);
    const pilihan = [
      ['', '', 'Semua', r.total],
      ['masuk', '', 'Orderan masuk', r.status.masuk],
      ['ambil', '', 'Ambil barang', r.status.ambil],
      ['packing', '', 'QC & packing', r.status.packing],
      ['siap_kirim', '', 'Siap kirim', r.status.siap_kirim],
      ['dikirim', '', 'Dikirim', r.status.dikirim],
      ['selesai', '', 'Selesai', r.status.selesai],
      ['retur', '', 'Retur', r.status.retur],
      ['batal', '', 'Cancel', r.status.batal],
      ['belum_bayar', '', 'Belum bayar', r.status.belum_bayar],
      ['', 'perlu_diajukan', 'Perlu diajukan', r.perluDiajukan],
      ['', 'klaim', 'Sudah diajukan', null],
      ['', 'tarik_paket', 'Batal, paket perlu ditarik', r.perluTarikPaket],
    ];

    isi.innerHTML = `
      ${kepala('Lacak Pesanan', `Alur: Orderan masuk → Ambil barang → QC & packing → Siap kirim → Dikirim → Selesai (uang cair). Dikirim lebih dari ${r.pengaturan.batas_hari_cair} hari tanpa cair → disarankan diajukan ke marketplace.`)}
      <div class="saring" id="saring-status">
        ${pilihan.map(([s, k, label, n]) => `<button data-status="${s}" data-khusus="${k}">${label}${n === null ? '' : `<i>${n}</i>`}</button>`).join('')}
      </div>
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-pesanan" placeholder="Cari resi, nomor pesanan, pembeli, nama produk, warna…" value="${esc(st.cari)}">
        <select id="pilih-toko" style="flex:0 0 220px">
          <option value="">Semua toko</option>
          ${DAFTAR_MP.filter((m) => daftarToko.some((t) => t.marketplace === m.kunci)).map((m) => `<option value="mp:${m.kunci}">Semua ${m.nama.startsWith('Toko') ? m.nama.toLowerCase() : `toko ${m.nama}`}</option>`).join('')}
          ${daftarToko.map((t) => `<option value="toko:${t.id}">${namaMp(t.marketplace)} · ${esc(t.nama)}</option>`).join('')}
          <option value="toko:kosong">Belum ada tokonya</option>
        </select>
      </div>
      <div class="kartu" id="tabel-pesanan"></div>`;
    document.getElementById('pilih-toko').value = st.toko ? `toko:${st.toko}` : st.marketplace ? `mp:${st.marketplace}` : '';

    const tabel = document.getElementById('tabel-pesanan');
    const muat = async () => {
      for (const b of document.querySelectorAll('#saring-status button')) {
        b.classList.toggle('aktif', b.dataset.status === st.status && b.dataset.khusus === st.khusus);
      }
      const q = new URLSearchParams(st);
      const d = await api(`/order?${q}`);
      const akhir = Math.max(1, Math.ceil(d.total / d.perHalaman));
      tabel.innerHTML = d.baris.length ? `
        <div class="bungkus-tabel"><table>
          <tr><th>Toko</th><th>Pesanan / Resi</th><th>Barang</th><th>Pembeli</th><th>Tanggal</th><th class="kanan">Nilai</th><th>Status</th></tr>
          ${d.baris.map((o) => `<tr class="bisa-klik" data-id="${o.id}">
            <td>${lencanaMp(o.marketplace, o.toko)}</td>
            <td class="mono">${esc(o.no_pesanan)}<br><span class="redup">${esc(o.resi || 'belum ada resi')}</span></td>
            <td>${esc(o.barang || '-')}</td>
            <td>${esc(o.penerima || o.pembeli || '-')}</td>
            <td>${tgl(o.waktu_pesanan, false)}</td>
            <td class="kanan">${rp(o.total)}</td>
            <td>${lencanaStatus(o)}</td>
          </tr>`).join('')}
        </table></div>
        <div class="baris" style="justify-content:space-between;margin-top:12px">
          <span class="redup kecil-teks">${d.total} pesanan · halaman ${d.halaman} dari ${akhir}</span>
          <span><button class="tombol kecil" id="sebelum" ${d.halaman <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
          <button class="tombol kecil" id="berikut" ${d.halaman >= akhir ? 'disabled' : ''}>Berikutnya ›</button></span>
        </div>` : '<p class="redup">Tidak ada pesanan yang cocok.</p>';
    };

    document.getElementById('saring-status').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      st.status = b.dataset.status; st.khusus = b.dataset.khusus; st.halaman = 1;
      muat();
    });
    document.getElementById('pilih-toko').addEventListener('change', (e) => {
      const [jenis, nilai] = e.target.value.split(':');
      st.marketplace = jenis === 'mp' ? nilai : '';
      st.toko = jenis === 'toko' ? nilai : '';
      st.halaman = 1;
      muat();
    });
    let tunda;
    document.getElementById('cari-pesanan').addEventListener('input', (e) => {
      clearTimeout(tunda);
      tunda = setTimeout(() => { st.cari = e.target.value; st.halaman = 1; muat(); }, 300);
    });
    tabel.addEventListener('click', (e) => {
      if (e.target.id === 'sebelum') { st.halaman--; return muat(); }
      if (e.target.id === 'berikut') { st.halaman++; return muat(); }
      const tr = e.target.closest('tr[data-id]');
      if (tr) bukaRincianPesanan(tr.dataset.id, muat);
    });
    await muat();
  },
};

/** Jendela rincian satu pesanan, termasuk tombol pengajuan ke marketplace. */
async function bukaRincianPesanan(id, sesudahUbah) {
  const [o, daftarVideo] = await Promise.all([api(`/order/${id}`), api(`/order/${id}/video`)]);
  const namaJenis = { packing: 'QC & packing', retur: 'Retur' };
  const videoHtml = daftarVideo.length ? `<div class="kartu daftar-video" style="margin:0 0 12px">
      <h2>Video bukti</h2>
      ${daftarVideo.map((v) => `<div style="margin-bottom:12px">
        <b>${esc(namaJenis[v.jenis] || v.jenis)}</b> · <span class="mono">${esc(v.nama_file)}</span>
        <span class="redup kecil-teks">· ${tgl(v.pada)} oleh ${esc(v.oleh || '-')} · ${(v.ukuran / 1048576).toFixed(1)} MB</span>
        <a class="tombol kecil" href="/api/video/${v.id}/file?unduh=1">Unduh</a>
        <video controls preload="none" src="/api/video/${v.id}/file"></video>
      </div>`).join('')}
    </div>` : '';
  const baris = (label, nilai) => (nilai ? `<dt>${label}</dt><dd>${nilai}</dd>` : '');
  const saran = o.perlu_diajukan ? `<div class="peringatan kuning"><div><b>Disarankan ajukan ke ${namaMp(o.marketplace)}.</b>
      ${o.status === 'retur' ? 'Pesanan ini retur tetapi barangnya belum juga datang.' : 'Pesanan ini sudah lama dikirim tetapi uangnya belum cair (kemungkinan paket hilang).'}
      Setelah diajukan, tekan tombol "Tandai sudah diajukan" di bawah.</div></div>` : '';

  bukaDialog(`
    <div class="baris" style="justify-content:space-between">
      <h2 style="margin:0">${lencanaMp(o.marketplace, o.toko)} <span class="mono">${esc(o.no_pesanan)}</span></h2>
      <button class="tombol kecil" id="tutup-rinci">Tutup</button>
    </div>
    <p style="margin-top:8px">${lencanaStatus(o)} <span class="redup kecil-teks">Status di marketplace: ${esc(o.status_mp || '-')}</span></p>
    ${saran}
    ${barangHtml(o.items)}
    <dl class="rinci">
      ${baris('Resi', `<span class="mono">${esc(o.resi || '-')}</span> ${esc(o.kurir || '')}`)}
      ${baris('Pembeli', esc([o.penerima, o.pembeli].filter(Boolean).join(' · ')))}
      ${baris('Tanggal pesan', tgl(o.waktu_pesanan))}
      ${baris('Nilai barang', rp(o.total))}
      ${o.ambil_pada ? baris('Ambil barang', `${tgl(o.ambil_pada)} oleh ${esc(o.ambil_oleh || '-')}`) : ''}
      ${o.packing_pada ? baris('QC & packing', `${tgl(o.packing_pada)} oleh ${esc(o.packing_oleh || '-')}`) : ''}
      ${o.siap_pada ? baris('Siap kirim', `${tgl(o.siap_pada)} oleh ${esc(o.siap_oleh || '-')}`) : ''}
      ${o.dikirim_pada ? baris('Diambil kurir', `${tgl(o.dikirim_pada)} (dicatat ${esc(o.dikirim_oleh || '-')})`) : ''}
      ${o.batal_gudang_pada ? baris('Paket sisa (cancel)', `${tgl(o.batal_gudang_pada)} oleh ${esc(o.batal_gudang_oleh || '-')}`) : ''}
      ${o.cair_pada ? baris('Uang cair', `${rp(o.cair_jumlah)} pada ${tgl(o.cair_pada, false)}`) : ''}
      ${o.alasan_batal ? baris('Alasan batal', esc(o.alasan_batal)) : ''}
      ${o.retur_diterima_pada ? baris('Retur diterima', `${tgl(o.retur_diterima_pada)} oleh ${esc(o.retur_oleh || '-')} — <b>${o.retur_kondisi === 'baik' ? 'BAIK' : 'RIJEK'}</b>${o.retur_catatan ? `, ${esc(o.retur_catatan)}` : ''}`) : ''}
      ${o.klaim_status ? baris('Pengajuan', `${esc(NAMA_KLAIM[o.klaim_status])}${o.klaim_catatan ? ` — ${esc(o.klaim_catatan)}` : ''}`) : ''}
    </dl>
    ${videoHtml}
    <div class="kartu" style="margin:0">
      <h2>Pengajuan ke marketplace</h2>
      <input id="catatan-klaim" placeholder="Catatan (misalnya nomor tiket / hasil pengajuan)" value="${esc(o.klaim_catatan || '')}" maxlength="300">
      <div class="baris" style="margin-top:10px">
        <button class="tombol kecil utama" data-klaim="diajukan">Tandai sudah diajukan</button>
        <button class="tombol kecil" data-klaim="diganti">Diganti marketplace</button>
        <button class="tombol kecil" data-klaim="ditolak">Ditolak</button>
        ${o.klaim_status ? '<button class="tombol kecil" data-klaim="">Hapus tanda</button>' : ''}
      </div>
    </div>`);

  const kotak = document.getElementById('isi-dialog');
  kotak.querySelector('#tutup-rinci').onclick = tutupDialog;
  for (const b of kotak.querySelectorAll('[data-klaim]')) {
    b.onclick = async () => {
      await api(`/order/${id}/klaim`, { data: { status: b.dataset.klaim, catatan: kotak.querySelector('#catatan-klaim').value } });
      if (sesudahUbah) await sesudahUbah();
      bukaRincianPesanan(id, sesudahUbah);
    };
  }
}
