// Alat bersama halaman Pembelian (Pengajuan, Purchase Order, Retur ke Pemasok).

/**
 * Tabel isian barang yang bisa ditambah / dihapus barisnya.
 *   harga   = tampilkan kolom harga per pcs        catatan = tampilkan kolom catatan
 *   kode    = daftar barang untuk pencarian [{ kode, nama, barcode, stok }]
 *   saranHarga = { "kode huruf kecil": harga } untuk mengisi kolom harga yang masih kosong (tetap bisa diubah)
 * Baris dengan `rijek_id` (dari menu Barang Rijek) tidak bisa diubah, hanya dihapus.
 * Mengembalikan { kumpulkan(), isi(items), tambah(items) }.
 */
function pasangIsianBarang(wadah, { items = [], harga = false, catatan = false, kode = [], labelHarga = 'Harga beli / pcs (Rp)', saranHarga = null } = {}) {
  const baris = (it = {}) => `<tr ${it.rijek_id ? `data-rijek="${esc(it.rijek_id)}"` : ''}>
    <td><input name="kode" value="${esc(it.kode || '')}" placeholder="Kode barang" maxlength="80" aria-label="Kode barang" ${it.rijek_id ? 'readonly' : ''}>
      ${it.rijek_id ? `<span class="redup kecil-teks">dari Barang Rijek ${esc(it.nomor_rijek || it.nomor || '')}</span>` : ''}</td>
    <td style="width:120px"><input name="jumlah" type="number" min="1" value="${esc(it.jumlah || '')}" aria-label="Jumlah" ${it.rijek_id ? 'readonly' : ''}></td>
    ${harga ? `<td style="width:170px"><input name="harga" type="number" min="0" value="${esc(it.harga ?? '')}" aria-label="${esc(labelHarga)}" ${it.rijek_id ? 'readonly' : ''}></td>` : ''}
    ${catatan ? `<td><input name="catatan_barang" maxlength="120" value="${esc(it.catatan || '')}" aria-label="Catatan"></td>` : ''}
    <td style="width:44px"><button type="button" class="tombol kecil" data-buang title="Hapus baris" aria-label="Hapus baris">×</button></td></tr>`;
  const adaPemasok = !!(wadah.closest('form') && wadah.closest('form').querySelector('[name=pemasok_id], [name=pemasok]'));
  wadah.innerHTML = `
    <div class="kasir-cari" style="margin-bottom:10px"><input data-cari-barang placeholder="Cari barang: SKU / Kode Item / barcode, lalu Enter" aria-label="Cari barang"></div>
    <p class="redup kecil-teks" style="margin:-4px 0 8px">Enter cari / pilih · ↑/↓ pilih baris · ketik angka untuk mengubah jumlah · ${harga ? 'F4 ubah harga · ' : ''}Delete hapus baris · ${adaPemasok ? 'F2 pemasok · ' : ''}F8 simpan · Tab ke Jumlah${harga ? ' / Harga' : ''}, Enter kembali ke pencarian</p>
    <div class="bungkus-tabel"><table>
      <thead><tr><th>Kode barang</th><th>Jumlah (pcs)</th>${harga ? `<th>${esc(labelHarga)}</th>` : ''}${catatan ? '<th>Catatan</th>' : ''}<th></th></tr></thead>
      <tbody></tbody>
    </table></div>
    <div class="baris" style="margin-top:10px;align-items:center"><button type="button" class="tombol kecil" data-tambah>+ Baris</button><button type="button" class="tombol kecil" data-dari-file>Isi dari file</button><a class="redup kecil-teks" href="/api/impor/daftar-barang/contoh" download>contoh format</a><input type="file" accept=".xlsx,.xls,.csv" data-file-barang hidden><span class="redup" data-jumlah></span></div>
    ${harga && saranHarga ? '<p class="redup kecil-teks" style="margin:8px 0 0">Harga terisi otomatis dari pembelian terakhir barang itu (atau HPP-nya) dan tetap bisa diubah. Barang yang belum pernah dibeli dan HPP-nya belum diisi harganya kosong: isi sendiri. Setelah barangnya datang, pembelian berikutnya terisi otomatis.</p>' : ''}`;
  const badan = wadah.querySelector('tbody');
  const kumpulkan = () => [...badan.children].map((tr) => ({
    kode: tr.querySelector('[name=kode]').value.trim(),
    jumlah: Number(tr.querySelector('[name=jumlah]').value),
    harga: harga ? tr.querySelector('[name=harga]').value : undefined,
    catatan: catatan ? tr.querySelector('[name=catatan_barang]').value : undefined,
    rijek_id: tr.dataset.rijek ? Number(tr.dataset.rijek) : undefined,
  })).filter((b) => b.kode);
  const hitung = () => {
    const b = kumpulkan();
    const pcs = b.reduce((s, x) => s + (x.jumlah || 0), 0);
    const nilai = b.reduce((s, x) => s + (x.jumlah || 0) * (Number(x.harga) || 0), 0);
    wadah.querySelector('[data-jumlah]').textContent = `${b.length} jenis barang, ${pcs} pcs${harga && nilai ? `, nilai ${rp(nilai)}` : ''}`;
  };
  /** Kolom harga yang masih kosong diisi harga beli terakhir barang itu. Harga yang sudah diketik tidak disentuh. */
  const isiSaran = (tr) => {
    if (!harga || !saranHarga || tr.dataset.rijek) return;
    const h = tr.querySelector('[name=harga]');
    const s = saranHarga[tr.querySelector('[name=kode]').value.replace(/\s+/g, ' ').trim().toLowerCase()];
    if (h.value === '' && s) { h.value = s; h.title = 'Terisi otomatis dari harga beli terakhir. Bisa diubah.'; h.placeholder = ''; }
    // Barang yang belum pernah dibeli dan belum punya HPP tidak punya harga untuk diusulkan: beri tahu, jangan diam saja.
    else if (h.value === '' && tr.querySelector('[name=kode]').value.trim()) { h.placeholder = 'belum ada, isi sendiri'; h.title = 'Barang ini belum pernah dibeli dan HPP-nya belum diisi, jadi belum ada harga yang bisa diusulkan.'; }
  };
  const isiSaranSemua = () => { for (const tr of badan.children) isiSaran(tr); };
  const isi = (daftar) => { badan.innerHTML = (daftar.length ? daftar : [{}, {}, {}]).map(baris).join(''); isiSaranSemua(); hitung(); };
  const tambah = (daftar) => {
    for (const tr of [...badan.children]) if (!tr.querySelector('[name=kode]').value.trim()) tr.remove();
    badan.insertAdjacentHTML('beforeend', daftar.map(baris).join(''));
    isiSaranSemua();
    hitung();
  };
  badan.addEventListener('input', hitung);
  badan.addEventListener('change', (e) => { if (e.target.name === 'kode') { isiSaran(e.target.closest('tr')); hitung(); } });
  badan.addEventListener('click', (e) => { if (e.target.closest('[data-buang]')) { e.target.closest('tr').remove(); hitung(); } });
  wadah.querySelector('[data-tambah]').onclick = () => { badan.insertAdjacentHTML('beforeend', baris()); badan.lastElementChild.querySelector('input').focus(); };
  // Isi banyak baris sekaligus dari file Excel / CSV (kolom: Kode, Jumlah, Harga, Catatan).
  const pilihFile = wadah.querySelector('[data-file-barang]');
  wadah.querySelector('[data-dari-file]').onclick = () => { pilihFile.value = ''; pilihFile.click(); };
  pilihFile.onchange = async () => {
    if (!pilihFile.files[0]) return;
    try {
      const dariFile = await api('/impor/daftar-barang/baca', { file: pilihFile.files[0] });
      tambah(dariFile.map((b) => ({ kode: b.kode, jumlah: b.jumlah, harga: b.harga, catatan: b.catatan })));
    } catch (err) { beritahu(err.message); }
  };
  pasangCariKeTabel(wadah.querySelector('[data-cari-barang]'), badan, {
    barang: () => kode,
    // Baris dari Barang Rijek tidak bisa diubah, jadi tidak dianggap kembar: barang yang sama boleh ditambah sebagai baris biasa.
    kodeBaris: (tr) => (tr.dataset.rijek ? '' : tr.querySelector('[name=kode]').value),
    tambahBaris: (b) => {
      // Baris kosong pertama dipakai dulu; kalau tidak ada, tambah baris baru.
      let tr = [...badan.children].find((x) => !x.querySelector('[name=kode]').value.trim() && !x.dataset.rijek);
      if (!tr) { badan.insertAdjacentHTML('beforeend', baris()); tr = badan.lastElementChild; }
      tr.querySelector('[name=kode]').value = b.kode;
      isiSaran(tr);
      hitung();
      return tr;
    },
  });
  isi(items);
  return { kumpulkan, isi, tambah };
}

/** Lencana status dokumen pembelian. `warna` = peta status -> kelas lencana. */
function lencanaDok(status, nama, warna) {
  return `<span class="lencana ${warna[status] || ''}">${esc(nama || status)}</span>`;
}

/** Jalankan satu tombol aksi dengan pengaman klik dobel; kesalahan ditampilkan di elemen `galat`. */
function pasangAksi(idTombol, galat, kerja) {
  const t = document.getElementById(idTombol);
  if (!t) return;
  t.onclick = async () => {
    galat.hidden = true;
    t.disabled = true;
    try { await kerja(); } catch (err) { galat.textContent = err.message; galat.hidden = false; }
    if (t.isConnected) t.disabled = false;
  };
}
