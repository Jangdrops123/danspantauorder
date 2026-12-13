// Scan barang untuk dokumen Barang Masuk yang memenuhi PO; hasilnya langsung ke tabel daftar barang.
//   - Tiap scan menambah 1 ke barangnya. Barang yang tidak ada di PO tetap diterima, ditandai "Di Luar PO"
//     (PO tetap harus ditutup manual bila ada barang di luar PO atau jumlah lebih).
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
  const tombol = document.getElementById('mulai-scan-po');
  const masukan = document.getElementById('input-scan-po');
  const pesan = document.getElementById('pesan-scan-po');
  let aktif = false;

  const po = () => (form.po_id ? poTerbuka.find((x) => String(x.id) === form.po_id.value) : null);
  const barisUntuk = (kode) => [...badan.querySelectorAll('tr')].find((tr) => rapiKode(tr.querySelector('[name=kode]').value) === rapiKode(kode));
  const jumlahDi = (tr) => (tr ? Number(tr.querySelector('[name=jumlah]').value) || 0 : 0);
  /** Kode barang dari yang di-scan: barcode dicocokkan dulu, lalu kode. Yang tidak dikenal dikembalikan apa adanya. */
  const kodeDari = (teks) => {
    const k = rapiKode(teks);
    const b = daftarBarang.find((x) => (x.barcode && rapiKode(x.barcode) === k)) || daftarBarang.find((x) => rapiKode(x.kode) === k);
    return b ? b.kode : String(teks).replace(/\s+/g, ' ').trim();
  };
  const tampil = (warna, teks) => { pesan.innerHTML = `<div class="peringatan ${warna}"><div>${esc(teks)}</div></div>`; };

  const gambar = () => {
    const p = po();
    const bisa = !!(p && p.items.length);
    tombol.hidden = !bisa;
    if (!bisa) aktif = false;
    panel.hidden = !aktif;
    tombol.textContent = aktif ? 'Selesai scan' : 'Scan barang';
    tombol.classList.toggle('utama', aktif);
  };

  tombol.onclick = async () => {
    const p = po();
    if (!p) return;
    if (!aktif) {
      // Hitungan dimulai dari nol. Kalau jumlahnya sudah diubah tangan (bukan isian awal = sisa PO), tanya dulu.
      const diubah = p.items.some((i) => { const n = jumlahDi(barisUntuk(i.kode)); return n !== 0 && n !== i.jumlah; });
      if (diubah && !await tanya('Jumlah barang PO yang sudah diisi akan dikosongkan dan dihitung ulang dari hasil scan. Lanjut?', { ya: 'Lanjut' })) return;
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
    const item = p.items.find((i) => rapiKode(i.kode) === rapiKode(kode));
    let tr = barisUntuk(kode);
    if (!tr) {
      // Baris kosong dipakai dulu; kalau tidak ada, tambah baris baru.
      tr = [...badan.children].find((x) => !x.querySelector('[name=kode]').value.trim());
      if (tr) tr.outerHTML = barisHtml(item ? { kode: item.kode, harga: item.harga } : { kode });
      else badan.insertAdjacentHTML('beforeend', barisHtml(item ? { kode: item.kode, harga: item.harga } : { kode }));
      tr = barisUntuk(kode);
    }
    const n = jumlahDi(tr) + 1;
    tr.querySelector('[name=jumlah]').value = n;
    const sisa = item ? item.jumlah : 0;
    // Barang di luar PO tetap diterima (info saja, scan bisa lanjut); PO-nya nanti ditutup manual.
    if (tandaPo(p, kode, n).luar) {
      bunyi('awas');
      tampil('kuning', daftarBarang.some((b) => rapiKode(b.kode) === rapiKode(kode)) ? `${kode} ditambahkan sebagai barang di luar PO.` : `${kode} barang baru, dibuat saat posting.`);
    } else if (n > sisa) { bunyi('awas'); tampil('kuning', `${kode}: ${n}, melebihi sisa PO (${sisa}).`); }
    else { bunyi('ok'); tampil('hijau', `${kode}: ${n} dari ${sisa}`); }
    hitung();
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

  if (form.po_id) form.po_id.addEventListener('change', () => { aktif = false; pesan.innerHTML = ''; gambar(); });
  gambar();
  return { aktif: () => aktif, segarkan: gambar };
}
