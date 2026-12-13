// Pembelian > Tagihan Pemasok: hutang ke pemasok, jatuh tempo, dan pembayarannya.
HAL['tagihan-pemasok'] = {
  async muat(isi, param) {
    const admin = SAYA.peran === 'admin';
    const st = { status: 'terbuka', cari: '' };
    let d = { baris: [], ringkas: {}, hitung: {}, cara: {} };
    const WARNA = { belum: 's-dikirim', sebagian: 's-packing', lunas: 's-selesai', batal: 's-batal' };

    isi.innerHTML = `
      ${kepala('Tagihan Pemasok', 'Tagihan dari pemasok dan pembayarannya. Sisa yang belum dibayar adalah hutang usaha.')}
      <div id="kartu-tagihan"></div>
      <div class="baris" style="margin-bottom:12px">
        <input id="cari-tagihan" placeholder="Cari nomor, nomor faktur pemasok, atau nama pemasok…">
        <button class="tombol utama" id="tagihan-baru">+ Catat tagihan</button>
        ${tombolImpor('tagihan')}
      </div>
      <div class="saring" id="saring-tagihan"></div>
      <div class="kartu" id="tabel-tagihan"></div>`;
    const tabel = document.getElementById('tabel-tagihan');

    const gambar = () => {
      const r = d.ringkas;
      const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
      document.getElementById('kartu-tagihan').innerHTML = `<div class="kisi">
        ${kartu(rp(r.hutang), `Total hutang (${r.jumlahTerbuka} tagihan)`)}
        ${kartu(rp(r.lewat), `Lewat jatuh tempo (${r.jumlahLewat})`, r.jumlahLewat ? 'angka-merah' : '')}
        ${kartu(rp(r.segera), `Jatuh tempo 7 hari ini (${r.jumlahSegera})`, r.jumlahSegera ? 'angka-kuning' : '')}
      </div>`;
      document.getElementById('saring-tagihan').innerHTML = pilSaring([['terbuka', 'Belum lunas', d.hitung.terbuka], ['lewat', 'Lewat jatuh tempo', d.hitung.lewat], ['lunas', 'Lunas', d.hitung.lunas], ['batal', 'Dibatalkan', d.hitung.batal], ['', 'Semua']], st.status);
      const pg = potongLayar('tagihan-pemasok', d.baris, gambar);
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Pemasok</th><th>Tanggal</th><th>Jatuh tempo</th><th class="kanan">Nilai</th><th class="kanan">Dibayar</th><th class="kanan">Sisa</th><th>Status</th><th></th></tr>
        ${pg.baris.map((t) => `<tr>
          <td><b class="mono">${esc(t.nomor)}</b>${t.no_faktur ? `<br><span class="redup kecil-teks mono">${esc(t.no_faktur)}</span>` : ''}</td>
          <td>${esc(t.pemasok)}${t.nomor_po ? `<br><span class="redup kecil-teks mono">${esc(t.nomor_po)}</span>` : ''}</td>
          <td>${tgl(t.tanggal, false)}</td>
          <td>${tgl(t.jatuh_tempo, false)}${t.terlambat ? `<br><span class="lencana s-retur">lewat ${t.terlambat} hari</span>` : ''}</td>
          <td class="kanan">${rp(t.jumlah)}${t.lampiran ? `<br><span class="redup kecil-teks">${t.lampiran} lampiran</span>` : ''}</td><td class="kanan">${t.dibayar ? rp(t.dibayar) : '-'}</td><td class="kanan"><b>${t.sisa ? rp(t.sisa) : '-'}</b></td>
          <td>${lencanaDok(t.status, t.nama_status, WARNA)}</td>
          <td class="kanan"><button class="tombol kecil ${t.sisa && !t.batal ? 'utama' : ''}" data-buka="${t.id}">${t.sisa && !t.batal ? 'Bayar / lihat' : 'Lihat'}</button></td>
        </tr>`).join('')}
      </table></div>${pg.html}` : '<p class="redup">Tidak ada tagihan yang cocok.</p>';
      pg.pasang();
    };
    const muat = async () => { d = await api(`/tagihan?${new URLSearchParams(st)}`); gambar(); };

    // ---------- Catat tagihan baru ----------
    const formBaru = async (idPoAwal = 0) => {
      const [pemasok, daftarPo] = await Promise.all([api('/beli/pemasok'), api('/tagihan/po-bisa-ditagih')]);
      bukaDialog(`<form id="form-tagihan">
        <h2>Catat tagihan pemasok</h2>
        <label>Untuk PO (opsional)<select name="po_id"><option value="">— tanpa PO —</option>${daftarPo.map((p) => `<option value="${p.id}">${esc(p.nomor)} · ${esc(p.pemasok)}</option>`).join('')}</select></label>
        <p class="redup kecil-teks" id="info-po" style="margin-top:-6px" hidden></p>
        <label>Pemasok<select name="pemasok_id" required><option value="">— pilih pemasok —</option>${pemasok.map((p) => `<option value="${p.id}" data-termin="${p.termin_hari}">${esc(p.nama)}</option>`).join('')}</select></label>
        <label>Nomor faktur dari pemasok (opsional)<input name="no_faktur" maxlength="60"></label>
        <div class="baris"><label>Tanggal tagihan<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
          <label>Jatuh tempo<input name="jatuh_tempo" type="date"></label></div>
        <p class="redup kecil-teks" style="margin-top:-6px">Jatuh tempo dikosongkan = dihitung dari termin pembayaran.</p>
        <label>${PAJAK_AKTIF ? 'Nilai tagihan, sudah dengan PPN (Rp)' : 'Nilai tagihan (Rp)'}<input name="jumlah" type="number" min="1" required></label>
        <div ${PAJAK_AKTIF ? '' : 'hidden'}><div class="baris"><label>Bagian PPN di dalamnya (Rp)<input name="ppn" type="number" min="0" placeholder="kosong = dihitung dari PO"></label>
          <label>Nomor faktur pajak (opsional)<input name="no_faktur_pajak" maxlength="40"></label></div>
        <p class="redup kecil-teks" style="margin-top:-6px">PPN diisi hanya kalau pemasoknya memungut PPN. Dipakai untuk rekap PPN masukan di laporan Keuangan.</p></div>
        <label>Catatan (opsional)<input name="catatan" maxlength="300"></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-tagihan');
      const info = document.getElementById('info-po');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const pilihPo = async () => {
        info.hidden = true;
        f.pemasok_id.disabled = false;
        if (!f.po_id.value) return;
        try {
          const s = await api(`/tagihan/saran-po/${f.po_id.value}`);
          f.pemasok_id.value = String(s.pemasok_id);
          f.pemasok_id.disabled = true; // pemasok mengikuti PO
          f.jumlah.value = s.saran || '';
          f.ppn.placeholder = s.ppn_persen ? `kosong = ${s.ppn_persen}% dari PO` : 'PO ini tanpa PPN';
          info.textContent = `Nilai PO ${rp(s.nilai_po)} · barang sudah datang ${rp(s.nilai_diterima)} · sudah ditagih ${rp(s.nilai_ditagih)}. Nilai di bawah diisi dengan selisihnya; ubah kalau fakturnya berbeda.`;
          info.hidden = false;
        } catch (err) { galatDiDialog(err); }
      };
      f.po_id.onchange = pilihPo;
      if (idPoAwal && daftarPo.some((p) => p.id === idPoAwal)) { f.po_id.value = String(idPoAwal); await pilihPo(); }
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('button');
        tombol.disabled = true;
        try {
          const h = await api('/tagihan', { data: { po_id: f.po_id.value, pemasok_id: f.pemasok_id.value, no_faktur: f.no_faktur.value, tanggal: f.tanggal.value, jatuh_tempo: f.jatuh_tempo.value, jumlah: f.jumlah.value, ppn: f.ppn.value, no_faktur_pajak: f.no_faktur_pajak.value, catatan: f.catatan.value } });
          st.status = 'terbuka';
          await muat();
          await bukaSatu(h.id);
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    // ---------- Satu tagihan: rincian dan pembayaran ----------
    const bukaSatu = async (id, pesan = '') => {
      const [t, lamp, akunKas] = await Promise.all([api(`/tagihan/${id}`), api(`/tagihan/${id}/lampiran`), api('/kas/pilihan')]);
      const bisaBayar = !t.batal && t.sisa > 0;
      bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Tagihan ${esc(t.nomor)}</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
        <dl class="rinci">
          <dt>Pemasok</dt><dd><b>${esc(t.pemasok.nama)}</b>${t.pemasok.rekening ? `<br><span class="mono kecil-teks">${esc(t.pemasok.rekening)}</span>` : ''}</dd>
          <dt>Faktur pemasok / PO</dt><dd class="mono">${esc(t.no_faktur || '-')} / ${esc(t.nomor_po || '-')}</dd>
          <dt>Tanggal / jatuh tempo</dt><dd>${tgl(t.tanggal, false)} / ${tgl(t.jatuh_tempo, false)}${t.terlambat ? ` <span class="lencana s-retur">lewat ${t.terlambat} hari</span>` : ''}</dd>
          <dt>Nilai tagihan</dt><dd>${rp(t.jumlah)}${t.ppn ? ` <span class="redup kecil-teks">termasuk PPN ${rp(t.ppn)}${t.no_faktur_pajak ? ` · faktur pajak ${esc(t.no_faktur_pajak)}` : ''}</span>` : ''}</dd>
          <dt>Sudah dibayar</dt><dd>${rp(t.dibayar)}</dd>
          <dt>Sisa</dt><dd><b class="${t.sisa ? 'galat' : ''}">${rp(t.sisa)}</b> ${lencanaDok(t.status, t.nama_status, WARNA)}</dd>
          ${t.catatan ? `<dt>Catatan</dt><dd>${esc(t.catatan)}</dd>` : ''}
        </dl>
        <h2>Pembayaran</h2>
        ${t.pembayaran.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Tanggal</th><th>Cara</th><th class="kanan">Jumlah</th><th>Catatan</th><th>Oleh</th><th></th></tr>
          ${t.pembayaran.map((b) => `<tr><td>${tgl(b.tanggal, false)}</td><td>${esc(b.nama_cara)}${b.akun ? `<br><span class="redup kecil-teks">dari ${esc(b.akun)}</span>` : ''}</td><td class="kanan"><b>${rp(b.jumlah)}</b></td><td>${esc(b.catatan || '')}</td><td>${esc(b.oleh || '')}</td>
            <td class="kanan">${admin && !b.retur_beli_id ? `<button class="tombol kecil" data-hapus-bayar="${b.id}">Hapus</button>` : ''}</td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada pembayaran.</p>'}
        ${bisaBayar ? `<form id="form-bayar" style="margin-top:14px">
          <div class="baris"><label>Tanggal bayar<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
            <label>Jumlah (Rp)<input name="jumlah" type="number" min="1" max="${t.sisa}" value="${t.sisa}" required></label>
            <label>Cara<select name="cara">${Object.entries(d.cara).filter(([k]) => k !== 'retur').map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label></div>
          <label>Dibayar dari akun<select name="akun_id">${akunKas.map((a) => `<option value="${a.id}">${esc(a.nama)}${ketSaldo(a)}</option>`).join('')}<option value="">— tidak dicatat di Kas & Bank —</option></select></label>
          ${akunKas.length ? '' : '<p class="redup kecil-teks" style="margin-top:-6px">Belum ada akun di menu Kas & Bank, jadi pembayaran ini tidak mengurangi saldo mana pun.</p>'}
          <label>Catatan (opsional)<input name="catatan" maxlength="200" placeholder="misalnya: transfer BCA, bukti di grup"></label>
          <button class="tombol utama">Catat pembayaran</button>
        </form>` : ''}
        <h2 style="margin-top:18px">Lampiran faktur</h2>
        ${lamp.lampiran.length ? `<div class="bungkus-tabel"><table>
          ${lamp.lampiran.map((l) => `<tr><td><a href="/api/lampiran/${l.id}/file" target="_blank" rel="noopener">${esc(l.nama_asli)}</a><br><span class="redup kecil-teks">${esc(String(l.tipe).toUpperCase())} · ${Math.max(1, Math.round(l.ukuran / 1024))} KB · ${tgl(l.dibuat)} · ${esc(l.oleh || '')}</span></td>
            <td class="kanan"><button class="tombol kecil" data-hapus-lampiran="${l.id}">Hapus</button></td></tr>`).join('')}
        </table></div>` : '<p class="redup">Belum ada lampiran.</p>'}
        ${lamp.lampiran.length < lamp.maks ? `<p style="margin:10px 0 0"><button class="tombol kecil" id="tambah-lampiran">+ Tambah lampiran</button> <span class="redup kecil-teks">PDF atau foto (JPG, PNG, WEBP), maksimal 5 MB, ${lamp.maks} file.</span></p>
          <input type="file" id="file-lampiran" accept="application/pdf,image/*" hidden>` : ''}
        <p class="galat" id="galat-dialog" ${pesan ? '' : 'hidden'}>${esc(pesan)}</p>
        ${admin && !t.batal && !t.dibayar ? '<p style="margin:14px 0 0"><button class="tombol merah kecil" id="batal-tagihan">Batalkan tagihan ini</button></p>' : ''}`);
      document.getElementById('batal-dialog').onclick = () => { tutupDialog(); muat(); };
      const fb = document.getElementById('form-bayar');
      if (fb) fb.onsubmit = async (ev) => {
        ev.preventDefault();
        fb.querySelector('button').disabled = true; // cegah pembayaran tercatat dua kali
        try {
          await api(`/tagihan/${t.id}/bayar`, { data: { tanggal: fb.tanggal.value, jumlah: fb.jumlah.value, cara: fb.cara.value, catatan: fb.catatan.value, akun_id: fb.akun_id.value } });
          await bukaSatu(t.id);
        } catch (err) { await bukaSatu(t.id, err.message); }
      };
      for (const h of document.querySelectorAll('[data-hapus-bayar]')) {
        h.onclick = async () => {
          if (!await tanya('Hapus catatan pembayaran ini? Sisa tagihan akan bertambah lagi.', { ya: 'Hapus', bahaya: true })) return;
          try { await api(`/tagihan/bayar/${h.dataset.hapusBayar}/hapus`, { data: {} }); await bukaSatu(t.id); } catch (err) { await bukaSatu(t.id, err.message); }
        };
      }
      const tambahLampiran = document.getElementById('tambah-lampiran');
      if (tambahLampiran) {
        const pilih = document.getElementById('file-lampiran');
        tambahLampiran.onclick = () => pilih.click();
        pilih.onchange = async () => {
          const file = pilih.files[0];
          if (!file) return;
          tambahLampiran.disabled = true;
          tambahLampiran.textContent = 'Mengirim…';
          try {
            // Foto dikecilkan dulu supaya ringan; PDF dikirim apa adanya.
            const kirim = file.type.startsWith('image/') ? new File([await kecilkanFoto(file, 2000, 0.85)], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
            await api(`/tagihan/${t.id}/lampiran`, { file: kirim });
            await bukaSatu(t.id);
          } catch (err) { await bukaSatu(t.id, err.message); }
        };
      }
      for (const h of document.querySelectorAll('[data-hapus-lampiran]')) {
        h.onclick = async () => {
          if (!await tanya('Hapus lampiran ini?', { ya: 'Hapus', bahaya: true })) return;
          try { await api(`/lampiran/${h.dataset.hapusLampiran}/hapus`, { data: {} }); await bukaSatu(t.id); } catch (err) { await bukaSatu(t.id, err.message); }
        };
      }
      const batal = document.getElementById('batal-tagihan');
      if (batal) batal.onclick = async () => {
        if (!await tanya('Batalkan tagihan ini? Tagihan tidak lagi dihitung sebagai hutang.', { ya: 'Batalkan', bahaya: true })) return;
        try { await api(`/tagihan/${t.id}/batal`, { data: {} }); tutupDialog(); await muat(); } catch (err) { await bukaSatu(t.id, err.message); }
      };
    };

    let tunda;
    document.getElementById('cari-tagihan').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
    document.getElementById('saring-tagihan').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });
    document.getElementById('tagihan-baru').onclick = () => formBaru();
    tabel.addEventListener('click', (e) => { if (e.target.dataset.buka) bukaSatu(e.target.dataset.buka); });

    await muat();
    const idPo = parseInt(param.get('po'), 10);
    if (idPo) { history.replaceState(null, '', '#/tagihan-pemasok'); await formBaru(idPo); }
    // Dibuka dari menu Hutang & Piutang: langsung tampilkan tagihannya.
    const idBuka = parseInt(param.get('buka'), 10);
    if (idBuka) { history.replaceState(null, '', '#/tagihan-pemasok'); try { await bukaSatu(idBuka); } catch (err) { beritahu(err.message); } }
  },
};
