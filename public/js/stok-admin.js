// Alat admin di Stok Barang: pop-up "Impor / Ekspor" (barang, bundle, foto) dan daftar "SKU Menunggu".
// Dipisah dari hal-stok.js supaya berkas itu tidak membengkak.

const JENIS_IMPOR_STOK = {
  barang: { nama: 'Barang', ekspor: '/api/stok/unduh', contoh: '/api/impor/barang/contoh', terima: '.xlsx,.xls,.csv' },
  bundle: { nama: 'Bundle', ekspor: '/api/stok/bundle/unduh', contoh: '/api/impor/bundle/contoh', terima: '.xlsx,.xls,.csv' },
  foto: { nama: 'Foto (ZIP)', ekspor: '', contoh: '/api/impor/foto/contoh', terima: '.zip' },
};
const STATUS_FOTO = { cocok: ['s-siap', 'Cocok'], sku_tak_dikenal: ['s-retur', 'SKU tidak dikenal'], bukan_gambar: ['s-batal', 'Bukan gambar'] };

/** Pop-up Impor / Ekspor. `selesai` dipanggil setelah ada yang tersimpan (memuat ulang daftar). */
function bukaImporEkspor(selesai) {
  let jenis = 'barang';
  let file = null;
  bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Impor / Ekspor</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
    <div class="saring" id="pilih-jenis-impor" role="tablist">${Object.entries(JENIS_IMPOR_STOK).map(([k, j]) => `<button type="button" data-jenis="${k}" role="tab">${esc(j.nama)}</button>`).join('')}</div>
    <div id="aksi-impor"></div>
    <input type="file" id="file-impor-stok" hidden>
    <p class="galat" id="galat-dialog" hidden></p>
    <div id="hasil-impor-stok"></div>`);
  document.getElementById('batal-dialog').onclick = tutupDialog;
  const masukan = document.getElementById('file-impor-stok');
  const kotak = document.getElementById('hasil-impor-stok');
  const galat = document.getElementById('galat-dialog');
  const tampilGalat = (e) => { galat.textContent = e ? e.message : ''; galat.hidden = !e; };

  const gambarFoto = (h, tersimpan) => (tersimpan
    ? `<div class="peringatan hijau"><div><b>${h.tersimpan} foto dipasang</b>${h.dilewati ? `, ${h.dilewati} dilewati` : ''}.</div></div>`
    : (() => {
      const cocok = h.rincian.filter((r) => r.status === 'cocok').length;
      return `<div class="peringatan ${cocok === h.rincian.length ? 'biru' : 'kuning'}"><div><b>${cocok} dari ${h.rincian.length} file cocok</b> dengan SKU barang. Foto lama barang itu akan diganti. Yang tidak cocok dilewati.</div>
        ${cocok ? `<button class="tombol utama" id="simpan-impor">Pasang ${cocok} foto</button>` : ''}</div>
        <div class="bungkus-tabel" style="max-height:320px;overflow:auto"><table><tr><th>File</th><th>SKU</th><th>Status</th></tr>
        ${h.rincian.map((r) => `<tr><td>${esc(r.nama)}</td><td>${esc(r.sku || '-')}</td><td><span class="lencana ${STATUS_FOTO[r.status][0]}">${STATUS_FOTO[r.status][1]}</span></td></tr>`).join('')}</table></div>`;
    })());

  const gambarHasil = (h, tersimpan = false) => {
    kotak.innerHTML = jenis === 'foto' ? gambarFoto(h, tersimpan)
      : tulisHasilImpor(h) + (h.fotoGagal && h.fotoGagal.length ? `<div class="peringatan kuning"><div><b>${h.fotoGagal.length} foto dari Link Foto gagal diunduh</b> (baris ${h.fotoGagal.map((f) => f.baris).join(', ')}). Datanya tetap tersimpan.</div></div>` : '');
    const simpan = document.getElementById('simpan-impor');
    if (simpan) simpan.onclick = async () => {
      simpan.disabled = true; // cegah tersimpan dua kali
      simpan.textContent = 'Menyimpan…';
      try { const hasil = await api(`/impor/${jenis}/simpan`, { file }); file = null; gambarHasil(hasil, true); await selesai(); } catch (e) { tampilGalat(e); simpan.disabled = false; }
    };
  };

  const gambarAksi = () => {
    const j = JENIS_IMPOR_STOK[jenis];
    for (const b of document.querySelectorAll('#pilih-jenis-impor button')) b.setAttribute('aria-selected', b.dataset.jenis === jenis ? 'true' : 'false');
    for (const b of document.querySelectorAll('#pilih-jenis-impor button')) b.classList.toggle('aktif', b.dataset.jenis === jenis);
    document.getElementById('aksi-impor').innerHTML = `<div class="baris" style="margin:12px 0">
      <button type="button" class="tombol utama" id="mulai-impor">Impor ${esc(j.nama)}</button>
      ${j.ekspor ? `<a class="tombol" href="${j.ekspor}">Ekspor ${esc(j.nama)}</a>` : ''}
      <a class="tombol" href="${j.contoh}" download>Unduh contoh</a></div>
      <p class="redup kecil-teks">${jenis === 'foto' ? 'Satu file ZIP berisi foto; nama tiap file = Nama Barang (SKU), misalnya "Aulet Cream 40.jpg".' : 'File diperiksa dulu: Anda melihat baris yang baru, yang berubah, dan yang salah sebelum menyimpan. Baris yang salah dilewati.'}</p>`;
    masukan.accept = j.terima;
    document.getElementById('mulai-impor').onclick = () => { masukan.value = ''; masukan.click(); };
    kotak.innerHTML = '';
    tampilGalat(null);
  };
  masukan.onchange = async () => {
    if (!masukan.files[0]) return;
    file = masukan.files[0];
    tampilGalat(null);
    kotak.innerHTML = `<p class="redup">Memeriksa ${esc(file.name)}…</p>`;
    try { gambarHasil(await api(`/impor/${jenis}/periksa`, { file })); } catch (e) { kotak.innerHTML = ''; tampilGalat(e); }
  };
  document.getElementById('pilih-jenis-impor').onclick = (e) => { if (e.target.dataset.jenis) { jenis = e.target.dataset.jenis; file = null; gambarAksi(); } };
  gambarAksi();
}

/** Daftar SKU yang menunggu didaftarkan. `daftarkanManual(sku)` membuka form barang baru dengan SKU terisi. */
async function bukaDaftarTunggu(selesai, daftarkanManual) {
  const SUMBER = { pesanan: 'Pesanan', desty: 'Desty', keduanya: 'Pesanan & Desty' };
  const gambar = (daftar, pesan = '') => {
    bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">SKU Menunggu (${daftar.length})</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
      <p class="redup">SKU dari pesanan atau Desty yang belum terdaftar sebagai barang. Pesanan berisi SKU ini tidak bisa di-scan di Ambil Barang sampai SKU-nya didaftarkan.</p>
      ${pesan}
      ${daftar.length ? `<div class="baris" style="margin-bottom:8px"><button class="tombol utama" id="ambil-desty" disabled>Ambil dari Desty (<span id="jumlah-pilih-tunggu">0</span>)</button></div>
      <div class="bungkus-tabel" style="max-height:420px;overflow:auto"><table>
        <tr><th><input type="checkbox" id="pilih-semua-tunggu" aria-label="Pilih semua SKU yang punya data Desty"></th><th>SKU</th><th>Sumber</th><th class="kanan">Pesanan tertahan</th><th></th></tr>
        ${daftar.map((t) => `<tr><td>${t.ada_data_desty ? `<input type="checkbox" data-sku="${esc(t.sku)}" aria-label="Pilih ${esc(t.sku)}">` : ''}</td>
          <td><b>${esc(t.sku)}</b></td><td>${esc(SUMBER[t.sumber])}${t.ada_data_desty ? '' : '<br><span class="redup kecil-teks">tanpa data Desty</span>'}</td>
          <td class="kanan">${t.jumlah_pesanan || '-'}</td>
          <td class="kanan"><button class="tombol kecil" data-manual="${esc(t.sku)}">Daftarkan manual</button></td></tr>`).join('')}
      </table></div>` : '<p class="redup">Tidak ada SKU yang menunggu.</p>'}`);
    document.getElementById('batal-dialog').onclick = tutupDialog;
    if (!daftar.length) return;
    const centang = () => [...document.querySelectorAll('[data-sku]:checked')].map((c) => c.dataset.sku);
    const segarkan = () => { const n = centang().length; document.getElementById('jumlah-pilih-tunggu').textContent = n; document.getElementById('ambil-desty').disabled = !n; };
    document.getElementById('pilih-semua-tunggu').onchange = (e) => { for (const c of document.querySelectorAll('[data-sku]')) c.checked = e.target.checked; segarkan(); };
    for (const c of document.querySelectorAll('[data-sku]')) c.onchange = segarkan;
    for (const b of document.querySelectorAll('[data-manual]')) b.onclick = () => daftarkanManual(b.dataset.manual);
    document.getElementById('ambil-desty').onclick = async (e) => {
      const skus = centang();
      if (!await tanya(`Daftarkan ${skus.length} SKU memakai data Desty? Bundle ikut mendaftarkan barang isinya yang belum ada.`, { ya: 'Daftarkan' })) return;
      e.target.disabled = true;
      try {
        const h = await api('/stok/tunggu/desty', { data: { skus } });
        await selesai();
        gambar(await api('/stok/tunggu'), `<div class="peringatan ${h.ditolak.length ? 'kuning' : 'hijau'}"><div><b>${h.dibuat.length} SKU didaftarkan.</b>${h.ditolak.length ? ` Belum bisa: ${h.ditolak.map((x) => `${esc(x.sku)} (${esc(x.alasan)})`).join('; ')}` : ''}${h.fotoGagal ? ` ${h.fotoGagal} foto gagal diunduh.` : ''}</div></div>`);
      } catch (err) { gambar(daftar, `<div class="peringatan merah"><div>${esc(err.message)}</div></div>`); }
    };
  };
  gambar(await api('/stok/tunggu'));
}
