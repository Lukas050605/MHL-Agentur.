'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');

test('Änderungen kommen sofort an: Seite, Skripte und Stile werden immer geprüft', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-cache-'));
  const server = await new Promise((r) => { const s = createApp({ dataDir: dir }).listen(0, () => r(s)); });
  const get = (u, h) => fetch(`http://127.0.0.1:${server.address().port}${u}`, { headers: h || {} });
  try {
    for (const u of ['/', '/js/core.js', '/styles.css']) {
      const r = await get(u); assert.equal(r.headers.get('cache-control'), 'no-cache', u);
      assert.ok(r.headers.get('etag'));
    }
  } finally { server.close(); server.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); }
});
