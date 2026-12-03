// Alat bersama halaman Kepegawaian.
const WARNA_AJUAN = { diajukan: 's-packing', disetujui: 's-selesai', ditolak: 's-retur', batal: 's-batal' };
const NAMA_BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const namaBulanPanjang = (b) => `${NAMA_BULAN_PANJANG[Number(b.slice(5)) - 1]} ${b.slice(0, 4)}`;

/** Peringatan untuk akun yang belum ditautkan ke data karyawan. */
function infoBelumTaut(d) {
  if (d.saya) return '';
  return `<div class="peringatan kuning"><div><b>Akun ini belum ditautkan ke data karyawan.</b> ${d.pengelola ? 'Anda tetap bisa mengelola data karyawan lain. Untuk absen atau mengajukan atas nama sendiri, tautkan akun ini di menu Data Karyawan.' : 'Minta pengelola menautkannya di menu Data Karyawan supaya bisa absen dan mengajukan cuti, lembur, atau kasbon.'}</div></div>`;
}

/** Pilihan karyawan untuk pengelola (kosong = diri sendiri). */
async function pilihanKaryawan(d) {
  if (!d.pengelola) return '';
  const semua = await api('/karyawan/pilihan');
  return `<label>Untuk karyawan<select name="karyawan_id">${d.saya ? `<option value="">Saya sendiri (${esc(d.saya.nama)})</option>` : ''}${semua.map((k) => `<option value="${k.id}">${esc(k.nama)} · ${esc(k.nip)}</option>`).join('')}</select></label>`;
}

/** Dialog memutuskan pengajuan (setuju / tolak) dengan catatan. `tambahan` = HTML isian ekstra saat menyetujui. */
function dialogPutuskan({ judul, rincian, url, tambahan = '', kumpulkan = () => ({}), sesudah }) {
  bukaDialog(`<form id="form-putus">
    <h2>${esc(judul)}</h2>
    ${rincian}
    ${tambahan}
    <label>Catatan (opsional)<input name="catatan" maxlength="200"></label>
    <p class="galat" id="galat-dialog" hidden></p>
    <div class="baris"><button class="tombol hijau" data-putus="1">Setujui</button><button class="tombol merah" data-putus="0">Tolak</button><button type="button" class="tombol" id="batal-dialog">Batal</button></div>
  </form>`);
  const f = document.getElementById('form-putus');
  document.getElementById('batal-dialog').onclick = tutupDialog;
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const setuju = ev.submitter && ev.submitter.dataset.putus === '1';
    for (const b of f.querySelectorAll('[data-putus]')) b.disabled = true;
    try { await api(url, { data: { setuju, catatan: f.catatan.value, ...(setuju ? kumpulkan(f) : {}) } }); tutupDialog(); await sesudah(); } catch (err) { galatDiDialog(err); for (const b of f.querySelectorAll('[data-putus]')) b.disabled = false; }
  };
}
