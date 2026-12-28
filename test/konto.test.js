'use strict';
// Gezielte Anfrage, Suche ohne Konto, E-Mails, Passwort und Konto löschen, mitgelieferte PLZ-Daten
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');

let server, base, dataDir, db, failMail = false; const mails = [];
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-konto-'));
  const app = createApp({ dataDir, authLimit: 1000, seedGeo: true, mailer: { baseUrl: 'https://mhl.test', send: async (m) => { if (failMail) throw new Error('Mailserver weg'); mails.push(m); } } });
  db = app.locals.db;
  db.prepare("UPDATE settings SET value = '1500' WHERE key = 'commission_bp'").run(); // diese Tests rechnen mit 15 %
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body, form) => {
    const res = await fetch(base + url, { method, headers: { 'X-Requested-With': 'fetch', Cookie: cookie, ...(form ? {} : { 'Content-Type': 'application/json' }) }, body: form || (body === undefined ? undefined : JSON.stringify(body)) });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b) => call('PUT', u, b), form: (u, f) => call('POST', u, undefined, f) };
}
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
let n = 0; const PW = 'sicheres-passwort';
async function register(role) { const c = client(); c.email = `k${++n}@test.de`; ok(await c.post('/api/auth/register', { role, email: c.email, password: PW, name: 'Person ' + n, phone: '0170 1234567', accept_terms: true })); return c; }
async function provider(extra = {}) {
  const c = await register('betrieb');
  ok(await c.put('/api/my/company', { name: 'Betrieb ' + n, contact_person: 'Max', street: 'Weg 1', plz: '61130', city: 'Nidderau', email: 'x@y.de', phone: '06187 1111', services: ['innen'], mobile: true, mobile_radius_km: 50, workshop: false, vat_mode: 'regel', ...extra }));
  c.id = ok(await c.get('/api/me')).company.id; return c;
}
const REQ = { area: 'mobil', services: ['innen'], location_pref: 'mobil', customer_type: 'privat', vehicle_make: 'VW', vehicle_model: 'Golf', vehicle_type: 'kombi', plz: '63694', city: 'Limeshain', address_private: 'Geheimweg 7', timeframe: 'flexibel', recurrence: 'einmalig', description: 'Bitte einmal innen reinigen.', budget_none: true, mobile_parking: 'ja', mobile_power: 'ja', mobile_water: 'ja' };
const OFFER = { location: 'mobil', scope: 'Innenraum saugen und wischen.', appointment: 'Samstag', duration: '3 Stunden', price: '119', travel_included: true };
const sees = async (c, id) => ok(await c.get('/api/jobs')).jobs.some((j) => j.id === id);
const kinds = async (c) => ok(await c.get('/api/notifications')).items.map((x) => x.kind);
const tick = () => new Promise((r) => setTimeout(r, 30));

test('PLZ-Daten sind dabei: Suche ohne Konto zeigt Kilometer, aber keine Kontaktdaten', async () => {
  const p = await provider();
  const r = ok(await client().get('/api/umkreis?plz=63694&bereich=mobil&radius=25'));
  assert.equal(r.notices.length, 0);
  const hit = r.companies.find((c) => c.id === p.id);
  assert.ok(hit.distance_km > 5 && hit.distance_km < 12, String(hit.distance_km));
  for (const k of ['email', 'phone', 'street', 'contact_person']) assert.equal(hit[k], undefined);
  assert.equal((await p.get('/api/umkreis?plz=63694&bereich=mobil')).status, 403);
  assert.equal((await client().post('/api/requests', REQ)).status, 401);
});

test('Gezielte Anfrage: nur der gewählte Betrieb sieht sie, bis der Kunde sie öffnet', async () => {
  const a = await provider(), b = await provider(), k = await register('kunde');
  const { id } = ok(await k.post('/api/requests', { ...REQ, target_company_id: a.id }));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  const f = new FormData(); f.append('photos', new Blob([png], { type: 'image/png' }), 'a.png');
  const foto = ok(await k.form(`/api/requests/${id}/photos`, f)).ids[0];
  assert.ok(await sees(a, id)); assert.ok(!(await sees(b, id))); assert.ok(!(await sees(client(), id)));
  assert.equal(ok(await a.get('/api/requests/' + id)).request.direct, true);
  assert.equal((await b.get('/api/requests/' + id)).status, 404);
  assert.equal((await b.get('/api/files/' + foto)).status, 404);
  assert.equal((await b.post(`/api/requests/${id}/offers`, OFFER)).status, 409);
  assert.equal((await b.post(`/api/jobs/${id}/bookmark`)).status, 404);
  assert.ok((await kinds(a)).includes('direkte_anfrage')); assert.ok(!(await kinds(b)).length);
  assert.equal((await b.post(`/api/requests/${id}/open`)).status, 403);
  ok(await k.post(`/api/requests/${id}/open`));
  assert.ok(await sees(b, id)); assert.deepEqual(await kinds(b), ['neue_anfrage']);
  assert.equal((await kinds(a)).filter((x) => x === 'neue_anfrage').length, 0); // keine Doppelmeldung
  ok(await b.post(`/api/requests/${id}/offers`, OFFER));
});

test('Gezielte Anfrage: unpassende Angaben und unbekannte Betriebe werden abgelehnt', async () => {
  const a = await provider(), k = await register('kunde');
  assert.equal((await k.post('/api/requests', { ...REQ, target_company_id: a.id, services: ['leder'] })).status, 400);
  assert.equal((await k.post('/api/requests', { ...REQ, target_company_id: a.id, location_pref: 'betrieb' })).status, 400);
  assert.equal((await k.post('/api/requests', { ...REQ, target_company_id: 99999 })).status, 400);
});

test('Neues Angebot: Kunde bekommt eine E-Mail, ein Mailfehler stört das Angebot nicht', async () => {
  const a = await provider(), b = await provider(), k = await register('kunde');
  const { id } = ok(await k.post('/api/requests', REQ));
  mails.length = 0;
  ok(await a.post(`/api/requests/${id}/offers`, OFFER)); await tick();
  assert.equal(mails.length, 1); assert.equal(mails[0].to, k.email);
  assert.match(mails[0].text, new RegExp(`https://mhl\\.test/#/anfrage/${id}\\b`)); assert.match(mails[0].text, /136,85 € Gesamtpreis/);
  failMail = true; ok(await b.post(`/api/requests/${id}/offers`, OFFER)); await tick(); failMail = false;
});

test('Passwort vergessen: Link gilt einmal, meldet überall ab und verrät keine Konten', async () => {
  const k = await register('kunde'); mails.length = 0;
  const known = ok(await client().post('/api/auth/forgot', { email: k.email })), unknown = ok(await client().post('/api/auth/forgot', { email: 'gibtsnicht@test.de' }));
  assert.deepEqual(known, unknown); await tick(); assert.equal(mails.length, 1);
  const token = /token=([\w-]+)/.exec(mails[0].text)[1];
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM password_resets').all()).includes(token));
  assert.equal((await client().post('/api/auth/reset', { token, password: 'kurz' })).status, 400);
  ok(await client().post('/api/auth/reset', { token, password: 'neues-passwort-1' }));
  assert.equal((await client().post('/api/auth/reset', { token, password: 'neues-passwort-2' })).status, 400);
  assert.equal(ok(await k.get('/api/me')).user, null);
  assert.equal((await client().post('/api/auth/login', { email: k.email, password: PW })).status, 401);
  ok(await client().post('/api/auth/login', { email: k.email, password: 'neues-passwort-1' }));
  // abgelaufen
  ok(await client().post('/api/auth/forgot', { email: k.email })); await tick();
  db.prepare('UPDATE password_resets SET expires_at = 1').run();
  assert.equal((await client().post('/api/auth/reset', { token: /token=([\w-]+)/.exec(mails[1].text)[1], password: 'neues-passwort-3' })).status, 400);
});

test('Passwort ändern: nur mit aktuellem Passwort, andere Geräte werden abgemeldet', async () => {
  const k = await register('kunde'), other = client();
  ok(await other.post('/api/auth/login', { email: k.email, password: PW }));
  assert.equal((await k.post('/api/auth/password', { current_password: 'falsch', password: 'neues-passwort-1' })).status, 403);
  ok(await k.post('/api/auth/password', { current_password: PW, password: 'neues-passwort-1' }));
  assert.ok(ok(await k.get('/api/me')).user); assert.equal(ok(await other.get('/api/me')).user, null);
});

test('Konto löschen: Kunde', async () => {
  const a = await provider(), k = await register('kunde');
  const offen = ok(await k.post('/api/requests', { ...REQ, save_vehicle: true })).id;
  ok(await a.post(`/api/requests/${offen}/offers`, OFFER));
  const lauf = ok(await k.post('/api/requests', REQ)).id;
  const of = ok(await a.post(`/api/requests/${lauf}/offers`, OFFER)).id;
  const { order_id } = ok(await k.post(`/api/offers/${of}/accept`, { accept_terms: true, acknowledge_intermediary: true }));
  const del = { current_password: PW, confirm: true };
  assert.equal((await k.post('/api/auth/delete-account', del)).status, 409); // laufender Auftrag
  db.prepare("UPDATE orders SET status = 'bestaetigt' WHERE id = ?").run(order_id);
  assert.equal((await k.post('/api/auth/delete-account', { ...del, current_password: 'falsch' })).status, 403);
  assert.equal((await k.post('/api/auth/delete-account', { current_password: PW })).status, 400);
  const uid = ok(await k.get('/api/me')).user.id;
  ok(await k.post('/api/auth/delete-account', del));
  assert.equal(ok(await k.get('/api/me')).user, null);
  assert.equal((await client().post('/api/auth/login', { email: k.email, password: PW })).status, 401);
  const dump = JSON.stringify([db.prepare('SELECT * FROM users WHERE id = ?').get(uid), db.prepare('SELECT * FROM requests WHERE customer_id = ?').all(uid), db.prepare('SELECT * FROM vehicles WHERE user_id = ?').all(uid)]);
  for (const x of [k.email, '0170 1234567', 'Geheimweg']) assert.ok(!dump.includes(x), x);
  assert.ok(!(await sees(a, offen))); assert.ok((await kinds(a)).includes('anfrage_zurueckgezogen'));
  ok(await a.get('/api/orders/' + order_id)); ok(await a.get('/api/my/offers')); // Betrieb kann seinen Beleg weiter öffnen
  ok(await client().post('/api/auth/register', { role: 'kunde', email: k.email, password: PW, name: 'Neu', phone: '0170 1234567', accept_terms: true })); // Adresse wieder frei
});

test('Konto löschen: Betrieb verschwindet, gezielte Anfrage wird dadurch nicht öffentlich', async () => {
  const a = await provider(), b = await provider(), k = await register('kunde');
  const { id } = ok(await k.post('/api/requests', { ...REQ, target_company_id: a.id }));
  ok(await a.post('/api/auth/delete-account', { current_password: PW, confirm: true }));
  assert.equal((await client().get('/api/companies/' + a.id)).status, 404);
  assert.ok(!ok(await client().get('/api/umkreis?plz=63694&bereich=mobil')).companies.some((c) => c.id === a.id));
  assert.ok(!(await sees(b, id))); assert.ok((await kinds(k)).includes('betrieb_weg'));
  ok(await k.get('/api/requests/' + id)); ok(await k.post(`/api/requests/${id}/open`)); assert.ok(await sees(b, id));
});

test('Ohne Mailversand: Passwort vergessen sagt ehrlich, dass es noch nicht aktiv ist', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-nomail-'));
  const app = createApp({ dataDir: dir }); const s = await new Promise((r) => { const x = app.listen(0, () => r(x)); });
  const u = `http://127.0.0.1:${s.address().port}`;
  const r = await fetch(u + '/api/auth/forgot', { method: 'POST', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: '{"email":"a@b.de"}' });
  assert.equal(r.status, 503); assert.equal((await (await fetch(u + '/api/meta')).json()).mailEnabled, false);
  s.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test('Profilbild: Kunde lädt hoch, nur der beauftragte Betrieb sieht es, Ersetzen und Löschen räumen auf', async () => {
  const a = await provider(), b = await provider(), k = await register('kunde');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  const up = () => { const f = new FormData(); f.append('photo', new Blob([png], { type: 'image/png' }), 'ich.png'); return k.form('/api/my/photo', f); };
  const alt = ok(await up()).id, neu = ok(await up()).id;
  assert.equal(ok(await k.get('/api/me')).user.photo, neu);
  assert.equal((await k.get('/api/files/' + alt)).status, 404);
  const { id } = ok(await k.post('/api/requests', REQ));
  const of = ok(await a.post(`/api/requests/${id}/offers`, OFFER)).id;
  for (const c of [a, b, client()]) assert.equal((await c.get('/api/files/' + neu)).status, 404);
  const { order_id } = ok(await k.post(`/api/offers/${of}/accept`, { accept_terms: true, acknowledge_intermediary: true }));
  assert.equal((await a.get('/api/files/' + neu)).status, 200); assert.equal((await b.get('/api/files/' + neu)).status, 404);
  assert.ok(JSON.stringify(ok(await a.get('/api/orders/' + order_id))).includes(neu));
  db.prepare("UPDATE orders SET status = 'bestaetigt' WHERE id = ?").run(order_id);
  ok(await k.post('/api/auth/delete-account', { current_password: PW, confirm: true }));
  assert.equal((await a.get('/api/files/' + neu)).status, 404); assert.equal(db.prepare('SELECT COUNT(*) AS n FROM files WHERE id = ?').get(neu).n, 0);
});
