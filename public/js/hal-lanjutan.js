// Admin > Penomoran Dokumen, Pengaturan Pajak, dan Sambungan (Telegram, WhatsApp, API marketplace).

HAL.penomoran = {
  admin: true,
  async muat(isi) {
    isi.innerHTML = `
      ${kepala('Penomoran Dokumen', 'Bentuk nomor yang dipakai setiap kali dokumen baru dibuat. Menu Pembelian akan memakai aturan ini begitu fiturnya dibuat.')}
      <div class="kartu">
        <h2>Kode yang bisa dipakai</h2>
        <p class="kecil-teks" style="margin:0"><span class="mono">{NOMOR}</span> nomor urut (wajib ada) · <span class="mono">{TAHUN}</span> 2026 · <span class="mono">{TH}</span> 26 · <span class="mono">{BULAN}</span> 11 · <span class="mono">{ROMAWI}</span> XI.
        Contoh: <span class="mono">PO/{TAHUN}/{ROMAWI}/{NOMOR}</span> menjadi <span class="mono">PO/2026/XI/0001</span>.</p>
      </div>
      <div id="daftar-nomor"></div>`;
    const wadah = document.getElementById('daftar-nomor');

    const gambar = (d, pesan = {}) => {
      wadah.innerHTML = Object.entries(d.aturan).map(([kunci, a]) => `
        <form class="kartu" data-jenis="${kunci}">
          <div class="kepala-kartu"><h2>${esc(a.nama)}</h2><span>Nomor berikutnya: <b class="mono" style="font-size:15px">${esc(a.contoh)}</b></span></div>
          <div class="baris" style="align-items:flex-end">
            <label style="flex:2 1 240px;margin:0">Format<input name="format" value="${esc(a.format)}" maxlength="40" required></label>
            <label style="flex:0 1 150px;margin:0">Jumlah angka urut<input name="digit" type="number" min="1" max="8" value="${a.digit}" required></label>
            <label style="flex:1 1 180px;margin:0">Mulai lagi dari 1<select name="reset">${Object.entries(d.reset).map(([k, v]) => `<option value="${k}" ${k === a.reset ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
            <button class="tombol utama">Simpan</button>
          </div>
          ${pesan[kunci] ? `<p class="${pesan[kunci].galat ? 'galat' : 'redup'}" style="margin:10px 0 0">${esc(pesan[kunci].teks)}</p>` : ''}
        </form>`).join('');
    };
    let data = await api('/penomoran');
    gambar(data);

    wadah.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const jenis = f.dataset.jenis;
      try {
        data = await api(`/penomoran/${jenis}`, { data: { format: f.format.value, digit: f.digit.value, reset: f.reset.value } });
        gambar(data, { [jenis]: { teks: 'Tersimpan.' } });
      } catch (err) {
        gambar(data, { [jenis]: { teks: err.message, galat: true } });
      }
    });
  },
};

HAL['pajak-atur'] = {
  admin: true,
  async muat(isi) {
    const p = await api('/pajak');
    isi.innerHTML = `
      ${kepala('Pengaturan Pajak', 'Tarif yang dipakai untuk perkiraan pajak di laporan Keuangan. NPWP diisi di Profil Perusahaan.')}
      <div class="peringatan biru"><div>Angka di sini hanya untuk <b>perkiraan</b>. Kewajiban pajak yang sebenarnya tergantung keadaan usaha; pastikan dengan konsultan pajak atau kantor pajak.</div></div>
      ${p.banyak ? `<div class="peringatan ${p.perusahaan ? 'kuning' : 'biru'}"><div>${p.perusahaan
        ? `Pengaturan ini untuk <b>${esc(p.perusahaan)}</b>. ${p.sendiri ? 'Perusahaan ini punya pengaturan pajak sendiri.' : 'Saat ini masih ikut pengaturan bawaan; begitu disimpan, perusahaan ini punya pengaturan sendiri.'}`
        : 'Ini <b>pengaturan bawaan</b>, dipakai perusahaan yang belum punya pengaturan pajak sendiri. Untuk mengatur satu perusahaan, pilih perusahaannya di atas layar lalu buka halaman ini lagi.'}</div>
        ${p.perusahaan && p.sendiri ? '<button type="button" class="tombol kecil" id="ikut-bawaan">Kembali ikut bawaan</button>' : ''}</div>` : ''}
      <form class="kartu" id="form-pajak" style="max-width:620px">
        <label class="centang"><input type="checkbox" name="aktif" ${p.aktif ? 'checked' : ''}> <span><b>Usaha ini sudah menjalankan pajak</b> (punya NPWP dan menyetor / melapor pajak)</span></label>
        <p class="redup kecil-teks">Selama belum dicentang, isian PPN dan hitungan pajak disembunyikan di semua menu, dan PPN tidak pernah dipisahkan dari harga.</p>
        <div id="rinci-pajak">
        <h2>PPh final (pajak penghasilan UMKM)</h2>
        <label>Tarif PPh final, persen dari omzet<input name="pph_final" type="number" min="0" max="100" step="0.01" value="${p.pph_final}" required></label>
        <h2 style="margin-top:18px">PPN</h2>
        <label class="centang"><input type="checkbox" name="pkp" ${p.pkp ? 'checked' : ''}> <span>Usaha ini sudah PKP (Pengusaha Kena Pajak) dan memungut PPN</span></label>
        <label>Tarif PPN, persen<input name="ppn" type="number" min="0" max="100" step="0.01" value="${p.ppn}" required></label>
        <label class="centang"><input type="checkbox" name="harga_termasuk" ${p.harga_termasuk ? 'checked' : ''}> <span>Harga jual sudah termasuk PPN</span></label>
        </div>
        <p class="galat" id="galat-pajak" hidden></p>
        <div style="margin-top:12px"><button class="tombol utama">Simpan</button> <span class="redup" id="info-pajak"></span></div>
      </form>`;
    const ikut = document.getElementById('ikut-bawaan');
    if (ikut) ikut.onclick = async () => { if (!await tanya('Hapus pengaturan pajak sendiri perusahaan ini dan kembali memakai pengaturan bawaan?', { ya: 'Hapus', bahaya: true })) return; await api('/pajak', { data: { ikut_bawaan: true } }); location.reload(); };
    const form = document.getElementById('form-pajak');
    const tampilRinci = () => { document.getElementById('rinci-pajak').hidden = !form.aktif.checked; };
    form.aktif.onchange = tampilRinci;
    tampilRinci();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const g = document.getElementById('galat-pajak');
      g.hidden = true;
      try {
        await api('/pajak', { data: { aktif: form.aktif.checked, pph_final: form.pph_final.value, ppn: form.ppn.value, pkp: form.aktif.checked && form.pkp.checked, harga_termasuk: form.harga_termasuk.checked } });
        PAJAK_AKTIF = form.aktif.checked;
        document.getElementById('info-pajak').textContent = 'Tersimpan.';
      } catch (err) { g.textContent = err.message; g.hidden = false; }
    });
  },
};

HAL.sambungan = {
  admin: true,
  async muat(isi) {
    let d = await api('/sambungan');
    const gambar = (pesan = null) => {
      const t = d.telegram;
      isi.innerHTML = `
        ${kepala('Sambungan', 'Menghubungkan aplikasi ini ke layanan lain.')}
        <form class="kartu" id="form-telegram">
          <div class="kepala-kartu"><h2>Telegram</h2><span class="lencana ${t.adaToken && t.chat ? 's-selesai' : 's-batal'}">${t.adaToken && t.chat ? 'Terpasang' : 'Belum dipasang'}</span></div>
          <p class="redup kecil-teks">Aplikasi mengirim pesan lewat bot Telegram milik Bos sendiri. Buat bot di <b>@BotFather</b>, salin tokennya ke sini, lalu masukkan bot itu ke grup tujuan.</p>
          <label>Token bot ${t.adaToken ? `(terpasang: <span class="mono">${esc(t.tokenSamar)}</span>; kosongkan kalau tidak diganti)` : ''}
            <input name="token" type="password" autocomplete="new-password" placeholder="123456789:ABC…"></label>
          <label>ID chat atau grup tujuan<input name="chat" value="${esc(t.chat)}" placeholder="-1001234567890" autocomplete="off"></label>
          <label class="centang"><input type="checkbox" name="harian" ${t.harian ? 'checked' : ''}> <span>Kirim ringkasan harian otomatis</span></label>
          <label style="max-width:220px">Jam kirim (WIB, 0–23)<input name="jam" type="number" min="0" max="23" value="${t.jam}"></label>
          ${pesan && !pesan.topik && !pesan.bebas ? `<p class="${pesan.galat ? 'galat' : ''}" style="${pesan.galat ? '' : 'color:var(--hijau-terang);font-weight:600'}">${esc(pesan.teks)}</p>` : ''}
          <div class="baris">
            <button class="tombol utama">Simpan</button>
            <button type="button" class="tombol" data-aksi="tes" ${t.adaToken && t.chat ? '' : 'disabled'}>Tes kirim</button>
            <button type="button" class="tombol" data-aksi="kirim-ringkasan" ${t.adaToken && t.chat ? '' : 'disabled'}>Kirim ringkasan sekarang</button>
            ${t.adaToken ? '<button type="button" class="tombol" data-aksi="hapus">Lepas bot</button>' : ''}
          </div>
          <details style="margin-top:14px"><summary class="redup kecil-teks" style="cursor:pointer">Lihat contoh isi ringkasan harian</summary>
            <pre class="mono" style="white-space:pre-wrap;margin:10px 0 0">${esc(d.contohRingkasan)}</pre></details>
        </form>

        <form class="kartu" id="form-topik">
          <div class="kepala-kartu"><h2>Laporan otomatis per topik</h2><span class="redup kecil-teks">${d.topik.filter((x) => x.nomor).length} dari ${d.topik.length} topik sudah punya nomor</span></div>
          <p class="redup kecil-teks">Untuk grup yang memakai <b>Topik</b>. Tiap jenis laporan masuk ke topiknya sendiri, dikumpulkan lalu dikirim kira-kira tiap satu menit.
            Cara termudah: jadikan bot admin grup dengan izin "Kelola Topik", lalu klik <b>Buat topik yang belum ada</b>.
            Kalau topiknya sudah Bos buat sendiri, isi nomornya: angka terakhir pada tautan topik (misalnya <span class="mono">t.me/c/4340807349/<b>10</b></span> berarti 10).</p>
          <div class="bungkus-tabel"><table>
            <tr><th>Aktif</th><th>Topik</th><th>Isinya</th><th>Nomor topik</th></tr>
            ${d.topik.map((x) => `<tr>
              <td><input type="checkbox" data-aktif="${x.kunci}" ${x.aktif ? 'checked' : ''} aria-label="Aktifkan laporan ${esc(x.nama)}" style="width:18px;height:18px"></td>
              <td><b>${esc(x.nama)}</b></td>
              <td class="redup kecil-teks">${esc(x.ket)}</td>
              <td><input type="number" min="0" data-nomor="${x.kunci}" value="${x.nomor || ''}" placeholder="belum ada" aria-label="Nomor topik ${esc(x.nama)}" style="width:120px"></td>
            </tr>`).join('')}
          </table></div>
          ${pesan && pesan.topik && !pesan.bebas ? `<p class="${pesan.galat ? 'galat' : ''}" style="${pesan.galat ? '' : 'color:var(--hijau-terang);font-weight:600'};margin-top:12px">${esc(pesan.teks)}</p>` : ''}
          <div class="baris" style="margin-top:12px">
            <button class="tombol utama">Simpan topik</button>
            <button type="button" class="tombol" data-topik="buat-topik" ${t.adaToken && t.chat ? '' : 'disabled'}>Buat topik yang belum ada</button>
            <button type="button" class="tombol" data-topik="tes-topik" ${t.adaToken && t.chat ? '' : 'disabled'}>Tes semua topik</button>
          </div>
        </form>

        <form class="kartu" id="form-topik-bebas">
          <h2>Buat topik lain di grup</h2>
          <p class="redup kecil-teks">Untuk topik di luar daftar laporan di atas, misalnya obrolan tim atau pengumuman. Bot membuatnya di grup; topik ini tidak diisi laporan otomatis.</p>
          <div class="baris">
            <input name="nama" placeholder="Nama topik, misalnya Pengumuman" maxlength="64" required>
            <button class="tombol utama" ${t.adaToken && t.chat ? '' : 'disabled'}>Buat topik</button>
          </div>
          ${pesan && pesan.bebas ? `<p class="${pesan.galat ? 'galat' : ''}" style="${pesan.galat ? '' : 'color:var(--hijau-terang);font-weight:600'};margin:12px 0 0">${esc(pesan.teks)}</p>` : ''}
        </form>

        <div class="kartu">
          <div class="kepala-kartu"><h2>WhatsApp</h2><span class="lencana s-batal">Belum tersedia</span></div>
          <p class="redup" style="margin:0">WhatsApp tidak menyediakan jalur kirim gratis seperti Telegram. Perlu berlangganan layanan perantara (gateway) atau WhatsApp Business API resmi, lalu aplikasi ini disambungkan ke layanan itu. Tentukan dulu layanannya, baru sambungannya bisa dibuat.</p>
        </div>

        <div class="kartu">
          <div class="kepala-kartu"><h2>API Shopee &amp; TikTok Shop</h2><span class="lencana s-batal">Belum tersedia</span></div>
          <p style="margin:0 0 8px">Pesanan bisa masuk sendiri lewat <a href="#/desty"><b>Sambungan Desty</b></a> kalau toko-tokonya sudah tersambung di Desty.</p>
          <p class="redup" style="margin:0">Dengan sambungan ini pesanan masuk sendiri tanpa upload file. Syaratnya pemilik toko mendaftar sebagai pengembang di Shopee Open Platform dan TikTok Shop Partner Center, menunggu persetujuan mereka, lalu memberi izin untuk tiap toko. Sampai itu ada, pesanan tetap dimasukkan lewat Upload Order.</p>
        </div>`;

      const form = document.getElementById('form-telegram');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          d.telegram = (await api('/sambungan/telegram', { data: { token: form.token.value, chat: form.chat.value, harian: form.harian.checked, jam: form.jam.value } })).telegram;
          gambar({ teks: 'Tersimpan.' });
        } catch (err) { gambar({ teks: err.message, galat: true }); }
      });
      form.addEventListener('click', async (e) => {
        const aksi = e.target.dataset.aksi;
        if (!aksi || e.target.disabled) return;
        try {
          if (aksi === 'hapus') {
            if (!await tanya('Lepas bot Telegram dari aplikasi ini?', { ya: 'Lepas', bahaya: true })) return;
            d.telegram = (await api('/sambungan/telegram', { data: { hapusToken: true, harian: false } })).telegram;
            return gambar({ teks: 'Bot dilepas.' });
          }
          e.target.disabled = true;
          await api(`/sambungan/telegram/${aksi}`, { data: {} });
          gambar({ teks: aksi === 'tes' ? 'Pesan tes terkirim. Cek Telegram.' : 'Ringkasan terkirim. Cek Telegram.' });
        } catch (err) { gambar({ teks: err.message, galat: true }); }
      });

      // ---------- Topik bernama bebas ----------
      const formBebas = document.getElementById('form-topik-bebas');
      formBebas.addEventListener('submit', async (e) => {
        e.preventDefault();
        const tombol = formBebas.querySelector('button');
        if (tombol.disabled) return;
        tombol.disabled = true; // supaya tidak terbuat dua kali
        try {
          const h = await api('/sambungan/telegram/topik-baru', { data: { nama: formBebas.nama.value } });
          gambar({ teks: `Topik "${h.nama}" sudah dibuat di grup (nomor ${h.nomor}).`, bebas: true });
        } catch (err) { gambar({ teks: err.message, galat: true, bebas: true }); }
      });

      // ---------- Topik laporan ----------
      const formTopik = document.getElementById('form-topik');
      const isianTopik = () => Object.fromEntries(d.topik.map((x) => [x.kunci, {
        nomor: formTopik.querySelector(`[data-nomor="${x.kunci}"]`).value || 0,
        aktif: formTopik.querySelector(`[data-aktif="${x.kunci}"]`).checked,
      }]));
      formTopik.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          d.topik = (await api('/sambungan/telegram/topik', { data: { topik: isianTopik() } })).topik;
          gambar({ teks: 'Topik tersimpan.', topik: true });
        } catch (err) { gambar({ teks: err.message, galat: true, topik: true }); }
      });
      formTopik.addEventListener('click', async (e) => {
        const aksi = e.target.dataset.topik;
        if (!aksi || e.target.disabled) return;
        // Semua tombol dimatikan dan ada tulisan "sedang…", supaya tidak ditekan dua kali.
        for (const b of formTopik.querySelectorAll('button')) b.disabled = true;
        e.target.insertAdjacentHTML('afterend', `<span class="redup" role="status">${aksi === 'buat-topik' ? 'Sedang membuat topik di Telegram… bisa sampai setengah menit. Jangan ditutup atau dimuat ulang.' : 'Sedang mengirim pesan tes…'}</span>`);
        try {
          // Simpan dulu isian yang ada di layar, supaya nomor yang baru diketik tidak hilang.
          d.topik = (await api('/sambungan/telegram/topik', { data: { topik: isianTopik() } })).topik;
          if (aksi === 'buat-topik') {
            const h = await api('/sambungan/telegram/buat-topik', { data: {} });
            d.topik = h.topik;
            gambar({
              teks: h.dibuat.length
                ? `Topik dibuat: ${h.dibuat.join(', ')}.${h.hilang && h.hilang.length ? ' (Sebagian dibuat ulang karena topik lamanya sudah dihapus di Telegram.)' : ''}`
                : 'Kesepuluh topik masih ada di grup, jadi tidak ada yang dibuat. Untuk membuat ulang satu topik: hapus topiknya di Telegram (atau kosongkan nomornya di tabel), lalu klik tombol ini lagi.',
              topik: true,
            });
          } else {
            const h = await api('/sambungan/telegram/tes-topik', { data: {} });
            gambar({ teks: `Pesan tes terkirim ke ${h.terkirim} topik. Cek Telegram.`, topik: true });
          }
        } catch (err) {
          d.topik = (await api('/sambungan')).topik; // sebagian topik mungkin sudah sempat dibuat
          gambar({ teks: err.message, galat: true, topik: true });
        }
      });
    };
    gambar();
  },
};
