HAL.pencairan = {
  async muat(isi) {
    isi.innerHTML = `
      ${kepala('Pencairan', 'Upload file laporan uang yang sudah cair dari Shopee / TikTok. Pesanan yang uangnya sudah cair otomatis menjadi Selesai.')}
      <div class="kartu"><div id="kotak-cair"></div></div>
      <div class="kartu">
        <h2>File yang dikenali</h2>
        <p class="kecil-teks"><b>Shopee:</b> "Laporan Transaksi Saldo" atau "Penghasilan Saya" (xlsx).<br>
        <b>TikTok:</b> laporan "Settlement / Penyelesaian" (csv / xlsx).<br>
        Upload file aslinya, jangan diedit. Upload file yang sama dua kali aman, tidak dihitung dobel.<br>
        Uang yang cair otomatis masuk Kas & Bank kalau tokonya sudah ditautkan ke akun (Admin &gt; Toko Marketplace &gt; Atur).</p>
      </div>
      <div class="kartu"><h2>Riwayat upload pencairan</h2><div id="riwayat-cair"></div></div>`;

    const muatRiwayat = async () => {
      document.getElementById('riwayat-cair').innerHTML = tabelRiwayatUnggah(await api('/unggahan/pencairan'), 'Jadi selesai', 'Pesanan cocok');
    };
    pasangKotakUnggah(document.getElementById('kotak-cair'), {
      url: '/unggah/pencairan',
      judul: 'Klik untuk pilih file pencairan, atau seret ke sini',
      keterangan: 'Laporan pencairan Shopee / TikTok (.xlsx, .xls, .csv)',
      hasilHtml: (d, nama) => `
        <div class="peringatan hijau"><div>
          <b>Berhasil.</b> ${esc(nama)} dikenali sebagai file ${lencanaMp(d.marketplace)}<br>
          ${d.pesananDiFile} pesanan di file · <b>${d.jadiSelesai} pesanan berubah menjadi Selesai</b> · total uang cair ${rp(d.totalUang)}
        </div><a class="tombol kecil" href="#/pesanan?status=selesai">Lihat yang selesai</a></div>
        ${d.kas && d.kas.total ? `<div class="peringatan ${d.kas.total > 0 ? 'hijau' : 'kuning'}"><div><b>${rp(d.kas.total)}</b> ${d.kas.total > 0 ? 'tercatat sebagai uang masuk' : 'dikoreksi'} di Kas & Bank (${d.kas.pesanan} pesanan, ${d.kas.mutasi} catatan).</div>${boleh('kas-bank') ? '<a class="tombol kecil" href="#/kas-bank">Lihat Kas & Bank</a>' : ''}</div>` : ''}
        ${d.kas && d.kas.tanpaAkun ? `<div class="peringatan kuning"><div><b>${d.kas.tanpaAkun} pesanan cair (${rp(d.kas.nilaiTanpaAkun)}) belum masuk Kas & Bank</b> karena tokonya belum ditautkan ke akun, atau pesanannya belum punya toko.</div>${SAYA.peran === 'admin' ? '<a class="tombol kecil" href="#/toko">Atur akun pencairan</a>' : ''}</div>` : ''}
        ${d.tetapRetur ? `<div class="peringatan kuning"><div>${d.tetapRetur} pesanan ada uang masuknya tetapi statusnya tetap Retur / Batal. Periksa di Lacak Pesanan.</div></div>` : ''}
        ${d.tanpaUang ? `<div class="peringatan kuning"><div>${d.tanpaUang} pesanan tercatat di file tetapi uang bersihnya nol atau minus (tidak dijadikan Selesai).</div></div>` : ''}
        ${d.takDikenal ? `<div class="peringatan kuning"><div><b>${d.takDikenal} nomor pesanan di file ini tidak ada di sistem</b> (file ordernya belum pernah di-upload):<br>
          <span class="mono">${d.contohTakDikenal.map(esc).join(', ')}${d.takDikenal > d.contohTakDikenal.length ? ', …' : ''}</span></div></div>` : ''}`,
      sesudah: () => { muatRiwayat(); segarkanAngkaRetur(); },
    });
    await muatRiwayat();
  },
};
