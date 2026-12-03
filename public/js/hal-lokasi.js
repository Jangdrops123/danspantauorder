// Gudang > Lokasi & Rak: daftar lokasi penyimpanan dan barang apa ada di rak mana.
HAL.lokasi = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const st = { cari: '', lokasi: '' };
    let daftarLokasi = [];
    isi.innerHTML = `
      ${kepala('Lokasi & Rak', 'Alamat penyimpanan tiap barang: satu rak utama (tempat mengambil) dan boleh beberapa rak lain sebagai cadangan. Lokasi ikut tampil dan disebutkan saat scan Ambil Barang, di Stok Barang, dan di lembar hitung opname.')}
      <div class="dua-kolom">
        <div class="kartu">
          <div class="kepala-kartu"><h2>Daftar lokasi</h2>
            <div><button class="tombol kecil utama" id="lokasi-baru">+ Lokasi</button> <button class="tombol kecil" id="lokasi-urut">+ Banyak sekaligus</button></div></div>
          <p class="redup kecil-teks">Contoh kode: <span class="mono">A-03-2</span> = lorong A, rak 3, tingkat 2. Bebas, asal konsisten.</p>
          <div id="tabel-lokasi"></div>
        </div>
        <div class="kartu">
          <div class="kepala-kartu"><h2>Barang dan lokasinya</h2>
            <div><button class="tombol kecil" id="unggah-lokasi">Upload dari file</button><input type="file" id="file-lokasi" accept=".xlsx,.xls,.csv" hidden></div></div>
          <div class="baris" style="margin-bottom:10px">
            <input id="cari-barang-lokasi" placeholder="Cari kode / nama barang…">
            <select id="saring-lokasi" style="flex:0 0 190px"></select>
          </div>
          <div id="info-lokasi"></div>
          <div id="tabel-barang-lokasi"></div>
        </div>
      </div>`;

    const tabelLokasi = document.getElementById('tabel-lokasi');
    const tabelBarang = document.getElementById('tabel-barang-lokasi');
    const info = document.getElementById('info-lokasi');
    const pilihLokasi = (terpilih) => `<option value="">— tanpa lokasi —</option>${daftarLokasi.filter((l) => l.aktif || l.id === terpilih)
      .map((l) => `<option value="${l.id}" ${l.id === terpilih ? 'selected' : ''}>${esc(l.kode)}</option>`).join('')}`;

    const muatLokasi = async () => {
      daftarLokasi = await api('/lokasi');
      tabelLokasi.innerHTML = daftarLokasi.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Kode</th><th>Keterangan</th><th class="kanan">Jenis barang</th><th class="kanan" title="Stok barang yang rak utamanya di sini">Stok rak utama</th><th></th></tr>
        ${daftarLokasi.map((l) => `<tr ${l.aktif ? '' : 'style="opacity:.5"'}>
          <td><b class="mono">${esc(l.kode)}</b>${l.aktif ? '' : ' <span class="lencana s-batal">Nonaktif</span>'}</td>
          <td>${esc(l.nama || '')}</td><td class="kanan">${l.jumlah_barang}</td><td class="kanan">${l.jumlah_stok}</td>
          <td class="kanan" style="white-space:nowrap"><button class="tombol kecil" data-lihat="${l.id}">Lihat</button> <button class="tombol kecil" data-ubah="${l.id}">Ubah</button></td>
        </tr>`).join('')}
      </table></div>` : '<p class="redup">Belum ada lokasi. Buat satu per satu, atau banyak sekaligus (misalnya A-01 sampai A-20).</p>';
      const saring = document.getElementById('saring-lokasi');
      saring.innerHTML = `<option value="">Semua barang</option><option value="kosong">Belum punya lokasi</option>${daftarLokasi.map((l) => `<option value="${l.id}">${esc(l.kode)}</option>`).join('')}`;
      saring.value = st.lokasi;
    };
    let daftarBarang = [];
    const muatBarang = async () => {
      const d = await api(`/lokasi/barang?${new URLSearchParams(st)}`);
      daftarBarang = d;
      tabelBarang.innerHTML = d.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Barang</th><th class="kanan">Stok</th><th>Rak utama</th><th>Rak lain</th></tr>
        ${d.map((b) => `<tr><td>${kodeBerfoto(b.kode)}</td><td class="kanan">${b.stok}</td>
          <td><select data-barang="${b.id}" aria-label="Rak utama ${esc(b.kode)}" style="min-width:130px">${pilihLokasi(b.lokasi_id)}</select></td>
          <td><button type="button" class="tombol kecil" data-lain="${b.id}">${b.lokasi_lain ? esc(b.lokasi_lain) : '+ rak lain'}</button></td></tr>`).join('')}
      </table></div>` : '<p class="redup">Tidak ada barang yang cocok.</p>';
    };
    const muatSemua = async () => { await muatLokasi(); await muatBarang(); };

    tabelBarang.addEventListener('change', async (e) => {
      const s = e.target.closest('select[data-barang]');
      if (!s) return;
      try {
        await api(`/lokasi/barang/${s.dataset.barang}`, { data: { lokasi_id: s.value } });
        await muatSemua();
      } catch (err) { alert(err.message); await muatBarang(); }
    });
    // Rak lain: centang beberapa lokasi sekaligus.
    tabelBarang.addEventListener('click', (e) => {
      const t = e.target.closest('[data-lain]');
      if (!t) return;
      const b = daftarBarang.find((x) => String(x.id) === t.dataset.lain);
      const pilihan = daftarLokasi.filter((l) => l.id !== b.lokasi_id && (l.aktif || b.lokasi_lain_id.includes(l.id)));
      bukaDialog(`<form id="form-lain">
        <h2>Rak lain: ${esc(b.kode)}</h2>
        <p class="redup">Rak utama: <b class="mono">${esc(b.lokasi || 'belum diatur')}</b>. Centang rak tambahan tempat barang ini juga disimpan (cadangan / limpahan). Stok tetap dihitung satu angka per barang, tidak dipisah per rak.</p>
        ${pilihan.length ? `<div class="kisi-izin">${pilihan.map((l) => `<label class="centang"><input type="checkbox" name="lok" value="${l.id}" style="width:auto" ${b.lokasi_lain_id.includes(l.id) ? 'checked' : ''}> <span class="mono">${esc(l.kode)}</span></label>`).join('')}</div>` : '<p class="redup">Belum ada lokasi lain. Buat dulu di daftar lokasi.</p>'}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris" style="margin-top:14px"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      document.getElementById('form-lain').onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          await api(`/lokasi/barang/${b.id}/lain`, { data: { lokasi_ids: [...ev.target.querySelectorAll('[name=lok]:checked')].map((x) => Number(x.value)) } });
          tutupDialog();
          await muatSemua();
        } catch (err) { galatDiDialog(err); }
      };
    });

    let tunda;
    document.getElementById('cari-barang-lokasi').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muatBarang(); }, 300); });
    document.getElementById('saring-lokasi').addEventListener('change', (e) => { st.lokasi = e.target.value; muatBarang(); });

    const formLokasi = (l) => {
      bukaDialog(`<form id="form-lokasi">
        <h2>${l ? `Ubah lokasi ${esc(l.kode)}` : 'Lokasi baru'}</h2>
        <label>Kode lokasi<input name="kode" required maxlength="20" value="${esc(l ? l.kode : '')}" placeholder="misalnya A-03-2" autofocus></label>
        <label>Keterangan (opsional)<input name="nama" maxlength="80" value="${esc(l ? l.nama || '' : '')}" placeholder="misalnya Rak sandal dekat pintu"></label>
        ${l ? `<label><input type="checkbox" name="aktif" style="width:auto" ${l.aktif ? 'checked' : ''}> Lokasi masih dipakai (aktif)</label>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button>
          ${l && admin ? '<button type="button" class="tombol merah" id="hapus-lokasi" style="margin-left:auto">Hapus</button>' : ''}</div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const hapus = document.getElementById('hapus-lokasi');
      if (hapus) hapus.onclick = async () => {
        if (!confirm(`Hapus lokasi ${l.kode}?`)) return;
        try { await api(`/lokasi/${l.id}/hapus`, { data: {} }); tutupDialog(); await muatSemua(); } catch (err) { galatDiDialog(err); }
      };
      document.getElementById('form-lokasi').onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        try {
          if (l) await api(`/lokasi/${l.id}`, { data: { kode: f.kode.value, nama: f.nama.value, aktif: f.aktif.checked } });
          else await api('/lokasi', { data: { kode: f.kode.value, nama: f.nama.value } });
          tutupDialog();
          await muatSemua();
        } catch (err) { galatDiDialog(err); }
      };
    };
    document.getElementById('lokasi-baru').onclick = () => formLokasi(null);
    tabelLokasi.addEventListener('click', (e) => {
      const t = e.target;
      if (t.dataset.ubah) formLokasi(daftarLokasi.find((l) => String(l.id) === t.dataset.ubah));
      else if (t.dataset.lihat) { st.lokasi = t.dataset.lihat; document.getElementById('saring-lokasi').value = st.lokasi; muatBarang(); }
    });

    document.getElementById('lokasi-urut').onclick = () => {
      bukaDialog(`<form id="form-urut">
        <h2>Buat banyak lokasi sekaligus</h2>
        <p class="redup">Contoh: awalan <span class="mono">A-</span>, nomor 1 sampai 20, 2 angka → <span class="mono">A-01</span> … <span class="mono">A-20</span>. Lokasi yang sudah ada dilewati.</p>
        <label>Awalan<input name="awalan" maxlength="15" value="A-"></label>
        <div class="baris"><label>Dari nomor<input name="dari" type="number" min="0" value="1" required></label>
          <label>Sampai nomor<input name="sampai" type="number" min="0" value="20" required></label>
          <label>Jumlah angka<input name="digit" type="number" min="1" max="4" value="2" required></label></div>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Buat</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      document.getElementById('form-urut').onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        try {
          const d = await api('/lokasi/berurutan', { data: { awalan: f.awalan.value, dari: f.dari.value, sampai: f.sampai.value, digit: f.digit.value } });
          tutupDialog();
          info.innerHTML = `<div class="peringatan hijau"><div><b>${d.baru} lokasi dibuat</b>${d.dilewati ? `, ${d.dilewati} sudah ada sebelumnya` : ''}.</div></div>`;
          await muatSemua();
        } catch (err) { galatDiDialog(err); }
      };
    };

    const fileLokasi = document.getElementById('file-lokasi');
    document.getElementById('unggah-lokasi').onclick = () => {
      if (confirm('Upload file berisi kolom "Kode" (kode barang) dan "Lokasi".\nBeberapa rak ditulis dipisah koma (A-01, B-07): yang pertama rak utama, sisanya rak lain.\nLokasi yang belum ada dibuat otomatis; lokasi yang dikosongkan menghapus lokasi barang itu.\n\nLanjut pilih file?')) fileLokasi.click();
    };
    fileLokasi.addEventListener('change', async () => {
      const file = fileLokasi.files[0];
      fileLokasi.value = '';
      if (!file) return;
      info.innerHTML = `<div class="peringatan biru">Membaca <b>${esc(file.name)}</b>…</div>`;
      try {
        const d = await api('/lokasi/unggah', { file });
        info.innerHTML = `<div class="peringatan ${d.galat.length ? 'kuning' : 'hijau'}"><div><b>${d.diatur} barang diatur lokasinya</b>, ${d.lokasiBaru} lokasi baru dibuat.
          ${d.galat.length ? `<br>Yang dilewati: ${d.galat.map(esc).join('; ')}` : ''}</div></div>`;
        await muatSemua();
      } catch (err) { info.innerHTML = `<div class="peringatan merah"><div><b>File ditolak:</b> ${esc(err.message)}</div></div>`; }
    });

    await muatSemua();
  },
};
