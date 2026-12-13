// Laporan: Pembelian PO, Penjualan Kasir, Stok Masuk & Keluar, Penjualan Marketplace dalam satu halaman,
// dengan ekspor Excel (dari server), PDF (jendela cetak), dan gambar PNG. Tab mengikuti izin menu asal tiap laporan.

/** Tanggal lokal "YYYY-MM-DD". */
const tglLokal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Periode cepat: hari ini, minggu ini (Senin–Minggu), bulan ini (tanggal 1 – hari ini). */
function periodeCepat(jenis, kini = new Date()) {
  const hari = tglLokal(kini);
  if (jenis === 'minggu') {
    const senin = new Date(kini); senin.setDate(kini.getDate() - ((kini.getDay() + 6) % 7));
    const minggu = new Date(senin); minggu.setDate(senin.getDate() + 6);
    return { dari: tglLokal(senin), sampai: tglLokal(minggu) };
  }
  if (jenis === 'bulan') return { dari: `${hari.slice(0, 8)}01`, sampai: hari };
  return { dari: hari, sampai: hari };
}

/** Perusahaan yang sedang dibuka (kop cetak); kosong = semua perusahaan, kop memakai nama usaha. */
const perusahaanCetak = () => (typeof PERUSAHAAN_AKTIF !== 'undefined' && PERUSAHAAN_AKTIF ? Number(PERUSAHAAN_AKTIF) : undefined);

/** Nilai satu sel menurut formatnya. */
const isiSel = (v, format) => (v == null ? '' : format === 'rupiah' ? rp(v) : format === 'angka' ? (Number(v) || 0).toLocaleString('id-ID') : esc(v ?? ''));

/**
 * HTML laporan (ringkasan + rekap + rincian) — dipakai layar, PDF, dan gambar. `cetak` = tanpa kelas layar, semua
 * rincian buka-tutup terbuka; `terbuka` = kunci rincian yang dibuka di layar (lihat laporan-rincian.js).
 */
function htmlLaporan(l, cetak = false, terbuka = new Set()) {
  const bisaBuka = !cetak && BUKA_RINCI[l.jenis];
  const sel = (b, x, i) => `${bisaBuka && !Array.isArray(b) && i === 0 && punyaRincian(l, b) ? `${tombolBuka(kunciInduk(l, b), terbuka.has(kunciInduk(l, b)))} ` : ''}${isiSel(Array.isArray(b) ? b[i] : b[x.kunci], x.format)}`;
  const anak = (b, kolom) => (Array.isArray(b) ? '' : htmlAnakBaris(l, b, { cetak, terbuka, kolom: kolom.length }));
  const tabel = (kolom, baris) => `<div class="bungkus-tabel"><table><tr>${kolom.map((x) => `<th class="${x.format === 'teks' ? '' : 'kanan'}">${esc(x.judul)}</th>`).join('')}</tr>
    ${baris.map((b) => `<tr>${kolom.map((x, i) => `<td class="${x.format === 'teks' ? '' : 'kanan'}">${sel(b, x, i)}</td>`).join('')}</tr>${anak(b, kolom)}`).join('')}</table></div>`;
  const ringkas = cetak
    ? `<table>${l.ringkasan.map((r) => `<tr><th>${esc(r.label)}</th><td class="kanan">${isiSel(r.nilai, r.format)}</td></tr>`).join('')}</table>`
    : `<div class="kisi">${l.ringkasan.map((r) => `<div class="angka"><b>${isiSel(r.nilai, r.format)}</b><span>${esc(r.label)}</span></div>`).join('')}</div>`;
  return `${cetak ? `<p>${l.snapshot ? `Keadaan per <b>${esc(l.periode.dari)}</b>` : `Periode <b>${esc(l.periode.dari)}</b> s/d <b>${esc(l.periode.sampai)}</b>`}${l.saring ? ` · ${esc(l.saring)}` : ''} · dibuat ${esc(l.dicetak)}</p>` : ''}
    ${ringkas}
    ${l.catatan ? `<p class="redup kecil-teks">${esc(l.catatan)}</p>` : ''}
    ${l.rekap && l.rekap.baris.length ? `<h3>${esc(l.rekap.judul)}</h3>${tabel(l.rekap.kolom, l.rekap.baris)}` : ''}
    <h3>Rincian (${l.total_baris})${bisaBuka && l.nota && l.nota.length ? ' <span class="aksi-rinci"><button type="button" class="tombol kecil" data-semua="buka">Buka Semua</button><button type="button" class="tombol kecil" data-semua="tutup">Tutup Semua</button></span>' : ''}</h3>
    ${l.baris.length ? tabel(l.kolom, l.baris) : '<p class="redup">Tidak ada data di periode ini.</p>'}
    ${l.nota_terpotong ? '<p class="redup kecil-teks">Rincian barang terpotong; perkecil periodenya untuk rincian lengkap.</p>' : ''}
    ${l.terpotong ? `<p class="redup kecil-teks">Menampilkan ${l.dimuat ?? l.baris.length} dari ${l.total_baris} baris. Excel memuat ${l.total_baris > 20000 ? 'hingga 20.000' : 'semua'} baris.</p>` : ''}`;
}

const NAMA_KELOMPOK_LAPORAN = { inventaris: 'Inventaris', pembelian: 'Pembelian', marketplace: 'Penjualan Marketplace', offline: 'Penjualan Offline' };

HAL.laporan = {
  urutan: 0,
  async muat(isi, param) {
    const kelompok = Object.hasOwn(NAMA_KELOMPOK_LAPORAN, param && param.get('kelompok')) ? param.get('kelompok') : 'inventaris';
    const judulHalaman = `Laporan ${NAMA_KELOMPOK_LAPORAN[kelompok]}`;
    const tab = await api(`/laporan?kelompok=${kelompok}`);
    if (!tab.length) { isi.innerHTML = `${kepala(judulHalaman, '')}<p class="redup">Akun ini belum punya akses ke laporan di kelompok ini.</p>`; return; }
    // Filter kelompok ini: toko (marketplace / offline), pelanggan (offline), pemasok (pembelian). Kosong = semua.
    const pilihan = kelompok === 'inventaris' ? {} : await api(`/laporan/pilihan?kelompok=${kelompok}`);
    const st = { jenis: tab[0].kunci, cepat: 'hari', ...periodeCepat('hari'), toko: '', pemasok: '', pelanggan: '' };
    const pilihSelect = (kunci, label, daftar, nama) => (daftar ? `<label style="flex:0 1 200px">${label}<select data-filter="${kunci}"><option value="">Semua ${label.toLowerCase()}</option>
      ${daftar.map((x) => `<option value="${x.id}">${esc(nama(x))}</option>`).join('')}</select></label>` : '');
    let data = null;
    isi.innerHTML = `
      ${kepala(judulHalaman, 'Ringkasan untuk pemilik, rincian untuk admin. Ekspor ke Excel, atau simpan sebagai PDF / gambar.')}
      <div class="saring" id="tab-laporan">${tab.map((t) => `<button type="button" data-jenis="${t.kunci}">${esc(t.judul)}</button>`).join('')}</div>
      <div class="baris" style="margin:12px 0;align-items:flex-end">
        <span id="ket-snapshot" class="redup" hidden>Keadaan saat ini (tanpa periode)</span>
        <div class="saring" id="periode-laporan">${[['hari', 'Hari ini'], ['minggu', 'Minggu ini'], ['bulan', 'Bulan ini']].map(([k, n]) => `<button type="button" data-cepat="${k}">${n}</button>`).join('')}</div>
        <label style="flex:0 0 160px" data-periode>Dari<input type="date" id="dari-laporan"></label>
        <label style="flex:0 0 160px" data-periode>Sampai<input type="date" id="sampai-laporan"></label>
        <a class="tombol" id="excel-laporan">Excel</a>
        <button type="button" class="tombol" id="pdf-laporan">PDF</button>
        <button type="button" class="tombol" id="gambar-laporan">Gambar</button>
      </div>
      ${pilihan.toko || pilihan.pemasok || pilihan.pelanggan ? `<div class="baris" style="margin:0 0 12px;align-items:flex-end">
        ${pilihSelect('toko', 'Toko', pilihan.toko, (t) => (kelompok === 'marketplace' ? `${t.nama} (${t.marketplace})` : t.nama))}
        ${pilihSelect('pemasok', 'Pemasok', pilihan.pemasok, (p) => p.nama)}
        ${pilihan.pelanggan ? '<label style="flex:0 1 240px">Pelanggan<span style="position:relative;display:block"><input id="pelanggan-laporan" placeholder="Semua pelanggan · cari nama / HP, Enter"></span></label>' : ''}
      </div>` : ''}
      <p class="galat" id="galat-laporan" hidden></p>
      <div class="kartu" id="isi-laporan"><p class="redup">Memuat…</p></div>`;
    const dari = document.getElementById('dari-laporan');
    const sampai = document.getElementById('sampai-laporan');
    const galat = document.getElementById('galat-laporan');
    const kueri = () => new URLSearchParams({ dari: st.dari, sampai: st.sampai, ...(perusahaanCetak() ? { perusahaan: perusahaanCetak() } : {}),
      ...Object.fromEntries(['toko', 'pemasok', 'pelanggan'].filter((k) => st[k]).map((k) => [k, st[k]])) });
    const judulCetak = () => `Laporan ${data.judul}`;
    const namaBerkas = (ext) => `${data.nama_berkas}.${ext}`;

    const terbuka = new Set(); // rincian yang dibuka di layar; dikosongkan tiap ganti tab / filter
    const nomorMuat = ++HAL.laporan.urutan; // halaman / tab lain dibuka selagi menunggu → jawaban lama dibuang
    let urutanTab = 0;
    const masihBerlaku = (n) => n === urutanTab && nomorMuat === HAL.laporan.urutan;
    const muat = async () => {
      const n = ++urutanTab;
      terbuka.clear();
      for (const b of document.querySelectorAll('#tab-laporan button')) b.classList.toggle('aktif', b.dataset.jenis === st.jenis);
      for (const b of document.querySelectorAll('#periode-laporan button')) b.classList.toggle('aktif', b.dataset.cepat === st.cepat);
      dari.value = st.dari; sampai.value = st.sampai;
      // Laporan "keadaan saat ini" (Posisi Stok, Stok Menipis) tidak memakai periode.
      const snapshot = (tab.find((t) => t.kunci === st.jenis) || {}).snapshot;
      document.getElementById('periode-laporan').hidden = !!snapshot;
      for (const el of document.querySelectorAll('[data-periode]')) el.hidden = !!snapshot;
      document.getElementById('ket-snapshot').hidden = !snapshot;
      document.getElementById('excel-laporan').href = `/api/laporan/${st.jenis}/excel?${kueri()}`;
      galat.hidden = true;
      try {
        const hasil = await api(`/laporan/${st.jenis}?${kueri()}`);
        if (!masihBerlaku(n)) return;
        data = hasil;
        gambarLaporan();
      } catch (e) { if (masihBerlaku(n)) { data = null; galat.textContent = e.message; galat.hidden = false; } }
    };
    // Rincian di layar dibagi per halaman; PDF / gambar tetap memuat semua baris yang dimuat.
    const gambarLaporan = () => {
      const pg = potongLayar('laporan', data.baris, gambarLaporan);
      document.getElementById('isi-laporan').innerHTML = htmlLaporan({ ...data, baris: pg.baris, dimuat: data.baris.length }, false, terbuka) + pg.html;
      pg.pasang();
    };
    document.getElementById('tab-laporan').onclick = (e) => { const j = e.target.dataset.jenis; if (j) { st.jenis = j; muat(); } };
    document.getElementById('periode-laporan').onclick = (e) => { const c = e.target.dataset.cepat; if (c) { Object.assign(st, { cepat: c }, periodeCepat(c)); muat(); } };
    const ubahTanggal = () => { if (dari.value && sampai.value) { Object.assign(st, { cepat: '', dari: dari.value, sampai: sampai.value }); muat(); } };
    dari.onchange = ubahTanggal; sampai.onchange = ubahTanggal;
    for (const el of document.querySelectorAll('[data-filter]')) el.onchange = () => { st[el.dataset.filter] = el.value; muat(); };
    const isiPelanggan = document.getElementById('pelanggan-laporan');
    if (isiPelanggan) {
      const daftar = pelangganUntukCari(pilihan.pelanggan);
      pasangCariBarang(isiPelanggan, { kosong: 'Pelanggan tidak ditemukan.', barang: () => daftar, pilih: (p) => { isiPelanggan.value = p.kode; st.pelanggan = p.id; muat(); } });
      isiPelanggan.addEventListener('input', () => { if (st.pelanggan) { st.pelanggan = ''; muat(); } }); // diubah / dikosongkan = kembali ke semua pelanggan
    }
    // PDF dan Gambar sama-sama membuka pratinjau cetak (semua rincian terbuka); PNG disimpan dari pratinjau.
    const pratinjau = () => { if (data) cetakDokumen(judulCetak(), htmlLaporan(data, true), perusahaanCetak(), { namaFile: namaBerkas('png') }); };
    document.getElementById('pdf-laporan').onclick = pratinjau;
    document.getElementById('gambar-laporan').onclick = pratinjau;
    document.getElementById('isi-laporan').onclick = (e) => {
      const t = e.target.closest('[data-buka], [data-semua]');
      if (!t || !data) return;
      if (t.dataset.semua === 'buka') for (const k of semuaKunciRincian(data)) terbuka.add(k);
      else if (t.dataset.semua === 'tutup') terbuka.clear();
      else if (terbuka.has(t.dataset.buka)) terbuka.delete(t.dataset.buka);
      else terbuka.add(t.dataset.buka);
      gambarLaporan();
    };
    await muat();
  },
};
