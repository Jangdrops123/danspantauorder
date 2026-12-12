// Alat bersama untuk semua halaman.
const HAL = {}; // setiap file hal-*.js mendaftarkan halamannya di sini
let SAYA = null;
// Apakah usaha sudah menjalankan pajak (Admin > Profil Perusahaan). Selama belum, isian dan hitungan pajak disembunyikan.
let PAJAK_AKTIF = false;

/** Apakah akun yang sedang masuk boleh membuka menu ini? ("*" = semua, untuk admin) */
function boleh(kunci) {
  const izin = (SAYA && SAYA.izin) || [];
  return izin.includes('*') || izin.includes(kunci);
}

async function api(url, opsi = {}) {
  const o = { method: opsi.method || 'GET', headers: {}, credentials: 'same-origin' };
  // Perusahaan yang sedang dibuka di atas layar ikut dikirim; server memeriksa haknya lagi.
  if (typeof PERUSAHAAN_AKTIF !== 'undefined' && PERUSAHAAN_AKTIF) o.headers['X-Perusahaan'] = PERUSAHAAN_AKTIF;
  if (opsi.file) {
    o.method = 'POST';
    o.body = new FormData();
    o.body.append('file', opsi.file);
    for (const [k, v] of Object.entries(opsi.isian || {})) o.body.append(k, v);
  } else if (opsi.form) {
    // Formulir dengan file (FormData yang sudah disusun pemanggil).
    o.method = 'POST';
    o.body = opsi.form;
  } else if (opsi.data !== undefined) {
    o.method = opsi.method || 'POST';
    o.headers['Content-Type'] = 'application/json';
    o.body = JSON.stringify(opsi.data);
  }
  let jawab;
  try {
    jawab = await fetch(`/api${url}`, o);
  } catch (e) {
    throw new Error('Tidak bisa terhubung ke server. Periksa koneksi.');
  }
  const isi = await jawab.json().catch(() => ({}));
  if (jawab.status === 401 && SAYA) { location.reload(); throw new Error('Sesi habis.'); }
  if (!jawab.ok) throw new Error(isi.pesan || `Gagal (${jawab.status}).`);
  if (o.method !== 'GET' && typeof tandaiTersimpan === 'function') tandaiTersimpan(); // simpan berhasil: isian form tidak lagi "belum disimpan"
  return isi;
}

/** Wajib dipakai untuk SEMUA tulisan dari data (nama produk, pembeli, dll.) sebelum ditampilkan. */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Keterangan saldo di pilihan akun kas; kosong kalau akun ini tidak berhak melihat saldo. */
function ketSaldo(a) {
  return a.saldo === null || a.saldo === undefined ? '' : ` (saldo ${rp(a.saldo)})`;
}

function rp(n) {
  // U+2060 (penyambung tak terlihat) sesudah minus: peramban tidak memotong "Rp-" dari angkanya.
  return `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID').replace('-', '-\u2060')}`;
}

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function tgl(s, denganJam = true) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?/);
  if (!m) return '-';
  const dasar = `${parseInt(m[3], 10)} ${BULAN[parseInt(m[2], 10) - 1]} ${m[1]}`;
  return denganJam && m[4] ? `${dasar}, ${m[4]}.${m[5]}` : dasar;
}

const NAMA_STATUS = {
  belum_bayar: 'Belum bayar', masuk: 'Orderan masuk', ambil: 'Ambil barang', packing: 'QC & packing', siap_kirim: 'Siap kirim',
  dikirim: 'Dikirim', selesai: 'Selesai', retur: 'Retur', batal: 'Cancel',
};
const NAMA_KLAIM = { diajukan: 'Sedang diajukan', diganti: 'Diganti marketplace', ditolak: 'Pengajuan ditolak' };

function lencanaStatus(o) {
  let teks = NAMA_STATUS[o.status] || o.status;
  if (o.status === 'retur') {
    if (o.retur_kondisi === 'baik') teks = 'Retur · baik';
    else if (o.retur_kondisi === 'rijek') teks = 'Retur · rijek';
    else teks = 'Retur · menunggu barang';
  }
  let html = `<span class="lencana s-${esc(o.status)}">${esc(teks)}</span>`;
  if (o.klaim_status) html += ` <span class="lencana s-ajukan">${esc(NAMA_KLAIM[o.klaim_status] || o.klaim_status)}</span>`;
  // Pesanan Booking Shopee: nomor pesanannya menyusul, sementara dicatat dengan nomor booking.
  if (o.booking) html += ' <span class="lencana s-packing" title="Pesanan Booking Shopee: nomor pesanannya menyusul. Sementara dicatat dengan nomor booking.">Booking</span>';
  return html;
}

// Kanal penjualan. Harus sama dengan DAFTAR_MP di src/marketplace.js.
// bisaFile = file orderannya sudah bisa dibaca aplikasi.
const DAFTAR_MP = [
  { kunci: 'shopee', nama: 'Shopee', bisaFile: true },
  { kunci: 'tiktok', nama: 'TikTok', bisaFile: true },
  { kunci: 'tokopedia', nama: 'Tokopedia', bisaFile: false },
  { kunci: 'lazada', nama: 'Lazada', bisaFile: false },
  { kunci: 'blibli', nama: 'Blibli', bisaFile: false },
  { kunci: 'zalora', nama: 'Zalora', bisaFile: false },
  { kunci: 'bukalapak', nama: 'Bukalapak', bisaFile: false },
  { kunci: 'offline', nama: 'Toko Offline', bisaFile: false },
  { kunci: 'lainnya', nama: 'Lainnya', bisaFile: false },
];
const namaMp = (mp) => { const m = DAFTAR_MP.find((x) => x.kunci === mp); return m ? m.nama : esc(mp); };
const mpBisaFile = (mp) => DAFTAR_MP.some((x) => x.kunci === mp && x.bisaFile);

/** Lencana marketplace; kalau nama toko diberikan, ikut ditampilkan (mis. "Shopee · Tempuny"). */
function lencanaMp(mp, toko) {
  const nama = namaMp(mp);
  return `<span class="lencana mp-${esc(mp)}">${nama}${toko ? ` · ${esc(toko)}` : ''}</span>`;
}

/** Daftar barang dengan warna/ukuran dan jumlah berukuran besar (untuk layar scan). */
function barangHtml(items) {
  if (!items || !items.length) return '<p class="redup">Tidak ada data barang.</p>';
  return items.map((it) => `
    <div class="barang">
      ${fotoSku(it.sku) ? `<div class="foto-barang-pesanan">${fotoSku(it.sku)}</div>` : ''}
      <div class="isi-barang">
        <div class="nama-barang">${esc(it.nama_produk || '(tanpa nama produk)')}</div>
        <div class="variasi">${esc(it.variasi || '-')}</div>
        ${it.sku ? `<div class="sku">SKU: ${esc(it.sku)}</div>` : ''}
        ${it.lokasi ? `<div class="rak">Rak: <b>${esc(it.lokasi)}</b>${it.lokasi_lain ? ` <span class="redup">· cadangan: ${esc(it.lokasi_lain)}</span>` : ''}</div>` : ''}
      </div>
      <div class="jml ${it.jumlah > 1 ? 'banyak' : ''}">x${esc(it.jumlah)}</div>
    </div>`).join('');
}

// Bunyi pendek supaya karyawan tahu hasil scan tanpa melihat layar.
let suara;
function bunyi(jenis) {
  try {
    suara = suara || new (window.AudioContext || window.webkitAudioContext)();
    const nada = jenis === 'ok' ? [[880, 0.12]] : jenis === 'awas' ? [[520, 0.15], [520, 0.15]] : [[220, 0.45]];
    let mulai = suara.currentTime;
    for (const [frek, lama] of nada) {
      const o = suara.createOscillator();
      const g = suara.createGain();
      o.type = jenis === 'ok' ? 'sine' : 'square';
      o.frequency.value = frek;
      g.gain.value = 0.15;
      o.connect(g); g.connect(suara.destination);
      o.start(mulai); o.stop(mulai + lama);
      mulai += lama + 0.07;
    }
  } catch (e) { /* tanpa suara pun tidak apa-apa */ }
}

const dialog = () => document.getElementById('dialog');
function bukaDialog(html) {
  document.getElementById('isi-dialog').innerHTML = html;
  if (!dialog().open) dialog().showModal();
}
function tutupDialog() { if (dialog().open) dialog().close(); }

async function segarkanAngkaRetur() {
  try {
    const r = await api('/ringkasan');
    // Angka retur tampil di butir "Retur" dan di kepala kelompok "Pesanan" (terlihat walau kelompoknya tertutup).
    for (const id of ['angka-retur', 'angka-retur-grup']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.textContent = r.returMenunggu;
      el.hidden = !r.returMenunggu;
    }
    return r;
  } catch (e) { return null; }
}

function kepala(judul, keterangan) {
  return `<div class="kepala"><h1>${esc(judul)}</h1>${keterangan ? `<p class="redup">${esc(keterangan)}</p>` : ''}</div>`;
}
