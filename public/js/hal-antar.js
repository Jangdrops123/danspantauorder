// Keuangan > Hutang Antar Perusahaan: siapa berhutang ke siapa di antara perusahaan, dan pelunasannya.
HAL['antar-perusahaan'] = {
  async muat(isi) {
    let d = { saldo: [], akun: [], bolehBayar: false, jenis: {} };
    isi.innerHTML = `
      ${kepala('Hutang Antar Perusahaan', 'Hutang di antara perusahaan sendiri: dari transfer stok, biaya atau gaji yang dibayarkan dulu oleh perusahaan lain, dan pemakaian rekening bersama. Angkanya dihitung otomatis dari menu Transfer Stok dan Kas & Bank.')}
      <div id="isi-antar"></div>`;
    const wadah = document.getElementById('isi-antar');

    const gambar = () => {
      if (!d.saldo.length) { wadah.innerHTML = '<div class="kartu"><p class="redup">Belum ada hutang antar perusahaan.</p></div>'; return; }
      wadah.innerHTML = d.saldo.map((s, i) => `<div class="kartu">
        <div class="baris" style="justify-content:space-between;align-items:center">
          <div>${s.jumlah ? `<h2 style="margin:0">${esc(s.nama_debitur)} berhutang ke ${esc(s.nama_kreditur)}</h2>` : `<h2 style="margin:0">${esc(s.nama_debitur)} dan ${esc(s.nama_kreditur)}: lunas</h2>`}
            <p class="redup kecil-teks" style="margin:4px 0 0">Hutang ${rp(s.hutang)}${s.dikurangi ? ` dikurangi pembayaran dan hutang arah sebaliknya ${rp(s.dikurangi)}` : ''}</p></div>
          <div class="kanan"><b style="font-size:22px" class="${s.jumlah ? 'galat' : ''}">${rp(s.jumlah)}</b>
            ${d.bolehBayar && s.jumlah ? `<br><button class="tombol utama kecil" data-bayar="${i}" style="margin-top:6px">Bayar</button>` : ''}</div>
        </div>
        <details style="margin-top:10px"><summary>Rincian (${s.rincian.length} catatan)</summary>
          <div class="bungkus-tabel"><table>
            <tr><th>Tanggal</th><th>Jenis</th><th>Keterangan</th><th class="kanan">${esc(s.nama_debitur)} berhutang</th><th class="kanan">Mengurangi</th></tr>
            ${s.rincian.map((r) => `<tr><td>${tgl(r.tanggal, false)}</td><td>${esc(r.nama_jenis)}</td><td>${esc(r.keterangan)}</td>
              <td class="kanan">${r.debitur === s.debitur ? `<b class="galat">${rp(r.jumlah)}</b>` : ''}</td>
              <td class="kanan">${r.debitur === s.debitur ? '' : `<b style="color:var(--hijau-terang)">${rp(r.jumlah)}</b>`}</td></tr>`).join('')}
          </table></div>
        </details>
      </div>`).join('');
    };
    const muat = async () => { d = await api('/antar-perusahaan'); gambar(); };

    wadah.addEventListener('click', (e) => {
      const i = e.target.dataset.bayar;
      if (i === undefined) return;
      const s = d.saldo[Number(i)];
      // Rekening pihak yang membayar dan pihak yang menerima (rekening bersama boleh untuk keduanya).
      const pilihan = (idP) => d.akun.filter((a) => a.bersama || a.perusahaan_id === idP).map((a) => `<option value="${a.id}">${esc(a.nama)} · ${esc(a.pemilik || '')} (saldo ${rp(a.saldo)})</option>`).join('');
      bukaDialog(`<form id="form-antar">
        <h2>Bayar hutang ${esc(s.nama_debitur)} ke ${esc(s.nama_kreditur)}</h2>
        <p class="redup">Hutangnya ${rp(s.jumlah)}. Uang dipindahkan dari rekening ${esc(s.nama_debitur)} ke rekening ${esc(s.nama_kreditur)}. Ini bukan biaya dan bukan penjualan, jadi laba tidak berubah.</p>
        <label>Dibayar dari (rekening ${esc(s.nama_debitur)})<select name="akun_dari" required>${pilihan(s.debitur)}</select></label>
        <label>Masuk ke (rekening ${esc(s.nama_kreditur)})<select name="akun_ke" required>${pilihan(s.kreditur)}</select></label>
        <div class="baris"><label>Tanggal<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
          <label>Jumlah (Rp)<input name="jumlah" type="number" min="1" max="${s.jumlah}" value="${s.jumlah}" required></label></div>
        <label>Catatan (opsional)<input name="catatan" maxlength="100"></label>
        <p class="galat" id="galat-dialog" hidden></p>
        <div class="baris"><button class="tombol utama">Bayar</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
      </form>`);
      document.getElementById('batal-dialog').onclick = tutupDialog;
      const f = document.getElementById('form-antar');
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        const tombol = f.querySelector('button');
        tombol.disabled = true; // cegah terbayar dua kali
        try {
          await api('/antar-perusahaan/bayar', { data: { dari_perusahaan: s.debitur, ke_perusahaan: s.kreditur, akun_dari: f.akun_dari.value, akun_ke: f.akun_ke.value, tanggal: f.tanggal.value, jumlah: f.jumlah.value, catatan: f.catatan.value } });
          tutupDialog();
          await muat();
        } catch (err) { galatDiDialog(err); tombol.disabled = false; }
      };
    });

    await muat();
  },
};
