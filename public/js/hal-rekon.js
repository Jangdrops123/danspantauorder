// Keuangan > Rekonsiliasi Bank: cocokkan file mutasi rekening dengan catatan Kas & Bank.
HAL.rekonsiliasi = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const st = { akun: '', bulan: hariIniTeks().slice(0, 7) };
    let d = { akun: [], rekon: null };
    const angka = (n) => (n < 0 ? `<b class="galat">−${rp(-n)}</b>` : `<b style="color:var(--hijau-terang)">${rp(n)}</b>`);

    isi.innerHTML = `
      ${kepala('Rekonsiliasi Bank', 'Cocokkan mutasi rekening dari bank dengan catatan Kas & Bank, supaya ketahuan uang yang belum dicatat atau catatan yang tidak ada di bank.')}
      <div class="baris" style="margin-bottom:12px">
        <select id="akun-rekon" style="flex:0 0 260px" aria-label="Akun"></select>
        <input id="bulan-rekon" type="month" style="flex:0 0 190px" value="${st.bulan}" aria-label="Bulan">
        <button class="tombol utama" id="unggah-rekon">Upload mutasi bank</button>
        <button class="tombol" id="otomatis-rekon">Cocokkan otomatis</button>
        <input type="file" id="file-rekon" accept=".csv,.xls,.xlsx" hidden>
      </div>
      <p class="galat" id="galat-rekon" hidden></p>
      <div id="isi-rekon"></div>`;
    const galat = document.getElementById('galat-rekon');
    const tampilGalat = (pesan) => { galat.textContent = pesan; galat.hidden = !pesan; };

    const gambar = (kabar = '') => {
      const pilih = document.getElementById('akun-rekon');
      pilih.innerHTML = d.akun.map((a) => `<option value="${a.id}">${esc(a.nama)}</option>`).join('');
      const r = d.rekon;
      const wadah = document.getElementById('isi-rekon');
      if (!r) { wadah.innerHTML = '<div class="peringatan kuning"><div>Belum ada akun di menu Kas & Bank.</div></div>'; return; }
      st.akun = String(r.akun.id);
      pilih.value = st.akun;
      const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;
      const s = r.saldoBank;
      wadah.innerHTML = `
        ${kabar ? `<div class="peringatan hijau"><div>${esc(kabar)}</div></div>` : ''}
        <div class="kisi">
          ${kartu(r.jumlahCocok, 'Baris bank sudah cocok', r.jumlahCocok ? 'angka-hijau' : '')}
          ${kartu(`${r.hanyaBank.length} · ${rp(Math.abs(r.nilaiHanyaBank))}`, 'Ada di bank, belum dicatat', r.hanyaBank.length ? 'angka-kuning' : '')}
          ${kartu(`${r.hanyaBuku.length} · ${rp(Math.abs(r.nilaiHanyaBuku))}`, 'Dicatat, tidak ada di bank', r.hanyaBuku.length ? 'angka-kuning' : '')}
          ${s ? kartu(rp(Math.abs(s.selisih)), `Selisih saldo per ${tgl(s.tanggal, false)}`, s.selisih ? 'angka-merah' : 'angka-hijau') : kartu('-', 'Saldo bank belum diketahui')}
        </div>
        ${s ? `<p class="redup">Saldo menurut bank ${rp(s.saldo)} · saldo menurut Kas & Bank pada tanggal yang sama ${rp(s.saldoBuku)}. ${s.selisih ? 'Selisihnya biasanya sama dengan baris yang belum cocok di bawah.' : 'Sudah sama.'}</p>` : ''}
        ${r.bank.length ? '' : '<div class="peringatan biru"><div><b>Belum ada mutasi bank untuk bulan ini.</b> Unduh mutasi rekening dari internet banking (CSV atau Excel), lalu upload di sini. File yang sama aman di-upload dua kali.</div></div>'}
        <div class="kartu"><h2>Ada di bank, belum dicatat di Kas & Bank</h2>
          ${r.hanyaBank.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Tanggal</th><th>Keterangan bank</th><th class="kanan">Jumlah</th><th></th></tr>
            ${r.hanyaBank.map((b) => `<tr><td>${tgl(b.tanggal, false)}</td><td>${esc(b.keterangan || '-')}</td><td class="kanan">${angka(b.jumlah)}</td>
              <td class="kanan"><button class="tombol kecil utama" data-catat="${b.id}">Catat</button> <button class="tombol kecil" data-pasang="${b.id}">Pasangkan</button> <button class="tombol kecil" data-abaikan="${b.id}">Abaikan</button></td></tr>`).join('')}
          </table></div>` : '<p class="redup">Tidak ada.</p>'}
        </div>
        <div class="kartu"><h2>Dicatat di Kas & Bank, tidak ada di bank</h2>
          ${r.hanyaBuku.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th class="kanan">Jumlah</th></tr>
            ${r.hanyaBuku.map((m) => `<tr><td>${tgl(m.tanggal, false)}</td><td>${esc(m.nama_kategori)}</td><td>${esc(m.keterangan || '')}</td><td class="kanan">${angka(m.jumlah)}</td></tr>`).join('')}
          </table></div>
          <p class="redup kecil-teks">Bisa jadi belum muncul di bank (misalnya transfer yang baru diproses), salah tanggal, salah jumlah, atau salah akun.</p>` : '<p class="redup">Tidak ada.</p>'}
        </div>
        <div class="kartu"><h2>Semua baris bank bulan ini</h2>
          ${r.bank.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Tanggal</th><th>Keterangan bank</th><th class="kanan">Jumlah</th><th>Pasangan di Kas & Bank</th><th></th></tr>
            ${r.bank.map((b) => `<tr><td>${tgl(b.tanggal, false)}</td><td>${esc(b.keterangan || '-')}</td><td class="kanan">${angka(b.jumlah)}</td>
              <td>${b.kas_mutasi_id ? `<span class="lencana s-selesai">cocok</span> ${tgl(b.kas_tanggal, false)} · ${esc(b.kas_keterangan || '')}` : (b.abaikan ? '<span class="lencana s-batal">diabaikan</span>' : '<span class="lencana s-retur">belum</span>')}</td>
              <td class="kanan">${b.kas_mutasi_id ? `<button class="tombol kecil" data-lepas="${b.id}">Lepas</button>` : (b.abaikan ? `<button class="tombol kecil" data-kembali="${b.id}">Batal abaikan</button>` : '')}</td></tr>`).join('')}
          </table></div>
          ${admin ? '<p style="margin:12px 0 0"><button class="tombol merah kecil" id="kosongkan-rekon">Hapus semua baris bank bulan ini</button> <span class="redup kecil-teks">untuk upload ulang file yang salah; catatan Kas & Bank tidak ikut terhapus</span></p>' : ''}` : '<p class="redup">Kosong.</p>'}
        </div>`;
    };
    const muat = async (kabar = '') => { d = await api(`/rekonsiliasi?${new URLSearchParams(st)}`); gambar(kabar); };
    const aksi = async (url, data, kabar = '') => { tampilGalat(''); try { await api(url, { data }); await muat(kabar); } catch (err) { tampilGalat(err.message); } };

    // Catat baris bank sebagai uang masuk / keluar manual.
    const formCatat = (b) => {
      const pilihan = d.rekon.kategoriManual[b.jumlah > 0 ? 'masuk' : 'keluar'];
      bukaDialog(`<form id="form-catat-bank">
        <h2>Catat ke Kas & Bank</h2>
        <dl class="rinci"><dt>Tanggal</dt><dd>${tgl(b.tanggal, false)}</dd><dt>Jumlah</dt><dd>${b.jumlah > 0 ? 'uang masuk' : 'uang keluar'} <b>${rp(Math.abs(b.jumlah))}</b></dd><dt>Keterangan bank</dt><dd>${esc(b.keterangan || '-')}</dd></dl>
        <label>Kategori<select name="kategori">${Object.entries(pilihan).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
        <label>Keterangan<input name="keterangan" maxlength="200" value="${esc(b.keterangan || '')}"></label>
        ${htmlBagi('bagi-rekon', { label: b.jumlah > 0 ? 'Uang ini milik perusahaan' : 'Uang ini untuk keperluan perusahaan', kosong: 'Ikut pemilik rekening (rekening bersama: perusahaan yang sedang dibuka)' })}
        <div class="peringatan biru"><div>${b.jumlah > 0 ? 'Pelunasan piutang dicatat dari menu Hutang & Piutang.' : 'Biaya usaha (admin bank, listrik, gaji, dan lainnya) dicatat dari menu Pengeluaran; pembayaran pemasok dari Tagihan Pemasok; cicilan dari Hutang & Piutang.'} Catat di sana dengan tanggal yang sama, lalu tekan <b>Cocokkan otomatis</b>.</div></div>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Catat</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-catat-bank');
      pasangBagi('bagi-rekon');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        f.querySelector('button').disabled = true;
        try { await api(`/rekonsiliasi/${b.id}/catat`, { data: { kategori: f.kategori.value, keterangan: f.keterangan.value, untuk: nilaiBagi('bagi-rekon') } }); tutupDialog(); await muat('Tercatat di Kas & Bank dan langsung dipasangkan.'); } catch (err) { galatDiDialog(err); f.querySelector('button').disabled = false; }
      };
    };
    // Pasangkan manual dengan catatan Kas & Bank yang jumlahnya sama.
    const formPasang = (b) => {
      const calon = d.rekon.hanyaBuku.filter((m) => Math.round(m.jumlah) === Math.round(b.jumlah));
      bukaDialog(`<h2>Pasangkan dengan catatan Kas & Bank</h2>
        <p class="redup">Baris bank ${tgl(b.tanggal, false)} · ${rp(Math.abs(b.jumlah))} · ${esc(b.keterangan || '-')}</p>
        ${calon.length ? `<div class="bungkus-tabel"><table>${calon.map((m) => `<tr><td>${tgl(m.tanggal, false)}</td><td>${esc(m.nama_kategori)}<br><span class="redup kecil-teks">${esc(m.keterangan || '')}</span></td>
          <td class="kanan"><button class="tombol kecil utama" data-pilih="${m.id}">Pasangkan</button></td></tr>`).join('')}</table></div>`
    : '<p class="redup">Tidak ada catatan bulan ini yang jumlahnya sama dan belum punya pasangan. Kalau tanggalnya di bulan lain, pindah ke bulan itu dulu.</p>'}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button type="button" class="tombol" id="batal-dialog">Tutup</button></div>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      for (const t of document.querySelectorAll('[data-pilih]')) {
        t.onclick = async () => { try { await api(`/rekonsiliasi/${b.id}/cocok`, { data: { mutasi_id: t.dataset.pilih } }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); } };
      }
    };

    document.getElementById('akun-rekon').onchange = (e) => { st.akun = e.target.value; muat(); };
    document.getElementById('bulan-rekon').onchange = (e) => { if (e.target.value) { st.bulan = e.target.value; muat(); } };
    document.getElementById('otomatis-rekon').onclick = async () => {
      tampilGalat('');
      try { const h = await api('/rekonsiliasi/otomatis', { data: { akun: st.akun } }); await muat(h.cocok ? `${h.cocok} baris berhasil dicocokkan.` : 'Tidak ada baris baru yang bisa dicocokkan.'); } catch (err) { tampilGalat(err.message); }
    };
    const pilihFile = document.getElementById('file-rekon');
    document.getElementById('unggah-rekon').onclick = () => { if (!st.akun) { tampilGalat('Buat akun di Kas & Bank dulu.'); return; } pilihFile.value = ''; pilihFile.click(); };
    pilihFile.onchange = async () => {
      if (!pilihFile.files[0]) return;
      tampilGalat('');
      try {
        const h = await api('/rekonsiliasi/unggah', { file: pilihFile.files[0], isian: { akun: st.akun } });
        await muat(`${h.dibaca} baris dibaca: ${h.baru} baru, ${h.sudahAda} sudah pernah di-upload. ${h.cocok} baris langsung cocok.`);
      } catch (err) { tampilGalat(err.message); }
    };
    document.getElementById('isi-rekon').addEventListener('click', async (e) => {
      const t = e.target.dataset;
      const cari = (id) => d.rekon.bank.find((b) => String(b.id) === id);
      if (t.catat) formCatat(cari(t.catat));
      else if (t.pasang) formPasang(cari(t.pasang));
      else if (t.abaikan) aksi(`/rekonsiliasi/${t.abaikan}/abaikan`, { ya: true });
      else if (t.kembali) aksi(`/rekonsiliasi/${t.kembali}/abaikan`, { ya: false });
      else if (t.lepas) aksi(`/rekonsiliasi/${t.lepas}/lepas`, {});
      else if (e.target.id === 'kosongkan-rekon' && await tanya('Hapus semua baris bank bulan ini untuk akun ini? Catatan Kas & Bank tidak ikut terhapus.', { ya: 'Hapus', bahaya: true })) aksi('/rekonsiliasi/kosongkan', { akun: st.akun, bulan: st.bulan });
    });
    await muatBagi();
    await muat();
  },
};
