// Sambungan Telegram: kirim pesan lewat bot milik pemilik usaha (menu Admin > Sambungan).
// Token bot adalah rahasia: disimpan di database dan tidak pernah dikirim balik ke layar.
const { simpanPengaturan, nilaiPengaturan } = require('./db');
const { hariIni, sekarang } = require('./waktu');

const POLA_TOKEN = /^\d{6,12}:[A-Za-z0-9_-]{30,60}$/;
const POLA_CHAT = /^(-?\d{5,16}|@[A-Za-z0-9_]{5,32})$/;

async function ambilSambungan(db) {
  const token = await nilaiPengaturan(db, 'telegram_token');
  return {
    adaToken: !!token,
    // Hanya ujung token yang ditampilkan, cukup untuk mengenali bot mana yang terpasang.
    tokenSamar: token ? `${token.split(':')[0]}:••••••${token.slice(-4)}` : '',
    chat: await nilaiPengaturan(db, 'telegram_chat'),
    harian: await nilaiPengaturan(db, 'telegram_harian') === '1',
    jam: Math.min(23, Math.max(0, parseInt(await nilaiPengaturan(db, 'telegram_jam'), 10) || 0)),
    terakhir: await nilaiPengaturan(db, 'telegram_terakhir'),
  };
}

async function simpanSambungan(db, isian) {
  if (isian.token !== undefined && isian.token !== '') {
    const t = String(isian.token).trim();
    if (!POLA_TOKEN.test(t)) throw new Error('Token bot tidak sah. Bentuknya seperti 123456789:ABC… (dari @BotFather).');
    await simpanPengaturan(db, 'telegram_token', t);
  }
  if (isian.hapusToken) await simpanPengaturan(db, 'telegram_token', '');
  if (isian.chat !== undefined) {
    const c = String(isian.chat).trim();
    if (c && !POLA_CHAT.test(c)) throw new Error('ID chat tidak sah. Isinya angka (misalnya -1001234567890) atau @namakanal.');
    await simpanPengaturan(db, 'telegram_chat', c);
  }
  if (isian.harian !== undefined) await simpanPengaturan(db, 'telegram_harian', isian.harian ? '1' : '0');
  if (isian.jam !== undefined) {
    const j = parseInt(isian.jam, 10);
    if (!(j >= 0 && j <= 23)) throw new Error('Jam kirim harus 0 sampai 23.');
    await simpanPengaturan(db, 'telegram_jam', j);
  }
  return await ambilSambungan(db);
}

/**
 * Kirim satu pesan. `ambil` = fungsi fetch (bisa diganti saat pengujian).
 * Melempar pesan kesalahan yang bisa dibaca orang awam.
 */
async function kirimTelegram(db, teks, ambil = fetch, { topik } = {}) {
  const isi = { text: String(teks).slice(0, 3500), disable_web_page_preview: true };
  // Grup yang memakai "Topik": pesan dikirim ke topik tertentu lewat nomor topiknya.
  if (topik) isi.message_thread_id = Number(topik);
  await panggilTelegram(db, 'sendMessage', isi, ambil);
  return true;
}

/**
 * Panggil satu perintah Bot API Telegram untuk grup yang terpasang. Mengembalikan isi jawabannya.
 * Pesan kesalahannya ditulis untuk orang awam dan tidak pernah memuat token.
 */
async function panggilTelegram(db, perintah, isian, ambil = fetch, { mentah = false } = {}) {
  const token = await nilaiPengaturan(db, 'telegram_token');
  const chat = await nilaiPengaturan(db, 'telegram_chat');
  if (!token || !chat) throw new Error('Token bot dan ID chat harus diisi dulu.');
  let jawab;
  try {
    jawab = await ambil(`https://api.telegram.org/bot${token}/${perintah}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, ...isian }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    throw new Error('Tidak bisa menghubungi Telegram. Server ini mungkin tidak punya akses ke internet.');
  }
  const isi = await (jawab.json()).catch(() => ({}));
  // "mentah": pemanggil ingin menilai sendiri jawaban Telegram (dipakai untuk memeriksa apakah topik masih ada).
  if (mentah) return { ok: !!(jawab.ok && isi.ok), status: jawab.status, keterangan: String(isi.description || ''), hasil: isi.result };
  if (!jawab.ok || !isi.ok) {
    const ket = String(isi.description || '');
    if (jawab.status === 401) throw new Error('Token bot ditolak Telegram. Periksa lagi tokennya.');
    if (/chat not found/i.test(ket)) throw new Error('Chat tidak ditemukan. Pastikan ID chat benar dan bot sudah dimasukkan ke grup / sudah pernah di-chat.');
    if (/thread not found|topic.*(closed|deleted|not found)/i.test(ket)) throw new Error('Topik tidak ditemukan di grup itu (mungkin sudah dihapus atau nomornya salah).');
    if (/not enough rights|need administrator|CHAT_ADMIN_REQUIRED/i.test(ket)) throw new Error('Bot belum punya izin. Jadikan bot sebagai admin grup dan nyalakan izin "Kelola Topik".');
    if (/not a forum|is not a forum/i.test(ket)) throw new Error('Grup ini belum memakai Topik. Nyalakan "Topik" di pengaturan grup Telegram dulu.');
    if (jawab.status === 429) throw new Error('Telegram meminta jeda karena terlalu banyak pesan. Coba lagi sebentar lagi.');
    throw new Error(`Telegram menolak${ket ? `: ${ket.slice(0, 120)}` : '.'}`);
  }
  return isi.result;
}

const rp = (n) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

/** Isi ringkasan harian. `r` = hasil ringkasan() dari layanan-order. */
function teksRingkasan(r, namaUsaha = '', tambahan = []) {
  const s = r.status;
  const hari = (r.harian || []).at(-1) || { shopee: 0, tiktok: 0 };
  return [
    `Ringkasan ${namaUsaha || 'toko'} — ${hariIni()}`,
    '',
    `Pesanan hari ini: ${hari.shopee + hari.tiktok} (Shopee ${hari.shopee}, TikTok ${hari.tiktok})`,
    `Orderan masuk belum diproses: ${s.masuk}`,
    `Ambil barang: ${s.ambil} · QC & packing: ${s.packing} · Siap kirim: ${s.siap_kirim}`,
    `Dikirim, belum cair: ${s.dikirim} (${rp(r.nilaiBelumCair)})`,
    `Selesai (cair): ${s.selesai} (${rp(r.nilaiCair)})`,
    `Retur menunggu barang: ${r.returMenunggu}`,
    r.perluTarikPaket ? `PERHATIAN: ${r.perluTarikPaket} pesanan batal, paketnya perlu ditarik` : '',
    r.perluDiajukan ? `PERHATIAN: ${r.perluDiajukan} pesanan perlu diajukan ke marketplace` : '',
    ...tambahan,
  ].filter((b) => b !== '').join('\n').replace('\n\n\n', '\n\n');
}

/**
 * Dipanggil berkala oleh server: kirim ringkasan harian sekali sehari pada jam yang diatur (WIB).
 * `buatTeks` = fungsi yang menghasilkan isi pesan.
 */
async function kirimHarianBilaWaktunya(db, buatTeks, ambil = fetch, opsi = {}) {
  const s = await ambilSambungan(db);
  if (!s.harian || !s.adaToken || !s.chat) return false;
  const kini = sekarang(); // "YYYY-MM-DD HH:mm:ss" WIB
  if (s.terakhir === kini.slice(0, 10) || parseInt(kini.slice(11, 13), 10) < s.jam) return false;
  await kirimTelegram(db, buatTeks(), ambil, opsi);
  await simpanPengaturan(db, 'telegram_terakhir', kini.slice(0, 10));
  return true;
}

module.exports = { ambilSambungan, simpanSambungan, kirimTelegram, panggilTelegram, teksRingkasan, kirimHarianBilaWaktunya };
