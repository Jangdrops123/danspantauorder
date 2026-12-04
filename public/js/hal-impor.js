// Upload Massal: memasukkan banyak data sekaligus dari file Excel / CSV, dengan file contoh untuk tiap jenis data.
HAL.impor = {
  bebas: true, // boleh dibuka semua akun; isinya disaring menurut menu yang boleh dibuka akun itu
  async muat(isi, param) {
    const jenis = await api('/impor');
    let pilih = jenis.find((j) => j.kunci === param.get('jenis') && j.bisaUpload) || null;
    let file = null;

    isi.innerHTML = `
      ${kepala('Upload Massal', 'Masukkan banyak data sekaligus dari file Excel atau CSV. Unduh file contohnya, isi, lalu upload. File diperiksa dulu sebelum disimpan; baris yang salah dilewati.')}
      <div id="daftar-impor"></div>
      <div id="kerja-impor"></div>`;
    const wadah = document.getElementById('kerja-impor');

    const gambarDaftar = () => {
      const bisa = jenis.filter((j) => j.bisaUpload);
      const lain = jenis.filter((j) => !j.bisaUpload);
      document.getElementById('daftar-impor').innerHTML = `
        <div class="kartu"><h2>Pilih data yang mau di-upload</h2>
          ${bisa.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Data</th><th>Isi</th><th></th></tr>
            ${bisa.map((j) => `<tr ${pilih && pilih.kunci === j.kunci ? 'style="background:var(--hijau-muda, #3c93)"' : ''}><td><b>${esc(j.nama)}</b></td><td class="redup">${esc(j.ket)}</td>
              <td class="kanan" style="white-space:nowrap"><a class="tombol kecil" href="/api/impor/${esc(j.kunci)}/contoh" download>Unduh contoh</a> <button class="tombol kecil utama" data-pilih="${esc(j.kunci)}">Upload</button></td></tr>`).join('')}
          </table></div>` : '<p class="redup">Akun ini belum punya akses ke menu yang bisa di-upload massal.</p>'}
        </div>
        ${lain.length ? `<div class="kartu"><h2>Upload lain yang ada di menunya sendiri</h2>
          <div class="bungkus-tabel"><table>
            ${lain.map((j) => `<tr><td><b>${esc(j.nama)}</b></td><td class="redup">${esc(j.ket)}</td>
              <td class="kanan" style="white-space:nowrap"><a class="tombol kecil" href="/api/impor/${esc(j.kunci)}/contoh" download>Unduh contoh</a>${j.menu ? ` <a class="tombol kecil" href="${esc(j.menu)}">Buka menunya</a>` : ''}</td></tr>`).join('')}
            ${boleh('unggah') ? '<tr><td><b>Orderan marketplace</b></td><td class="redup">File asli hasil download dari Shopee / TikTok; tidak perlu diubah.</td><td class="kanan"><a class="tombol kecil" href="#/unggah">Buka menunya</a></td></tr>' : ''}
            ${boleh('pencairan') ? '<tr><td><b>Pencairan marketplace</b></td><td class="redup">File laporan saldo / penghasilan asli dari marketplace.</td><td class="kanan"><a class="tombol kecil" href="#/pencairan">Buka menunya</a></td></tr>' : ''}
            ${boleh('rekonsiliasi') ? '<tr><td><b>Mutasi rekening bank</b></td><td class="redup">File mutasi asli dari internet banking.</td><td class="kanan"><a class="tombol kecil" href="#/rekonsiliasi">Buka menunya</a></td></tr>' : ''}
          </table></div></div>` : ''}`;
    };

    const gambarKerja = (hasil = null, pesan = '') => {
      if (!pilih) { wadah.innerHTML = ''; return; }
      wadah.innerHTML = `<div class="kartu"><h2>Upload: ${esc(pilih.nama)}</h2>
        <p class="redup" style="margin-top:-4px">${esc(pilih.ket)}</p>
        <div class="baris" style="align-items:center">
          <a class="tombol" href="/api/impor/${esc(pilih.kunci)}/contoh" download>1. Unduh file contoh</a>
          <button class="tombol utama" id="pilih-file-impor">2. Pilih file yang sudah diisi</button>
          <input type="file" id="file-impor" accept=".xlsx,.xls,.csv" hidden>
          <span class="redup">${file ? esc(file.name) : ''}</span>
        </div>
        <p class="galat" ${pesan ? '' : 'hidden'}>${esc(pesan)}</p>
        <div id="hasil-impor"></div>
        <details style="margin-top:14px"><summary class="redup">Kolom yang dibaca dari file</summary>
          <div class="bungkus-tabel" style="margin-top:8px"><table>
            <tr><th>Judul kolom</th><th>Wajib?</th><th>Penjelasan</th></tr>
            ${pilih.kolom.map((k) => `<tr><td><b>${esc(k.judul)}</b></td><td>${k.wajib ? 'Wajib' : '<span class="redup">boleh kosong</span>'}</td><td class="redup">${esc(k.ket)}</td></tr>`).join('')}
          </table></div>
          <p class="redup kecil-teks">Urutan kolom bebas. Kolom lain di luar daftar ini diabaikan. Baris yang masih memuat tulisan "(contoh)" tidak ikut diproses.</p>
        </details></div>`;
      const kotak = document.getElementById('hasil-impor');
      kotak.innerHTML = tulisHasilImpor(hasil, pilih.menu);
      const masukan = document.getElementById('file-impor');
      document.getElementById('pilih-file-impor').onclick = () => { masukan.value = ''; masukan.click(); };
      masukan.onchange = async () => {
        if (!masukan.files[0]) return;
        file = masukan.files[0];
        try { gambarKerja(await api(`/impor/${pilih.kunci}/periksa`, { file })); } catch (err) { gambarKerja(null, err.message); }
      };
      const simpan = document.getElementById('simpan-impor');
      if (simpan) simpan.onclick = async () => {
        simpan.disabled = true; // cegah tersimpan dua kali
        simpan.textContent = 'Menyimpan…';
        try { const h = await api(`/impor/${pilih.kunci}/simpan`, { file }); file = null; gambarKerja(h); } catch (err) { gambarKerja(null, err.message); }
      };
    };

    document.getElementById('daftar-impor').addEventListener('click', (e) => {
      const k = e.target.dataset.pilih;
      if (!k) return;
      pilih = jenis.find((j) => j.kunci === k);
      file = null;
      gambarDaftar();
      gambarKerja();
      wadah.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    gambarDaftar();
    gambarKerja();
  },
};

/**
 * Hasil periksa / simpan Upload Massal: ringkasan, rincian per baris (baru, diperbarui + yang berubah, salah + alasan),
 * dan tombol #simpan-impor selama belum disimpan. Dipakai juga oleh pop-up Impor di halaman Stok.
 */
function tulisHasilImpor(hasil, menu = '') {
  if (!hasil) return '';
  const tabelGalat = hasil.galat.length ? `<div class="bungkus-tabel"><table>
      <tr><th>Baris di file</th><th>Isi</th><th>${hasil.tersimpan ? 'Dilewati karena' : 'Masalahnya'}</th></tr>
      ${hasil.galat.map((g) => `<tr><td>${g.baris}</td><td class="redup">${esc(g.isi)}</td><td class="galat">${esc(g.pesan)}</td></tr>`).join('')}
    </table></div>${hasil.galatLain ? `<p class="redup kecil-teks">${hasil.galatLain} baris bermasalah lainnya tidak ditampilkan.</p>` : ''}` : '';
  const tulisUbah = (u) => u.map((x) => `${esc(x.kolom)}: ${esc(x.lama ?? '-')} → <b>${esc(x.baru ?? '-')}</b>`).join('<br>');
  const tabelRincian = hasil.rincian && hasil.rincian.length ? `<details ${hasil.tersimpan ? '' : 'open'}><summary class="redup">Rincian ${hasil.rincian.length} baris yang ${hasil.tersimpan ? 'tersimpan' : 'akan disimpan'}</summary>
    <div class="bungkus-tabel" style="max-height:360px;overflow:auto"><table>
      <tr><th>Baris</th><th>Status</th><th>Yang berubah</th></tr>
      ${hasil.rincian.map((r) => `<tr><td>${r.baris}</td><td><span class="lencana ${r.status === 'baru' ? 's-siap' : 's-dikirim'}">${r.status === 'baru' ? 'Baru' : 'Diperbarui'}</span></td><td class="kecil-teks">${tulisUbah(r.ubah || [])}</td></tr>`).join('')}
    </table></div></details>` : '';
  const ringkas = `${hasil.baru} baru, ${hasil.diperbarui} diperbarui, ${hasil.dilewati} dilewati`;
  if (hasil.tersimpan) {
    return `<div class="peringatan hijau"><div><b>${hasil.baru + hasil.diperbarui} baris tersimpan</b> (${ringkas}).</div>${menu ? `<a class="tombol kecil" href="${esc(menu)}">Lihat di menunya</a>` : ''}</div>
      ${tabelGalat}${tabelRincian}`;
  }
  const siap = hasil.baru + hasil.diperbarui;
  return `<div class="peringatan ${hasil.dilewati ? 'kuning' : 'biru'}"><div><b>${siap} dari ${hasil.total} baris siap disimpan</b> (${ringkas}). Belum ada yang tersimpan.${hasil.dilewati ? ' Baris yang salah akan dilewati; betulkan di file kalau ingin ikut tersimpan.' : ''}</div>
    ${siap ? `<button class="tombol utama" id="simpan-impor">Simpan ${siap} baris${hasil.dilewati ? ` (${hasil.dilewati} dilewati)` : ''}</button>` : ''}</div>
    ${tabelGalat}${tabelRincian}`;
}

/** Tautan kecil "Upload massal" untuk dipasang di halaman menu lain. */
function tombolImpor(jenis, label = 'Upload massal') {
  return `<a class="tombol" href="#/impor?jenis=${esc(jenis)}">${esc(label)}</a>`;
}
