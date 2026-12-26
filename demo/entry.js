'use strict';
// Browser-Demo: der echte Server-Code (src/server.js) läuft im Browser.
// Datenbank = SQLite (WebAssembly), gespeichert in IndexedDB dieses Browsers.
globalThis.process = globalThis.process || { env: {} };
process.env.DEMO_MODE = '1';

const { Buffer } = require('./shims/buffer-global.js');
const DB_NAME = 'mhl-demo', STORE = 'kv';
const SID_KEY = 'mhl_demo_sid';

// ---------- IndexedDB ----------
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbGet(key) { const d = await idb(); return new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function idbSet(key, val) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(val, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
async function idbClear() { const d = await idb(); return new Promise((res) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).clear(); t.oncomplete = () => res(); }); }

// Jede Änderung sofort sichern (nacheinander), damit beim Neuladen nichts verloren geht
let saving = Promise.resolve();
function scheduleSave() {
  saving = saving.then(async () => {
    try {
      await idbSet('db', globalThis.__DEMO_DB.export());
      if (globalThis.__DEMO_DIRTY_FILES) {
        globalThis.__DEMO_DIRTY_FILES = false;
        await idbSet('files', [...globalThis.__DEMO_FILES.entries()].map(([k, v]) => [k, new Uint8Array(v)]));
      }
    } catch (e) { console.warn('Demo konnte nicht speichern:', e); }
  });
  return saving;
}

const getSid = () => { try { return localStorage.getItem(SID_KEY) || ''; } catch { return ''; } };
const setSid = (v) => { try { if (v) localStorage.setItem(SID_KEY, v); else localStorage.removeItem(SID_KEY); } catch { /* egal */ } };

let app;
// Eine Anfrage direkt an die Express-Routen geben (synchron)
function dispatch({ method, url, body, form, cookie }) {
  const u = new URL(url, location.origin);
  const headers = { cookie: cookie ? `sid=${cookie}` : '', 'x-requested-with': 'fetch' };
  const req = {
    method, url: u.pathname + u.search, path: u.pathname, query: Object.fromEntries(u.searchParams), headers,
    body: body || {}, _form: form, ip: '127.0.0.1', params: {},
    get(h) { return headers[h.toLowerCase()]; },
  };
  const res = {
    statusCode: 200, headers: {}, body: null, finished: false,
    status(n) { this.statusCode = n; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.headers, k); else this.headers[k] = v; return this; },
    json(o) { this.headers['Content-Type'] = 'application/json'; this.body = JSON.stringify(o); this.finished = true; },
    send(b) { this.body = b; this.finished = true; },
    sendFile() { this.statusCode = 404; this.body = ''; this.finished = true; },
  };
  app.handle(req, res, (err) => { if (!res.finished) res.status(err ? 500 : 404).json({ error: err ? String(err.message || err) : 'Nicht gefunden' }); });
  let newSid;
  const sc = res.headers['Set-Cookie'];
  if (sc) { const m = /sid=([^;]*)/.exec(sc); newSid = m ? m[1] : ''; if (/Max-Age=0/.test(sc)) newSid = ''; }
  return { res, newSid };
}

// ---------- fetch abfangen ----------
const origFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const u = new URL(url, location.origin);
  if (u.origin !== location.origin || !u.pathname.startsWith('/api/')) return origFetch(input, init);
  const method = (init.method || 'GET').toUpperCase();
  let body, form;
  if (init.body instanceof FormData) {
    form = { fields: {}, files: [] };
    for (const [k, v] of init.body.entries()) {
      if (v instanceof File) form.files.push({ field: k, name: v.name, size: v.size, buffer: Buffer.from(await v.arrayBuffer()) });
      else form.fields[k] = v;
    }
  } else if (typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { body = {}; } }
  const { res, newSid } = dispatch({ method, url, body, form, cookie: getSid() });
  if (newSid !== undefined) setSid(newSid);
  if (method !== 'GET') scheduleSave();
  const h = new Headers(); for (const [k, v] of Object.entries(res.headers)) if (k !== 'Set-Cookie') h.set(k, String(v));
  return new Response(res.body instanceof Uint8Array ? res.body : res.body ?? '', { status: res.statusCode, headers: h });
};

// Bilder und Links auf /api/... (z. B. Fotos, CSV-Export) über die Demo auflösen
const blobCache = new Map();
async function blobUrl(path) {
  if (blobCache.has(path)) return blobCache.get(path);
  const r = await window.fetch(path);
  if (!r.ok) return null;
  const u = URL.createObjectURL(await r.blob());
  blobCache.set(path, u); return u;
}
const origSetAttr = Element.prototype.setAttribute;
Element.prototype.setAttribute = function (name, value) {
  if (this.tagName === 'IMG' && name === 'src' && typeof value === 'string' && value.startsWith('/api/')) {
    origSetAttr.call(this, 'data-demo-src', value);
    blobUrl(value).then((u) => { if (u) origSetAttr.call(this, 'src', u); });
    return;
  }
  return origSetAttr.call(this, name, value);
};
document.addEventListener('click', async (e) => {
  const a = e.target.closest && e.target.closest('a[href^="/api/"]');
  if (!a) return;
  e.preventDefault();
  const r = await window.fetch(a.getAttribute('href'));
  if (!r.ok) { alert('Datei nicht verfügbar'); return; }
  const blob = await r.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  const cd = r.headers.get('Content-Disposition') || '';
  if (/attachment/.test(cd) || a.getAttribute('href').endsWith('.csv')) link.download = (/filename="([^"]+)"/.exec(cd) || [])[1] || 'datei';
  else link.target = '_blank';
  link.click();
}, true);

// Testdaten in diesem Browser löschen (Link im Fußbereich)
window.DEMO = {
  async reset() {
    if (!confirm('Alle Testdaten in diesem Browser löschen?')) return;
    await saving; await idbClear(); setSid(''); sessionStorage.clear(); location.hash = '#/'; location.reload();
  },
};

// ---------- Start ----------
(async () => {
  const status = document.getElementById('app');
  try {
    globalThis.__SQL = await window.initSqlJs({ locateFile: (f) => '/' + f });
    const [dbBytes, files] = await Promise.all([idbGet('db'), idbGet('files')]);
    if (dbBytes) globalThis.__DEMO_DB_BYTES = dbBytes;
    globalThis.__DEMO_FILES = new Map((files || []).map(([k, v]) => [k, Buffer.from(v)]));
    const { createApp } = require('../src/server.js');
    app = createApp({ dataDir: '/data', authLimit: 1000, seedGeo: true, showResetLink: true });
  } catch (e) {
    console.error(e);
    status.textContent = 'Die Demo konnte nicht starten: ' + (e.message || e) + ' – bitte Seite neu laden oder einen aktuellen Browser verwenden.';
    return;
  }
  const s = document.createElement('script'); s.src = '/js/start.js'; document.body.append(s);
})();
