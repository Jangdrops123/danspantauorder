// Pop-up di tengah layar pengganti confirm / alert / prompt bawaan browser (yang menampilkan "localhost says").
// Enter = tombol utama, Esc = Batal. Panggilan beruntun antre satu per satu.

let antreTanya = Promise.resolve();

function bukaTanya({ judul, pesan, ya, bahaya = false, batal = true, isian = null }) {
  const kerja = antreTanya.then(() => new Promise((selesai) => {
    const $ = (id) => document.getElementById(id);
    const dlg = $('dialog-tanya'), kotak = $('isian-tanya'), tYa = $('ya-tanya'), tBatal = $('batal-tanya');
    const sebelum = document.activeElement;
    $('judul-tanya').textContent = judul;
    $('pesan-tanya').textContent = String(pesan ?? '');
    tYa.textContent = ya;
    tYa.classList.toggle('merah', !!bahaya);
    tBatal.hidden = !batal;
    kotak.hidden = !isian;
    kotak.type = (isian && isian.jenis) || 'text';
    kotak.value = isian ? String(isian.nilai ?? '') : '';
    const periksa = () => { tYa.disabled = !!(isian && isian.wajib) && !kotak.value.trim(); };
    kotak.oninput = periksa;
    periksa();
    const tutup = (hasil) => {
      dlg.close();
      if (sebelum && sebelum.focus) sebelum.focus();
      selesai(hasil);
    };
    $('form-tanya').onsubmit = (e) => { e.preventDefault(); if (!tYa.disabled) tutup(isian ? kotak.value : true); };
    tBatal.onclick = () => tutup(isian ? null : false);
    // Esc hanya menutup pop-up ini, bukan jendela (#dialog) di bawahnya.
    dlg.oncancel = (e) => { e.preventDefault(); e.stopPropagation(); tutup(isian ? null : false); };
    dlg.showModal();
    (isian ? kotak : tYa).focus();
  }));
  antreTanya = kerja.catch(() => {});
  return kerja;
}

/** Konfirmasi: true kalau tombol utama ditekan, false kalau Batal / Esc. */
function tanya(pesan, { judul = 'Konfirmasi', ya = 'Ya, lanjutkan', bahaya = false } = {}) {
  return bukaTanya({ judul, pesan, ya, bahaya });
}

/** Pemberitahuan dengan satu tombol OK. */
async function beritahu(pesan, { judul = 'Perhatian' } = {}) {
  await bukaTanya({ judul, pesan, ya: 'OK', batal: false });
}

/** Isian satu baris: teks yang diisi, atau null kalau Batal / Esc. */
function minta(pesan, { judul = 'Isi data', nilai = '', jenis = 'text', wajib = false, ya = 'Simpan', bahaya = false } = {}) {
  return bukaTanya({ judul, pesan, ya, bahaya, isian: { nilai, jenis, wajib } });
}
