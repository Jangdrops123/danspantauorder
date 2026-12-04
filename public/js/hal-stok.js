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
        <input id="cari-stok" placeholder="Cari SKU / Kode Item / barcode…" aria-label="Cari barang">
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
          <button class="tombol" id="impor-ekspor">Impor / Ekspor</button>
          <button class="tombol" id="tanda-tunggu" hidden></button>` : ''}
      </div>
      <div id="info-stok"></div>
      ${admin ? '<div class="bilah-massal" id="bilah-massal" hidden></div>' : ''}
      <div class="kartu" id="tabel-stok"></div>
      <div class="paginasi" id="paginasi-stok"></div>`;

    let data = { baris: [], ringkas: {} };
    const tabel = document.getElementById('tabel-stok');
    const PER_HALAMAN = 50;
    let halaman = 1;
    const dipilih = new Set(); // id barang yang dicentang (aksi massal, khusus admin)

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
      const jumlahHalaman = Math.max(1, Math.ceil(baris.length / PER_HALAMAN));
      halaman = Math.min(Math.max(1, halaman), jumlahHalaman);
      const tampil = baris.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN);
      const ikon = (aksi, label, simbol, b, kelas = '') => `<button type="button" class="tombol kecil ikon ${kelas}" data-${aksi}="${b.id}" title="${label}" aria-label="${label} ${esc(b.kode)}">${simbol}</button>`;
      tabel.innerHTML = tampil.length ? `<div class="bungkus-tabel"><table class="tabel-stok">
        <tr>${admin ? `<th class="sel-centang"><input type="checkbox" id="centang-halaman" aria-label="Pilih semua di halaman ini" ${tampil.every((b) => dipilih.has(b.id)) ? 'checked' : ''}></th>` : ''}<th class="sel-foto"></th><th>Nama Barang (SKU)</th><th>Lokasi</th><th class="kanan">Stok</th><th class="kanan">Dibutuhkan orderan masuk</th><th class="kanan">Stok min.</th><th class="kanan">Harga jual</th>${admin ? '<th class="kanan">HPP rata-rata</th>' : ''}<th></th></tr>
        ${tampil.map((b) => `<tr class="baris-klik" data-detail="${b.id}" ${b.aktif ? '' : 'style="opacity:.5"'}>
          ${admin ? `<td class="sel-centang"><input type="checkbox" data-pilih="${b.id}" aria-label="Pilih ${esc(b.kode)}" ${dipilih.has(b.id) ? 'checked' : ''}></td>` : ''}
          <td class="sel-foto">${fotoKecil(b)}</td>
          <td class="sel-nama"><b>${esc(b.kode)}</b>${semuaPerusahaanDibuka() && b.perusahaan ? ` <span class="lencana s-siap">${esc(b.perusahaan)}</span>` : ''}${b.nama && b.nama !== b.kode ? `<br><span class="redup kecil-teks">${esc(b.nama)}</span>` : ''}${b.aktif ? '' : ' <span class="lencana s-batal">Nonaktif</span>'}${b.jenis === 'bundle' ? ' <span class="lencana s-dikirim">Bundle</span>' : ''}
            <br><span class="redup kecil-teks">${[b.kategori, b.satuan, b.barcode ? `barcode ${b.barcode}` : '', b.kemasan ? `dus: ${b.kemasan}` : '', b.jenis === 'bundle' ? `isi: ${tulisIsiBundle(b.isi)}` : ''].filter(Boolean).map(esc).join(' · ')}</span></td>
          <td class="mono">${esc(b.lokasi || '-')}${b.lokasi_lain ? `<br><span class="redup kecil-teks">+ ${esc(b.lokasi_lain)}</span>` : ''}</td>
          <td class="kanan"><b class="stok-angka ${b.stok < 0 ? 'galat' : ''}">${b.stok}</b>${b.jenis === 'bundle' ? '<br><span class="redup kecil-teks">bisa dibuat</span>' : ''}${b.menipis ? '<br><span class="lencana s-dikirim">menipis</span>' : ''}</td>
          <td class="kanan">${b.dibutuhkan || '-'}${b.kurang ? `<br><span class="lencana s-retur">kurang ${b.kurang}</span>` : ''}</td>
          <td class="kanan">${b.stok_min || '-'}</td>
          <td class="kanan">${b.harga_jual ? rp(b.harga_jual) : '-'}</td>
          ${admin ? `<td class="kanan">${b.modal ? rp(b.modal) : '<span class="galat">belum diisi</span>'}${b.harga_beli_terakhir && b.harga_beli_terakhir !== b.modal ? `<br><span class="redup kecil-teks">beli terakhir ${rp(b.harga_beli_terakhir)}</span>` : ''}</td>` : ''}
          <td class="kanan sel-aksi">
            ${b.jenis === 'bundle' ? '' : `<div><button class="tombol kecil utama" data-masuk="${b.id}">+ Masuk</button> <button class="tombol kecil" data-keluar="${b.id}">− Keluar</button></div>`}
            ${admin ? `<div>${ikon('ubah', 'Edit', '✎', b)} ${ikon('duplikasi', 'Duplikasi', '⧉', b)} ${ikon('hapus', 'Hapus', '🗑', b, 'bahaya')}</div>` : ''}
          </td>
        </tr>`).join('')}
      </table></div>` : '<p class="redup">Tidak ada barang yang cocok. Barang baru ditambahkan lewat "+ Barang baru", "Impor / Ekspor", atau dari daftar SKU Menunggu.</p>';
      document.getElementById('paginasi-stok').innerHTML = jumlahHalaman > 1 ? `<button class="tombol kecil" data-halaman="${halaman - 1}" ${halaman === 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
        <span>Halaman ${halaman} dari ${jumlahHalaman} · ${baris.length} barang</span>
        <button class="tombol kecil" data-halaman="${halaman + 1}" ${halaman === jumlahHalaman ? 'disabled' : ''}>Berikutnya ›</button>` : (baris.length ? `<span class="redup">${baris.length} barang</span>` : '');
      if (admin) {
        const t = document.getElementById('tanda-tunggu');
        t.hidden = !r.menunggu;
        t.textContent = `${r.menunggu} SKU menunggu`;
        gambarMassal();
      }
    };

    const gambarMassal = () => {
      const bilah = document.getElementById('bilah-massal');
      bilah.hidden = !dipilih.size;
      bilah.innerHTML = `<b>${dipilih.size} dipilih</b>
        <button class="tombol kecil" data-massal="aktifkan">Aktifkan</button>
        <button class="tombol kecil" data-massal="nonaktifkan">Nonaktifkan</button>
        <button class="tombol kecil bahaya" data-massal="hapus">Hapus</button>
        <button class="tombol kecil" data-massal="batal">Batal pilih</button>`;
    };
    const NAMA_AKSI = { aktifkan: 'Aktifkan', nonaktifkan: 'Nonaktifkan', hapus: 'Hapus' };
    const jalankanMassal = async (ids, aksi) => {
      const pesan = aksi === 'hapus'
        ? `Hapus ${ids.length} barang? Barang hilang dari daftar, riwayatnya tetap. Hanya barang dengan stok 0 yang bukan isi bundle / dus dan tidak dibutuhkan pesanan yang bisa dihapus.`
        : `${NAMA_AKSI[aksi]} ${ids.length} barang?`;
      if (!confirm(pesan)) return;
      const info = document.getElementById('info-stok');
      try {
        const h = await api('/stok/barang/massal', { data: { ids, aksi } });
        info.innerHTML = `<div class="peringatan hijau"><div><b>${h.jumlah} barang</b>: ${NAMA_AKSI[aksi].toLowerCase()} berhasil.</div></div>`;
        dipilih.clear();
        await muat();
      } catch (err) { info.innerHTML = `<div class="peringatan merah"><div>${esc(err.message)}</div></div>`; }
    };

    /** Detail barang + kartu stok (riwayat keluar-masuk). */
    const bukaDetail = async (b) => {
      const m = await api(`/stok/barang/${b.id}/mutasi`);
      const isian = [['Nama Barang (SKU)', b.kode], ['Kode Item', b.nama && b.nama !== b.kode ? b.nama : '-'], ['Barcode', b.barcode || '-'], ['Jenis', b.jenis === 'bundle' ? `Bundle: ${tulisIsiBundle(b.isi)}` : 'Satuan'],
        ['Kategori', b.kategori || '-'], ['Satuan', b.satuan || 'pcs'], ['Lokasi', [b.lokasi, b.lokasi_lain].filter(Boolean).join(' + ') || '-'], ['Dus', b.kemasan || '-'],
        ['Stok', `${b.stok}${b.stok_min ? ` (minimum ${b.stok_min})` : ''}`], ['Harga jual', b.harga_jual ? rp(b.harga_jual) : '-'], ...(admin ? [['HPP rata-rata', b.modal ? rp(b.modal) : 'belum diisi']] : []), ['Status', b.aktif ? 'Aktif' : 'Nonaktif']];
      bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">${esc(b.kode)}</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
        <div class="detail-barang">${b.foto ? `<img src="/api/stok/barang/${b.id}/foto?v=${encodeURIComponent(b.foto)}" alt="Foto ${esc(b.kode)}">` : ''}
          <dl>${isian.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
        <h3>Kartu stok</h3>
        ${m.length ? `<div class="bungkus-tabel" style="max-height:340px;overflow:auto"><table>
          <tr><th>Waktu</th><th>Kejadian</th><th class="kanan">Jumlah</th>${m.some((x) => x.modal) ? '<th class="kanan">Harga beli</th>' : ''}<th>Catatan</th><th>Oleh</th></tr>
          ${m.map((x) => `<tr><td>${tgl(x.pada)}</td><td>${esc(NAMA_MUTASI[x.jenis] || x.jenis)}</td>
            <td class="kanan"><b class="${x.jumlah < 0 ? 'galat' : ''}">${x.jumlah > 0 ? '+' : ''}${x.jumlah}</b></td>
            ${m.some((y) => y.modal) ? `<td class="kanan">${x.modal ? rp(x.modal) : ''}</td>` : ''}
            <td class="mono">${esc(x.catatan || '')}</td><td>${esc(x.oleh || 'otomatis')}</td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada mutasi.</p>'}`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
    };

    /**
     * Form barang baru. `asal` = isian awal: { kode } dari SKU Menunggu, atau barang yang diduplikasi
     * (`duplikat` = true: SKU, Kode Item, dan Barcode dikosongkan karena tidak boleh sama).
     */
    const formBarangBaru = (asal = {}, duplikat = false) => {
      const awal = duplikat ? { ...asal, kode: '', nama: '', barcode: '' } : asal;
      bukaDialog(`<form id="form-barang-baru">
        <h2>${duplikat ? `Duplikasi dari ${esc(asal.kode)}` : 'Barang baru'}</h2>
        <label>Nama Barang (SKU) — harus sama dengan SKU di marketplace<input name="kode" required maxlength="80" value="${esc(awal.kode || '')}" placeholder="misalnya: Aulet Cream 40"></label>
        <label>Kode Item<input name="nama" maxlength="120" value="${esc(awal.nama || '')}" placeholder="boleh dikosongkan, nanti sama dengan SKU"></label>
        ${isianProduk(awal, data.baris, data.ringkas.kategori || [])}
        <div class="baris" data-hanya="satuan">
          <label>Harga beli / HPP (Rp)<input name="modal" type="number" min="0" value="${awal.modal || ''}"></label>
          <label>Stok awal<input name="stok" type="number" min="0"></label>
        </div>
        <label>Stok minimum<input name="stok_min" type="number" min="0" value="${awal.stok_min || ''}"></label>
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

    const muat = async () => {
      data = await api(`/stok?cari=${encodeURIComponent(document.getElementById('cari-stok').value)}`);
      gambar();
    };
    const barang = (id) => data.baris.find((b) => String(b.id) === String(id));
    const galatDialog = (e) => { const g = document.getElementById('galat-dialog'); g.textContent = e.message; g.hidden = false; };

    let tunda;
    document.getElementById('cari-stok').addEventListener('input', () => { clearTimeout(tunda); tunda = setTimeout(() => { halaman = 1; muat(); }, 300); });
    document.getElementById('saring-stok').addEventListener('change', () => { halaman = 1; gambar(); });
    document.getElementById('saring-kategori').addEventListener('change', () => { halaman = 1; gambar(); });
    document.getElementById('paginasi-stok').addEventListener('click', (e) => {
      if (!e.target.dataset.halaman) return;
      halaman = Number(e.target.dataset.halaman);
      gambar();
      tabel.scrollIntoView({ block: 'start' });
    });
    if (admin) {
      document.getElementById('bilah-massal').addEventListener('click', (e) => {
        const aksi = e.target.dataset.massal;
        if (!aksi) return;
        if (aksi === 'batal') { dipilih.clear(); gambar(); return; }
        jalankanMassal([...dipilih], aksi);
      });
      tabel.addEventListener('change', (e) => {
        const t = e.target;
        if (t.id === 'centang-halaman') {
          for (const c of tabel.querySelectorAll('[data-pilih]')) { c.checked = t.checked; if (t.checked) dipilih.add(Number(c.dataset.pilih)); else dipilih.delete(Number(c.dataset.pilih)); }
        } else if (t.dataset.pilih) {
          if (t.checked) dipilih.add(Number(t.dataset.pilih)); else dipilih.delete(Number(t.dataset.pilih));
        } else return;
        gambarMassal();
      });
    }

    tabel.addEventListener('click', async (e) => {
      const t = e.target.closest('button') || e.target;
      // Klik di baris (bukan di tombol, centang, atau foto) membuka detail barang + kartu stoknya.
      if (!t.closest('button, input, a') && t.closest('[data-detail]')) { await bukaDetail(barang(t.closest('[data-detail]').dataset.detail)); return; }
      if (t.dataset.duplikasi) { formBarangBaru(barang(t.dataset.duplikasi), true); return; }
      if (t.dataset.hapus) { await jalankanMassal([Number(t.dataset.hapus)], 'hapus'); return; }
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
      } else if (t.dataset.ubah) {
        const b = barang(t.dataset.ubah);
        bukaDialog(`<form id="form-ubah-stok">
          <h2>Edit: ${esc(b.kode)}</h2>
          <label>Kode Item<input name="nama" value="${esc(b.nama)}" maxlength="120"></label>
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
      document.getElementById('tambah-barang').onclick = () => formBarangBaru();
      document.getElementById('impor-ekspor').onclick = () => bukaImporEkspor(muat);
      document.getElementById('tanda-tunggu').onclick = () => bukaDaftarTunggu(muat, (sku) => formBarangBaru({ kode: sku }));
    }
    await muat();
  },
};
