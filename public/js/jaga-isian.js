// Pengaman isian belum disimpan: halaman mendaftarkan pemeriksa; router bertanya sebelum pindah halaman,
// browser memperingatkan saat tab ditutup / dimuat ulang. Pemeriksa dilepas tiap kali halaman berganti.
var pemeriksaIsian = []; // var: global, supaya terlihat tes (vm)

function jagaIsian(adaIsian) { pemeriksaIsian.push(adaIsian); }

/** Tandai form kotor saat diisi. Mengembalikan fungsi "sudah disimpan". */
function jagaForm(form) {
  let kotor = false;
  const tandai = () => { kotor = true; };
  form.addEventListener('input', tandai);
  form.addEventListener('change', tandai);
  jagaIsian(() => kotor && form.isConnected);
  return () => { kotor = false; };
}

const adaIsianBelumDisimpan = () => pemeriksaIsian.some((f) => f());

function bolehTinggalkan() {
  return !adaIsianBelumDisimpan() || confirm('Ada isian yang belum disimpan. Tinggalkan halaman ini?');
}

function lepasJagaan() { pemeriksaIsian = []; }

addEventListener('beforeunload', (e) => { if (adaIsianBelumDisimpan()) e.preventDefault(); });
