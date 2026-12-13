// Alat bersama halaman Keuangan (Pengeluaran, Hutang & Piutang): pembayaran bertahap dan lampiran.

const WARNA_LUNAS = { belum: 's-dikirim', sebagian: 's-packing', lunas: 's-selesai', batal: 's-batal' };

/** Pilihan akun Kas & Bank untuk <select>. `kosong` = tulisan pilihan "tidak dicatat". */
function pilihanAkunKas(akunKas, kosong = '— tidak dicatat di Kas & Bank —') {
  return `${akunKas.map((a) => `<option value="${a.id}">${esc(a.nama)}${ketSaldo(a)}</option>`).join('')}<option value="">${esc(kosong)}</option>`;
}

/** Tabel pembayaran / cicilan yang sudah dicatat. `arah` = "dari" (uang keluar) atau "ke" (uang masuk). */
function htmlPembayaran(pembayaran, { admin, arah = 'dari', kosong = 'Belum ada pembayaran.' } = {}) {
  if (!pembayaran.length) return `<p class="redup">${esc(kosong)}</p>`;
  return `<div class="bungkus-tabel"><table>
    <tr><th>Tanggal</th><th class="kanan">Jumlah</th><th>Akun</th><th>Catatan</th><th>Oleh</th><th></th></tr>
    ${pembayaran.map((b) => `<tr><td>${tgl(b.tanggal, false)}</td><td class="kanan"><b>${rp(b.jumlah)}</b>${b.bunga ? `<br><span class="redup kecil-teks">+ bunga ${rp(b.bunga)}</span>` : ''}</td>
      <td>${b.akun ? `${arah} ${esc(b.akun)}` : '<span class="redup">tidak dicatat di kas</span>'}</td><td>${esc(b.catatan || '')}</td><td>${esc(b.oleh || '')}</td>
      <td class="kanan">${admin ? `<button class="tombol kecil" data-hapus-bayar="${b.id}">Hapus</button>` : ''}</td></tr>`).join('')}
  </table></div>`;
}

/** Formulir mencatat satu pembayaran / cicilan. */
function htmlFormBayar(sisa, akunKas, { labelTanggal = 'Tanggal bayar', labelAkun = 'Dibayar dari akun', tombol = 'Catat pembayaran', bunga = false } = {}) {
  return `<form id="form-bayar" style="margin-top:14px">
    <div class="baris"><label>${esc(labelTanggal)}<input name="tanggal" type="date" required value="${hariIniTeks()}"></label>
      <label>Jumlah (Rp)<input name="jumlah" type="number" min="1" max="${sisa}" value="${sisa}" required></label></div>
    ${bunga ? '<label>Bunga / biaya pinjaman yang ikut dibayar (Rp, opsional)<input name="bunga" type="number" min="0"></label><p class="redup kecil-teks" style="margin-top:-6px">"Jumlah" di atas adalah pokok yang mengurangi sisa hutang. Bunga dicatat terpisah sebagai pengeluaran, dari akun yang sama.</p>' : ''}
    <label>${esc(labelAkun)}<select name="akun_id">${pilihanAkunKas(akunKas)}</select></label>
    ${akunKas.length ? '' : '<p class="redup kecil-teks" style="margin-top:-6px">Belum ada akun di menu Kas & Bank, jadi catatan ini tidak mengubah saldo mana pun.</p>'}
    <label>Catatan (opsional)<input name="catatan" maxlength="200"></label>
    <button class="tombol utama">${esc(tombol)}</button>
  </form>`;
}

/** Sambungkan formulir bayar dan tombol hapus pembayaran. `segarkan(pesanGalat)` menggambar ulang dialognya. */
function pasangPembayaran({ urlBayar, urlHapus, tanyaHapus, segarkan }) {
  const fb = document.getElementById('form-bayar');
  if (fb) fb.onsubmit = async (ev) => {
    ev.preventDefault();
    fb.querySelector('button').disabled = true; // cegah tercatat dua kali
    try {
      await api(urlBayar, { data: { tanggal: fb.tanggal.value, jumlah: fb.jumlah.value, akun_id: fb.akun_id.value, catatan: fb.catatan.value, bunga: fb.bunga ? fb.bunga.value : '' } });
      await segarkan();
    } catch (err) { await segarkan(err.message); }
  };
  for (const h of document.querySelectorAll('[data-hapus-bayar]')) {
    h.onclick = async () => {
      if (!await tanya(tanyaHapus, { ya: 'Hapus', bahaya: true })) return;
      try { await api(urlHapus(h.dataset.hapusBayar), { data: {} }); await segarkan(); } catch (err) { await segarkan(err.message); }
    };
  }
}

/** Daftar lampiran + tombol tambah. `lamp` = { maks, lampiran: [...] } dari server. */
function htmlLampiran(lamp, judul = 'Lampiran') {
  return `<h2 style="margin-top:18px">${esc(judul)}</h2>
    ${lamp.lampiran.length ? `<div class="bungkus-tabel"><table>
      ${lamp.lampiran.map((l) => `<tr><td><a href="/api/lampiran/${l.id}/file" target="_blank" rel="noopener">${esc(l.nama_asli)}</a><br><span class="redup kecil-teks">${esc(String(l.tipe).toUpperCase())} · ${Math.max(1, Math.round(l.ukuran / 1024))} KB · ${tgl(l.dibuat)} · ${esc(l.oleh || '')}</span></td>
        <td class="kanan"><button class="tombol kecil" data-hapus-lampiran="${l.id}">Hapus</button></td></tr>`).join('')}
    </table></div>` : '<p class="redup">Belum ada lampiran.</p>'}
    ${lamp.lampiran.length < lamp.maks ? `<p style="margin:10px 0 0"><button class="tombol kecil" id="tambah-lampiran">+ Tambah lampiran</button> <span class="redup kecil-teks">PDF atau foto (JPG, PNG, WEBP), maksimal 5 MB, ${lamp.maks} file.</span></p>
      <input type="file" id="file-lampiran" accept="application/pdf,image/*" hidden>` : ''}`;
}

/** Sambungkan tombol tambah / hapus lampiran. `segarkan(pesanGalat)` menggambar ulang dialognya. */
function pasangLampiran(urlUnggah, segarkan) {
  const tambah = document.getElementById('tambah-lampiran');
  if (tambah) {
    const pilih = document.getElementById('file-lampiran');
    tambah.onclick = () => pilih.click();
    pilih.onchange = async () => {
      const file = pilih.files[0];
      if (!file) return;
      tambah.disabled = true;
      tambah.textContent = 'Mengirim…';
      try {
        // Foto dikecilkan dulu supaya ringan; PDF dikirim apa adanya.
        const kirim = file.type.startsWith('image/') ? new File([await kecilkanFoto(file, 2000, 0.85)], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
        await api(urlUnggah, { file: kirim });
        await segarkan();
      } catch (err) { await segarkan(err.message); }
    };
  }
  for (const h of document.querySelectorAll('[data-hapus-lampiran]')) {
    h.onclick = async () => {
      if (!await tanya('Hapus lampiran ini?', { ya: 'Hapus', bahaya: true })) return;
      try { await api(`/lampiran/${h.dataset.hapusLampiran}/hapus`, { data: {} }); await segarkan(); } catch (err) { await segarkan(err.message); }
    };
  }
}

/** Baris umur hutang / piutang: belum jatuh tempo, lewat 1-30, 31-60, lebih dari 60 hari. */
function htmlUmur(u) {
  const kotak = (n, label, kelas = '') => `<div class="angka ${n ? kelas : ''}"><b>${rp(n)}</b><span>${label}</span></div>`;
  return `<div class="kisi">${kotak(u.belum, 'Belum jatuh tempo')}${kotak(u.h30, 'Lewat 1–30 hari', 'angka-kuning')}${kotak(u.h60, 'Lewat 31–60 hari', 'angka-merah')}${kotak(u.lebih, 'Lewat lebih dari 60 hari', 'angka-merah')}</div>`;
}
