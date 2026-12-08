// Pembelian > Pemasok.
HAL.pemasok = {
  async muat(isi) {
    let data = [];
    isi.innerHTML = `
      ${kepala('Pemasok', 'Daftar pemasok bahan dan barang, beserta kontak, rekening, dan termin pembayarannya.')}
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-pemasok" placeholder="Cari nama pemasok, kontak, atau telepon…">
        <button class="tombol utama" id="pemasok-baru">+ Pemasok</button>
        ${tombolImpor('pemasok')}
      </div>
      <div class="kartu" id="tabel-pemasok"></div>`;
    const tabel = document.getElementById('tabel-pemasok');

    const muat = async () => {
      data = await api(`/pemasok?cari=${encodeURIComponent(document.getElementById('cari-pemasok').value)}`);
      const pg = potongLayar('pemasok', data, muat);
      tabel.innerHTML = data.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Pemasok</th><th>Kontak</th><th class="kanan">Termin</th><th class="kanan">PO</th><th class="kanan">Total pembelian</th><th class="kanan">Hutang</th><th></th></tr>
        ${pg.baris.map((p) => `<tr ${p.aktif ? '' : 'style="opacity:.5"'}>
          <td><b>${esc(p.nama)}</b>${p.aktif ? '' : ' <span class="lencana s-batal">Nonaktif</span>'}${p.alamat ? `<br><span class="redup kecil-teks">${esc(p.alamat)}</span>` : ''}</td>
          <td>${esc(p.kontak || '-')}${p.telepon ? `<br><span class="mono kecil-teks">${esc(p.telepon)}</span>` : ''}</td>
          <td class="kanan">${p.termin_hari ? `${p.termin_hari} hari` : 'tunai'}</td>
          <td class="kanan">${p.jumlah_po}</td><td class="kanan">${p.total_beli ? rp(p.total_beli) : '-'}</td>
          <td class="kanan">${p.hutang > 0 ? `<b class="galat">${rp(p.hutang)}</b>` : '-'}</td>
          <td class="kanan"><button class="tombol kecil" data-ubah="${p.id}">Ubah</button></td>
        </tr>`).join('')}
      </table></div>${pg.html}` : '<p class="redup">Belum ada pemasok yang cocok.</p>';
      pg.pasang();
    };

    const form = (p) => {
      const v = (k) => esc(p ? p[k] || '' : '');
      bukaDialog(`<form id="form-pemasok">
        <h2>${p ? `Ubah pemasok` : 'Pemasok baru'}</h2>
        <label>Nama pemasok<input name="nama" required minlength="2" maxlength="80" value="${v('nama')}" autofocus></label>
        <div class="baris"><label>Nama kontak<input name="kontak" maxlength="60" value="${v('kontak')}"></label>
          <label>Telepon / WhatsApp<input name="telepon" maxlength="30" value="${v('telepon')}"></label></div>
        <label>Email (opsional)<input name="email" type="email" maxlength="80" value="${v('email')}"></label>
        <label>Alamat<input name="alamat" maxlength="200" value="${v('alamat')}"></label>
        <label>Rekening (bank, nomor, atas nama)<input name="rekening" maxlength="120" value="${v('rekening')}" placeholder="misalnya: BCA 1234567890 a.n. CV Sol Jaya"></label>
        <label>Termin pembayaran (hari setelah tagihan; 0 = tunai)<input name="termin_hari" type="number" min="0" max="365" value="${p ? p.termin_hari : 0}"></label>
        <label>Catatan (opsional)<input name="catatan" maxlength="300" value="${v('catatan')}"></label>
        ${p ? `<label><input type="checkbox" name="aktif" style="width:auto" ${p.aktif ? 'checked' : ''}> Pemasok masih dipakai (aktif)</label>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      document.getElementById('form-pemasok').onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        const d = Object.fromEntries(['nama', 'kontak', 'telepon', 'email', 'alamat', 'rekening', 'termin_hari', 'catatan'].map((k) => [k, f[k].value]));
        if (p) d.aktif = f.aktif.checked;
        try { await api(p ? `/pemasok/${p.id}` : '/pemasok', { data: d }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); }
      };
    };

    let tunda;
    document.getElementById('cari-pemasok').addEventListener('input', () => { clearTimeout(tunda); tunda = setTimeout(muat, 300); });
    document.getElementById('pemasok-baru').onclick = () => form(null);
    tabel.addEventListener('click', (e) => { if (e.target.dataset.ubah) form(data.find((p) => String(p.id) === e.target.dataset.ubah)); });
    await muat();
  },
};
