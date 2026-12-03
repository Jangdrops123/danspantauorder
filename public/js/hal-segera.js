// Halaman untuk menu yang sudah direncanakan tetapi BELUM dibuat.
// Isinya menjelaskan apa yang akan ada di sana, supaya susunan ERP-nya terlihat utuh
// dan pemilik bisa memilih mana yang dikerjakan lebih dulu.
const DAFTAR_SEGERA = {
  // Semua menu yang direncanakan sudah dibuat. Daftar ini dibiarkan untuk menu yang direncanakan berikutnya.
};

HAL.segera = {
  async muat(isi, _param, sisa) {
    const d = DAFTAR_SEGERA[sisa[0]];
    if (!d) { location.hash = '#/beranda'; return; }
    isi.innerHTML = `
      ${kepala(d.judul, `${d.grup} · ${d.ringkas}`)}
      <div class="peringatan biru"><div><b>Menu ini belum dibuat.</b> Tempatnya sudah disiapkan supaya susunan sistemnya utuh.</div></div>
      <div class="kartu">
        <h2>Rencana isinya</h2>
        <ul class="daftar-rencana">${d.isi.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${d.sekarang ? `<p class="redup" style="margin:14px 0 0">${esc(d.sekarang)}</p>` : ''}
      </div>`;
  },
};
