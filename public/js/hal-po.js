// Pembelian > Purchase Order.

/** Satu tombol menu untuk sekelompok aksi; kosong bila tidak ada aksi yang berlaku. */
function menuAksi(label, isiTombol, utama = false) {
  if (!isiTombol.trim()) return '';
  return `<details class="menu-aksi"><summary class="tombol ${utama ? 'utama' : ''}">${esc(label)} ▾</summary><div class="isi-menu">${isiTombol}</div></details>`;
}
// Hanya satu menu terbuka; klik di luar atau memilih aksi menutupnya.
document.addEventListener('click', (e) => {
  for (const m of document.querySelectorAll('details.menu-aksi[open]')) if (!m.contains(e.target) || e.target.closest('.isi-menu .tombol')) m.open = false;
});
// Menu membuka ke bawah; kalau ruang di bawah tidak cukup dan di atas lebih lega, membuka ke atas.
document.addEventListener('toggle', (e) => {
  const m = e.target;
  if (!m.matches || !m.matches('details.menu-aksi') || !m.open) return;
  m.classList.remove('ke-atas');
  const isi = m.querySelector('.isi-menu');
  const kotak = m.getBoundingClientRect();
  const bawah = window.innerHeight - kotak.bottom;
  if (bawah < isi.offsetHeight + 8 && kotak.top > bawah) m.classList.add('ke-atas');
}, true);

HAL['purchase-order'] = {
  async muat(isi, param) {
    const admin = SAYA.peran === 'admin';
    const st = { status: '', cari: '' };
    const WARNA = { draf: 's-dikirim', dipesan: 's-packing', sebagian: 's-siap', selesai: 's-selesai', batal: 's-batal' };

    const tampilDaftar = async () => {
      isi.innerHTML = `
        ${kepala('Purchase Order', 'Pesanan resmi ke pemasok. Barang yang datang dicatat di menu Barang Masuk dengan memilih PO-nya.')}
        <div class="baris" style="margin-bottom:12px">
          <input id="cari-po" placeholder="Cari nomor PO, pemasok, atau kode barang…" value="${esc(st.cari)}">
          <button class="tombol" id="pantau-po">Pantauan PO aktif</button>
          <button class="tombol utama" id="po-baru">+ PO baru</button>
        </div>
        <div class="saring" id="saring-po"></div>
        <div class="kartu" id="tabel-po"></div>`;
      const tabel = document.getElementById('tabel-po');
      const muat = async () => {
        const d = await api(`/po?${new URLSearchParams(st)}`);
        document.getElementById('saring-po').innerHTML = pilSaring([['', 'Semua'], ...Object.entries(d.status).map(([k, n]) => [k, n, d.hitung[k]])], st.status);
        const pg = potongLayar('po', d.baris, muat);
        tabel.innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
          <tr><th>Nomor</th><th>Tanggal</th><th>Pemasok</th><th>Perkiraan datang</th><th class="kanan">Datang / pesan</th><th>Penerimaan</th><th class="kanan">Nilai</th><th>Status</th><th></th></tr>
          ${pg.baris.map((p) => `<tr ${p.induk_id ? 'class="baris-susulan"' : ''}>
            <td><b class="mono">${esc(p.nomor || '(draf)')}</b>${p.induk_id ? `<br><span class="lencana s-dikirim">Susulan</span> <span class="redup kecil-teks mono">${esc(p.induk_nomor || '')}</span>` : ''}</td><td>${tgl(p.tanggal, false)}</td><td>${esc(p.pemasok)}</td>
            <td>${p.tanggal_kirim ? tgl(p.tanggal_kirim, false) : '-'}</td>
            <td class="kanan">${p.total_diterima} / ${p.total_pcs}</td>
            <td>${p.jumlah_terima ? `${p.jumlah_terima}× · ${tgl(p.terima_terakhir, false)}` : '-'}</td><td class="kanan">${rp(p.total_nilai)}</td>
            <td>${lencanaDok(p.status, p.nama_status, WARNA)}</td>
            <td class="kanan"><button class="tombol kecil ${p.status === 'draf' ? 'utama' : ''}" data-buka="${p.id}" data-status="${p.status}">${p.status === 'draf' ? 'Lanjutkan' : 'Lihat'}</button></td>
          </tr>`).join('')}
        </table></div>${pg.html}` : '<p class="redup">Belum ada PO yang cocok.</p>';
        pg.pasang();
      };
      let tunda;
      document.getElementById('cari-po').addEventListener('input', (e) => { clearTimeout(tunda); tunda = setTimeout(() => { st.cari = e.target.value; muat(); }, 300); });
      document.getElementById('saring-po').addEventListener('click', (e) => { const b = e.target.closest('[data-saring]'); if (b) { st.status = b.dataset.saring; muat(); } });
      document.getElementById('po-baru').onclick = () => tampilForm(null);
      document.getElementById('pantau-po').onclick = () => tampilPantauanPo(isi, { kembali: tampilDaftar, buka: tampilSatu });
      tabel.addEventListener('click', async (e) => {
        const t = e.target;
        if (!t.dataset.buka) return;
        if (t.dataset.status === 'draf') tampilForm(await api(`/po/${t.dataset.buka}`)); else tampilSatu(t.dataset.buka);
      });
      await muat();
    };

    // `dok` = draf yang dilanjutkan; `aju` = pengajuan yang dijadikan PO; `induk` = PO induk untuk PO susulan baru.
    const tampilForm = async (dok, aju = null, induk = null) => {
      // Susulan: pemasok dan PPN mengikuti induk (dikunci; server juga memaksanya).
      if (!induk && dok && dok.induk) induk = await api(`/po/${dok.induk.id}`);
      const kunci = induk ? 'disabled' : '';
      const [kode, pemasok, saranHarga] = await Promise.all([api('/beli/barang'), api('/beli/pemasok'), api('/po/saran-harga')]);
      isi.innerHTML = `
        ${kepala(induk ? `${dok ? 'Lanjutkan draf ' : ''}PO susulan dari ${induk.nomor}` : dok ? 'Lanjutkan draf PO' : 'PO baru', induk ? 'Pesanan tambahan ke pemasok yang sama. Pemasok dan PPN mengikuti PO induk; barang masuknya dicatat terpisah dari PO induk.' : aju ? `Dari pengajuan ${aju.nomor}. Lengkapi pemasok dan harga belinya.` : 'Simpan sebagai draf dulu kalau belum pasti. PO mendapat nomor saat diterbitkan.')}
        ${pemasok.length ? '' : '<div class="peringatan kuning"><div><b>Belum ada pemasok.</b> Daftarkan dulu pemasoknya.</div><a class="tombol kecil utama" href="#/pemasok">Buka Pemasok</a></div>'}
        <form id="form-po">
          <div class="kartu">
            <div class="baris">
              <label>Pemasok<select name="pemasok_id" required ${kunci}><option value="">— pilih pemasok —</option>${pemasok.map((p) => `<option value="${p.id}" data-termin="${p.termin_hari}" ${(induk ? induk.pemasok_id : dok && dok.pemasok_id) === p.id ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}</select></label>
              <label style="flex:0 0 180px">Tanggal PO<input name="tanggal" type="date" required value="${esc(dok ? dok.tanggal : hariIniTeks())}"></label>
              <label style="flex:0 0 180px">Perkiraan datang<input name="tanggal_kirim" type="date" value="${esc(dok ? dok.tanggal_kirim || '' : '')}"></label>
              <label style="flex:0 0 170px">Termin bayar (hari)<input name="termin_hari" type="number" min="0" max="365" value="${dok ? dok.termin_hari : ''}" placeholder="ikut pemasok"></label>
            </div>
            <div class="baris" style="align-items:flex-end">
              <label style="flex:0 0 220px" ${PAJAK_AKTIF ? '' : 'hidden'}>PPN dari pemasok (%)<input name="ppn_persen" type="number" min="0" max="100" step="0.01" value="${induk ? induk.ppn_persen || '' : dok && dok.ppn_persen ? dok.ppn_persen : ''}" placeholder="0 = tanpa PPN" ${kunci}></label>
              <label class="centang" style="flex:1" ${PAJAK_AKTIF ? '' : 'hidden'}><input type="checkbox" name="harga_termasuk_ppn" ${(induk ? induk.harga_termasuk_ppn : dok && dok.harga_termasuk_ppn) ? 'checked' : ''} ${kunci}> Harga di bawah sudah termasuk PPN</label>
            </div>
            <p class="redup kecil-teks" style="margin-top:-4px">Isi tarif PPN hanya kalau pemasoknya memungut PPN (misalnya 11). Total yang harus dibayar dihitung otomatis.</p>
            <label>Catatan untuk pemasok (opsional)<input name="catatan" maxlength="300" value="${esc(dok ? dok.catatan || '' : aju ? aju.catatan || '' : '')}"></label>
          </div>
          <div class="kartu"><h2>Barang yang dipesan</h2><div id="isian-po"></div></div>
          <p class="galat" id="galat-po" hidden></p>
          <div class="baris">
            <button class="tombol utama" data-aksi="pesan">Simpan & terbitkan PO</button>
            <button class="tombol" data-aksi="draf">Simpan sebagai draf</button>
            <button type="button" class="tombol" id="kembali-po">Kembali</button>
            ${dok ? '<button type="button" class="tombol merah" id="buang-po" style="margin-left:auto">Buang draf</button>' : ''}
          </div>
        </form>`;
      const isian = pasangIsianBarang(document.getElementById('isian-po'), { harga: true, catatan: true, kode, saranHarga, items: dok ? dok.items : aju ? aju.items.map((i) => ({ kode: i.kode, jumlah: i.jumlah })) : [] });
      const galat = document.getElementById('galat-po');
      const f = document.getElementById('form-po');
      jagaForm(f);
      f.pemasok_id.onchange = () => { const o = f.pemasok_id.selectedOptions[0]; if (o && o.dataset.termin !== undefined && f.termin_hari.value === '') f.termin_hari.placeholder = `${o.dataset.termin} hari (ikut pemasok)`; };
      document.getElementById('kembali-po').onclick = tampilDaftar;
      const buang = document.getElementById('buang-po');
      if (buang) buang.onclick = async () => {
        if (!await tanya('Buang draf PO ini?', { ya: 'Buang', bahaya: true })) return;
        try { await api(`/po/${dok.id}/batal`, { data: {} }); tampilDaftar(); } catch (err) { galat.textContent = err.message; galat.hidden = false; }
      };
      let sedang = false;
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (sedang) return;
        const aksi = ev.submitter ? ev.submitter.dataset.aksi : 'draf';
        galat.hidden = true;
        if (aksi === 'pesan' && !await tanya('Terbitkan PO ini? Setelah diterbitkan, isinya tidak bisa diubah lagi.', { ya: 'Terbitkan' })) return;
        sedang = true;
        try {
          const d = await api(dok ? `/po/${dok.id}` : '/po', { data: { pemasok_id: f.pemasok_id.value, tanggal: f.tanggal.value, tanggal_kirim: f.tanggal_kirim.value,
            termin_hari: f.termin_hari.value, catatan: f.catatan.value, ppn_persen: f.ppn_persen.value, harga_termasuk_ppn: f.harga_termasuk_ppn.checked, pengajuan_id: !dok && aju ? aju.id : undefined, induk_id: !dok && induk ? induk.id : undefined, items: isian.kumpulkan() } });
          dok = dok || { id: d.id }; // kalau menerbitkan gagal, simpan berikutnya tidak membuat draf kedua
          if (aksi === 'pesan') { await api(`/po/${d.id}/pesan`, { data: {} }); await tampilSatu(d.id); } else await tampilDaftar();
        } catch (err) { galat.textContent = err.message; galat.hidden = false; sedang = false; }
      });
    };

    const tampilSatu = async (id) => {
      const p = await api(`/po/${id}`);
      const berjalan = ['dipesan', 'sebagian'].includes(p.status);
      const adaGabungan = p.status !== 'draf' && !!(p.induk || p.susulan.some((x) => !['draf', 'batal'].includes(x.status)));
      // cetak = versi untuk pemasok: tanpa kolom "sudah datang" dan "sisa". Kolom Catatan muncul bila ada barang bercatatan.
      const adaCatatan = p.items.some((i) => i.catatan);
      const tabelBarang = (cetak = false) => {
        const kolom = 5 + (cetak ? 0 : 2) + (adaCatatan ? 1 : 0); // jumlah kolom tabel
        return `<table>
        <tr><th>No</th><th>Kode barang</th>${adaCatatan ? '<th>Catatan</th>' : ''}<th class="kanan">Dipesan</th>${cetak ? '' : '<th class="kanan">Sudah datang</th><th class="kanan">Sisa</th>'}<th class="kanan">Harga</th><th class="kanan">Subtotal</th></tr>
        ${p.items.map((i, n) => `<tr><td>${n + 1}</td><td>${kodeBerfoto(i.kode)}</td>${adaCatatan ? `<td>${esc(i.catatan || '')}</td>` : ''}<td class="kanan">${i.jumlah}</td>
          ${cetak ? '' : `<td class="kanan">${i.diterima}${i.diterima > i.jumlah ? ' <span class="lencana s-dikirim">lebih</span>' : ''}</td><td class="kanan">${i.sisa || '-'}</td>`}
          <td class="kanan">${rp(i.harga)}</td><td class="kanan">${rp(i.harga * i.jumlah)}</td></tr>`).join('')}
        <tr><th colspan="${2 + (adaCatatan ? 1 : 0)}">Total</th><th class="kanan">${p.total_pcs}</th>${cetak ? '' : `<th class="kanan">${p.total_diterima}</th><th></th>`}<th></th><th class="kanan">${rp(p.subtotal)}</th></tr>
        ${p.ppn_persen ? `<tr><td colspan="${kolom - 1}" class="kanan">${p.harga_termasuk_ppn ? 'Dasar pengenaan pajak (harga sudah termasuk PPN)' : 'Dasar pengenaan pajak'}</td><td class="kanan">${rp(p.dpp)}</td></tr>
        <tr><td colspan="${kolom - 1}" class="kanan">PPN ${p.ppn_persen}%</td><td class="kanan">${rp(p.ppn_nilai)}</td></tr>
        <tr><th colspan="${kolom - 1}" class="kanan">Total yang harus dibayar</th><th class="kanan">${rp(p.total_nilai)}</th></tr>` : ''}
      </table>`;
      };
      const rincian = `<dl class="rinci">
        <dt>Nomor PO</dt><dd class="mono">${esc(p.nomor || '(draf)')}</dd>
        <dt>Tanggal</dt><dd>${tgl(p.tanggal, false)}</dd>
        <dt>Pemasok</dt><dd><b>${esc(p.pemasok.nama)}</b>${p.pemasok.kontak ? ` · ${esc(p.pemasok.kontak)}` : ''}${p.pemasok.telepon ? ` · ${esc(p.pemasok.telepon)}` : ''}${p.pemasok.alamat ? `<br>${esc(p.pemasok.alamat)}` : ''}</dd>
        <dt>Perkiraan datang</dt><dd>${p.tanggal_kirim ? tgl(p.tanggal_kirim, false) : '-'}</dd>
        <dt>Termin pembayaran</dt><dd>${p.termin_hari ? `${p.termin_hari} hari setelah tagihan` : 'Tunai'}</dd>
        <dt>Catatan</dt><dd>${esc(p.catatan || '-')}</dd>
      </dl>`;
      isi.innerHTML = `
        ${kepala(`Purchase Order ${p.nomor || ''}`, '')}
        ${p.alasan_tutup ? `<div class="peringatan ${p.status === 'batal' ? 'merah' : 'kuning'}"><div><b>${p.status === 'batal' ? 'PO dibatalkan' : 'PO ditutup manual'}</b> oleh ${esc(p.ditutup_oleh || '-')}, ${tgl(p.ditutup_pada)}. Alasan: ${esc(p.alasan_tutup)}</div></div>` : ''}
        ${p.induk ? `<div class="peringatan biru"><div><b>PO susulan</b> dari <a href="#" data-buka-po="${p.induk.id}" class="mono">${esc(p.induk.nomor)}</a>. Barang masuknya dicatat terpisah dari PO induk.</div></div>` : ''}
        ${p.susulan.length ? `<div class="peringatan biru"><div><b>PO susulan:</b> ${p.susulan.map((x) => `<a href="#" data-buka-po="${x.id}" class="mono">${esc(x.nomor || '(draf)')}</a> (${esc(x.nama_status)})`).join(', ')}</div></div>` : ''}
        <div class="kartu"><div class="kepala-kartu"><h2>Rincian</h2>${lencanaDok(p.status, p.nama_status, WARNA)}</div>${rincian}
          <dl class="rinci"><dt>Dari pengajuan</dt><dd class="mono">${esc(p.nomor_pengajuan || '-')}</dd>
            <dt>Dibuat / diterbitkan</dt><dd>${esc(p.dibuat_oleh || '-')}${p.dipesan_pada ? ` · diterbitkan ${tgl(p.dipesan_pada)} oleh ${esc(p.dipesan_oleh || '-')}` : ''}</dd></dl></div>
        <div class="kartu"><h2>Barang</h2><div class="bungkus-tabel">${tabelBarang()}</div></div>
        ${p.luar_po.length ? `<div class="kartu"><h2>Barang datang di luar PO</h2>
          <p class="redup kecil-teks">Ikut datang lewat dokumen Barang Masuk PO ini padahal tidak dipesan. Stoknya sudah bertambah; pastikan ikut ditagih atau dikembalikan ke pemasok.</p>
          <div class="bungkus-tabel"><table><tr><th>Kode barang</th><th class="kanan">Diterima</th><th class="kanan">Harga beli</th></tr>
            ${p.luar_po.map((x) => `<tr><td>${kodeBerfoto(x.kode)}</td><td class="kanan">${x.diterima}</td><td class="kanan">${x.harga ? rp(x.harga) : '-'}</td></tr>`).join('')}</table></div></div>` : ''}
        <div class="dua-kolom">
          <div class="kartu"><h2>Barang masuk untuk PO ini</h2>${p.penerimaan.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Ke</th><th>Nomor</th><th>Tanggal</th><th class="kanan">Barang</th><th>Status</th><th></th></tr>
            ${p.penerimaan.map((t, n) => `<tr class="baris-klik" data-penerimaan="${n}"><td>ke-${n + 1}</td><td class="mono">${esc(t.nomor || '(draf)')}</td><td>${tgl(t.tanggal, false)}</td><td class="kanan">${t.items.reduce((s, i) => s + i.jumlah, 0)} pcs</td><td>${t.status === 'selesai' ? 'Sudah diposting' : 'Draf'}</td><td class="kanan"><button type="button" class="tombol kecil" data-penerimaan="${n}">Rincian</button></td></tr>`).join('')}
          </table></div>` : '<p class="redup">Belum ada barang yang datang.</p>'}</div>
          <div class="kartu"><h2>Tagihan untuk PO ini</h2>${p.tagihan.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Nomor</th><th>Tanggal</th><th class="kanan">Nilai</th><th class="kanan">Dibayar</th></tr>
            ${p.tagihan.map((t) => `<tr><td class="mono">${esc(t.nomor)}</td><td>${tgl(t.tanggal, false)}</td><td class="kanan">${rp(t.jumlah)}</td><td class="kanan">${rp(t.dibayar)}</td></tr>`).join('')}
          </table></div>` : '<p class="redup">Belum ada tagihan.</p>'}
            <p class="redup kecil-teks" style="margin:10px 0 0">Nilai barang yang sudah datang: <b>${rp(p.nilai_diterima)}</b> · sudah ditagih: <b>${rp(p.nilai_ditagih)}</b></p></div>
        </div>
        <p class="galat" id="galat-po" hidden></p>
        <div class="baris bilah-aksi-po">
          <button class="tombol" id="kembali-po">Kembali ke daftar</button>
          ${menuAksi('Proses', `${berjalan && boleh('barang-masuk') ? '<button class="tombol" id="terima-po">Catat barang datang</button>' : ''}
            ${p.status !== 'batal' && p.status !== 'draf' && boleh('tagihan-pemasok') ? '<button class="tombol" id="tagih-po">Catat tagihan</button>' : ''}
            ${!p.induk && ['dipesan', 'sebagian', 'selesai'].includes(p.status) ? '<button class="tombol" id="susulan-po">Buat PO susulan</button>' : ''}`, true)}
          ${menuAksi('Cetak', `<button class="tombol" id="cetak-po">Cetak PO</button>
            ${adaGabungan ? '<button class="tombol" id="gabungan-po">Faktur gabungan</button>' : ''}
            ${p.status !== 'draf' ? `<button class="tombol" data-pdf="semua">PDF ringkasan</button>
            <button class="tombol" data-pdf="sisa">PDF sisa</button>
            <button class="tombol" data-pdf="selisih">PDF sisa & selisih</button>` : ''}
            ${p.penerimaan.map((t, n) => `<button class="tombol" data-cetak-bm="${n}">Bukti barang masuk ke-${n + 1}</button>`).join('')}`)}
          ${p.status !== 'draf' ? menuAksi('Kirim WA', `<button class="tombol" id="wa-po">Gambar PO</button>
            ${adaGabungan ? '<button class="tombol" id="wa-gabungan-po">Gambar faktur gabungan</button>' : ''}`) : ''}
          ${menuAksi('Tutup', `${berjalan ? '<button class="tombol" id="tutup-po">Tutup PO</button>' : ''}
            ${p.status === 'dipesan' && admin ? '<button class="tombol merah" id="batal-po">Batalkan PO</button>' : ''}`)}
        </div>`;
      const galat = document.getElementById('galat-po');
      document.getElementById('kembali-po').onclick = tampilDaftar;
      for (const el of isi.querySelectorAll('[data-penerimaan]')) el.onclick = (e) => {
        e.stopPropagation();
        const n = Number(el.dataset.penerimaan);
        const t = p.penerimaan[n];
        bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Barang datang ke-${n + 1}</h2><div class="baris"><button type="button" class="tombol kecil" id="cetak-bm">Cetak</button><button type="button" class="tombol kecil" id="batal-dialog">Tutup</button></div></div>
          <p class="galat" id="galat-bm" hidden></p>
          <p class="redup">${esc(t.nomor || '(draf)')} · ${tgl(t.tanggal, false)} · ${t.status === 'selesai' ? 'Sudah diposting' : 'Draf'}</p>
          <div class="bungkus-tabel"><table><tr><th>No</th><th>Kode barang</th><th class="kanan">Jumlah datang</th></tr>
            ${t.items.map((i, k) => `<tr><td>${k + 1}</td><td>${kodeBerfoto(i.kode)}</td><td class="kanan">${i.jumlah}</td></tr>`).join('')}
            <tr><th colspan="2">Total</th><th class="kanan">${t.items.reduce((s, i) => s + i.jumlah, 0)}</th></tr></table></div>`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
        pasangAksi('cetak-bm', document.getElementById('galat-bm'), async () => cetakBuktiTerima(await api(`/terima/${t.id}`)));
      };
      const isiCetakPo = () => `${rincian}${tabelBarang(true)}${p.catatan ? `<p><b>Catatan:</b> ${esc(p.catatan)}</p>` : ''}
        <div class="ttd"><div>Dipesan oleh</div><div>Disetujui oleh</div><div>Pemasok</div></div>`;
      const namaGambar = (awal, nomor) => `${awal}-${String(nomor || 'draf').replace(/\//g, '-')}.png`;
      document.getElementById('cetak-po').onclick = () => cetakDokumenMilik(p.perusahaan_id, `Purchase Order ${p.nomor || ''}`, isiCetakPo());
      pasangAksi('wa-po', galat, () => kirimGambarDokumen(`Purchase Order ${p.nomor || ''}`, isiCetakPo(), p.perusahaan_id, namaGambar('PO', p.nomor)));
      const gabungan = async () => { const g = await api(`/po/${p.id}/gabungan`); return { g, judul: `Faktur Gabungan ${g.po[0].nomor}`, isi: isiFakturGabungan(g) }; };
      pasangAksi('gabungan-po', galat, async () => { const x = await gabungan(); cetakDokumenMilik(p.perusahaan_id, x.judul, x.isi); });
      pasangAksi('wa-gabungan-po', galat, async () => { const x = await gabungan(); await kirimGambarDokumen(x.judul, x.isi, p.perusahaan_id, namaGambar('Faktur-gabungan', x.g.po[0].nomor)); });
      for (const t of isi.querySelectorAll('[data-pdf]')) t.onclick = () => cetakPenerimaanPo(p, t.dataset.pdf);
      for (const b of isi.querySelectorAll('[data-cetak-bm]')) b.onclick = async () => {
        galat.hidden = true;
        try { cetakBuktiTerima(await api(`/terima/${p.penerimaan[Number(b.dataset.cetakBm)].id}`)); } catch (err) { galat.textContent = err.message; galat.hidden = false; }
      };
      const terima = document.getElementById('terima-po');
      if (terima) terima.onclick = () => { location.hash = `#/barang-masuk?po=${p.id}`; };
      const tagih = document.getElementById('tagih-po');
      if (tagih) tagih.onclick = () => { location.hash = `#/tagihan-pemasok?po=${p.id}`; };
      for (const a of isi.querySelectorAll('[data-buka-po]')) a.onclick = (e) => { e.preventDefault(); tampilSatu(a.dataset.bukaPo); };
      const susulan = document.getElementById('susulan-po');
      if (susulan) susulan.onclick = () => tampilForm(null, null, p);
      const tutup = document.getElementById('tutup-po');
      if (tutup) tutup.onclick = () => {
        bukaDialog(`<form id="form-tutup-po">
          <h2>Tutup PO ${esc(p.nomor)}</h2>
          <p class="redup">Barang datang belum pas dengan PO (sisa ${p.total_sisa}${p.total_lebih ? `, lebih ${p.total_lebih}` : ''}${p.luar_po.length ? `, ${p.luar_po.length} barang di luar PO` : ''}). Setelah ditutup, PO tidak menunggu barang lagi.</p>
          <fieldset><legend>Alasan</legend>
            <label class="centang"><input type="radio" name="alasan" value="Periode PO expired" required> Periode PO expired</label>
            <label class="centang"><input type="radio" name="alasan" value="PO selesai" required> PO selesai</label>
          </fieldset>
          <label>Catatan (opsional)<input name="catatan" maxlength="200" placeholder="misalnya: sisa 30 pasang tidak jadi dikirim"></label>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Tutup PO</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
        </form>`);
        document.getElementById('batal-dialog').onclick = tutupDialog;
        document.getElementById('form-tutup-po').onsubmit = async (ev) => {
          ev.preventDefault();
          try { await api(`/po/${p.id}/tutup`, { data: { alasan: ev.target.alasan.value, catatan: ev.target.catatan.value } }); tutupDialog(); await tampilSatu(p.id); } catch (err) { galatDiDialog(err); }
        };
      };
      pasangAksi('batal-po', galat, async () => {
        const alasan = await minta('Batalkan PO ini? Tulis alasannya:', { judul: 'Batalkan PO', ya: 'Batalkan', bahaya: true, wajib: true });
        if (!alasan) return;
        await api(`/po/${p.id}/batal`, { data: { alasan } });
        await tampilSatu(p.id);
      });
    };

    const idAju = parseInt(param.get('pengajuan'), 10);
    if (idAju) {
      history.replaceState(null, '', '#/purchase-order'); // supaya muat ulang tidak membuat PO kedua
      const aju = await api(`/pengajuan/${idAju}`);
      if (aju.status === 'disetujui') return tampilForm(null, aju);
    }
    await tampilDaftar();
  },
};
