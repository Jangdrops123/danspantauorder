// Pembelian > Retur ke Pemasok.
HAL['retur-pemasok'] = {
  async muat(isi) {
    const admin = SAYA.peran === 'admin';
    const st = { status: '', cari: '' };
    let info = { status: {}, penyelesaian: {} };
    const WARNA = { draf: 's-dikirim', dikirim: 's-packing', selesai: 's-selesai', batal: 's-batal' };

    const tampilDaftar = async () => {
      isi.innerHTML = `
        ${kepala('Retur ke Pemasok', 'Barang cacat atau salah kirim yang dikembalikan ke pemasok, sampai pemasok menyelesaikannya: potong tagihan, ganti barang, atau uang kembali.')}
        <div class="baris" style="margin-bottom:12px">
          <input id="cari-rb" placeholder="Cari nomor, pemasok, atau alasan…" value="${esc(st.cari)}">
          <button class="tombol utama" id="rb-baru">+ Retur baru</button>
        </div>
        <div class="saring" id="saring-rb"></div>
        <div class="kartu" id="tabel-rb"></div>`;
      const tabel = document.getElementById('tabel-rb');
      const muat = async () => {
        info = await api(`/retur-beli?${new URLSearchParams(st)}`);
        document.getElementById('saring-rb').innerHTML = pilSaring([['', 'Semua'], ...Object.entries(info.status).map(([k, n]) => [k, n, info.hitung[k]])], st.status);
        const pg = potongLayar('retur-pemasok', info.baris, muat);
        tabel.innerHTML = info.baris.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Nomor</th><th>Tanggal</th><th>Pemasok</th><th>Alasan</th><th class="kanan">Jumlah (pcs)</th><th class="kanan">Nilai</th><th>Status</th><th></th></tr>
          ${pg.baris.map((r) => `<tr>
            <td><b class="mono">${esc(r.nomor || '(draf)')}</b></td><td>${tgl(r.tanggal, false)}</td><td>${esc(r.pemasok)}</td><td>${esc(r.alasan || '')}</td>
            <td class="kanan"><b>${r.total_pcs}</b></td><td class="kanan">${r.total_nilai ? rp(r.total_nilai) : '-'}</td>
            <td>${lencanaDok(r.status, r.nama_status, WARNA)}${r.nama_penyelesaian ? `<br><span class="redup kecil-teks">${esc(r.nama_penyelesaian)}${r.nilai_selesai ? ` ${rp(r.nilai_selesai)}` : ''}</span>` : ''}</td>
            <td class="kanan"><button class="tombol kecil ${r.status === 'draf' || r.status === 'dikirim' ? 'utama' : ''}" data-buka="${r.id}" data-status="${r.status}">${r.status === 'draf' ? 'Lanjutkan' : r.status === 'dikirim' ? 'Selesaikan' : 'Lihat'}</button></td>
          </tr>`).join('')}
        </table></div>${pg.html}` : '<p class="redup">Belum ada retur ke pemasok yang cocok.</p>';
        pg.pasang();
      };
      let tunda;
      document.getElementById('cari-rb').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
      document.getElementById('saring-rb').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });
      document.getElementById('rb-baru').onclick = () => tampilForm(null);
      tabel.addEventListener('click', async (e) => {
        const t = e.target;
        if (!t.dataset.buka) return;
        if (t.dataset.status === 'draf') tampilForm(await api(`/retur-beli/${t.dataset.buka}`)); else tampilSatu(t.dataset.buka);
      });
      await muat();
    };

    const tampilForm = async (dok) => {
      const [kode, pemasok, rijekSiap] = await Promise.all([api('/beli/barang'), api('/beli/pemasok'), api('/retur-beli/rijek-siap')]);
      isi.innerHTML = `
        ${kepala(dok ? 'Lanjutkan draf retur' : 'Retur ke pemasok baru', 'Stok baru berkurang saat barang benar-benar dikirim balik ke pemasok.')}
        <form id="form-rb">
          <div class="kartu">
            <div class="baris">
              <label>Pemasok<select name="pemasok_id" required><option value="">— pilih pemasok —</option>${pemasok.map((p) => `<option value="${p.id}" ${dok && dok.pemasok_id === p.id ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}</select></label>
              <label style="flex:0 0 200px">Tanggal<input name="tanggal" type="date" required value="${esc(dok ? dok.tanggal : hariIniTeks())}"></label>
            </div>
            <label>Alasan retur<input name="alasan" required minlength="3" maxlength="300" value="${esc(dok ? dok.alasan || '' : '')}" placeholder="misalnya: sol retak, ukuran salah kirim"></label>
          </div>
          <div class="kartu">
            <div class="kepala-kartu"><h2>Barang yang dikembalikan</h2>${rijekSiap.length ? `<button type="button" class="tombol kecil" id="ambil-rijek">Ambil dari Barang Rijek (${rijekSiap.length})</button>` : ''}</div>
            <p class="redup kecil-teks">Baris biasa mengurangi stok bagus saat dikirim. Baris dari Barang Rijek tidak mengurangi stok lagi, karena barangnya sudah keluar dari stok bagus.</p>
            <div id="isian-rb"></div>
          </div>
          <p class="galat" id="galat-rb" hidden></p>
          <div class="baris">
            <button class="tombol utama" data-aksi="kirim">Simpan & kirim ke pemasok (stok berkurang)</button>
            <button class="tombol" data-aksi="draf">Simpan sebagai draf</button>
            <button type="button" class="tombol" id="kembali-rb">Kembali</button>
            ${dok ? '<button type="button" class="tombol merah" id="buang-rb" style="margin-left:auto">Buang draf</button>' : ''}
          </div>
        </form>`;
      const isian = pasangIsianBarang(document.getElementById('isian-rb'), { harga: true, kode, labelHarga: 'Harga beli / pcs (Rp)', items: dok ? dok.items : [] });
      const galat = document.getElementById('galat-rb');
      const f = document.getElementById('form-rb');
      jagaForm(f);
      document.getElementById('kembali-rb').onclick = tampilDaftar;
      const ambil = document.getElementById('ambil-rijek');
      if (ambil) ambil.onclick = () => {
        const sudah = new Set(isian.kumpulkan().map((b) => b.rijek_id).filter(Boolean));
        const baru = rijekSiap.filter((r) => !sudah.has(r.rijek_id));
        if (!baru.length) { galat.textContent = 'Semua barang rijek yang siap diretur sudah ada di daftar.'; galat.hidden = false; return; }
        isian.tambah(baru);
      };
      const buang = document.getElementById('buang-rb');
      if (buang) buang.onclick = async () => {
        if (!await tanya('Buang draf retur ini?', { ya: 'Buang', bahaya: true })) return;
        try { await api(`/retur-beli/${dok.id}/batal`, { data: {} }); tampilDaftar(); } catch (err) { galat.textContent = err.message; galat.hidden = false; }
      };
      let sedang = false;
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (sedang) return;
        const aksi = ev.submitter ? ev.submitter.dataset.aksi : 'draf';
        galat.hidden = true;
        if (aksi === 'kirim' && !await tanya('Barang sudah benar-benar dikirim balik ke pemasok? Stok langsung berkurang dan dokumen tidak bisa diubah lagi.', { ya: 'Ya, sudah dikirim' })) return;
        sedang = true;
        try {
          const d = await api(dok ? `/retur-beli/${dok.id}` : '/retur-beli', { data: { pemasok_id: f.pemasok_id.value, tanggal: f.tanggal.value, alasan: f.alasan.value, items: isian.kumpulkan() } });
          dok = dok || { id: d.id };
          if (aksi === 'kirim') { await api(`/retur-beli/${d.id}/kirim`, { data: {} }); await tampilSatu(d.id); } else await tampilDaftar();
        } catch (err) { galat.textContent = err.message; galat.hidden = false; sedang = false; }
      });
    };

    const tampilSatu = async (id) => {
      const r = await api(`/retur-beli/${id}`);
      const tabelBarang = () => `<table>
        <tr><th>No</th><th>Kode barang</th><th class="kanan">Jumlah</th><th class="kanan">Harga beli</th><th class="kanan">Subtotal</th><th>Keterangan</th></tr>
        ${r.items.map((i, n) => `<tr><td>${n + 1}</td><td>${kodeBerfoto(i.kode)}</td><td class="kanan">${i.jumlah}</td><td class="kanan">${i.harga ? rp(i.harga) : '-'}</td>
          <td class="kanan">${i.harga ? rp(i.harga * i.jumlah) : '-'}</td><td>${i.rijek_id ? `dari Barang Rijek ${esc(i.nomor_rijek || '')}` : ''}</td></tr>`).join('')}
        <tr><th colspan="2">Total</th><th class="kanan">${r.total_pcs}</th><th></th><th class="kanan">${rp(r.total_nilai)}</th><th></th></tr>
      </table>`;
      const rincian = `<dl class="rinci">
        <dt>Nomor</dt><dd class="mono">${esc(r.nomor || '(draf)')}</dd>
        <dt>Tanggal</dt><dd>${tgl(r.tanggal, false)}</dd>
        <dt>Pemasok</dt><dd><b>${esc(r.pemasok.nama)}</b>${r.pemasok.alamat ? `<br>${esc(r.pemasok.alamat)}` : ''}</dd>
        <dt>Alasan</dt><dd>${esc(r.alasan || '-')}</dd>
        <dt>Dikirim</dt><dd>${r.dikirim_pada ? `${tgl(r.dikirim_pada)} oleh ${esc(r.dikirim_oleh || '-')}` : '-'}</dd>
      </dl>`;
      isi.innerHTML = `
        ${kepala(`Retur ke Pemasok ${r.nomor || ''}`, '')}
        <div class="kartu"><div class="kepala-kartu"><h2>Rincian</h2>${lencanaDok(r.status, r.nama_status, WARNA)}</div>${rincian}
          ${r.status === 'selesai' ? `<dl class="rinci"><dt>Penyelesaian</dt><dd><b>${esc(r.nama_penyelesaian)}</b>${r.nilai_selesai ? ` ${rp(r.nilai_selesai)}` : ''}${r.nomor_tagihan ? ` · tagihan <span class="mono">${esc(r.nomor_tagihan)}</span>` : ''}
            <br><span class="redup kecil-teks">${tgl(r.selesai_pada)} oleh ${esc(r.selesai_oleh || '-')}${r.catatan_selesai ? ` · ${esc(r.catatan_selesai)}` : ''}</span></dd></dl>` : ''}</div>
        <div class="kartu"><h2>Barang</h2><div class="bungkus-tabel">${tabelBarang()}</div></div>
        <p class="galat" id="galat-rb" hidden></p>
        <div class="baris">
          <button class="tombol" id="kembali-rb">Kembali ke daftar</button>
          <button class="tombol" id="cetak-rb">Cetak surat retur</button>
          ${r.status === 'dikirim' ? '<button class="tombol hijau" id="selesai-rb">Catat penyelesaian dari pemasok</button>' : ''}
          ${admin && r.status !== 'batal' && r.status !== 'draf' ? '<button class="tombol merah" id="batal-rb" style="margin-left:auto">Batalkan retur</button>' : ''}
        </div>`;
      const galat = document.getElementById('galat-rb');
      document.getElementById('kembali-rb').onclick = tampilDaftar;
      document.getElementById('cetak-rb').onclick = () => cetakDokumenMilik(r.perusahaan_id, `Surat Retur ke Pemasok ${r.nomor || ''}`, `${rincian}${tabelBarang()}<div class="ttd"><div>Dikirim oleh</div><div>Kurir / pengantar</div><div>Diterima pemasok</div></div>`);
      pasangAksi('batal-rb', galat, async () => {
        if (!await tanya('Batalkan retur ini? Stok dikembalikan, dan potongan tagihannya (kalau ada) ikut dihapus.', { ya: 'Batalkan', bahaya: true })) return;
        await api(`/retur-beli/${r.id}/batal`, { data: {} });
        await tampilSatu(r.id);
      });
      const selesai = document.getElementById('selesai-rb');
      if (selesai) selesai.onclick = async () => {
        const [tagihan, akunKas] = await Promise.all([api(`/retur-beli/tagihan-terbuka/${r.pemasok_id}`), api('/kas/pilihan')]);
        bukaDialog(`<form id="form-selesai">
          <h2>Penyelesaian dari pemasok</h2>
          <p class="redup">${esc(r.nomor)} · ${esc(r.pemasok.nama)} · nilai barang ${rp(r.total_nilai)}</p>
          <label>Cara penyelesaian<select name="penyelesaian">${Object.entries(info.penyelesaian).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>
          <label id="baris-tagihan">Tagihan yang dipotong<select name="tagihan_id"><option value="">— pilih tagihan —</option>${tagihan.map((t) => `<option value="${t.id}">${esc(t.nomor)}${t.no_faktur ? ` (${esc(t.no_faktur)})` : ''} · sisa ${rp(t.sisa)}</option>`).join('')}</select></label>
          <label id="baris-nilai">Nilai (Rp)<input name="nilai" type="number" min="1" value="${r.total_nilai || ''}"></label>
          <label id="baris-akun">Uang masuk ke akun<select name="akun_id">${akunKas.map((a) => `<option value="${a.id}">${esc(a.nama)}${ketSaldo(a)}</option>`).join('')}<option value="">— tidak dicatat di Kas & Bank —</option></select></label>
          <p class="redup kecil-teks" id="ket-selesai" style="margin-top:-6px"></p>
          <label>Catatan (opsional)<input name="catatan" maxlength="300"></label>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Simpan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
        </form>`);
        const f = document.getElementById('form-selesai');
        const KET = {
          potong_tagihan: tagihan.length ? 'Sisa tagihan yang dipilih langsung berkurang sebesar nilai ini.' : 'Pemasok ini tidak punya tagihan yang belum lunas. Pilih cara lain, atau catat tagihannya dulu.',
          ganti_barang: 'Barang penggantinya dicatat seperti biasa lewat menu Barang Masuk saat datang.',
          uang_kembali: 'Saldo akun yang dipilih bertambah sebesar nilai ini.',
        };
        const atur = () => {
          document.getElementById('baris-tagihan').hidden = f.penyelesaian.value !== 'potong_tagihan';
          document.getElementById('baris-nilai').hidden = f.penyelesaian.value === 'ganti_barang';
          document.getElementById('baris-akun').hidden = f.penyelesaian.value !== 'uang_kembali';
          document.getElementById('ket-selesai').textContent = KET[f.penyelesaian.value];
        };
        f.penyelesaian.onchange = atur;
        atur();
        document.getElementById('batal-dialog').onclick = tutupDialog;
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          const tombol = f.querySelector('button');
          tombol.disabled = true;
          try {
            await api(`/retur-beli/${r.id}/selesai`, { data: { penyelesaian: f.penyelesaian.value, tagihan_id: f.tagihan_id.value, nilai: f.nilai.value, akun_id: f.akun_id.value, catatan: f.catatan.value } });
            tutupDialog();
            await tampilSatu(r.id);
          } catch (err) { galatDiDialog(err); tombol.disabled = false; }
        };
      };
    };

    await tampilDaftar();
  },
};
