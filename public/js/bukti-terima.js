// Dokumen cetak "Bukti Rincian Barang Masuk" satu kedatangan, dipakai halaman PO dan halaman Barang Masuk.
// Data dari GET /api/terima/:id; harga hanya ada bila pengguna boleh melihat harga beli (total_nilai terkirim).

const STATUS_BUKTI = { selesai: 'Sudah diposting', draf: 'Draf', batal: 'Dibatalkan' };

/** Isi dokumen (tanpa kop) untuk cetakDokumen. Semua teks dari pengguna di-esc() di sini. */
function isiBuktiTerima(d) {
  const adaPo = !!d.nomor_po;
  const harga = d.total_nilai !== undefined;
  const luar = d.items.filter((i) => adaPo && i.luar_po);
  const pcs = (xs) => xs.reduce((s, i) => s + i.jumlah, 0);
  const uang = (i) => (i.harga ? rp(i.harga) : '-');
  const subtotal = (i) => (i.harga ? rp(i.harga * i.jumlah) : '-');
  const kolom = 5 + (adaPo ? 1 : 0); // kolom sebelum harga
  const pisah = luar.length ? (n, m) => ` (Sesuai PO ${n} · Di Luar PO ${m})` : () => '';
  return `<dl>
      <dt>Nomor</dt><dd>${esc(d.nomor || '(draf)')}</dd>
      ${adaPo ? `<dt>Untuk PO</dt><dd>${esc(d.nomor_po)}</dd>${d.ke ? `<dt>Kedatangan</dt><dd>ke-${d.ke}</dd>` : ''}` : ''}
      <dt>Tanggal datang</dt><dd>${esc(tgl(d.tanggal, false))}</dd>
      <dt>Pemasok / pengirim</dt><dd>${esc(d.pemasok || '-')}</dd>
      <dt>Surat jalan / nota</dt><dd>${esc(d.referensi || '-')}</dd>
      <dt>Catatan</dt><dd>${esc(d.catatan || '-')}</dd>
      <dt>Status</dt><dd>${esc(STATUS_BUKTI[d.status] || d.status)}</dd>
    </dl>
    <table>
      <thead><tr><th>No</th><th>Kode</th><th>Nama barang</th><th>Lokasi</th>${adaPo ? '<th>Tanda</th>' : ''}<th class="kanan">Jumlah</th>${harga ? '<th class="kanan">Harga beli</th><th class="kanan">Subtotal</th>' : ''}</tr></thead>
      <tbody>
      ${d.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.kode)}</td><td>${esc(i.nama || '')}</td><td>${esc(i.lokasi || '-')}</td>${adaPo ? `<td>${i.luar_po ? '<b>Di Luar PO</b>' : 'Sesuai PO'}</td>` : ''}<td class="kanan">${i.jumlah}</td>${harga ? `<td class="kanan">${uang(i)}</td><td class="kanan">${subtotal(i)}</td>` : ''}</tr>`).join('')}
      <tr><th colspan="${kolom - 1}">Total</th><th class="kanan">${d.total_pcs}</th>${harga ? `<th></th><th class="kanan">${rp(d.total_nilai)}</th>` : ''}</tr>
      </tbody>
    </table>
    ${luar.length ? `<h3 style="margin:16px 0 0">Barang di Luar PO</h3>
    <p style="margin:2px 0 0">Tidak dipesan di PO. Pastikan ikut ditagih atau dikembalikan ke pemasok.</p>
    <table><thead><tr><th>Kode</th><th>Nama barang</th><th class="kanan">Jumlah</th>${harga ? '<th class="kanan">Harga beli</th><th class="kanan">Subtotal</th>' : ''}</tr></thead>
      <tbody>${luar.map((i) => `<tr><td>${esc(i.kode)}</td><td>${esc(i.nama || '')}</td><td class="kanan">${i.jumlah}</td>${harga ? `<td class="kanan">${uang(i)}</td><td class="kanan">${subtotal(i)}</td>` : ''}</tr>`).join('')}</tbody></table>` : ''}
    <dl style="margin-top:14px">
      <dt>Total jenis barang</dt><dd><b>${d.items.length} jenis</b>${pisah(d.items.length - luar.length, luar.length)}</dd>
      <dt>Total kuantitas</dt><dd><b>${d.total_pcs} pcs</b>${pisah(d.total_pcs - pcs(luar), pcs(luar))}</dd>
    </dl>
    <div class="ttd"><div>Penerima / Gudang</div><div>Pemeriksa</div></div>`;
}

/** Buka jendela cetak Bukti Rincian Barang Masuk untuk satu dokumen dari GET /api/terima/:id. */
function cetakBuktiTerima(d) {
  cetakDokumenMilik(d.perusahaan_id, `Bukti Rincian Barang Masuk ${d.nomor || ''}`, isiBuktiTerima(d));
}
