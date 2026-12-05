/** Rapikan isian bebas: spasi / baris baru jadi satu spasi, ujung dipangkas, dipotong `maks` huruf. */
module.exports = (v, maks) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, maks);
