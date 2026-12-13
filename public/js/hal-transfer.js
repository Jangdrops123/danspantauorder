// Gudang > Transfer Stok: barang berpindah antar perusahaan, dicatat sebagai jual beli dengan harga.
// Alurnya: penerima MEMINTA -> pengirim MENGISI HARGA dan MENGIRIM (stoknya berkurang) -> penerima MENERIMA (stoknya bertambah).
HAL['transfer-stok'] = {
  async muat(isi) {
    const st = { status: '', dari: '', sampai: '' };
    let d = { baris: [], perusahaan: [], aktif: 0, status: {}, antar: [] };
    const LENCANA = { diminta: 's-dikirim', dikirim: 's-packing', diterima: 's-selesai', batal: 's-batal' };
    const namaP = (id) => (d.perusahaan.find((p) => p.id === id) || {}).nama || '';
    // Peran perusahaan yang sedang dibuka terhadap satu transfer (di tampilan semua perusahaan: boleh dua-duanya).
    const pengirim = (t) => d.aktif === 0 || d.aktif === t.dari_id;
    const penerima = (t) => d.aktif === 0 || d.aktif === t.ke_id;

    isi.innerHTML = `
      ${kepala('Transfer Stok', 'Barang berpindah antar perusahaan dan dicatat sebagai jual beli dengan harga. Perusahaan penerima meminta, perusahaan pengirim mengisi harga lalu mengirim, dan penerima mencatat saat barangnya sampai.')}
      <div id="kartu-transfer"></div>
      <div class="baris" style="margin-bottom:12px"><button class="tombol utama" id="transfer-baru">+ Minta barang dari perusahaan lain</button></div>
      <div id="tgl-transfer"></div>
      <div class="saring" id="saring-transfer"></div>
      <div class="kartu" id="tabel-transfer"></div>`;
    const tabel = document.getElementById('tabel-transfer');

    const gambar = () => {
      const perlu = d.baris.filter((t) => (t.status === 'diminta' && pengirim(t)) || (t.status === 'dikirim' && penerima(t))).length;
      document.getElementById('kartu-transfer').innerHTML = `
        ${d.perusahaan.length < 2 ? '<div class="peringatan kuning"><div>Transfer stok baru bisa dipakai kalau perusahaannya lebih dari satu. Tambahkan di menu Admin &gt; Perusahaan.</div></div>' : ''}
        <div class="kisi">
          <div class="angka ${perlu ? 'angka-kuning' : ''}"><b>${perlu}</b><span>Menunggu tindakan di sini</span></div>
          <div class="angka"><b>${d.baris.filter((t) => t.status === 'dikirim').length}</b><span>Dalam perjalanan</span></div>
          ${d.antar.map((x) => `<div class="angka"><b>${rp(x.nilai)}</b><span>Nilai barang diterima ${esc(x.ke)} dari ${esc(x.dari)}</span><div class="ket">${x.transfer} transfer</div></div>`).join('')}
        </div>`;
      document.getElementById('saring-transfer').innerHTML = pilSaring([['', 'Semua'], ...Object.entries(d.status)], st.status);
      const pg = potongLayar('transfer-stok', d.baris, gambar);
      tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Nomor</th><th>Tanggal</th><th>Dari</th><th>Ke</th><th class="kanan">Diminta</th><th class="kanan">Dikirim</th><th class="kanan">Diterima</th><th class="kanan">Nilai</th><th>Status</th><th></th></tr>
        ${pg.baris.map((t) => `<tr>
          <td class="mono">${esc(t.nomor)}</td><td>${tgl(t.tanggal, false)}</td><td>${esc(t.dari)}</td><td>${esc(t.ke)}</td>
          <td class="kanan">${t.total_diminta}<br><span class="redup kecil-teks">${t.jenis} barang</span></td>
          <td class="kanan">${t.status === 'diminta' ? '-' : t.total_dikirim}</td>
          <td class="kanan">${t.status === 'diterima' ? `<b>${t.total_diterima}</b>${t.total_diterima < t.total_dikirim ? `<br><span class="lencana s-retur">selisih ${t.total_dikirim - t.total_diterima}</span>` : ''}` : '-'}</td>
          <td class="kanan">${t.nilai ? rp(t.nilai) : '-'}</td>
          <td><span class="lencana ${LENCANA[t.status] || ''}">${esc(t.nama_status)}</span></td>
          <td class="kanan"><button class="tombol kecil ${(t.status === 'diminta' && pengirim(t)) || (t.status === 'dikirim' && penerima(t)) ? 'utama' : ''}" data-buka="${t.id}">${
  t.status === 'diminta' && pengirim(t) ? 'Isi harga & kirim' : t.status === 'dikirim' && penerima(t) ? 'Terima barang' : 'Lihat'}</button></td>
        </tr>`).join('')}
      </table></div>${pg.html}` : '<p class="redup">Belum ada transfer stok.</p>';
      pg.pasang();
    };
    const muat = async () => { d = await api(`/transfer-stok?${new URLSearchParams(st)}`); gambar(); };
    pasangSaringTanggal(document.getElementById('tgl-transfer'), st, muat);
    document.getElementById('saring-transfer').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });

    // ---------- Meminta barang ----------
    document.getElementById('transfer-baru').onclick = () => {
      if (d.perusahaan.length < 2) { beritahu('Perusahaannya baru satu. Tambahkan perusahaan kedua di menu Admin > Perusahaan.'); return; }
      const pilihan = (kecuali) => d.perusahaan.filter((p) => p.id !== kecuali).map((p) => `<option value="${p.id}">${esc(p.nama)}</option>`).join('');
      const barisBarang = () => `<div class="baris baris-transfer"><input name="kode" placeholder="Kode barang" maxlength="80" style="flex:2">
        <input name="jumlah" type="number" min="1" placeholder="Jumlah" style="flex:1"><button type="button" class="tombol kecil" data-buang>Hapus</button></div>`;
      bukaDialog(`<form id="form-transfer">
        <h2>Minta barang dari perusahaan lain</h2>
        <p class="redup">Permintaan ini belum mengubah stok. Stok baru berpindah setelah perusahaan pengirim mengisi harga dan mengirim barangnya.</p>
        <div class="baris">
          ${d.aktif === 0 ? `<label>Yang meminta (penerima)<select name="ke_id">${pilihan(0)}</select></label>` : `<label>Yang meminta (penerima)<input value="${esc(namaP(d.aktif))}" disabled></label>`}
          <label>Diminta dari (pengirim)<select name="dari_id"></select></label>
        </div>
        <label>Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
        <p style="margin:10px 0 4px"><b>Barang yang diminta</b> <span class="redup kecil-teks" id="ket-stok-transfer"></span></p>
        <div class="kasir-cari" style="margin-bottom:8px"><input id="cari-transfer" placeholder="Cari barang pengirim: SKU / Kode Item / barcode, lalu Enter" aria-label="Cari barang"></div>
        <div id="baris-transfer">${barisBarang()}</div>
        <button type="button" class="tombol kecil" id="tambah-baris-transfer">+ Tambah barang</button>
        <label style="margin-top:10px">Catatan (opsional)<input name="catatan" maxlength="300" placeholder="misalnya: untuk stok toko minggu ini"></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama" id="simpan-transfer">Kirim permintaan</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      const f = document.getElementById('form-transfer');
      const wadah = document.getElementById('baris-transfer');
      const idPenerima = () => (d.aktif === 0 ? Number(f.ke_id.value) : d.aktif);
      let stokPengirim = [];
      // Stok perusahaan pengirim (jumlahnya saja) supaya tahu apa yang bisa diminta.
      const muatStok = async () => {
        const ket = document.getElementById('ket-stok-transfer');
        try {
          const s = await api(`/transfer-stok/stok/${f.dari_id.value}`);
          stokPengirim = s;
          ket.textContent = s.length ? `(${s.length} barang berstok di ${namaP(Number(f.dari_id.value))})` : `(${namaP(Number(f.dari_id.value))} belum punya barang berstok)`;
        } catch (err) { stokPengirim = []; ket.textContent = ''; }
      };
      pasangCariKeTabel(document.getElementById('cari-transfer'), wadah, {
        barang: () => stokPengirim,
        kodeBaris: (baris) => baris.querySelector('[name=kode]').value,
        tambahBaris: (b) => {
          let baris = [...wadah.children].find((x) => !x.querySelector('[name=kode]').value.trim());
          if (!baris) { wadah.insertAdjacentHTML('beforeend', barisBarang()); baris = wadah.lastElementChild; }
          baris.querySelector('[name=kode]').value = b.kode;
          return baris;
        },
      });
      const aturPengirim = () => { f.dari_id.innerHTML = pilihan(idPenerima()); muatStok(); };
      if (d.aktif === 0) f.ke_id.onchange = aturPengirim;
      f.dari_id.onchange = muatStok;
      aturPengirim();
      document.getElementById('tambah-baris-transfer').onclick = () => wadah.insertAdjacentHTML('beforeend', barisBarang());
      wadah.addEventListener('click', (e) => { if (e.target.dataset.buang !== undefined && wadah.children.length > 1) e.target.closest('.baris-transfer').remove(); });
      document.getElementById('batal-dialog').onclick = tutupDialog;
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = document.getElementById('simpan-transfer');
        tombol.disabled = true; // cegah klik dobel membuat dua permintaan
        try {
          const items = [...wadah.querySelectorAll('.baris-transfer')].map((b) => ({ kode: b.querySelector('[name=kode]').value.trim(), jumlah: Number(b.querySelector('[name=jumlah]').value) })).filter((x) => x.kode);
          await api('/transfer-stok', { data: { dari_id: Number(f.dari_id.value), ke_id: idPenerima(), tanggal: f.tanggal.value, catatan: f.catatan.value, items } });
          tutupDialog();
          st.status = '';
          await muat();
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    };

    // ---------- Rincian: kirim, terima, batalkan ----------
    const buka = async (id) => {
      const t = await api(`/transfer-stok/${id}`);
      const bisaKirim = t.status === 'diminta' && pengirim(t);
      const bisaTerima = t.status === 'dikirim' && penerima(t);
      const bisaBatal = (t.status === 'diminta' && (pengirim(t) || penerima(t))) || (t.status === 'dikirim' && pengirim(t));
      const adaHpp = t.items.some((i) => i.hpp_pengirim !== undefined);
      bukaDialog(`<form id="form-rincian-transfer">
        <h2>${esc(t.nomor)} <span class="lencana ${LENCANA[t.status] || ''}">${esc(t.nama_status)}</span></h2>
        <p class="redup">${esc(t.dari)} &rarr; ${esc(t.ke)} · ${tgl(t.tanggal, false)} · diminta oleh ${esc(t.diminta_oleh || '-')}${t.catatan ? ` · ${esc(t.catatan)}` : ''}</p>
        ${bisaKirim ? `<div class="peringatan biru"><div>Isi <b>jumlah yang dikirim</b> dan <b>harga transfer per barang</b>. Begitu disimpan, stok ${esc(t.dari)} langsung berkurang. Barang yang tidak ada isi 0.</div></div>` : ''}
        ${bisaTerima ? `<div class="peringatan biru"><div>Hitung barang yang sampai, lalu isi <b>jumlah diterima</b>. Stok ${esc(t.ke)} bertambah sejumlah itu, dan harga transfer masuk hitungan HPP rata-rata.</div></div>` : ''}
        <div class="bungkus-tabel"><table>
          <tr><th>Barang</th><th class="kanan">Diminta</th>${bisaKirim ? '<th class="kanan">Stok pengirim</th>' : ''}<th class="kanan">Dikirim</th>${adaHpp ? '<th class="kanan">HPP pengirim</th>' : ''}<th class="kanan">Harga transfer</th>${t.status === 'dikirim' || t.status === 'diterima' ? '<th class="kanan">Diterima</th>' : ''}</tr>
          ${t.items.map((i) => `<tr data-baris="${i.id}">
            <td>${kodeBerfoto(i.kode)}</td><td class="kanan">${i.jumlah}</td>
            ${bisaKirim ? `<td class="kanan ${i.stok_pengirim < i.jumlah ? 'galat' : ''}">${i.stok_pengirim}</td>` : ''}
            <td class="kanan">${bisaKirim ? `<input name="dikirim" type="number" min="0" max="${i.jumlah}" value="${Math.max(0, Math.min(i.jumlah, i.stok_pengirim))}" style="width:90px">` : (i.dikirim ?? '-')}</td>
            ${adaHpp ? `<td class="kanan">${i.hpp_pengirim ? rp(i.hpp_pengirim) : '-'}</td>` : ''}
            <td class="kanan">${bisaKirim ? `<input name="harga" type="number" min="1" value="${i.hpp_pengirim || ''}" placeholder="Rp per pcs" style="width:130px">` : (i.harga ? rp(i.harga) : '-')}</td>
            ${t.status === 'dikirim' || t.status === 'diterima' ? `<td class="kanan">${bisaTerima ? `<input name="diterima" type="number" min="0" max="${i.dikirim || 0}" value="${i.dikirim || 0}" style="width:90px">` : (i.diterima ?? '-')}</td>` : ''}
          </tr>`).join('')}
        </table></div>
        ${t.status !== 'diminta' ? `<p style="margin-top:10px"><b>Nilai transfer: ${rp(t.nilai)}</b>${t.selisih ? ` · <span class="galat">selisih ${t.selisih} pcs tidak sampai</span>` : ''}</p>` : ''}
        <p class="redup kecil-teks">${[t.dikirim_pada ? `Dikirim ${tgl(t.dikirim_pada)} oleh ${esc(t.dikirim_oleh || '-')}` : '', t.diterima_pada ? `Diterima ${tgl(t.diterima_pada)} oleh ${esc(t.diterima_oleh || '-')}` : '', t.batal_pada ? `Dibatalkan ${tgl(t.batal_pada)} oleh ${esc(t.batal_oleh || '-')}: ${esc(t.batal_alasan || '')}` : ''].filter(Boolean).join(' · ')}</p>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris">
          ${bisaKirim ? '<button class="tombol utama" data-aksi="kirim">Kirim barang</button>' : ''}
          ${bisaTerima ? '<button class="tombol utama" data-aksi="terima">Terima barang</button>' : ''}
          ${bisaBatal ? `<button type="button" class="tombol merah" id="batal-transfer">${t.status === 'dikirim' ? 'Batalkan pengiriman' : (pengirim(t) && !penerima(t) ? 'Tolak permintaan' : 'Batalkan permintaan')}</button>` : ''}
          <button type="button" class="tombol" id="batal-dialog">Tutup</button>
        </div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const f = document.getElementById('form-rincian-transfer');
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('[data-aksi]');
        if (!tombol) return;
        const aksi = tombol.dataset.aksi;
        const items = [...f.querySelectorAll('[data-baris]')].map((b) => {
          const nilai = (n) => { const el = b.querySelector(`[name=${n}]`); return el ? Number(el.value) : undefined; };
          return aksi === 'kirim' ? { id: Number(b.dataset.baris), dikirim: nilai('dikirim'), harga: nilai('harga') } : { id: Number(b.dataset.baris), diterima: nilai('diterima') };
        });
        if (aksi === 'kirim' && !await tanya(`Kirim barang ini ke ${t.ke}? Stok ${t.dari} langsung berkurang.`, { ya: 'Kirim' })) return;
        tombol.disabled = true;
        try {
          await api(`/transfer-stok/${t.id}/${aksi}`, { data: { items } });
          tutupDialog();
          await muat();
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
      const tombolBatal = document.getElementById('batal-transfer');
      if (tombolBatal) tombolBatal.onclick = async () => {
        const alasan = await minta(t.status === 'dikirim' ? `Alasan membatalkan pengiriman (stok ${t.dari} dikembalikan):` : 'Alasan pembatalan:', { judul: 'Batalkan transfer', ya: 'Batalkan', bahaya: true, wajib: true });
        if (!alasan) return;
        try { await api(`/transfer-stok/${t.id}/batal`, { data: { alasan } }); tutupDialog(); await muat(); } catch (err) { galatDiDialog(err); }
      };
    };
    tabel.addEventListener('click', async (e) => {
      const id = e.target.dataset.buka;
      if (!id) return;
      try { await buka(id); } catch (err) { beritahu(err.message); }
    });

    await muat();
  },
};
