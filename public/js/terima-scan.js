// Mode scan untuk dokumen Barang Masuk yang memenuhi PO.
//   - Hanya barang yang ADA di PO yang diterima scan-nya; kode lain ditolak tanpa menampilkan data barang itu.
//   - Tiap scan menambah 1 ke barangnya. Tabelnya hanya memuat barang PO: sisa, sudah di-scan, dan selisihnya.
//   - Barang yang ikut datang padahal tidak dipesan ditambahkan lewat pencarian khusus "Barang di luar PO".
function pasangScanPo({ form, badan, barisHtml, poTerbuka, daftarBarang, hitung }) {
  const panel = document.getElementById('panel-scan-po');
  if (!panel) return { aktif: () => false, segarkan() {} };
  const isi = document.getElementById('isi-scan-po');
  const tombol = document.getElementById('mulai-scan-po');
  const masukan = document.getElementById('input-scan-po');
  const pesan = document.getElementById('pesan-scan-po');
  const tabel = document.getElementById('tabel-scan-po');
  const cariLuar = document.getElementById('cari-luar-po');
  let aktif = false;

  const rapi = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const po = () => (form.po_id ? poTerbuka.find((x) => String(x.id) === form.po_id.value) : null);
  const barisUntuk = (kode) => [...badan.querySelectorAll('tr')].find((tr) => rapi(tr.querySelector('[name=kode]').value) === rapi(kode));
  const jumlahDi = (tr) => (tr ? Number(tr.querySelector('[name=jumlah]').value) || 0 : 0);
  /** Kode barang dari yang di-scan: barcode dicocokkan dulu, lalu kode. Yang tidak dikenal dikembalikan apa adanya. */
  const kodeDari = (teks) => {
    const k = rapi(teks);
    const b = daftarBarang.find((x) => (x.barcode && rapi(x.barcode) === k)) || daftarBarang.find((x) => rapi(x.kode) === k);
    return b ? b.kode : String(teks).replace(/\s+/g, ' ').trim();
  };
  const tampil = (warna, teks) => { pesan.innerHTML = `<div class="peringatan ${warna}"><div>${esc(teks)}</div></div>`; };

  const gambar = () => {
    const p = po();
    const bisa = !!(p && p.items.length);
    panel.hidden = !bisa;
    if (!bisa) aktif = false;
    isi.hidden = !aktif;
    tombol.textContent = aktif ? 'Selesai scan' : 'Mulai scan';
    tombol.classList.toggle('utama', !aktif);
    if (!aktif) return;
    const dalam = new Set(p.items.map((i) => rapi(i.kode)));
    const luar = [...badan.querySelectorAll('tr')].map((tr) => ({ kode: tr.querySelector('[name=kode]').value.trim(), jumlah: jumlahDi(tr) }))
      .filter((x) => x.kode && x.jumlah > 0 && !dalam.has(rapi(x.kode)));
    const lencana = (scan, sisa) => (scan === 0 ? '<span class="lencana s-dikirim">belum</span>'
      : scan < sisa ? `<span class="lencana s-packing">kurang ${sisa - scan}</span>`
        : scan === sisa ? '<span class="lencana s-selesai">lengkap</span>' : `<span class="lencana s-retur">lebih ${scan - sisa}</span>`);
    const total = p.items.reduce((s, i) => s + jumlahDi(barisUntuk(i.kode)), 0);
    tabel.innerHTML = `<table>
      <tr><th>Barang di PO</th><th class="kanan">Sisa di PO</th><th class="kanan">Sudah di-scan</th><th>Keadaan</th></tr>
      ${p.items.map((i) => { const n = jumlahDi(barisUntuk(i.kode)); return `<tr><td>${kodeBerfoto(i.kode)}</td><td class="kanan">${i.jumlah}</td><td class="kanan"><b class="stok-angka">${n}</b></td><td>${lencana(n, i.jumlah)}</td></tr>`; }).join('')}
      ${luar.map((x) => `<tr><td>${kodeBerfoto(x.kode)} <span class="lencana s-batal">di luar PO</span></td><td class="kanan">-</td><td class="kanan"><b class="stok-angka">${x.jumlah}</b></td><td></td></tr>`).join('')}
      <tr><th>Total barang PO</th><th class="kanan">${p.items.reduce((s, i) => s + i.jumlah, 0)}</th><th class="kanan">${total}</th><th></th></tr>
    </table>`;
  };

  tombol.onclick = () => {
    const p = po();
    if (!p) return;
    if (!aktif) {
      // Hitungan dimulai dari nol. Kalau jumlahnya sudah diubah tangan (bukan isian awal = sisa PO), tanya dulu.
      const diubah = p.items.some((i) => { const n = jumlahDi(barisUntuk(i.kode)); return n !== 0 && n !== i.jumlah; });
      if (diubah && !confirm('Jumlah barang PO yang sudah diisi akan dikosongkan dan dihitung ulang dari hasil scan. Lanjut?')) return;
      for (const i of p.items) { const tr = barisUntuk(i.kode); if (tr) tr.querySelector('[name=jumlah]').value = ''; }
      pesan.innerHTML = '';
    }
    aktif = !aktif;
    hitung();
    gambar();
    if (aktif) masukan.focus();
  };

  const scan = (teks) => {
    const p = po();
    if (!p) return;
    const kode = kodeDari(teks);
    const item = p.items.find((i) => rapi(i.kode) === rapi(kode));
    if (!item) {
      bunyi('tolak');
      tampil('merah', `"${String(teks).trim()}" bukan barang di PO ini. Kalau memang ikut datang, tambahkan lewat "Barang di luar PO" di bawah.`);
      return;
    }
    let tr = barisUntuk(item.kode);
    if (!tr) { badan.insertAdjacentHTML('beforeend', barisHtml({ kode: item.kode, harga: item.harga })); tr = badan.lastElementChild; }
    const kotak = tr.querySelector('[name=jumlah]');
    const n = jumlahDi(tr) + 1;
    kotak.value = n;
    if (n > item.jumlah) { bunyi('awas'); tampil('kuning', `${item.kode}: ${n}, melebihi sisa PO (${item.jumlah}).`); }
    else { bunyi('ok'); tampil('hijau', `${item.kode}: ${n} dari ${item.jumlah}`); }
    hitung();
    gambar();
  };
  // Enter di kotak scan tidak boleh ikut menyimpan formulir.
  masukan.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const teks = masukan.value;
    masukan.value = '';
    if (teks.trim()) scan(teks);
  });

  const tambahLuar = () => {
    const p = po();
    const kode = kodeDari(cariLuar.value);
    if (!p || !kode) return;
    if (p.items.some((i) => rapi(i.kode) === rapi(kode))) { tampil('kuning', `${kode} ada di PO ini. Scan saja barangnya.`); return; }
    const tr = barisUntuk(kode);
    if (tr) tr.querySelector('[name=jumlah]').value = jumlahDi(tr) + 1;
    else badan.insertAdjacentHTML('beforeend', barisHtml({ kode, jumlah: 1 }));
    cariLuar.value = '';
    tampil('kuning', `${kode} ditambahkan sebagai barang di luar PO. Ubah jumlahnya di daftar barang di bawah.`);
    hitung();
    gambar();
  };
  document.getElementById('tambah-luar-po').onclick = tambahLuar;
  // Pencarian keyboard: hanya barang yang TIDAK ada di PO ini yang ditawarkan.
  pasangCariBarang(cariLuar, {
    barang: () => { const p = po(); const dalam = new Set(p ? p.items.map((i) => rapi(i.kode)) : []); return daftarBarang.filter((b) => !dalam.has(rapi(b.kode))); },
    pilih: (b) => { cariLuar.value = b.kode; tambahLuar(); },
  });

  badan.addEventListener('input', gambar);
  badan.addEventListener('click', () => setTimeout(gambar, 0)); // baris dihapus
  if (form.po_id) form.po_id.addEventListener('change', () => { aktif = false; pesan.innerHTML = ''; gambar(); });
  gambar();
  return { aktif: () => aktif, segarkan: gambar };
}
