// Beberapa perusahaan dalam satu aplikasi: pilihan perusahaan di atas layar, halaman Admin > Perusahaan,
// dan dialog pengaturan perusahaan untuk akun.

// Perusahaan yang sedang dibuka: nomor perusahaan (teks) atau '' = semua perusahaan (hanya direktur / admin).
// Dikirim ke server pada setiap permintaan (lihat api() di inti.js); server tetap memeriksa haknya.
let PERUSAHAAN_AKTIF = '';

/** Tentukan perusahaan yang dibuka saat aplikasi dimulai, dan pasang pilihannya di atas layar. */
function pasangPilihPerusahaan(pengguna) {
  const akses = pengguna.perusahaan || { semua: false, daftar: [] };
  let simpanan = '';
  try { simpanan = localStorage.getItem('dpo_perusahaan') || ''; } catch (e) { /* abaikan */ }
  const sah = (v) => (v === '' ? akses.semua : akses.daftar.some((p) => String(p.id) === v));
  PERUSAHAAN_AKTIF = sah(simpanan) ? simpanan : (akses.semua ? '' : String((akses.daftar[0] || {}).id || ''));

  const pilih = document.getElementById('pilih-perusahaan');
  if (!pilih) return;
  // Satu perusahaan saja: tidak ada yang perlu dipilih.
  pilih.hidden = akses.daftar.length < 2;
  pilih.innerHTML = `${akses.semua ? '<option value="">Semua perusahaan</option>' : ''}${akses.daftar.map((p) => `<option value="${p.id}">${esc(p.nama)}</option>`).join('')}`;
  pilih.value = PERUSAHAAN_AKTIF;
  // Tab browser mengikuti perusahaan yang dibuka; perusahaan tanpa logo memakai logo usaha.
  const p = PERUSAHAAN_AKTIF && profilPerusahaan(PERUSAHAAN_AKTIF);
  if (p) pasangIkonTab(p.nama, p.logo ? `/api/perusahaan/${p.id}/logo?v=${encodeURIComponent(p.logo)}` : (document.querySelector('link[rel=icon]') || {}).href);
  pilih.onchange = () => {
    try { localStorage.setItem('dpo_perusahaan', pilih.value); } catch (e) { /* abaikan */ }
    location.reload(); // semua angka di layar dimuat ulang untuk perusahaan yang dipilih
  };
}

/**
 * Profil perusahaan untuk kepala dokumen cetak: perusahaan pemilik dokumen (`id`), kalau tidak ada perusahaan yang
 * sedang dibuka, kalau tidak ada satu-satunya perusahaan akun ini. Kosong kalau tidak bisa ditentukan.
 */
function profilPerusahaan(id) {
  const daftar = SAYA && SAYA.perusahaan ? SAYA.perusahaan.daftar : [];
  return daftar.find((p) => String(p.id) === String(id || '')) || daftar.find((p) => String(p.id) === PERUSAHAAN_AKTIF) || (daftar.length === 1 ? daftar[0] : null);
}

/** Nama perusahaan yang sedang dibuka ('' kalau semua). */
function namaPerusahaanAktif() {
  const p = SAYA && SAYA.perusahaan ? SAYA.perusahaan.daftar.find((x) => String(x.id) === PERUSAHAAN_AKTIF) : null;
  return p ? p.nama : '';
}

/** Benar kalau yang dibuka "Semua perusahaan" dan perusahaannya lebih dari satu: baris perlu diberi nama perusahaannya. */
function semuaPerusahaanDibuka() {
  return PERUSAHAAN_AKTIF === '' && !!(SAYA && SAYA.perusahaan && SAYA.perusahaan.daftar.length > 1);
}

HAL.perusahaan = {
  admin: true,
  async muat(isi) {
    isi.innerHTML = `
      ${kepala('Perusahaan', 'Satu aplikasi untuk beberapa perusahaan. Tiap toko milik satu perusahaan, dan tiap akun diberi perusahaan yang boleh dibukanya.')}
      <div class="kartu"><div id="tabel-perusahaan"></div>
        <form class="baris" id="form-perusahaan" style="margin-top:12px">
          <input name="nama" placeholder="Nama perusahaan baru, misalnya Tempuny" required minlength="2" maxlength="60">
          <button class="tombol utama">Tambah perusahaan</button>
        </form>
        <p class="galat" id="galat-perusahaan" hidden></p>
      </div>
      <div class="peringatan biru"><div>
        <b>Urutan mengaturnya:</b> 1) tambahkan perusahaannya di sini, 2) tentukan pemilik tiap toko di <a href="#/toko">Toko Marketplace</a>, 3) tentukan perusahaan tiap akun di <a href="#/pengguna">Akun Pengguna</a>.
        Pesanan, pencairan, retur, dan laba otomatis mengikuti tokonya. Stok dan pembelian juga terpisah per perusahaan; barang berpindah lewat menu Gudang &gt; <a href="#/transfer-stok">Transfer Stok</a>. Rekening, pengeluaran, dan gaji juga ikut perusahaannya: pemilik rekening diatur di <a href="#/kas-bank">Kas &amp; Bank</a>, perusahaan karyawan di <a href="#/karyawan">Data Karyawan</a>, dan hutang di antara perusahaan tampil di <a href="#/antar-perusahaan">Hutang Antar Perusahaan</a>. Buku Besar, Laporan Keuangan, dan Pajak juga sudah per perusahaan; direktur melihat gabungannya di Laporan Keuangan, tab Gabungan. Isi alamat, NPWP, dan logo tiap perusahaan lewat tombol "Profil &amp; logo".
      </div></div>
      <div class="kartu"><h2>Pembagian tersimpan</h2>
        <p class="redup">Untuk biaya dan gaji yang dipakai bersama. Simpan pembagian yang sering dipakai (misalnya "Sewa gedung 60/40"), lalu tinggal dipilih saat mencatat pengeluaran. Persentasenya tetap bisa diubah saat mencatat.</p>
        <div id="tabel-pola"></div>
        <form id="form-pola" style="margin-top:12px">
          <div class="baris"><input name="nama" placeholder="Nama pembagian, misalnya Sewa gedung 60/40" required minlength="2" maxlength="60" style="flex:2"><span id="persen-pola" class="baris" style="flex:3"></span>
          <button class="tombol utama">Simpan pembagian</button></div>
        </form>
        <p class="galat" id="galat-pola" hidden></p>
      </div>`;
    const tabel = document.getElementById('tabel-perusahaan');
    const galat = document.getElementById('galat-perusahaan');
    const gambar = (d) => {
      daftarP = d;
      tabel.innerHTML = `<div class="bungkus-tabel"><table>
        <tr><th>Perusahaan</th><th class="kanan">Toko</th><th class="kanan">Akun</th><th>Status</th><th></th></tr>
        ${d.map((p) => `<tr><td><b>${esc(p.nama)}</b></td><td class="kanan">${p.jumlah_toko}</td><td class="kanan">${p.jumlah_akun}</td>
          <td>${p.aktif ? '<span class="lencana s-selesai">Aktif</span>' : '<span class="lencana s-batal">Nonaktif</span>'}</td>
          <td class="kanan"><button class="tombol kecil" data-profil="${p.id}">Profil &amp; logo</button>
            <button class="tombol kecil" data-nama="${p.id}" data-lama="${esc(p.nama)}">Ganti nama</button>
            <button class="tombol kecil" data-aktif="${p.id}" data-nilai="${p.aktif ? 0 : 1}">${p.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button></td></tr>`).join('')}
      </table></div>`;
    };
    const coba = async (kerja) => { galat.hidden = true; try { gambar(await kerja()); } catch (e) { galat.textContent = e.message; galat.hidden = false; } };
    let daftarP = [];
    /** Profil untuk dokumen cetak dan pajak: alamat, telepon, email, NPWP, dan logo tiap perusahaan. */
    const formProfil = (p) => {
      bukaDialog(`<form id="form-profil-p">
        <h2>Profil ${esc(p.nama)}</h2>
        <p class="redup">Dipakai di kepala dokumen cetak milik perusahaan ini (PO, bukti barang masuk, laporan, struk kasir) dan di rekap pajaknya.</p>
        <label>Alamat<input name="alamat" maxlength="200" value="${esc(p.alamat || '')}"></label>
        <div class="baris"><label>Telepon<input name="telepon" maxlength="40" value="${esc(p.telepon || '')}"></label>
          <label>Email<input name="email" maxlength="80" value="${esc(p.email || '')}"></label></div>
        <label>NPWP<input name="npwp" maxlength="40" value="${esc(p.npwp || '')}"></label>
        <label>Logo (PNG, JPG, atau WEBP, maksimal 1 MB)<input type="file" name="file" accept=".png,.jpg,.jpeg,.webp"></label>
        ${p.logo ? `<p class="redup kecil-teks" style="margin-top:-6px"><img src="/api/perusahaan/${p.id}/logo?v=${encodeURIComponent(p.logo)}" alt="Logo ${esc(p.nama)}" style="max-height:40px;vertical-align:middle"> Logo sekarang. <label style="display:inline"><input type="checkbox" name="hapus_logo" style="width:auto"> Hapus logo</label></p>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const f = document.getElementById('form-profil-p');
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          let hasil = await api(`/perusahaan/${p.id}`, { data: { alamat: f.alamat.value, telepon: f.telepon.value, email: f.email.value, npwp: f.npwp.value } });
          if (f.file.files[0]) hasil = await api(`/perusahaan/${p.id}/logo`, { file: f.file.files[0] });
          else if (f.hapus_logo && f.hapus_logo.checked) hasil = await api(`/perusahaan/${p.id}/logo/hapus`, { data: {} });
          tutupDialog();
          gambar(hasil);
          // Profil di ingatan layar ikut diperbarui supaya dokumen cetak langsung memakainya.
          for (const x of hasil) { const lama = SAYA.perusahaan.daftar.find((y) => y.id === x.id); if (lama) Object.assign(lama, { alamat: x.alamat, telepon: x.telepon, email: x.email, npwp: x.npwp, logo: x.logo, nama: x.nama }); }
        } catch (err) { galatDiDialog(err); }
      };
    };
    tabel.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.dataset.profil) { formProfil(daftarP.find((p) => String(p.id) === t.dataset.profil)); return; }
      if (t.dataset.nama) { const nama = await minta('Nama perusahaan yang baru:', { judul: 'Ganti nama perusahaan', nilai: t.dataset.lama, wajib: true }); if (nama) coba(() => api(`/perusahaan/${t.dataset.nama}`, { data: { nama } })); }
      else if (t.dataset.aktif) coba(() => api(`/perusahaan/${t.dataset.aktif}`, { data: { aktif: t.dataset.nilai === '1' } }));
    });
    const form = document.getElementById('form-perusahaan');
    form.addEventListener('submit', (e) => { e.preventDefault(); coba(async () => { const d = await api('/perusahaan', { data: { nama: form.nama.value } }); form.nama.value = ''; return d; }); });
    coba(() => api('/perusahaan'));

    // Pembagian tersimpan.
    const tabelPola = document.getElementById('tabel-pola');
    const galatPola = document.getElementById('galat-pola');
    const formPola = document.getElementById('form-pola');
    const muatPola = async () => {
      const [pola, semua] = await Promise.all([api('/bagi/pola'), api('/perusahaan')]);
      const aktif = semua.filter((p) => p.aktif);
      document.getElementById('persen-pola').innerHTML = aktif.map((p) => `<input type="number" min="0" max="100" step="0.01" data-p="${p.id}" placeholder="${esc(p.nama)} %" aria-label="Persen ${esc(p.nama)}">`).join('');
      formPola.hidden = aktif.length < 2;
      tabelPola.innerHTML = pola.length ? `<div class="bungkus-tabel"><table><tr><th>Nama</th><th>Pembagian</th><th>Status</th><th></th></tr>
        ${pola.map((p) => `<tr ${p.aktif ? '' : 'style="opacity:.55"'}><td><b>${esc(p.nama)}</b></td><td>${esc(p.tulisan)}</td><td>${p.aktif ? 'Dipakai' : 'Nonaktif'}</td>
          <td class="kanan"><button class="tombol kecil" data-pola="${p.id}" data-aktif="${p.aktif ? 0 : 1}">${p.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button></td></tr>`).join('')}</table></div>`
        : `<p class="redup">${aktif.length < 2 ? 'Pembagian baru bisa dibuat kalau perusahaannya lebih dari satu.' : 'Belum ada pembagian tersimpan.'}</p>`;
      tabelPola.onclick = async (e) => {
        const t = e.target;
        if (!t.dataset.pola) return;
        const p = pola.find((x) => String(x.id) === t.dataset.pola);
        try { await api(`/bagi/pola/${p.id}`, { data: { nama: p.nama, bagi: p.bagi.map((b) => ({ perusahaan_id: b.perusahaan_id, persen: b.persen })), aktif: t.dataset.aktif === '1' } }); await muatPola(); } catch (err) { galatPola.textContent = err.message; galatPola.hidden = false; }
      };
    };
    formPola.addEventListener('submit', async (e) => {
      e.preventDefault();
      galatPola.hidden = true;
      const bagi = [...formPola.querySelectorAll('[data-p]')].map((i) => ({ perusahaan_id: Number(i.dataset.p), persen: Number(i.value) || 0 })).filter((x) => x.persen > 0);
      try { await api('/bagi/pola', { data: { nama: formPola.nama.value, bagi } }); formPola.reset(); await muatPola(); } catch (err) { galatPola.textContent = err.message; galatPola.hidden = false; }
    });
    await muatPola();
  },
};

/** Tulisan singkat akses satu akun untuk tabel Akun Pengguna. */
function ringkasAksesPerusahaan(p) {
  if (p.peran === 'admin') return '<span class="lencana s-selesai">Semua (admin)</span>';
  const a = p.perusahaan || { semua: false, daftar: [] };
  if (a.semua) return '<span class="lencana s-selesai">Semua (direktur)</span>';
  return a.daftar.length ? a.daftar.map((x) => esc(x.nama)).join(', ') : '<span class="galat">belum diberi perusahaan</span>';
}

/** Kotak centang perusahaan untuk formulir akun. `akses` = akses akun sekarang (boleh kosong). */
function isianPerusahaanAkun(semuaPerusahaan, akses = { semua: false, daftar: [] }) {
  const punya = new Set(akses.daftar.map((x) => x.id));
  return `<fieldset class="pilih-biaya"><legend>Perusahaan yang boleh dibuka</legend>
    ${semuaPerusahaan.filter((p) => p.aktif).map((p) => `<label class="centang"><input type="checkbox" name="perusahaan" value="${p.id}" ${punya.has(p.id) && !akses.semua ? 'checked' : ''}> <span>${esc(p.nama)}</span></label>`).join('')}
    <label class="centang"><input type="checkbox" name="semua_perusahaan" ${akses.semua ? 'checked' : ''}> <span><b>Semua perusahaan (direktur).</b> Melihat semuanya, termasuk tampilan gabungan.</span></label>
  </fieldset>`;
}

/** Nilai kotak centang perusahaan dari sebuah formulir. */
function kumpulkanPerusahaanAkun(form) {
  return { semua: !!(form.semua_perusahaan && form.semua_perusahaan.checked), ids: [...form.querySelectorAll('[name=perusahaan]:checked')].map((x) => Number(x.value)) };
}

/** Dialog: perusahaan mana saja yang boleh dibuka satu akun. */
function aturPerusahaanAkun(p, semuaPerusahaan, sesudah) {
  bukaDialog(`<form id="form-akses-perusahaan">
    <h2>Perusahaan untuk akun: ${esc(p.nama)}</h2>
    <p class="redup">Akun satu perusahaan hanya melihat data perusahaannya, dan semua yang dibuatnya otomatis atas perusahaan itu. Akun dengan beberapa perusahaan memilihnya di atas layar.</p>
    ${isianPerusahaanAkun(semuaPerusahaan, p.perusahaan)}
    <p class="galat" id="galat-dialog" hidden></p>
    <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
  </form>`);
  document.getElementById('batal-dialog').onclick = tutupDialog;
  document.getElementById('form-akses-perusahaan').onsubmit = async (ev) => {
    ev.preventDefault();
    try { const d = await api(`/pengguna/${p.id}/perusahaan`, { data: kumpulkanPerusahaanAkun(ev.target) }); tutupDialog(); sesudah(d); } catch (err) { galatDiDialog(err); }
  };
}
