// Stok gudang: jumlah tiap barang, barang masuk, hitung fisik (opname), dan riwayatnya.
const NAMA_MUTASI = {
  masuk: 'Barang masuk', opname: 'Hitung fisik / koreksi', keluar: 'Diambil untuk pesanan', keluar_manual: 'Keluar manual', pos: 'Terjual di kasir', batal_pos: 'Pembatalan penjualan kasir', batal_keluar: 'Batal diambil',
  paket_sisa: 'Paket sisa (cancel) kembali', retur_baik: 'Retur baik kembali', batal_kembali: 'Pembatalan pengembalian',
  batal_masuk: 'Pembatalan barang masuk', rijek: 'Dipindah ke barang rijek', rijek_perbaikan: 'Rijek selesai diperbaiki',
  batal_rijek: 'Pembatalan catatan rijek', retur_pemasok: 'Dikembalikan ke pemasok', batal_retur_pemasok: 'Pembatalan retur ke pemasok',
  transfer_keluar: 'Transfer ke perusahaan lain', transfer_masuk: 'Transfer dari perusahaan lain', batal_transfer: 'Pembatalan transfer',
};

/** Foto kecil di daftar stok; klik untuk melihat ukuran penuh. Barang tanpa foto menampilkan kotak kosong. */
function fotoKecil(b) {
  if (!b.foto) return '<span class="foto-kecil kosong" aria-hidden="true"></span>';
  const url = `/api/stok/barang/${b.id}/foto?v=${encodeURIComponent(b.foto)}`;
  return `<a href="${url}" target="_blank" rel="noopener"><img class="foto-kecil" src="${url}" alt="Foto ${esc(b.kode)}" loading="lazy"></a>`;
}

HAL.stok = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    isi.innerHTML = `
      ${kepala('Stok Gudang', 'Stok berkurang otomatis saat resi di-scan di tab "Ambil Barang", dan bertambah lagi saat paket sisa (cancel) atau retur baik di-scan. Kedatangan banyak barang sekaligus dicatat di menu Barang Masuk.')}
      <div id="kartu-stok"></div>
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-stok" placeholder="Cari kode / nama barang…">
        <select id="saring-stok" style="flex:0 0 230px">
          <option value="">Semua barang</option>
          <option value="kurang">Kurang untuk orderan masuk</option>
          <option value="menipis">Stok menipis</option>
          <option value="minus">Stok minus</option>
          <option value="bundle">Bundle saja</option>
          ${admin ? '<option value="tanpa_modal">HPP belum diisi</option>' : ''}
        </select>
        <select id="saring-kategori" style="flex:0 0 190px" aria-label="Saring kategori"><option value="">Semua kategori</option></select>
        ${admin ? `<button class="tombol utama" id="tambah-barang">+ Barang baru</button>
          <a class="tombol" href="/api/stok/unduh">Export Excel</a>
          <button class="tombol" id="unggah-stok">Impor Excel</button><input type="file" id="file-stok" accept=".xlsx,.xls,.csv" hidden>
          <a class="tombol" href="/api/stok/contoh">Contoh file impor</a>
          <button class="tombol" id="unggah-bundle">Impor bundle</button><input type="file" id="file-bundle" accept=".xlsx,.xls,.csv" hidden>
          <a class="tombol" href="/api/stok/bundle/contoh">Contoh file bundle</a>` : ''}
      </div>
      <div id="info-stok"></div>
      <div class="kartu" id="tabel-stok"></div>`;

    let data = { baris: [], ringkas: {} };
    const tabel = document.getElementById('tabel-stok');

    const gambar = () => {
      const r = data.ringkas;
      const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
      document.getElementById('kartu-stok').innerHTML = `<div class="kisi">
        ${kartu(r.jenis, 'Jenis barang')}
        ${kartu(r.totalStok, 'Total stok (pcs)')}
        ${kartu(r.kurang, 'Kurang untuk orderan masuk', r.kurang ? 'angka-merah' : '')}
        ${kartu(r.menipis, 'Stok menipis', r.menipis ? 'angka-kuning' : '')}
        ${kartu(r.minus, 'Stok minus', r.minus ? 'angka-merah' : '')}
        ${admin ? kartu(rp(r.nilaiStok), 'Nilai stok (HPP rata-rata)') : ''}
      </div>
      ${admin && r.tanpaModal ? `<div class="peringatan kuning"><div><b>${r.tanpaModal} barang</b> modalnya belum diisi. Laporan Keuangan baru benar setelah modal diisi.</div></div>` : ''}`;

      const saring = document.getElementById('saring-stok').value;
      const pilihKategori = document.getElementById('saring-kategori');
      const kategoriDipilih = pilihKategori.value;
      pilihKategori.innerHTML = `<option value="">Semua kategori</option>${(r.kategori || []).map((k) => `<option value="${esc(k)}" ${k === kategoriDipilih ? 'selected' : ''}>${esc(k)}</option>`).join('')}`;
      const baris = data.baris.filter((b) => (saring === 'kurang' ? b.kurang > 0
        : saring === 'menipis' ? b.menipis : saring === 'minus' ? b.stok < 0
          : saring === 'bundle' ? b.jenis === 'bundle'
            : saring === 'tanpa_modal' ? (b.aktif && !b.modal) : true))
        .filter((b) => !kategoriDipilih || b.kategori === kategoriDipilih);
      tabel.innerHTML = baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th></th><th>Kode barang</th><th>Lokasi</th><th class="kanan">Stok</th><th class="kanan">Dibutuhkan orderan masuk</th><th class="kanan">Stok min.</th><th class="kanan">Harga jual</th>${admin ? '<th class="kanan">HPP rata-rata</th>' : ''}<th></th></tr>
        ${baris.map((b) => `<tr ${b.aktif ? '' : 'style="opacity:.5"'}>
          <td class="sel-foto">${fotoKecil(b)}</td>
          <td><b>${esc(b.kode)}</b>${semuaPerusahaanDibuka() && b.perusahaan ? ` <span class="lencana s-siap">${esc(b.perusahaan)}</span>` : ''}${b.nama && b.nama !== b.kode ? `<br><span class="redup kecil-teks">${esc(b.nama)}</span>` : ''}${b.aktif ? '' : ' <span class="lencana s-batal">Nonaktif</span>'}${b.jenis === 'bundle' ? ' <span class="lencana s-dikirim">Bundle</span>' : ''}
            <br><span class="redup kecil-teks">${[b.kategori, b.satuan, b.barcode ? `barcode ${b.barcode}` : '', b.kemasan ? `dus: ${b.kemasan}` : '', b.jenis === 'bundle' ? `isi: ${tulisIsiBundle(b.isi)}` : ''].filter(Boolean).map(esc).join(' · ')}</span></td>
          <td class="mono">${esc(b.lokasi || '-')}${b.lokasi_lain ? `<br><span class="redup kecil-teks">+ ${esc(b.lokasi_lain)}</span>` : ''}</td>
          <td class="kanan"><b class="stok-angka ${b.stok < 0 ? 'galat' : ''}">${b.stok}</b>${b.jenis === 'bundle' ? '<br><span class="redup kecil-teks">bisa dibuat</span>' : ''}${b.menipis ? '<br><span class="lencana s-dikirim">menipis</span>' : ''}</td>
          <td class="kanan">${b.dibutuhkan || '-'}${b.kurang ? `<br><span class="lencana s-retur">kurang ${b.kurang}</span>` : ''}</td>
          <td class="kanan">${b.stok_min || '-'}</td>
          <td class="kanan">${b.harga_jual ? rp(b.harga_jual) : '-'}</td>
          ${admin ? `<td class="kanan">${b.modal ? rp(b.modal) : '<span class="galat">belum diisi</span>'}${b.harga_beli_terakhir && b.harga_beli_terakhir !== b.modal ? `<br><span class="redup kecil-teks">beli terakhir ${rp(b.harga_beli_terakhir)}</span>` : ''}</td>` : ''}
          <td class="kanan" style="white-space:nowrap">
            ${b.jenis === 'bundle' ? '' : `<button class="tombol kecil utama" data-masuk="${b.id}">+ Masuk</button><button class="tombol kecil" data-keluar="${b.id}">− Keluar</button>`}
            <button class="tombol kecil" data-riwayat="${b.id}">Riwayat</button>
            ${admin ? `<button class="tombol kecil" data-ubah="${b.id}">Ubah</button>` : ''}
          </td>
        </tr>`).join('')}
      </table></div>` : '<p class="redup">Tidak ada barang yang cocok. Barang muncul otomatis dari SKU di file orderan, atau tambahkan lewat "+ Barang baru" atau "Impor Excel".</p>';
    };

    const muat = async () => {
      data = await api(`/stok?cari=${encodeURIComponent(document.getElementById('cari-stok').value)}`);
      gambar();
    };
    const barang = (id) => data.baris.find((b) => String(b.id) === String(id));
    const galatDialog = (e) => { const g = document.getElementById('galat-dialog'); g.textContent = e.message; g.hidden = false; };

    let tunda;
    document.getElementById('cari-stok').addEventListener('input', () => { clearTimeout(tunda); tunda = setTimeout(muat, 300); });
    document.getElementById('saring-stok').addEventListener('change', gambar);
    document.getElementById('saring-kategori').addEventListener('change', gambar);

    tabel.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.dataset.masuk) {
        const b = barang(t.dataset.masuk);
        bukaDialog(`<form id="form-masuk-stok">
          <h2>Barang masuk: ${esc(b.kode)}</h2>
          <p class="redup">Stok sekarang: <b>${b.stok}</b></p>
          <label>Jumlah yang masuk (pcs)<input name="jumlah" type="number" min="1" required autofocus></label>
          ${b.modal === undefined ? '' : `<label>Harga beli per pcs (Rp)<input name="modal" type="number" min="1" placeholder="${b.modal ? `HPP sekarang ${rp(b.modal)}` : 'belum diisi'}"></label>
          <p class="redup kecil-teks" style="margin-top:-6px">Kosongkan kalau tidak tahu harganya (HPP tidak berubah). Kalau diisi, HPP dihitung ulang sebagai rata-rata stok lama dan barang yang masuk ini; pesanan yang sudah dikirim tetap memakai HPP lama.</p>`}
          <label>Catatan (opsional)<input name="catatan" maxlength="200" placeholder="misalnya: dari produksi 10 Nov"></label>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
        </form>`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
        document.getElementById('form-masuk-stok').onsubmit = async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          try {
            await api(`/stok/barang/${b.id}/masuk`, { data: { jumlah: Number(f.jumlah.value), catatan: f.catatan.value, modal: f.modal ? f.modal.value : '' } });
            tutupDialog();
            await muat();
          } catch (err) { galatDialog(err); }
        };
      } else if (t.dataset.keluar) {
        const b = barang(t.dataset.keluar);
        bukaDialog(`<form id="form-keluar-stok">
          <h2>Barang keluar: ${esc(b.kode)}</h2>
          <p class="redup">Untuk barang yang keluar di luar pesanan: contoh untuk foto, dipakai sendiri, hadiah, hilang, dan sejenisnya. Stok sekarang: <b>${b.stok}</b></p>
          <label>Jumlah yang keluar (${esc(b.satuan || 'pcs')})<input name="jumlah" type="number" min="1" max="${Math.max(1, b.stok)}" required autofocus></label>
          <label>Alasan<input name="alasan" maxlength="200" required minlength="3" placeholder="misalnya: contoh untuk foto katalog"></label>
          <fieldset class="pilih-biaya"><legend>Dicatat sebagai biaya?</legend>
            <label class="centang"><input type="radio" name="biaya" value="ya" required> <span><b>Ya, jadi biaya.</b> Barangnya tidak akan kembali (contoh foto, hadiah, dipakai sendiri, hilang). Nilainya mengurangi laba.</span></label>
            <label class="centang"><input type="radio" name="biaya" value="tidak" required> <span><b>Tidak.</b> Hanya stoknya yang berkurang (dipinjam, dititipkan, dipindah ke tempat lain).</span></label>
          </fieldset>
          <p class="redup kecil-teks" style="margin-top:-6px">Barang rusak atau cacat dicatat di menu Barang Rijek, bukan di sini. Selisih hitung fisik dibetulkan lewat Stok Opname.</p>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
        </form>`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
        document.getElementById('form-keluar-stok').onsubmit = async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          try {
            await api(`/stok/barang/${b.id}/keluar`, { data: { jumlah: Number(f.jumlah.value), alasan: f.alasan.value, biaya: f.biaya.value === 'ya' } });
            tutupDialog();
            await muat();
          } catch (err) { galatDialog(err); }
        };
      } else if (t.dataset.riwayat) {
        const b = barang(t.dataset.riwayat);
        const m = await api(`/stok/barang/${b.id}/mutasi`);
        bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Riwayat: ${esc(b.kode)}</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
          <p class="redup">Stok sekarang: <b>${b.stok}</b></p>
          ${m.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Waktu</th><th>Kejadian</th><th class="kanan">Jumlah</th>${m.some((x) => x.modal) ? '<th class="kanan">Harga beli</th>' : ''}<th>Catatan</th><th>Oleh</th></tr>
            ${m.map((x) => `<tr><td>${tgl(x.pada)}</td><td>${esc(NAMA_MUTASI[x.jenis] || x.jenis)}</td>
              <td class="kanan"><b class="${x.jumlah < 0 ? 'galat' : ''}">${x.jumlah > 0 ? '+' : ''}${x.jumlah}</b></td>
              ${m.some((y) => y.modal) ? `<td class="kanan">${x.modal ? rp(x.modal) : ''}</td>` : ''}
              <td class="mono">${esc(x.catatan || '')}</td><td>${esc(x.oleh || 'otomatis')}</td></tr>`).join('')}
          </table></div>` : '<p class="redup">Belum ada mutasi.</p>'}`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
      } else if (t.dataset.ubah) {
        const b = barang(t.dataset.ubah);
        bukaDialog(`<form id="form-ubah-stok">
          <h2>Ubah: ${esc(b.kode)}</h2>
          <label>Nama barang<input name="nama" value="${esc(b.nama)}" maxlength="120"></label>
          ${isianProduk(b, data.baris, data.ringkas.kategori || [])}
          <div class="foto-barang-atur">${b.foto ? `<img src="/api/stok/barang/${b.id}/foto?v=${encodeURIComponent(b.foto)}" alt="Foto ${esc(b.kode)}">` : '<div class="foto-kosong">Belum ada foto</div>'}
            <div><b>Foto produk</b> <span class="redup kecil-teks">(opsional)</span><br>
              <button type="button" class="tombol kecil" id="pilih-foto-barang">${b.foto ? 'Ganti foto' : 'Pasang foto'}</button>
              ${b.foto ? '<button type="button" class="tombol kecil" id="hapus-foto-barang">Hapus foto</button>' : ''}
              <input type="file" id="file-foto-barang" accept="image/*" hidden></div></div>
          <div data-hanya="satuan"><label>HPP per ${esc(b.satuan || 'pcs')} (Rp)<input name="modal" type="number" min="0" value="${b.jenis === 'bundle' ? '' : (b.modal || '')}"></label></div>
          ${b.modal ? `<p class="redup kecil-teks" style="margin-top:-6px">HPP biasanya berubah sendiri (rata-rata) saat barang datang. Kalau diganti di sini, pesanan yang sudah dikirim tetap dihitung dengan HPP lama (${rp(b.modal)}).</p>
          <label><input type="checkbox" name="koreksi" style="width:auto"> Ini hanya membetulkan salah ketik (pesanan lama ikut memakai angka yang benar)</label>` : ''}
          <label>Stok minimum (peringatan menipis)<input name="stok_min" type="number" min="0" value="${b.stok_min || 0}"></label>
          <div data-hanya="satuan"><label>Stok hasil hitung fisik (kosongkan kalau tidak berubah; sekarang ${b.stok})<input name="stok" type="number" min="0"></label></div>
          <label><input type="checkbox" name="aktif" style="width:auto" ${b.aktif ? 'checked' : ''}> Barang masih dijual (aktif)</label>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
        </form>`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
        pasangIsianProduk(document.getElementById('form-ubah-stok'));
        // Foto langsung tersimpan saat dipilih (tidak menunggu tombol Simpan), lalu daftar dimuat ulang.
        const fileFoto = document.getElementById('file-foto-barang');
        document.getElementById('pilih-foto-barang').onclick = () => fileFoto.click();
        fileFoto.onchange = async () => {
          if (!fileFoto.files[0]) return;
          try { await api(`/stok/barang/${b.id}/foto`, { file: await kecilkanFoto(fileFoto.files[0], 1200) }); await muatPetaFoto(); tutupDialog(); await muat(); } catch (err) { galatDialog(err); }
        };
        const hapusFoto = document.getElementById('hapus-foto-barang');
        if (hapusFoto) hapusFoto.onclick = async () => {
          if (!confirm('Hapus foto produk ini?')) return;
          try { await api(`/stok/barang/${b.id}/foto/hapus`, { data: {} }); await muatPetaFoto(); tutupDialog(); await muat(); } catch (err) { galatDialog(err); }
        };
        document.getElementById('form-ubah-stok').onsubmit = async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          try {
            const rincian = kumpulkanProduk(f);
            const satuan = rincian.jenis !== 'bundle';
            await api(`/stok/barang/${b.id}`, { data: { nama: f.nama.value, modal: satuan ? f.modal.value : undefined, stok_min: f.stok_min.value, aktif: f.aktif.checked, koreksi: !!(f.koreksi && f.koreksi.checked), ...rincian } });
            if (satuan && f.stok.value !== '') await api(`/stok/barang/${b.id}/opname`, { data: { stok: Number(f.stok.value) } });
            tutupDialog();
            await muat();
          } catch (err) { galatDialog(err); }
        };
      }
    });

    if (admin) {
      document.getElementById('tambah-barang').onclick = () => {
        bukaDialog(`<form id="form-barang-baru">
          <h2>Barang baru</h2>
          <label>Kode barang (harus sama dengan SKU di marketplace)<input name="kode" required maxlength="80" placeholder="misalnya: Aulet Cream 40"></label>
          <label>Nama barang<input name="nama" maxlength="120" placeholder="boleh dikosongkan, nanti sama dengan kodenya"></label>
          ${isianProduk({}, data.baris, data.ringkas.kategori || [])}
          <div class="baris" data-hanya="satuan">
            <label>Harga beli / HPP (Rp)<input name="modal" type="number" min="0"></label>
            <label>Stok awal<input name="stok" type="number" min="0"></label>
          </div>
          <label>Stok minimum<input name="stok_min" type="number" min="0"></label>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
        </form>`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
        pasangIsianProduk(document.getElementById('form-barang-baru'));
        document.getElementById('form-barang-baru').onsubmit = async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          try {
            const rincian = kumpulkanProduk(f);
            const satuan = rincian.jenis !== 'bundle';
            const d = await api('/stok/barang', { data: { kode: f.kode.value, nama: f.nama.value, modal: satuan ? (f.modal.value || 0) : 0, stok_min: f.stok_min.value || 0, ...rincian } });
            if (satuan && f.stok.value) await api(`/stok/barang/${d.id}/opname`, { data: { stok: Number(f.stok.value), catatan: 'Stok awal' } });
            tutupDialog();
            await muat();
          } catch (err) { galatDialog(err); }
        };
      };
      // Impor bundle dari file Excel khusus: SKU bundle dan barang isinya.
      const fileBundle = document.getElementById('file-bundle');
      document.getElementById('unggah-bundle').onclick = () => fileBundle.click();
      fileBundle.onchange = async () => {
        const info = document.getElementById('info-stok');
        if (!fileBundle.files[0]) return;
        try {
          const d = await api('/stok/bundle/unggah', { file: fileBundle.files[0] });
          info.innerHTML = `<div class="peringatan ${d.galat.length ? 'kuning' : 'hijau'}"><div><b>${d.bundle} bundle tersimpan</b>: ${d.baru} baru, ${d.diubah} dari SKU yang sudah ada.
            ${d.galat.length ? `<br>Yang ditolak: ${d.galat.map(esc).join('; ')}` : ''}</div></div>`;
        } catch (err) {
          info.innerHTML = `<div class="peringatan merah"><div><b>File ditolak:</b> ${esc(err.message)}</div></div>`;
        }
        fileBundle.value = '';
        await muat();
      };
      const file = document.getElementById('file-stok');
      document.getElementById('unggah-stok').onclick = () => file.click();
      file.onchange = async () => {
        const info = document.getElementById('info-stok');
        if (!file.files[0]) return;
        try {
          const d = await api('/stok/unggah', { file: file.files[0] });
          info.innerHTML = `<div class="peringatan ${d.galat.length ? 'kuning' : 'hijau'}"><div><b>${d.barang} barang diproses</b>: ${d.baru} barang baru, ${d.stokDiubah} stok berubah.
            ${d.galat.length ? `<br>Baris bermasalah: ${d.galat.map(esc).join('; ')}` : ''}</div></div>`;
        } catch (err) {
          info.innerHTML = `<div class="peringatan merah"><div><b>File ditolak:</b> ${esc(err.message)}</div></div>`;
        }
        file.value = '';
        await muat();
      };
    }
    await muat();
  },
};
