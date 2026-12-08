// Riwayat Penjualan kasir: penjualan semua tanggal, dengan pelanggan dan catatannya.
// Edit (pelanggan / catatan) dan Batalkan hanya tampil untuk akun yang punya izin "Riwayat Penjualan: ubah & batalkan".
HAL['kasir-riwayat'] = {
  async muat(isi) {
    const st = { dari: hariIniTeks().slice(0, 8) + '01', sampai: '', cari: '', halaman: 1, perHalaman: perHalamanTersimpan('kasir-riwayat') };
    isi.innerHTML = `
      ${kepala('Riwayat Penjualan', 'Penjualan kasir yang sudah lewat, lengkap dengan pelanggan dan catatannya. Struk bisa dicetak ulang.')}
      <div class="baris" style="margin-bottom:12px"><input id="cari-riwayat" placeholder="Cari nomor faktur, pelanggan, catatan, kasir, atau barang…"></div>
      <div id="tgl-riwayat"></div>
      <div id="pesan-riwayat"></div>
      <div class="kartu"><div id="isi-riwayat"></div></div>`;
    let d = { jual: [], bolehUbah: false };
    const pesan = (warna, teks) => { document.getElementById('pesan-riwayat').innerHTML = `<div class="peringatan ${warna}"><div>${esc(teks)}</div></div>`; };
    const muat = async () => {
      d = await api(`/pos/riwayat?${new URLSearchParams(st)}`);
      document.getElementById('isi-riwayat').innerHTML = d.jual.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Waktu</th><th>Toko</th><th>Kasir</th><th>Barang</th><th class="kanan">Total</th><th>Bayar</th><th>Pelanggan</th><th>Catatan</th><th></th></tr>
        ${d.jual.map((j) => `<tr ${j.batal_pada ? 'style="opacity:.55"' : ''}><td class="mono">${esc(j.nomor)}</td><td>${tgl(j.waktu)}</td><td>${esc(j.toko || '')}</td><td>${esc(j.kasir || '')}</td>
          <td>${esc(j.barang || '')}</td><td class="kanan"><b>${rp(j.total)}</b></td>
          <td>${j.batal_pada ? `<span class="lencana s-batal">Dibatalkan</span><br><span class="redup kecil-teks">${esc(j.batal_alasan || '')} · ${esc(j.batal_oleh || '')}</span>` : esc(j.nama_cara)}</td>
          <td>${esc(j.pelanggan || '')}</td><td>${esc(j.catatan || '')}</td>
          <td class="kanan" style="white-space:nowrap"><button class="tombol kecil" data-struk="${j.id}">Struk</button>${d.bolehUbah && !j.batal_pada
    ? ` <button class="tombol kecil" data-ubah="${j.id}">Edit</button> <button class="tombol kecil merah" data-batal="${j.id}">Batalkan</button>` : ''}</td></tr>`).join('')}
      </table></div><div class="paginasi" id="pg-kasir-riwayat"></div>` : '<p class="redup">Tidak ada penjualan pada rentang tanggal ini.</p>';
      if (d.jual.length) pasangPaginasi(document.getElementById('pg-kasir-riwayat'), { nama: 'kasir-riwayat', total: d.total, halaman: d.halaman, perHalaman: d.perHalaman, ubah: (h, n) => { st.halaman = h; st.perHalaman = n; muat(); } });
    };

    const galat = (err) => { const g = document.getElementById('galat-dialog'); g.textContent = err.message; g.hidden = false; };
    async function tampilUbah(j) {
      // Nama yang sama persis dengan pelanggan aktif disimpan sebagai pelanggan itu; selain itu sebagai nama bebas.
      const daftar = (await api('/pelanggan')).filter((p) => p.aktif);
      bukaDialog(`<form id="form-ubah-jual">
        <h2>Ubah ${esc(j.nomor)}</h2>
        <p class="redup">${esc(j.barang || '')} · ${rp(j.total)}. Hanya pelanggan dan catatan yang berubah; stok dan uang tetap.</p>
        <label>Pelanggan <span class="redup kecil-teks">(pilih dari daftar atau ketik nama; boleh kosong)</span><input name="pelanggan" list="daftar-pelanggan-riwayat" maxlength="80" value="${esc(j.pelanggan || '')}" autocomplete="off" autofocus></label>
        <datalist id="daftar-pelanggan-riwayat">${daftar.map((p) => `<option value="${esc(p.nama)}">${esc(p.hp || '')}</option>`).join('')}</datalist>
        <label>Catatan <span class="redup kecil-teks">(tidak wajib)</span><input name="catatan" maxlength="200" value="${esc(j.catatan || '')}"></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Kembali</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      document.getElementById('form-ubah-jual').onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        const nama = f.pelanggan.value.trim();
        const p = daftar.find((x) => x.nama === nama);
        try {
          await api(`/pos/jual/${j.id}/ubah`, { data: p ? { pelanggan_id: p.id, catatan: f.catatan.value } : { pelanggan: nama, catatan: f.catatan.value } });
          tutupDialog();
          pesan('hijau', `${j.nomor} diubah.`);
          await muat();
        } catch (err) { galat(err); }
      };
    }
    function tampilBatal(j) {
      bukaDialog(`<form id="form-batal-riwayat">
        <h2>Batalkan ${esc(j.nomor)}</h2>
        <p class="redup">${esc(j.barang || '')} · ${rp(j.total)}. Stok dikembalikan dan uangnya dihapus dari kas di tanggal penjualan. Faktur tetap tersimpan dengan tanda batal.</p>
        <label>Alasan<input name="alasan" required minlength="3" maxlength="200" autofocus></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol merah">Batalkan penjualan</button><button type="button" class="tombol" id="batal-dialog">Kembali</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      document.getElementById('form-batal-riwayat').onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          await api(`/pos/jual/${j.id}/batal-riwayat`, { data: { alasan: ev.target.alasan.value } });
          tutupDialog();
          pesan('hijau', `${j.nomor} dibatalkan.`);
          await muat();
        } catch (err) { galat(err); }
      };
    }

    document.getElementById('isi-riwayat').addEventListener('click', async (e) => {
      const t = e.target.closest('[data-struk],[data-ubah],[data-batal]');
      if (!t) return;
      const j = d.jual.find((x) => String(x.id) === (t.dataset.ubah || t.dataset.batal));
      try {
        if (t.dataset.struk) cetakStruk(await api(`/pos/jual/${t.dataset.struk}`));
        else if (t.dataset.ubah) await tampilUbah(j);
        else if (t.dataset.batal) tampilBatal(j);
      } catch (err) { pesan('merah', err.message); }
    });
    let tunda;
    document.getElementById('cari-riwayat').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; st.halaman = 1; muat(); }, 300); });
    pasangSaringTanggal(document.getElementById('tgl-riwayat'), st, () => { st.halaman = 1; return muat(); });
    await muat();
  },
};
