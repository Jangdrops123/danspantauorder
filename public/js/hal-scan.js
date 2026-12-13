// Scan resi di gudang, 4 tahap. Alat scan barcode bekerja seperti keyboard:
// mengetik nomor resi lalu menekan Enter.
// `ucap(barang)` = kalimat yang disebutkan saat scan berhasil; `barang` = SKU / variasi pesanan itu.
const TAHAP_SCAN = {
  ambil: {
    tab: '1. Ambil Barang',
    judul: 'Scan untuk mengambil barang',
    keterangan: 'Scan resi orderan masuk. Barang yang harus diambil muncul dan disebutkan, lalu pesanan pindah ke "Ambil barang".',
    ok: 'AMBIL BARANG INI', kelas: 'ok',
    ucap: (barang) => barang,
    menunggu: (m) => `Orderan masuk yang belum diambil: ${m.masuk}`,
  },
  packing: {
    tab: '2. QC & Packing',
    judul: 'Scan untuk QC & packing',
    keterangan: 'Scan resi yang barangnya sudah diambil. Pesanan pindah ke "QC & packing".',
    ok: 'SIAP UNTUK QC & PACKING', kelas: 'ok',
    ucap: (barang) => `${barang}. Siap untuk Q C dan packing`,
    menunggu: (m) => `Barang sudah diambil, menunggu QC & packing: ${m.ambil}`,
  },
  siap: {
    tab: '3. Siap Kirim',
    judul: 'Scan paket yang sudah selesai dipacking',
    keterangan: 'Scan resi paket yang sudah rapi. Pesanan pindah ke "Siap kirim" dan menunggu kurir datang.',
    ok: 'SIAP KIRIM', kelas: 'ok',
    ucap: (barang) => `${barang}. Siap kirim`,
    menunggu: (m) => `Masih di QC & packing: ${m.packing}`,
  },
  batal: {
    tab: '4. Paket Sisa (Cancel)',
    judul: 'Scan paket yang TIDAK diambil kurir',
    keterangan: 'Setelah kurir selesai mengambil, scan paket yang tersisa (dibatalkan pembeli). Pesanan pindah ke "Cancel".',
    ok: 'CANCEL — KEMBALIKAN BARANG KE STOK', kelas: 'tolak',
    ucap: (barang) => `Cancel. ${barang}`,
    menunggu: (m) => `Paket siap kirim yang menunggu kurir: ${m.siap_kirim}`,
  },
};

// Warna, judul, penjelasan, dan ucapan untuk hasil scan yang bukan "ok".
const HASIL_SCAN = {
  sudah: ['awas', 'SUDAH PERNAH DI-SCAN DI TAHAP INI', 'Paket ini sudah di-scan sebelumnya di tahap ini.', 'Sudah pernah discan. '],
  batal: ['tolak', 'JANGAN DIPROSES — PESANAN BATAL', 'Pesanan ini sudah dibatalkan. Kalau barangnya sudah telanjur diambil atau dipacking, scan di tab "Paket Sisa (Cancel)".', 'Jangan diproses. Pesanan batal. '],
  retur: ['tolak', 'JANGAN DIPROSES — PESANAN RETUR', 'Pesanan ini berstatus retur. Kalau ini barang retur yang datang, scan di menu Retur.', 'Jangan diproses. Pesanan retur. '],
  selesai: ['awas', 'PESANAN INI SUDAH SELESAI', 'Uang pesanan ini sudah cair. Periksa lagi, mungkin salah paket.', 'Pesanan ini sudah selesai. '],
  belum_bayar: ['tolak', 'BELUM DIBAYAR', 'Pesanan ini belum dibayar pembeli. Jangan diproses dulu.', 'Belum dibayar. '],
  sudah_dikirim: ['awas', 'MENURUT MARKETPLACE SUDAH DIKIRIM', 'Di file marketplace pesanan ini sudah berstatus dikirim. Periksa lagi paketnya.', 'Sudah dikirim. '],
  lompat: ['tolak', 'BELUM LEWAT TAHAP SEBELUMNYA', 'Pesanan ini belum di-scan di tab sebelumnya. Urutannya: 1. Ambil Barang → 2. QC & Packing → 3. Siap Kirim.', 'Belum lewat tahap sebelumnya. '],
  sku_belum_terdaftar: ['tolak', 'SKU BELUM DIDAFTARKAN ADMIN', 'Barang di pesanan ini belum terdaftar, jadi stoknya belum bisa dipotong. Minta Admin memprosesnya di Stok > SKU Menunggu, lalu scan lagi.', 'SKU belum terdaftar. '],
  belum_diproses: ['awas', 'PAKET INI BELUM PERNAH DIPROSES', 'Pesanan ini belum pernah di-scan di tab 1 sampai 3, jadi seharusnya tidak ada paketnya. Periksa lagi resinya.', 'Belum pernah diproses. '],
};

HAL.scan = {
  async muat(isi) {
    let tahap = 'ambil';
    try { tahap = TAHAP_SCAN[localStorage.getItem('dpo_tahap')] ? localStorage.getItem('dpo_tahap') : 'ambil'; } catch (e) { /* abaikan */ }

    isi.innerHTML = `
      ${kepala('Scan Gudang', 'Pilih tahapnya, lalu scan barcode resi (atau ketik nomor resi / nomor pesanan lalu Enter).')}
      <div class="saring tab-besar" id="tab-tahap">
        ${Object.entries(TAHAP_SCAN).map(([k, t]) => `<button data-tahap="${k}">${t.tab}</button>`).join('')}
      </div>
      <div class="scan-dua" id="scan-dua">
        <div>
          <p id="ket-tahap" class="redup"></p>
          <form class="kotak-scan" id="form-scan">
            <input id="kode-scan" autocomplete="off" autocapitalize="off" spellcheck="false">
          </form>
          <div id="suara-scan"></div>
          <div id="hasil-scan"></div>
          <div id="kurir-ambil"></div>
          <div class="kartu"><h2 id="judul-hari-ini"></h2><div id="daftar-hari-ini"></div></div>
        </div>
        <div class="kolom-kamera" id="kamera-scan" hidden></div>
      </div>`;

    const input = document.getElementById('kode-scan');
    const hasil = document.getElementById('hasil-scan');
    const kotakKurir = document.getElementById('kurir-ambil');
    const fokus = () => { if (!document.getElementById('dialog').open) input.focus(); };
    pasangPilihanSuara(document.getElementById('suara-scan'));
    // Video bukti hanya direkam di tab QC & Packing.
    const kotakKamera = document.getElementById('kamera-scan');
    Kamera.pasang(kotakKamera, { jenis: 'packing' });

    const muatDaftar = async () => {
      const d = await api(`/scan/tahap/${tahap}`);
      const t = TAHAP_SCAN[tahap];
      document.getElementById('judul-hari-ini').textContent = `Di-scan hari ini di tahap ini: ${d.jumlah} paket · ${t.menunggu(d.menunggu)}`;
      document.getElementById('daftar-hari-ini').innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Jam</th><th>Toko</th><th>Resi</th><th>Barang</th><th>Oleh</th><th></th></tr>
        ${d.baris.map((b) => `<tr>
          <td>${esc(String(b.pada).slice(11, 16))}</td><td>${lencanaMp(b.marketplace, b.toko)}</td>
          <td class="mono">${esc(b.resi || b.no_pesanan)}</td><td>${esc(b.barang)}</td><td>${esc(b.oleh)}</td>
          <td><button class="tombol kecil" data-batal="${b.id}">Batalkan</button></td>
        </tr>`).join('')}
      </table></div>` : '<p class="redup">Belum ada.</p>';

      // Khusus tab paket sisa: tombol "kurir sudah ambil" per kurir.
      kotakKurir.innerHTML = tahap === 'batal' && d.siapPerKurir.length ? `<div class="kartu">
        <h2>Kurir sudah mengambil paket?</h2>
        <p class="kecil-teks redup">Urutannya: kurir selesai mengambil → scan dulu semua paket sisa di atas → baru tekan tombol kurirnya. Paket siap kirim milik kurir itu akan pindah ke "Dikirim".</p>
        <div class="baris">${d.siapPerKurir.map((k) => `<button class="tombol" data-kurir="${esc(k.kurir)}" data-jumlah="${k.jumlah}">${esc(k.kurir)} sudah ambil (${k.jumlah} paket)</button>`).join('')}</div>
      </div>` : '';
    };

    const pilihTahap = async (baru) => {
      tahap = baru;
      try { localStorage.setItem('dpo_tahap', tahap); } catch (e) { /* abaikan */ }
      for (const b of document.querySelectorAll('#tab-tahap button')) b.classList.toggle('aktif', b.dataset.tahap === tahap);
      document.getElementById('ket-tahap').textContent = TAHAP_SCAN[tahap].keterangan;
      input.placeholder = `${TAHAP_SCAN[tahap].judul}…`;
      hasil.innerHTML = '';
      Kamera.selesai();
      kotakKamera.hidden = tahap !== 'packing';
      document.getElementById('scan-dua').classList.toggle('satu', kotakKamera.hidden); // tanpa kamera: satu kolom penuh
      await muatDaftar();
      fokus();
    };

    document.getElementById('tab-tahap').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) pilihTahap(b.dataset.tahap);
    });

    document.getElementById('form-scan').addEventListener('submit', async (e) => {
      e.preventDefault();
      const kode = input.value.trim();
      input.value = '';
      if (!kode) return;
      // Resi berikutnya di-scan = paket sebelumnya selesai: rekamannya ditutup dan disimpan.
      if (tahap === 'packing') Kamera.selesai();
      try {
        const d = await api('/scan/tahap', { data: { kode, tahap } });
        if (d.hasil === 'tidak_ditemukan') {
          bunyi('tolak');
          ucapkan('Resi tidak dikenal');
          hasil.innerHTML = `<div class="hasil-scan tolak"><div class="judul-hasil">RESI TIDAK DIKENAL</div>
            <p><span class="mono">${esc(d.kode)}</span> tidak ada di data. Mungkin file orderan hari ini belum di-upload, atau yang di-scan bukan barcode resi.</p></div>`;
        } else {
          const o = d.order;
          const t = TAHAP_SCAN[tahap];
          let kelas; let judul; let pesan = '';
          if (d.hasil === 'ok') {
            [kelas, judul] = [t.kelas, t.ok];
            bunyi(tahap === 'batal' ? 'awas' : 'ok');
            const barang = teksBarang(o.items);
            // Di tab Ambil Barang, rak disebut lebih dulu supaya petugas langsung tahu harus ke mana.
            const rak = tahap === 'ambil' ? [...new Set(o.items.map((it) => it.lokasi).filter(Boolean))].join(', ').replace(/\?/g, 'belum ada rak').replace(/[-/._]/g, ' ') : '';
            if (barang) ucapkan(`${rak ? `Rak ${rak}. ` : ''}${t.ucap(barang)}`);
            if (tahap === 'packing') Kamera.mulai(o);
          } else {
            let ucap;
            [kelas, judul, pesan, ucap] = HASIL_SCAN[d.hasil] || HASIL_SCAN.sudah;
            if (d.sku && d.sku.length) pesan = `SKU ${d.sku.join(', ')} belum didaftarkan Admin. Minta Admin memprosesnya di Stok > SKU Menunggu, lalu scan lagi.`;
            bunyi(kelas === 'awas' ? 'awas' : 'tolak');
            ucapkan(d.hasil === 'sudah' ? ucap + teksBarang(o.items) : ucap);
          }
          hasil.innerHTML = `<div class="hasil-scan ${kelas}">
            <div class="judul-hasil">${esc(judul)}</div>
            ${pesan ? `<p>${esc(pesan)}</p>` : ''}
            <div>${lencanaMp(o.marketplace, o.toko)} ${lencanaStatus(o)} <span class="mono">Resi ${esc(o.resi || '-')}</span> · <span class="mono">Pesanan ${esc(o.no_pesanan)}</span> · ${esc(o.kurir || '')}</div>
            ${barangHtml(o.items)}
            <p class="redup kecil-teks" style="margin:10px 0 0">Penerima: ${esc(o.penerima || o.pembeli || '-')}</p>
            ${tahap === 'packing' && d.hasil === 'sudah' && Kamera.menyala() ? '<p style="margin:10px 0 0"><button type="button" class="tombol kecil" id="rekam-ulang">Rekam video untuk paket ini</button></p>' : ''}
          </div>`;
          const ulang = document.getElementById('rekam-ulang');
          if (ulang) ulang.onclick = () => { Kamera.mulai(o); ulang.remove(); fokus(); };
        }
        await muatDaftar();
      } catch (err) {
        bunyi('tolak');
        hasil.innerHTML = `<div class="hasil-scan tolak"><div class="judul-hasil">GAGAL</div><p>${esc(err.message)}</p></div>`;
      }
      fokus();
    });

    document.getElementById('daftar-hari-ini').addEventListener('click', async (e) => {
      const id = e.target.dataset.batal;
      if (!id) return;
      if (!await tanya('Batalkan scan paket ini di tahap ini? Statusnya mundur satu tahap.', { ya: 'Batalkan', bahaya: true })) return fokus();
      try {
        await api(`/scan/tahap/${tahap}/${id}/batal`, { data: {} });
        hasil.innerHTML = '';
      } catch (err) { beritahu(err.message); }
      await muatDaftar();
      fokus();
    });

    kotakKurir.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-kurir]');
      if (!b) return;
      if (!await tanya(`Kurir ${b.dataset.kurir} sudah mengambil paket, dan semua paket sisa sudah di-scan?\n\n${b.dataset.jumlah} paket akan pindah ke "Dikirim".`, { ya: 'Ya, sudah diambil' })) return fokus();
      const d = await api('/scan/kurir-ambil', { data: { kurir: b.dataset.kurir } });
      hasil.innerHTML = `<div class="hasil-scan ok"><div class="judul-hasil">${d.jumlah} PAKET ${esc(d.kurir)} → DIKIRIM</div></div>`;
      await muatDaftar();
      fokus();
    });

    // Supaya alat scan selalu "mengetik" ke kotak yang benar.
    this._klik = (e) => { if (!e.target.closest('button, a, input, select, textarea')) fokus(); };
    document.addEventListener('click', this._klik);
    await pilihTahap(tahap);
  },
  tinggal() {
    Kamera.lepas();
    document.removeEventListener('click', this._klik);
  },
};
