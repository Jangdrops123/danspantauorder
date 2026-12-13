// Kepegawaian > Absensi, Cuti & Izin, dan Lembur.
HAL.absensi = {
  async muat(isi) {
    const st = { tanggal: hariIniTeks(), bulan: hariIniTeks().slice(0, 7) };
    let d = null;
    const WARNA = { hadir: 's-selesai', izin: 's-packing', sakit: 's-packing', cuti: 's-dikirim', alpha: 's-retur', libur: 's-batal' };
    isi.innerHTML = `${kepala('Absensi', 'Kehadiran harian karyawan. Karyawan absen dari akunnya sendiri; pengelola bisa mengisi dan membetulkan.')}<div id="isi-absen"></div>`;
    const wadah = document.getElementById('isi-absen');

    const gambar = (pesan = '') => {
      const h = d.hariIni;
      const kotakSaya = d.saya ? `<div class="kartu"><h2>Absen hari ini · ${esc(d.saya.nama)}</h2>
        <div class="baris" style="align-items:center">
          <button class="tombol hijau" id="absen-masuk" ${h && (h.masuk || h.status !== 'hadir') ? 'disabled' : ''}>Absen masuk</button>
          <button class="tombol" id="absen-pulang" ${!h || !h.masuk || h.pulang ? 'disabled' : ''}>Absen pulang</button>
          <span>${h ? (h.status === 'hadir' ? `Masuk <b>${esc(h.masuk || '-')}</b> · pulang <b>${esc(h.pulang || '-')}</b>${h.terlambat ? ` · <span class="lencana s-retur">terlambat ${h.terlambat} menit</span>` : ''}` : `Tercatat <b>${esc(h.nama_status)}</b>`) : '<span class="redup">Belum absen.</span>'}</span>
        </div>
        <p class="redup kecil-teks" style="margin-bottom:0">Jam masuk ${esc(d.aturan.jam_masuk)}, toleransi ${d.aturan.toleransi} menit.</p>
        <p class="galat" ${pesan ? '' : 'hidden'}>${esc(pesan)}</p></div>` : infoBelumTaut(d);
      const harian = d.pengelola ? `<div class="kartu"><div class="baris" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Kehadiran per hari</h2>
          <input id="tanggal-absen" type="date" style="flex:0 0 190px" value="${esc(d.harian.tanggal)}" max="${hariIniTeks()}" aria-label="Tanggal"></div>
        ${d.harian.baris.length ? `<div class="bungkus-tabel" style="margin-top:10px"><table>
          <tr><th>Karyawan</th><th>Status</th><th>Masuk</th><th>Pulang</th><th>Catatan</th><th></th></tr>
          ${d.harian.baris.map((b) => `<tr><td><b>${esc(b.nama)}</b><br><span class="redup kecil-teks">${esc(b.jabatan || b.nip)}</span></td>
            <td>${b.status ? `<span class="lencana ${WARNA[b.status]}">${esc(b.nama_status)}</span>${b.terlambat ? `<br><span class="redup kecil-teks">terlambat ${b.terlambat} menit</span>` : ''}` : '<span class="redup">belum ada catatan</span>'}</td>
            <td>${esc(b.masuk || '-')}</td><td>${esc(b.pulang || '-')}</td><td>${esc(b.catatan || '')}</td>
            <td class="kanan"><button class="tombol kecil" data-atur="${b.karyawan_id}">Isi / ubah</button></td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada karyawan aktif.</p>'}</div>` : '';
      const rekap = `<div class="kartu"><div class="baris" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Rekap bulanan</h2>
          <input id="bulan-absen" type="month" style="flex:0 0 190px" value="${esc(d.rekap.bulan)}" aria-label="Bulan"></div>
        ${d.rekap.baris.length ? `<div class="bungkus-tabel" style="margin-top:10px"><table>
          <tr><th>Karyawan</th><th class="kanan">Hadir</th><th class="kanan">Terlambat</th><th class="kanan">Izin</th><th class="kanan">Sakit</th><th class="kanan">Cuti</th><th class="kanan">Tanpa keterangan</th></tr>
          ${d.rekap.baris.map((b) => `<tr><td><b>${esc(b.nama)}</b></td><td class="kanan">${b.hadir}</td>
            <td class="kanan">${b.kali_terlambat ? `${b.kali_terlambat}× <span class="redup kecil-teks">(${b.menit_terlambat} menit)</span>` : '-'}</td>
            <td class="kanan">${b.izin || '-'}</td><td class="kanan">${b.sakit || '-'}</td><td class="kanan">${b.cuti || '-'}</td><td class="kanan ${b.alpha ? 'galat' : ''}">${b.alpha || '-'}</td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada catatan.</p>'}
        ${d.pengelola ? '<p class="redup kecil-teks" style="margin-bottom:0">Hari tanpa catatan tidak dihitung apa-apa. "Tanpa keterangan" harus diisi pengelola, dan memotong gaji sehari.</p>' : ''}</div>`;
      const riwayat = d.saya && d.riwayat.length ? `<div class="kartu"><h2>Catatan saya bulan ini</h2><div class="bungkus-tabel"><table>
        <tr><th>Tanggal</th><th>Status</th><th>Masuk</th><th>Pulang</th><th>Catatan</th></tr>
        ${d.riwayat.map((a) => `<tr><td>${tgl(a.tanggal, false)}</td><td><span class="lencana ${WARNA[a.status]}">${esc(a.nama_status)}</span>${a.terlambat ? ` <span class="redup kecil-teks">terlambat ${a.terlambat} menit</span>` : ''}</td><td>${esc(a.masuk || '-')}</td><td>${esc(a.pulang || '-')}</td><td>${esc(a.catatan || '')}</td></tr>`).join('')}
      </table></div></div>` : '';
      wadah.innerHTML = kotakSaya + (d.pengelola ? `<p>${tombolImpor('absensi', 'Upload absensi dari file')}</p>` : '') + harian + rekap + riwayat;
    };
    const muat = async (pesan = '') => { d = await api(`/absensi?${new URLSearchParams(st)}`); gambar(pesan); };

    const formAtur = (b) => {
      bukaDialog(`<form id="form-absen">
        <h2>Absensi ${esc(b.nama)} · ${tgl(d.harian.tanggal, false)}</h2>
        <label>Status<select name="status"><option value="">— hapus catatan —</option>${Object.entries(d.status).map(([k, n]) => `<option value="${k}" ${(b.status || 'hadir') === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <div class="baris" id="jam-absen"><label>Jam masuk<input name="masuk" type="time" value="${esc(b.masuk || '')}"></label><label>Jam pulang<input name="pulang" type="time" value="${esc(b.pulang || '')}"></label></div>
        <label>Catatan (opsional)<input name="catatan" maxlength="120" value="${esc(b.catatan || '')}"></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-absen');
      const tampil = () => { document.getElementById('jam-absen').hidden = f.status.value !== 'hadir'; };
      f.status.onchange = tampil; tampil();
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        try { await api('/absensi/atur', { data: { karyawan_id: b.karyawan_id, tanggal: d.harian.tanggal, status: f.status.value, masuk: f.masuk.value, pulang: f.pulang.value, catatan: f.catatan.value } }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); }
      };
    };

    wadah.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.id === 'absen-masuk' || t.id === 'absen-pulang') {
        t.disabled = true;
        try { await api(t.id === 'absen-masuk' ? '/absensi/masuk' : '/absensi/pulang', { data: {} }); await muat(); } catch (err) { await muat(err.message); }
      } else if (t.dataset.atur) formAtur(d.harian.baris.find((b) => String(b.karyawan_id) === t.dataset.atur));
    });
    wadah.addEventListener('change', (e) => {
      if (e.target.id === 'tanggal-absen' && e.target.value) { st.tanggal = e.target.value; muat(); }
      if (e.target.id === 'bulan-absen' && e.target.value) { st.bulan = e.target.value; muat(); }
    });
    await muat();
  },
};

/** Halaman pengajuan bergaya sama untuk Cuti dan Lembur. */
function halamanAjuan({ kunci, judul, ket, kepalaTabel, barisTabel, atasDaftar = () => '', form, rincianPutus, tanyaBatal }) {
  return {
    async muat(isi) {
      const st = { status: '' };
      let d = null;
      isi.innerHTML = `${kepala(judul, ket)}<div id="atas-ajuan"></div>
        <div class="baris" style="margin-bottom:12px"><button class="tombol utama" id="ajuan-baru">+ Ajukan</button></div>
        <div class="saring" id="saring-ajuan"></div><div class="kartu" id="tabel-ajuan"></div>`;
      const tabel = document.getElementById('tabel-ajuan');
      const gambar = () => {
        document.getElementById('atas-ajuan').innerHTML = infoBelumTaut(d) + atasDaftar(d);
        document.getElementById('saring-ajuan').innerHTML = pilSaring([['', 'Semua'], ['diajukan', 'Menunggu', d.baris.filter((b) => b.status === 'diajukan').length || undefined], ['disetujui', 'Disetujui'], ['ditolak', 'Ditolak']], st.status);
        tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
          <tr>${d.pengelola ? '<th>Karyawan</th>' : ''}${kepalaTabel}<th>Status</th><th></th></tr>
          ${d.baris.map((b) => `<tr>${d.pengelola ? `<td><b>${esc(b.nama)}</b></td>` : ''}${barisTabel(b, d)}
            <td>${lencanaDok(b.status, b.nama_status, WARNA_AJUAN)}${b.diputus_oleh ? `<br><span class="redup kecil-teks">oleh ${esc(b.diputus_oleh)}${b.catatan_putus ? ` · ${esc(b.catatan_putus)}` : ''}</span>` : ''}</td>
            <td class="kanan">${d.pengelola && b.status === 'diajukan' ? `<button class="tombol kecil utama" data-putus="${b.id}">Putuskan</button> ` : ''}${(b.status === 'diajukan' || (d.pengelola && b.status === 'disetujui')) ? `<button class="tombol kecil" data-batal="${b.id}">Batalkan</button>` : ''}</td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada pengajuan pada pilihan ini.</p>';
      };
      const muat = async () => { d = await api(`/${kunci}?status=${st.status}`); gambar(); };
      document.getElementById('ajuan-baru').onclick = async () => {
        if (!d.saya && !d.pengelola) { beritahu('Akun ini belum ditautkan ke data karyawan.'); return; }
        bukaDialog(`<form id="form-ajuan"><h2>${esc(form.judul)}</h2>${await pilihanKaryawan(d)}${form.isian(d)}
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Ajukan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div></form>`);
        const f = document.getElementById('form-ajuan');
        document.getElementById('batal-dialog').onclick = tutupDialog;
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          f.querySelector('button').disabled = true;
          try { await api(`/${kunci}`, { data: { karyawan_id: f.karyawan_id ? f.karyawan_id.value : '', ...form.kumpulkan(f) } }); tutupDialog(); st.status = ''; await muat(); } catch (err) { galatDiDialog(err); f.querySelector('button').disabled = false; }
        };
      };
      document.getElementById('saring-ajuan').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });
      tabel.addEventListener('click', async (e) => {
        const t = e.target.dataset;
        const cari = (id) => d.baris.find((b) => String(b.id) === id);
        if (t.putus) { const b = cari(t.putus); dialogPutuskan({ judul: `${judul}: ${b.nama}`, rincian: rincianPutus(b), url: `/${kunci}/${b.id}/putuskan`, sesudah: muat }); }
        else if (t.batal && await tanya(tanyaBatal, { ya: 'Batalkan', bahaya: true })) { try { await api(`/${kunci}/${t.batal}/batal`, { data: {} }); await muat(); } catch (err) { beritahu(err.message); } }
      });
      await muat();
    },
  };
}

HAL.cuti = halamanAjuan({
  kunci: 'cuti', judul: 'Cuti & Izin', ket: 'Pengajuan cuti, izin, dan sakit. Yang disetujui otomatis tercatat di Absensi.',
  kepalaTabel: '<th>Jenis</th><th>Tanggal</th><th class="kanan">Hari kerja</th><th>Alasan</th>',
  barisTabel: (b) => `<td>${esc(b.nama_jenis)}</td><td>${tgl(b.dari, false)}${b.sampai !== b.dari ? ` – ${tgl(b.sampai, false)}` : ''}</td><td class="kanan">${b.hari}</td><td>${esc(b.alasan || '')}</td>`,
  atasDaftar: (d) => (d.sisa ? `<div class="kisi"><div class="angka"><b>${d.sisa.sisa} hari</b><span>Sisa cuti tahun ini</span></div><div class="angka"><b>${d.sisa.terpakai} hari</b><span>Sudah dipakai</span></div><div class="angka"><b>${d.sisa.jatah} hari</b><span>Jatah setahun</span></div></div>` : ''),
  form: {
    judul: 'Ajukan cuti / izin',
    isian: (d) => `<label>Jenis<select name="jenis">${Object.entries(d.jenis).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
      <div class="baris"><label>Mulai tanggal<input name="dari" type="date" required value="${hariIniTeks()}"></label><label>Sampai tanggal<input name="sampai" type="date" required value="${hariIniTeks()}"></label></div>
      <label>Alasan<input name="alasan" required minlength="3" maxlength="200"></label>
      <p class="redup kecil-teks" style="margin-top:-6px">Hari Minggu tidak dihitung. Hanya "Cuti tahunan" yang mengurangi jatah cuti.</p>`,
    kumpulkan: (f) => ({ jenis: f.jenis.value, dari: f.dari.value, sampai: f.sampai.value, alasan: f.alasan.value }),
  },
  rincianPutus: (b) => `<dl class="rinci"><dt>Jenis</dt><dd>${esc(b.nama_jenis)}</dd><dt>Tanggal</dt><dd>${tgl(b.dari, false)} – ${tgl(b.sampai, false)} (${b.hari} hari kerja)</dd><dt>Alasan</dt><dd>${esc(b.alasan || '-')}</dd></dl>`,
  tanyaBatal: 'Batalkan pengajuan ini? Kalau sudah disetujui, catatan absensinya ikut dihapus.',
});

HAL.lembur = halamanAjuan({
  kunci: 'lembur', judul: 'Lembur', ket: 'Pengajuan jam lembur. Yang disetujui otomatis masuk hitungan gaji bulan itu.',
  atasDaftar: (d) => (d.pengelola ? `<p>${tombolImpor('lembur', 'Upload lembur dari file')}</p>` : ''),
  kepalaTabel: '<th>Tanggal</th><th class="kanan">Jam</th><th>Pekerjaan</th><th class="kanan">Upah lembur</th>',
  barisTabel: (b) => `<td>${tgl(b.tanggal, false)}</td><td class="kanan">${String(b.jam).replace('.', ',')}</td><td>${esc(b.alasan || '')}</td><td class="kanan">${b.status === 'disetujui' ? rp(b.upah) : '-'}</td>`,
  form: {
    judul: 'Ajukan lembur',
    isian: () => `<div class="baris"><label>Tanggal lembur<input name="tanggal" type="date" required value="${hariIniTeks()}"></label><label>Lama (jam)<input name="jam" type="number" min="0.5" max="12" step="0.5" required value="1"></label></div>
      <label>Pekerjaan yang dilemburkan<input name="alasan" required minlength="3" maxlength="200"></label>`,
    kumpulkan: (f) => ({ tanggal: f.tanggal.value, jam: f.jam.value, alasan: f.alasan.value }),
  },
  rincianPutus: (b) => `<dl class="rinci"><dt>Tanggal</dt><dd>${tgl(b.tanggal, false)}</dd><dt>Lama</dt><dd>${String(b.jam).replace('.', ',')} jam</dd><dt>Pekerjaan</dt><dd>${esc(b.alasan || '-')}</dd></dl>
    <p class="redup kecil-teks">Upahnya dihitung saat disetujui, dari tarif lembur karyawan (atau rumus umum kalau tarifnya 0).</p>`,
  tanyaBatal: 'Batalkan pengajuan lembur ini? Upahnya tidak lagi masuk hitungan gaji.',
});
