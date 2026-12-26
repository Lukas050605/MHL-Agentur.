'use strict';
// Gerätesperre der Verwaltung: nur der zuerst angemeldete Browser kommt hinein
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createApp } = require('../src/server');

test('Verwaltung nur auf dem freigegebenen Gerät, Zurücksetzen über ADMIN_RESET', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-geraet-'));
  const env = { ...process.env, DATA_DIR: dir, ADMIN_EMAIL: 'chef@test.de', ADMIN_PASSWORD: 'erstes-passwort-123' };
  const ensure = (more = {}) => { const r = spawnSync(process.execPath, [path.join(__dirname, '../scripts/ensure-admin.js')], { env: { ...env, ...more }, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  ensure();
  const server = createApp({ dataDir: dir, authLimit: 1000, adminDeviceLock: true }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = () => {
    const jar = {};
    const call = async (m, u, b) => {
      const res = await fetch(base + u, { method: m, headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json', Cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ') }, body: b && JSON.stringify(b) });
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; }
      return { status: res.status, body: await res.json().catch(() => null) };
    };
    return { jar, login: (password = 'erstes-passwort-123') => call('POST', '/api/auth/login', { email: 'chef@test.de', password }), admin: () => call('GET', '/api/admin/overview'), logout: () => call('POST', '/api/auth/logout', {}) };
  };
  try {
    const pc = browser(), handy = browser();
    assert.equal((await handy.login('falsch')).status, 401); // falsches Passwort gibt kein Gerät frei
    assert.equal((await pc.login()).status, 200); assert.equal((await pc.admin()).status, 200);
    const r = await handy.login(); assert.equal(r.status, 403); assert.match(r.body.error, /freigegebenen Gerät/);
    assert.equal((await handy.admin()).status, 401);
    // Selbst mit der Sitzung vom PC kommt ein anderes Gerät nicht hinein
    handy.jar.sid = pc.jar.sid; assert.equal((await handy.admin()).status, 401); delete handy.jar.sid;
    await pc.logout(); assert.equal((await pc.login()).status, 200); assert.equal((await pc.admin()).status, 200);
    // Neustart ohne neuen Wert ändert nichts, mit neuem Wert wird das nächste Gerät freigegeben
    ensure(); assert.equal((await handy.login()).status, 403);
    assert.match(ensure({ ADMIN_RESET: '1' }), /zurückgesetzt/);
    assert.equal((await pc.admin()).status, 401); assert.equal((await handy.login()).status, 200); assert.equal((await handy.admin()).status, 200);
    ensure({ ADMIN_RESET: '1' }); assert.equal((await handy.admin()).status, 200); // derselbe Wert wirkt nur einmal
    assert.equal((await pc.login()).status, 403);
  } finally { server.close(); }
});
