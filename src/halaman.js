// Parameter paginasi dari URL (?halaman=&perHalaman=), dijepit supaya nilai aneh tidak membuat kueri error / terlalu besar.
const PER_HALAMAN = 50;
const MAKS = 500;

function bacaHalaman(q = {}) {
  const halaman = Math.max(1, parseInt(q.halaman, 10) || 1);
  const n = parseInt(q.perHalaman, 10);
  return { halaman, perHalaman: n > 0 ? Math.min(n, MAKS) : PER_HALAMAN };
}

/** Tanpa ?halaman= rute menjawab seperti dulu (seluruh daftar) untuk pemakai lain. */
const adaHalaman = (q = {}) => q.halaman !== undefined && q.halaman !== '';

module.exports = { bacaHalaman, adaHalaman };
