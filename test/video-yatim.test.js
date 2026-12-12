const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dbUji } = require('./bantu');
const video = require('../src/layanan-video');

test('video yatim (file tanpa catatan) dihapus, yang tercatat tetap', async () => {
  const { db } = await dbUji();
  const id = Number((await db.prepare(`INSERT INTO orders (marketplace, no_pesanan, resi, status, dibuat, diubah)
    VALUES ('shopee', 'N1', 'R1', 'dikirim', '2026-12-01', '2026-12-01')`).run()).lastInsertRowid);
  await db.prepare("INSERT INTO video (order_id, jenis, nama_file, pada) VALUES (?, 'packing', 'R1.mp4', '2026-12-01')").run(id);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'video-'));
  for (const [j, f] of [['packing', 'R1.mp4'], ['packing', 'R9.mp4'], ['retur', 'R1.mp4'], ['packing', '.sementara-abc']]) {
    fs.mkdirSync(path.join(folder, j), { recursive: true });
    fs.writeFileSync(path.join(folder, j, f), 'x');
  }
  assert.strictEqual(await video.hapusVideoYatim(db, folder), 3);
  assert.deepStrictEqual(fs.readdirSync(path.join(folder, 'packing')), ['R1.mp4']);
  assert.deepStrictEqual(fs.readdirSync(path.join(folder, 'retur')), []);
  assert.strictEqual(await video.hapusVideoYatim(db, folder), 0);
  assert.strictEqual(await video.hapusVideoYatim(db, path.join(folder, 'tidak-ada')), 0);
  fs.rmSync(folder, { recursive: true, force: true });
});
