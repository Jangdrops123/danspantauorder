// Keuangan > Kas & Bank: saldo tiap akun dan mutasi uang masuk / keluar.
HAL['kas-bank'] = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const st = { akun: '', bulan: hariIniTeks().slice(0, 7), cari: '', halaman: 1, perHalaman: perHalamanTersimpan('kas') };
    let d = { akun: [], baris: [], masuk: 0, keluar: 0, jenis: {}, kategori: { masuk: {}, keluar: {} } };
    const SUMBER = { pengeluaran: 'dari menu Pengeluaran', hp: 'dari Hutang & Piutang', hp_awal: 'dari Hutang & Piutang', tagihan: 'dari Tagihan Pemasok', retur_beli: 'dari Retur ke Pemasok', pencairan: 'otomatis dari upload Pencairan', transfer: 'transfer' };

    isi.innerHTML = `
      ${kepala('Kas & Bank', 'Saldo dan mutasi tiap tempat uang: kas tunai, rekening bank, dan dompet digital. Pembayaran tagihan pemasok, pengeluaran, hutang & piutang, dan pencairan marketplace ikut tercatat di sini.')}
      <div id="kartu-kas"></div>
      <div class="baris" style="margin-bottom:12px">
        <button class="tombol hijau" id="kas-masuk">+ Uang masuk</button>
        <button class="tombol merah" id="kas-keluar">+ Uang keluar</button>
        <button class="tombol" id="kas-transfer">Transfer antar akun</button>
        ${tombolImpor('kas')}
        ${admin ? '<button class="tombol" id="kas-akun" style="margin-left:auto">+ Akun baru</button>' : ''}
      </div>
      <div class="baris" style="margin-bottom:12px">
        <select id="saring-akun" style="flex:0 0 240px"></select>
        <input id="saring-bulan" type="month" style="flex:0 0 190px" value="${st.bulan}" aria-label="Bulan">
        <input id="cari-kas" placeholder="Cari keterangan…">
      </div>
      <div id="ringkas-kas"></div>
      <div class="kartu" id="tabel-kas"></div>
      <div class="paginasi" id="pg-kas"></div>`;
    const tabel = document.getElementById('tabel-kas');

    const gambar = () => {
      const aktif = d.akun.filter((a) => a.aktif);
      const total = aktif.reduce((s, a) => s + a.saldo, 0);
      document.getElementById('kartu-kas').innerHTML = d.akun.length ? `<div class="kisi">
        <div class="angka ${total < 0 ? 'angka-merah' : 'angka-hijau'}"><b>${rp(total)}</b><span>Total saldo (${aktif.length} akun)</span></div>
        ${d.akun.map((a) => `<div class="angka ${a.saldo < 0 ? 'angka-merah' : ''}" ${a.aktif ? '' : 'style="opacity:.5"'}>
          <b>${rp(a.saldo)}</b><span>${esc(a.nama)}${banyakPerusahaan() || a.bersama ? ` <span class="lencana ${a.bersama ? 's-dikirim' : 's-siap'}">${esc(a.pemilik || '')}</span>` : ''}</span>
          <div class="ket">${esc(a.nama_jenis)}${a.nomor ? ` · <span class="mono">${esc(a.nomor)}</span>` : ''}${a.aktif ? '' : ' · nonaktif'}
          ${a.bersama ? a.bagian.map((b) => `<br><span class="${b.saldo < 0 ? 'galat' : ''}">${esc(b.nama)}: <b>${rp(b.saldo)}</b>${b.saldo < 0 ? ' (memakai uang perusahaan lain)' : ''}</span>`).join('') : ''}
          ${admin ? `<br><button class="tombol kecil" data-ubah-akun="${a.id}" style="margin-top:6px">Ubah</button>` : ''}</div></div>`).join('')}
      </div>` : `<div class="peringatan kuning"><div><b>Belum ada akun.</b> ${admin ? 'Buat dulu akun kas atau rekening bank, lengkap dengan saldo awalnya.' : 'Minta admin membuat akun kas atau rekening bank.'}</div></div>`;
      const pilih = document.getElementById('saring-akun');
      pilih.innerHTML = `<option value="">Semua akun</option>${d.akun.map((a) => `<option value="${a.id}">${esc(a.nama)}</option>`).join('')}`;
      pilih.value = st.akun;
      document.getElementById('ringkas-kas').innerHTML = `<p class="redup">Pada pilihan ini: masuk <b style="color:var(--hijau-terang)">${rp(d.masuk)}</b> · keluar <b class="galat">${rp(d.keluar)}</b> · selisih <b>${rp(d.masuk - d.keluar)}</b>${st.akun ? '' : ' <span class="kecil-teks">(transfer antar akun tidak dihitung)</span>'}</p>`;
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Tanggal</th><th>Akun</th><th>Kategori</th><th>Keterangan</th><th class="kanan">Masuk</th><th class="kanan">Keluar</th><th>Oleh</th><th></th></tr>
        ${d.baris.map((m) => `<tr>
          <td>${tgl(m.tanggal, false)}</td><td>${esc(m.akun)}${ketUntuk(m.untuk)}</td><td>${esc(m.nama_kategori)}</td>
          <td>${esc(m.keterangan || '')}${SUMBER[m.sumber] && m.sumber !== 'transfer' ? `<br><span class="redup kecil-teks">${SUMBER[m.sumber]}</span>` : ''}</td>
          <td class="kanan">${m.jumlah > 0 ? `<b style="color:var(--hijau-terang)">${rp(m.jumlah)}</b>` : ''}</td>
          <td class="kanan">${m.jumlah < 0 ? `<b class="galat">${rp(-m.jumlah)}</b>` : ''}</td>
          <td>${esc(m.oleh || '')}</td>
          <td class="kanan">${admin && (m.sumber === 'manual' || m.sumber === 'transfer') ? `<button class="tombol kecil" data-hapus="${m.id}" data-transfer="${m.sumber === 'transfer' ? 1 : ''}">Hapus</button>` : ''}</td>
        </tr>`).join('')}
      </table></div>` : '<p class="redup">Belum ada mutasi pada pilihan ini.</p>';
      pasangPaginasi(document.getElementById('pg-kas'), { nama: 'kas', total: d.total, halaman: d.halaman, perHalaman: d.perHalaman, ubah: (h, n) => { st.halaman = h; st.perHalaman = n; muat(); } });
    };
    const muat = async () => { d = await api(`/kas?${new URLSearchParams(st)}`); gambar(); };

    // Formulir uang masuk / keluar.
    const formCatat = (arah) => {
      const akun = d.akun.filter((a) => a.aktif);
      if (!akun.length) { beritahu('Belum ada akun kas / bank yang aktif.'); return; }
      bukaDialog(`<form id="form-kas">
        <h2>${arah === 'masuk' ? 'Uang masuk' : 'Uang keluar'}</h2>
        <label>Akun<select name="akun_id">${akun.map((a) => `<option value="${a.id}" ${String(a.id) === st.akun ? 'selected' : ''}>${esc(a.nama)} (saldo ${rp(a.saldo)})</option>`).join('')}</select></label>
        <div class="baris"><label>Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
          <label>Jumlah (Rp)<input name="jumlah" type="number" min="1" required autofocus></label></div>
        <label>Kategori<select name="kategori">${Object.entries(d.kategori[arah]).filter(([k]) => k !== 'retur_beli').map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
        <label>Keterangan<input name="keterangan" maxlength="200" placeholder="${arah === 'masuk' ? 'misalnya: pencairan Shopee 10 Nov' : 'misalnya: tarik uang untuk keperluan pribadi'}"></label>
        ${htmlBagi('bagi-kas', { label: arah === 'masuk' ? 'Uang ini milik perusahaan' : 'Uang ini untuk keperluan perusahaan', kosong: 'Ikut pemilik rekening (rekening bersama: perusahaan yang sedang dibuka)' })}
        ${arah === 'keluar' ? '<p class="redup kecil-teks">Biaya usaha (gaji, iklan, sewa, listrik, dan lainnya) dicatat dari menu Pengeluaran supaya ikut mengurangi laba. Pembayaran tagihan pemasok dari menu Tagihan Pemasok, cicilan hutang dari menu Hutang & Piutang.</p>' : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      pasangBagi('bagi-kas');
      document.getElementById('form-kas').onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        const tombol = f.querySelector('button');
        tombol.disabled = true; // cegah tercatat dua kali
        try {
          await api('/kas', { data: { akun_id: f.akun_id.value, arah, tanggal: f.tanggal.value, jumlah: f.jumlah.value, kategori: f.kategori.value, keterangan: f.keterangan.value, untuk: nilaiBagi('bagi-kas') } });
          tutupDialog();
          await muat();
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    const formTransfer = () => {
      const akun = d.akun.filter((a) => a.aktif);
      if (akun.length < 2) { beritahu('Transfer butuh minimal dua akun yang aktif.'); return; }
      const pilihan = akun.map((a) => `<option value="${a.id}">${esc(a.nama)} (saldo ${rp(a.saldo)})</option>`).join('');
      bukaDialog(`<form id="form-transfer">
        <h2>Transfer antar akun</h2>
        <p class="redup">Misalnya menyetor kas toko ke bank, atau menarik saldo dompet digital ke rekening.</p>
        <label>Dari akun<select name="dari">${pilihan}</select></label>
        <label>Ke akun<select name="ke">${pilihan}</select></label>
        <div class="baris"><label>Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
          <label>Jumlah (Rp)<input name="jumlah" type="number" min="1" required></label></div>
        <label>Keterangan (opsional)<input name="keterangan" maxlength="200"></label>
        ${banyakPerusahaan() && akun.some((a) => a.bersama) ? `<div class="baris">
          ${DATA_BAGI.aktif ? '' : `<label>Kalau asalnya rekening bersama: uang milik<select name="untuk_dari"><option value="">— pilih —</option>${DATA_BAGI.perusahaan.map((p) => `<option value="${p.id}">${esc(p.nama)}</option>`).join('')}</select></label>`}
          <label>Kalau tujuannya rekening bersama: menjadi milik<select name="untuk_ke"><option value="">sama dengan pihak asal</option>${DATA_BAGI.perusahaan.map((p) => `<option value="${p.id}">${esc(p.nama)}</option>`).join('')}</select></label>
        </div>
        <p class="redup kecil-teks">Memindahkan uang dari satu perusahaan ke perusahaan lain dihitung sebagai pembayaran antar perusahaan (lihat menu Hutang Antar Perusahaan).</p>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-transfer');
      f.ke.selectedIndex = 1;
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('button');
        tombol.disabled = true;
        try {
          await api('/kas/transfer', { data: { dari: f.dari.value, ke: f.ke.value, tanggal: f.tanggal.value, jumlah: f.jumlah.value, keterangan: f.keterangan.value, untuk_dari: f.untuk_dari ? f.untuk_dari.value : '', untuk_ke: f.untuk_ke ? f.untuk_ke.value : '' } });
          tutupDialog();
          await muat();
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    const formAkun = (a) => {
      bukaDialog(`<form id="form-akun">
        <h2>${a ? `Ubah akun ${esc(a.nama)}` : 'Akun baru'}</h2>
        <label>Nama akun<input name="nama" required minlength="2" maxlength="60" value="${esc(a ? a.nama : '')}" placeholder="misalnya: BCA Usaha, Kas Toko" autofocus></label>
        <label>Jenis<select name="jenis">${Object.entries(d.jenis).map(([k, n]) => `<option value="${k}" ${a && a.jenis === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        <label>Nomor rekening / keterangan (opsional)<input name="nomor" maxlength="60" value="${esc(a ? a.nomor || '' : '')}"></label>
        ${banyakPerusahaan() ? `<label>Pemilik rekening<select name="pemilik" ${a && a.jumlah_mutasi ? 'disabled' : ''}>
          ${DATA_BAGI.perusahaan.map((p) => `<option value="${p.id}" ${(a ? (!a.bersama && a.perusahaan_id === p.id) : DATA_BAGI.aktif === p.id) ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}
          <option value="bersama" ${a && a.bersama ? 'selected' : ''}>Bersama (dipakai beberapa perusahaan)</option>
        </select></label>
        ${a && a.jumlah_mutasi ? '<p class="redup kecil-teks" style="margin-top:-6px">Pemilik terkunci karena akun ini sudah punya mutasi.</p>' : ''}` : ''}
        <label>Saldo awal (Rp)<input name="saldo_awal" type="number" value="${a ? a.saldo_awal : 0}" ${a && a.jumlah_mutasi ? 'disabled' : ''}></label>
        <p class="redup kecil-teks" style="margin-top:-6px">${a && a.jumlah_mutasi ? 'Saldo awal terkunci karena akun ini sudah punya mutasi.' : 'Isi dengan uang yang benar-benar ada di akun ini saat mulai dicatat.'}</p>
        <div id="awal-bersama" hidden><p style="margin:6px 0 4px"><b>Bagian tiap perusahaan di saldo awal</b> <span class="redup kecil-teks">(jumlahnya harus sama dengan saldo awal)</span></p>
          <div class="baris">${DATA_BAGI.perusahaan.map((p) => `<label>${esc(p.nama)} (Rp)<input type="number" data-awal="${p.id}" value="${a && a.bersama && !a.jumlah_mutasi ? ((a.bagian.find((b) => b.perusahaan_id === p.id) || {}).saldo || '') : ''}" ${a && a.jumlah_mutasi ? 'disabled' : ''}></label>`).join('')}</div></div>
        ${a ? `<label><input type="checkbox" name="aktif" style="width:auto" ${a.aktif ? 'checked' : ''}> Akun masih dipakai (aktif)</label>` : ''}
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const formA = document.getElementById('form-akun');
      const aturAwal = () => { document.getElementById('awal-bersama').hidden = !(formA.pemilik && formA.pemilik.value === 'bersama'); };
      if (formA.pemilik) formA.pemilik.onchange = aturAwal;
      aturAwal();
      formA.onsubmit = async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        const data = { nama: f.nama.value, jenis: f.jenis.value, nomor: f.nomor.value, saldo_awal: f.saldo_awal.value };
        if (f.pemilik && !f.pemilik.disabled) {
          data.pemilik = f.pemilik.value;
          if (data.pemilik === 'bersama') data.awal = [...f.querySelectorAll('[data-awal]')].map((i) => ({ perusahaan_id: Number(i.dataset.awal), jumlah: Number(i.value) || 0 }));
        }
        if (a) data.aktif = f.aktif.checked;
        try { await api(a ? `/kas/akun/${a.id}` : '/kas/akun', { data }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); }
      };
    };

    document.getElementById('kas-masuk').onclick = () => formCatat('masuk');
    document.getElementById('kas-keluar').onclick = () => formCatat('keluar');
    document.getElementById('kas-transfer').onclick = formTransfer;
    const tombolAkun = document.getElementById('kas-akun');
    if (tombolAkun) tombolAkun.onclick = () => formAkun(null);
    document.getElementById('kartu-kas').addEventListener('click', (e) => { if (e.target.dataset.ubahAkun) formAkun(d.akun.find((a) => String(a.id) === e.target.dataset.ubahAkun)); });
    document.getElementById('saring-akun').addEventListener('change', (e) => { st.akun = e.target.value; st.halaman = 1; muat(); });
    document.getElementById('saring-bulan').addEventListener('change', (e) => { st.bulan = e.target.value; st.halaman = 1; muat(); });
    let tunda;
    document.getElementById('cari-kas').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; st.halaman = 1; muat(); }, 300); });
    tabel.addEventListener('click', async (e) => {
      const t = e.target;
      if (!t.dataset.hapus) return;
      if (!await tanya(t.dataset.transfer ? 'Hapus transfer ini? Kedua sisinya (keluar dan masuk) ikut terhapus.' : 'Hapus mutasi ini? Saldo akun akan berubah.', { ya: 'Hapus', bahaya: true })) return;
      try { await api(`/kas/${t.dataset.hapus}/hapus`, { data: {} }); await muat(); } catch (err) { beritahu(err.message); }
    });

    await muatBagi();
    await muat();
  },
};
