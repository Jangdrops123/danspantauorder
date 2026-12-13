// Keuangan > Buku Besar: jurnal (otomatis + manual), buku besar per akun, neraca saldo, daftar akun, tutup buku.
HAL['buku-besar'] = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const st = { tab: 'jurnal', bulan: hariIniTeks().slice(0, 7), sumber: '', cari: '', akun: '', dari: '', sampai: '' };
    let d = null;
    const tglId = (t) => (t ? t.split('-').reverse().join('-') : '');

    isi.innerHTML = `
      ${kepala('Buku Besar', 'Pembukuan berpasangan. Jurnal dari menu lain disusun otomatis dari dokumennya; di sini bisa ditambah jurnal manual untuk penyesuaian.')}
      <div id="info-tutup"></div>
      <div class="saring" id="tab-buku"></div>
      <div id="isi-buku"></div>`;
    const wadah = document.getElementById('isi-buku');

    const gambarTab = () => {
      document.getElementById('tab-buku').innerHTML = pilSaring([['jurnal', 'Jurnal'], ['akun', 'Buku besar per akun'], ['saldo', 'Neraca saldo'], ['daftar', 'Daftar akun']], st.tab);
      // Buku siapa yang sedang dibuka, dan tanggal tutup buku tiap perusahaan (kalau perusahaannya lebih dari satu).
      const banyak = d.tutup.perusahaan.length > 1;
      const namaBuku = d.lingkup ? (d.tutup.perusahaan.find((p) => p.id === d.lingkup) || {}).nama || '' : 'Semua perusahaan (gabungan, belum dikurangi transaksi antar perusahaan)';
      const rincianTutup = banyak && !d.lingkup ? `<br><span class="kecil-teks">Semua perusahaan: ${d.tutup.bersama ? esc(tglId(d.tutup.bersama)) : 'belum ditutup'} · ${d.tutup.perusahaan.map((p) => `${esc(p.nama)}: ${p.sendiri ? esc(tglId(p.sendiri)) : 'belum ditutup'}`).join(' · ')}</span>` : '';
      document.getElementById('info-tutup').innerHTML = `${banyak ? `<p class="redup" style="margin:0 0 8px">Buku yang dibuka: <b>${esc(namaBuku)}</b></p>` : ''}<div class="peringatan ${d.tutupSampai ? 'kuning' : 'biru'}"><div>${d.tutupSampai
        ? `<b>Buku ditutup sampai ${esc(tglId(d.tutupSampai))}.</b> Dokumen keuangan bertanggal itu atau sebelumnya tidak bisa dibuat, dibatalkan, atau dihapus.`
        : 'Buku belum pernah ditutup. Setelah angka satu bulan diperiksa, admin bisa menutupnya supaya tidak berubah lagi.'}${rincianTutup}</div>
        ${admin ? '<button class="tombol kecil" id="atur-tutup">Tutup buku</button>' : ''}</div>`;
      const t = document.getElementById('atur-tutup');
      if (t) t.onclick = formTutup;
    };

    const tabJurnal = () => {
      const j = d.jurnal;
      wadah.innerHTML = `
        <div class="baris" style="margin-bottom:12px">
          <input id="bulan-jurnal" type="month" style="flex:0 0 190px" value="${esc(st.bulan)}" aria-label="Bulan">
          <select id="sumber-jurnal" style="flex:0 0 230px" aria-label="Sumber"><option value="">Semua sumber</option>${Object.entries(d.sumber).map(([k, n]) => `<option value="${k}" ${st.sumber === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
          <input id="cari-jurnal" placeholder="Cari nomor atau keterangan…" value="${esc(st.cari)}">
          <button class="tombol utama" id="jurnal-baru">+ Jurnal manual</button>
        </div>
        <p class="redup">${j.jumlah} jurnal pada pilihan ini, total ${rp(j.total)}.${j.lain ? ` ${j.lain} jurnal paling awal tidak ditampilkan.` : ''}</p>
        <div class="kartu">${j.baris.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Tanggal</th><th>Sumber</th><th>Keterangan</th><th>Akun</th><th class="kanan">Debit</th><th class="kanan">Kredit</th><th></th></tr>
          ${j.baris.map((e) => e.baris.map((b, i) => `<tr ${i ? '' : 'style="border-top:2px solid var(--garis, #8884)"'}>
            <td>${i ? '' : tgl(e.tanggal, false)}</td>
            <td>${i ? '' : `${esc(e.nama_sumber)}${e.ref ? `<br><span class="redup kecil-teks mono">${esc(e.ref)}</span>` : ''}`}</td>
            <td>${i ? '' : `${esc(e.keterangan)}${e.perusahaan && !d.lingkup ? `<br><span class="redup kecil-teks">${esc(e.perusahaan)}</span>` : ''}`}</td>
            <td ${b.kredit ? 'style="padding-left:28px"' : ''}><span class="mono redup kecil-teks">${esc(b.akun)}</span> ${esc(b.nama)}</td>
            <td class="kanan">${b.debit ? rp(b.debit) : ''}</td><td class="kanan">${b.kredit ? rp(b.kredit) : ''}</td>
            <td class="kanan">${!i && admin && e.sumber === 'manual' ? `<button class="tombol kecil" data-batal-jurnal="${e.id}">Batalkan</button>` : ''}</td>
          </tr>`).join('')).join('')}
        </table></div>` : '<p class="redup">Belum ada jurnal pada pilihan ini.</p>'}</div>`;
      document.getElementById('bulan-jurnal').onchange = (e) => { if (e.target.value) { st.bulan = e.target.value; muat(); } };
      document.getElementById('sumber-jurnal').onchange = (e) => { st.sumber = e.target.value; muat(); };
      let tunda;
      document.getElementById('cari-jurnal').oninput = (e) => { clearTimeout(tunda); tunda = setTimeout(async () => { st.cari = e.target.value; await muat(); const c = document.getElementById('cari-jurnal'); c.focus(); c.setSelectionRange(c.value.length, c.value.length); }, 400); };
      document.getElementById('jurnal-baru').onclick = formJurnal;
      for (const b of wadah.querySelectorAll('[data-batal-jurnal]')) {
        b.onclick = async () => {
          if (!await tanya('Batalkan jurnal manual ini? Angkanya tidak lagi dihitung di buku.', { ya: 'Batalkan', bahaya: true })) return;
          try { await api(`/buku-besar/jurnal/${b.dataset.batalJurnal}/batal`, { data: {} }); await muat(); } catch (err) { beritahu(err.message); }
        };
      }
    };

    const tabAkun = async () => {
      const pilihan = d.akun.map((a) => `<option value="${esc(a.kode)}" ${st.akun === a.kode ? 'selected' : ''}>${esc(a.kode)} · ${esc(a.nama)}</option>`).join('');
      wadah.innerHTML = `
        <div class="baris" style="margin-bottom:12px">
          <select id="pilih-akun" aria-label="Akun"><option value="">— pilih akun —</option>${pilihan}</select>
          <label style="flex:0 0 190px;margin:0">Dari<input id="dari-akun" type="date" value="${esc(st.dari)}"></label>
          <label style="flex:0 0 190px;margin:0">Sampai<input id="sampai-akun" type="date" value="${esc(st.sampai)}"></label>
        </div>
        <div class="kartu" id="isi-akun"><p class="redup">Pilih akun untuk melihat semua gerakannya dan saldo berjalannya.</p></div>`;
      const segar = async () => {
        if (!st.akun) return;
        const kotak = document.getElementById('isi-akun');
        try {
          const b = await api(`/buku-besar/akun/${encodeURIComponent(st.akun)}?${new URLSearchParams({ dari: st.dari, sampai: st.sampai })}`);
          kotak.innerHTML = `<h2>${esc(b.akun.kode)} · ${esc(b.akun.nama)}</h2>
            <p class="redup" style="margin-top:-4px">${esc(b.akun.nama_kelompok)} · saldo normal di sisi ${esc(b.akun.normal)}${b.lain ? ` · ${b.lain} baris paling awal tidak ditampilkan` : ''}</p>
            <div class="bungkus-tabel"><table>
              <tr><th>Tanggal</th><th>Sumber</th><th>Keterangan</th><th class="kanan">Debit</th><th class="kanan">Kredit</th><th class="kanan">Saldo</th></tr>
              ${st.dari ? `<tr><td colspan="5"><b>Saldo awal</b></td><td class="kanan"><b>${rp(b.saldoAwal)}</b></td></tr>` : ''}
              ${b.baris.map((x) => `<tr><td>${tgl(x.tanggal, false)}</td><td>${esc(x.sumber)}${x.ref ? `<br><span class="redup kecil-teks mono">${esc(x.ref)}</span>` : ''}</td><td>${esc(x.keterangan)}</td>
                <td class="kanan">${x.debit ? rp(x.debit) : ''}</td><td class="kanan">${x.kredit ? rp(x.kredit) : ''}</td><td class="kanan">${rp(x.saldo)}</td></tr>`).join('')}
              <tr><td colspan="5"><b>Saldo akhir</b></td><td class="kanan"><b>${rp(b.saldoAkhir)}</b></td></tr>
            </table></div>`;
        } catch (err) { kotak.innerHTML = `<p class="galat">${esc(err.message)}</p>`; }
      };
      document.getElementById('pilih-akun').onchange = (e) => { st.akun = e.target.value; segar(); };
      document.getElementById('dari-akun').onchange = (e) => { st.dari = e.target.value; segar(); };
      document.getElementById('sampai-akun').onchange = (e) => { st.sampai = e.target.value; segar(); };
      await segar();
    };

    const tabSaldo = () => {
      const n = d.neracaSaldo;
      wadah.innerHTML = `<div class="kartu"><h2>Neraca saldo (sampai hari ini)</h2>
        <p class="redup" style="margin-top:-4px">Saldo semua akun. Jumlah debit harus sama dengan jumlah kredit.</p>
        ${n.baris.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Kode</th><th>Akun</th><th>Kelompok</th><th class="kanan">Debit</th><th class="kanan">Kredit</th><th></th></tr>
          ${n.baris.map((b) => `<tr><td class="mono">${esc(b.kode)}</td><td>${esc(b.nama)}</td><td>${esc(b.nama_kelompok)}</td>
            <td class="kanan">${b.debit ? rp(b.debit) : ''}</td><td class="kanan">${b.kredit ? rp(b.kredit) : ''}</td>
            <td class="kanan"><button class="tombol kecil" data-lihat-akun="${esc(b.kode)}">Lihat</button></td></tr>`).join('')}
          <tr><td colspan="3"><b>Jumlah</b></td><td class="kanan"><b>${rp(n.debit)}</b></td><td class="kanan"><b>${rp(n.kredit)}</b></td><td>${n.debit === n.kredit ? '<span class="lencana s-selesai">seimbang</span>' : '<span class="lencana s-retur">tidak seimbang</span>'}</td></tr>
        </table></div>` : '<p class="redup">Belum ada transaksi.</p>'}</div>`;
      for (const b of wadah.querySelectorAll('[data-lihat-akun]')) b.onclick = () => { st.tab = 'akun'; st.akun = b.dataset.lihatAkun; gambar(); };
    };

    const tabDaftar = () => {
      const ASAL = { kas: 'dari Kas & Bank', baku: 'bawaan', biaya: 'dari kategori Pengeluaran', tambahan: 'buatan sendiri' };
      wadah.innerHTML = `<div class="kartu"><div class="baris" style="justify-content:space-between"><h2 style="margin:0">Daftar akun</h2>${admin ? '<button class="tombol kecil utama" id="akun-baru">+ Akun baru</button>' : ''}</div>
        <p class="redup">Akun Kas & Bank dan akun beban mengikuti menu Kas & Bank dan kategori Pengeluaran. Akun buatan sendiri dipakai di jurnal manual, misalnya untuk aset tetap.</p>
        <div class="bungkus-tabel"><table>
          <tr><th>Kode</th><th>Nama akun</th><th>Kelompok</th><th>Saldo normal</th><th>Asal</th><th></th></tr>
          ${d.akun.map((a) => `<tr ${a.aktif ? '' : 'style="opacity:.55"'}><td class="mono">${esc(a.kode)}</td><td>${esc(a.nama)}${a.aktif ? '' : ' <span class="redup kecil-teks">(nonaktif)</span>'}</td><td>${esc(a.nama_kelompok)}</td><td>${esc(a.normal)}</td><td class="redup">${ASAL[a.asal]}</td>
            <td class="kanan">${admin && a.asal === 'tambahan' ? `<button class="tombol kecil" data-ubah-akun="${esc(a.kode)}">Ubah</button>` : ''}</td></tr>`).join('')}
        </table></div></div>`;
      const baru = document.getElementById('akun-baru');
      if (baru) baru.onclick = () => formAkun(null);
      for (const b of wadah.querySelectorAll('[data-ubah-akun]')) b.onclick = () => formAkun(d.akun.find((a) => a.kode === b.dataset.ubahAkun));
    };

    const gambar = () => {
      gambarTab();
      ({ jurnal: tabJurnal, akun: tabAkun, saldo: tabSaldo, daftar: tabDaftar })[st.tab]();
    };
    const muat = async () => { d = await api(`/buku-besar?${new URLSearchParams({ bulan: st.bulan, sumber: st.sumber, cari: st.cari })}`); gambar(); };

    // ---------- Jurnal manual ----------
    const formJurnal = () => {
      const pilihan = d.akun.filter((a) => a.aktif).map((a) => `<option value="${esc(a.kode)}">${esc(a.kode)} · ${esc(a.nama)}</option>`).join('');
      const baris = () => `<tr><td><select name="akun" aria-label="Akun"><option value="">— pilih akun —</option>${pilihan}</select></td>
        <td style="width:160px"><input name="debit" type="number" min="0" aria-label="Debit"></td><td style="width:160px"><input name="kredit" type="number" min="0" aria-label="Kredit"></td>
        <td style="width:44px"><button type="button" class="tombol kecil" data-buang aria-label="Hapus baris">×</button></td></tr>`;
      bukaDialog(`<form id="form-jurnal">
        <h2>Jurnal manual</h2>
        <p class="redup">Untuk penyesuaian yang tidak punya menu sendiri, misalnya stok awal gudang, pembelian aset, atau penyusutan. Jumlah debit harus sama dengan jumlah kredit.</p>
        <div class="baris"><label style="flex:0 0 190px">Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
          <label>Keterangan<input name="keterangan" required minlength="3" maxlength="200" placeholder="misalnya: Stok awal gudang per 1 Desember"></label></div>
        ${htmlSatuPerusahaan('perusahaan_id', 'Jurnal ini masuk buku perusahaan')}
        <div class="bungkus-tabel"><table><thead><tr><th>Akun</th><th>Debit (Rp)</th><th>Kredit (Rp)</th><th></th></tr></thead><tbody id="baris-jurnal">${baris()}${baris()}</tbody></table></div>
        <div class="baris" style="margin-top:10px;align-items:center"><button type="button" class="tombol kecil" id="tambah-baris">+ Baris</button><span id="jumlah-jurnal" class="redup"></span></div>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan jurnal</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-jurnal');
      const badan = document.getElementById('baris-jurnal');
      const kumpul = () => [...badan.children].map((tr) => ({ akun: tr.querySelector('[name=akun]').value, debit: Number(tr.querySelector('[name=debit]').value) || 0, kredit: Number(tr.querySelector('[name=kredit]').value) || 0 }));
      const hitung = () => {
        const b = kumpul();
        const debit = b.reduce((s, x) => s + x.debit, 0); const kredit = b.reduce((s, x) => s + x.kredit, 0);
        document.getElementById('jumlah-jurnal').innerHTML = `Debit <b>${rp(debit)}</b> · Kredit <b>${rp(kredit)}</b> · ${debit === kredit && debit ? '<span class="lencana s-selesai">seimbang</span>' : `<span class="lencana s-retur">selisih ${rp(Math.abs(debit - kredit))}</span>`}`;
      };
      badan.addEventListener('input', hitung);
      badan.addEventListener('click', (e) => { if (e.target.closest('[data-buang]') && badan.children.length > 2) { e.target.closest('tr').remove(); hitung(); } });
      document.getElementById('tambah-baris').onclick = () => badan.insertAdjacentHTML('beforeend', baris());
      document.getElementById('batal-dialog').onclick = tutupDialog;
      hitung();
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('button.utama');
        tombol.disabled = true;
        try {
          await api('/buku-besar/jurnal', { data: { tanggal: f.tanggal.value, keterangan: f.keterangan.value, baris: kumpul(), perusahaan_id: f.perusahaan_id ? f.perusahaan_id.value : '' } });
          tutupDialog();
          st.bulan = f.tanggal.value.slice(0, 7); st.sumber = ''; st.cari = ''; st.tab = 'jurnal';
          await muat();
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    const formAkun = (a) => {
      bukaDialog(`<form id="form-akun-buku">
        <h2>${a ? `Ubah akun ${esc(a.kode)}` : 'Akun baru'}</h2>
        <label>Kode (4 angka)<input name="kode" required pattern="[1-9][0-9]{3}" maxlength="4" value="${esc(a ? a.kode : '')}" ${a ? 'readonly' : 'autofocus'} placeholder="misalnya 1510"></label>
        <label>Nama akun<input name="nama" required minlength="2" maxlength="60" value="${esc(a ? a.nama : '')}" placeholder="misalnya: Kendaraan"></label>
        <label>Kelompok<select name="kelompok">${Object.entries(d.kelompok).map(([k, v]) => `<option value="${k}" ${a && a.kelompok === k ? 'selected' : ''}>${esc(v.nama)}</option>`).join('')}</select></label>
        ${a ? `<label><input type="checkbox" name="aktif" style="width:auto" ${a.aktif ? 'checked' : ''}> Masih dipakai (aktif)</label>` : ''}
        <p class="redup kecil-teks">Kebiasaan penomoran: 1xxx aset, 2xxx kewajiban, 3xxx modal, 4xxx pendapatan, 5xxx beban pokok, 6xxx beban usaha.</p>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-akun-buku');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const data = { kode: f.kode.value, nama: f.nama.value, kelompok: f.kelompok.value };
        if (a) data.aktif = f.aktif.checked;
        try { await api('/buku-besar/akun', { data }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); }
      };
    };

    const formTutup = () => {
      // Usulan: akhir bulan lalu.
      const kini = new Date();
      const akhirLalu = new Date(kini.getFullYear(), kini.getMonth(), 0);
      const usul = `${akhirLalu.getFullYear()}-${String(akhirLalu.getMonth() + 1).padStart(2, '0')}-${String(akhirLalu.getDate()).padStart(2, '0')}`;
      bukaDialog(`<form id="form-tutup">
        <h2>Tutup buku</h2>
        <p class="redup">Setelah ditutup, dokumen keuangan (Kas & Bank, Pengeluaran, Hutang & Piutang, Tagihan Pemasok, jurnal manual) bertanggal itu atau sebelumnya tidak bisa dibuat, dibatalkan, atau dihapus.</p>
        ${d.tutup.perusahaan.length > 1 && !d.lingkup ? `<label>Berlaku untuk<select name="perusahaan_id"><option value="">Semua perusahaan sekaligus</option>${d.tutup.perusahaan.map((p) => `<option value="${p.id}">Hanya ${esc(p.nama)}</option>`).join('')}</select></label>
        <p class="redup kecil-teks" style="margin-top:-6px">Tiap perusahaan boleh punya tanggal tutup buku sendiri. Yang berlaku adalah tanggal paling akhir antara tanggal "semua perusahaan" dan tanggal perusahaan itu.</p>` : ''}
        <label>Tutup buku sampai tanggal<input name="tanggal" type="date" value="${esc(d.tutupSampai || usul)}"></label>
        <div class="peringatan kuning"><div>Yang <b>tidak</b> ikut terkunci: data dari file marketplace (pesanan dan pencairan) serta gerak stok gudang. Kalau file pencairan untuk tanggal lama di-upload belakangan, angka periode itu masih bisa berubah.</div></div>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Tutup sampai tanggal ini</button>${d.tutupSampai ? '<button type="button" class="tombol merah" id="buka-buku">Buka kembali semua periode</button>' : (d.tutup.perusahaan.some((p) => p.sendiri) && !d.lingkup ? '<button type="button" class="tombol merah" id="buka-buku">Buka kembali (sesuai pilihan di atas)</button>' : '')}<button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-tutup');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const kirim = async (tanggal) => { try { await api('/buku-besar/tutup', { data: { tanggal, perusahaan_id: f.perusahaan_id ? f.perusahaan_id.value : '' } }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); } };
      f.onsubmit = (ev) => { ev.preventDefault(); if (f.tanggal.value) kirim(f.tanggal.value); };
      const buka = document.getElementById('buka-buku');
      if (buka) buka.onclick = async () => { if (await tanya('Buka kembali semua periode? Dokumen lama bisa diubah lagi.', { ya: 'Buka kembali' })) kirim(''); };
    };

    document.getElementById('tab-buku').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.tab = b.dataset.saring; gambar(); } });
    await muatBagi();
    await muat();
  },
};
