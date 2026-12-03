HAL.beranda = {
  async muat(isi) {
    const [r0, stokData, terbaru] = await Promise.all([
      segarkanAngkaRetur(),
      api('/stok').catch(() => ({ ringkas: {} })),
      api('/order').catch(() => ({ baris: [] })),
    ]);
    const r = r0 || await api('/ringkasan');
    const stok = stokData.ringkas;
    const s = r.status;
    const harian = r.harian || [];

    // ---------- Peringatan ----------
    const peringatan = [];
    if (r.perluTarikPaket) {
      peringatan.push(`<div class="peringatan merah"><div><b>${r.perluTarikPaket} pesanan batal</b> padahal barangnya sudah diambil / dipacking. Tarik barangnya dan scan di tab "Paket Sisa (Cancel)" supaya tidak ikut terkirim.</div><a class="tombol kecil" href="#/pesanan?khusus=tarik_paket">Lihat daftarnya</a></div>`);
    }
    if (stok.kurang || stok.minus) {
      peringatan.push(`<div class="peringatan merah"><div><b>Stok kurang:</b> ${stok.kurang || 0} barang tidak cukup untuk orderan masuk${stok.minus ? `, ${stok.minus} barang stoknya minus` : ''}.</div><a class="tombol kecil" href="#/stok">Buka Stok Gudang</a></div>`);
    } else if (stok.menipis) {
      peringatan.push(`<div class="peringatan kuning"><div><b>${stok.menipis} barang</b> stoknya menipis.</div><a class="tombol kecil" href="#/stok">Buka Stok Gudang</a></div>`);
    }
    for (const teks of (r.peringatanDesty || [])) {
      peringatan.push(`<div class="peringatan merah"><div><b>Sambungan Desty:</b> ${esc(teks)}</div>${SAYA.peran === 'admin' ? '<a class="tombol kecil" href="#/desty">Buka Sambungan Desty</a>' : '<a class="tombol kecil" href="#/unggah">Upload Order</a>'}</div>`);
    }
    for (const teks of (r.peringatanRetur || [])) {
      peringatan.push(`<div class="peringatan kuning"><div><b>Retur di marketplace:</b> ${esc(teks)}</div><a class="tombol kecil" href="#/retur">Buka Retur</a></div>`);
    }
    if (r.perluDiajukan) {
      peringatan.push(`<div class="peringatan kuning"><div><b>${r.perluDiajukan} pesanan</b> sudah lama dikirim tapi belum cair / barang retur tidak kunjung datang. Disarankan <b>ajukan ke marketplace</b>.</div><a class="tombol kecil" href="#/pesanan?khusus=perlu_diajukan">Lihat daftarnya</a></div>`);
    }
    if (!r.total) {
      peringatan.push('<div class="peringatan biru"><div>Belum ada data. Mulai dengan meng-upload file orderan dari Shopee / TikTok.</div><a class="tombol kecil utama" href="#/unggah">Upload Order</a></div>');
    }

    // ---------- Sapaan ----------
    const sekarang = new Date();
    const jam = sekarang.getHours();
    const waktu = jam < 11 ? 'pagi' : jam < 15 ? 'siang' : jam < 18 ? 'sore' : 'malam';
    const tanggal = sekarang.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const unggah = (u) => (u ? `${tgl(u.pada)} (${namaMp(u.marketplace)}${u.toko ? ` · ${esc(u.toko)}` : ''})` : 'belum pernah');

    // ---------- Kartu angka ----------
    const hariIni = harian.length ? harian[harian.length - 1] : { shopee: 0, tiktok: 0 };
    const kpi = (nama, warna, label, nilai, cip, kelasCip, tautan, garis = '') => `
      <a href="${tautan}">
        <div class="atas-kpi"><div class="ikon ${warna}">${ikon(nama)}</div>${cip ? `<span class="cip ${kelasCip}">${cip}</span>` : ''}</div>
        <div class="label">${label}</div>
        <div class="bawah-kpi"><div class="nilai">${nilai}</div>${garis}</div>
      </a>`;

    // ---------- Alur gudang ----------
    const alur = [
      ['1', 'Orderan masuk', s.masuk, 'linear-gradient(135deg,#7c6cff,#5b4bff)', '#7c6cff', '#fff', 'masuk'],
      ['2', 'Ambil barang', s.ambil, 'linear-gradient(135deg,#ffb86b,#f59331)', '#ffb86b', '#2a1500', 'ambil'],
      ['3', 'QC & packing', s.packing, 'linear-gradient(135deg,#4f8bff,#2f6bff)', '#4f8bff', '#fff', 'packing'],
      ['4', 'Siap kirim', s.siap_kirim, 'linear-gradient(135deg,#22d3ee,#0ea5c4)', '#22d3ee', '#04222b', 'siap_kirim'],
    ];
    const maksAlur = Math.max(1, ...alur.map((a) => a[2]));

    // ---------- Pesanan terbaru ----------
    const warnaPetak = ['w-kuning', 'w-biru', 'w-hijau', 'w-ungu', 'w-merah'];
    const singkat = (teks) => String(teks || '?').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).slice(0, 2).map((k) => k[0]).join('').toUpperCase() || '?';
    const barisTerbaru = terbaru.baris.slice(0, 6);

    // Direktur / admin di tampilan "Semua perusahaan": angka tiap perusahaan berdampingan.
    let kartuPerusahaan = '';
    if (typeof semuaPerusahaanDibuka === 'function' && semuaPerusahaanDibuka()) {
      const rp4 = await api('/ringkasan-perusahaan').catch(() => null);
      if (rp4 && rp4.perusahaan.length > 1) {
        const uang = (n) => (n === null || n === undefined ? '-' : (n < 0 ? `(${rp(-n)})` : rp(n)));
        kartuPerusahaan = `<div class="kartu"><h2 style="margin-top:0">Semua perusahaan · bulan ini</h2>
          <div class="bungkus-tabel"><table>
            <tr><th>Perusahaan</th><th class="kanan">Toko</th><th class="kanan">Pesanan belum beres</th><th class="kanan">Sedang dikirim</th><th class="kanan">Penjualan cair</th><th class="kanan">Laba usaha</th><th class="kanan">Nilai stok</th><th class="kanan">Kas &amp; bank</th><th></th></tr>
            ${rp4.perusahaan.map((p) => `<tr><td><b>${esc(p.nama)}</b></td><td class="kanan">${p.toko}</td><td class="kanan">${p.belumBeres}</td><td class="kanan">${p.dikirim}</td>
              <td class="kanan">${uang(p.penjualan)}</td><td class="kanan"><b class="${p.laba < 0 ? 'galat' : ''}">${uang(p.laba)}</b></td><td class="kanan">${uang(p.nilaiStok)}</td><td class="kanan">${uang(p.kas)}</td>
              <td class="kanan"><button class="tombol kecil" data-buka-perusahaan="${p.id}">Buka</button></td></tr>`).join('')}
          </table></div>
          ${rp4.antar.length ? `<p style="margin:10px 0 0">${rp4.antar.map((a) => `<span class="lencana s-dikirim">${esc(a.debitur)} berhutang ${rp(a.jumlah)} ke ${esc(a.kreditur)}</span>`).join(' ')} <a href="#/antar-perusahaan">Lihat rincian</a></p>` : ''}
          <p class="redup kecil-teks" style="margin:8px 0 0">Laporan gabungan lengkap ada di <a href="#/laporan-keuangan">Laporan Keuangan</a>, tab Gabungan.</p>
        </div>`;
      }
    }

    isi.innerHTML = `${kartuPerusahaan}
      <div class="sapa">
        <div>
          <h1>Selamat ${waktu}, ${esc(SAYA.nama)}</h1>
          <div class="redup">${esc(tanggal)} · upload order terakhir: ${unggah(r.unggahOrderTerakhir)}</div>
        </div>
        <div class="baris">
          <a class="tombol" href="#/unggah">Upload order</a>
          <a class="tombol utama" href="#/scan">Buka Scan Gudang</a>
        </div>
      </div>
      ${peringatan.join('')}

      <div class="kpi">
        ${kpi('tas', 'w-ungu', 'Orderan masuk, belum diproses', s.masuk, `${hariIni.shopee + hariIni.tiktok} pesanan hari ini`, 'w-ungu', '#/pesanan?status=masuk', garisKecil(harian.map((h) => h.shopee + h.tiktok), '#9d92ff'))}
        ${kpi('truk', 'w-biru', 'Siap kirim, menunggu kurir', s.siap_kirim, `${r.siapHariIni} hari ini`, 'w-biru', '#/pesanan?status=siap_kirim')}
        ${kpi('uang', 'w-hijau', 'Uang sudah cair', rp(r.nilaiCair), `${s.selesai} pesanan`, 'w-hijau', '#/pesanan?status=selesai')}
        ${kpi('retur', 'w-merah', 'Retur', s.retur, r.returMenunggu ? `${r.returMenunggu} belum datang` : `${r.returBaik} baik · ${r.returRijek} rijek`, r.returMenunggu ? 'w-kuning' : 'w-merah', '#/retur')}
      </div>

      <div class="baris-kartu">
        <section class="kartu lebar-2" aria-label="Orderan 7 hari terakhir">
          <div class="kepala-kartu">
            <div><h2>Orderan 7 hari terakhir</h2><div class="redup kecil-teks">${harian.reduce((n, h) => n + h.shopee + h.tiktok, 0)} pesanan, menurut tanggal pesanan dibuat</div></div>
            <div class="legenda"><span><i style="background:#ffb86b"></i>Shopee</span><span><i style="background:#22d3ee"></i>TikTok</span></div>
          </div>
          ${grafikOrderan(harian)}
        </section>
        <section class="kartu lebar-1" aria-label="Alur gudang">
          <h2>Alur gudang sekarang</h2>
          ${alur.map(([no, nama, jumlah, latar, warna, teks, status]) => `
            <a class="tahap" href="#/pesanan?status=${status}">
              <div class="bulat" style="background:${latar};color:${teks};box-shadow:0 0 0 5px ${warna}2e">${no}</div>
              <div class="isi-tahap">${nama}<div class="rel"><div style="width:${Math.round((jumlah / maksAlur) * 100)}%;background:${warna}"></div></div></div>
              <div class="jumlah">${jumlah}</div>
            </a>`).join('')}
          <p class="redup kecil-teks" style="margin:16px 0 0">Hari ini: ${r.ambilHariIni} diambil · ${r.packingHariIni} masuk QC &amp; packing · ${r.siapHariIni} siap kirim</p>
        </section>
      </div>

      <div class="cip-kecil">
        <a href="#/pesanan?status=dikirim">Dikirim, belum cair<b>${s.dikirim}</b></a>
        <a href="#/pesanan?status=dikirim">Nilai belum cair<b>${rp(r.nilaiBelumCair)}</b></a>
        <a href="#/pesanan?status=batal">Cancel<b>${s.batal}</b></a>
        <a href="#/pesanan?status=belum_bayar">Belum bayar<b>${s.belum_bayar}</b></a>
        <a href="#/pesanan?khusus=perlu_diajukan">Perlu diajukan<b>${r.perluDiajukan}</b></a>
        <a href="#/pesanan?khusus=klaim">Sedang diajukan<b>${r.sedangDiajukan}</b></a>
      </div>

      <div class="baris-kartu">
        <section class="kartu lebar-2" aria-label="Pesanan terbaru">
          <div class="kepala-kartu"><h2>Pesanan terbaru</h2><a href="#/pesanan" style="font-weight:600;text-decoration:none">Lihat semua</a></div>
          ${barisTerbaru.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Barang</th><th>Toko</th><th>Resi</th><th class="kanan">Nilai</th><th>Status</th></tr>
            ${barisTerbaru.map((o, i) => `<tr class="bisa-klik" data-id="${o.id}">
              <td><div class="kotak-barang"><div class="petak ${warnaPetak[i % warnaPetak.length]}">${esc(singkat(o.barang))}</div><div>${esc(o.barang || '-')}</div></div></td>
              <td>${lencanaMp(o.marketplace, o.toko)}</td>
              <td class="mono">${esc(o.resi || 'belum ada resi')}</td>
              <td class="kanan">${rp(o.total)}</td>
              <td>${lencanaStatus(o)}</td>
            </tr>`).join('')}
          </table></div>` : '<p class="redup">Belum ada pesanan.</p>'}
        </section>
        <section class="kartu lebar-1" aria-label="Per toko">
          <h2>Per toko</h2>
          ${r.perToko.length ? r.perToko.map((m) => `
            <a class="tahap" href="#/pesanan?toko=${m.toko_id || 'kosong'}" style="margin-top:12px">
              <div class="isi-tahap">${lencanaMp(m.marketplace, m.toko || 'tanpa toko')}
                <div class="redup kecil-teks" style="font-weight:400;margin-top:6px">${m.masuk} masuk · ${m.ambil + m.packing + m.siap_kirim} diproses · ${m.dikirim} dikirim · ${m.selesai} selesai · ${m.retur} retur</div>
              </div>
              <div class="jumlah">${m.jumlah}</div>
            </a>`).join('') : '<p class="redup">Belum ada data.</p>'}
          <p class="redup kecil-teks" style="margin:16px 0 0">Upload pencairan terakhir: ${unggah(r.unggahPencairanTerakhir)}</p>
        </section>
      </div>`;

    const tabel = isi.querySelector('[aria-label="Pesanan terbaru"]');
    // Tombol "Buka" di kartu semua perusahaan: pindah ke tampilan perusahaan itu.
    for (const t of isi.querySelectorAll('[data-buka-perusahaan]')) {
      t.onclick = () => { try { localStorage.setItem('dpo_perusahaan', t.dataset.bukaPerusahaan); } catch (err) { /* abaikan */ } location.reload(); };
    }
    tabel.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (tr) bukaRincianPesanan(tr.dataset.id, () => HAL.beranda.muat(isi));
    });
  },
};
