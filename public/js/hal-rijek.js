// Gudang > Barang Rijek: barang cacat / rusak dan tindak lanjutnya.
HAL.rijek = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const st = { status: 'baru', sumber: '', cari: '', dari: '', sampai: '' };
    let d = { baris: [], ringkas: {}, sumber: {}, tindak: {}, bolehNilai: false };
    const LENCANA = { baru: 's-dikirim', diperbaiki: 's-selesai', dijual_murah: 's-siap', retur_pemasok: 's-packing', dibuang: 's-batal' };

    isi.innerHTML = `
      ${kepala('Barang Rijek', 'Barang cacat atau rusak: dari retur pembeli (masuk otomatis), temuan QC, rusak di gudang, atau cacat dari pemasok. Tiap barang diputuskan nasibnya.')}
      <div id="kartu-rijek"></div>
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-rijek" placeholder="Cari kode barang, nomor, resi, atau alasan…">
        <select id="sumber-rijek" style="flex:0 0 220px"></select>
        <button class="tombol utama" id="rijek-baru">+ Catat barang rijek</button>
      </div>
      <div id="tgl-rijek"></div>
      <div class="saring" id="saring-rijek"></div>
      <div class="kartu" id="tabel-rijek"></div>`;
    const tabel = document.getElementById('tabel-rijek');

    const gambar = () => {
      const r = d.ringkas;
      const kartu = (k, label, kelas = '') => `<div class="angka ${r[k].pcs && kelas ? kelas : ''}"><b>${r[k].pcs}</b><span>${label}</span>${d.bolehNilai && r[k].nilai ? `<div class="ket">${rp(r[k].nilai)}</div>` : ''}</div>`;
      document.getElementById('kartu-rijek').innerHTML = `<div class="kisi">
        ${kartu('baru', 'Menunggu keputusan (pcs)', 'angka-kuning')}
        ${kartu('diperbaiki', 'Diperbaiki, kembali ke stok', 'angka-hijau')}
        ${kartu('dijual_murah', 'Dijual murah')}
        ${kartu('retur_pemasok', 'Dikembalikan ke pemasok')}
        ${kartu('dibuang', 'Dibuang / dimusnahkan', 'angka-merah')}
      </div>`;
      document.getElementById('saring-rijek').innerHTML = pilSaring([['', 'Semua'], ...Object.entries(d.tindak).map(([k, n]) => [k, n, r[k].catatan])], st.status);
      const pilihSumber = document.getElementById('sumber-rijek');
      pilihSumber.innerHTML = `<option value="">Semua sumber</option>${Object.entries(d.sumber).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}`;
      pilihSumber.value = st.sumber;
      const pg = potongLayar('rijek', d.baris, gambar);
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Tanggal</th><th>Barang</th><th class="kanan">Jumlah</th>${d.bolehNilai ? '<th class="kanan">Nilai (modal)</th>' : ''}<th>Sumber</th><th>Alasan</th><th>Status</th><th></th></tr>
        ${pg.baris.map((x) => `<tr>
          <td class="mono">${esc(x.nomor)}</td><td>${tgl(x.tanggal, false)}</td><td>${kodeBerfoto(x.kode)}</td><td class="kanan"><b>${x.jumlah}</b></td>
          ${d.bolehNilai ? `<td class="kanan">${x.total_nilai ? rp(x.total_nilai) : '-'}</td>` : ''}
          <td>${esc(x.nama_sumber)}${x.referensi ? `<br><span class="redup kecil-teks mono">${esc(x.referensi)}</span>` : ''}</td>
          <td>${esc(x.alasan || '')}</td>
          <td><span class="lencana ${LENCANA[x.status] || ''}">${esc(x.nama_status)}</span>${x.tindak_pada ? `<br><span class="redup kecil-teks">${tgl(x.tindak_pada, false)} · ${esc(x.tindak_oleh || '')}${x.tindak_catatan ? ` · ${esc(x.tindak_catatan)}` : ''}${x.status === 'dijual_murah' && x.hasil !== null && x.hasil !== undefined ? ` · laku ${rp(x.hasil)}` : ''}</span>` : ''}</td>
          <td class="kanan" style="white-space:nowrap">
            <button class="tombol kecil" data-foto="${x.id}">Foto${x.foto ? ` (${x.foto})` : ''}</button>
            ${x.status === 'baru' ? `<button class="tombol kecil utama" data-tindak="${x.id}">Tindak lanjut</button>` : ''}
            ${admin && x.status !== 'baru' ? `<button class="tombol kecil" data-batal="${x.id}">Batalkan</button>` : ''}
            ${admin && x.status === 'baru' && x.sumber !== 'retur' ? `<button class="tombol kecil" data-hapus="${x.id}">Hapus</button>` : ''}
          </td>
        </tr>`).join('')}
      </table></div>${pg.html}` : '<p class="redup">Tidak ada catatan yang cocok.</p>';
      pg.pasang();
    };
    const muat = async () => { d = await api(`/rijek?${new URLSearchParams(st)}`); gambar(); };
    pasangSaringTanggal(document.getElementById('tgl-rijek'), st, muat);

    let tunda;
    document.getElementById('cari-rijek').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
    document.getElementById('sumber-rijek').addEventListener('change', (e) => { st.sumber = e.target.value; muat(); });
    document.getElementById('saring-rijek').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });

    document.getElementById('rijek-baru').onclick = async () => {
      const barang = await api('/rijek/barang');
      bukaDialog(`<form id="form-rijek">
        <h2>Catat barang rijek</h2>
        <p class="redup">Untuk barang cacat yang ditemukan di gudang. Stok bagus langsung berkurang sejumlah ini. Retur pembeli yang rijek tidak perlu dicatat di sini, sudah masuk otomatis dari menu Retur.</p>
        <label>Kode barang<input name="kode" required maxlength="80" autofocus placeholder="Cari SKU / barcode, lalu Enter"></label>
        <div class="baris"><label>Jumlah (pcs)<input name="jumlah" type="number" min="1" required></label>
          <label>Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label></div>
        <label>Sumber<select name="sumber">${Object.entries(d.sumber).filter(([k]) => k !== 'retur').map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
        <label>Alasan / jenis kerusakan<input name="alasan" required minlength="3" maxlength="300" placeholder="misalnya: lem sol lepas, jahitan miring"></label>
        <label>Referensi (opsional)<input name="referensi" maxlength="80" placeholder="nomor barang masuk, nama pemasok, dll."></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const fr = document.getElementById('form-rijek');
      pasangCariBarang(fr.kode, { barang: () => barang, pilih: (b) => { fr.kode.value = b.kode; fr.jumlah.focus(); } });
      document.getElementById('form-rijek').onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        const tombolSimpan = f.querySelector('button');
        tombolSimpan.disabled = true; // cegah klik dobel mengurangi stok dua kali
        try {
          await api('/rijek', { data: { kode: f.kode.value, jumlah: Number(f.jumlah.value), tanggal: f.tanggal.value, sumber: f.sumber.value, alasan: f.alasan.value, referensi: f.referensi.value } });
          tutupDialog();
          st.status = 'baru';
          await muat();
        } catch (err) { galatDiDialog(err); tombolSimpan.disabled = false; }
      };
    };

    tabel.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (t.dataset.tindak) {
          const x = d.baris.find((b) => String(b.id) === t.dataset.tindak);
          bukaDialog(`<form id="form-tindak">
            <h2>Tindak lanjut: ${esc(x.kode)}</h2>
            <p class="redup">${esc(x.nomor)} · ${x.jumlah} pcs · ${esc(x.nama_sumber)}${x.alasan ? ` · ${esc(x.alasan)}` : ''}</p>
            <label>Keputusan<select name="status">${Object.entries(d.tindak).filter(([k]) => k !== 'baru').map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
            <label>Jumlah yang diputuskan (pcs)<input name="jumlah" type="number" min="1" max="${x.jumlah}" value="${x.jumlah}" required></label>
            <p class="redup kecil-teks" style="margin-top:-6px">Kalau hanya sebagian, sisanya tetap menunggu keputusan. "Diperbaiki" mengembalikan barang ke stok bagus; pilihan lain tidak mengubah stok.</p>
            <label id="baris-hasil" hidden>Uang hasil jual, total (Rp)<input name="hasil" type="number" min="0" placeholder="dipakai menghitung rugi yang sebenarnya"></label>
            <label>Catatan (opsional)<input name="catatan" maxlength="300" placeholder="misalnya: dijual ke karyawan"></label>
            <p class="galat" id="galat-dialog" hidden></p>
            <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
          </form>`);
          document.getElementById('batal-dialog').onclick = tutupDialog;
          const formTindak = document.getElementById('form-tindak');
          const aturHasil = () => { document.getElementById('baris-hasil').hidden = formTindak.status.value !== 'dijual_murah'; };
          formTindak.status.onchange = aturHasil;
          aturHasil();
          formTindak.onsubmit = async (ev) => {
            ev.preventDefault();
            const f = ev.target;
            const tombolSimpan = f.querySelector('button');
            tombolSimpan.disabled = true;
            try {
              await api(`/rijek/${x.id}/tindak`, { data: { status: f.status.value, jumlah: Number(f.jumlah.value), catatan: f.catatan.value, hasil: f.status.value === 'dijual_murah' ? f.hasil.value : '' } });
              tutupDialog();
              await muat();
            } catch (err) { galatDiDialog(err); tombolSimpan.disabled = false; }
          };
        } else if (t.dataset.foto) {
          await bukaFotoRijek(d.baris.find((b) => String(b.id) === t.dataset.foto), muat);
        } else if (t.dataset.batal) {
          if (!await tanya('Batalkan tindak lanjut ini? Catatan kembali "menunggu keputusan". Kalau tadinya diperbaiki, stoknya dikurangi lagi.', { ya: 'Batalkan', bahaya: true })) return;
          await api(`/rijek/${t.dataset.batal}/batal-tindak`, { data: {} });
          await muat();
        } else if (t.dataset.hapus) {
          if (!await tanya('Hapus catatan rijek ini? Stok bagus dikembalikan sejumlah itu.', { ya: 'Hapus', bahaya: true })) return;
          await api(`/rijek/${t.dataset.hapus}/hapus`, { data: {} });
          await muat();
        }
      } catch (err) { beritahu(err.message); }
    });

    await muat();
  },
};

/**
 * Kecilkan foto di browser sebelum dikirim (foto HP bisa 5 MB lebih): sisi terpanjang 1600 px, JPG.
 * Kalau browser tidak bisa membacanya, file asli yang dikirim dan server yang memutuskan.
 */
async function kecilkanFoto(file, sisi = 1600, mutu = 0.82) {
  try {
    const gambar = await createImageBitmap(file);
    const skala = Math.min(1, sisi / Math.max(gambar.width, gambar.height));
    const kanvas = document.createElement('canvas');
    kanvas.width = Math.round(gambar.width * skala);
    kanvas.height = Math.round(gambar.height * skala);
    kanvas.getContext('2d').drawImage(gambar, 0, 0, kanvas.width, kanvas.height);
    const hasil = await new Promise((selesai) => kanvas.toBlob(selesai, 'image/jpeg', mutu));
    return hasil || file;
  } catch (e) { return file; }
}

/** Dialog foto satu catatan rijek: lihat, tambah (bisa langsung dari kamera HP), hapus. */
async function bukaFotoRijek(x, sesudah) {
  const gambar = async (pesan = '') => {
    const f = await api(`/rijek/${x.id}/foto`);
    bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Foto: ${esc(x.kode)}</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
      <p class="redup">${esc(x.nomor)} · ${x.jumlah} pcs${x.alasan ? ` · ${esc(x.alasan)}` : ''}</p>
      ${f.foto.length ? `<div class="foto-rijek">${f.foto.map((p) => `<figure>
        <a href="/api/rijek/foto/${p.id}/file" target="_blank" rel="noopener"><img src="/api/rijek/foto/${p.id}/file" alt="Foto barang rijek ${esc(x.kode)}" loading="lazy"></a>
        <figcaption class="redup kecil-teks">${tgl(p.dibuat)} · ${esc(p.dibuat_oleh || '')} <button class="tombol kecil" data-hapus-foto="${p.id}">Hapus</button></figcaption></figure>`).join('')}</div>` : '<p class="redup">Belum ada foto.</p>'}
      <p class="galat" id="galat-dialog" ${pesan ? '' : 'hidden'}>${esc(pesan)}</p>
      ${f.foto.length < f.maks ? `<div class="baris"><button class="tombol utama" id="tambah-foto">+ Tambah foto</button><span class="redup kecil-teks">Maksimal ${f.maks} foto. Di HP bisa memotret langsung atau memilih dari galeri.</span></div>
        <input type="file" id="file-foto" accept="image/*" hidden>` : `<p class="redup kecil-teks">Sudah ${f.maks} foto (batas maksimal).</p>`}`);
    document.getElementById('batal-dialog').onclick = () => { tutupDialog(); sesudah(); };
    const pilih = document.getElementById('file-foto');
    const tambah = document.getElementById('tambah-foto');
    if (tambah) {
      tambah.onclick = () => pilih.click();
      pilih.onchange = async () => {
        const file = pilih.files[0];
        if (!file) return;
        tambah.disabled = true;
        tambah.textContent = 'Mengirim foto…';
        try {
          await api(`/rijek/${x.id}/foto`, { file: await kecilkanFoto(file) });
          await gambar();
        } catch (err) { await gambar(err.message); }
      };
    }
    for (const t of document.querySelectorAll('[data-hapus-foto]')) {
      t.onclick = async () => {
        if (!await tanya('Hapus foto ini?', { ya: 'Hapus', bahaya: true })) return;
        try { await api(`/rijek/foto/${t.dataset.hapusFoto}/hapus`, { data: {} }); await gambar(); } catch (err) { await gambar(err.message); }
      };
    }
  };
  await gambar();
}
