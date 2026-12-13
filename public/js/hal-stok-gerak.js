// Gudang > Stok Masuk dan Stok Keluar: banyak barang sekaligus di luar pesanan dan pembelian
// (produksi, barang kembali, contoh foto, dipakai sendiri, hilang, dan sejenisnya). Hasilnya tercatat di Riwayat Keluar-Masuk.

/** Satu halaman form stok. `jenis` = 'masuk' | 'keluar'. */
async function halStokGerak(isi, jenis) {
  const masuk = jenis === 'masuk';
  const data = await api('/stok');
  const bolehHarga = data.ringkas.nilaiStok !== undefined; // HPP hanya dikirim ke akun yang boleh melihatnya
  const barang = data.baris.filter((b) => b.aktif && b.jenis !== 'bundle').map((b) => ({ kode: b.kode, nama: b.nama, barcode: b.barcode || '', stok: b.stok }));
  isi.innerHTML = `
    ${kepala(masuk ? 'Stok Masuk' : 'Stok Keluar', masuk
    ? 'Barang masuk di luar pembelian, misalnya dari produksi atau barang yang kembali. Barang dari pemasok dicatat di Pembelian > Barang Masuk.'
    : 'Barang keluar di luar pesanan: contoh foto, dipakai sendiri, hadiah, hilang, dan sejenisnya. Barang rusak dicatat di Barang Rijek; selisih hitung fisik lewat Stok Opname.')}
    <div id="hasil-gerak"></div>
    <form id="form-gerak">
      <div class="kartu">
        ${masuk
    ? '<label>Keterangan (opsional)<input name="keterangan" maxlength="200" placeholder="misalnya: dari produksi 10 Des"></label>'
    : `<label>Alasan<input name="alasan" maxlength="200" required minlength="3" placeholder="misalnya: contoh untuk foto katalog"></label>
          <fieldset class="pilih-biaya"><legend>Dicatat sebagai biaya?</legend>
            <label class="centang"><input type="radio" name="biaya" value="ya" required> <span><b>Ya, jadi biaya.</b> Barangnya tidak akan kembali (contoh foto, hadiah, dipakai sendiri, hilang). Nilainya mengurangi laba.</span></label>
            <label class="centang"><input type="radio" name="biaya" value="tidak" required> <span><b>Tidak.</b> Hanya stoknya yang berkurang (dipinjam, dititipkan, dipindah).</span></label>
          </fieldset>`}
      </div>
      <div class="kartu"><h2>Barang ${masuk ? 'yang masuk' : 'yang keluar'}</h2><div id="isian-gerak"></div>
        ${masuk && bolehHarga ? '<p class="redup kecil-teks">Harga beli boleh dikosongkan (HPP tidak berubah). Kalau diisi, HPP dihitung ulang sebagai rata-rata stok lama dan barang yang masuk.</p>' : ''}
        ${masuk ? '' : '<p class="redup kecil-teks">Jumlah keluar tidak boleh melebihi stok. Stok tiap barang terlihat di daftar hasil pencarian.</p>'}</div>
      <p class="galat" id="galat-gerak" hidden></p>
      <div class="baris"><button class="tombol utama">Simpan ${masuk ? 'stok masuk' : 'stok keluar'}</button><a class="tombol" href="#/mutasi">Riwayat Keluar-Masuk</a></div>
    </form>`;
  const isian = pasangIsianBarang(document.getElementById('isian-gerak'), { harga: masuk && bolehHarga, catatan: true, kode: barang, labelHarga: 'Harga beli / pcs (Rp, opsional)' });
  const f = document.getElementById('form-gerak');
  jagaForm(f);
  const galat = document.getElementById('galat-gerak');
  let sedang = false;
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    if (sedang) return;
    galat.hidden = true;
    const items = isian.kumpulkan();
    if (!masuk && !await tanya(`Keluarkan ${items.length} jenis barang dari stok?`, { ya: 'Keluarkan', bahaya: true })) return;
    sedang = true;
    try {
      const h = masuk
        ? await api('/stok/masuk', { data: { keterangan: f.keterangan.value, items } })
        : await api('/stok/keluar', { data: { alasan: f.alasan.value, biaya: f.biaya.value === 'ya', items } });
      await halStokGerak(isi, jenis); // form kosong lagi, stok di daftar pencarian ikut terbaru
      document.getElementById('hasil-gerak').innerHTML = `<div class="peringatan hijau"><div><b>${h.jumlah} jenis barang (${h.pcs} pcs) ${masuk ? 'masuk' : 'keluar'}.</b> Tercatat di Riwayat Keluar-Masuk.</div><a class="tombol kecil" href="#/mutasi">Lihat riwayat</a></div>`;
    } catch (err) { galat.textContent = err.message; galat.hidden = false; sedang = false; }
  };
}

HAL['stok-masuk'] = { muat: (isi) => halStokGerak(isi, 'masuk') };
HAL['stok-keluar'] = { muat: (isi) => halStokGerak(isi, 'keluar') };
