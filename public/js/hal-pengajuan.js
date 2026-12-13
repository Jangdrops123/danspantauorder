// Pembelian > Pengajuan: permintaan beli yang menunggu persetujuan admin.
HAL.pengajuan = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const st = { status: '' };
    const WARNA = { diajukan: 's-dikirim', disetujui: 's-selesai', ditolak: 's-retur', jadi_po: 's-siap', batal: 's-batal' };

    const tampilDaftar = async () => {
      const d = await api(`/pengajuan?status=${st.status}`);
      isi.innerHTML = `
        ${kepala('Pengajuan Pembelian', 'Gudang atau produksi mengajukan barang yang perlu dibeli. Setelah disetujui admin, pengajuan dibuatkan PO.')}
        <div class="baris" style="margin-bottom:12px">${boleh('pengajuan') ? '<button class="tombol utama" id="aju-baru">+ Pengajuan baru</button>' : ''}</div>
        <div class="saring" id="saring-aju">${pilSaring([['', 'Semua'], ...Object.entries(d.status).map(([k, n]) => [k, n, d.hitung[k]])], st.status)}</div>
        <div class="kartu" id="tabel-aju">${d.baris.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Nomor</th><th>Tanggal</th><th>Diajukan oleh</th><th>Keperluan</th><th class="kanan">Jenis</th><th class="kanan">Jumlah (pcs)</th><th>Status</th><th></th></tr>
          ${d.baris.map((p) => `<tr>
            <td><b class="mono">${esc(p.nomor)}</b></td><td>${tgl(p.tanggal, false)}</td><td>${esc(p.dibuat_oleh || '')}</td><td>${esc(p.catatan || '-')}</td>
            <td class="kanan">${p.jenis}</td><td class="kanan"><b>${p.total_pcs}</b></td>
            <td>${lencanaDok(p.status, p.nama_status, WARNA)}${p.catatan_putus ? `<br><span class="redup kecil-teks">${esc(p.catatan_putus)}</span>` : ''}</td>
            <td class="kanan"><button class="tombol kecil ${p.status === 'diajukan' && admin ? 'utama' : ''}" data-buka="${p.id}">${p.status === 'diajukan' && admin ? 'Periksa' : 'Lihat'}</button></td>
          </tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada pengajuan yang cocok.</p>'}</div>`;
      document.getElementById('saring-aju').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; tampilDaftar(); } });
      document.getElementById('tabel-aju').addEventListener('click', (e) => { if (e.target.dataset.buka) tampilSatu(e.target.dataset.buka); });
      const baru = document.getElementById('aju-baru');
      if (baru) baru.onclick = tampilForm;
    };

    const tampilForm = async () => {
      const kode = await api('/beli/barang');
      isi.innerHTML = `
        ${kepala('Pengajuan pembelian baru', 'Tulis barang dan jumlah yang perlu dibeli. Harga diisi nanti saat PO dibuat.')}
        <form id="form-aju">
          <div class="kartu"><div class="baris">
            <label style="flex:0 0 200px">Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
            <label>Keperluan / alasan<input name="catatan" maxlength="300" placeholder="misalnya: stok menipis untuk promo 12.12"></label>
          </div></div>
          <div class="kartu">
            <div class="kepala-kartu"><h2>Barang yang diajukan</h2><button type="button" class="tombol kecil" id="isi-saran">Isi saran dari stok</button></div>
            <p class="redup kecil-teks">"Isi saran dari stok" menambahkan barang yang kurang untuk orderan masuk atau stoknya di bawah minimum.</p>
            <div id="isian-aju"></div>
          </div>
          <p class="galat" id="galat-aju" hidden></p>
          <div class="baris"><button class="tombol utama">Ajukan</button><button type="button" class="tombol" id="kembali-aju">Kembali</button></div>
        </form>`;
      const isian = pasangIsianBarang(document.getElementById('isian-aju'), { catatan: true, kode });
      const galat = document.getElementById('galat-aju');
      document.getElementById('kembali-aju').onclick = tampilDaftar;
      document.getElementById('isi-saran').onclick = async () => {
        galat.hidden = true;
        try {
          const s = await api('/pengajuan/saran');
          if (!s.length) throw new Error('Tidak ada barang yang kurang atau menipis saat ini.');
          isian.tambah(s);
        } catch (err) { galat.textContent = err.message; galat.hidden = false; }
      };
      let sedang = false;
      jagaForm(document.getElementById('form-aju'));
      document.getElementById('form-aju').onsubmit = async (ev) => {
        ev.preventDefault();
        if (sedang) return;
        sedang = true;
        galat.hidden = true;
        try {
          const h = await api('/pengajuan', { data: { tanggal: ev.target.tanggal.value, catatan: ev.target.catatan.value, items: isian.kumpulkan() } });
          await tampilSatu(h.id);
        } catch (err) { galat.textContent = err.message; galat.hidden = false; sedang = false; }
      };
    };

    const tampilSatu = async (id) => {
      const p = await api(`/pengajuan/${id}`);
      isi.innerHTML = `
        ${kepala(`Pengajuan ${p.nomor}`, '')}
        <div class="kartu"><div class="kepala-kartu"><h2>Rincian</h2>${lencanaDok(p.status, p.nama_status, WARNA)}</div>
          <dl class="rinci">
            <dt>Tanggal</dt><dd>${tgl(p.tanggal, false)}</dd>
            <dt>Diajukan oleh</dt><dd>${esc(p.dibuat_oleh || '-')}</dd>
            <dt>Keperluan</dt><dd>${esc(p.catatan || '-')}</dd>
            <dt>Keputusan</dt><dd>${p.diputus_pada ? `${esc(p.nama_status)} oleh ${esc(p.diputus_oleh || '-')}, ${tgl(p.diputus_pada)}${p.catatan_putus ? ` · ${esc(p.catatan_putus)}` : ''}` : '-'}</dd>
            <dt>PO</dt><dd class="mono">${esc(p.nomor_po || '-')}</dd>
          </dl></div>
        <div class="kartu"><h2>Barang</h2><div class="bungkus-tabel"><table>
          <tr><th>Kode barang</th><th class="kanan">Stok sekarang</th><th class="kanan">Diajukan</th><th>Catatan</th></tr>
          ${p.items.map((i) => `<tr><td>${kodeBerfoto(i.kode)}</td><td class="kanan">${i.stok}</td><td class="kanan"><b>${i.jumlah}</b></td><td>${esc(i.catatan || '')}</td></tr>`).join('')}
          <tr><th colspan="2">Total</th><th class="kanan">${p.total_pcs}</th><th></th></tr>
        </table></div></div>
        <p class="galat" id="galat-aju" hidden></p>
        <div class="baris">
          <button class="tombol" id="kembali-aju">Kembali ke daftar</button>
          ${p.status === 'diajukan' && admin ? '<button class="tombol hijau" id="setuju-aju">Setujui</button><button class="tombol merah" id="tolak-aju">Tolak</button>' : ''}
          ${p.status === 'disetujui' && boleh('purchase-order') ? '<button class="tombol utama" id="po-aju">Buat PO dari pengajuan ini</button>' : ''}
          ${p.status === 'diajukan' && (admin || p.dibuat_oleh === SAYA.nama) ? '<button class="tombol" id="batal-aju" style="margin-left:auto">Tarik pengajuan</button>' : ''}
        </div>`;
      const galat = document.getElementById('galat-aju');
      document.getElementById('kembali-aju').onclick = tampilDaftar;
      pasangAksi('setuju-aju', galat, async () => { await api(`/pengajuan/${p.id}/putuskan`, { data: { setuju: true } }); await tampilSatu(p.id); });
      pasangAksi('tolak-aju', galat, async () => {
        const alasan = await minta('Alasan penolakan:', { judul: 'Tolak pengajuan', ya: 'Tolak', bahaya: true, wajib: true });
        if (!alasan) return;
        await api(`/pengajuan/${p.id}/putuskan`, { data: { setuju: false, catatan: alasan } });
        await tampilSatu(p.id);
      });
      pasangAksi('batal-aju', galat, async () => { if (!await tanya('Tarik pengajuan ini?', { ya: 'Tarik', bahaya: true })) return; await api(`/pengajuan/${p.id}/batal`, { data: {} }); await tampilDaftar(); });
      const po = document.getElementById('po-aju');
      if (po) po.onclick = () => { location.hash = `#/purchase-order?pengajuan=${p.id}`; };
    };

    await tampilDaftar();
  },
};
