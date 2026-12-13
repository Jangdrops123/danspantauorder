// Pengaman isian belum disimpan: router bertanya sebelum pindah halaman (mis. salah klik menu lain), browser
// memperingatkan saat tab ditutup / dimuat ulang. Dijaga otomatis: semua form di halaman (isinya beda dari saat
// halaman dibuka / terakhir berhasil disimpan) dan jendela yang sudah diisi. Halaman juga bisa mendaftarkan
// pemeriksa sendiri (mis. keranjang kasir); pemeriksa itu dilepas tiap kali halaman berganti.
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

/** Kolom form yang isinya beda dari nilai awalnya. */
function kolomBerubah(el) {
  if (el.disabled || ['hidden', 'button', 'submit', 'reset', undefined].includes(el.type)) return false;
  if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
  if (el.options) {
    const o = [...el.options];
    if (el.multiple) return o.some((x) => x.selected !== x.defaultSelected);
    return o.length > 0 && el.selectedIndex !== Math.max(o.findIndex((x) => x.defaultSelected), 0);
  }
  return el.value !== el.defaultValue;
}

const formHalaman = () => (typeof document === 'undefined' ? [] : [...document.querySelectorAll('#isi form')]);

/** Isi form halaman sekarang dianggap tersimpan: sesudah halaman dimuat dan sesudah simpan berhasil (lihat api). */
function tandaiTersimpan() {
  for (const f of formHalaman()) {
    for (const el of f.elements) {
      if (el.type === 'checkbox' || el.type === 'radio') el.defaultChecked = el.checked;
      else if (el.options) for (const x of el.options) x.defaultSelected = x.selected;
      else if (el.type !== 'file' && 'defaultValue' in el) el.defaultValue = el.value;
    }
  }
}

const adaIsianBelumDisimpan = () => pemeriksaIsian.some((f) => f())
  || formHalaman().some((f) => [...f.elements].some(kolomBerubah))
  || (typeof document !== 'undefined' && !!document.querySelector('#dialog[open][data-diisi]'));

async function bolehTinggalkan() {
  return !adaIsianBelumDisimpan() || tanya('Ada isian yang belum disimpan. Tinggalkan halaman ini?', { judul: 'Isian belum disimpan', ya: 'Tinggalkan', bahaya: true });
}

function lepasJagaan() { pemeriksaIsian = []; }

addEventListener('beforeunload', (e) => { if (adaIsianBelumDisimpan()) e.preventDefault(); });
