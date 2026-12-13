// Gudang > Barang Masuk: dokumen penerimaan barang (draf -> posting -> stok bertambah).
HAL['barang-masuk'] = {
  async muat(isi, param) {
    const admin = SAYA.peran === 'admin';
    const st = { status: '', cari: '', dari: '', sampai: '' };
    let info = { sumber: {}, baris: [], bolehHarga: false };
    let daftarBarang = null;
    const LENCANA = { draf: ['s-dikirim', 'Draf'], selesai: ['s-selesai', 'Sudah diposting'], batal: ['s-batal', 'Dibatalkan'] };
    const lencana = (s) => `<span class="lencana ${LENCANA[s] ? LENCANA[s][0] : ''}">${esc(LENCANA[s] ? LENCANA[s][1] : s)}</span>`;

    // ---------- Daftar dokumen ----------
    const tampilDaftar = async () => {
      isi.innerHTML = `
        ${kepala('Barang Masuk', 'Catat setiap kedatangan barang dalam satu dokumen. Stok baru bertambah setelah dokumen diposting.')}
        <div class="baris" style="margin-bottom:12px">
          <input id="cari-terima" placeholder="Cari nomor, pemasok, surat jalan, atau kode barang…" value="${esc(st.cari)}">
          <button class="tombol utama" id="terima-baru">+ Barang masuk baru</button>
        </div>
        <div id="tgl-terima"></div>
        <div class="saring" id="saring-terima"></div>
        <div class="kartu" id="tabel-terima"></div>`;
      const tabel = document.getElementById('tabel-terima');
      const muat = async () => {
        info = await api(`/terima?${new URLSearchParams(st)}`);
        document.getElementById('saring-terima').innerHTML = pilSaring([['', 'Semua'], ['draf', 'Draf'], ['selesai', 'Sudah diposting'], ['batal', 'Dibatalkan']], st.status);
        const pg = potongLayar('barang-masuk', info.baris, muat);
        tabel.innerHTML = info.baris.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Nomor</th><th>Tanggal</th><th>Asal</th><th>Pemasok / surat jalan</th><th class="kanan">Jenis</th><th class="kanan">Jumlah (pcs)</th>${info.bolehHarga ? '<th class="kanan">Nilai</th>' : ''}<th>Status</th><th></th></tr>
          ${pg.baris.map((t) => `<tr>
            <td><b class="mono">${esc(t.nomor || '(draf)')}</b></td><td>${tgl(t.tanggal, false)}</td><td>${esc(t.nama_sumber)}</td>
            <td>${esc(t.pemasok || '-')}${t.referensi || t.nomor_po ? `<br><span class="redup kecil-teks mono">${esc([t.nomor_po, t.referensi].filter(Boolean).join(' · '))}</span>` : ''}</td>
            <td class="kanan">${t.jenis}</td><td class="kanan"><b>${t.total_pcs}</b></td>
            ${info.bolehHarga ? `<td class="kanan">${t.total_nilai ? rp(t.total_nilai) : '-'}</td>` : ''}
            <td>${lencana(t.status)}</td>
            <td class="kanan"><button class="tombol kecil ${t.status === 'draf' ? 'utama' : ''}" data-buka="${t.id}">${t.status === 'draf' ? 'Lanjutkan' : 'Lihat'}</button></td>
          </tr>`).join('')}
        </table></div>${pg.html}` : '<p class="redup">Belum ada dokumen barang masuk yang cocok.</p>';
        pg.pasang();
      };
      let tunda;
      document.getElementById('cari-terima').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
      document.getElementById('saring-terima').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });
      pasangSaringTanggal(document.getElementById('tgl-terima'), st, muat);
      document.getElementById('terima-baru').onclick = () => tampilForm(null);
      tabel.addEventListener('click', async (e) => {
        const id = e.target.dataset.buka;
        if (!id) return;
        const d = await api(`/terima/${id}`);
        if (d.status === 'draf') tampilForm(d); else tampilDokumen(d);
      });
      await muat();
    };

    // ---------- Formulir draf ----------
    // `idPoAwal` = PO yang langsung dipilih (datang dari tombol "Catat barang datang" di halaman PO).
    const tampilForm = async (dok, idPoAwal = 0) => {
      if (!daftarBarang) daftarBarang = await api('/terima/barang');
      const poTerbuka = await api('/terima/po-terbuka');
      // Draf yang PO-nya sudah tidak terbuka tetap menampilkan PO itu supaya tidak terlepas diam-diam.
      if (dok && dok.po_id && !poTerbuka.some((p) => p.id === dok.po_id)) poTerbuka.unshift({ id: dok.po_id, nomor: dok.nomor_po, pemasok: dok.pemasok || '', items: [] });
      const harga = info.bolehHarga;
      // Satu tabel: data PO (dipesan, sudah datang, sisa) diisi hitung() menurut PO terpilih, isian datang sekarang dan harga.
      const barisHtml = (it = {}) => `<tr>
        <td><input name="kode" value="${esc(it.kode || '')}" placeholder="Kode barang" maxlength="80" aria-label="Kode barang"></td>
        <td class="kanan kol-po" data-po="dipesan"></td><td class="kanan kol-po" data-po="diterima"></td><td class="kanan kol-po" data-po="sisa"></td>
        <td style="width:120px"><input name="jumlah" type="number" min="1" value="${esc(it.jumlah || '')}" aria-label="Datang sekarang"></td>
        ${harga ? `<td style="width:160px"><input name="harga" type="number" min="1" value="${esc(it.harga || '')}" placeholder="kosong = tetap" aria-label="Harga beli per pcs"><small class="redup harga-po"></small></td><td class="kanan" data-subtotal></td>` : ''}
        <td class="kol-po"><span class="tanda-po"></span></td>
        <td style="width:44px"><button type="button" class="tombol kecil" data-buang title="Hapus baris" aria-label="Hapus baris">×</button></td></tr>`;
      isi.innerHTML = `
        ${kepala(dok ? 'Lanjutkan draf barang masuk' : 'Barang masuk baru', 'Simpan sebagai draf dulu kalau belum yakin. Stok baru bertambah saat diposting.')}
        <form id="form-terima">
          <div class="kartu">
            ${poTerbuka.length ? `<label>Untuk PO (opsional)<select name="po_id"><option value="">— bukan dari PO —</option>${poTerbuka.map((p) => `<option value="${p.id}" ${dok && dok.po_id === p.id ? 'selected' : ''}>${esc(p.nomor)} · ${esc(p.pemasok)}${p.induk_nomor ? ` · susulan dari ${esc(p.induk_nomor)}` : ''}</option>`).join('')}</select></label>
            <p class="redup kecil-teks" style="margin-top:-6px">Memilih PO mengisi pemasok, sisa barang yang belum datang, dan harga belinya. Kalau harga saat barang datang berbeda dari PO, ubah di sini; perubahannya ditampilkan dulu untuk disetujui sebelum diposting.</p>` : ''}
            <div class="baris">
              <label>Tanggal datang<input name="tanggal" type="date" required value="${esc(dok ? dok.tanggal : hariIniTeks())}"></label>
              <label>Asal barang<select name="sumber">${Object.entries(info.sumber).map(([k, n]) => `<option value="${k}" ${dok && dok.sumber === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
              <label>Pemasok / pengirim (opsional)<input name="pemasok" maxlength="80" value="${esc(dok ? dok.pemasok || '' : '')}"></label>
              <label>No. surat jalan / nota (opsional)<input name="referensi" maxlength="60" value="${esc(dok ? dok.referensi || '' : '')}"></label>
            </div>
            <label>Catatan (opsional)<input name="catatan" maxlength="300" value="${esc(dok ? dok.catatan || '' : '')}"></label>
          </div>
          <div class="kartu">
            <div class="kepala-kartu"><h2>Daftar barang</h2>
              <div><button type="button" class="tombol kecil" id="mulai-scan-po" hidden>Scan barang</button>
                <button type="button" class="tombol kecil" id="tambah-baris">+ Baris</button>
                <button type="button" class="tombol kecil" id="isi-file">Isi dari file</button><input type="file" id="file-terima" accept=".xlsx,.xls,.csv" hidden></div></div>
            <div id="panel-scan-po" hidden style="margin-bottom:10px">
              <input id="input-scan-po" class="scan-po" placeholder="Scan barcode / kode barang di sini…" autocomplete="off" aria-label="Scan barang">
              <p class="redup kecil-teks" style="margin:6px 0 0">Tiap scan menambah 1 di baris barangnya. Barang yang tidak ada di PO masuk sebagai baris baru bertanda Di Luar PO.</p>
              <div id="pesan-scan-po" style="margin-top:8px"></div>
            </div>
            <p class="redup kecil-teks">Kode yang belum ada di daftar stok otomatis menjadi barang baru.${harga ? ' HPP barang dihitung ulang sebagai rata-rata stok lama dan barang yang baru datang; pesanan yang sudah dikirim tetap memakai HPP lama.' : ''}</p>
            <div class="kasir-cari" style="margin-bottom:10px"><input id="cari-terima" placeholder="Cari barang: SKU / Kode Item / barcode, lalu Enter" aria-label="Cari barang"></div>
            <p class="redup kecil-teks" style="margin:-4px 0 8px">Enter cari / pilih · ↑/↓ pilih baris · ketik angka untuk mengubah jumlah · ${harga ? 'F4 ubah harga · ' : ''}Delete hapus baris · F2 pemasok · F8 simpan · Tab ke Jumlah${harga ? ' / Harga' : ''}, Enter kembali ke pencarian</p>
            <div class="bungkus-tabel"><table id="tabel-terima" class="tanpa-po">
              <thead><tr><th>Kode barang</th><th class="kanan kol-po">Dipesan</th><th class="kanan kol-po">Sudah datang</th><th class="kanan kol-po">Sisa</th><th>Datang sekarang (pcs)</th>${harga ? '<th>Harga beli / pcs (Rp)</th><th class="kanan">Subtotal</th>' : ''}<th class="kol-po">Tanda</th><th></th></tr></thead>
              <tbody id="baris-terima">${(dok ? dok.items : [{}, {}, {}]).map(barisHtml).join('')}</tbody>
            </table></div>
            <p id="jumlah-terima" class="redup" style="margin:10px 0 0"></p>
          </div>
          <p class="galat" id="galat-terima" hidden></p>
          <div class="baris">
            <button class="tombol utama" data-aksi="posting">Simpan & posting (stok bertambah)</button>
            <button class="tombol" data-aksi="draf">Simpan sebagai draf</button>
            <button type="button" class="tombol" id="kembali-terima">Kembali</button>
            ${dok ? '<button type="button" class="tombol merah" id="buang-draf" style="margin-left:auto">Buang draf</button>' : ''}
          </div>
        </form>`;
      const badan = document.getElementById('baris-terima');
      const galat = document.getElementById('galat-terima');
      const poDipilih = () => { const fp = document.getElementById('form-terima'); return fp && fp.po_id ? poTerbuka.find((x) => String(x.id) === fp.po_id.value) || null : null; };
      const itemPo = (p, kode) => (p ? p.items.find((i) => rapiKode(i.kode) === rapiKode(kode)) : null);
      // Baris barang PO yang datang sekarang-nya kosong / 0 = belum datang, tidak ikut disimpan.
      const kumpulkan = () => [...badan.querySelectorAll('tr')].map((tr) => ({
        kode: tr.querySelector('[name=kode]').value.trim(), jumlah: Number(tr.querySelector('[name=jumlah]').value),
        harga: harga ? tr.querySelector('[name=harga]').value : '',
      })).filter((b) => b.kode && !(b.jumlah <= 0 && itemPo(poDipilih(), b.kode)));
      const hitung = () => {
        const p = poDipilih();
        document.getElementById('tabel-terima').classList.toggle('tanpa-po', !p);
        for (const tr of badan.querySelectorAll('tr')) {
          const kode = tr.querySelector('[name=kode]').value;
          const jumlah = Number(tr.querySelector('[name=jumlah]').value) || 0;
          const i = itemPo(p, kode);
          const sel = (nama, nilai) => { tr.querySelector(`[data-po=${nama}]`).textContent = nilai; };
          sel('dipesan', i ? i.dipesan : '-'); sel('diterima', i ? i.diterima : '-'); sel('sisa', i ? i.jumlah : '-');
          tr.querySelector('.tanda-po').innerHTML = kode.trim() ? lencanaPo(tandaPo(p, kode, jumlah)) : '';
          if (harga) {
            const h = Number(tr.querySelector('[name=harga]').value) || 0;
            tr.querySelector('[data-subtotal]').textContent = jumlah && h ? rp(jumlah * h) : '-';
            tr.querySelector('.harga-po').textContent = i && i.harga && h && h !== Number(i.harga) ? `PO: ${rp(i.harga)}` : '';
          }
        }
        const b = kumpulkan();
        const pcs = (xs) => xs.reduce((s, x) => s + (x.jumlah || 0), 0);
        const nilai = b.reduce((s, x) => s + (x.jumlah || 0) * (Number(x.harga) || 0), 0);
        const luar = b.filter((x) => tandaPo(p, x.kode, x.jumlah).luar);
        document.getElementById('jumlah-terima').textContent = `${b.length} jenis · ${pcs(b)} pcs${harga && nilai ? ` · nilai ${rp(nilai)}` : ''}`
          + (luar.length ? ` (Sesuai PO ${b.length - luar.length} jenis / ${pcs(b) - pcs(luar)} pcs · Di Luar PO ${luar.length} jenis / ${pcs(luar)} pcs)` : '');
      };
      badan.addEventListener('input', hitung);
      // Memilih PO: asal barang pasti pembelian, pemasok dan sisa barang diisi dari PO.
      const f0 = document.getElementById('form-terima');
      const pakaiPo = (isiBarang) => {
        const p = f0.po_id ? poTerbuka.find((x) => String(x.id) === f0.po_id.value) : null;
        f0.sumber.disabled = !!p;
        if (!p) { hitung(); return; } // PO dilepas: lencana ikut hilang
        f0.sumber.value = 'pembelian';
        f0.pemasok.value = p.pemasok;
        if (isiBarang && p.items.length) badan.innerHTML = p.items.map(barisHtml).join('');
        hitung();
      };
      if (f0.po_id) {
        f0.po_id.onchange = () => pakaiPo(true);
        if (!dok && idPoAwal && poTerbuka.some((p) => p.id === idPoAwal)) { f0.po_id.value = String(idPoAwal); pakaiPo(true); } else pakaiPo(false);
      }
      badan.addEventListener('click', (e) => { if (e.target.closest('[data-buang]')) { e.target.closest('tr').remove(); hitung(); } });
      pasangScanPo({ form: f0, badan, barisHtml, poTerbuka, daftarBarang, hitung });
      pasangCariKeTabel(document.getElementById('cari-terima'), badan, {
        barang: () => daftarBarang,
        kodeBaris: (tr) => tr.querySelector('[name=kode]').value,
        tambahBaris: (b) => {
          // Baris kosong pertama dipakai dulu; kalau tidak ada, tambah baris baru.
          let tr = [...badan.children].find((x) => !x.querySelector('[name=kode]').value.trim());
          if (!tr) { badan.insertAdjacentHTML('beforeend', barisHtml()); tr = badan.lastElementChild; }
          tr.querySelector('[name=kode]').value = b.kode;
          hitung();
          return tr;
        },
      });
      document.getElementById('tambah-baris').onclick = () => { badan.insertAdjacentHTML('beforeend', barisHtml()); badan.lastElementChild.querySelector('input').focus(); };
      document.getElementById('kembali-terima').onclick = tampilDaftar;
      const fileIsi = document.getElementById('file-terima');
      document.getElementById('isi-file').onclick = () => fileIsi.click();
      fileIsi.addEventListener('change', async () => {
        const file = fileIsi.files[0];
        fileIsi.value = '';
        if (!file) return;
        galat.hidden = true;
        try {
          const d = await api('/terima/baca-file', { file });
          if (!d.length) throw new Error('Tidak ada baris barang di file itu.');
          // Baris kosong dibuang dulu, lalu isi file ditambahkan di bawah yang sudah diketik.
          for (const tr of [...badan.querySelectorAll('tr')]) if (!tr.querySelector('[name=kode]').value.trim()) tr.remove();
          badan.insertAdjacentHTML('beforeend', d.map(barisHtml).join(''));
          hitung();
        } catch (err) { galat.textContent = err.message; galat.hidden = false; }
      });
      const buang = document.getElementById('buang-draf');
      if (buang) buang.onclick = async () => {
        if (!await tanya('Buang draf ini? Stok tidak berubah.', { ya: 'Buang', bahaya: true })) return;
        try { await api(`/terima/${dok.id}/batal`, { data: {} }); tampilDaftar(); } catch (err) { galat.textContent = err.message; galat.hidden = false; }
      };
      let sedangSimpan = false;
      const sudahDisimpan = jagaForm(document.getElementById('form-terima'));
      document.getElementById('form-terima').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (sedangSimpan) return; // cegah klik dobel menambah stok dua kali
        const aksi = ev.submitter ? ev.submitter.dataset.aksi : 'draf';
        const f = ev.target;
        const items = kumpulkan();
        galat.hidden = true;
        if (aksi === 'posting' && !await tanya(`Posting ${items.length} jenis barang? Stok langsung bertambah dan dokumen tidak bisa diubah lagi.`, { ya: 'Posting' })) return;
        sedangSimpan = true;
        for (const b of f.querySelectorAll('button')) b.disabled = true;
        try {
          const d = await api(dok ? `/terima/${dok.id}` : '/terima', { data: { tanggal: f.tanggal.value, sumber: f.sumber.value, pemasok: f.pemasok.value, referensi: f.referensi.value, catatan: f.catatan.value, po_id: f.po_id ? f.po_id.value : '', items } });
          if (aksi === 'posting') {
            dok = { id: d.id }; // kalau posting gagal, simpan berikutnya tidak membuat draf kedua
            let h = await api(`/terima/${d.id}/posting`, { data: {} });
            // Ada harga beli yang berbeda dari PO / pembelian terakhir: tampilkan dulu, posting hanya kalau disetujui.
            if (h.perluSetuju) {
              if (!(await mintaSetujuHarga(h.beda))) {
                galat.textContent = 'Belum diposting. Drafnya sudah tersimpan; periksa harga belinya lalu posting lagi.'; galat.hidden = false;
                sudahDisimpan();
                sedangSimpan = false;
                for (const b of f.querySelectorAll('button')) b.disabled = false;
                return;
              }
              h = await api(`/terima/${d.id}/posting`, { data: { setujuHarga: true } });
            }
            daftarBarang = null;
            tampilDokumen(await api(`/terima/${d.id}`));
          } else tampilDaftar();
        } catch (err) {
          galat.textContent = err.message; galat.hidden = false;
          sedangSimpan = false;
          for (const b of f.querySelectorAll('button')) b.disabled = false;
        }
      });
      hitung();
    };

    // ---------- Dokumen yang sudah diposting / dibatalkan ----------
    const tampilDokumen = (d) => {
      const harga = d.total_nilai !== undefined;
      const tabelBarang = (kelas = '') => `<table ${kelas}>
        <tr><th>No</th><th>Kode barang</th><th>Lokasi</th><th class="kanan">Jumlah</th>${harga ? '<th class="kanan">Harga beli</th><th class="kanan">Subtotal</th>' : ''}</tr>
        ${d.items.map((i, n) => `<tr><td>${n + 1}</td><td>${kodeBerfoto(i.kode)}${i.luar_po ? ' <span class="lencana s-batal">Di Luar PO</span>' : ''}</td><td class="mono">${esc(i.lokasi || '-')}</td><td class="kanan">${i.jumlah}</td>
          ${harga ? `<td class="kanan">${i.harga ? rp(i.harga) : '-'}</td><td class="kanan">${i.harga ? rp(i.harga * i.jumlah) : '-'}</td>` : ''}</tr>`).join('')}
        <tr><th colspan="3">Total</th><th class="kanan">${d.total_pcs}</th>${harga ? `<th></th><th class="kanan">${rp(d.total_nilai)}</th>` : ''}</tr>
      </table>`;
      const rincian = `<dl class="rinci">
        <dt>Nomor</dt><dd class="mono">${esc(d.nomor || '(draf)')}</dd>
        <dt>Tanggal datang</dt><dd>${tgl(d.tanggal, false)}</dd>
        <dt>Asal barang</dt><dd>${esc(d.nama_sumber)}</dd>
        <dt>Pemasok / pengirim</dt><dd>${esc(d.pemasok || '-')}</dd>
        <dt>Untuk PO</dt><dd class="mono">${esc(d.nomor_po || '-')}</dd>
        <dt>Surat jalan / nota</dt><dd>${esc(d.referensi || '-')}</dd>
        <dt>Catatan</dt><dd>${esc(d.catatan || '-')}</dd>
        ${d.catatan_harga ? `<dt>Perubahan harga</dt><dd>${esc(d.catatan_harga)}</dd>` : ''}
        <dt>Dibuat oleh</dt><dd>${esc(d.dibuat_oleh || '-')}</dd>
        <dt>Diposting</dt><dd>${d.diposting_pada ? `${tgl(d.diposting_pada)} oleh ${esc(d.diposting_oleh || '-')}` : '-'}</dd>
      </dl>`;
      isi.innerHTML = `
        ${kepala(`Barang Masuk ${d.nomor || ''}`, '')}
        ${d.status === 'batal' ? `<div class="peringatan merah"><div><b>Dokumen ini dibatalkan</b> ${d.dibatalkan_pada ? `pada ${tgl(d.dibatalkan_pada)} oleh ${esc(d.dibatalkan_oleh || '-')}` : ''}. ${d.alasan_batal ? `Alasan: ${esc(d.alasan_batal)}` : ''}</div></div>` : ''}
        <div class="kartu"><div class="kepala-kartu"><h2>Rincian</h2>${lencana(d.status)}</div>${rincian}</div>
        <div class="kartu"><h2>Barang</h2><div class="bungkus-tabel">${tabelBarang()}</div></div>
        <p class="galat" id="galat-terima" hidden></p>
        <div class="baris">
          <button class="tombol" id="kembali-terima">Kembali ke daftar</button>
          <button class="tombol" id="cetak-terima">Cetak</button>
          ${d.status === 'selesai' && admin ? '<button class="tombol merah" id="batal-terima" style="margin-left:auto">Batalkan dokumen</button>' : ''}
        </div>`;
      document.getElementById('kembali-terima').onclick = tampilDaftar;
      document.getElementById('cetak-terima').onclick = () => cetakBuktiTerima(d);
      const batal = document.getElementById('batal-terima');
      if (batal) batal.onclick = async () => {
        const alasan = await minta('Batalkan dokumen ini? Stok yang tadi bertambah akan dikurangi lagi, dan HPP barang dikembalikan ke angka sebelum dokumen ini.\n\nTulis alasannya:', { judul: 'Batalkan barang masuk', ya: 'Batalkan', bahaya: true, wajib: true });
        if (!alasan) return;
        try {
          const h = await api(`/terima/${d.id}/batal`, { data: { alasan } });
          tampilDokumen(await api(`/terima/${d.id}`));
          const pesan = [];
          if (h.modalKembali.length) pesan.push(`HPP dikembalikan ke angka sebelumnya: ${h.modalKembali.join(', ')}.`);
          if (h.modalTetap.length) pesan.push(`HPP TIDAK diubah karena sudah berubah lagi setelah dokumen ini: ${h.modalTetap.join(', ')}. Periksa di Stok Barang.`);
          if (pesan.length) beritahu(pesan.join('\n\n'));
        } catch (err) {
          const g = document.getElementById('galat-terima'); g.textContent = err.message; g.hidden = false;
        }
      };
    };

    info = await api('/terima');
    const idPo = parseInt(param.get('po'), 10);
    if (idPo) { history.replaceState(null, '', '#/barang-masuk'); return tampilForm(null, idPo); }
    await tampilDaftar();
  },
};

/**
 * Tampilkan harga beli yang berbeda dari pembandingnya (harga di PO atau pembelian terakhir) beserta
 * akibatnya ke HPP rata-rata. Selesai dengan true kalau disetujui, false kalau mau diperiksa lagi.
 */
function mintaSetujuHarga(beda) {
  return new Promise((selesai) => {
    const persen = (x) => { const p = ((x.hargaBaru - x.hargaLama) / x.hargaLama) * 100; return `${p > 0 ? '+' : ''}${p.toFixed(1).replace('.', ',')}%`; };
    bukaDialog(`<h2>Harga beli berbeda</h2>
      <p class="redup">${beda.length} barang di dokumen ini harganya tidak sama dengan harga sebelumnya. Pastikan ini memang harga dari pemasok, bukan salah ketik.</p>
      <div class="bungkus-tabel dialog-lebar"><table>
        <tr><th>Kode barang</th><th class="kanan">Jumlah datang</th><th class="kanan">Harga sebelumnya</th><th class="kanan">Harga dokumen ini</th><th class="kanan">Selisih</th><th class="kanan">HPP rata-rata</th></tr>
        ${beda.map((x) => `<tr><td>${kodeBerfoto(x.kode)}</td><td class="kanan">${x.jumlah}</td>
          <td class="kanan">${rp(x.hargaLama)}<br><span class="redup kecil-teks">${esc(x.sumber)}</span></td>
          <td class="kanan"><b>${rp(x.hargaBaru)}</b></td>
          <td class="kanan"><span class="lencana ${x.hargaBaru > x.hargaLama ? 's-retur' : 's-selesai'}">${persen(x)}</span></td>
          <td class="kanan">${x.hppLama ? rp(x.hppLama) : '-'} menjadi <b>${rp(x.hppBaru)}</b><br><span class="redup kecil-teks">stok sekarang ${x.stok}</span></td></tr>`).join('')}
      </table></div>
      <p class="redup kecil-teks">HPP dihitung rata-rata: nilai stok yang ada ditambah nilai barang yang datang, dibagi jumlah seluruhnya. Pesanan yang sudah dikirim tetap memakai HPP lama.</p>
      <div class="baris"><button class="tombol utama" id="setuju-harga">Harga baru benar, posting</button><button class="tombol" id="periksa-harga">Periksa lagi</button></div>`);
    // Jawaban dikirim langsung dari tombolnya. Kejadian "close" hanya untuk dialog yang ditutup dengan tombol Esc.
    const d = dialog();
    let beres = false;
    const akhiri = (jawab) => { if (beres) return; beres = true; d.removeEventListener('close', ditutup); selesai(jawab); };
    function ditutup() { akhiri(false); }
    d.addEventListener('close', ditutup);
    document.getElementById('setuju-harga').onclick = () => { akhiri(true); tutupDialog(); };
    document.getElementById('periksa-harga').onclick = () => { akhiri(false); tutupDialog(); };
  });
}
