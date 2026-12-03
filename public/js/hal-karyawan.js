// Kepegawaian > Data Karyawan (termasuk aturan kepegawaian) dan Kepegawaian > Kinerja.
HAL.karyawan = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    let d = { baris: [], status: {}, ptkp: [], aturan: {}, akun: [] };
    let kata = '';
    isi.innerHTML = `
      ${kepala('Data Karyawan', 'Biodata, gaji, dan akun masuk tiap karyawan. Data ini dipakai Absensi, Cuti, Lembur, Kasbon, dan Penggajian.')}
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-karyawan" placeholder="Cari nama, nomor, atau jabatan…">
        <button class="tombol utama" id="karyawan-baru">+ Karyawan</button>
        ${tombolImpor('karyawan')}
        ${admin ? '<button class="tombol" id="aturan-pegawai">Aturan kepegawaian</button>' : ''}
      </div>
      <div class="kartu" id="tabel-karyawan"></div>`;
    const tabel = document.getElementById('tabel-karyawan');

    const gambar = () => {
      const aktif = d.baris.filter((k) => k.aktif);
      tabel.innerHTML = d.baris.length ? `<p class="redup" style="margin-top:0">${aktif.length} karyawan aktif · total gaji pokok + tunjangan ${rp(aktif.reduce((s, k) => s + k.gaji_pokok + k.tunjangan, 0))} per bulan</p>
        <div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Nama</th><th>Jabatan</th><th>Status</th><th>Masuk</th><th class="kanan">Gaji pokok</th><th class="kanan">Tunjangan</th><th>Akun masuk</th><th></th></tr>
        ${d.baris.map((k) => `<tr ${k.aktif ? '' : 'style="opacity:.55"'}>
          <td class="mono">${esc(k.nip)}</td><td><b>${esc(k.nama)}</b>${k.aktif ? '' : `<br><span class="redup kecil-teks">${k.tanggal_keluar ? `keluar ${tgl(k.tanggal_keluar, false)}` : 'nonaktif'}</span>`}</td>
          <td>${esc(k.jabatan || '-')}${banyakPerusahaan() ? `<br><span class="redup kecil-teks">${esc(k.untuk || '')}</span>` : ''}</td><td>${esc(k.nama_status)}</td><td>${tgl(k.tanggal_masuk, false)}</td>
          <td class="kanan">${rp(k.gaji_pokok)}</td><td class="kanan">${k.tunjangan ? rp(k.tunjangan) : '-'}</td>
          <td>${k.akun ? `<span class="mono">${esc(k.akun)}</span>` : '<span class="redup">belum ditautkan</span>'}</td>
          <td class="kanan"><button class="tombol kecil" data-ubah="${k.id}">Ubah</button></td></tr>`).join('')}
      </table></div>` : '<p class="redup">Belum ada karyawan. Tambahkan lewat tombol di atas.</p>';
    };
    const muat = async () => { d = await api(`/karyawan?cari=${encodeURIComponent(kata)}`); gambar(); };

    const formKaryawan = async (k) => {
      // Akun yang masih bebas, ditambah akun milik karyawan ini sendiri.
      const akun = (await api(`/karyawan?untuk=${k ? k.id : 0}`)).akun;
      const v = (n, bawaan = '') => esc(k ? (k[n] ?? '') : bawaan);
      bukaDialog(`<form id="form-karyawan">
        <h2>${k ? `Ubah ${esc(k.nama)}` : 'Karyawan baru'}</h2>
        <div class="baris"><label>Nama lengkap<input name="nama" required minlength="2" maxlength="80" value="${v('nama')}" ${k ? '' : 'autofocus'}></label>
          <label style="flex:0 0 150px">Nomor karyawan<input name="nip" maxlength="20" value="${v('nip')}" placeholder="otomatis"></label></div>
        ${htmlBagi('bagi-karyawan', { label: 'Karyawan perusahaan (karyawan bersama: pilih "Dibagi persentase")', awal: k ? k.bagi : null })}
        <div class="baris"><label>Jabatan<input name="jabatan" maxlength="60" value="${v('jabatan')}" placeholder="misalnya: Staf gudang"></label>
          <label>Status<select name="status">${Object.entries(d.status).map(([s, n]) => `<option value="${s}" ${k && k.status === s ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label></div>
        <div class="baris"><label>Tanggal masuk<input name="tanggal_masuk" type="date" required value="${v('tanggal_masuk', hariIniTeks())}"></label>
          <label>Tanggal keluar (kalau sudah berhenti)<input name="tanggal_keluar" type="date" value="${v('tanggal_keluar')}"></label></div>
        <h2 style="margin-top:14px">Gaji</h2>
        <div class="baris"><label>Gaji pokok per bulan (Rp)<input name="gaji_pokok" type="number" min="0" value="${v('gaji_pokok', 0)}"></label>
          <label>Tunjangan tetap per bulan (Rp)<input name="tunjangan" type="number" min="0" value="${v('tunjangan', 0)}"></label></div>
        <div class="baris"><label>Tarif lembur per jam (Rp)<input name="tarif_lembur" type="number" min="0" value="${v('tarif_lembur', 0)}"></label>
          <label>Jatah cuti setahun (hari)<input name="jatah_cuti" type="number" min="0" max="60" value="${v('jatah_cuti', 12)}"></label></div>
        <p class="redup kecil-teks" style="margin-top:-6px">Tarif lembur 0 = memakai rumus umum: upah sejam = (gaji pokok + tunjangan) ÷ 173; jam pertama 1,5 kali, jam berikutnya 2 kali.</p>
        <div class="baris"><label>Status pajak (PTKP)<select name="ptkp">${d.ptkp.map((p) => `<option ${k && k.ptkp === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
          <label class="centang" style="align-self:flex-end"><input type="checkbox" name="bpjs" ${k && k.bpjs ? 'checked' : ''}> <span>Ikut BPJS (gaji dipotong iuran)</span></label></div>
        <p class="redup kecil-teks" style="margin-top:-6px">PTKP: TK = belum kawin, K = kawin; angka di belakangnya jumlah tanggungan. Dipakai untuk perkiraan PPh 21.</p>
        <h2 style="margin-top:14px">Lain-lain</h2>
        <div class="baris"><label>Telepon / WhatsApp<input name="telepon" maxlength="30" value="${v('telepon')}"></label><label>Rekening gaji<input name="rekening" maxlength="80" value="${v('rekening')}" placeholder="BCA 123456 a.n. …"></label></div>
        <div class="baris"><label>NIK (KTP)<input name="nik" maxlength="20" value="${v('nik')}"></label><label>NPWP<input name="npwp" maxlength="30" value="${v('npwp')}"></label></div>
        <label>Alamat<input name="alamat" maxlength="200" value="${v('alamat')}"></label>
        <label>Akun masuk aplikasi<select name="pengguna_id"><option value="">— tidak ditautkan —</option>${akun.map((a) => `<option value="${a.id}" ${k && k.pengguna_id === a.id ? 'selected' : ''}>${esc(a.nama)} (${esc(a.username)})</option>`).join('')}</select></label>
        <p class="redup kecil-teks" style="margin-top:-6px">Kalau ditautkan, karyawan bisa absen sendiri, mengajukan cuti / lembur / kasbon, dan melihat slip gajinya dari akun itu. Akun dibuat di Admin > Akun Pengguna.</p>
        ${k ? `<label class="centang"><input type="checkbox" name="aktif" ${k.aktif ? 'checked' : ''}> <span>Masih bekerja (aktif)</span></label>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-karyawan');
      pasangBagi('bagi-karyawan');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const data = {};
        for (const n of ['nama', 'nip', 'jabatan', 'status', 'tanggal_masuk', 'tanggal_keluar', 'gaji_pokok', 'tunjangan', 'tarif_lembur', 'jatah_cuti', 'ptkp', 'telepon', 'rekening', 'nik', 'npwp', 'alamat']) data[n] = f[n].value;
        data.bpjs = f.bpjs.checked;
        data.pengguna_id = f.pengguna_id.value || null;
        if (k) data.aktif = f.aktif.checked;
        data.bagi = nilaiBagi('bagi-karyawan');
        try { await api(k ? `/karyawan/${k.id}` : '/karyawan', { data }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); }
      };
    };

    const formAturan = () => {
      const a = d.aturan;
      bukaDialog(`<form id="form-aturan">
        <h2>Aturan kepegawaian</h2>
        <div class="baris"><label>Jam masuk kerja<input name="jam_masuk" type="time" required value="${esc(a.jam_masuk)}"></label>
          <label>Toleransi terlambat (menit)<input name="toleransi" type="number" min="0" max="240" value="${a.toleransi}"></label></div>
        <label>Hari kerja sebulan<input name="hari_kerja" type="number" min="1" max="31" value="${a.hari_kerja}"></label>
        <p class="redup kecil-teks" style="margin-top:-6px">Dipakai untuk potongan tidak hadir tanpa keterangan: gaji pokok ÷ hari kerja, per hari.</p>
        <h2 style="margin-top:14px">Potongan BPJS dari gaji karyawan (%)</h2>
        <div class="baris"><label>Kesehatan<input name="bpjs_kes" type="number" min="0" max="20" step="0.01" value="${a.bpjs_kes}"></label>
          <label>Jaminan Hari Tua<input name="bpjs_jht" type="number" min="0" max="20" step="0.01" value="${a.bpjs_jht}"></label>
          <label>Jaminan Pensiun<input name="bpjs_jp" type="number" min="0" max="20" step="0.01" value="${a.bpjs_jp}"></label></div>
        <p class="redup kecil-teks" style="margin-top:-6px">Dihitung dari gaji pokok + tunjangan, hanya untuk karyawan yang dicentang "Ikut BPJS". Bagian yang ditanggung perusahaan belum dihitung di sini.</p>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-aturan');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        try { await api('/karyawan/aturan', { data: { jam_masuk: f.jam_masuk.value, toleransi: f.toleransi.value, hari_kerja: f.hari_kerja.value, bpjs_kes: f.bpjs_kes.value, bpjs_jht: f.bpjs_jht.value, bpjs_jp: f.bpjs_jp.value } }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); }
      };
    };

    document.getElementById('karyawan-baru').onclick = () => formKaryawan(null);
    if (admin) document.getElementById('aturan-pegawai').onclick = formAturan;
    let tunda;
    document.getElementById('cari-karyawan').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { kata = e.target.value; muat(); }, 300); });
    tabel.addEventListener('click', (e) => { if (e.target.dataset.ubah) formKaryawan(d.baris.find((k) => String(k.id) === e.target.dataset.ubah)); });
    await muatBagi();
    await muat();
  },
};

HAL.kinerja = {
  async muat(isi) {
    const st = { dari: `${hariIniTeks().slice(0, 7)}-01`, sampai: hariIniTeks() };
    isi.innerHTML = `
      ${kepala('Kinerja', 'Jumlah scan tiap orang di gudang, dihitung dari data pesanan. Bisa menjadi dasar pemberian bonus.')}
      <div class="baris" style="margin-bottom:12px">
        <label style="flex:0 0 190px;margin:0">Dari<input id="dari-kinerja" type="date" value="${st.dari}"></label>
        <label style="flex:0 0 190px;margin:0">Sampai<input id="sampai-kinerja" type="date" value="${st.sampai}"></label>
      </div>
      <div class="kartu" id="tabel-kinerja"></div>`;
    const muat = async () => {
      const d = await api(`/kinerja?${new URLSearchParams(st)}`);
      const terbanyak = Math.max(1, ...d.baris.map((b) => b.total));
      document.getElementById('tabel-kinerja').innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nama</th><th class="kanan">Ambil barang</th><th class="kanan">QC & packing</th><th class="kanan">Siap kirim</th><th class="kanan">Terima retur</th><th class="kanan">Total scan</th><th class="kanan">Hari aktif</th><th class="kanan">Rata-rata / hari</th><th style="width:140px"></th></tr>
        ${d.baris.map((b) => `<tr><td><b>${esc(b.nama)}</b>${b.jabatan ? `<br><span class="redup kecil-teks">${esc(b.jabatan)}</span>` : ''}</td>
          <td class="kanan">${b.ambil || '-'}</td><td class="kanan">${b.packing || '-'}</td><td class="kanan">${b.siap || '-'}</td><td class="kanan">${b.retur || '-'}</td>
          <td class="kanan"><b>${b.total}</b></td><td class="kanan">${b.hariAktif}</td><td class="kanan">${b.rataPerHari}</td>
          <td><div style="height:8px;border-radius:4px;background:var(--hijau-terang, #3c9);width:${Math.round((b.total / terbanyak) * 100)}%"></div></td></tr>`).join('')}
      </table></div>
      <p class="redup kecil-teks">Nama diambil dari akun yang sedang masuk saat men-scan, jadi tiap orang sebaiknya memakai akunnya sendiri. Satu paket yang di-scan di tiga tahap dihitung tiga scan.</p>` : '<p class="redup">Belum ada scan pada rentang tanggal ini.</p>';
    };
    document.getElementById('dari-kinerja').onchange = (e) => { st.dari = e.target.value; muat(); };
    document.getElementById('sampai-kinerja').onchange = (e) => { st.sampai = e.target.value; muat(); };
    await muat();
  },
};
