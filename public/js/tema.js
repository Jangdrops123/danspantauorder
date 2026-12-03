// Tema tampilan. Pilihan disimpan di server (berlaku untuk semua pengguna) dan
// dipilih admin di menu Admin > Pengaturan.
//
// Menambah tema: buat public/tema-<kunci>.css yang isinya di bawah html[data-tema="<kunci>"],
// tautkan di index.html, lalu daftarkan di sini dan di DAFTAR_TEMA (src/db.js).
// Menghapus tema: kebalikannya.
const DAFTAR_TEMA = [
  { kunci: 'aurora', nama: 'Aurora', ket: 'Gelap premium, pendar ungu ke biru muda.', contoh: ['#070b16', '#7c6cff', '#22d3ee'] },
  { kunci: 'kosmik', nama: 'Kosmik', ket: 'Luar angkasa, neon magenta dan jingga, planet di kartu angka.', contoh: ['#12061f', '#ff3d9a', '#ff9a3d'] },
];

function terapkanTema(kunci) {
  const tema = DAFTAR_TEMA.some((t) => t.kunci === kunci) ? kunci : DAFTAR_TEMA[0].kunci;
  document.documentElement.dataset.tema = tema;
  // Disimpan juga di browser supaya saat halaman dibuka lagi tidak berkedip ke tema lain dulu.
  try { localStorage.setItem('dpo_tema', tema); } catch (e) { /* abaikan */ }
  return tema;
}

/** Kartu pemilih tema untuk halaman Pengaturan. */
function pasangPemilihTema(wadah, temaSekarang) {
  let aktif = temaSekarang;
  const gambar = () => {
    wadah.innerHTML = `
      <h2>Tema tampilan</h2>
      <p class="redup kecil-teks">Klik salah satu untuk langsung memakainya. Pilihan ini berlaku untuk semua pengguna.</p>
      <div class="pilihan-tema">
        ${DAFTAR_TEMA.map((t, i) => `
          <button type="button" class="petak-tema ${t.kunci === aktif ? 'dipilih' : ''}" data-tema-pilih="${t.kunci}" aria-pressed="${t.kunci === aktif}">
            <span class="contoh-tema" style="background:${t.contoh[0]}">
              <i style="background:linear-gradient(90deg, ${t.contoh[1]}, ${t.contoh[2]})"></i>
              <i style="background:${t.contoh[1]}"></i><i style="background:${t.contoh[2]}"></i>
            </span>
            <b>Tema ${i + 1} · ${t.nama}</b>
            <span class="redup kecil-teks">${t.ket}</span>
            <span class="lencana ${t.kunci === aktif ? 's-selesai' : 's-batal'}">${t.kunci === aktif ? 'Sedang dipakai' : 'Pakai tema ini'}</span>
          </button>`).join('')}
      </div>
      <p class="galat" id="galat-tema" hidden></p>`;
  };
  gambar();
  wadah.addEventListener('click', async (e) => {
    const tombol = e.target.closest('[data-tema-pilih]');
    if (!tombol || tombol.dataset.temaPilih === aktif) return;
    const lama = aktif;
    aktif = terapkanTema(tombol.dataset.temaPilih);
    gambar();
    try {
      await api('/pengaturan', { data: { tema: aktif } });
    } catch (err) {
      // Gagal tersimpan: kembalikan ke tema sebelumnya supaya layar tidak berbeda dari server.
      aktif = terapkanTema(lama);
      gambar();
      const g = wadah.querySelector('#galat-tema');
      if (g) { // halaman bisa saja sudah ditinggalkan saat jawaban server datang
        g.textContent = `Tema tidak tersimpan: ${err.message}`;
        g.hidden = false;
      }
    }
  });
}
