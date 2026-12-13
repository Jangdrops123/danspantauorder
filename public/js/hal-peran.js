// Admin > Hak Akses: tiap peran punya ceklis menu, dikelompokkan per dropdown.
HAL.peran = {
  admin: true,
  async muat(isi) {
    const kelompok = menuUntukCeklis();
    isi.innerHTML = `
      ${kepala('Hak Akses', 'Tentukan menu apa saja yang boleh dibuka tiap peran. Akun mengikuti perannya (diatur di Akun Pengguna).')}
      <form class="kartu baris" id="form-peran-baru">
        <b>Peran baru</b>
        <input name="nama" placeholder="Nama peran, misalnya Gudang atau Keuangan" required maxlength="30">
        <button class="tombol utama">Tambah peran</button>
      </form>
      <p class="galat" id="galat-peran" hidden></p>
      <div id="daftar-peran"></div>`;

    const wadah = document.getElementById('daftar-peran');
    const galat = document.getElementById('galat-peran');
    const tampilGalat = (e) => { galat.textContent = e.message; galat.hidden = false; galat.scrollIntoView({ block: 'center' }); };

    const gambar = (daftar) => {
      galat.hidden = true;
      wadah.innerHTML = daftar.map((p) => {
        if (p.tetap) {
          return `<div class="kartu"><div class="kepala-kartu"><h2>${esc(p.nama)}</h2><span class="lencana s-selesai">semua menu</span></div>
            <p class="redup" style="margin:0">Peran Admin selalu boleh membuka semua menu, termasuk kelompok Admin. Tidak bisa diubah, supaya aplikasi tidak pernah terkunci. Dipakai ${p.jumlah_pengguna} akun.</p></div>`;
        }
        return `<form class="kartu kartu-peran" data-id="${p.id}">
          <div class="kepala-kartu">
            <label style="margin:0;flex:1 1 220px">Nama peran<input name="nama" value="${esc(p.nama)}" maxlength="30" required></label>
            <span class="redup kecil-teks">Dipakai ${p.jumlah_pengguna} akun · <span data-hitung>${p.izin.length}</span> menu dicentang</span>
          </div>
          <div class="kisi-izin">
            ${kelompok.map((g) => `<fieldset class="grup-izin">
              <legend><label class="centang"><input type="checkbox" data-semua> <b>${esc(g.grup)}</b></label></legend>
              ${g.butir.map((b) => `<label class="centang"><input type="checkbox" name="izin" value="${esc(b.kunci)}" ${p.izin.includes(b.kunci) ? 'checked' : ''}>
                <span>${esc(b.nama)}</span>${b.segera ? '<span class="tanda-segera">segera</span>' : ''}</label>`).join('')}
            </fieldset>`).join('')}
          </div>
          <div class="baris" style="margin-top:14px">
            <button class="tombol utama">Simpan</button>
            <button type="button" class="tombol" data-hapus="${p.id}" ${p.jumlah_pengguna ? 'disabled title="Masih dipakai akun"' : ''}>Hapus peran</button>
            <span class="redup" data-info></span>
          </div>
        </form>`;
      }).join('');
      for (const f of wadah.querySelectorAll('.kartu-peran')) segarkanCentang(f);
    };

    /** Samakan kotak "centang semua" tiap kelompok dan angka jumlah menu. */
    const segarkanCentang = (form) => {
      for (const g of form.querySelectorAll('.grup-izin')) {
        const kotak = [...g.querySelectorAll('input[name=izin]')];
        const semua = g.querySelector('[data-semua]');
        const jumlah = kotak.filter((k) => k.checked).length;
        semua.checked = jumlah === kotak.length;
        semua.indeterminate = jumlah > 0 && jumlah < kotak.length;
      }
      form.querySelector('[data-hitung]').textContent = form.querySelectorAll('input[name=izin]:checked').length;
    };

    wadah.addEventListener('change', (e) => {
      const form = e.target.closest('.kartu-peran');
      if (!form) return;
      if (e.target.matches('[data-semua]')) {
        for (const k of e.target.closest('.grup-izin').querySelectorAll('input[name=izin]')) k.checked = e.target.checked;
      }
      segarkanCentang(form);
      form.querySelector('[data-info]').textContent = 'Belum disimpan';
    });

    wadah.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.target.closest('.kartu-peran');
      const izin = [...form.querySelectorAll('input[name=izin]:checked')].map((k) => k.value);
      try {
        gambar(await api(`/peran/${form.dataset.id}`, { data: { nama: form.nama.value, izin } }));
        const info = wadah.querySelector(`.kartu-peran[data-id="${form.dataset.id}"] [data-info]`);
        if (info) info.textContent = 'Tersimpan. Berlaku saat akun itu membuka halaman berikutnya.';
      } catch (err) { tampilGalat(err); }
    });

    wadah.addEventListener('click', async (e) => {
      const idHapus = e.target.dataset.hapus;
      if (!idHapus || e.target.disabled) return;
      if (!await tanya('Hapus peran ini?', { ya: 'Hapus', bahaya: true })) return;
      try { gambar(await api(`/peran/${idHapus}/hapus`, { data: {} })); } catch (err) { tampilGalat(err); }
    });

    const baru = document.getElementById('form-peran-baru');
    baru.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        gambar(await api('/peran', { data: { nama: baru.nama.value, izin: [] } }));
        baru.reset();
      } catch (err) { tampilGalat(err); }
    });

    gambar(await api('/peran'));
  },
};
