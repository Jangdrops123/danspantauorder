// Kartu "Toko" di halaman Pengguna & Pengaturan (khusus admin).
function pasangKelolaToko(wadah) {
  wadah.innerHTML = `
    <h2>Toko</h2>
    <p class="redup kecil-teks">Daftarkan semua toko di tiap marketplace, juga toko offline. Nama toko dipakai untuk membedakan pesanan.<br>Upload file orderan saat ini baru bisa untuk <b>Shopee</b> dan <b>TikTok</b>. Kanal lain sudah bisa didaftarkan dulu.</p>
    <div id="tabel-toko"></div>
    <form class="baris" id="form-toko" style="margin-top:12px">
      <select name="marketplace" style="flex:0 0 160px" aria-label="Kanal penjualan">${DAFTAR_MP.map((m) => `<option value="${m.kunci}">${m.nama}</option>`).join('')}</select>
      <input name="nama" placeholder="Nama toko, misalnya Tempuny" required maxlength="40">
      <select name="perusahaan_id" style="flex:0 0 190px" aria-label="Perusahaan pemilik toko"></select>
      <button class="tombol utama">Tambah toko</button>
    </form>
    <p class="galat" id="galat-toko" hidden></p>`;

  const tabel = wadah.querySelector('#tabel-toko');
  const galat = wadah.querySelector('#galat-toko');
  let daftar = [];
  let perusahaan = [];
  const pilihanPerusahaan = (terpilih) => perusahaan.filter((p) => p.aktif || p.id === terpilih).map((p) => `<option value="${p.id}" ${p.id === terpilih ? 'selected' : ''}>${esc(p.nama)}</option>`).join('');
  const gambar = (d) => {
    daftar = d;
    tabel.innerHTML = d.length ? `<div class="bungkus-tabel"><table>
      <tr><th>Toko</th><th>Perusahaan</th><th class="kanan">Pesanan</th><th>Pencairan masuk ke</th><th>Status</th><th></th></tr>
      ${d.map((t) => `<tr>
        <td>${lencanaMp(t.marketplace, t.nama)}</td>
        <td>${perusahaan.length > 1 ? `<select data-milik="${t.id}" style="width:auto;padding:5px 8px" aria-label="Perusahaan pemilik ${esc(t.nama)}">${pilihanPerusahaan(t.perusahaan_id)}</select>` : esc(t.perusahaan || '-')}</td>
        <td class="kanan">${t.jumlah_pesanan}</td>
        <td>${t.akun_kas ? `<b>${esc(t.akun_kas)}</b><br><span class="redup kecil-teks">sejak ${tgl(t.kas_mulai, false)}</span>` : '<span class="redup">belum diatur</span>'}
          <button class="tombol kecil" data-akun="${t.id}" style="margin-left:6px">Atur</button></td>
        <td>${t.aktif ? '<span class="lencana s-selesai">Aktif</span>' : '<span class="lencana s-batal">Nonaktif</span>'}</td>
        <td class="kanan">
          <button class="tombol kecil" data-nama="${t.id}" data-lama="${esc(t.nama)}">Ganti nama</button>
          <button class="tombol kecil" data-aktif="${t.id}" data-nilai="${t.aktif ? 0 : 1}">${t.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
        </td>
      </tr>`).join('')}
    </table></div>` : '<p class="redup">Belum ada toko.</p>';
  };
  const coba = async (kerja) => {
    galat.hidden = true;
    try { gambar(await kerja()); } catch (e) { galat.textContent = e.message; galat.hidden = false; }
  };

  tabel.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.dataset.akun) {
      aturAkunPencairan(daftar.find((x) => String(x.id) === t.dataset.akun), gambar);
    } else if (t.dataset.nama) {
      const nama = await minta('Nama toko yang baru:', { judul: 'Ganti nama toko', nilai: t.dataset.lama, wajib: true });
      if (nama) coba(() => api(`/toko/${t.dataset.nama}`, { data: { nama } }));
    } else if (t.dataset.aktif) {
      coba(() => api(`/toko/${t.dataset.aktif}`, { data: { aktif: t.dataset.nilai === '1' } }));
    }
  });
  // Memindahkan toko ke perusahaan lain: seluruh pesanannya ikut pindah.
  tabel.addEventListener('change', async (e) => {
    const idToko = e.target.dataset.milik;
    if (!idToko) return;
    const t = daftar.find((x) => String(x.id) === idToko);
    if (t.jumlah_pesanan && !await tanya(`Pindahkan toko "${t.nama}" beserta ${t.jumlah_pesanan} pesanannya ke perusahaan lain?`, { ya: 'Pindahkan', bahaya: false })) { e.target.value = String(t.perusahaan_id); return; }
    coba(() => api(`/toko/${idToko}`, { data: { perusahaan_id: e.target.value } }));
  });
  const form = wadah.querySelector('#form-toko');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    coba(async () => {
      const d = await api('/toko', { data: Object.fromEntries(new FormData(form)) });
      form.nama.value = '';
      return d;
    });
  });
  // Halaman ini menampilkan semua toko dari semua perusahaan, apa pun perusahaan yang sedang dibuka di atas layar.
  coba(async () => {
    perusahaan = await api('/perusahaan');
    form.perusahaan_id.innerHTML = pilihanPerusahaan(Number(PERUSAHAAN_AKTIF) || (perusahaan.find((p) => p.aktif) || {}).id);
    form.perusahaan_id.hidden = perusahaan.filter((p) => p.aktif).length < 2;
    return api('/toko?semua=1');
  });
}

/** Dialog: pencairan toko ini masuk ke akun Kas & Bank yang mana, dan dicatat mulai tanggal berapa. */
async function aturAkunPencairan(t, sesudah) {
  const akun = await api('/kas/pilihan');
  const hariIni = hariIniTeks();
  bukaDialog(`<form id="form-akun-toko">
    <h2>Akun pencairan: ${esc(t.nama)}</h2>
    <p class="redup">Setiap kali file pencairan di-upload, uang yang cair untuk toko ini otomatis tercatat sebagai uang masuk di akun yang dipilih.</p>
    ${akun.length ? '' : '<div class="peringatan kuning"><div>Belum ada akun di menu <a href="#/kas-bank">Kas & Bank</a>. Buat dulu akun rekening tempat marketplace mencairkan uang.</div></div>'}
    <label>Pencairan masuk ke akun<select name="akun_id"><option value="">— tidak dicatat ke Kas & Bank —</option>${akun.map((a) => `<option value="${a.id}" ${t.akun_kas_id === a.id ? 'selected' : ''}>${esc(a.nama)}${ketSaldo(a)}</option>`).join('')}</select></label>
    <label>Catat pencairan mulai tanggal<input name="mulai" type="date" value="${esc(t.kas_mulai || hariIni)}"></label>
    <p class="redup kecil-teks" style="margin-top:-6px">Pencairan sebelum tanggal ini tidak dicatat, karena uangnya dianggap sudah termasuk di saldo awal akun. Kalau tanggalnya dimundurkan, pencairan lama sejak tanggal itu langsung ikut dicatat.</p>
    <p class="galat" id="galat-dialog" hidden></p>
    <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
  </form>`);
  document.getElementById('batal-dialog').onclick = tutupDialog;
  document.getElementById('form-akun-toko').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const tombol = f.querySelector('button');
    tombol.disabled = true;
    try {
      const h = await api(`/toko/${t.id}/akun-kas`, { data: { akun_id: f.akun_id.value, mulai: f.mulai.value } });
      tutupDialog();
      sesudah(h.toko);
      if (h.kas.total) beritahu(`Pencairan yang sudah ada sejak tanggal itu ikut dicatat: ${rp(h.kas.total)} dari ${h.kas.pesanan} pesanan.`);
    } catch (err) { galatDiDialog(err); tombol.disabled = false; }
  };
}
