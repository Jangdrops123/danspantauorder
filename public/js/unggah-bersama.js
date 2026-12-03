// Kotak upload yang dipakai halaman "Upload Order" dan "Pencairan".
function pasangKotakUnggah(wadah, { url, judul, keterangan, hasilHtml, sesudah, isian }) {
  wadah.innerHTML = `
    <div class="jatuhkan" tabindex="0">
      <b>${esc(judul)}</b>
      <span class="redup">${esc(keterangan)}</span>
      <input type="file" accept=".xlsx,.xls,.csv" hidden>
    </div>
    <div class="hasil-unggah"></div>`;
  const kotak = wadah.querySelector('.jatuhkan');
  const input = wadah.querySelector('input');
  const hasil = wadah.querySelector('.hasil-unggah');

  async function kirim(file) {
    if (!file) return;
    let tambahan = {};
    try {
      // `isian` boleh menolak (melempar pesan) kalau ada yang belum dipilih, misalnya toko.
      if (isian) tambahan = isian(file) || {};
    } catch (e) {
      hasil.innerHTML = `<div class="peringatan merah" style="margin-top:12px"><div>${esc(e.message)}</div></div>`;
      input.value = '';
      return;
    }
    hasil.innerHTML = `<div class="peringatan biru" style="margin-top:12px">Membaca <b>${esc(file.name)}</b>…</div>`;
    try {
      const d = await api(url, { file, isian: tambahan });
      hasil.innerHTML = `<div style="margin-top:12px">${hasilHtml(d, file.name)}</div>`;
      if (sesudah) sesudah(d);
    } catch (e) {
      hasil.innerHTML = `<div class="peringatan merah" style="margin-top:12px"><div><b>File ditolak:</b> ${esc(e.message)}</div></div>`;
    }
    input.value = '';
  }

  kotak.addEventListener('click', () => input.click());
  kotak.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => kirim(input.files[0]));
  kotak.addEventListener('dragover', (e) => { e.preventDefault(); kotak.classList.add('diatas'); });
  kotak.addEventListener('dragleave', () => kotak.classList.remove('diatas'));
  kotak.addEventListener('drop', (e) => { e.preventDefault(); kotak.classList.remove('diatas'); kirim(e.dataTransfer.files[0]); });
}

function tabelRiwayatUnggah(baris, kolomBaru, kolomUbah) {
  if (!baris.length) return '<p class="redup">Belum ada file yang di-upload.</p>';
  return `<div class="bungkus-tabel"><table>
    <tr><th>Waktu</th><th>Toko</th><th>File</th><th class="kanan">Baris</th><th class="kanan">${esc(kolomBaru)}</th><th class="kanan">${esc(kolomUbah)}</th><th>Oleh</th></tr>
    ${baris.map((u) => `<tr>
      <td>${tgl(u.pada)}</td><td>${lencanaMp(u.marketplace, u.toko)}</td><td>${esc(u.nama_file)}</td>
      <td class="kanan">${u.baris}</td><td class="kanan">${u.baru}</td><td class="kanan">${u.diperbarui}</td><td>${esc(u.oleh)}</td>
    </tr>`).join('')}
  </table></div>`;
}
