// Kepegawaian > Kasbon dan Kepegawaian > Penggajian.
HAL.kasbon = {
  async muat(isi) {
    let d = null;
    isi.innerHTML = `${kepala('Kasbon', 'Pinjaman karyawan. Yang disetujui keluar dari Kas & Bank, lalu dicicil otomatis lewat potongan gaji.')}
      <div id="atas-kasbon"></div>
      <div class="baris" style="margin-bottom:12px"><button class="tombol utama" id="kasbon-baru">+ Ajukan kasbon</button></div>
      <div class="kartu" id="jalan-kasbon"></div><div class="kartu" id="ajuan-kasbon"></div>`;

    const gambar = () => {
      document.getElementById('atas-kasbon').innerHTML = `${infoBelumTaut(d)}<div class="kisi"><div class="angka ${d.totalSisa ? 'angka-kuning' : ''}"><b>${rp(d.totalSisa)}</b><span>${d.pengelola ? 'Sisa kasbon semua karyawan' : 'Sisa kasbon saya'} (${d.berjalan.length})</span></div></div>`;
      document.getElementById('jalan-kasbon').innerHTML = `<h2>Kasbon berjalan</h2>${d.berjalan.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th>${d.pengelola ? '<th>Karyawan</th>' : ''}<th>Tanggal</th><th class="kanan">Jumlah</th><th class="kanan">Sudah dicicil</th><th class="kanan">Sisa</th><th class="kanan">Potongan per gajian</th><th></th></tr>
        ${d.berjalan.map((h) => `<tr><td class="mono">${esc(h.nomor)}</td>${d.pengelola ? `<td><b>${esc(h.nama)}</b></td>` : ''}<td>${tgl(h.tanggal, false)}</td>
          <td class="kanan">${rp(h.jumlah)}</td><td class="kanan">${h.dibayar ? rp(h.dibayar) : '-'}</td><td class="kanan"><b>${rp(h.sisa)}</b></td><td class="kanan">${h.cicilan ? rp(h.cicilan) : 'sekaligus'}</td>
          <td class="kanan">${d.pengelola && boleh('hutang-piutang') ? `<a class="tombol kecil" href="#/hutang-piutang?buka=${h.id}">Buka</a>` : ''}</td></tr>`).join('')}
      </table></div>
      <p class="redup kecil-teks" style="margin-bottom:0">Dipotong otomatis saat gaji difinalkan. Pelunasan tunai di luar gaji dicatat dari menu Hutang & Piutang.</p>` : '<p class="redup">Tidak ada kasbon yang sedang berjalan.</p>'}`;
      document.getElementById('ajuan-kasbon').innerHTML = `<h2>Pengajuan</h2>${d.ajuan.length ? `<div class="bungkus-tabel"><table>
        <tr>${d.pengelola ? '<th>Karyawan</th>' : ''}<th>Tanggal</th><th class="kanan">Jumlah</th><th class="kanan">Cicilan per gajian</th><th>Keperluan</th><th>Status</th><th></th></tr>
        ${d.ajuan.map((a) => `<tr>${d.pengelola ? `<td><b>${esc(a.nama)}</b></td>` : ''}<td>${tgl(a.tanggal, false)}</td><td class="kanan">${rp(a.jumlah)}</td><td class="kanan">${a.cicilan ? rp(a.cicilan) : 'sekaligus'}</td><td>${esc(a.alasan || '')}</td>
          <td>${lencanaDok(a.status, a.nama_status, WARNA_AJUAN)}${a.diputus_oleh ? `<br><span class="redup kecil-teks">oleh ${esc(a.diputus_oleh)}${a.catatan_putus ? ` · ${esc(a.catatan_putus)}` : ''}</span>` : ''}</td>
          <td class="kanan">${a.status === 'diajukan' ? `${d.pengelola ? `<button class="tombol kecil utama" data-putus="${a.id}">Putuskan</button> ` : ''}<button class="tombol kecil" data-batal="${a.id}">Batalkan</button>` : ''}</td></tr>`).join('')}
      </table></div>` : '<p class="redup">Belum ada pengajuan.</p>'}`;
    };
    const muat = async () => { d = await api('/kasbon'); gambar(); };

    document.getElementById('kasbon-baru').onclick = async () => {
      if (!d.saya && !d.pengelola) { beritahu('Akun ini belum ditautkan ke data karyawan.'); return; }
      bukaDialog(`<form id="form-kasbon"><h2>Ajukan kasbon</h2>${await pilihanKaryawan(d)}
        <div class="baris"><label>Jumlah (Rp)<input name="jumlah" type="number" min="1" required></label><label>Cicilan per gajian (Rp)<input name="cicilan" type="number" min="0" placeholder="0 = dipotong sekaligus"></label></div>
        <label>Keperluan<input name="alasan" required minlength="3" maxlength="200"></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Ajukan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div></form>`);
      const f = document.getElementById('form-kasbon');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        f.querySelector('button').disabled = true;
        try { await api('/kasbon', { data: { karyawan_id: f.karyawan_id ? f.karyawan_id.value : '', jumlah: f.jumlah.value, cicilan: f.cicilan.value, alasan: f.alasan.value } }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); f.querySelector('button').disabled = false; }
      };
    };
    document.getElementById('ajuan-kasbon').addEventListener('click', async (e) => {
      const t = e.target.dataset;
      if (t.putus) {
        const a = d.ajuan.find((x) => String(x.id) === t.putus);
        const akun = await api('/kas/pilihan');
        dialogPutuskan({
          judul: `Kasbon: ${a.nama}`, url: `/kasbon/${a.id}/putuskan`, sesudah: muat,
          rincian: `<dl class="rinci"><dt>Jumlah</dt><dd><b>${rp(a.jumlah)}</b></dd><dt>Cicilan per gajian</dt><dd>${a.cicilan ? rp(a.cicilan) : 'dipotong sekaligus'}</dd><dt>Keperluan</dt><dd>${esc(a.alasan || '-')}</dd></dl>`,
          tambahan: `<label>Kalau disetujui, uang dikeluarkan dari akun<select name="akun_id">${pilihanAkunKas(akun)}</select></label>`,
          kumpulkan: (f) => ({ akun_id: f.akun_id.value }),
        });
      } else if (t.batal && await tanya('Batalkan pengajuan kasbon ini?', { ya: 'Batalkan', bahaya: true })) { try { await api(`/kasbon/${t.batal}/batal`, { data: {} }); await muat(); } catch (err) { beritahu(err.message); } }
    });
    await muat();
  },
};

/** Isi satu slip gaji untuk dicetak / ditampilkan. */
function htmlSlip(s, namaBulan, cetak = false) {
  const baris = (label, n, kurang = false) => (n ? `<tr><td>${esc(label)}</td><td class="kanan">${kurang ? '−' : ''}${rp(n)}</td></tr>` : '');
  return `<dl ${cetak ? '' : 'class="rinci"'}><dt>Nama</dt><dd><b>${esc(s.nama)}</b> (${esc(s.nip)})</dd><dt>Jabatan</dt><dd>${esc(s.jabatan || '-')}</dd><dt>Periode</dt><dd>${esc(namaBulan)}</dd>
      <dt>Kehadiran</dt><dd>hadir ${s.hadir} hari${s.alpha ? `, tanpa keterangan ${s.alpha} hari` : ''}${s.jam_lembur ? `, lembur ${String(s.jam_lembur).replace('.', ',')} jam` : ''}</dd></dl>
    <table>
      <tr><th>Penghasilan</th><th class="kanan">Rp</th></tr>
      ${baris('Gaji pokok', s.gaji_pokok)}${baris('Tunjangan', s.tunjangan)}${baris('Lembur', s.lembur)}${baris('Bonus', s.bonus)}
      ${baris('Potongan tidak hadir', s.pot_absen, true)}${baris('Potongan lain', s.pot_lain, true)}
      <tr><td><b>Penghasilan kotor</b></td><td class="kanan"><b>${rp(s.bruto)}</b></td></tr>
      <tr><th>Potongan</th><th class="kanan">Rp</th></tr>
      ${baris('Cicilan kasbon', s.pot_kasbon, true)}${baris('Iuran BPJS', s.pot_bpjs, true)}${baris('PPh 21', s.pph21, true)}
      ${s.pot_kasbon || s.pot_bpjs || s.pph21 ? '' : '<tr><td class="redup">tidak ada</td><td></td></tr>'}
      <tr><td><b>GAJI BERSIH DITERIMA</b></td><td class="kanan"><b>${rp(s.bersih)}</b></td></tr>
    </table>
    ${s.catatan ? `<p>Catatan: ${esc(s.catatan)}</p>` : ''}${s.rekening ? `<p>Dibayarkan ke: ${esc(s.rekening)}</p>` : ''}`;
}
const cetakSlip = (s, namaBulan) => cetakDokumen(`Slip Gaji ${namaBulan}`, `${htmlSlip(s, namaBulan, true)}<div class="ttd"><div>Karyawan</div><div>Bagian keuangan</div></div>`);

HAL.penggajian = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    let d = null;
    isi.innerHTML = `${kepala('Penggajian', 'Hitung gaji bulanan dari data karyawan, absensi, lembur, dan kasbon. Setelah difinalkan, gaji tercatat di Pengeluaran dan Kas & Bank.')}<div id="isi-gaji"></div>`;
    const wadah = document.getElementById('isi-gaji');

    const daftar = () => {
      const bulanIni = hariIniTeks().slice(0, 7);
      wadah.innerHTML = `${d.pengelola ? `
        <div class="baris" style="margin-bottom:12px"><input id="bulan-gaji" type="month" style="flex:0 0 190px" value="${bulanIni}" aria-label="Bulan gaji"><button class="tombol utama" id="hitung-gaji">Hitung gaji bulan ini</button></div>
        <p class="galat" id="galat-gaji" hidden></p>
        ${d.perluSemua ? '<div class="peringatan kuning"><div>Penggajian memuat karyawan semua perusahaan. Untuk menghitung dan memfinalkan gaji, buka <b>Semua perusahaan</b> di pilihan atas layar. Beban gajinya otomatis dibagi ke tiap perusahaan sesuai data karyawan.</div></div>' : ''}
        <div class="kartu"><h2>Periode gaji</h2>${d.periode.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Bulan</th><th class="kanan">Karyawan</th><th class="kanan">Penghasilan kotor</th><th class="kanan">Gaji bersih</th><th>Status</th><th></th></tr>
          ${d.periode.map((p) => `<tr><td><b>${esc(p.nama_bulan)}</b></td><td class="kanan">${p.karyawan}</td><td class="kanan">${rp(p.bruto)}</td><td class="kanan">${rp(p.bersih)}</td>
            <td>${p.status === 'final' ? `<span class="lencana s-selesai">Final</span><br><span class="redup kecil-teks">dibayar ${tgl(p.tanggal_bayar, false)}</span>` : '<span class="lencana s-packing">Draf</span>'}</td>
            <td class="kanan"><button class="tombol kecil ${p.status === 'draf' ? 'utama' : ''}" data-buka="${p.id}">Buka</button></td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada. Pilih bulan lalu tekan "Hitung gaji bulan ini".</p>'}</div>` : infoBelumTaut(d)}
        ${d.saya ? `<div class="kartu"><h2>Slip gaji saya</h2>${d.slipSaya.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Bulan</th><th class="kanan">Penghasilan kotor</th><th class="kanan">Potongan</th><th class="kanan">Gaji bersih</th><th></th></tr>
          ${d.slipSaya.map((s, i) => `<tr><td><b>${esc(s.nama_bulan)}</b></td><td class="kanan">${rp(s.bruto)}</td><td class="kanan">${rp(s.bruto - s.bersih)}</td><td class="kanan"><b>${rp(s.bersih)}</b></td>
            <td class="kanan"><button class="tombol kecil" data-slip-saya="${i}">Lihat</button></td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada slip gaji.</p>'}</div>` : ''}`;
    };
    const muat = async () => { d = await api('/penggajian'); daftar(); };

    const bukaPeriode = async (id, pesan = '') => {
      const p = await api(`/penggajian/${id}`);
      const draf = p.status === 'draf';
      const t = p.total;
      const ditahan = t.pot_bpjs + t.pph21;
      wadah.innerHTML = `<p><button class="tombol kecil" id="kembali-gaji">← Semua periode</button></p>
        <div class="kisi">
          <div class="angka"><b>${rp(t.bruto)}</b><span>Penghasilan kotor (beban gaji)</span></div>
          <div class="angka"><b>${rp(t.pot_kasbon)}</b><span>Dipotong kasbon</span></div>
          <div class="angka"><b>${rp(ditahan)}</b><span>BPJS + PPh 21 dipotong</span></div>
          <div class="angka angka-hijau"><b>${rp(t.bersih)}</b><span>Gaji bersih dibayarkan</span></div>
        </div>
        <p class="galat" ${pesan ? '' : 'hidden'}>${esc(pesan)}</p>
        <div class="kartu"><div class="baris" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Gaji ${esc(p.nama_bulan)} · ${draf ? 'draf' : 'final'}</h2>
          <span>${draf ? '<button class="tombol kecil" id="ulang-gaji">Hitung ulang</button> <button class="tombol kecil merah" id="hapus-gaji">Hapus draf</button>' : (admin ? '<button class="tombol kecil merah" id="buka-gaji">Buka lagi (batalkan final)</button>' : '')}</span></div>
          <div class="bungkus-tabel" style="margin-top:10px"><table>
            <tr><th>Karyawan</th><th class="kanan">Pokok + tunjangan</th><th class="kanan">Lembur</th><th class="kanan">Bonus</th><th class="kanan">Pot. absen / lain</th><th class="kanan">Kotor</th><th class="kanan">Kasbon</th><th class="kanan">BPJS</th><th class="kanan">PPh 21</th><th class="kanan">Bersih</th><th></th></tr>
            ${p.slip.map((s) => `<tr><td><b>${esc(s.nama)}</b><br><span class="redup kecil-teks">hadir ${s.hadir}${s.alpha ? ` · alpha ${s.alpha}` : ''}</span></td>
              <td class="kanan">${rp(s.gaji_pokok + s.tunjangan)}</td><td class="kanan">${s.lembur ? rp(s.lembur) : '-'}</td><td class="kanan">${s.bonus ? rp(s.bonus) : '-'}</td>
              <td class="kanan">${s.pot_absen + s.pot_lain ? rp(s.pot_absen + s.pot_lain) : '-'}</td><td class="kanan">${rp(s.bruto)}</td>
              <td class="kanan">${s.pot_kasbon ? rp(s.pot_kasbon) : '-'}</td><td class="kanan">${s.pot_bpjs ? rp(s.pot_bpjs) : '-'}</td><td class="kanan">${s.pph21 ? `${rp(s.pph21)}${s.pph21_manual ? ' <span class="redup kecil-teks">manual</span>' : ''}` : '-'}</td>
              <td class="kanan"><b>${rp(s.bersih)}</b></td>
              <td class="kanan">${draf ? `<button class="tombol kecil" data-ubah-slip="${s.id}">Ubah</button> ` : ''}<button class="tombol kecil" data-cetak-slip="${s.id}">Slip</button></td></tr>`).join('')}
          </table></div>
          <p class="redup kecil-teks">Lembur dari pengajuan yang disetujui; tidak hadir tanpa keterangan dipotong sehari gaji pokok; kasbon dipotong sebesar cicilannya.${PAJAK_AKTIF ? ' PPh 21 adalah perkiraan (disetahunkan); potongan resmi memakai tabel tarif efektif, jadi cocokkan dulu dan betulkan lewat tombol Ubah bila perlu.' : ' PPh 21 tidak dihitung karena usaha ditandai belum menjalankan pajak.'}</p>
        </div>
        ${draf && admin ? `<form class="kartu" id="form-final"><h2>Finalkan dan bayar</h2>
          <div class="baris"><label>Tanggal bayar<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
            <label>Gaji bersih ${rp(t.bersih)} dibayar dari akun<select name="akun_id">${pilihanAkunKas(await api('/kas/pilihan'))}</select></label></div>
          <p class="redup kecil-teks">Saat difinalkan: beban gaji ${rp(t.bruto)} tercatat di Pengeluaran, ${rp(t.bersih)} keluar dari akun di atas, dan ${rp(t.pot_kasbon)} melunasi kasbon.${ditahan ? ` Sisanya ${rp(ditahan)} (BPJS + PPh 21) tetap menjadi hutang biaya sampai disetorkan; bayar dari menu Pengeluaran.` : ''}</p>
          <button class="tombol utama">Finalkan gaji ${esc(p.nama_bulan)}</button></form>` : ''}
        ${draf && !admin ? '<div class="peringatan biru"><div>Memfinalkan gaji mengeluarkan uang, jadi hanya admin yang bisa melakukannya.</div></div>' : ''}
        ${!draf && p.pengeluaran_id && boleh('pengeluaran') ? `<p><a class="tombol kecil" href="#/pengeluaran?buka=${p.pengeluaran_id}">Lihat pengeluaran gajinya</a></p>` : ''}`;
      document.getElementById('kembali-gaji').onclick = muat;
      const jalankan = async (url, data, sesudah) => { try { await api(url, { data }); await sesudah(); } catch (err) { await bukaPeriode(id, err.message); } };
      const ulang = document.getElementById('ulang-gaji');
      if (ulang) ulang.onclick = () => jalankan('/penggajian', { bulan: p.bulan }, () => bukaPeriode(id));
      const hapus = document.getElementById('hapus-gaji');
      if (hapus) hapus.onclick = async () => { if (await tanya('Hapus draf gaji bulan ini? Bonus dan potongan yang sudah diisi ikut hilang.', { ya: 'Hapus', bahaya: true })) jalankan(`/penggajian/${id}/hapus`, {}, muat); };
      const buka = document.getElementById('buka-gaji');
      if (buka) buka.onclick = async () => { if (await tanya('Buka lagi gaji bulan ini? Pengeluaran gajinya dibatalkan, uangnya kembali ke saldo akun, dan potongan kasbonnya dikembalikan.', { ya: 'Buka lagi' })) jalankan(`/penggajian/${id}/buka`, {}, () => bukaPeriode(id)); };
      const final = document.getElementById('form-final');
      if (final) final.onsubmit = async (ev) => {
        ev.preventDefault();
        if (!await tanya(`Finalkan gaji ${p.nama_bulan}? ${rp(t.bersih)} akan keluar dari Kas & Bank.`, { ya: 'Finalkan' })) return;
        final.querySelector('button').disabled = true;
        jalankan(`/penggajian/${id}/final`, { tanggal: final.tanggal.value, akun_id: final.akun_id.value }, () => bukaPeriode(id));
      };
      for (const b of wadah.querySelectorAll('[data-cetak-slip]')) b.onclick = () => cetakSlip(p.slip.find((s) => String(s.id) === b.dataset.cetakSlip), p.nama_bulan);
      for (const b of wadah.querySelectorAll('[data-ubah-slip]')) {
        b.onclick = () => {
          const s = p.slip.find((x) => String(x.id) === b.dataset.ubahSlip);
          bukaDialog(`<form id="form-slip"><h2>Ubah slip ${esc(s.nama)}</h2>
            <div class="baris"><label>Bonus (Rp)<input name="bonus" type="number" min="0" value="${s.bonus}"></label><label>Potongan lain (Rp)<input name="pot_lain" type="number" min="0" value="${s.pot_lain}"></label></div>
            <label ${PAJAK_AKTIF ? '' : 'hidden'}>PPh 21 (Rp)<input name="pph21" type="number" min="0" value="${s.pph21_manual ? s.pph21 : ''}" placeholder="kosong = dihitung otomatis (${rp(s.pph21_manual ? 0 : s.pph21)})"></label>
            <label>Catatan di slip (opsional)<input name="catatan" maxlength="200" value="${esc(s.catatan || '')}"></label>
            <p class="redup kecil-teks">Gaji pokok dan tunjangan diubah di Data Karyawan, lalu tekan "Hitung ulang".</p>
            <p class="galat" id="galat-dialog" hidden></p>
            <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div></form>`);
          const f = document.getElementById('form-slip');
          document.getElementById('batal-dialog').onclick = tutupDialog;
          f.onsubmit = async (ev) => {
            ev.preventDefault();
            const data = { bonus: f.bonus.value, pot_lain: f.pot_lain.value, catatan: f.catatan.value };
            if (PAJAK_AKTIF) data.pph21 = f.pph21.value;
            try { await api(`/penggajian/slip/${s.id}`, { data }); tutupDialog(); await bukaPeriode(id); } catch (err) { galatDiDialog(err); }
          };
        };
      }
    };

    wadah.addEventListener('click', async (e) => {
      const t = e.target;
      if (t.id === 'hitung-gaji') {
        const g = document.getElementById('galat-gaji');
        g.hidden = true;
        try { const h = await api('/penggajian', { data: { bulan: document.getElementById('bulan-gaji').value } }); await bukaPeriode(h.id); } catch (err) { g.textContent = err.message; g.hidden = false; }
      } else if (t.dataset.buka) await bukaPeriode(t.dataset.buka);
      else if (t.dataset.slipSaya) {
        const s = d.slipSaya[Number(t.dataset.slipSaya)];
        bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Slip gaji ${esc(s.nama_bulan)}</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
          <div class="bungkus-tabel">${htmlSlip(s, s.nama_bulan)}</div><p style="margin:12px 0 0"><button class="tombol" id="cetak-slip-saya">Cetak</button></p>`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
        document.getElementById('cetak-slip-saya').onclick = () => cetakSlip(s, s.nama_bulan);
      }
    });
    await muat();
  },
};
