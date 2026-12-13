// Perekam video bukti lewat webcam. Kamera menyala terus; rekaman dipotong per paket:
// mulai saat resi di-scan, selesai saat resi berikutnya di-scan (atau tombol Selesai ditekan),
// lalu dikirim ke server dan disimpan dengan nama file = nomor resi.
const Kamera = (() => {
  const MUTU = {
    jelas: { nama: 'Jelas (720p, ±7 MB per menit)', lebar: 1280, tinggi: 720, bit: 1000000 },
    hemat: { nama: 'Hemat (480p, ±3 MB per menit)', lebar: 640, tinggi: 480, bit: 400000 },
  };
  const BATAS_DETIK = 15 * 60; // pengaman: satu rekaman paling lama 15 menit

  let wadah = null;
  let jenis = 'packing';
  let aliran = null; // sambungan ke webcam
  let rekam = null; // rekaman yang sedang berjalan
  let pewaktu = null;
  const riwayat = []; // rekaman yang sudah selesai (sedang dikirim / tersimpan / gagal)

  const simpan = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } };
  const baca = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const mutu = () => MUTU[baca('dpo_mutu')] || MUTU.jelas;
  const el = (pilih) => (wadah ? wadah.querySelector(pilih) : null);
  const mb = (b) => `${(b / 1048576).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`;
  const jam = (d) => `${String(Math.floor(d / 60)).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`;

  function formatRekam() {
    if (!window.MediaRecorder) return '';
    // mp4 lebih mudah dibuka di HP dan diterima marketplace; webm sebagai cadangan.
    return ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
      .find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }

  function pasang(tempat, opsi = {}) {
    wadah = tempat;
    jenis = opsi.jenis || 'packing';
    const bisa = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && formatRekam());
    wadah.innerHTML = `<div class="kartu kamera">
      <div class="kepala-kartu"><h2>Kamera perekam</h2></div>
      <div class="layar-kamera">
        <video data-k="pratinjau" muted playsinline hidden></video>
        <span class="tanda-kamera" data-k="tanda"></span>
      </div>
      <div class="baris" style="margin-top:10px">
        <select data-k="alat" style="flex:1 1 160px" aria-label="Pilih kamera" ${bisa ? '' : 'disabled'}><option value="">Kamera bawaan</option></select>
        <select data-k="mutu" style="flex:1 1 160px" aria-label="Kualitas video" ${bisa ? '' : 'disabled'}>
          ${Object.entries(MUTU).map(([k, m]) => `<option value="${k}">${m.nama}</option>`).join('')}
        </select>
      </div>
      <div class="baris" style="margin-top:8px">
        <button type="button" class="tombol kecil" data-k="putar" title="Putar tampilan 180° (kamera dari atas). Video yang tersimpan tidak berubah.">Putar video</button>
        <button type="button" class="tombol kecil" data-k="saklar" ${bisa ? '' : 'disabled'}>Nyalakan kamera</button>
      </div>
      <p class="kecil-teks" data-k="status" style="margin:8px 0 0">${bisa ? '' : 'Browser ini tidak bisa merekam video. Pakai Google Chrome.'}</p>
      <div data-k="rekam" style="margin-top:8px"></div>
      <div data-k="riwayat" class="kecil-teks" style="margin-top:6px"></div>
    </div>`;
    // Putar hanya tampilan di layar (kamera dipasang terbalik di atas meja); rekaman tetap apa adanya.
    el('[data-k=pratinjau]').classList.toggle('diputar', baca('dpo_putar') === '1');
    el('[data-k=putar]').addEventListener('click', () => {
      simpan('dpo_putar', baca('dpo_putar') === '1' ? '0' : '1');
      el('[data-k=pratinjau]').classList.toggle('diputar', baca('dpo_putar') === '1');
    });
    el('[data-k=mutu]').value = MUTU[baca('dpo_mutu')] ? baca('dpo_mutu') : 'jelas';
    el('[data-k=mutu]').addEventListener('change', async (e) => {
      simpan('dpo_mutu', e.target.value);
      if (aliran) { await matikan(); nyalakan(); }
    });
    el('[data-k=alat]').addEventListener('change', async (e) => {
      simpan('dpo_alat_kamera', e.target.value);
      if (aliran) { await matikan(); nyalakan(); }
    });
    el('[data-k=saklar]').addEventListener('click', () => (aliran ? matikan(true) : nyalakan()));
    wadah.addEventListener('click', (e) => {
      if (e.target.dataset.k === 'selesai') selesai();
      if (e.target.dataset.ulang) kirim(riwayat[Number(e.target.dataset.ulang)]);
    });
    gambar();
    if (aliran) sambungPratinjau();
    else if (bisa && baca('dpo_kamera') === '1') nyalakan();
  }

  async function nyalakan() {
    const m = mutu();
    const alat = baca('dpo_alat_kamera');
    const syarat = { width: { ideal: m.lebar }, height: { ideal: m.tinggi }, frameRate: { ideal: 15, max: 20 } };
    try {
      try {
        aliran = await navigator.mediaDevices.getUserMedia({ video: alat ? { ...syarat, deviceId: { exact: alat } } : syarat, audio: false });
      } catch (e) {
        // Kamera yang dulu dipilih sudah dicabut: pakai kamera apa pun yang ada.
        if (!alat) throw e;
        aliran = await navigator.mediaDevices.getUserMedia({ video: syarat, audio: false });
      }
    } catch (e) {
      aliran = null;
      pesan(e.name === 'NotAllowedError'
        ? 'Kamera tidak diizinkan. Klik ikon gembok / kamera di kolom alamat Chrome, pilih Izinkan, lalu coba lagi.'
        : 'Kamera tidak ditemukan. Pastikan webcam terpasang dan tidak sedang dipakai aplikasi lain.', true);
      return gambar();
    }
    simpan('dpo_kamera', '1');
    aliran.getVideoTracks()[0].addEventListener('ended', () => {
      // Webcam tercabut di tengah jalan.
      aliran = null;
      if (rekam) selesai();
      pesan('Kamera terputus! Paket berikutnya TIDAK direkam sampai kamera dinyalakan lagi.', true);
      if (typeof bunyi === 'function') bunyi('tolak');
      gambar();
    });
    pesan('');
    sambungPratinjau();
    await isiDaftarAlat();
    gambar();
  }

  // Sengaja tidak menunggu apa pun: webcam harus langsung lepas, supaya halaman
  // berikutnya (misalnya pindah dari Scan Gudang ke Retur) bisa menyalakannya lagi.
  function matikan(olehPengguna) {
    selesai(); // rekaman yang berjalan tetap ditutup dan dikirim ke server
    if (aliran) for (const t of aliran.getTracks()) t.stop();
    aliran = null;
    if (olehPengguna) simpan('dpo_kamera', '0');
    gambar();
  }

  function sambungPratinjau() {
    const v = el('[data-k=pratinjau]');
    if (!v) return;
    v.srcObject = aliran;
    v.hidden = !aliran;
    if (aliran) v.play().catch(() => {});
  }

  async function isiDaftarAlat() {
    const pilih = el('[data-k=alat]');
    if (!pilih) return;
    try {
      const semua = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const dipakai = aliran && aliran.getVideoTracks()[0].getSettings().deviceId;
      pilih.innerHTML = semua.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || `Kamera ${i + 1}`)}</option>`).join('')
        || '<option value="">Kamera bawaan</option>';
      if (dipakai) pilih.value = dipakai;
    } catch (e) { /* daftar kamera tidak wajib */ }
  }

  function pesan(teks, galat) {
    const s = el('[data-k=status]');
    if (!s) return;
    s.textContent = teks;
    s.className = galat ? 'galat' : 'kecil-teks redup';
  }

  /** Mulai merekam untuk satu pesanan. Rekaman sebelumnya otomatis diselesaikan dulu. */
  function mulai(order) {
    if (!aliran) return false;
    selesai();
    const tipe = formatRekam();
    let perekam;
    try {
      perekam = new MediaRecorder(aliran, { mimeType: tipe, videoBitsPerSecond: mutu().bit });
    } catch (e) {
      pesan('Perekam gagal dimulai. Matikan lalu nyalakan lagi kameranya.', true);
      return false;
    }
    const ini = {
      perekam, potongan: [], tipe: tipe.split(';')[0], jenis, orderId: order.id,
      resi: order.resi || order.no_pesanan, mulai: Date.now(),
    };
    perekam.addEventListener('dataavailable', (e) => { if (e.data && e.data.size) ini.potongan.push(e.data); });
    perekam.addEventListener('stop', () => {
      const detik = Math.round((Date.now() - ini.mulai) / 1000);
      const item = {
        jenis: ini.jenis, orderId: ini.orderId, resi: ini.resi, durasi: detik,
        blob: new Blob(ini.potongan, { type: ini.tipe }), status: 'mengirim',
      };
      riwayat.unshift(item);
      if (riwayat.length > 30) riwayat.pop();
      kirim(item);
    });
    perekam.start(1000);
    rekam = ini;
    clearInterval(pewaktu);
    pewaktu = setInterval(() => {
      if (rekam && (Date.now() - rekam.mulai) / 1000 > BATAS_DETIK) selesai();
      gambarRekam();
    }, 1000);
    gambar();
    return true;
  }

  /** Selesaikan rekaman yang berjalan (kalau ada); videonya dikirim ke server di latar belakang. */
  function selesai() {
    if (!rekam) return Promise.resolve();
    const ini = rekam;
    rekam = null;
    clearInterval(pewaktu);
    return new Promise((beres) => {
      ini.perekam.addEventListener('stop', () => { gambar(); beres(); }, { once: true });
      try { ini.perekam.stop(); } catch (e) { beres(); }
    });
  }

  async function kirim(item) {
    if (!item || !item.blob) return;
    item.status = 'mengirim';
    gambar();
    try {
      const jawab = await fetch(`/api/video/${item.jenis}/${item.orderId}?durasi=${item.durasi}`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': item.blob.type }, body: item.blob,
      });
      const d = await jawab.json().catch(() => ({}));
      if (!jawab.ok) throw new Error(d.pesan || `Gagal (${jawab.status})`);
      item.status = 'tersimpan';
      item.nama = d.nama_file;
      item.ukuran = d.ukuran;
      item.blob = null; // lepaskan dari memori
    } catch (e) {
      item.status = 'gagal';
      item.pesan = e.message;
      if (typeof bunyi === 'function') bunyi('tolak');
    }
    gambar();
  }

  function gambarRekam() {
    const r = el('[data-k=rekam]');
    if (!r) return;
    const tanda = el('[data-k=tanda]');
    if (tanda) {
      tanda.className = `tanda-kamera ${rekam ? 'merekam' : aliran ? 'siap' : 'mati'}`;
      tanda.textContent = rekam ? `● MEREKAM ${jam(Math.round((Date.now() - rekam.mulai) / 1000))}` : aliran ? 'SIAP' : 'KAMERA MATI';
    }
    if (rekam) {
      const detik = Math.round((Date.now() - rekam.mulai) / 1000);
      r.innerHTML = `<div class="sedang-rekam"><span class="titik-rekam"></span> MEREKAM <span class="mono">${esc(rekam.resi)}</span> · ${jam(detik)}
        <button type="button" class="tombol kecil" data-k="selesai">Selesai &amp; simpan</button></div>`;
    } else if (aliran) {
      r.innerHTML = `<div class="redup">Kamera siap. Rekaman mulai otomatis saat resi di-scan${jenis === 'packing' ? ', dan berhenti saat resi berikutnya di-scan' : ', dan berhenti saat kondisi retur dipilih'}.</div>`;
    } else {
      r.innerHTML = '<div class="galat">Kamera mati — paket yang di-scan TIDAK direkam.</div>';
    }
  }

  function gambar() {
    if (!wadah || !wadah.isConnected) return;
    const saklar = el('[data-k=saklar]');
    if (saklar) saklar.textContent = aliran ? 'Matikan kamera' : 'Nyalakan kamera';
    const v = el('[data-k=pratinjau]');
    if (v) v.hidden = !aliran;
    gambarRekam();
    const h = el('[data-k=riwayat]');
    if (h) {
      h.innerHTML = riwayat.slice(0, 5).map((it, i) => {
        if (it.status === 'tersimpan') return `<div>✔ Tersimpan: <span class="mono">${esc(it.nama)}</span> (${jam(it.durasi)}, ${mb(it.ukuran)})</div>`;
        if (it.status === 'mengirim') return `<div>… Menyimpan video <span class="mono">${esc(it.resi)}</span> (${jam(it.durasi)})</div>`;
        return `<div class="galat">✖ Video <span class="mono">${esc(it.resi)}</span> gagal disimpan: ${esc(it.pesan)} <button type="button" class="tombol kecil" data-ulang="${i}">Coba lagi</button></div>`;
      }).join('');
    }
  }

  /** Dipanggil saat meninggalkan halaman scan: selesaikan rekaman dan lepaskan webcam. */
  function lepas() {
    matikan(false);
    wadah = null;
  }

  // Jangan sampai halaman ditutup saat masih ada video yang belum tersimpan.
  window.addEventListener('beforeunload', (e) => {
    if (rekam || riwayat.some((it) => it.status !== 'tersimpan')) { e.preventDefault(); e.returnValue = ''; }
  });

  return { pasang, mulai, selesai, lepas, menyala: () => !!aliran, merekam: () => !!rekam };
})();
