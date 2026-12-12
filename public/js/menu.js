// Menu samping: kelompok yang bisa dibuka-tutup (dropdown) dengan animasi ringan.
// Susunan mengikuti pembagian umum sistem ERP: Pesanan (OMS), Gudang (WMS),
// Pembelian (purchasing), Keuangan (akuntansi), Kepegawaian (HRIS), Admin.
//
// Menu yang tampil mengikuti HAK AKSES akun (dicentang di Admin > Hak Akses).
// Kelompok Admin hanya untuk peran admin dan tidak bisa dicentang untuk peran lain.
const IKON_MENU = {
  beranda: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  pesanan: '<path d="M4 7h16l-1.5 11a2 2 0 0 1-2 1.7h-9a2 2 0 0 1-2-1.7L4 7Z"/><path d="M8 7a4 4 0 0 1 8 0"/>',
  gudang: '<path d="M12 3 3 8v8l9 5 9-5V8l-9-5Z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  pembelian: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.2L21 7H6"/>',
  keuangan: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  laporan: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13v5"/><path d="M12 11v7"/><path d="M16 15v3"/>',
  pegawai: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5a3.5 3.5 0 0 1 0 6.5M21 20a5 5 0 0 0-3.5-4.8"/>',
  unggah: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  kasir: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M9 16v4M15 16v4M7 9h6M16 9h1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  admin: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
};

// [nama menu, alamat]. Alamat "#/segera/…" = fitur yang direncanakan tetapi belum dibuat.
const MENU = [
  { judul: 'Beranda', ikon: 'beranda', href: '#/beranda' },
  // Kabar dari pengembang; boleh dibuka semua akun.
  { judul: 'Info Terbaru', ikon: 'info', href: '#/info', bebas: true },
  { judul: 'Pesanan', ikon: 'pesanan', anak: [
    ['Upload Order', '#/unggah'], ['Scan Gudang', '#/scan'], ['Lacak Pesanan', '#/pesanan'],
    ['Pencairan', '#/pencairan'], ['Retur', '#/retur'], ['Video Bukti', '#/video'],
  ] },
  // POS toko offline: kasir berjualan langsung ke pembeli.
  { judul: 'Kasir', ikon: 'kasir', anak: [
    ['Kasir', '#/kasir'], ['Riwayat Penjualan', '#/kasir-riwayat'], ['Pelanggan', '#/pelanggan'],
  ] },
  { judul: 'Gudang', ikon: 'gudang', anak: [
    ['Stok Barang', '#/stok'], ['Stok Masuk', '#/stok-masuk'], ['Stok Keluar', '#/stok-keluar'], ['Riwayat Keluar-Masuk', '#/mutasi'],
    ['Stok Opname', '#/opname'], ['Lokasi & Rak', '#/lokasi'],
    ['Barang Rijek', '#/rijek'], ['Transfer Stok', '#/transfer-stok'],
  ] },
  // Pembelian (purchasing): pengajuan -> persetujuan -> PO -> barang datang -> tagihan (Keuangan).
  { judul: 'Pembelian', ikon: 'pembelian', anak: [
    ['Pemasok', '#/pemasok'], ['Pengajuan', '#/pengajuan'],
    ['Purchase Order', '#/purchase-order'], ['Barang Masuk', '#/barang-masuk'], ['Tagihan Pemasok', '#/tagihan-pemasok'],
    ['Retur ke Pemasok', '#/retur-pemasok'],
  ] },
  { judul: 'Keuangan', ikon: 'keuangan', anak: [
    ['Laba Penjualan', '#/keuangan'], ['Kas & Bank', '#/kas-bank'], ['Rekonsiliasi Bank', '#/rekonsiliasi'], ['Pengeluaran', '#/pengeluaran'],
    ['Hutang & Piutang', '#/hutang-piutang'], ['Hutang Antar Perusahaan', '#/antar-perusahaan'], ['Buku Besar', '#/buku-besar'],
    ['Laporan Keuangan', '#/laporan-keuangan'], ['Pajak', '#/pajak'],
  ] },
  // Laporan gabungan (PO, kasir, stok, marketplace); tab mengikuti izin menu asal tiap laporan.
  // Anak boleh punya elemen ketiga: izin menu asal yang minimal salah satunya harus dimiliki (selain kunci "laporan").
  { judul: 'Laporan', ikon: 'laporan', anak: [
    ['Inventaris', '#/laporan?kelompok=inventaris', ['stok', 'mutasi', 'opname']],
    ['Pembelian', '#/laporan?kelompok=pembelian', ['purchase-order']],
    ['Penjualan Marketplace', '#/laporan?kelompok=marketplace', ['pesanan', 'retur']],
    ['Penjualan Offline', '#/laporan?kelompok=offline', ['kasir-laporan']],
  ] },
  { judul: 'Kepegawaian', ikon: 'pegawai', anak: [
    ['Data Karyawan', '#/karyawan'], ['Absensi', '#/absensi'], ['Cuti & Izin', '#/cuti'],
    ['Lembur', '#/lembur'], ['Penggajian', '#/penggajian'], ['Kasbon', '#/kasbon'],
    ['Kinerja', '#/kinerja'],
  ] },
  // Upload Massal boleh dibuka semua akun; isinya disaring menurut menu yang boleh dibuka akun itu.
  { judul: 'Upload Massal', ikon: 'unggah', href: '#/impor', bebas: true },
  { judul: 'Admin', ikon: 'admin', admin: true, anak: [
    ['Profil Perusahaan', '#/profil'], ['Perusahaan', '#/perusahaan'], ['Akun Pengguna', '#/pengguna'], ['Hak Akses', '#/peran'],
    ['Toko Marketplace', '#/toko'], ['Pengaturan', '#/pengaturan'], ['Penomoran Dokumen', '#/penomoran'],
    ['Pengaturan Pajak', '#/pajak-atur'], ['Sambungan', '#/sambungan'], ['Sambungan Desty', '#/desty'], ['Riwayat Perubahan', '#/riwayat'],
  ] },
];

const KUNCI_MENU = 'dpo_menu_buka';
const svgMenu = (isi, ukuran = 18) => `<svg aria-hidden="true" width="${ukuran}" height="${ukuran}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${isi}</svg>`;
/** Kunci hak akses sebuah menu = alamatnya tanpa "#/", misalnya "scan" atau "segera/absensi". */
const kunciIzin = (href) => href.replace(/^#\//, '').split('?')[0];

/**
 * Daftar menu yang bisa dicentang di halaman Hak Akses, per kelompok dropdown.
 * Kelompok Admin tidak termasuk (khusus peran admin).
 */
function menuUntukCeklis() {
  return MENU.filter((m) => !m.admin && !m.bebas).map((m) => ({
    grup: m.judul,
    butir: (m.href
      ? [{ kunci: kunciIzin(m.href), nama: m.judul, segera: false }]
      : m.anak.map(([nama, href]) => ({ kunci: kunciIzin(href), nama, segera: href.startsWith('#/segera/') }))
        .filter((b, i, semua) => semua.findIndex((x) => x.kunci === b.kunci) === i) // sub-menu Laporan = satu centang "laporan"
        .map((b) => (b.kunci === 'laporan' ? { ...b, nama: 'Laporan' } : b)))
      .concat((IZIN_TINDAKAN[m.judul] || []).map((b) => ({ ...b, segera: false }))),
  }));
}

// Izin tindakan per kelompok menu: ikut dicentang di Hak Akses, tetapi bukan menu (tidak tampil di navigasi).
const IZIN_TINDAKAN = {
  // "kasir-laporan" dulu menu Laporan Kasir; kini hanya membuka tab Laporan > Penjualan Offline (kuncinya tetap supaya peran lama tidak berubah).
  Kasir: [{ kunci: 'kasir-riwayat-ubah', nama: 'Riwayat Penjualan: ubah & batalkan' }, { kunci: 'kasir-laporan', nama: 'Laporan Penjualan Offline' }],
};

/** Menu yang boleh dilihat akun yang sedang masuk. */
function menuYangBoleh() {
  const admin = SAYA.peran === 'admin';
  return MENU.map((m) => {
    if (m.admin) return admin ? m : null;
    if (m.bebas) return m;
    if (m.href) return boleh(kunciIzin(m.href)) ? m : null;
    const anak = m.anak.filter(([, href, syarat]) => boleh(kunciIzin(href)) && (!syarat || SAYA.peran === 'admin' || syarat.some(boleh)));
    return anak.length ? { ...m, anak } : null;
  }).filter(Boolean);
}

/** Alamat pertama yang boleh dibuka akun ini (dipakai kalau Beranda tidak diizinkan). */
function halamanPertama() {
  const m = menuYangBoleh().find((x) => x.href !== '#/info'); // Info Terbaru bukan halaman awal
  if (!m) return '#/sandi';
  return m.href || m.anak[0][1];
}

function pasangMenu() {
  let terbuka = [];
  try { terbuka = JSON.parse(localStorage.getItem(KUNCI_MENU) || '[]'); } catch (e) { /* abaikan */ }

  const menu = document.getElementById('menu');
  menu.innerHTML = menuYangBoleh().map((m, i) => {
    if (m.href) return `<a class="butir" href="${m.href}"><span class="ikon-menu">${svgMenu(IKON_MENU[m.ikon])}</span><span>${m.judul}</span>${m.href === '#/info' ? '<span class="angka-menu" id="angka-info" hidden></span>' : ''}</a>`;
    const buka = terbuka.includes(m.judul);
    return `<div class="grup ${buka ? 'buka' : ''}" data-grup="${m.judul}">
      <button type="button" class="butir kepala-grup" aria-expanded="${buka}" aria-controls="grup-${i}">
        <span class="ikon-menu">${svgMenu(IKON_MENU[m.ikon])}</span><span>${m.judul}</span>
        ${m.judul === 'Pesanan' ? '<span class="angka-menu" id="angka-retur-grup" hidden></span>' : ''}
        <span class="panah">${svgMenu('<path d="m6 9 6 6 6-6"/>', 16)}</span>
      </button>
      <div class="isi-grup" id="grup-${i}"><div>
        ${m.anak.map(([nama, href]) => `<a class="anak" href="${href}"><span>${nama.replace('&', '&amp;')}</span>${
    href === '#/retur' ? '<span class="angka-menu" id="angka-retur" hidden></span>' : ''}${
    href.startsWith('#/segera/') ? '<span class="tanda-segera">segera</span>' : ''}</a>`).join('')}
      </div></div>
    </div>`;
  }).join('') || '<p class="redup kecil-teks" style="padding:12px">Akun ini belum diberi akses ke menu apa pun. Hubungi admin.</p>';

  menu.addEventListener('click', (e) => {
    const kepala = e.target.closest('.kepala-grup');
    if (kepala) {
      const grup = kepala.parentElement;
      aturGrup(grup, !grup.classList.contains('buka'));
      return;
    }
    // Di HP: setelah memilih menu, panel menu ditutup lagi.
    if (e.target.closest('a')) document.querySelector('.samping').classList.remove('terbuka');
  });

  document.getElementById('tombol-menu').addEventListener('click', () => {
    document.querySelector('.samping').classList.toggle('terbuka');
  });
}

/** Buka atau tutup satu kelompok. Membuka satu kelompok menutup yang lain, supaya menu tetap ringkas. */
function aturGrup(grup, buka) {
  for (const g of document.querySelectorAll('#menu .grup')) {
    const nyala = g === grup ? buka : (buka ? false : g.classList.contains('buka'));
    g.classList.toggle('buka', nyala);
    g.querySelector('.kepala-grup').setAttribute('aria-expanded', nyala);
  }
  simpanMenuTerbuka();
}

function simpanMenuTerbuka() {
  const daftar = [...document.querySelectorAll('#menu .grup.buka')].map((g) => g.dataset.grup);
  try { localStorage.setItem(KUNCI_MENU, JSON.stringify(daftar)); } catch (e) { /* abaikan */ }
}

/** Tandai menu halaman yang sedang dibuka, dan buka kelompoknya. */
function tandaiMenu(alamat) {
  for (const a of document.querySelectorAll('#menu a')) {
    // Sub-menu beralamat dengan ?kelompok= (Laporan) dicocokkan dengan alamat lengkap di bilah alamat.
    const aktif = a.getAttribute('href') === alamat || a.getAttribute('href') === location.hash;
    a.classList.toggle('aktif', aktif);
    if (aktif) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    const grup = a.closest('.grup');
    if (aktif && grup && !grup.classList.contains('buka')) aturGrup(grup, true);
  }
  for (const g of document.querySelectorAll('#menu .grup')) g.classList.toggle('ada-aktif', !!g.querySelector('a.aktif'));
}
