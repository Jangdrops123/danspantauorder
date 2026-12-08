// Regresi: pasangKuki tidak boleh mempercayai kepala x-forwarded-proto yang bisa dipalsukan.
const test = require('node:test');
const assert = require('node:assert');
const auth = require('../src/auth');

test('x-forwarded-proto palsu tidak menambahkan Secure bila req.secure false', () => {
  const res = { _h: null, setHeader(k, v) { this._h = v; } };
  const req = { secure: false, headers: { 'x-forwarded-proto': 'https' } };
  auth.pasangKuki(req, res, 'tokenuji');
  assert.doesNotMatch(String(res._h), /;\s*Secure/i, 'kuki tidak boleh Secure walau x-forwarded-proto palsu https');
  assert.match(String(res._h), /dpo_sesi=tokenuji/);
});

test('req.secure true tetap menambahkan Secure', () => {
  const res = { _h: null, setHeader(k, v) { this._h = v; } };
  const req = { secure: true, headers: {} };
  auth.pasangKuki(req, res, 'tokenuji');
  assert.match(String(res._h), /;\s*Secure/i);
});