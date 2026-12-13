// Keuangan > Hutang & Piutang: gambaran semua kewajiban dan tagihan usaha, plus pencatatan hutang / piutang lain.
HAL['hutang-piutang'] = {
  async muat(isi, param) {
    const admin = SAYA.peran === 'admin';
    const st = { jenis: '', status: 'terbuka', cari: '' };
    let d = { baris: [], jenis: {}, kategori: { hutang: {}, piutang: {} }, ikhtisar: null };

    isi.innerHTML = `
      ${kepala('Hutang & Piutang', 'Hutang = uang yang harus dibayar usaha. Piutang = uang yang akan diterima usaha. Tagihan pemasok, biaya belum dibayar, dan uang marketplace yang belum cair ikut dihitung otomatis.')}
      <div id="ikhtisar-hp"></div>
      <div class="baris" style="margin:4px 0 12px">
        <button class="tombol utama" id="hutang-baru">+ Catat hutang</button>
        <button class="tombol utama" id="piutang-baru">+ Catat piutang</button>
        ${tombolImpor('hutang-piutang')}
        <input id="cari-hp" placeholder="Cari nomor, nama, atau keterangan…">
      </div>
      <div class="saring" id="saring-hp"></div>
      <div class="kartu" id="tabel-hp"></div>`;
    const tabel = document.getElementById('tabel-hp');
    const kartu = (n, label, kelas = '') => `<div class="angka ${kelas}"><b>${n}</b><span>${label}</span></div>`;

    const gambar = () => {
      const i = d.ikhtisar || {};
      i.hutang = i.hutang || { total: 0, lewat: 0, umur: [], kelompok: [] };
      i.piutang = i.piutang || { total: 0, lewat: 0, umur: [], marketplace: null, lain: { nama: 'Piutang lain', dokumen: 0, jumlah: 0 } };
      i.perhatian = i.perhatian || [];
      const mp = i.piutang.marketplace || { pesanan: 0, nilai: 0, baris: [] };
      i.piutang.marketplace = mp;
      document.getElementById('ikhtisar-hp').innerHTML = `
        <div class="kisi">
          ${kartu(rp(i.hutang.total), 'Total hutang', i.hutang.total ? 'angka-merah' : '')}
          ${kartu(rp(i.hutang.lewat), 'Hutang lewat jatuh tempo', i.hutang.lewat ? 'angka-merah' : '')}
          ${kartu(rp(i.piutang.total), 'Total piutang', i.piutang.total ? 'angka-hijau' : '')}
          ${kartu(rp(i.piutang.lewat), 'Piutang lewat jatuh tempo', i.piutang.lewat ? 'angka-kuning' : '')}
        </div>
                  ${(i.perhatian || []).length ? `<div class="kartu"><h2>Perlu diperhatikan</h2>
          <p class="redup" style="margin-top:-4px">Sudah lewat jatuh tempo, atau jatuh tempo dalam 7 hari ke depan.</p>
          <div class="bungkus-tabel"><table>
            <tr><th>Jatuh tempo</th><th>Jenis</th><th>Nomor</th><th>Pihak</th><th class="kanan">Sisa</th><th></th></tr>
            ${i.perhatian.map((x) => `<tr><td>${tgl(x.jatuh_tempo, false)}${x.terlambat ? `<br><span class="lencana s-retur">lewat ${x.terlambat} hari</span>` : ''}</td>
              <td><b>${x.jenis === 'hutang' ? 'Hutang' : 'Piutang'}</b><br><span class="redup kecil-teks">${esc(x.asal)}</span></td>
              <td class="mono">${esc(x.nomor)}</td><td>${esc(x.pihak || '-')}</td><td class="kanan"><b>${rp(x.sisa)}</b></td>
              <td class="kanan"><a class="tombol kecil" href="${esc(x.tautan)}">Buka</a></td></tr>`).join('')}
          </table></div></div>` : ''}
        <div class="kartu"><h2>Hutang</h2>
          <div class="bungkus-tabel"><table>
            <tr><th>Asal</th><th class="kanan">Dokumen</th><th class="kanan">Sisa hutang</th><th class="kanan">Lewat jatuh tempo</th><th></th></tr>
            ${i.hutang.kelompok.map((k) => `<tr><td>${esc(k.nama)}</td><td class="kanan">${k.dokumen}</td><td class="kanan"><b>${rp(k.jumlah)}</b></td><td class="kanan ${k.lewat ? 'galat' : ''}">${k.lewat ? rp(k.lewat) : '-'}</td>
              <td class="kanan">${k.tautan && boleh(k.tautan.replace('#/', '').split('?')[0]) ? `<a class="tombol kecil" href="${esc(k.tautan)}">Buka menunya</a>` : (k.tautan ? '' : '<span class="redup kecil-teks">daftar di bawah</span>')}</td></tr>`).join('')}
          </table></div>
          <p class="redup kecil-teks" style="margin:10px 0 6px">Umur hutang:</p>${htmlUmur(i.hutang.umur)}
        </div>
        <div class="kartu"><h2>Piutang</h2>
          <div class="bungkus-tabel"><table>
            <tr><th>Asal</th><th class="kanan">Jumlah</th><th class="kanan">Nilai</th><th></th></tr>
            <tr><td>Marketplace: pesanan terkirim, belum cair</td><td class="kanan">${mp.pesanan} pesanan</td><td class="kanan"><b>${rp(mp.nilai)}</b></td>
              <td class="kanan">${boleh('pesanan') ? '<a class="tombol kecil" href="#/pesanan?status=dikirim">Lihat pesanannya</a>' : ''}</td></tr>
            ${(mp.baris || []).map((b) => `<tr><td style="padding-left:28px">${lencanaMp(b && b.marketplace, (b && b.toko) || 'tanpa toko')}${b.tertua ? ` <span class="redup kecil-teks">tertua dikirim ${tgl(b.tertua, false)}</span>` : ''}</td>
              <td class="kanan">${b.pesanan} pesanan</td><td class="kanan">${rp(b.nilai)}</td><td></td></tr>`).join('')}
            <tr><td>${esc(i.piutang.lain.nama)}</td><td class="kanan">${i.piutang.lain.dokumen} catatan</td><td class="kanan"><b>${rp(i.piutang.lain.jumlah)}</b></td><td class="kanan"><span class="redup kecil-teks">daftar di bawah</span></td></tr>
          </table></div>
          <p class="redup kecil-teks" style="margin:10px 0 6px">Piutang marketplace dihitung dari nilai jual; uang yang cair nanti lebih kecil karena potongan marketplace. Umur piutang lain:</p>${htmlUmur(i.piutang.umur)}
        </div>`;
      document.getElementById('saring-hp').innerHTML = `${pilSaring([['', 'Hutang & piutang'], ['hutang', 'Hutang saja'], ['piutang', 'Piutang saja']], st.jenis)}
        <span style="flex:0 0 12px"></span>${pilSaring([['terbuka', 'Belum lunas'], ['lunas', 'Lunas'], ['batal', 'Dibatalkan'], ['semua', 'Semua']], st.status).replace(/data-saring=/g, 'data-status=')}`;
      tabel.innerHTML = `<h2>Hutang & piutang yang dicatat di sini</h2>${d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Jenis</th><th>Pihak</th><th>Tanggal</th><th>Jatuh tempo</th><th class="kanan">Jumlah</th><th class="kanan">Sisa</th><th>Status</th><th></th></tr>
        ${d.baris.map((h) => `<tr ${h.batal ? 'style="opacity:.55"' : ''}>
          <td><b class="mono">${esc(h.nomor)}</b></td>
          <td><b>${h.jenis === 'hutang' ? 'Hutang' : 'Piutang'}</b><br><span class="redup kecil-teks">${esc(h.nama_kategori)}</span></td>
          <td>${esc(h.pihak)}${h.keterangan ? `<br><span class="redup kecil-teks">${esc(h.keterangan)}</span>` : ''}${semuaPerusahaanDibuka() ? ketUntuk(h.perusahaan) : ''}</td>
          <td>${tgl(h.tanggal, false)}</td>
          <td>${h.jatuh_tempo ? tgl(h.jatuh_tempo, false) : '<span class="redup">tanpa tempo</span>'}${h.terlambat ? `<br><span class="lencana s-retur">lewat ${h.terlambat} hari</span>` : ''}</td>
          <td class="kanan">${rp(h.jumlah)}</td><td class="kanan"><b>${h.sisa && !h.batal ? rp(h.sisa) : '-'}</b></td>
          <td>${lencanaDok(h.status, h.nama_status, WARNA_LUNAS)}</td>
          <td class="kanan"><button class="tombol kecil ${h.sisa && !h.batal ? 'utama' : ''}" data-buka="${h.id}">${h.sisa && !h.batal ? (h.jenis === 'hutang' ? 'Bayar / lihat' : 'Terima / lihat') : 'Lihat'}</button></td>
        </tr>`).join('')}
      </table></div>` : '<p class="redup">Belum ada catatan pada pilihan ini. Pinjaman bank, pinjaman dari pemilik, penjualan tempo, dan kasbon karyawan dicatat lewat tombol di atas.</p>'}`;
    };
    const muat = async () => { d = await api(`/hutang-piutang?${new URLSearchParams({ ...st, status: st.status === 'semua' ? '' : st.status })}`); gambar(); };

    // ---------- Catat hutang / piutang baru ----------
    const formBaru = async (jenis) => {
      const akunKas = await api('/kas/pilihan');
      const hutang = jenis === 'hutang';
      bukaDialog(`<form id="form-hp">
        <h2>${hutang ? 'Catat hutang' : 'Catat piutang'}</h2>
        <p class="redup">${hutang ? 'Untuk pinjaman bank, pinjaman dari pemilik, atau hutang lain. Hutang ke pemasok dicatat di menu Tagihan Pemasok, biaya yang belum dibayar di menu Pengeluaran.' : 'Untuk penjualan yang dibayar belakangan, kasbon karyawan, atau pinjaman ke pihak lain. Uang marketplace yang belum cair sudah dihitung otomatis.'}</p>
        ${htmlSatuPerusahaan('perusahaan_id', 'Dicatat atas perusahaan')}
        <label>Kategori<select name="kategori">${Object.entries(d.kategori[jenis]).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
        <label>${hutang ? 'Berhutang kepada' : 'Yang berhutang'}<input name="pihak" required minlength="2" maxlength="80" placeholder="${hutang ? 'misalnya: Bank BRI, Pak Wildan' : 'misalnya: Toko Maju, Ujang'}" autofocus></label>
        <div class="baris"><label>Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
          <label>Jumlah (Rp)<input name="jumlah" type="number" min="1" required></label></div>
        <label>Jatuh tempo (opsional)<input name="jatuh_tempo" type="date"></label>
        <label>${hutang ? 'Uang pinjaman masuk ke akun' : 'Uang dikeluarkan dari akun'}<select name="akun_id"><option value="">— tidak ada uang yang berpindah —</option>${akunKas.map((a) => `<option value="${a.id}">${esc(a.nama)}${ketSaldo(a)}</option>`).join('')}</select></label>
        <p class="redup kecil-teks" style="margin-top:-6px">${hutang ? 'Pilih akunnya kalau uang pinjaman baru diterima sekarang. Biarkan kosong untuk hutang lama yang uangnya sudah dipakai sebelum aplikasi ini dipakai.' : 'Pilih akunnya untuk kasbon atau pinjaman yang uangnya diberikan sekarang. Biarkan kosong untuk penjualan tempo (tidak ada uang keluar).'}</p>
        <label>Keterangan (opsional)<input name="keterangan" maxlength="200"></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-hp');
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('button');
        tombol.disabled = true; // cegah tercatat dua kali
        try {
          await api('/hutang-piutang', { data: { jenis, kategori: f.kategori.value, pihak: f.pihak.value, tanggal: f.tanggal.value, jumlah: f.jumlah.value, jatuh_tempo: f.jatuh_tempo.value, akun_id: f.akun_id.value, keterangan: f.keterangan.value, perusahaan_id: f.perusahaan_id ? f.perusahaan_id.value : '' } });
          tutupDialog();
          st.status = 'terbuka';
          await muat();
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    // ---------- Satu catatan: rincian dan pelunasan ----------
    const bukaSatu = async (id, pesan = '') => {
      const [h, akunKas] = await Promise.all([api(`/hutang-piutang/${id}`), api('/kas/pilihan')]);
      const hutang = h.jenis === 'hutang';
      const segarkan = (galat = '') => bukaSatu(h.id, galat);
      bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">${hutang ? 'Hutang' : 'Piutang'} ${esc(h.nomor)}</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
        <dl class="rinci">
          <dt>Kategori</dt><dd><b>${esc(h.nama_kategori)}</b></dd>
          <dt>${hutang ? 'Berhutang kepada' : 'Yang berhutang'}</dt><dd><b>${esc(h.pihak)}</b></dd>
          <dt>Tanggal / jatuh tempo</dt><dd>${tgl(h.tanggal, false)} / ${h.jatuh_tempo ? tgl(h.jatuh_tempo, false) : 'tanpa tempo'}${h.terlambat ? ` <span class="lencana s-retur">lewat ${h.terlambat} hari</span>` : ''}</dd>
          <dt>Jumlah</dt><dd>${rp(h.jumlah)}${h.akun_awal ? ` <span class="redup kecil-teks">${hutang ? 'diterima di' : 'dikeluarkan dari'} ${esc(h.akun_awal)}</span>` : ''}</dd>
          <dt>${hutang ? 'Sudah dibayar' : 'Sudah diterima'}</dt><dd>${rp(h.dibayar)}</dd>
          <dt>Sisa</dt><dd><b class="${h.sisa && !h.batal ? 'galat' : ''}">${rp(h.batal ? 0 : h.sisa)}</b> ${lencanaDok(h.status, h.nama_status, WARNA_LUNAS)}</dd>
          ${h.keterangan ? `<dt>Keterangan</dt><dd>${esc(h.keterangan)}</dd>` : ''}
          <dt>Dicatat oleh</dt><dd>${esc(h.dibuat_oleh || '-')} · ${tgl(h.dibuat)}</dd>
        </dl>
        <h2>${hutang ? 'Pembayaran / cicilan' : 'Penerimaan / cicilan'}</h2>
        ${htmlPembayaran(h.pembayaran, { admin, arah: hutang ? 'dari' : 'ke', kosong: hutang ? 'Belum ada pembayaran.' : 'Belum ada yang diterima.' })}
        ${!h.batal && h.sisa > 0 ? htmlFormBayar(h.sisa, akunKas, hutang ? { bunga: true } : { labelTanggal: 'Tanggal diterima', labelAkun: 'Diterima di akun', tombol: 'Catat penerimaan' }) : ''}
        <p class="galat" id="galat-dialog" ${pesan ? '' : 'hidden'}>${esc(pesan)}</p>
        ${admin && !h.batal ? '<p style="margin:14px 0 0"><button class="tombol merah kecil" id="batal-hp">Batalkan catatan ini</button></p>' : ''}`);
      document.getElementById('batal-dialog').onclick = () => { tutupDialog(); muat(); };
      pasangPembayaran({ urlBayar: `/hutang-piutang/${h.id}/bayar`, urlHapus: (b) => `/hutang-piutang/bayar/${b}/hapus`, tanyaHapus: 'Hapus catatan ini? Saldo akun dan sisanya kembali seperti sebelumnya. Bunga yang dicatat bersamanya ikut dibatalkan.', segarkan });
      const batal = document.getElementById('batal-hp');
      if (batal) batal.onclick = async () => {
        if (!await tanya('Batalkan catatan ini? Semua pembayaran dan mutasi Kas & Bank yang terkait ikut dihapus.', { ya: 'Batalkan', bahaya: true })) return;
        try { await api(`/hutang-piutang/${h.id}/batal`, { data: {} }); tutupDialog(); await muat(); } catch (err) { await segarkan(err.message); }
      };
    };

    document.getElementById('hutang-baru').onclick = () => formBaru('hutang');
    document.getElementById('piutang-baru').onclick = () => formBaru('piutang');
    document.getElementById('saring-hp').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.saring !== undefined) st.jenis = b.dataset.saring; else if (b.dataset.status !== undefined) st.status = b.dataset.status; else return;
      muat();
    });
    let tunda;
    document.getElementById('cari-hp').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
    tabel.addEventListener('click', (e) => { if (e.target.dataset.buka) bukaSatu(e.target.dataset.buka); });

    await muatBagi();
    await muat();
    const buka = parseInt(param.get('buka'), 10);
    if (buka) { history.replaceState(null, '', '#/hutang-piutang'); try { await bukaSatu(buka); } catch (err) { beritahu(err.message); } }
  },
};
