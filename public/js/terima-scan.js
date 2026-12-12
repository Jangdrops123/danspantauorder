// Mode scan untuk dokumen Barang Masuk yang memenuhi PO.
//   - Tiap scan menambah 1 ke barangnya. Barang yang tidak ada di PO tetap diterima, ditandai "Di Luar PO"
//     (PO tetap harus ditutup manual bila ada barang di luar PO atau jumlah lebih).
//   - Tabelnya memuat barang PO (sisa, sudah di-scan, selisih) lalu barang di luar PO.
//   - Barang di luar PO juga bisa dicari lewat nama di kotak "Barang di luar PO".
//   - Kode yang sama dalam 400 ms dianggap satu scan (pembaca barcode kadang mengirim dua kali).
const rapiKode = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Tanda satu baris barang untuk PO terpilih `p` (atau null): di luar PO, lebih / kurang dari sisa, atau pas sesuai PO.
 * Jumlah kosong / 0 (barang belum datang) tanpa tanda.
 */
function tandaPo(p, kode, jumlah) {
  const t = { luar: false, lebih: 0, kurang: 0, sesuai: false };
  if (!p || !p.kode_po) return t; // PO yang isinya tidak dimuat (mis. draf untuk PO yang sudah ditutup)
  const k = rapiKode(kode);
  if (!p.kode_po.some((x) => rapiKode(x) === k)) return { ...t, luar: true };
  const n = Number(jumlah) || 0;
  if (!n) return t;
  const item = p.items.find((i) => rapiKode(i.kode) === k);
  const sisa = item ? item.jumlah : 0;
  return { ...t, lebih: Math.max(0, n - sisa), kurang: Math.max(0, sisa - n), sesuai: n === sisa };
}

function lencanaPo(t) {
  if (t.luar) return '<span class="lencana s-batal">Di Luar PO</span>';
  if (t.lebih) return `<span class="lencana s-retur">lebih ${t.lebih} dari sisa PO</span>`;
  if (t.kurang) return `<span class="lencana s-packing">kurang ${t.kurang}</span>`;
  return t.sesuai ? '<span class="lencana s-selesai">Sesuai PO</span>' : '';
}

/** Mengembalikan fungsi(kode): false bila kode yang sama sudah di-scan kurang dari `ms` yang lalu. */
function penahanScanGanda(ms = 400, jam = Date.now) {
  let akhir = { kode: null, waktu: -Infinity };
  return (kode) => {
    const k = rapiKode(kode); const t = jam();
    const boleh = !(k === akhir.kode && t - akhir.waktu < ms);
    if (boleh) akhir = { kode: k, waktu: t }; // yang diabaikan tidak memperpanjang jeda
    return boleh;
  };
}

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
    // Selain sisa PO: barang di luar PO dan barang PO yang sisanya sudah 0 (tampil dengan lencananya).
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
      ${luar.map((x) => `<tr><td>${kodeBerfoto(x.kode)} ${lencanaPo(tandaPo(p, x.kode, x.jumlah))}</td><td class="kanan">-</td><td class="kanan"><b class="stok-angka">${x.jumlah}</b></td><td></td></tr>`).join('')}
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
    let tr = barisUntuk(kode);
    if (!tr) { badan.insertAdjacentHTML('beforeend', barisHtml(item ? { kode: item.kode, harga: item.harga } : { kode })); tr = badan.lastElementChild; }
    const n = jumlahDi(tr) + 1;
    tr.querySelector('[name=jumlah]').value = n;
    const sisa = item ? item.jumlah : 0;
    // Barang di luar PO tetap diterima (info saja, scan bisa lanjut); PO-nya nanti ditutup manual.
    if (tandaPo(p, kode, n).luar) {
      bunyi('awas');
      tampil('kuning', daftarBarang.some((b) => rapi(b.kode) === rapi(kode)) ? `${kode} ditambahkan sebagai barang di luar PO.` : `${kode} barang baru, dibuat saat posting.`);
    } else if (n > sisa) { bunyi('awas'); tampil('kuning', `${kode}: ${n}, melebihi sisa PO (${sisa}).`); }
    else { bunyi('ok'); tampil('hijau', `${kode}: ${n} dari ${sisa}`); }
    hitung();
    gambar();
  };
  // Enter di kotak scan tidak boleh ikut menyimpan formulir.
  const bolehScan = penahanScanGanda();
  masukan.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const teks = masukan.value;
    masukan.value = '';
    if (teks.trim() && bolehScan(kodeDari(teks))) scan(teks);
  });

  const tambahLuar = () => {
    const p = po();
    const kode = kodeDari(cariLuar.value);
    if (!p || !kode) return;
    if (!tandaPo(p, kode, 0).luar) { tampil('kuning', `${kode} ada di PO ini. Scan saja barangnya.`); return; }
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
    barang: () => { const p = po(); const dalam = new Set(p ? (p.kode_po || []).map((k) => rapi(k)) : []); return daftarBarang.filter((b) => !dalam.has(rapi(b.kode))); },
    pilih: (b) => { cariLuar.value = b.kode; tambahLuar(); },
  });

  badan.addEventListener('input', gambar);
  badan.addEventListener('click', () => setTimeout(gambar, 0)); // baris dihapus
  if (form.po_id) form.po_id.addEventListener('change', () => { aktif = false; pesan.innerHTML = ''; gambar(); });
  gambar();
  return { aktif: () => aktif, segarkan: gambar };
}
