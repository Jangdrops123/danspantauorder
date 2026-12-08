// Bilah paginasi bersama: ‹ Sebelumnya [ 50 ] baris per halaman Berikutnya ›, jumlah baris bisa diketik (1–500)
// dan diingat per halaman di browser. Dipakai daftar yang dibagi di server maupun di layar (potongHalaman).
const PER_HALAMAN_BAWAAN = 50;
const PER_HALAMAN_MAKS = 500;

function jepitPerHalaman(n) {
  const x = parseInt(n, 10);
  return x > 0 ? Math.min(x, PER_HALAMAN_MAKS) : PER_HALAMAN_BAWAAN;
}

function perHalamanTersimpan(nama) {
  try { return jepitPerHalaman(localStorage.getItem(`perHalaman:${nama}`)); } catch { return PER_HALAMAN_BAWAAN; }
}

function simpanPerHalaman(nama, n) {
  const x = jepitPerHalaman(n);
  try { localStorage.setItem(`perHalaman:${nama}`, x); } catch { /* penyimpanan browser ditolak: cukup untuk sesi ini */ }
  return x;
}

/** Ambil satu halaman dari daftar yang sudah dimuat semua. Halaman di luar jangkauan dijepit. */
function potongHalaman(baris, halaman, perHalaman) {
  const jumlahHalaman = Math.max(1, Math.ceil(baris.length / perHalaman));
  const hal = Math.min(Math.max(1, parseInt(halaman, 10) || 1), jumlahHalaman);
  return { baris: baris.slice((hal - 1) * perHalaman, hal * perHalaman), total: baris.length, halaman: hal, jumlahHalaman };
}

/**
 * Paginasi layar untuk daftar yang sudah dimuat semua. Pakai: `const pg = potongLayar('po', d.baris, muat);`,
 * gambar `pg.baris` + `pg.html` di bawah tabel, lalu panggil `pg.pasang()` setelah HTML terpasang.
 * Halaman diingat per nama; kembali ke halaman 1 bila jumlah barisnya berubah (saringan / pencarian baru).
 */
var keadaanLayar = {}; // var: global, supaya bisa diperiksa tes (vm)
function potongLayar(nama, baris, gambarUlang) {
  const k = keadaanLayar[nama] || (keadaanLayar[nama] = { halaman: 1, total: -1 });
  if (k.total !== baris.length) { k.halaman = 1; k.total = baris.length; }
  const perHalaman = perHalamanTersimpan(nama);
  const p = potongHalaman(baris, k.halaman, perHalaman);
  k.halaman = p.halaman;
  const id = `pg-layar-${nama}`;
  return {
    baris: p.baris,
    html: `<div class="paginasi" id="${id}"></div>`,
    pasang: () => {
      const el = document.getElementById(id);
      if (el) pasangPaginasi(el, { nama, total: p.total, halaman: p.halaman, perHalaman, ubah: (h) => { k.halaman = h; gambarUlang(); } });
    },
  };
}

/**
 * Gambar bilah di `el`. `ubah(halaman, perHalaman)` dipanggil saat pindah halaman atau angka baris diganti
 * (angka baru disimpan dan kembali ke halaman 1). Bilah disembunyikan bila semua data muat di satu halaman
 * dan angka baris masih bawaan.
 */
function pasangPaginasi(el, { nama, total, halaman, perHalaman, ubah }) {
  const jumlahHalaman = Math.max(1, Math.ceil(total / perHalaman));
  if (!total || (jumlahHalaman === 1 && perHalaman === PER_HALAMAN_BAWAAN)) {
    el.innerHTML = total ? `<span class="redup kecil-teks">${total.toLocaleString('id-ID')} data</span>` : '';
    return;
  }
  el.innerHTML = `<div class="bilah-paginasi">
      <button type="button" class="tombol kecil" data-ke="${halaman - 1}" ${halaman <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
      <label class="kecil-teks"><input type="number" class="kotak-per-halaman" min="1" max="${PER_HALAMAN_MAKS}" value="${perHalaman}" aria-label="Baris per halaman"> baris per halaman</label>
      <button type="button" class="tombol kecil" data-ke="${halaman + 1}" ${halaman >= jumlahHalaman ? 'disabled' : ''}>Berikutnya ›</button>
    </div>
    <div class="redup kecil-teks">Halaman ${halaman} dari ${jumlahHalaman} · ${total.toLocaleString('id-ID')} data</div>`;
  el.onclick = (e) => { const t = e.target.closest('[data-ke]'); if (t && !t.disabled) ubah(Number(t.dataset.ke), perHalaman); };
  const kotak = el.querySelector('.kotak-per-halaman');
  const ganti = () => { const n = simpanPerHalaman(nama, kotak.value); if (n !== perHalaman) ubah(1, n); else kotak.value = n; };
  kotak.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ganti(); } };
  kotak.onchange = ganti;
}
