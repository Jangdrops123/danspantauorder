// Info Terbaru dari pengembang: pengumuman pembaruan sistem dan kabar lain.
// Info yang belum dibaca memunculkan jendela saat aplikasi dibuka; jendela itu hanya bisa dilewati dengan
// tombol "Baca Info", yang membuka halaman ini (membuka halaman ini menandai infonya sudah dibaca).

const ukuranFile = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** Isi info ditulis sebagai teks biasa: baris kosong = paragraf baru. */
const isiInfoHtml = (isi) => String(isi || '').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

/** Perbarui angka merah di menu Info Terbaru. */
function aturAngkaInfo(n) {
  const el = document.getElementById('angka-info');
  if (!el) return;
  el.textContent = n;
  el.hidden = !n;
}

/** Dipanggil sekali saat aplikasi dibuka: kalau ada info yang belum dibaca, tampilkan jendela yang wajib dilewati. */
async function periksaInfoBaru() {
  let baru = [];
  try { baru = await api('/info/baru'); } catch (e) { return; }
  aturAngkaInfo(baru.length);
  // Sedang di halaman Info: halaman itu sendiri yang menandai sudah dibaca.
  if (!baru.length || location.hash.split('?')[0] === '#/info') return;
  const jendela = document.createElement('dialog');
  jendela.id = 'jendela-info';
  jendela.innerHTML = `<div style="max-width:460px;padding:22px 20px">
    <h2 style="margin-top:0">Ada info baru dari pengembang</h2>
    <p class="redup">Mohon dibaca dulu sebelum melanjutkan${baru.length > 1 ? ` (${baru.length} info)` : ''}:</p>
    <ul style="padding-left:18px;margin:8px 0 16px">${baru.slice(0, 5).map((i) => `<li><b>${esc(i.judul)}</b><br><span class="redup kecil-teks">${tgl(i.terbit_pada)}</span></li>`).join('')}${baru.length > 5 ? `<li class="redup">dan ${baru.length - 5} lainnya</li>` : ''}</ul>
    <button type="button" class="tombol utama besar" id="tombol-baca-info" style="width:100%">Baca Info</button>
  </div>`;
  document.body.appendChild(jendela);
  // Tidak bisa ditutup dengan tombol Esc; satu-satunya jalan keluar adalah tombol "Baca Info".
  jendela.addEventListener('cancel', (e) => e.preventDefault());
  jendela.querySelector('#tombol-baca-info').onclick = () => {
    jendela.close();
    jendela.remove();
    if (location.hash.split('?')[0] === '#/info') location.reload(); else location.hash = '#/info';
  };
  jendela.showModal();
}

HAL.info = {
  bebas: true, // semua akun yang sudah masuk boleh membuka
  async muat(isi) {
    let d = { pengembang: false, baris: [] };
    isi.innerHTML = `
      ${kepala('Info Terbaru', 'Kabar dari pengembang aplikasi: pembaruan sistem, fitur baru, dan pemberitahuan lain. Info baru selalu muncul di sini.')}
      <div id="alat-info"></div>
      <div id="daftar-info"></div>`;
    const wadah = document.getElementById('daftar-info');

    const gambar = () => {
      document.getElementById('alat-info').innerHTML = d.pengembang ? '<div class="baris" style="margin-bottom:12px"><button class="tombol utama" id="info-baru">+ Tulis info baru</button></div>' : '';
      const tombolBaru = document.getElementById('info-baru');
      if (tombolBaru) tombolBaru.onclick = () => formInfo(null);
      wadah.innerHTML = d.baris.length ? d.baris.map((i) => `<div class="kartu" ${i.terbit ? '' : 'style="opacity:.7"'}>
        <div class="baris" style="justify-content:space-between;align-items:flex-start">
          <div><h2 style="margin:0">${esc(i.judul)} ${i.terbit ? (i.dibaca ? '' : '<span class="lencana s-retur">Baru</span>') : '<span class="lencana s-batal">Belum diterbitkan</span>'}</h2>
            <p class="redup kecil-teks" style="margin:4px 0 0">${i.terbit_pada ? tgl(i.terbit_pada) : 'draf'} · dari pengembang${d.pengembang && i.terbit ? ` · sudah dibaca ${i.pembaca} akun` : ''}</p></div>
          ${d.pengembang ? `<div style="white-space:nowrap"><button class="tombol kecil" data-ubah="${i.id}">Ubah</button> <button class="tombol kecil" data-hapus="${i.id}">Hapus</button></div>` : ''}
        </div>
        <div style="margin-top:10px">${isiInfoHtml(i.isi)}</div>
        ${i.ada_lampiran ? `<p style="margin-bottom:0"><a class="tombol" href="/api/info/${i.id}/lampiran">Unduh: ${esc(i.lampiran_nama)} (${ukuranFile(i.lampiran_ukuran)})</a></p>` : ''}
      </div>`).join('') : '<div class="kartu"><p class="redup">Belum ada info.</p></div>';
    };
    const muat = async () => { d = await api('/info'); gambar(); };

    const formInfo = (i) => {
      bukaDialog(`<form id="form-info">
        <h2>${i ? 'Ubah info' : 'Tulis info baru'}</h2>
        <label>Judul<input name="judul" required minlength="3" maxlength="120" value="${esc(i ? i.judul : '')}" placeholder="misalnya: Pembaruan sistem 14 November" autofocus></label>
        <label>Isi<textarea name="isi" rows="10" required maxlength="10000" placeholder="Tulis seperti biasa. Kosongkan satu baris untuk paragraf baru.">${esc(i ? i.isi : '')}</textarea></label>
        <label>Lampiran (opsional, PDF atau gambar, maksimal 10 MB)<input type="file" name="file" accept=".pdf,.png,.jpg,.jpeg,.webp"></label>
        ${i && i.ada_lampiran ? `<p class="redup kecil-teks" style="margin-top:-6px">Lampiran sekarang: ${esc(i.lampiran_nama)}. Memilih file baru menggantinya. <label style="display:inline"><input type="checkbox" name="hapus_lampiran" style="width:auto"> Hapus lampiran</label></p>` : ''}
        <label><input type="checkbox" name="terbit" style="width:auto" ${!i || i.terbit ? 'checked' : ''}> Terbitkan (muncul di semua akun). Tanpa centang, disimpan sebagai draf.</label>
        ${i && i.terbit ? '<label><input type="checkbox" name="ulang" style="width:auto"> Munculkan lagi jendela pemberitahuan untuk semua akun</label>' : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const f = document.getElementById('form-info');
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('button.utama');
        tombol.disabled = true; // cegah terkirim dua kali
        const data = new FormData();
        data.append('judul', f.judul.value);
        data.append('isi', f.isi.value);
        data.append('terbit', f.terbit.checked ? '1' : '0');
        if (f.hapus_lampiran && f.hapus_lampiran.checked) data.append('hapus_lampiran', '1');
        if (f.ulang && f.ulang.checked) data.append('ulang', '1');
        if (f.file.files[0]) data.append('file', f.file.files[0]);
        try { await api(i ? `/info/${i.id}` : '/info', { form: data }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    wadah.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.dataset.ubah) formInfo(d.baris.find((x) => String(x.id) === t.dataset.ubah));
      else if (t.dataset.hapus) {
        if (!await tanya('Hapus info ini? Lampirannya ikut terhapus.', { ya: 'Hapus', bahaya: true })) return;
        try { await api(`/info/${t.dataset.hapus}/hapus`, { data: {} }); await muat(); } catch (err) { beritahu(err.message); }
      }
    });

    await muat();
    // Membuka halaman ini = sudah membaca: jendela pemberitahuan tidak muncul lagi untuk info yang ada sekarang.
    // (Tanda "Baru" di daftar tetap terlihat pada kunjungan ini supaya jelas mana yang baru.)
    try { await api('/info/baca', { data: {} }); aturAngkaInfo(0); } catch (e) { /* abaikan */ }
  },
};
