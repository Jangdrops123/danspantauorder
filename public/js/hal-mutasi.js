// Riwayat keluar-masuk stok seluruh barang (buku mutasi), terbaru di atas.
HAL.mutasi = {
  async muat(isi, param) {
    const st = { cari: param.get('cari') || '', jenis: '', dari: '', sampai: '', halaman: 1, perHalaman: perHalamanTersimpan('mutasi') };
    isi.innerHTML = `
      ${kepala('Riwayat Keluar-Masuk', 'Setiap perubahan stok tercatat di sini: barang masuk, diambil untuk pesanan, kembali dari paket sisa atau retur, barang rijek, dan koreksi.')}
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-mutasi" placeholder="Cari kode barang atau nomor resi…" value="${esc(st.cari)}">
        <select id="jenis-mutasi" style="flex:0 0 240px">
          <option value="">Semua kejadian</option>
          <option value="masuk">Barang masuk</option>
          <option value="keluar">Diambil untuk pesanan</option>
          <option value="manual">Keluar manual</option>
          <option value="kasir">Terjual di kasir</option>
          <option value="kembali">Kembali (paket sisa / retur baik)</option>
          <option value="opname">Hitung fisik / koreksi</option>
          <option value="rijek">Barang rijek</option>
          <option value="pemasok">Retur ke pemasok</option>
          <option value="transfer">Transfer antar perusahaan</option>
        </select>
      </div>
      <div id="tgl-mutasi"></div>
      <div class="kartu" id="tabel-mutasi"></div>`;

    const tabel = document.getElementById('tabel-mutasi');
    const muat = async () => {
      const d = await api(`/stok/mutasi?${new URLSearchParams(st)}`);
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Waktu</th><th>Barang</th><th>Kejadian</th><th class="kanan">Jumlah</th><th>Catatan / resi</th><th>Oleh</th></tr>
        ${d.baris.map((m) => `<tr>
          <td>${tgl(m.pada)}</td><td>${kodeBerfoto(m.kode)}${semuaPerusahaanDibuka() && m.perusahaan ? `<br><span class="redup kecil-teks">${esc(m.perusahaan)}</span>` : ''}</td><td>${esc(NAMA_MUTASI[m.jenis] || m.jenis)}</td>
          <td class="kanan"><b class="${m.jumlah < 0 ? 'galat' : ''}" style="${m.jumlah > 0 ? 'color:var(--hijau-terang)' : ''}">${m.jumlah > 0 ? '+' : ''}${m.jumlah}</b></td>
          <td class="mono">${esc(m.catatan || '')}</td><td>${esc(m.oleh || 'otomatis')}</td>
        </tr>`).join('')}
      </table></div>
      <div class="paginasi" id="pg-mutasi"></div>` : '<p class="redup">Belum ada catatan yang cocok.</p>';
      if (d.baris.length) pasangPaginasi(document.getElementById('pg-mutasi'), { nama: 'mutasi', total: d.total, halaman: d.halaman, perHalaman: d.perHalaman, ubah: (h, n) => { st.halaman = h; st.perHalaman = n; muat(); } });
    };

    let tunda;
    document.getElementById('cari-mutasi').addEventListener('input', (e) => {
      clearTimeout(tunda);
      tunda = setTimeout(() => { st.cari = e.target.value; st.halaman = 1; muat(); }, 300);
    });
    document.getElementById('jenis-mutasi').addEventListener('change', (e) => { st.jenis = e.target.value; st.halaman = 1; muat(); });
    pasangSaringTanggal(document.getElementById('tgl-mutasi'), st, () => { st.halaman = 1; return muat(); });
    await muat();
  },
};
