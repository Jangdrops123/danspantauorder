// Kasir > Pelanggan: daftar pelanggan toko offline (dicari dengan nama / HP), dipakai juga di layar kasir dan laporan.

/** Dialog tambah / ubah pelanggan. `sesudah(id)` dipanggil setelah tersimpan. Ubah & nonaktifkan hanya dari halaman ini. */
function formPelanggan(p, sesudah) {
  const v = (k) => esc(p ? p[k] || '' : '');
  bukaDialog(`<form id="form-pelanggan">
    <h2>${p ? 'Ubah pelanggan' : 'Pelanggan baru'}</h2>
    <label>Nama<input name="nama" required minlength="2" maxlength="80" value="${v('nama')}" autofocus></label>
    <label>Nomor HP / WhatsApp <span class="redup kecil-teks">(tidak wajib, tidak boleh sama dengan pelanggan lain)</span><input name="hp" inputmode="tel" maxlength="30" value="${v('hp')}"></label>
    <label>Catatan <span class="redup kecil-teks">(tidak wajib)</span><input name="catatan" maxlength="200" value="${v('catatan')}"></label>
    ${p ? `<label><input type="checkbox" name="aktif" style="width:auto" ${p.aktif ? 'checked' : ''}> Pelanggan aktif (muncul di pencarian kasir)</label>` : ''}
    <p class="galat" id="galat-dialog" hidden></p>
    <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
  </form>`);
  document.getElementById('batal-dialog').onclick = tutupDialog;
  document.getElementById('form-pelanggan').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const d = { nama: f.nama.value, hp: f.hp.value, catatan: f.catatan.value };
    if (p) d.aktif = f.aktif.checked;
    try { const h = await api(p ? `/pelanggan/${p.id}` : '/pelanggan', { data: d }); tutupDialog(); await sesudah(h.id); } catch (err) { galatDiDialog(err); }
  };
}

/**
 * Pelanggan dalam bentuk yang dipahami pasangCariBarang: nama, HP sebagai "barcode".
 * Nama kembar diberi HP (atau #id) supaya tiap pelanggan tetap bisa dipilih.
 */
const pelangganUntukCari = (daftar) => daftar.map((p) => ({
  id: p.id, kode: daftar.filter((x) => x.nama.toLowerCase() === p.nama.toLowerCase()).length > 1 ? `${p.nama} (${p.hp || `#${p.id}`})` : p.nama, nama: '', barcode: p.hp,
}));

HAL.pelanggan = {
  async muat(isi) {
    let data = [];
    isi.innerHTML = `
      ${kepala('Pelanggan', 'Daftar pelanggan toko offline. Dipilih kasir saat berjualan, dan dipakai di Laporan Penjualan per Pelanggan.')}
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-pelanggan" placeholder="Cari nama atau nomor HP…">
        <button class="tombol utama" id="pelanggan-baru">+ Pelanggan</button>
      </div>
      <div class="kartu" id="tabel-pelanggan"></div>`;
    const tabel = document.getElementById('tabel-pelanggan');
    const muat = async () => {
      data = await api(`/pelanggan?cari=${encodeURIComponent(document.getElementById('cari-pelanggan').value)}`);
      const pg = potongLayar('pelanggan', data, muat);
      tabel.innerHTML = data.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Pelanggan</th><th>HP</th><th class="kanan">Transaksi</th><th class="kanan">Total belanja</th><th>Terakhir belanja</th><th></th></tr>
        ${pg.baris.map((p) => `<tr ${p.aktif ? '' : 'style="opacity:.5"'}>
          <td><b>${esc(p.nama)}</b>${p.aktif ? '' : ' <span class="lencana s-batal">Nonaktif</span>'}${p.catatan ? `<br><span class="redup kecil-teks">${esc(p.catatan)}</span>` : ''}</td>
          <td class="mono">${esc(p.hp || '-')}</td><td class="kanan">${p.transaksi}</td><td class="kanan">${p.total ? rp(p.total) : '-'}</td>
          <td>${esc(p.terakhir || '-')}</td>
          <td class="kanan"><button class="tombol kecil" data-ubah="${p.id}">Ubah</button></td>
        </tr>`).join('')}
      </table></div>${pg.html}` : '<p class="redup">Belum ada pelanggan yang cocok.</p>';
      pg.pasang();
    };
    let tunda;
    document.getElementById('cari-pelanggan').addEventListener('input', () => { clearTimeout(tunda); tunda = setTimeout(muat, 300); });
    document.getElementById('pelanggan-baru').onclick = () => formPelanggan(null, muat);
    tabel.addEventListener('click', (e) => { if (e.target.dataset.ubah) formPelanggan(data.find((p) => String(p.id) === e.target.dataset.ubah), muat); });
    await muat();
  },
};
