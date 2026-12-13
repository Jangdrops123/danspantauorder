// Retur: peringatan jumlah retur, scan barang retur yang datang, pilih BAIK atau RIJEK.
HAL.retur = {
  async muat(isi, param) {
    isi.innerHTML = `
      ${kepala('Retur', 'Saat barang retur datang, scan resinya di sini lalu pilih kondisinya.')}
      <div id="peringatan-retur"></div>
      <div class="scan-dua">
        <div>
      <form class="kotak-scan" id="form-retur">
        <input id="kode-retur" placeholder="Scan resi barang retur…" autocomplete="off" autocapitalize="off" spellcheck="false">
      </form>
      <div id="suara-retur"></div>
      <p class="redup kecil-teks" style="margin-top:6px">Resi pengembalian dari retur yang terbaca lewat Desty bisa langsung di-scan. Kalau tidak dikenali, ketik nomor pesanannya.</p>
      <div id="hasil-retur"></div>
      <div class="kartu">
        <div class="saring" id="tab-retur">
          <button data-khusus="retur_menunggu" class="aktif">Menunggu barang datang</button>
          <button data-khusus="retur_diterima">Sudah diterima</button>
          <button data-khusus="retur_uang">Uang kembali saja</button>
          <button data-khusus="perlu_diajukan">Perlu diajukan</button>
          <button data-khusus="klaim">Sudah diajukan</button>
        </div>
        <div id="daftar-retur"></div>
      </div>
        </div>
        <div class="kolom-kamera" id="kamera-retur"></div>
      </div>`;

    const input = document.getElementById('kode-retur');
    const hasil = document.getElementById('hasil-retur');
    const TAB = ['retur_menunggu', 'retur_diterima', 'retur_uang', 'perlu_diajukan', 'klaim'];
    let tab = TAB.includes(param && param.get('tab')) ? param.get('tab') : 'retur_menunggu';
    for (const x of document.querySelectorAll('#tab-retur button')) x.classList.toggle('aktif', x.dataset.khusus === tab);
    // Keterangan retur dari Desty per pesanan: jenis, alasan, resi retur, batas waktu.
    let dariDesty = new Map();
    const muatDesty = async () => {
      try {
        const peta = new Map();
        for (const x of (await api('/retur/desty')).baris) { if (!peta.has(x.order_id)) peta.set(x.order_id, []); peta.get(x.order_id).push(x); }
        dariDesty = peta;
      } catch (e) { /* keterangan tambahan saja; menu Retur tetap jalan tanpa ini */ }
    };
    const ketDesty = (id, lengkap = false) => {
      const daftar = dariDesty.get(id) || [];
      if (!daftar.length) return lengkap ? '' : '<span class="redup">-</span>';
      return daftar.map((x) => `<div class="kecil-teks" style="margin-bottom:4px">
        <span class="lencana ${x.jenis === 'uang' ? 's-batal' : 's-retur'}">${esc(x.nama_jenis)}</span>
        ${x.sengketa ? '<span class="lencana s-batal">Sengketa</span>' : (x.status === 'Completed' ? '<span class="lencana s-selesai">Selesai di marketplace</span>' : '')}
        ${x.lewat ? '<span class="lencana s-batal">Batas waktu lewat</span>' : (x.mendesak ? '<span class="lencana s-batal">Segera ditanggapi</span>' : '')}
        ${x.alasan ? `<br>Alasan: ${esc(x.alasan)}` : ''}
        ${x.resi_retur ? `<br>Resi retur: <span class="mono">${esc(x.resi_retur)}</span>${x.kurir ? ` (${esc(x.kurir)})` : ''}` : ''}
        ${x.batas_tindak && x.status !== 'Completed' ? `<br>Batas menanggapi: ${esc(tgl(x.batas_tindak))}` : ''}
        ${lengkap && x.barang.length ? `<br>Barang diretur: ${x.barang.map((b) => `${esc(b.kode || b.nama)} x${b.jumlah}`).join(', ')}` : ''}
        ${lengkap && x.nilai_refund ? `<br>Uang dikembalikan: ${rp(x.nilai_refund)}` : ''}
      </div>`).join('');
    };
    pasangPilihanSuara(document.getElementById('suara-retur'));
    Kamera.pasang(document.getElementById('kamera-retur'), { jenis: 'retur' });
    input.focus();

    const muatDaftar = async () => {
      const r = await segarkanAngkaRetur();
      await muatDesty();
      if (r) {
        document.getElementById('peringatan-retur').innerHTML = r.returMenunggu
          ? `<div class="peringatan merah"><div><b>Ada ${r.returMenunggu} orderan retur</b> yang barangnya belum datang. Sudah diterima: ${r.returBaik} baik, ${r.returRijek} rijek.</div></div>`
          : `<div class="peringatan hijau"><div>Tidak ada retur yang menunggu barang. Sudah diterima: ${r.returBaik} baik, ${r.returRijek} rijek.</div></div>`;
        document.getElementById('peringatan-retur').innerHTML += (r.peringatanRetur || []).map((t) => `<div class="peringatan kuning"><div><b>Retur di marketplace:</b> ${esc(t)}</div></div>`).join('');
        const tUang = document.querySelector('#tab-retur [data-khusus="retur_uang"]');
        if (tUang) tUang.textContent = `Uang kembali saja${r.returUang ? ` (${r.returUang})` : ''}`;
        const tAju = document.querySelector('#tab-retur [data-khusus="perlu_diajukan"]');
        if (tAju) tAju.textContent = `Perlu diajukan${r.perluDiajukan ? ` (${r.perluDiajukan})` : ''}`;
      }
      const pengajuan = tab === 'perlu_diajukan' || tab === 'klaim'; // paket hilang / retur tak kunjung datang: diajukan ke marketplace
      const d = await api(`/order?khusus=${tab}`);
      document.getElementById('daftar-retur').innerHTML = d.baris.length ? `<div class="bungkus-tabel"><table>
        <tr><th>Toko</th><th>Pesanan / Resi</th><th>Barang</th><th>Keterangan retur</th><th>${pengajuan ? 'Dikirim / retur sejak' : (tab === 'retur_diterima' ? 'Diterima' : 'Retur sejak')}</th><th>Status</th><th></th></tr>
        ${d.baris.map((o) => `<tr>
          <td>${lencanaMp(o.marketplace, o.toko)}</td>
          <td class="mono">${esc(o.no_pesanan)}<br><span class="redup">${esc(o.resi || '-')}</span></td>
          <td>${esc(o.barang || '-')}</td>
          <td>${ketDesty(o.id)}</td>
          <td>${tgl(pengajuan ? (o.retur_sejak || o.dikirim_pada || o.waktu_pesanan) : (tab === 'retur_diterima' ? o.retur_diterima_pada : o.retur_sejak), false)}</td>
          <td>${lencanaStatus(o)}</td>
          <td class="kanan">${pengajuan ? '' : `<button class="tombol kecil" data-buka="${esc(o.no_pesanan)}">${tab === 'retur_diterima' ? 'Ubah' : (tab === 'retur_uang' ? 'Ternyata barang datang' : 'Barang datang')}</button>`}
            <button class="tombol kecil" data-rinci="${o.id}">${pengajuan ? 'Ajukan' : 'Rincian'}</button></td>
        </tr>`).join('')}
      </table></div>${d.total > d.baris.length ? `<p class="redup kecil-teks">Menampilkan ${d.baris.length} dari ${d.total}.</p>` : ''}`
        : '<p class="redup">Kosong.</p>';
      if (tab === 'retur_uang') document.getElementById('daftar-retur').insertAdjacentHTML('afterbegin', '<p class="redup kecil-teks">Pembeli menerima uangnya kembali tanpa mengirim balik barang, jadi gudang tidak perlu menunggu paketnya. Kalau pesanannya tidak cair sama sekali, modal barangnya masuk hitungan rugi di menu Keuangan.</p>');
    };

    const tampil = (o) => {
      const sudah = o.retur_diterima_pada;
      const bukanRetur = !sudah && o.status !== 'retur';
      hasil.innerHTML = `<div class="hasil-scan ${sudah ? 'awas' : ''}">
        <div class="judul-hasil">${sudah ? `SUDAH DICATAT: RETUR ${o.retur_kondisi === 'baik' ? 'BAIK' : 'RIJEK'}` : 'BARANG RETUR — PILIH KONDISINYA'}</div>
        ${bukanRetur ? `<p><b>Perhatian:</b> di data, pesanan ini belum berstatus retur (status sekarang: ${esc(NAMA_STATUS[o.status])}). Kalau barangnya memang kembali, tetap boleh dicatat.</p>` : ''}
        <div>${lencanaMp(o.marketplace, o.toko)} <span class="mono">Resi ${esc(o.resi || '-')}</span> · <span class="mono">Pesanan ${esc(o.no_pesanan)}</span></div>
        ${barangHtml(o.items)}
        ${o.resi_retur ? `<p class="kecil-teks" style="margin:8px 0 0">Dikenali dari resi retur <span class="mono">${esc(o.resi_retur)}</span>.</p>` : ''}
        ${ketDesty(o.id, true) ? `<div style="margin-top:10px">${ketDesty(o.id, true)}</div>` : ''}
        <input id="catatan-retur" placeholder="Catatan (opsional), misalnya: sol lepas, kotak rusak" value="${esc(o.retur_catatan || '')}" maxlength="300" style="margin-top:12px">
        <div class="baris" style="margin-top:12px">
          <button class="tombol hijau besar" data-kondisi="baik">RETUR BAIK<br><small>bisa dijual lagi</small></button>
          <button class="tombol merah besar" data-kondisi="rijek">RETUR RIJEK<br><small>rusak / tidak layak jual</small></button>
        </div>
        ${sudah && SAYA.peran === 'admin' ? '<p style="margin:12px 0 0"><button class="tombol kecil" id="hapus-retur">Hapus catatan retur ini (salah scan)</button></p>' : ''}
      </div>`;
      for (const b of hasil.querySelectorAll('[data-kondisi]')) {
        b.onclick = async () => {
          const kondisi = b.dataset.kondisi;
          await api(`/retur/${o.id}`, { data: { kondisi, catatan: document.getElementById('catatan-retur').value } });
          Kamera.selesai(); // kondisi sudah dipilih = pemeriksaan selesai, videonya disimpan
          bunyi('ok');
          ucapkan(kondisi === 'baik' ? 'Retur baik' : 'Retur rijek');
          hasil.innerHTML = `<div class="hasil-scan ${kondisi === 'baik' ? 'ok' : 'tolak'}"><div class="judul-hasil">TERCATAT: RETUR ${kondisi === 'baik' ? 'BAIK' : 'RIJEK'}</div>
            <p><span class="mono">${esc(o.no_pesanan)}</span> — silakan scan barang retur berikutnya.</p></div>`;
          await muatDaftar();
          input.focus();
        };
      }
      const hapus = hasil.querySelector('#hapus-retur');
      if (hapus) hapus.onclick = async () => {
        if (!await tanya('Hapus catatan retur pesanan ini?', { ya: 'Hapus', bahaya: true })) return;
        await api(`/retur/${o.id}/batal`, { data: {} });
        hasil.innerHTML = '';
        await muatDaftar();
        input.focus();
      };
    };

    const cari = async (kode) => {
      try {
        const d = await api('/scan/retur', { data: { kode } });
        if (d.hasil !== 'ketemu') {
          bunyi('tolak');
          ucapkan('Tidak ditemukan');
          hasil.innerHTML = `<div class="hasil-scan tolak"><div class="judul-hasil">TIDAK DITEMUKAN</div>
            <p><span class="mono">${esc(d.kode || kode)}</span> tidak ada di data. Resi pengembalian yang belum terbaca dari Desty tidak dikenali; coba ketik nomor pesanannya.</p></div>`;
          return;
        }
        bunyi(d.order.retur_diterima_pada ? 'awas' : 'ok');
        ucapkan((d.order.retur_diterima_pada ? 'Sudah dicatat. ' : 'Retur. ') + teksBarang(d.order.items));
        Kamera.mulai(d.order);
        tampil(d.order);
      } catch (err) {
        hasil.innerHTML = `<div class="hasil-scan tolak"><div class="judul-hasil">GAGAL</div><p>${esc(err.message)}</p></div>`;
      }
    };

    document.getElementById('form-retur').addEventListener('submit', (e) => {
      e.preventDefault();
      const kode = input.value.trim();
      input.value = '';
      if (!kode) return;
      Kamera.selesai();
      cari(kode);
    });
    document.getElementById('tab-retur').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      tab = b.dataset.khusus;
      for (const x of document.querySelectorAll('#tab-retur button')) x.classList.toggle('aktif', x === b);
      muatDaftar();
    });
    document.getElementById('daftar-retur').addEventListener('click', (e) => {
      if (e.target.dataset.rinci) return bukaRincianPesanan(e.target.dataset.rinci, muatDaftar, true);
      const no = e.target.dataset.buka;
      if (!no) return;
      cari(no);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    await muatDaftar();
  },
  tinggal() {
    Kamera.lepas();
  },
};
