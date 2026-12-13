// Admin > Profil Perusahaan, Admin > Riwayat Perubahan, dan halaman "Ganti Kata Sandi" (untuk semua akun).

/** Pasang nama usaha dan logo di menu samping dan layar masuk. */
function terapkanProfil(profil) {
  const nama = (profil && profil.nama) || 'Dans Group';
  for (const el of document.querySelectorAll('[data-nama-usaha]')) el.textContent = nama;
  for (const el of document.querySelectorAll('.logo')) {
    if (!el.dataset.ikon) el.dataset.ikon = el.innerHTML; // simpan ikon bawaan untuk dipakai lagi saat logo dihapus
    if (profil && profil.logo) {
      el.classList.add('berlogo');
      el.innerHTML = `<img src="/api/logo?v=${encodeURIComponent(profil.logo)}" alt="">`;
    } else {
      el.classList.remove('berlogo');
      el.innerHTML = el.dataset.ikon;
    }
  }
  pasangIkonTab(nama, profil && profil.logo ? `/api/logo?v=${encodeURIComponent(profil.logo)}` : '');
}

/** Judul dan ikon tab browser; tanpa logo memakai logo bawaan. */
function pasangIkonTab(nama, logo) {
  document.title = `${nama} — ERP`;
  const ikon = document.querySelector('link[rel=icon]');
  if (ikon) { ikon.removeAttribute('type'); ikon.href = logo || '/logo.svg'; }
}

HAL.profil = {
  admin: true,
  async muat(isi) {
    let p = await api('/profil');
    isi.innerHTML = `
      ${kepala('Profil Perusahaan', 'Nama dan logo tampil di menu samping dan layar masuk. Nanti dipakai juga di kop PO, slip gaji, dan laporan.')}
      <div class="dua-kolom">
        <form class="kartu" id="form-profil">
          <h2>Data perusahaan</h2>
          <label>Nama usaha<input name="nama" maxlength="60" placeholder="Dans Group"></label>
          <label>Alamat<input name="alamat" maxlength="200"></label>
          <label>Telepon / WhatsApp<input name="telepon" maxlength="30"></label>
          <label>Email<input name="email" type="email" maxlength="80"></label>
          <label>NPWP<input name="npwp" maxlength="30"></label>
          <label class="centang"><input type="checkbox" id="pajak-aktif" ${PAJAK_AKTIF ? 'checked' : ''}> <span>Usaha ini sudah menjalankan pajak</span></label>
          <p class="redup kecil-teks" style="margin-top:-4px">Selama belum dicentang, isian PPN dan hitungan pajak disembunyikan di semua menu. Tarifnya diatur di <a href="#/pajak-atur">Pengaturan Pajak</a>.</p>
          <p class="galat" id="galat-profil" hidden></p>
          <button class="tombol utama">Simpan</button> <span class="redup" id="info-profil"></span>
        </form>
        <div class="kartu">
          <h2>Logo</h2>
          <div class="baris" style="margin-bottom:12px"><span class="logo logo-besar"></span><span class="redup kecil-teks">Gambar PNG, JPG, atau WEBP, maksimal 1 MB. Paling bagus berbentuk persegi.</span></div>
          <div class="baris">
            <button type="button" class="tombol utama" id="pilih-logo">Pilih gambar logo</button>
            <button type="button" class="tombol" id="hapus-logo">Hapus logo</button>
            <input type="file" id="file-logo" accept="image/png,image/jpeg,image/webp" hidden>
          </div>
          <p class="galat" id="galat-logo" hidden></p>
        </div>
      </div>`;

    const form = document.getElementById('form-profil');
    const isiForm = () => { for (const k of ['nama', 'alamat', 'telepon', 'email', 'npwp']) form[k].value = p[k] || ''; };
    const segarkan = () => {
      terapkanProfil(p);
      document.getElementById('hapus-logo').disabled = !p.logo;
    };
    isiForm();
    segarkan();
    document.getElementById('pajak-aktif').onchange = async (e) => {
      try { await api('/pajak', { data: { aktif: e.target.checked } }); PAJAK_AKTIF = e.target.checked; } catch (err) { e.target.checked = !e.target.checked; beritahu(err.message); }
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const g = document.getElementById('galat-profil');
      g.hidden = true;
      try {
        p = await api('/profil', { data: Object.fromEntries(new FormData(form)) });
        isiForm();
        segarkan();
        document.getElementById('info-profil').textContent = 'Tersimpan.';
      } catch (err) { g.textContent = err.message; g.hidden = false; }
    });

    const file = document.getElementById('file-logo');
    const galatLogo = document.getElementById('galat-logo');
    document.getElementById('pilih-logo').onclick = () => file.click();
    file.onchange = async () => {
      if (!file.files[0]) return;
      galatLogo.hidden = true;
      try { p = await api('/profil/logo', { file: file.files[0] }); segarkan(); } catch (err) { galatLogo.textContent = err.message; galatLogo.hidden = false; }
      file.value = '';
    };
    document.getElementById('hapus-logo').onclick = async () => {
      if (!await tanya('Hapus logo? Aplikasi kembali memakai ikon bawaan.', { ya: 'Hapus', bahaya: true })) return;
      p = await api('/profil/logo/hapus', { data: {} });
      segarkan();
    };
  },
};

HAL.riwayat = {
  admin: true,
  async muat(isi, param) {
    const st = { cari: param.get('cari') || '', halaman: 1, perHalaman: perHalamanTersimpan('riwayat') };
    isi.innerHTML = `
      ${kepala('Riwayat Perubahan', 'Catatan otomatis: siapa mengubah apa, dan kapan. Scan resi tidak dicatat di sini karena jumlahnya sangat banyak.')}
      <div class="baris" style="margin-bottom:12px"><input id="cari-riwayat" placeholder="Cari nama orang, jenis perubahan, atau isinya…" value="${esc(st.cari)}"></div>
      <div class="kartu" id="tabel-riwayat"></div>`;
    const tabel = document.getElementById('tabel-riwayat');
    const muat = async () => {
      const d = await api(`/riwayat?${new URLSearchParams(st)}`);
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Waktu</th><th>Oleh</th><th>Perubahan</th><th>Rincian</th></tr>
        ${d.baris.map((b) => `<tr><td style="white-space:nowrap">${tgl(b.pada)}</td><td>${esc(b.oleh || '-')}</td><td><b>${esc(b.aksi)}</b></td><td class="kecil-teks redup" style="overflow-wrap:anywhere">${esc(b.rincian || '')}</td></tr>`).join('')}
      </table></div>
      <div class="paginasi" id="pg-riwayat"></div>` : '<p class="redup">Belum ada catatan.</p>';
      if (d.baris.length) pasangPaginasi(document.getElementById('pg-riwayat'), { nama: 'riwayat', total: d.total, halaman: d.halaman, perHalaman: d.perHalaman, ubah: (h, n) => { st.halaman = h; st.perHalaman = n; muat(); } });
    };
    let tunda;
    document.getElementById('cari-riwayat').addEventListener('input', (e) => {
      clearTimeout(tunda);
      tunda = setTimeout(() => { st.cari = e.target.value; st.halaman = 1; muat(); }, 300);
    });
    await muat();
  },
};

// Boleh dibuka semua akun, apa pun hak aksesnya.
HAL.sandi = {
  bebas: true,
  async muat(isi) {
    isi.innerHTML = `
      ${kepala('Ganti Kata Sandi', `Untuk akun ${SAYA.username}. Perangkat lain yang masih masuk dengan akun ini akan dikeluarkan.`)}
      <form class="kartu" id="form-sandi" style="max-width:460px">
        <label>Kata sandi sekarang<input name="lama" type="password" required autocomplete="current-password"></label>
        <label>Kata sandi baru (minimal 8 karakter)<input name="baru" type="password" required minlength="8" autocomplete="new-password"></label>
        <label>Ulangi kata sandi baru<input name="ulang" type="password" required minlength="8" autocomplete="new-password"></label>
        <p class="galat" id="galat-sandi" hidden></p>
        <button class="tombol utama">Ganti kata sandi</button>
      </form>
      <div id="info-sandi"></div>`;
    const form = document.getElementById('form-sandi');
    const g = document.getElementById('galat-sandi');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      g.hidden = true;
      if (form.baru.value !== form.ulang.value) { g.textContent = 'Ulangan kata sandi baru tidak sama.'; g.hidden = false; return; }
      try {
        await api('/sandi-saya', { data: { lama: form.lama.value, baru: form.baru.value } });
        form.reset();
        document.getElementById('info-sandi').innerHTML = '<div class="peringatan hijau"><div><b>Kata sandi sudah diganti.</b></div></div>';
      } catch (err) { g.textContent = err.message; g.hidden = false; }
    });
  },
};
