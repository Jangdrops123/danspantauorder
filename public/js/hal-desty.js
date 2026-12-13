// Menu Admin > Sambungan Desty (Versi 2). Pesanan dari toko-toko yang tersambung di Desty
// ditarik otomatis. Tahap ini BACA SAJA: aplikasi tidak mengubah apa pun di Desty.
HAL.desty = {
  admin: true,
  async muat(isi) {
    let d = await api('/sambungan/desty');
    let pesan = null; // { teks, galat, di } ; di = kartu tempat pesan ditampilkan

    const baris = (di) => (pesan && pesan.di === di
      ? `<p class="${pesan.galat ? 'galat' : ''}" style="${pesan.galat ? '' : 'color:var(--hijau-terang);font-weight:600'};margin:12px 0 0">${esc(pesan.teks)}</p>` : '');

    const teksKemajuan = (k) => {
      if (!k) return '';
      if (k.tahap === 'retur') return 'Membaca daftar retur.';
      if (k.tahap === 'daftar') return `Membaca daftar pesanan${k.dari ? ` (halaman ${k.selesai} dari ${k.dari})` : ''}.`;
      return `Mengambil rincian: ${k.selesai} dari ${k.dari} pesanan. Sudah masuk ${k.baru} baru, ${k.diperbarui} diperbarui.`;
    };
    const teksProduk = (h) => `${h.produk} produk (${h.sku} SKU) dibaca: <b>${h.menunggu || 0} SKU baru masuk daftar tunggu (Stok > SKU Menunggu)</b>, ${h.dilengkapi} dilengkapi, ${h.sama} sudah lengkap${h.bundle ? `, ${h.bundle} bundle dibuat` : ''}${h.foto ? `, ${h.foto} foto diunduh` : ''}${h.gabungan ? `, ${h.gabungan} kode gabungan bertanda + dilewati (dipecah sendiri saat pesanan masuk)` : ''}${h.tanpaToko ? `, ${h.tanpaToko} SKU dilewati karena tidak dijual di toko yang terpasang` : ''}${h.tanpaKode ? `, ${h.tanpaKode} SKU tanpa kode` : ''}${h.bundleGagal ? `, ${h.bundleGagal} bundle gagal` : ''}${h.gagal ? `, ${h.gagal} SKU gagal` : ''}${h.fotoGagal ? `, ${h.fotoGagal} foto tidak bisa diunduh` : ''}${h.fotoDilewati ? `, ${h.fotoDilewati} foto dilewati` : ''}.`;
    const kemajuanProduk = (k) => (!k ? '' : k.tahap === 'foto' ? `Mengunduh foto: ${k.selesai} dari ${k.dari}.` : `Membaca produk${k.dari ? `: halaman ${k.selesai} dari ${k.dari}` : ''}.`);
    const teksHasil = (h) => `Selesai: ${h.baru} pesanan baru, ${h.diperbarui} diperbarui.${h.menungguToko ? ` ${h.menungguToko} pesanan belum masuk karena tokonya belum dipasangkan (langkah 3).` : ''}${h.tertunda ? ` ${h.tertunda} pesanan lagi menunggu giliran berikutnya.` : ''}`;

    // Selama ada giliran yang berjalan (dari tombol maupun tarik otomatis), keadaannya dibaca ulang tiap beberapa detik.
    let pemantau = null;
    const pantau = () => {
      clearTimeout(pemantau);
      if (!d.berjalan && !d.produk.berjalan) return;
      pemantau = setTimeout(async () => {
        if (!isi.isConnected || !location.hash.startsWith('#/desty')) return; // sudah pindah halaman
        try {
          const baru = await api('/sambungan/desty');
          const selesai = d.berjalan && !baru.berjalan;
          const produkSelesai = d.produk.berjalan && !baru.produk.berjalan;
          d = baru;
          if (produkSelesai && d.produk.hasil) pesan = d.produk.hasil.selesai ? { di: 'produk', teks: 'Tarik produk selesai. Hasilnya tampil di atas.' } : { di: 'produk', teks: d.produk.hasil.pesan || 'Tarik produk tidak selesai.', galat: true };
          if (selesai && d.hasil) pesan = d.hasil.selesai ? { di: 'keadaan', teks: teksHasil(d.hasil) } : { di: 'keadaan', teks: d.hasil.pesan || 'Tarikan tidak selesai.', galat: true };
          // Jangan menggambar ulang saat admin sedang mengetik di salah satu isian.
          const sedangMengisi = isi.contains(document.activeElement) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName);
          if (!sedangMengisi || selesai || produkSelesai) gambar(); else pantau();
        } catch (e) { pantau(); }
      }, 4000);
    };

    const gambar = () => {
      const keadaan =!d.adaPengajuan ? ['Belum disambung', 's-batal']
        : !d.adaKunci ? ['Izin diajukan, kunci belum ada', 's-retur']
          : d.aktif ? ['Tersambung, tarik otomatis menyala', 's-selesai'] : ['Tersambung, tarik otomatis mati', 's-retur'];
      const h = d.hasil;
      const lepas = d.toko.filter((t) => !t.toko_id).length;

      isi.innerHTML = `
        ${kepala('Sambungan Desty', 'Pesanan dari semua toko yang tersambung di Desty masuk sendiri, tanpa download dan upload file.')}

        <div class="peringatan biru"><div><b>Baca saja.</b> Aplikasi hanya mengambil pesanan dari Desty. Tidak ada yang diubah di Desty: pesanan tidak diterima, pengiriman tidak diatur, dan stok tidak disentuh dari sini. Upload Order dari file tetap bisa dipakai kapan saja sebagai cadangan.</div></div>

        <div class="kartu">
          <div class="kepala-kartu"><h2>Keadaan sambungan</h2><span class="lencana ${keadaan[1]}">${keadaan[0]}</span></div>
          <div class="kisi">
            <div class="angka"><span class="redup kecil-teks">Terakhir berhasil</span><b style="font-size:16px">${d.terakhirBerhasil ? esc(tgl(d.terakhirBerhasil)) : 'Belum pernah'}</b></div>
            <div class="angka"><span class="redup kecil-teks">Pesanan dari Desty</span><b>${d.jumlahPesanan}</b></div>
            <div class="angka"><span class="redup kecil-teks">Toko terpasang</span><b>${d.toko.length - lepas} dari ${d.toko.length}</b></div>
            <div class="angka"><span class="redup kecil-teks">Kunci berlaku</span><b style="font-size:16px">${d.adaKunci ? `${d.kunciSisaHari === null ? '?' : d.kunciSisaHari} hari lagi` : 'Belum ada'}</b></div>
          </div>
          ${d.galat ? `<div class="peringatan merah"><div><b>Masalah terakhir:</b> ${esc(d.galat)}</div></div>` : ''}
          ${h ? `<p class="redup kecil-teks" style="margin:0 0 12px">Giliran terakhir (${esc(tgl(h.mulai))}): ${h.dilihat} pesanan dilihat, <b>${h.baru} baru</b>, ${h.diperbarui} diperbarui, ${h.sama} tidak berubah${h.menungguToko ? `, ${h.menungguToko} menunggu toko dipasangkan` : ''}${h.dilewatiMarketplace ? `, ${h.dilewatiMarketplace} dikirim sendiri oleh marketplace (dilewati)` : ''}${h.tertunda ? `, ${h.tertunda} ditunda ke giliran berikutnya` : ''}${h.gagal ? `, ${h.gagal} gagal dibaca` : ''}.</p>` : ''}
          ${d.berjalan ? `<div class="peringatan biru"><div><b>Sedang menarik pesanan dari Desty.</b> ${esc(teksKemajuan(d.kemajuan))} Berjalan di belakang layar; halaman ini boleh ditinggal atau ditutup.</div></div>` : ''}
          <div class="baris">
            <button class="tombol utama" data-aksi="tarik" ${d.adaKunci && !d.berjalan ? '' : 'disabled'}>${d.berjalan ? 'Sedang menarik…' : 'Tarik pesanan sekarang'}</button>
            ${d.adaKunci ? `<button class="tombol" data-aksi="${d.aktif ? 'matikan' : 'nyalakan'}">${d.aktif ? 'Matikan tarik otomatis' : 'Nyalakan tarik otomatis'}</button>` : ''}
          </div>
          ${baris('keadaan')}
        </div>

        <div class="kartu">
          <div class="kepala-kartu"><h2>Retur dari Desty</h2><span class="lencana ${d.retur.jumlah ? 's-selesai' : 's-batal'}">${d.retur.jumlah} retur terbaca</span></div>
          <p class="redup kecil-teks">Retur pembeli ikut terbaca tiap giliran tarik pesanan, untuk retur yang dibuat ${d.retur.rentangHari} hari terakhir. Alasan, resi retur, dan batas waktunya tampil di menu <a href="#/retur">Retur</a>. Retur tidak disetujui atau ditolak dari sini.</p>
          ${d.retur.hasil ? `<p class="redup kecil-teks" style="margin:0">Giliran terakhir (${esc(tgl(d.retur.hasil.mulai))}): ${d.retur.hasil.dilihat} retur dilihat, <b>${d.retur.hasil.baru} baru</b>, ${d.retur.hasil.diperbarui} diperbarui. Tertaut ke pesanan: ${d.retur.tertaut} dari ${d.retur.jumlah}${d.retur.hasil.menungguPesanan ? `; ${d.retur.hasil.menungguPesanan} menunggu pesanan asalnya ikut ditarik` : ''}.</p>${d.retur.hasil.selesai ? '' : `<div class="peringatan merah" style="margin-top:10px"><div><b>Tarik retur belum berhasil:</b> ${esc(d.retur.hasil.pesan || '')}</div></div>`}` : '<p class="redup kecil-teks" style="margin:0">Belum pernah ditarik. Retur ikut terbaca pada tarikan pesanan berikutnya.</p>'}
        </div>

        <div class="kartu">
          <div class="kepala-kartu"><h2>Daftar produk dari Desty</h2></div>
          <p class="redup kecil-teks">Mengisi <a href="#/stok">Stok Barang</a> dari daftar produk di Desty: nama, harga jual, satuan, foto, dan isi bundle. <b>Hanya mengisi yang masih kosong</b>; nama, harga jual, dan foto yang sudah diisi di aplikasi tidak ditimpa. HPP, stok, dan lokasi rak tidak disentuh, dan stok Desty tidak diambil. Barang masuk ke perusahaan pemilik toko tempat SKU itu dijual.</p>
          ${d.produk.hasil ? `<p class="redup kecil-teks" style="margin:0 0 12px">Tarikan terakhir (${esc(tgl(d.produk.hasil.mulai))}): ${teksProduk(d.produk.hasil)}</p>${(d.produk.hasil.catatan || []).length ? `<ul class="redup kecil-teks" style="margin:0 0 12px 18px">${d.produk.hasil.catatan.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}${d.produk.hasil.selesai ? '' : `<div class="peringatan merah"><div><b>Tarikan tidak selesai:</b> ${esc(d.produk.hasil.pesan || '')} Yang sudah terbaca tetap tersimpan; tarik lagi untuk melanjutkan.</div></div>`}` : ''}
          ${d.produk.berjalan ? `<div class="peringatan biru"><div><b>Sedang menarik produk dari Desty.</b> ${esc(kemajuanProduk(d.produk.kemajuan))} Berjalan di belakang layar; halaman ini boleh ditinggal.</div></div>` : ''}
          <div class="baris"><button class="tombol utama" data-aksi="produk" ${d.adaKunci && !d.produk.berjalan ? '' : 'disabled'}>${d.produk.berjalan ? 'Sedang menarik…' : 'Tarik produk sekarang'}</button></div>
          ${baris('produk')}
        </div>

        <div class="kartu">
          <div class="kepala-kartu"><h2>Kabar otomatis dari Desty (webhook)</h2><span class="lencana ${d.kait.jumlah ? 's-selesai' : 's-batal'}">${d.kait.jumlah ? 'Sudah menerima kabar' : 'Belum pernah menerima kabar'}</span></div>
          <p class="redup kecil-teks">Dengan ini Desty langsung mengabari aplikasi tiap ada pesanan baru atau perubahan status, tanpa menunggu giliran tarik. Kirim alamat di bawah ke tim Desty untuk didaftarkan. Tarik berkala tetap berjalan sebagai jaring pengaman.</p>
          <div class="baris">
            <input id="alamat-kait" class="mono" readonly value="${esc(location.origin + d.kait.jalur)}" style="flex:1;min-width:260px" aria-label="Alamat webhook">
            <button type="button" class="tombol" data-aksi="salin">Salin alamat</button>
          </div>
          <p class="redup kecil-teks" style="margin:10px 0 0">Kabar diterima: <b>${d.kait.jumlah}</b>${d.kait.terakhir ? `, terakhir ${esc(tgl(d.kait.terakhir))}` : ''}${d.kait.antre ? `, ${d.kait.antre} menunggu diambil rinciannya` : ''}. Kabar hanya diterima kalau membawa kunci akses yang sama dengan milik aplikasi ini.</p>
          ${baris('kait')}
        </div>

        <form class="kartu" id="form-akses">
          <div class="kepala-kartu"><h2>1. Data akses dari Desty</h2>${d.adaKunci ? '<span class="lencana s-selesai">Terpasang</span>' : ''}</div>
          <p class="redup kecil-teks">Setelah Desty membuka Open API untuk akun ini, tim Desty mengirim tiga data: <b>applyId</b>, <b>username</b>, dan <b>mobile</b>. Salin ketiganya ke sini persis seperti yang dikirim. applyId adalah rahasia: jangan dibagikan lewat chat, dan tidak ditampilkan lagi setelah disimpan.</p>
          ${d.adaKunci ? `<p style="margin:0 0 10px">Data akses sudah terpasang untuk <b>${esc(d.namaAkun)}</b>. Kunci akses diperpanjang sendiri oleh aplikasi.</p>` : `
          <label>applyId<input name="applyId" type="password" autocomplete="new-password" maxlength="200" required></label>
          <label>username<input name="username" maxlength="80" required autocomplete="off" placeholder="persis seperti dari Desty, misalnya +62…"></label>
          <label>mobile<input name="mobile" inputmode="tel" maxlength="20" required autocomplete="off" placeholder="persis seperti dari Desty, misalnya +62…"></label>`}
          ${baris('akses')}
          <div class="baris">
            ${d.adaKunci ? '<button type="button" class="tombol" data-aksi="kunci">Ambil kunci baru</button><button type="button" class="tombol" data-aksi="putuskan">Putuskan sambungan</button>' : '<button class="tombol utama">Simpan dan sambungkan</button>'}
          </div>
        </form>

        <details class="kartu" ${d.adaPengajuan && !d.adaKunci ? 'open' : ''}>
        <summary style="cursor:pointer;font-weight:600">2. Cara lain: ajukan izin lewat aplikasi (kalau Desty tidak mengirim applyId)</summary>
        <form id="form-akun" style="margin-top:14px">
          <div class="kepala-kartu"><h2>Data pengajuan izin</h2>${d.adaPengajuan ? '<span class="lencana s-selesai">Sudah diajukan</span>' : ''}</div>
          <p class="redup kecil-teks">Data ini dikirim ke Desty saat izin diajukan. Isi sesuai <b>akun utama Desty milik pemilik toko</b>, dan hanya atas izin pemiliknya.</p>
          <label>Nama akun utama Desty<input name="namaAkun" value="${esc(d.namaAkun)}" maxlength="80" ${d.adaPengajuan ? 'disabled' : ''} required autocomplete="off"></label>
          <label>Email akun utama Desty<input name="emailAkun" type="email" value="${esc(d.emailAkun)}" maxlength="180" ${d.adaPengajuan ? 'disabled' : ''} required autocomplete="off"></label>
          <label>Nomor HP akun utama Desty ${d.hpAkunSamar ? `(tersimpan: <span class="mono">${esc(d.hpAkunSamar)}</span>; kosongkan kalau tidak diganti)` : ''}
            <input name="hpAkun" inputmode="tel" maxlength="20" placeholder="08…" ${d.adaPengajuan ? 'disabled' : ''} ${d.hpAkunSamar ? '' : 'required'} autocomplete="off"></label>
          ${d.namaPihak ? `<p class="redup kecil-teks" style="margin:10px 0 0">Tercatat di Desty atas nama <b>${esc(d.namaPihak)}</b> (${esc(d.emailPihak)}), diisi otomatis dari Profil Perusahaan dan data akun di atas.</p>` : ''}
          ${baris('akun')}
          <div class="baris">
            ${d.adaPengajuan ? '<button type="button" class="tombol" data-aksi="putuskan">Putuskan sambungan</button>' : '<button class="tombol utama">Simpan data</button>'}
          </div>
        </form>

        <div style="margin-top:18px">
          <div class="kepala-kartu"><h2>Ajukan izin ke Desty</h2></div>
          <p class="redup kecil-teks">Menekan tombol ini mengirim nama, email, dan nomor HP akun utama di atas ke Desty dan mendaftarkan pihak kita sebagai pihak ketiga pada akun itu. Kunci akses berlaku 30 hari dan diperpanjang sendiri oleh aplikasi.</p>
          <label class="centang"><input type="checkbox" id="setuju" ${d.adaPengajuan ? 'checked disabled' : ''}> <span>Pemilik akun Desty sudah mengizinkan pengajuan ini.</span></label>
          <div class="baris" style="margin-top:10px">
            <button class="tombol utama" data-aksi="ajukan" ${d.adaPengajuan || !d.namaAkun ? 'disabled' : ''}>Ajukan izin</button>
            <button class="tombol" data-aksi="kunci" ${d.adaPengajuan ? '' : 'disabled'}>Ambil kunci${d.adaKunci ? ' baru' : ''}</button>
          </div>
          ${baris('izin')}
        </div>
        </details>

        <div class="kartu">
          <div class="kepala-kartu"><h2>3. Pasangkan toko</h2><span class="redup kecil-teks">${lepas ? `${lepas} toko belum dipasangkan` : (d.toko.length ? 'Semua toko terpasang' : '')}</span></div>
          <p class="redup kecil-teks">Toko di Desty muncul di sini setelah tarikan pertama. Pesanan sebuah toko baru ikut masuk setelah toko itu dipasangkan. Toko yang namanya sama dipasangkan otomatis.</p>
          ${d.toko.length ? `<div class="bungkus-tabel"><table>
            <tr><th>Kanal</th><th>Toko di Desty</th><th>Toko di aplikasi</th></tr>
            ${d.toko.map((t, i) => `<tr>
              <td>${lencanaMp(t.platform)}</td>
              <td><b>${esc(t.nama)}</b></td>
              <td><select data-toko="${i}" aria-label="Pasangan untuk ${esc(t.nama)}">
                <option value="">(belum dipasangkan)</option>
                ${d.pilihanToko.filter((p) => p.marketplace === t.platform).map((p) => `<option value="${p.id}" ${p.id === t.toko_id ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}
                ${t.toko_id ? '' : '<option value="baru">+ Buat toko baru dengan nama ini</option>'}
              </select></td>
            </tr>`).join('')}
          </table></div>` : '<p class="redup" style="margin:0">Belum ada toko yang terlihat.</p>'}
          ${baris('toko')}
        </div>

        <form class="kartu" id="form-aturan">
          <h2>4. Aturan tarik</h2>
          <div class="baris">
            <label style="max-width:260px">Pantau pesanan yang dibuat sekian hari terakhir<input name="hari" type="number" min="1" max="60" value="${d.hari}"></label>
            <label style="max-width:260px">Selang waktu antar-tarikan (menit)<input name="selang" type="number" min="5" max="720" value="${d.selang}"></label>
          </div>
          <p class="redup kecil-teks">Pesanan yang lebih tua dari rentang hari itu tidak lagi diperbarui dari Desty. Selang yang terlalu pendek bisa membuat Desty membatasi akun, jadi paling cepat 5 menit.</p>
          ${baris('aturan')}
          <button class="tombol utama">Simpan aturan</button>
        </form>`;

      const jalankan = async (di, kerja, berhasil) => {
        try { const t = await kerja(); pesan = { di, teks: typeof berhasil === 'function' ? berhasil(t) : berhasil }; } catch (e) { pesan = { di, teks: e.message, galat: true }; }
        gambar();
      };

      isi.querySelectorAll('[data-aksi]').forEach((b) => b.addEventListener('click', async () => {
        const aksi = b.dataset.aksi;
        if (aksi === 'salin') {
          const el = document.getElementById('alamat-kait');
          el.select();
          return jalankan('kait', async () => { await navigator.clipboard.writeText(el.value); }, 'Alamat disalin.');
        }
        if (aksi === 'tarik') {
          b.disabled = true; b.textContent = 'Memulai…';
          return jalankan('keadaan', async () => { const j = await api('/sambungan/desty/tarik', { data: {} }); d = j.sambungan; return j; },
            (j) => (j.sibuk ? 'Tarikan lain sedang berjalan; kemajuannya tampil di atas.' : 'Tarikan dimulai di belakang layar. Kemajuannya tampil di atas dan diperbarui sendiri.'));
        }
        if (aksi === 'produk') {
          if (!await tanya('Tarik daftar produk dari Desty?\n\nBarang yang belum ada di Stok Barang akan dibuat, dan yang sudah ada dilengkapi bagian kosongnya saja. HPP dan stok tidak berubah. Prosesnya beberapa menit.', { ya: 'Tarik produk' })) return null;
          b.disabled = true; b.textContent = 'Memulai…';
          return jalankan('produk', async () => { const j = await api('/sambungan/desty/produk', { data: {} }); d = j.sambungan; return j; },
            (j) => (j.sibuk ? 'Tarikan produk lain sedang berjalan.' : 'Tarikan produk dimulai di belakang layar. Kemajuannya tampil di sini dan diperbarui sendiri.'));
        }
        if (aksi === 'nyalakan' || aksi === 'matikan') {
          return jalankan('keadaan', async () => { d = await api('/sambungan/desty', { data: { aktif: aksi === 'nyalakan' } }); },
            aksi === 'nyalakan' ? 'Tarik otomatis dinyalakan.' : 'Tarik otomatis dimatikan. Pesanan tidak lagi masuk sendiri.');
        }
        if (aksi === 'ajukan') {
          if (!document.getElementById('setuju').checked) { pesan = { di: 'izin', teks: 'Centang dulu pernyataan bahwa pemilik akun Desty sudah mengizinkan.', galat: true }; return gambar(); }
          b.disabled = true;
          return jalankan('izin', async () => { const j = await api('/sambungan/desty/ajukan', { data: { setuju: true } }); d = j.sambungan; return j.catatan; },
            (catatan) => catatan || 'Izin diterima dan kunci akses sudah didapat. Lanjut ke langkah 3: tarik pesanan, lalu pasangkan tokonya.');
        }
        if (aksi === 'kunci') {
          b.disabled = true;
          return jalankan('akses', async () => { d = await api('/sambungan/desty/kunci', { data: {} }); }, 'Kunci akses berhasil diambil.');
        }
        if (aksi === 'putuskan') {
          if (!await tanya('Putuskan sambungan Desty? Pesanan tidak lagi masuk sendiri. Pesanan yang sudah masuk tidak dihapus.', { ya: 'Putuskan', bahaya: true })) return null;
          return jalankan('akses', async () => { d = await api('/sambungan/desty/putuskan', { data: {} }); }, 'Sambungan diputuskan. Izin di sisi Desty tidak ikut dicabut dari sini.');
        }
        return null;
      }));

      document.getElementById('form-akses').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = e.target;
        if (!f.applyId) return;
        const tombol = f.querySelector('button'); tombol.disabled = true; tombol.textContent = 'Menyambungkan…';
        jalankan('akses', async () => { d = await api('/sambungan/desty/akses', { data: { applyId: f.applyId.value, usernameDesty: f.username.value, mobile: f.mobile.value } }); },
          'Tersambung. Kunci akses sudah didapat. Lanjut: klik "Tarik pesanan sekarang" di atas, lalu pasangkan tokonya.');
      });

      document.getElementById('form-akun').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = e.target;
        jalankan('akun', async () => {
          d = await api('/sambungan/desty', { data: { namaAkun: f.namaAkun.value, emailAkun: f.emailAkun.value, hpAkun: f.hpAkun.value } });
        }, 'Data tersimpan. Belum ada yang dikirim ke Desty.');
      });

      document.getElementById('form-aturan').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = e.target;
        jalankan('aturan', async () => { d = await api('/sambungan/desty', { data: { hari: f.hari.value, selang: f.selang.value } }); }, 'Aturan tersimpan.');
      });

      isi.querySelectorAll('[data-toko]').forEach((sel) => sel.addEventListener('change', () => {
        const t = d.toko[Number(sel.dataset.toko)];
        jalankan('toko', async () => { d = await api('/sambungan/desty/toko', { data: { platform: t.platform, storeId: t.store_id, tokoId: sel.value } }); },
          sel.value ? `Toko "${t.nama}" dipasangkan. Pesanannya ikut masuk pada tarikan berikutnya.` : `Pasangan toko "${t.nama}" dilepas.`);
      }));
      pantau();
    };
    gambar();
  },
};
