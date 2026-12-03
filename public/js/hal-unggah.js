HAL.unggah = {
  async muat(isi) {
    const semuaToko = (await api('/toko')).filter((t) => t.aktif);
    // Hanya toko yang file orderannya sudah bisa dibaca (saat ini Shopee dan TikTok).
    const daftarToko = semuaToko.filter((t) => mpBisaFile(t.marketplace));
    const tokoLain = semuaToko.length - daftarToko.length;
    const admin = SAYA.peran === 'admin';

    isi.innerHTML = `
      ${kepala('Upload Order', 'Pilih tokonya, lalu upload file orderan hasil download dari Shopee atau TikTok.')}
      ${daftarToko.length ? '' : `<div class="peringatan kuning"><div><b>Belum ada toko.</b> ${admin ? 'Daftarkan dulu toko-toko Shopee dan TikTok.' : 'Minta admin mendaftarkan toko dulu.'}</div>${admin ? '<a class="tombol kecil utama" href="#/toko">Daftarkan toko</a>' : ''}</div>`}
      <div class="kartu">
        <label>1. File ini dari toko mana?
          <select id="pilih-toko-unggah">
            <option value="">— pilih toko —</option>
            ${daftarToko.map((t) => `<option value="${t.id}">${namaMp(t.marketplace)} · ${esc(t.nama)}</option>`).join('')}
          </select>
        </label>
        <p class="redup kecil-teks" id="info-toko">Kalau nama file memuat nama toko (misalnya "Shopee Tempuny.xlsx"), toko terpilih otomatis.${tokoLain ? ` ${tokoLain} toko di kanal lain tidak tampil di sini karena file orderannya belum bisa dibaca aplikasi.` : ''}${admin ? ' <a href="#/toko">Tambah / ubah toko</a>' : ''}</p>
        <label style="margin-bottom:6px">2. Upload filenya</label>
        <div id="kotak-unggah"></div>
      </div>
      <div class="kartu">
        <h2>Cara pakai</h2>
        <p class="kecil-teks">1. Download daftar pesanan dari Seller Centre Shopee atau TikTok Seller Center (xlsx / csv), satu file per toko.<br>
        2. Upload file aslinya di sini, <b>jangan diedit dulu</b>.<br>
        3. Boleh upload file yang sama atau yang tanggalnya tumpang-tindih: pesanan lama diperbarui, tidak jadi dobel. Hasil scan resi tidak hilang.<br>
        4. Pesanan TikTok yang belum punya nomor resi belum bisa di-scan. Atur pengirimannya dulu di TikTok, lalu download dan upload lagi.</p>
      </div>
      <div class="kartu"><h2>Riwayat upload</h2><div id="riwayat-unggah"></div></div>`;

    const pilih = document.getElementById('pilih-toko-unggah');

    /** Tebak toko dari nama file: harus tepat satu toko yang namanya ada di nama file. */
    const tebakToko = (namaFile) => {
      const nama = namaFile.toLowerCase();
      let calon = daftarToko.filter((t) => nama.includes(t.nama.toLowerCase()));
      // Nama toko yang sama bisa ada di Shopee dan TikTok; bedakan lewat kata di nama file.
      if (calon.length > 1) {
        const mp = /tik\s*tok|tiktok/.test(nama) ? 'tiktok' : /shopee/.test(nama) ? 'shopee' : '';
        if (mp) calon = calon.filter((t) => t.marketplace === mp);
      }
      return calon.length === 1 ? calon[0] : null;
    };

    const muatRiwayat = async () => {
      document.getElementById('riwayat-unggah').innerHTML = tabelRiwayatUnggah(await api('/unggahan/order'), 'Pesanan baru', 'Diperbarui');
    };

    pasangKotakUnggah(document.getElementById('kotak-unggah'), {
      url: '/unggah/order',
      judul: 'Klik untuk pilih file, atau seret file ke sini',
      keterangan: 'File orderan Shopee / TikTok (.xlsx, .xls, .csv)',
      isian: (file) => {
        if (!pilih.value) {
          const t = tebakToko(file.name);
          if (t) pilih.value = String(t.id);
        }
        if (!pilih.value) throw new Error('Pilih dulu tokonya di langkah 1, lalu upload lagi filenya.');
        return { toko_id: pilih.value };
      },
      hasilHtml: (d, nama) => `<div class="peringatan hijau"><div>
        <b>Berhasil.</b> ${esc(nama)} masuk ke toko ${lencanaMp(d.marketplace, d.toko)}<br>
        ${d.order} pesanan terbaca (${d.baris} baris barang): <b>${d.baru} pesanan baru</b>, ${d.diperbarui} diperbarui.
      </div><a class="tombol kecil" href="#/pesanan">Lihat pesanan</a></div>`,
      // Toko dikosongkan lagi supaya file berikutnya tidak keliru masuk ke toko yang sama.
      sesudah: () => { pilih.value = ''; muatRiwayat(); segarkanAngkaRetur(); },
    });
    await muatRiwayat();
  },
};
