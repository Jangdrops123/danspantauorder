// Menu Admin (khusus admin): Akun Pengguna, Toko Marketplace, Pengaturan.
HAL.pengguna = {
  admin: true,
  async muat(isi) {
    const [daftar, daftarPeran, semuaPerusahaan] = await Promise.all([api('/pengguna'), api('/peran'), api('/perusahaan')]);
    const banyakPerusahaan = semuaPerusahaan.filter((p) => p.aktif).length > 1;
    let akun = daftar;
    const namaPeran = Object.fromEntries(daftarPeran.map((p) => [p.kunci, p.nama]));
    const pilihanPeran = (terpilih) => daftarPeran.map((p) => `<option value="${esc(p.kunci)}" ${p.kunci === terpilih ? 'selected' : ''}>${esc(p.nama)}${p.tetap ? ' (semua menu)' : ` (${p.izin.length} menu)`}</option>`).join('');
    isi.innerHTML = `
      ${kepala('Akun Pengguna', 'Siapa saja yang bisa masuk ke aplikasi ini, dan perannya.')}
      <div class="kartu"><h2>Daftar akun</h2><div id="tabel-pengguna"></div></div>
      <form class="kartu" id="form-pengguna" style="max-width:560px">
        <h2>Tambah akun</h2>
        <label>Nama<input name="nama" required maxlength="60"></label>
        <label>Username<input name="username" required autocomplete="off"></label>
        <label>Kata sandi (minimal 8 karakter)<input name="sandi" type="password" required minlength="8" autocomplete="new-password"></label>
        <label>Peran<select name="peran">${pilihanPeran('karyawan')}</select></label>
        <p class="redup kecil-teks">Menu yang boleh dibuka tiap peran diatur di <a href="#/peran">Hak Akses</a>.</p>
        ${banyakPerusahaan ? isianPerusahaanAkun(semuaPerusahaan) : ''}
        <p class="galat" id="galat-pengguna" hidden></p>
        <button class="tombol utama">Tambah</button>
      </form>`;

    const tabel = document.getElementById('tabel-pengguna');
    const gambar = (d) => {
      akun = d;
      tabel.innerHTML = `<div class="bungkus-tabel"><table>
        <tr><th>Nama</th><th>Username</th><th>Peran</th><th>Perusahaan</th><th>Status</th><th></th></tr>
        ${d.map((p) => `<tr>
          <td>${esc(p.nama)}${p.pengembang ? ' <span class="lencana s-dikirim">Pengembang · tidak terlihat admin lain</span>' : ''}</td><td class="mono">${esc(p.username)}</td>
          <td>${p.id === SAYA.id ? esc(namaPeran[p.peran] || p.peran) : `<select data-peran="${p.id}" style="width:auto;padding:5px 8px">${pilihanPeran(p.peran)}</select>`}</td>
          <td>${ringkasAksesPerusahaan(p)}${p.peran === 'admin' ? '' : ` <button class="tombol kecil" data-perusahaan="${p.id}">Atur</button>`}</td>
          <td>${p.aktif ? '<span class="lencana s-selesai">Aktif</span>' : '<span class="lencana s-batal">Nonaktif</span>'}</td>
          <td class="kanan">
            <button class="tombol kecil" data-sandi="${p.id}">Ganti sandi</button>
            ${p.id === SAYA.id ? '' : `<button class="tombol kecil" data-aktif="${p.id}" data-nilai="${p.aktif ? 0 : 1}">${p.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>`}
          </td>
        </tr>`).join('')}
      </table></div>`;
    };
    gambar(daftar);

    tabel.addEventListener('click', async (e) => {
      const t = e.target;
      try {
        if (t.dataset.perusahaan) { aturPerusahaanAkun(akun.find((x) => String(x.id) === t.dataset.perusahaan), semuaPerusahaan, gambar); return; }
        if (t.dataset.sandi) {
          const sandi = await minta('Kata sandi baru (minimal 8 karakter):', { judul: 'Ganti kata sandi', jenis: 'password', wajib: true });
          if (!sandi) return;
          gambar(await api(`/pengguna/${t.dataset.sandi}`, { data: { sandi } }));
          beritahu('Kata sandi diganti. Akun itu perlu masuk ulang.');
        } else if (t.dataset.aktif) {
          gambar(await api(`/pengguna/${t.dataset.aktif}`, { data: { aktif: t.dataset.nilai === '1' } }));
        }
      } catch (err) { beritahu(err.message); }
    });

    // Ganti peran langsung dari tabel.
    tabel.addEventListener('change', async (e) => {
      const idAkun = e.target.dataset.peran;
      if (!idAkun) return;
      try { gambar(await api(`/pengguna/${idAkun}`, { data: { peran: e.target.value } })); } catch (err) { beritahu(err.message); }
    });

    const form = document.getElementById('form-pengguna');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const galat = document.getElementById('galat-pengguna');
      galat.hidden = true;
      try {
        const isian = Object.fromEntries(new FormData(form));
        delete isian.perusahaan;
        if (banyakPerusahaan) { const a = kumpulkanPerusahaanAkun(form); isian.semua_perusahaan = a.semua; isian.perusahaan_ids = a.ids; }
        gambar(await api('/pengguna', { data: isian }));
        form.reset();
      } catch (err) { galat.textContent = err.message; galat.hidden = false; }
    });
  },
};

HAL.toko = {
  admin: true,
  async muat(isi) {
    isi.innerHTML = `${kepala('Toko Marketplace', 'Daftar toko di semua marketplace dan toko offline. Toko dipilih saat upload order.')}<div class="kartu" id="kartu-toko"></div>`;
    pasangKelolaToko(document.getElementById('kartu-toko'));
  },
};

HAL.pengaturan = {
  admin: true,
  async muat(isi) {
    const atur = await api('/pengaturan');
    isi.innerHTML = `
      ${kepala('Pengaturan', 'Aturan umum aplikasi.')}
      <div class="kartu" id="kartu-tema"></div>
      <form class="kartu" id="form-atur" style="max-width:560px">
        <h2>Batas hari peringatan</h2>
        <label>Dikirim tapi belum cair lebih dari … hari → sarankan ajukan ke marketplace
          <input name="batas_hari_cair" type="number" min="1" max="365" value="${atur.batas_hari_cair}"></label>
        <label>Retur tapi barang belum datang lebih dari … hari → sarankan ajukan
          <input name="batas_hari_retur" type="number" min="1" max="365" value="${atur.batas_hari_retur}"></label>
        <h2 style="margin-top:18px">Video bukti</h2>
        <label>Hapus otomatis video yang lebih tua dari … hari (isi 0 untuk menyimpan selamanya)
          <input name="simpan_video_hari" type="number" min="0" max="3650" value="${atur.simpan_video_hari}"></label>
        <p class="redup kecil-teks">Video yang sudah terhapus tidak bisa dikembalikan. Pemeriksaan berjalan saat aplikasi dinyalakan dan setiap 6 jam.</p>
        <button class="tombol utama">Simpan</button> <span id="info-atur" class="redup"></span>
      </form>`;
    pasangPemilihTema(document.getElementById('kartu-tema'), atur.tema);
    const formAtur = document.getElementById('form-atur');
    formAtur.addEventListener('submit', async (e) => {
      e.preventDefault();
      await api('/pengaturan', { data: Object.fromEntries(new FormData(formAtur)) });
      document.getElementById('info-atur').textContent = 'Tersimpan.';
    });
  },
};
