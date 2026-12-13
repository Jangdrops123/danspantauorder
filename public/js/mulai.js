// Masuk / keluar dan perpindahan halaman.
(function () {
  const layarMasuk = document.getElementById('layar-masuk');
  const aplikasi = document.getElementById('aplikasi');
  const form = document.getElementById('form-masuk');
  const galat = document.getElementById('galat-masuk');
  let modeSiapkan = false;

  async function mulai() {
    let d;
    try {
      d = await api('/saya');
    } catch (e) {
      document.body.innerHTML = `<p style="padding:24px">${esc(e.message)}</p>`;
      return;
    }
    terapkanTema(d.tema); // tema resmi dari server, berlaku juga di layar masuk
    terapkanProfil(d.profil); // nama usaha dan logo
    PAJAK_AKTIF = !!d.pajakAktif;
    if (d.pengguna) { SAYA = d.pengguna; pasangPilihPerusahaan(d.pengguna); await muatPetaFoto(); return tampilAplikasi(d.pengguna); }
    modeSiapkan = d.perluSiapkan;
    layarMasuk.hidden = false;
    document.getElementById('baris-nama').hidden = !modeSiapkan;
    document.getElementById('tombol-masuk').textContent = modeSiapkan ? 'Buat akun admin' : 'Masuk';
    document.getElementById('info-masuk').textContent = modeSiapkan
      ? 'Aplikasi baru dipasang. Buat akun admin pertama (kata sandi minimal 8 karakter).'
      : 'Masuk untuk melanjutkan.';
    form.sandi.autocomplete = modeSiapkan ? 'new-password' : 'current-password';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    galat.hidden = true;
    const data = { username: form.username.value, sandi: form.sandi.value, nama: form.nama.value };
    try {
      const d = await api(modeSiapkan ? '/siapkan' : '/masuk', { data });
      form.reset();
      layarMasuk.hidden = true;
      PAJAK_AKTIF = !!(await api('/saya').catch(() => ({}))).pajakAktif;
      await muatPetaFoto();
      tampilAplikasi(d.pengguna);
    } catch (err) {
      galat.textContent = err.message;
      galat.hidden = false;
    }
  });

  document.getElementById('tombol-keluar').addEventListener('click', async () => {
    await api('/keluar', { data: {} }).catch(() => {});
    SAYA = null;
    location.hash = '';
    location.reload();
  });

  function tampilAplikasi(pengguna) {
    SAYA = pengguna;
    pasangPilihPerusahaan(pengguna); // harus sebelum halaman pertama dimuat, supaya datanya langsung milik perusahaan yang dipilih
    aplikasi.hidden = false;
    document.getElementById('nama-pengguna').textContent = `${pengguna.nama} (${pengguna.peran})`;
    document.getElementById('inisial').textContent = pengguna.nama.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).slice(0, 2).map((k) => k[0]).join('').toUpperCase();
    // Kolom cari di atas: Enter membuka Lacak Pesanan dengan kata itu.
    document.getElementById('cari-atas').addEventListener('submit', (e) => {
      e.preventDefault();
      const kata = e.target.kata.value.trim();
      if (!kata) return;
      e.target.kata.value = '';
      location.hash = `#/pesanan?cari=${encodeURIComponent(kata)}`;
    });
    pasangMenu(pengguna);
    window.addEventListener('hashchange', pindah);
    pindah();
    segarkanAngkaRetur();
    // Info dari pengembang yang belum dibaca: jendela yang wajib dilewati lewat tombol "Baca Info".
    periksaInfoBaru();
  }

  let halAktif = null;
  let hashSekarang = location.hash;
  async function pindah() {
    // Isian belum disimpan: kembalikan alamat dulu, tanya, lalu buka tujuan kalau pengguna memilih tinggalkan.
    if (adaIsianBelumDisimpan()) {
      const tujuan = location.hash;
      history.replaceState(null, '', hashSekarang);
      if (!await bolehTinggalkan()) return;
      tutupDialog();
      history.replaceState(null, '', tujuan);
    }
    hashSekarang = location.hash;
    lepasJagaan();
    const [, nama = '', ...sisa] = location.hash.split('?')[0].split('/');
    // Halaman hanya dibuka kalau akun ini berhak: halaman admin untuk admin, halaman lain
    // sesuai menu yang dicentang untuk perannya. (Server tetap menjaga datanya sendiri.)
    const kunci = [nama, ...sisa].join('/');
    const berhak = HAL[nama] && (HAL[nama].bebas || (HAL[nama].admin ? SAYA.peran === 'admin' : boleh(kunci)));
    if (!berhak) {
      const tujuan = halamanPertama();
      if (location.hash !== tujuan) { location.hash = tujuan; return; }
    }
    const hal = berhak ? nama : 'sandi';
    const isi = document.getElementById('isi');
    if (halAktif && HAL[halAktif].tinggal) HAL[halAktif].tinggal();
    halAktif = hal;
    tandaiMenu(`#/${[hal, ...(hal === nama ? sisa : [])].join('/')}`);
    const param = new URLSearchParams(location.hash.split('?')[1] || '');
    isi.innerHTML = '<p class="redup">Memuat…</p>';
    try {
      await HAL[hal].muat(isi, param, sisa);
      tandaiTersimpan(); // isi awal form (termasuk yang diisi dari data) = belum ada perubahan
    } catch (e) {
      isi.innerHTML = `<div class="peringatan merah">${esc(e.message)}</div>`;
    }
  }

  // Jendela berisi form yang sudah diisi: klik di luar jendela atau Esc bertanya dulu, tidak langsung menutup.
  const dlg = document.getElementById('dialog');
  // data-diisi juga dibaca pengaman pindah halaman (jaga-isian.js).
  dlg.addEventListener('input', (e) => { if (e.target.closest('form')) dlg.dataset.diisi = '1'; });
  dlg.addEventListener('close', () => { delete dlg.dataset.diisi; });
  const tanyaTutup = async () => { if (await tanya('Ada isian yang belum disimpan. Tutup jendela ini?', { judul: 'Isian belum disimpan', ya: 'Tutup', bahaya: true })) tutupDialog(); };
  dlg.addEventListener('click', (e) => { if (e.target.id === 'dialog') { if (dlg.dataset.diisi) tanyaTutup(); else tutupDialog(); } });
  dlg.addEventListener('cancel', (e) => { if (dlg.dataset.diisi) { e.preventDefault(); tanyaTutup(); } });
  mulai();
})();
