// Isian rincian produk (barcode, jenis, satuan, kategori, harga jual, dus, isi bundle) untuk dialog
// "Barang baru" dan "Ubah" di Stok Barang. Dipisah dari hal-stok.js supaya berkas itu tidak membengkak.

/** Tulisan isi bundle: "Aulet Cream 40 x1 + Bellina Black 40 x1". */
function tulisIsiBundle(isi) {
  return (isi || []).map((i) => `${i.kode} x${i.jumlah}`).join(' + ');
}

/**
 * HTML isian rincian. `b` = barang yang diubah (kosong untuk barang baru), `semua` = daftar barang (untuk saran dus),
 * `kategori` = kategori yang sudah pernah dipakai (untuk saran ketik).
 */
function isianProduk(b = {}, semua = [], kategori = []) {
  const bundle = b.jenis === 'bundle';
  return `
    <div class="baris">
      <label>Jenis barang<select name="jenis"><option value="satuan" ${bundle ? '' : 'selected'}>Satuan</option><option value="bundle" ${bundle ? 'selected' : ''}>Bundle (paket berisi beberapa barang)</option></select></label>
      <label>Barcode <span class="redup kecil-teks">(opsional)</span><input name="barcode" maxlength="60" value="${esc(b.barcode || '')}" placeholder="scan atau ketik"></label>
    </div>
    <div class="baris">
      <label>Kategori<input name="kategori" maxlength="60" list="daftar-kategori" value="${esc(b.kategori || '')}" placeholder="misalnya: Heels, Kemasan"></label>
      <label>Satuan<input name="satuan" maxlength="20" value="${esc(b.satuan || 'pcs')}" placeholder="pcs, pasang, paket"></label>
      <label>Harga jual (Rp)<input name="harga_jual" type="number" min="0" value="${b.harga_jual || ''}"></label>
    </div>
    <datalist id="daftar-kategori">${kategori.map((k) => `<option value="${esc(k)}">`).join('')}</datalist>
    <div data-hanya="satuan">
      <label>Dus / kemasan <span class="redup kecil-teks">(opsional)</span><input name="kemasan" maxlength="80" list="daftar-dus" value="${esc(b.kemasan || '')}" placeholder="kode barang dus, misalnya: Dus Sepatu"></label>
      <p class="redup kecil-teks" style="margin-top:-6px">Kalau diisi, tiap 1 barang ini keluar untuk pesanan, stok dusnya ikut berkurang 1. Dus pesanan retur tidak kembali ke stok dan dicatat sebagai biaya.</p>
      <datalist id="daftar-dus">${semua.filter((x) => x.aktif && x.jenis !== 'bundle' && x.id !== b.id).map((x) => `<option value="${esc(x.kode)}">`).join('')}</datalist>
    </div>
    <div data-hanya="bundle">
      <label>Isi bundle<input name="isi" maxlength="600" value="${esc(tulisIsiBundle(b.isi))}" placeholder="Aulet Cream 40 x1 + Bellina Black 40 x1"></label>
      <p class="redup kecil-teks" style="margin-top:-6px">Tulis kode barang dan jumlahnya, dipisah tanda +. Bundle tidak punya stok dan HPP sendiri: saat terjual, stok tiap isinya yang berkurang, dan HPP-nya jumlah HPP isinya. Perubahan isi hanya berlaku untuk pesanan berikutnya; pesanan yang barangnya sudah keluar tidak berubah.</p>
    </div>`;
}

/** Tampilkan isian sesuai jenisnya; bagian yang tidak berlaku (dan isian bertanda data-hanya di form) disembunyikan. */
function pasangIsianProduk(form) {
  const atur = () => {
    for (const el of form.querySelectorAll('[data-hanya]')) el.hidden = el.dataset.hanya !== form.jenis.value;
  };
  form.jenis.addEventListener('change', atur);
  atur();
}

/** Nilai isian rincian untuk dikirim ke server. */
function kumpulkanProduk(form) {
  const bundle = form.jenis.value === 'bundle';
  return {
    jenis: form.jenis.value, barcode: form.barcode.value, kategori: form.kategori.value, satuan: form.satuan.value,
    harga_jual: form.harga_jual.value === '' ? 0 : form.harga_jual.value,
    kemasan: bundle ? '' : form.kemasan.value,
    ...(bundle ? { isi: form.isi.value } : {}),
  };
}
