// Kasir (POS toko offline). Dua tampilan dengan daftar belanja yang sama:
//   Kasir Cepat = serba keyboard: ketik nama / kode lalu Enter (muncul pilihan), scan barcode langsung menambah 1.
//   Kasir Toko  = kotak-kotak produk berfoto, tinggal disentuh.
// Tombol: Enter cari / pilih · panah atas-bawah pilih · angka ubah jumlah baris terpilih · Delete hapus baris ·
//         F4 ubah harga baris terpilih · F2 pelanggan · F8 bayar · Esc batal.
// Harga bawaan dari master data dan bisa diubah per barang; harga aslinya tetap tercatat di faktur.
HAL.kasir = {
  tinggal() { if (this.lepas) { this.lepas(); this.lepas = null; } },

  async muat(isi) {
    let keadaan = await api('/pos/keadaan');
    let produk = [];
    let keranjang = []; // [{ id, kode, nama, harga, hargaAsli, satuan, stok, jumlah }]
    jagaIsian(() => keranjang.length > 0); // belanja belum dibayar
    let pilih = -1; // baris keranjang yang sedang dipilih dengan panah (-1 = tidak ada)
    let ketikJumlah = ''; // angka yang sedang diketik untuk baris terpilih
    let saran = []; let saranKe = 0; // jendela pilihan hasil pencarian
    let mode = 'cepat';
    try { mode = localStorage.getItem('dpo_kasir_mode') === 'foto' ? 'foto' : 'cepat'; } catch (e) { /* abaikan */ }
    let kategori = '';
    const rapi = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const total = () => keranjang.reduce((s, b) => s + b.harga * b.jumlah, 0);
    const totalQty = () => keranjang.reduce((s, b) => s + b.jumlah, 0);

    // ---------- Belum mulai jaga ----------
    const tampilMulai = (pesan = '') => {
      const t = keadaan.toko;
      isi.innerHTML = `
        ${kepala('Kasir', 'Penjualan langsung di toko. Mulai dengan menghitung uang yang ada di laci.')}
        ${pesan}
        <div class="kartu" style="max-width:520px">
          ${t.length ? `<form id="form-mulai-jaga">
            <h2>Mulai jaga</h2>
            <label>Toko<select name="toko_id">${t.map((x) => `<option value="${x.id}">${esc(x.nama)}${x.akun_kas ? '' : ' (belum ada kas laci)'}</option>`).join('')}</select></label>
            <label>Uang di laci sekarang (Rp)<input name="uang_awal" type="number" min="0" required autofocus placeholder="kalau kosong, isi 0"></label>
            <p class="galat" id="galat-jaga" hidden></p>
            <button class="tombol utama">Mulai jaga</button>
          </form>` : '<p><b>Belum ada toko offline.</b></p><p class="redup">Admin mendaftarkannya di Admin &gt; Toko Marketplace dengan kanal "Toko Offline", lalu memilih akun kas lacinya.</p>'}
        </div>`;
      const f = document.getElementById('form-mulai-jaga');
      if (f) f.onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          keadaan.jaga = (await api('/pos/jaga/mulai', { data: { toko_id: f.toko_id.value, uang_awal: f.uang_awal.value } })).jaga;
          await tampilKasir();
        } catch (err) { const g = document.getElementById('galat-jaga'); g.textContent = err.message; g.hidden = false; }
      };
    };

    // ---------- Layar kasir ----------
    const tampilKasir = async () => {
      produk = await api('/pos/produk');
      const semuaKategori = [...new Set(produk.map((p) => p.kategori).filter(Boolean))].sort();
      isi.innerHTML = `
        <div class="kasir">
          <div class="kasir-kiri">
            <div class="baris kasir-atas">
              <b>${esc(keadaan.jaga.toko)}</b><span class="redup kecil-teks">${esc(keadaan.jaga.kasir || '')} · jaga sejak ${esc(String(keadaan.jaga.buka_pada).slice(11, 16))}</span>
              <span style="margin-left:auto"></span>
              <button class="tombol kecil ${mode === 'cepat' ? 'utama' : ''}" data-mode="cepat">Kasir Cepat</button>
              <button class="tombol kecil ${mode === 'foto' ? 'utama' : ''}" data-mode="foto">Kasir Toko (foto)</button>
            </div>
            <div class="kasir-cari">
              <input id="cari-kasir" autocomplete="off" placeholder="Scan barcode, atau ketik nama / kode lalu Enter…" aria-label="Cari barang">
              <div id="saran-kasir" class="kasir-saran" hidden></div>
            </div>
            <div id="pesan-kasir"></div>
            <div id="kisi-kasir" ${mode === 'foto' ? '' : 'hidden'}>
              <div class="saring" id="kategori-kasir">${[['', 'Semua'], ...semuaKategori.map((k) => [k, k])].map(([k, n]) => `<button type="button" class="pil ${k === kategori ? 'aktif' : ''}" data-kategori="${esc(k)}">${esc(n)}</button>`).join('')}</div>
              <div class="kasir-kisi" id="kotak-kasir"></div>
            </div>
            <div class="kartu kasir-keranjang"><div class="bungkus-tabel"><table>
              <thead><tr><th>Barang</th><th class="kanan">Harga</th><th class="kanan">Jumlah</th><th class="kanan">Subtotal</th><th></th></tr></thead>
              <tbody id="badan-kasir"></tbody>
            </table></div>
            <p class="redup kecil-teks" style="margin:10px 0 0">Enter cari / pilih · panah atas-bawah pilih baris · ketik angka untuk mengubah jumlah · F4 ubah harga · Delete hapus baris · F2 pelanggan · F8 bayar</p></div>
          </div>
          <div class="kasir-kanan">
            <div class="kartu">
              <div class="kasir-total"><span>Total</span><b id="total-kasir">Rp0</b></div>
              <div class="kasir-qty"><span>Jumlah barang</span><b id="qty-kasir">0</b></div>
              <label>Pelanggan <span class="redup kecil-teks">(tidak wajib)</span>
                <span class="baris" style="flex-wrap:nowrap;gap:6px"><span style="flex:1;position:relative"><input id="pelanggan-kasir" maxlength="80" placeholder="cari nama / HP, Enter" autocomplete="off"></span>
                <button type="button" class="tombol kecil" id="pelanggan-baru-kasir" title="Tambah pelanggan baru">+ Baru</button></span></label>
              <label>Catatan <span class="redup kecil-teks">(tidak wajib)</span><input id="catatan-kasir" maxlength="200" autocomplete="off"></label>
              <button class="tombol utama kasir-bayar" id="bayar-kasir">BAYAR (F8)</button>
              <button class="tombol" id="kosongkan-kasir" style="width:100%;margin-top:8px">Kosongkan daftar</button>
            </div>
            <div class="kartu" id="jaga-kasir"></div>
          </div>
        </div>`;
      // Pelanggan dipilih dari daftar (bukan diketik bebas); kosong = penjualan umum.
      let daftarPelanggan = [];
      let pelangganId = 0;
      const isiPelanggan = document.getElementById('pelanggan-kasir');
      const muatPelanggan = async () => { daftarPelanggan = pelangganUntukCari((await api('/pelanggan')).filter((p) => p.aktif)); };
      const pilihPelanggan = (p) => { pelangganId = p ? p.id : 0; isiPelanggan.value = p ? p.kode : ''; };
      pasangCariBarang(isiPelanggan, { kosong: 'Pelanggan tidak ditemukan. Tambah lewat "+ Baru".', barang: () => daftarPelanggan, pilih: (p) => { pilihPelanggan(p); document.getElementById('cari-kasir').focus(); } });
      isiPelanggan.addEventListener('input', () => { pelangganId = 0; });
      document.getElementById('pelanggan-baru-kasir').onclick = () => formPelanggan(null, async (id) => { await muatPelanggan(); pilihPelanggan(daftarPelanggan.find((p) => p.id === id)); });
      muatPelanggan().catch(() => {});
      const cari = document.getElementById('cari-kasir');
      const kotakSaran = document.getElementById('saran-kasir');
      const badan = document.getElementById('badan-kasir');
      const pesan = (warna, teks) => { document.getElementById('pesan-kasir').innerHTML = teks ? `<div class="peringatan ${warna}"><div>${esc(teks)}</div></div>` : ''; };

      const gambarJaga = () => {
        const r = keadaan.jaga.ringkas;
        document.getElementById('jaga-kasir').innerHTML = `<h2>Giliran jaga ini</h2>
          <dl class="rinci"><dt>Penjualan</dt><dd><b>${r.transaksi}</b> kali · ${rp(r.total)}</dd>
            <dt>Tunai</dt><dd>${rp(r.tunai)}</dd><dt>Transfer / QRIS</dt><dd>${rp(r.transfer)}</dd>
            <dt>Uang laci seharusnya</dt><dd><b>${rp(r.uang_seharusnya)}</b></dd></dl>
          <div class="baris" style="margin-top:10px"><button class="tombol kecil" id="riwayat-kasir">Penjualan giliran ini</button><button class="tombol kecil" id="selesai-kasir">Selesai jaga</button></div>`;
        document.getElementById('riwayat-kasir').onclick = tampilRiwayat;
        document.getElementById('selesai-kasir').onclick = tampilSelesai;
      };

      const gambar = () => {
        badan.innerHTML = keranjang.length ? keranjang.map((b, n) => `<tr class="${n === pilih ? 'terpilih' : ''}" data-n="${n}">
          <td>${fotoKode(b.kode)}<b>${esc(b.nama)}</b><br><span class="redup kecil-teks mono">${esc(b.kode)}${b.jumlah > b.stok ? ` · <span class="galat">stok di layar ${b.stok}</span>` : ''}</span></td>
          <td class="kanan"><input class="harga-kasir" type="number" min="1" value="${b.harga}" data-harga="${n}" aria-label="Harga ${esc(b.nama)}">${b.harga !== b.hargaAsli ? `<br><span class="redup kecil-teks">harga asli ${rp(b.hargaAsli)}</span>` : ''}</td>
          <td class="kanan"><button type="button" class="tombol kecil" data-kurang="${n}" aria-label="Kurangi">−</button> <b class="stok-angka">${n === pilih && ketikJumlah ? esc(ketikJumlah) : b.jumlah}</b> <button type="button" class="tombol kecil" data-tambah="${n}" aria-label="Tambah">+</button></td>
          <td class="kanan"><b data-subtotal="${n}">${rp(b.harga * b.jumlah)}</b></td>
          <td class="kanan"><button type="button" class="tombol kecil" data-hapus="${n}" aria-label="Hapus baris">×</button></td></tr>`).join('')
          : '<tr><td colspan="5" class="redup">Daftar belanja masih kosong. Scan barcode atau cari barangnya.</td></tr>';
        document.getElementById('total-kasir').textContent = rp(total());
        document.getElementById('qty-kasir').textContent = totalQty();
        const terpilih = badan.querySelector('.terpilih');
        if (terpilih) terpilih.scrollIntoView({ block: 'nearest' });
      };
      const gambarKisi = () => {
        document.getElementById('kotak-kasir').innerHTML = produk.filter((p) => !kategori || p.kategori === kategori).map((p) => `<button type="button" class="kasir-kotak" data-produk="${p.id}">
          ${fotoKode(p.kode, 'foto-kasir') ? fotoKode(p.kode, 'foto-kasir').replace(/<a [^>]*>|<\/a>/g, '') : `<span class="foto-kasir kosong">${esc(p.nama.slice(0, 2).toUpperCase())}</span>`}
          <span class="nama">${esc(p.nama)}</span><span class="harga">${rp(p.harga)}</span><span class="redup kecil-teks">stok ${p.stok}</span></button>`).join('') || '<p class="redup">Belum ada barang dengan harga jual.</p>';
      };

      const tambah = (p, n = 1) => {
        const ada = keranjang.find((b) => b.id === p.id);
        if (ada) ada.jumlah += n; else keranjang.push({ id: p.id, kode: p.kode, nama: p.nama, harga: p.harga, hargaAsli: p.harga, satuan: p.satuan, stok: p.stok, jumlah: n });
        pilih = -1; ketikJumlah = '';
        const b = keranjang.find((x) => x.id === p.id);
        if (b.jumlah > b.stok) { bunyi('awas'); pesan('kuning', `${p.nama}: jumlah ${b.jumlah}, stok di layar ${b.stok}. Tetap bisa dijual; stoknya perlu dihitung ulang.`); } else { bunyi('ok'); pesan('', ''); }
        gambar();
      };
      const tutupSaran = () => { saran = []; kotakSaran.hidden = true; kotakSaran.innerHTML = ''; };
      const gambarSaran = () => {
        kotakSaran.hidden = !saran.length;
        kotakSaran.innerHTML = saran.map((p, n) => `<div class="baris-saran ${n === saranKe ? 'aktif' : ''}" data-saran="${n}">
          <span><b>${esc(p.nama)}</b><br><span class="redup kecil-teks mono">${esc(p.kode)}${p.barcode ? ` · ${esc(p.barcode)}` : ''}</span></span>
          <span class="kanan"><b>${rp(p.harga)}</b><br><span class="redup kecil-teks">stok ${p.stok}</span></span></div>`).join('');
        const aktif = kotakSaran.querySelector('.aktif');
        if (aktif) aktif.scrollIntoView({ block: 'nearest' });
      };
      /** Enter di kotak cari: kode / barcode yang persis cocok langsung masuk (cara kerja scanner); selain itu tampilkan pilihan. */
      const cariBarang = (teks) => {
        const k = rapi(teks);
        if (!k) return;
        const persis = produk.find((p) => (p.barcode && rapi(p.barcode) === k)) || produk.find((p) => rapi(p.kode) === k);
        if (persis) { cari.value = ''; tutupSaran(); tambah(persis); return; }
        const kata = k.split(' ');
        saran = produk.filter((p) => { const h = `${rapi(p.nama)} ${rapi(p.kode)} ${rapi(p.barcode)}`; return kata.every((x) => h.includes(x)); }).slice(0, 50);
        saranKe = 0;
        if (!saran.length) { bunyi('tolak'); pesan('merah', `"${teks.trim()}" tidak ditemukan, atau barangnya belum punya harga jual.`); }
        gambarSaran();
      };
      const pilihSaran = (n) => { const p = saran[n]; if (!p) return; cari.value = ''; tutupSaran(); tambah(p); cari.focus(); };

      cari.addEventListener('keydown', (e) => {
        const terbuka = saran.length > 0;
        if (e.key === 'Enter') {
          e.preventDefault();
          if (terbuka) return pilihSaran(saranKe);
          if (cari.value.trim()) return cariBarang(cari.value);
          if (pilih >= 0) { pilih = -1; ketikJumlah = ''; gambar(); }
          return undefined;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const arah = e.key === 'ArrowDown' ? 1 : -1;
          if (terbuka) { saranKe = (saranKe + arah + saran.length) % saran.length; gambarSaran(); return undefined; }
          if (!keranjang.length) return undefined;
          pilih = pilih < 0 ? (arah > 0 ? 0 : keranjang.length - 1) : (pilih + arah + keranjang.length) % keranjang.length;
          ketikJumlah = '';
          gambar();
          return undefined;
        }
        if (e.key === 'Escape') {
          if (terbuka) tutupSaran(); else if (pilih >= 0) { pilih = -1; ketikJumlah = ''; gambar(); } else cari.value = '';
          return undefined;
        }
        // Baris terpilih dan kotak cari kosong: angka mengubah jumlah baris itu, Delete menghapusnya.
        if (pilih >= 0 && !cari.value && !terbuka) {
          if (/^[0-9]$/.test(e.key)) {
            e.preventDefault();
            ketikJumlah = `${ketikJumlah}${e.key}`.replace(/^0+/, '').slice(0, 5);
            if (ketikJumlah) keranjang[pilih].jumlah = Number(ketikJumlah);
            gambar();
          } else if (e.key === 'Backspace' && ketikJumlah) {
            e.preventDefault();
            ketikJumlah = ketikJumlah.slice(0, -1);
            keranjang[pilih].jumlah = Number(ketikJumlah) || 1;
            gambar();
          } else if (e.key === 'Delete') {
            e.preventDefault();
            keranjang.splice(pilih, 1);
            pilih = keranjang.length ? Math.min(pilih, keranjang.length - 1) : -1; ketikJumlah = '';
            gambar();
          }
        }
        return undefined;
      });
      cari.addEventListener('input', () => { if (saran.length) tutupSaran(); if (pilih >= 0) { pilih = -1; ketikJumlah = ''; gambar(); } });
      kotakSaran.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-saran]'); if (b) { e.preventDefault(); pilihSaran(Number(b.dataset.saran)); } });
      // Kotak harga: mengetik langsung mengubah harga baris itu (subtotal dan total ikut), tanpa menggambar ulang
      // supaya ketikan tidak terputus. Enter atau Esc kembali ke kotak cari.
      badan.addEventListener('input', (e) => {
        const k = e.target.closest('[data-harga]');
        if (!k) return;
        const b = keranjang[Number(k.dataset.harga)];
        const h = Math.round(Number(k.value));
        if (!b || !(h >= 1)) return;
        b.harga = h;
        badan.querySelector(`[data-subtotal="${k.dataset.harga}"]`).textContent = rp(b.harga * b.jumlah);
        document.getElementById('total-kasir').textContent = rp(total());
      });
      badan.addEventListener('keydown', (e) => {
        if (!e.target.closest('[data-harga]') || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        e.preventDefault();
        pilih = -1; ketikJumlah = '';
        gambar();
        cari.focus();
      });
      badan.addEventListener('focusout', (e) => {
        const k = e.target.closest('[data-harga]');
        if (!k) return;
        const b = keranjang[Number(k.dataset.harga)];
        if (b && !(Number(k.value) >= 1)) { k.value = b.harga; } // harga kosong atau nol dikembalikan ke harga terakhir yang sah
      });
      const ubahHarga = () => {
        if (!keranjang.length) return;
        const n = pilih >= 0 ? pilih : keranjang.length - 1; // tanpa baris terpilih: baris yang terakhir masuk
        const k = badan.querySelector(`[data-harga="${n}"]`);
        if (k) { k.focus(); k.select(); }
      };
      badan.addEventListener('click', (e) => {
        if (e.target.closest('[data-harga]')) return;
        const t = e.target.closest('button');
        if (!t) { const tr = e.target.closest('tr[data-n]'); if (tr) { pilih = Number(tr.dataset.n); ketikJumlah = ''; gambar(); cari.focus(); } return; }
        if (t.dataset.tambah) keranjang[Number(t.dataset.tambah)].jumlah++;
        else if (t.dataset.kurang) { const b = keranjang[Number(t.dataset.kurang)]; if (b.jumlah > 1) b.jumlah--; }
        else if (t.dataset.hapus) keranjang.splice(Number(t.dataset.hapus), 1);
        pilih = -1; ketikJumlah = '';
        gambar();
        cari.focus();
      });
      isi.querySelector('.kasir-atas').addEventListener('click', (e) => {
        const t = e.target.closest('[data-mode]');
        if (!t) return;
        mode = t.dataset.mode;
        try { localStorage.setItem('dpo_kasir_mode', mode); } catch (err) { /* abaikan */ }
        for (const b of isi.querySelectorAll('[data-mode]')) b.classList.toggle('utama', b.dataset.mode === mode);
        document.getElementById('kisi-kasir').hidden = mode !== 'foto';
        if (mode === 'foto') gambarKisi();
        cari.focus();
      });
      document.getElementById('kisi-kasir').addEventListener('click', (e) => {
        const k = e.target.closest('[data-kategori]');
        if (k) { kategori = k.dataset.kategori; for (const b of document.querySelectorAll('#kategori-kasir .pil')) b.classList.toggle('aktif', b.dataset.kategori === kategori); gambarKisi(); return; }
        const p = e.target.closest('[data-produk]');
        if (p) tambah(produk.find((x) => String(x.id) === p.dataset.produk));
      });
      document.getElementById('kosongkan-kasir').onclick = async () => { if (keranjang.length && await tanya('Kosongkan daftar belanja?', { judul: 'Kosongkan daftar belanja', ya: 'Kosongkan', bahaya: true })) { keranjang = []; pilih = -1; gambar(); } cari.focus(); };
      document.getElementById('bayar-kasir').onclick = () => tampilBayar();

      // Tombol fungsi berlaku di seluruh layar kasir, kecuali saat sebuah dialog sedang terbuka.
      const tombol = (e) => {
        if (dialog().open) return;
        if (e.key === 'F8') { e.preventDefault(); tampilBayar(); } else if (e.key === 'F2') { e.preventDefault(); document.getElementById('pelanggan-kasir').focus(); } else if (e.key === 'F4') { e.preventDefault(); ubahHarga(); }
      };
      document.addEventListener('keydown', tombol);
      HAL.kasir.lepas = () => document.removeEventListener('keydown', tombol);

      // ---------- Bayar ----------
      function tampilBayar() {
        gambar(); // kotak harga yang dikosongkan dikembalikan ke harga terakhir yang sah sebelum dibayar
        if (!keranjang.length) { bunyi('tolak'); pesan('merah', 'Daftar belanja masih kosong.'); cari.focus(); return; }
        if (isiPelanggan.value.trim() && !pelangganId) { bunyi('tolak'); pesan('merah', 'Pilih pelanggan dari daftar (ketik lalu Enter), tambah lewat "+ Baru", atau kosongkan.'); isiPelanggan.focus(); return; }
        const t = total();
        const pecahan = [...new Set([t, ...[10000, 20000, 50000, 100000].map((p) => Math.ceil(t / p) * p)])].filter((x) => x >= t).slice(0, 5);
        bukaDialog(`<form id="form-bayar">
          <h2>Bayar</h2>
          <div class="kasir-total besar"><span>Total · ${totalQty()} barang</span><b>${rp(t)}</b></div>
          <div class="baris" style="margin:12px 0"><button type="button" class="tombol utama" data-cara="tunai">Tunai</button><button type="button" class="tombol" data-cara="transfer" ${keadaan.akun.length ? '' : 'disabled title="Belum ada rekening bank / dompet digital di Kas & Bank"'}>Transfer / QRIS</button></div>
          <div id="bagian-tunai">
            <label>Uang dari pembeli (Rp)<input name="dibayar" type="number" min="${t}" placeholder="kosong = uang pas" autofocus></label>
            <div class="baris">${pecahan.map((x) => `<button type="button" class="tombol kecil" data-uang="${x}">${x === t ? 'Uang pas' : rp(x)}</button>`).join('')}</div>
            <div class="kasir-total" style="margin-top:12px"><span>Kembalian</span><b id="kembali-bayar">Rp0</b></div>
          </div>
          <div id="bagian-transfer" hidden>
            <label>Masuk ke rekening<select name="akun_id">${keadaan.akun.map((a) => `<option value="${a.id}">${esc(a.nama)} (${esc(a.jenis)})</option>`).join('')}</select></label>
            <p class="redup kecil-teks">Pastikan uangnya sudah masuk (cek notifikasi atau bukti transfer) sebelum menyimpan.</p>
          </div>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Simpan (Enter)</button><button type="button" class="tombol" id="batal-dialog">Kembali</button></div>
        </form>`);
        const f = document.getElementById('form-bayar');
        let cara = 'tunai';
        const kembali = () => { const d = f.dibayar.value === '' ? t : Number(f.dibayar.value); document.getElementById('kembali-bayar').textContent = d >= t ? rp(d - t) : 'uang kurang'; };
        f.dibayar.addEventListener('input', kembali);
        f.addEventListener('click', (e) => {
          const u = e.target.closest('[data-uang]');
          if (u) { f.dibayar.value = u.dataset.uang; kembali(); return; }
          const c = e.target.closest('[data-cara]');
          if (!c || c.disabled) return;
          cara = c.dataset.cara;
          for (const b of f.querySelectorAll('[data-cara]')) b.classList.toggle('utama', b.dataset.cara === cara);
          document.getElementById('bagian-tunai').hidden = cara !== 'tunai';
          document.getElementById('bagian-transfer').hidden = cara !== 'transfer';
          (cara === 'tunai' ? f.dibayar : f.akun_id).focus();
        });
        document.getElementById('batal-dialog').onclick = () => { tutupDialog(); cari.focus(); };
        let sedang = false;
        f.onsubmit = async (ev) => {
          ev.preventDefault();
          if (sedang) return; // cegah Enter dobel menyimpan dua kali
          sedang = true;
          try {
            const h = await api('/pos/jual', { data: {
              items: keranjang.map((b) => ({ barang_id: b.id, jumlah: b.jumlah, harga: b.harga })), cara_bayar: cara,
              dibayar: cara === 'tunai' ? f.dibayar.value : undefined, akun_id: cara === 'transfer' ? f.akun_id.value : undefined,
              pelanggan_id: pelangganId || undefined, catatan: document.getElementById('catatan-kasir').value,
            } });
            keadaan.jaga = h.jaga;
            keranjang = []; pilih = -1;
            pilihPelanggan(null); document.getElementById('catatan-kasir').value = '';
            gambar(); gambarJaga();
            produk = await api('/pos/produk');
            if (mode === 'foto') gambarKisi();
            tampilBerhasil(h.faktur);
          } catch (err) { sedang = false; const g = document.getElementById('galat-dialog'); g.textContent = err.message; g.hidden = false; }
        };
      }
      function tampilBerhasil(fk) {
        bukaDialog(`<div class="kasir-berhasil">
          <h2>Tersimpan · ${esc(fk.nomor)}</h2>
          ${fk.cara_bayar === 'tunai' ? `<div class="kasir-total besar"><span>Kembalian</span><b>${rp(fk.kembali)}</b></div>` : `<p>Transfer / QRIS ${rp(fk.total)} ke ${esc(fk.akun || '')}.</p>`}
          ${fk.peringatan && fk.peringatan.length ? `<div class="peringatan kuning"><div>Stok menjadi minus: ${fk.peringatan.map(esc).join(', ')}. Perlu dihitung ulang.</div></div>` : ''}
          <div class="baris" style="margin-top:14px"><button class="tombol utama" id="baru-kasir" autofocus>Transaksi baru (Enter)</button><button class="tombol" id="struk-kasir">Cetak struk</button></div></div>`);
        document.getElementById('struk-kasir').onclick = () => cetakStruk(fk);
        const baru = document.getElementById('baru-kasir');
        baru.onclick = () => { tutupDialog(); cari.focus(); };
        baru.focus();
      }

      // ---------- Penjualan giliran ini (cetak ulang, batalkan) ----------
      async function tampilRiwayat() {
        const d = await api('/pos/jual');
        bukaDialog(`<div class="baris" style="justify-content:space-between"><h2 style="margin:0">Penjualan giliran ini</h2><button class="tombol kecil" id="batal-dialog">Tutup</button></div>
          ${d.length ? `<div class="bungkus-tabel dialog-lebar"><table>
            <tr><th>Nomor</th><th>Jam</th><th>Barang</th><th class="kanan">Total</th><th>Bayar</th><th></th></tr>
            ${d.map((j) => `<tr ${j.batal_pada ? 'style="opacity:.55"' : ''}><td class="mono">${esc(j.nomor)}</td><td>${esc(String(j.waktu).slice(11, 16))}</td><td>${esc(j.barang || '')}${j.pelanggan ? `<br><span class="redup kecil-teks">${esc(j.pelanggan)}</span>` : ''}</td>
              <td class="kanan"><b>${rp(j.total)}</b></td><td>${j.batal_pada ? `<span class="lencana s-batal">Dibatalkan</span><br><span class="redup kecil-teks">${esc(j.batal_alasan || '')}</span>` : esc(j.nama_cara)}</td>
              <td class="kanan" style="white-space:nowrap"><button class="tombol kecil" data-struk="${j.id}">Struk</button>${j.batal_pada ? '' : ` <button class="tombol kecil merah" data-batal="${j.id}">Batalkan</button>`}</td></tr>`).join('')}
          </table></div>` : '<p class="redup">Belum ada penjualan di giliran ini.</p>'}`);
        document.getElementById('batal-dialog').onclick = () => { tutupDialog(); cari.focus(); };
        document.getElementById('isi-dialog').onclick = async (e) => {
          const t = e.target.closest('button');
          if (!t) return;
          if (t.dataset.struk) cetakStruk(await api(`/pos/jual/${t.dataset.struk}`));
          else if (t.dataset.batal) tampilBatal(d.find((x) => String(x.id) === t.dataset.batal));
        };
      }
      function tampilBatal(j) {
        document.getElementById('isi-dialog').onclick = null;
        bukaDialog(`<form id="form-batal-jual">
          <h2>Batalkan ${esc(j.nomor)}</h2>
          <p class="redup">${esc(j.barang || '')} · ${rp(j.total)}. Stok dan uangnya dikembalikan; fakturnya tetap tersimpan dengan tanda batal.</p>
          <label>Alasan<input name="alasan" required minlength="3" maxlength="200" autofocus></label>
          <fieldset class="pilih-biaya"><legend>Persetujuan pengelola</legend>
            <label>Username pengelola<input name="pengelola" required autocomplete="off"></label>
            <label>Kata sandi pengelola<input name="sandi" type="password" required autocomplete="new-password"></label>
          </fieldset>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol merah">Batalkan penjualan</button><button type="button" class="tombol" id="batal-dialog">Kembali</button></div>
        </form>`);
        document.getElementById('batal-dialog').onclick = tampilRiwayat;
        document.getElementById('form-batal-jual').onsubmit = async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          try {
            const h = await api(`/pos/jual/${j.id}/batal`, { data: { alasan: f.alasan.value, pengelola: f.pengelola.value, sandi: f.sandi.value } });
            keadaan.jaga = h.jaga;
            gambarJaga();
            produk = await api('/pos/produk');
            await tampilRiwayat();
          } catch (err) { const g = document.getElementById('galat-dialog'); g.textContent = err.message; g.hidden = false; }
        };
      }

      // ---------- Selesai jaga ----------
      function tampilSelesai() {
        const r = keadaan.jaga.ringkas;
        bukaDialog(`<form id="form-selesai-jaga">
          <h2>Selesai jaga</h2>
          <dl class="rinci"><dt>Uang laci saat mulai</dt><dd>${rp(r.uang_awal)}</dd><dt>Penjualan tunai</dt><dd>${rp(r.tunai)}</dd><dt>Penjualan transfer / QRIS</dt><dd>${rp(r.transfer)}</dd></dl>
          <label>Hitung semua uang di laci, lalu isi jumlahnya (Rp)<input name="uang_hitung" type="number" min="0" required autofocus></label>
          <label>Catatan <span class="redup kecil-teks">(tidak wajib)</span><input name="catatan" maxlength="200" placeholder="misalnya: kembalian kurang seribu"></label>
          <p class="galat" id="galat-dialog" hidden></p>
          <div class="baris"><button class="tombol utama">Selesai jaga</button><button type="button" class="tombol" id="batal-dialog">Kembali</button></div>
        </form>`);
        document.getElementById('batal-dialog').onclick = () => { tutupDialog(); cari.focus(); };
        document.getElementById('form-selesai-jaga').onsubmit = async (ev) => {
          ev.preventDefault();
          const f = ev.target;
          if (keranjang.length && !await tanya('Daftar belanja masih berisi barang yang belum dibayar. Tetap selesai jaga?', { ya: 'Tetap selesai jaga' })) return;
          try {
            const h = await api('/pos/jaga/selesai', { data: { uang_hitung: f.uang_hitung.value, catatan: f.catatan.value } });
            tutupDialog();
            HAL.kasir.tinggal();
            keadaan = await api('/pos/keadaan');
            keranjang = [];
            const s = h.selisih;
            tampilMulai(`<div class="peringatan ${s === 0 ? 'hijau' : 'kuning'}"><div><b>Jaga selesai.</b> Uang dihitung ${rp(h.uang_hitung)}, seharusnya ${rp(h.uang_seharusnya)}. ${s === 0 ? 'Uang pas, tidak ada selisih.' : `${s > 0 ? 'Lebih' : 'Kurang'} ${rp(Math.abs(s))}. Sudah dicatat untuk pemilik.`}</div></div>`);
          } catch (err) { const g = document.getElementById('galat-dialog'); g.textContent = err.message; g.hidden = false; }
        };
      }

      gambar(); gambarJaga();
      if (mode === 'foto') gambarKisi();
      cari.focus();
    };

    if (keadaan.jaga) await tampilKasir(); else tampilMulai();
  },
};

/** Struk untuk printer kertas gulung 58 mm (juga terbaca di printer biasa). Memuat total jumlah barang. */
function cetakStruk(f) {
  const kop = kepalaCetak(f.perusahaan_id);
  const usaha = kop.nama || (document.querySelector('[data-nama-usaha]') || {}).textContent || '';
  const j = window.open('', '_blank', 'width=360,height=640');
  if (!j) { beritahu('Jendela cetak diblokir browser. Izinkan pop-up untuk alamat ini, lalu coba lagi.'); return; }
  j.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Struk ${esc(f.nomor)}</title><style>
    @page { size: portrait; margin: 2mm; }
    body { font: 11px/1.35 "Courier New", monospace; color: #000; margin: 0 auto; max-width: 72mm; }
    h1 { font-size: 13px; text-align: center; margin: 0; } .t { text-align: center; } .k { text-align: right; }
    hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; } table { width: 100%; border-collapse: collapse; } td { vertical-align: top; padding: 0; }
    .b { font-weight: 700; font-size: 12px; } .batal { text-align: center; font-weight: 700; border: 1px solid #000; margin: 4px 0; }
  </style></head><body>
    <h1>${esc(usaha)}</h1><div class="t">${esc(f.toko || '')}</div><hr>
    <div>${esc(f.nomor)}</div><div>${esc(tgl(f.waktu))} · ${esc(f.kasir || '')}</div>${f.pelanggan ? `<div>Pelanggan: ${esc(f.pelanggan)}</div>` : ''}
    ${f.batal_pada ? '<div class="batal">DIBATALKAN</div>' : ''}<hr>
    <table>${f.items.map((i) => `<tr><td colspan="2">${esc(i.nama)}</td></tr><tr><td>${i.jumlah} x ${rp(i.harga)}</td><td class="k">${rp(i.jumlah * i.harga)}</td></tr>`).join('')}</table><hr>
    <table><tr><td>Jumlah barang</td><td class="k">${f.total_qty}</td></tr><tr class="b"><td>TOTAL</td><td class="k">${rp(f.total)}</td></tr>
      <tr><td>${esc(f.nama_cara || '')}</td><td class="k">${rp(f.dibayar)}</td></tr>${f.cara_bayar === 'tunai' ? `<tr><td>Kembali</td><td class="k">${rp(f.kembali)}</td></tr>` : ''}</table>
    ${f.catatan ? `<hr><div>Catatan: ${esc(f.catatan)}</div>` : ''}<hr><div class="t">Terima kasih</div>
  </body></html>`);
  j.document.close();
  j.focus();
  j.print();
}
