'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createApp } = require('../src/server');
const { calcOffer, calcFromTotal, parseEuroToCents } = require('../src/money');
const { hashPassword } = require('../src/auth');

let server, base, dataDir, db;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-test-'));
  const app = createApp({ dataDir, authLimit: 1000 });
  db = app.locals.db;
  db.prepare("UPDATE settings SET value = '1500' WHERE key = 'commission_bp'").run(); // diese Tests rechnen mit 15 %
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  db.prepare("INSERT INTO users (email, pw_hash, name, role) VALUES ('admin@test.de', ?, 'Admin', 'admin')").run(hashPassword('admin-passwort-123'));
  // Standard: Provision an, ohne USt. (Kleinunternehmer). Die Rechentests nutzen 19 %.
  assert.equal(db.setting('commission_enabled'), '1'); assert.equal(db.setting('agency_vat_bp'), '0');
  db.prepare("UPDATE settings SET value = '1900' WHERE key = 'agency_vat_bp'").run();
});
after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  const call = async (method, url, body, form) => {
    const headers = { 'X-Requested-With': 'fetch' };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* csv etc. */ }
    return { status: res.status, body: json, text };
  };
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b ?? {}), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), form: (u, f) => call('POST', u, undefined, f) };
}

let n = 0;
async function register(role, extra = {}) {
  const c = client();
  const r = await c.post('/api/auth/register', { role, email: `u${++n}@test.de`, password: 'sicheres-passwort', name: `Person ${n}`, phone: '0170 1234567', accept_terms: true, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return c;
}
async function admin() { const c = client(); const r = await c.post('/api/auth/login', { email: 'admin@test.de', password: 'admin-passwort-123' }); assert.equal(r.status, 200); return c; }

const REQ = {
  area: 'mobil', service: 'innen_intensiv', location_pref: 'mobil', customer_type: 'privat', vehicle_make: 'VW', vehicle_model: 'Touran', vehicle_type: 'van',
  plz: '61130', city: 'Nidderau', address_private: 'Geheimstraße 7', timeframe: 'zwei_wochen', recurrence: 'einmalig',
  description: 'Hundehaare im Kofferraum und Flecken auf den Sitzen.', budget_none: true, mobile_parking: 'ja', mobile_power: 'nein', mobile_water: 'unsicher',
};
const PAINT = { ...REQ, area: 'lack', service: 'lack', location_pref: 'beides', damage_part: 'stossfaenger_hinten', damage_type: 'kratzer', damage_size: 'unsicher', description: 'Kratzer am hinteren Stoßfänger nach dem Einparken.' };

async function provider(vat_mode = 'regel', extra = {}) {
  const c = await register('betrieb');
  const r = await c.put('/api/my/company', { name: 'Glanz GmbH', contact_person: 'Max Muster', street: 'Werkstraße 1', plz: '61130', city: 'Nidderau', email: 'info@glanz.test', phone: '06187 1111', services: ['innen_intensiv', 'lack', 'komplett'], mobile: true, mobile_radius_km: 30, workshop: true, vat_mode, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return c;
}
const OFFER = { location: 'mobil', scope: 'Innenraum komplett saugen, Tierhaare entfernen, Sitze shampoonieren.', appointment: 'KW 49, Dienstag', duration: 'ca. 4 Stunden', price: '119,00', travel_included: true };

// ---------------------------------------------------------------------------
test('Provisionsrechnung in Cent: Beispiel aus der Vorgabe und Kleinunternehmer', () => {
  const k = calcOffer(11900, 1900, 1500, 1900);
  assert.equal(k.netCents, 10000); assert.equal(k.fixedCents, 11900); assert.equal(k.commissionCents, 1785); assert.equal(k.commissionVatCents, 339); assert.equal(k.grossCents, 14024);
  // Festpreis 100 € + 15 % oben drauf = 115 € für den Kunden, der Betrieb behält 100 €
  assert.equal(calcOffer(10000, 0, 1500, 0).grossCents, 11500);
  // Rückwärts aus dem Gesamtpreis, auf den Cent genau
  for (const f of [1, 99, 10000, 11900, 9999, 123457]) for (const v of [0, 1900]) { const a = calcOffer(f, 1900, 1500, v), z = calcFromTotal(a.grossCents, 1900, 1500, v); assert.ok(Math.abs(z.fixedCents - f) <= 1); assert.equal(z.fixedCents + z.commissionCents + z.commissionVatCents, a.grossCents); }
  const klein = calcOffer(11900, 0, 1500, 1900);
  assert.equal(klein.netCents, 11900); assert.equal(klein.commissionCents, 1785);
  assert.equal(calcOffer(9999, 1900, 1500, 0).netCents, 8403); // 99,99 / 1,19 = 84,025 → 84,03
  assert.equal(parseEuroToCents('119,5'), 11950); assert.equal(parseEuroToCents('1.5'), 150);
  assert.throws(() => parseEuroToCents('12,345')); assert.throws(() => parseEuroToCents('-5'));
});

test('Niemand kann sich selbst zum Administrator machen; Rollen werden serverseitig geprüft', async () => {
  const c = client();
  const r = await c.post('/api/auth/register', { role: 'admin', email: 'boese@test.de', password: 'sicheres-passwort', name: 'X', accept_terms: true });
  assert.equal(r.status, 400);
  const k = await register('kunde');
  assert.equal((await k.get('/api/admin/overview')).status, 403);
  assert.equal((await k.put('/api/admin/settings', { commission_percent: '1', agency_vat_bp: 0 })).status, 403);
  const anon = client();
  assert.equal((await anon.get('/api/admin/commissions')).status, 401);
  // Betrieb darf keine Kundenanfrage anlegen
  const b = await provider();
  assert.equal((await b.post('/api/requests', REQ)).status, 403);
});

test('Schreibende Aufrufe ohne Sicherheits-Header werden abgelehnt (CSRF)', async () => {
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('Gesamter Ablauf: Anfrage → Angebot → Annahme → Bestätigungen → Rechnung → Zahlung', async () => {
  const kunde = await register('kunde');
  const betrieb = await provider();
  const fremd = await provider();
  const fremdKunde = await register('kunde');

  // Validierung
  assert.equal((await kunde.post('/api/requests', { ...REQ, plz: '123' })).status, 400);
  assert.equal((await kunde.post('/api/requests', { ...REQ, mobile_power: undefined })).status, 400);
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);

  // Öffentliche Übersicht enthält keine privaten Daten
  const anonList = await client().get('/api/jobs');
  const txt = JSON.stringify(anonList.body);
  assert.ok(anonList.body.jobs.some((j) => j.id === rid));
  for (const secret of ['Geheimstraße', '@test.de', '0170', 'Person']) assert.ok(!txt.includes(secret), 'öffentlich sichtbar: ' + secret);
  assert.equal(anonList.body.jobs.find((j) => j.id === rid).area_approx, '611xx');
  assert.equal((await client().get('/api/requests/' + rid)).status, 401);
  assert.equal((await fremdKunde.get('/api/requests/' + rid)).status, 404);
  const detail = await betrieb.get('/api/requests/' + rid);
  assert.equal(detail.status, 200); assert.ok(!JSON.stringify(detail.body).includes('Geheimstraße'));

  // Angebot: Vorschau und Speicherung serverseitig
  const pv = await betrieb.post('/api/offers/preview', { price: '119,00' });
  assert.equal(pv.body.calc.commissionCents, 1785); assert.equal(pv.body.calc.grossCents, 14024);
  assert.equal((await betrieb.post(`/api/requests/${rid}/offers`, { ...OFFER, location: 'betrieb' })).status, 400); // Kunde will mobil
  const off = await betrieb.post(`/api/requests/${rid}/offers`, OFFER);
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal((await betrieb.post(`/api/requests/${rid}/offers`, OFFER)).status, 409); // kein zweites offenes Angebot
  const off2 = await fremd.post(`/api/requests/${rid}/offers`, { ...OFFER, price: '99' });
  assert.equal(off2.status, 200);

  // Kunde sieht Angebote, aber keine Provisionsdetails und keine Betriebs-Kontaktdaten
  const view = await kunde.get('/api/requests/' + rid);
  assert.equal(view.body.offers.length, 2);
  assert.equal(view.body.offers[0].commission_cents, undefined);
  const vo = view.body.offers.find((x) => x.fixed_cents === 11900); // Kunde sieht Gesamtpreis und Aufteilung
  assert.equal(vo.gross_cents, 14024); assert.equal(vo.fee_cents, 2124);
  assert.ok(!JSON.stringify(view.body).includes('06187'));

  // Annahme: Bestätigungen nötig, danach kein zweiter Auftrag
  assert.equal((await kunde.post(`/api/offers/${off.body.id}/accept`, {})).status, 400);
  assert.equal((await fremdKunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true })).status, 404);
  const acc = await kunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true });
  assert.equal(acc.status, 200);
  const oid = acc.body.order_id;
  assert.equal((await kunde.post(`/api/offers/${off2.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true })).status, 409);
  assert.equal((await kunde.put('/api/requests/' + rid, REQ)).status, 409); // nicht mehr bearbeitbar
  assert.equal((await kunde.post(`/api/requests/${rid}/withdraw`)).status, 409);

  // Kontaktdaten nur für Beteiligte
  const ob = await betrieb.get('/api/orders/' + oid);
  assert.equal(ob.body.customer_contact.address, 'Geheimstraße 7');
  assert.equal((await fremd.get('/api/orders/' + oid)).status, 404);
  assert.equal((await fremdKunde.get('/api/orders/' + oid)).status, 404);
  assert.equal(ob.body.commission.status, 'voraussichtlich');

  // Kunde kann nicht vor der Fertigmeldung bestätigen; Betrieb allein bestätigt keine Kundenzahlung
  assert.equal((await kunde.post(`/api/orders/${oid}/customer-confirm`, { work_done: true, amount: '140,24' })).status, 409);
  assert.equal((await betrieb.post(`/api/orders/${oid}/customer-confirm`, { work_done: true, amount: '140,24' })).status, 403);
  await betrieb.post(`/api/orders/${oid}/start`);
  await betrieb.post(`/api/orders/${oid}/report-done`, { payment_received: true, amount: '140,24' });
  let o = (await betrieb.get('/api/orders/' + oid)).body;
  assert.equal(o.order.status, 'fertig_gemeldet');
  assert.equal(o.commission.status, 'voraussichtlich'); // eine Seite reicht nicht

  const adm = await admin();
  const inv0 = await adm.post(`/api/admin/commissions/${o.commission.id}/invoice`);
  assert.equal(inv0.status, 409); // noch nicht abrechenbar

  await kunde.post(`/api/orders/${oid}/customer-confirm`, { work_done: true, amount: '140,24' });
  o = (await betrieb.get('/api/orders/' + oid)).body;
  assert.equal(o.order.status, 'bestaetigt');
  assert.equal(o.commission.status, 'abrechenbar');
  assert.equal(o.commission.amount_cents, 1785); assert.equal(o.commission.vat_cents, 339);
  assert.equal((await kunde.post(`/api/orders/${oid}/customer-confirm`, { work_done: true, amount: '140,24' })).status, 409);

  // Rechnung nur einmal
  const inv = await adm.post(`/api/admin/commissions/${o.commission.id}/invoice`);
  assert.equal(inv.status, 200); assert.match(inv.body.invoice_number, /^AMP-\d{4}-00001$/);
  assert.equal((await adm.post(`/api/admin/commissions/${o.commission.id}/invoice`)).status, 409);
  // Datenbank verhindert doppelte Provision je Auftrag
  assert.throws(() => db.prepare("INSERT INTO commissions (order_id, company_id, net_cents, rate_bp, amount_cents, vat_bp, vat_cents, status) VALUES (?,?,1,1,1,1,1,'abrechenbar')").run(oid, o.order.company_id));

  // Teilzahlung → noch nicht bezahlt; Rest → bezahlt, Auftrag abgeschlossen
  await adm.post(`/api/admin/commissions/${o.commission.id}/payment`, { amount: '10,00', received_on: '2026-12-01', reference: 'x' });
  let ks = (await adm.get('/api/admin/commissions')).body.commissions.find((k) => k.id === o.commission.id);
  assert.equal(ks.status, 'rechnung_erstellt'); assert.equal(ks.paid_cents, 1000);
  await adm.post(`/api/admin/commissions/${o.commission.id}/payment`, { amount: '11,24', received_on: '2026-12-02' });
  ks = (await adm.get('/api/admin/commissions')).body.commissions.find((k) => k.id === o.commission.id);
  assert.equal(ks.status, 'bezahlt');
  assert.equal((await kunde.get('/api/orders/' + oid)).body.order.status, 'abgeschlossen');
  const ov = (await adm.get('/api/admin/overview')).body;
  assert.equal(ov.payments_received_cents, 2124);

  const csv = await adm.get('/api/admin/export/commissions.csv');
  assert.match(csv.text, /AMP-\d{4}-00001/); assert.match(csv.text, /21,24/);
});

test('Stornierung: keine Provision, keine Rechnung möglich', async () => {
  const kunde = await register('kunde'); const betrieb = await provider();
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const off = await betrieb.post(`/api/requests/${rid}/offers`, OFFER);
  const { body: { order_id } } = await kunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true });
  assert.equal((await kunde.post(`/api/orders/${order_id}/cancel`, { reason: '' })).status, 400);
  assert.equal((await kunde.post(`/api/orders/${order_id}/cancel`, { reason: 'Termin passt nicht mehr' })).status, 200);
  const adm = await admin();
  const k = (await adm.get('/api/admin/commissions')).body.commissions.find((x) => x.order_id === order_id);
  assert.equal(k.status, 'storniert');
  assert.equal((await adm.post(`/api/admin/commissions/${k.id}/invoice`)).status, 409);
  assert.equal((await betrieb.post(`/api/orders/${order_id}/report-done`, {})).status, 409);
});

test('Abweichende Zahlungsangaben → Klärung; Verwaltung klärt manuell; Rückerstattung passt Provision an', async () => {
  const kunde = await register('kunde'); const betrieb = await provider('klein');
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const off = await betrieb.post(`/api/requests/${rid}/offers`, { ...OFFER, price: '200' });
  assert.equal(off.body.calc.netCents, 20000); // Kleinunternehmer: netto = Festpreis
  const { body: { order_id } } = await kunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true });
  await betrieb.post(`/api/orders/${order_id}/report-done`, { payment_received: true, amount: '235,70' });
  await kunde.post(`/api/orders/${order_id}/customer-confirm`, { work_done: true, amount: '150' });
  const adm = await admin();
  let o = (await adm.get('/api/admin/orders')).body.orders.find((x) => x.id === order_id);
  assert.equal(o.status, 'klaerung'); assert.equal(o.commission.status, 'klaerung');
  assert.equal((await adm.post(`/api/admin/orders/${order_id}/resolve`, { action: 'bestaetigen', paid_amount: '235,70', note: 'Kontoauszug des Betriebs geprüft' })).status, 200);
  o = (await adm.get('/api/admin/orders')).body.orders.find((x) => x.id === order_id);
  assert.equal(o.status, 'bestaetigt'); assert.equal(o.commission.status, 'abrechenbar'); assert.equal(o.commission.amount_cents, 3000);
  await adm.post(`/api/admin/orders/${order_id}/refund`, { amount: '58,93', note: 'Teilerstattung wegen Restfleck' });
  o = (await adm.get('/api/admin/orders')).body.orders.find((x) => x.id === order_id);
  assert.equal(o.commission.amount_cents, 2250); // 15 % von 150 € Festpreis
  await adm.post(`/api/admin/orders/${order_id}/refund`, { amount: '176,77', note: 'Rest erstattet' });
  o = (await adm.get('/api/admin/orders')).body.orders.find((x) => x.id === order_id);
  assert.equal(o.commission.status, 'storniert'); assert.equal(o.status, 'storniert');
});

test('Lackschaden mobil nur mit Machbarkeitsbestätigung des Fachbetriebs', async () => {
  const kunde = await register('kunde'); const betrieb = await provider();
  assert.equal((await kunde.post('/api/requests', { ...PAINT, damage_part: undefined })).status, 400);
  const { body: { id: rid } } = await kunde.post('/api/requests', PAINT);
  const lackOffer = { ...OFFER, scope: 'Smart Repair des Kratzers, Spachteln, Lackieren und Polieren.' };
  assert.equal((await betrieb.post(`/api/requests/${rid}/offers`, lackOffer)).status, 400);
  assert.equal((await betrieb.post(`/api/requests/${rid}/offers`, { ...lackOffer, feasibility_confirmed: true })).status, 200);
});

test('Provisionssatz-Änderung gilt nur für künftige Angebote', async () => {
  const kunde = await register('kunde'); const b1 = await provider(); const b2 = await provider();
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const o1 = await b1.post(`/api/requests/${rid}/offers`, OFFER);
  const adm = await admin();
  assert.equal((await adm.put('/api/admin/settings', { commission_percent: '10', agency_vat_bp: 1900 })).status, 200);
  const o2 = await b2.post(`/api/requests/${rid}/offers`, OFFER);
  assert.equal(o1.body.calc.commissionBp, 1500); assert.equal(o2.body.calc.commissionBp, 1000);
  const { body: { order_id } } = await kunde.post(`/api/offers/${o1.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true });
  const ord = (await b1.get('/api/orders/' + order_id)).body;
  assert.equal(ord.order.commission_bp, 1500); assert.equal(ord.commission.rate_bp, 1500);
  await adm.put('/api/admin/settings', { commission_percent: '15', agency_vat_bp: 1900 });
});

// minimales PNG mit Text-Metadaten
function pngWithText() {
  const crc = (buf) => { let c, crcv = 0xffffffff; for (const b of buf) { c = (crcv ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcv = (crcv >>> 8) ^ c; } return (crcv ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('tEXt', Buffer.from('GPS\0 50.1,8.9')), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0]))), chunk('IEND', Buffer.alloc(0))]);
}

test('Foto-Uploads: Typprüfung, Metadaten entfernt, Zugriff nur für Berechtigte', async () => {
  const kunde = await register('kunde'); const betrieb = await provider(); const fremdKunde = await register('kunde');
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const fake = new FormData(); fake.append('label', 'allgemein'); fake.append('photos', new Blob(['<script>alert(1)</script>'], { type: 'image/jpeg' }), 'boese.jpg');
  const r1 = await kunde.form(`/api/requests/${rid}/photos`, fake);
  assert.equal(r1.status, 400); assert.match(r1.body.error, /JPG oder PNG/);
  const pdf = new FormData(); pdf.append('photos', new Blob(['%PDF-1.4 ...']), 'x.pdf');
  assert.equal((await kunde.form(`/api/requests/${rid}/photos`, pdf)).status, 400);

  const ok = new FormData(); ok.append('label', 'detail'); ok.append('photos', new Blob([pngWithText()], { type: 'image/png' }), 'foto.png');
  const r2 = await kunde.form(`/api/requests/${rid}/photos`, ok);
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  const fid = r2.body.ids[0];
  const stored = fs.readFileSync(path.join(dataDir, 'uploads', fid));
  assert.ok(!stored.includes(Buffer.from('GPS')), 'Metadaten wurden nicht entfernt');
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'public', fid)));

  // fremde Uploads auf fremde Anfrage verboten
  const ok2 = new FormData(); ok2.append('photos', new Blob([pngWithText()]), 'a.png');
  assert.equal((await fremdKunde.form(`/api/requests/${rid}/photos`, ok2)).status, 404);

  assert.equal((await client().get('/api/files/' + fid)).status, 404);
  assert.equal((await fremdKunde.get('/api/files/' + fid)).status, 404);
  assert.equal((await betrieb.get('/api/files/' + fid)).status, 200);
  assert.equal((await kunde.get('/api/files/' + fid)).status, 200);
  assert.equal((await fremdKunde.del('/api/files/' + fid)).status, 404);
  const trav = await client().get('/api/files/..%2F..%2Fplattform.sqlite');
  assert.equal(trav.status, 404);
  assert.ok(!(await client().get('/plattform.sqlite')).text.startsWith('SQLite'));

  // Nachweise (PDF) nur für Betrieb und Verwaltung
  const proof = new FormData(); proof.append('purpose', 'proof'); proof.append('label', 'Gewerbeanmeldung'); proof.append('files', new Blob(['%PDF-1.4 test']), 'g.pdf');
  const pr = await betrieb.form('/api/my/company/files', proof);
  assert.equal(pr.status, 200, JSON.stringify(pr.body));
  assert.equal((await kunde.get('/api/files/' + pr.body.ids[0])).status, 404);
  assert.equal((await (await admin()).get('/api/files/' + pr.body.ids[0])).status, 200);
});

test('Prüfsiegel erst nach dokumentierter Prüfung durch die Verwaltung', async () => {
  const b = await provider();
  const me = (await b.get('/api/my/company')).body.company;
  assert.equal((await client().get('/api/companies/' + me.id)).body.company.verified.length, 0);
  // Betrieb kann sich nicht selbst prüfen
  assert.equal((await b.post(`/api/admin/companies/${me.id}/verify`, { kind: 'gewerbe', note: 'selbst geprüft!!!' })).status, 403);
  const adm = await admin();
  assert.equal((await adm.post(`/api/admin/companies/${me.id}/verify`, { kind: 'gewerbe', note: 'kurz' })).status, 400);
  assert.equal((await adm.post(`/api/admin/companies/${me.id}/verify`, { kind: 'gewerbe', note: 'Gewerbeanmeldung im Original gesehen, Stand 11/2026' })).status, 200);
  const pub = (await client().get('/api/companies/' + me.id)).body.company;
  assert.equal(pub.verified.length, 1); assert.equal(pub.verified[0].kind, 'gewerbe');
  assert.equal(pub.self_declared.insurance, '');
  assert.ok(!JSON.stringify(pub).includes('06187'));
});

test('Filter, leere Ergebnisse und Entfernungen nur aus echten Geodaten', async () => {
  const kunde = await register('kunde');
  await kunde.post('/api/requests', { ...REQ, plz: '60311', city: 'Frankfurt', customer_type: 'flotte', fleet_count: 4, recurrence: 'regelmaessig', budget_none: false, budget: '300' });
  let r = await client().get('/api/jobs?service=leder');
  assert.equal(r.status, 200); assert.equal(r.body.jobs.length, 0);
  r = await client().get('/api/jobs?customer_type=flotte&recurrence=regelmaessig');
  assert.ok(r.body.jobs.length >= 1 && r.body.jobs.every((j) => j.customer_type === 'flotte'));
  r = await client().get('/api/jobs?budget_min=250');
  assert.ok(r.body.jobs.every((j) => j.budget_cents >= 25000));
  assert.equal((await client().get('/api/jobs?budget_min=abc')).status, 400);
  r = await client().get('/api/jobs?plz=60&sort=distance');
  assert.ok(r.body.jobs.every((j) => j.distance_km === null)); // keine Geodaten → keine erfundenen Entfernungen
  assert.ok(r.body.notices.length > 0);
  r = await client().get('/api/jobs?loc=betrieb');
  assert.ok(r.body.jobs.every((j) => j.location_pref !== 'mobil'));

  // mit echten (hier: Test-)Koordinaten wird gerechnet
  db.prepare("INSERT OR REPLACE INTO postcodes VALUES ('60311','Frankfurt',50.1109,8.6821),('61130','Nidderau',50.2380,8.8667)").run();
  const { body: { id } } = await kunde.post('/api/requests', { ...REQ, plz: '60311', city: 'Frankfurt' });
  r = await client().get('/api/jobs?plz=61130&radius=25&sort=distance');
  const j = r.body.jobs.find((x) => x.id === id);
  assert.ok(j && j.distance_km > 15 && j.distance_km < 25, JSON.stringify(j));
  r = await client().get('/api/jobs?plz=61130&radius=10');
  assert.ok(!r.body.jobs.some((x) => x.id === id));
});

test('Kunde kann Anfrage bearbeiten und zurückziehen, solange nichts vergeben ist', async () => {
  const kunde = await register('kunde'); const betrieb = await provider();
  const { body: { id } } = await kunde.post('/api/requests', REQ);
  const off = await betrieb.post(`/api/requests/${id}/offers`, OFFER);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await kunde.put('/api/requests/' + id, { ...REQ, description: 'Geänderte Beschreibung der Arbeiten.' })).status, 200);
  assert.equal((await kunde.get('/api/requests/' + id)).body.offers[0].request_changed_after, true);
  assert.equal((await kunde.post(`/api/requests/${id}/withdraw`)).status, 200);
  assert.equal((await betrieb.post(`/api/requests/${id}/offers`, OFFER)).status, 409);
  assert.equal((await kunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true })).status, 409);
  assert.ok(!(await client().get('/api/jobs')).body.jobs.some((j) => j.id === id));
});

test('Kundenprofil mit Fahrzeugen, letzte Reinigung wird nach bestätigtem Auftrag gespeichert', async () => {
  const kunde = await register('kunde'); const betrieb = await provider(); const fremd = await register('kunde');
  const v = await kunde.post('/api/my/vehicles', { make: 'BMW', model: '320d', vehicle_type: 'kombi', nickname: 'Firmenwagen', last_cleaning_on: '2026-01-10' });
  assert.equal(v.status, 200);
  assert.equal((await kunde.post('/api/my/vehicles', { make: 'X', model: 'Y', vehicle_type: 'kombi', last_cleaning_on: '2999-01-01' })).status, 400);
  assert.equal((await fremd.put('/api/my/vehicles/' + v.body.id, { make: 'A', model: 'B', vehicle_type: 'suv' })).status, 404);
  assert.equal((await fremd.post('/api/requests', { ...REQ, vehicle_id: v.body.id })).status, 400);
  const { body: { id: rid } } = await kunde.post('/api/requests', { ...REQ, vehicle_id: v.body.id, vehicle_make: '', vehicle_model: '' });
  assert.equal((await betrieb.get('/api/requests/' + rid)).body.request.vehicle, 'BMW 320d');
  const off = await betrieb.post(`/api/requests/${rid}/offers`, OFFER);
  const { body: { order_id } } = await kunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true });

  // Termin im Kalender des Betriebs, Nachrichten nur für Beteiligte
  assert.equal((await kunde.put(`/api/orders/${order_id}/schedule`, { start: '2026-12-08T09:00', end: '2026-12-08T13:00' })).status, 403);
  assert.equal((await betrieb.put(`/api/orders/${order_id}/schedule`, { start: '2026-12-08T09:00', end: '2026-12-08T08:00' })).status, 400);
  assert.equal((await betrieb.put(`/api/orders/${order_id}/schedule`, { start: '2026-12-08T09:00', end: '2026-12-08T13:00' })).status, 200);
  await betrieb.post('/api/my/calendar', { title: 'Urlaub', start: '2026-12-09T00:00', end: '2026-12-09T23:59' });
  const cal = (await betrieb.get('/api/my/calendar?from=2026-12-01&to=2026-12-31')).body;
  assert.equal(cal.orders.length, 1); assert.equal(cal.entries.length, 1);
  assert.equal((await kunde.get('/api/my/calendar')).status, 403);
  await kunde.post(`/api/orders/${order_id}/messages`, { body: 'Parkplatz ist hinter dem Haus.' });
  assert.equal((await fremd.post(`/api/orders/${order_id}/messages`, { body: 'Hallo' })).status, 404);
  assert.equal((await fremd.get(`/api/orders/${order_id}/messages`)).status, 404);
  const msgs = (await betrieb.get(`/api/orders/${order_id}/messages`)).body.messages;
  assert.ok(msgs.some((m) => m.system && /Termin festgelegt/.test(m.body)));
  assert.ok(msgs.some((m) => m.body === 'Parkplatz ist hinter dem Haus.'));

  await betrieb.post(`/api/orders/${order_id}/report-done`, { payment_received: true, amount: '140,24' });
  await kunde.post(`/api/orders/${order_id}/customer-confirm`, { work_done: true, amount: '140,24' });
  const veh = (await kunde.get('/api/my/profile')).body.vehicles.find((x) => x.id === v.body.id);
  assert.ok(veh.last_cleaning_on <= new Date().toISOString().slice(0, 10)); // geplanter Termin in der Zukunft → Bestätigungsdatum assert.equal(veh.last_cleaning_source, 'plattform'); assert.equal(veh.jobs_done, 1);
});

test('Registrierung ohne Rolle → Auswahlseite „Ich suche einen Profi“ / „Ich bin der Profi“', async () => {
  const c = client();
  assert.equal((await c.post('/api/auth/register', { email: 'neu1@test.de', password: 'sicheres-passwort', name: 'Neu', accept_terms: true })).status, 400); // Telefon fehlt
  assert.equal((await c.post('/api/auth/register', { email: 'neu1@test.de', password: 'sicheres-passwort', name: 'Neu', phone: 'abc', accept_terms: true })).status, 400);
  assert.equal((await c.post('/api/auth/register', { email: 'neu1@test.de', password: 'sicheres-passwort', name: 'Neu', phone: '0170 1234567', accept_terms: true })).status, 200);
  let me = (await c.get('/api/me')).body;
  assert.equal(me.user.role_chosen, false);
  // vor der Auswahl keine rollenabhängigen Aktionen
  assert.equal((await c.post('/api/requests', REQ)).status, 403);
  assert.equal((await c.get('/api/my/company')).status, 403);
  assert.equal((await c.post('/api/auth/choose-role', { role: 'admin' })).status, 400);
  assert.equal((await c.post('/api/auth/choose-role', { role: 'betrieb' })).status, 200);
  me = (await c.get('/api/me')).body;
  assert.equal(me.user.role, 'betrieb'); assert.equal(me.user.role_chosen, true); assert.ok(me.company);
  assert.equal((await c.post('/api/auth/choose-role', { role: 'kunde' })).status, 409); // nur einmal
  assert.equal((await c.get('/api/my/company')).status, 200);
  const k = client();
  await k.post('/api/auth/register', { email: 'neu2@test.de', password: 'sicheres-passwort', name: 'Neu2', phone: '+49 170 1234567', accept_terms: true });
  assert.equal((await k.post('/api/auth/choose-role', { role: 'kunde' })).status, 200);
  assert.equal((await k.post('/api/requests', REQ)).status, 200);
  assert.equal((await client().post('/api/auth/choose-role', { role: 'kunde' })).status, 401);
});

test('Mehrere Leistungen in einer Anfrage', async () => {
  const kunde = await register('kunde'); const b = await provider();
  assert.equal((await kunde.post('/api/requests', { ...REQ, service: undefined, services: [] })).status, 400);
  assert.equal((await kunde.post('/api/requests', { ...REQ, service: undefined, services: ['innen', 'lack'] })).status, 400); // Lack nur im Lack-Bereich
  assert.equal((await kunde.post('/api/requests', { ...REQ, service: undefined, services: ['innen', 'quatsch'] })).status, 400);
  const r = await kunde.post('/api/requests', { ...REQ, service: undefined, services: ['innen', 'tierhaar', 'aussen', 'innen'] });
  assert.equal(r.status, 200);
  const d = (await b.get('/api/requests/' + r.body.id)).body.request;
  assert.deepEqual(d.services, ['innen', 'tierhaar', 'aussen']); // doppelte entfernt, Reihenfolge bleibt
  assert.ok((await client().get('/api/jobs?service=aussen')).body.jobs.some((j) => j.id === r.body.id));
  assert.ok(!(await client().get('/api/jobs?service=leder')).body.jobs.some((j) => j.id === r.body.id));
  // Betrieb bietet nur „aussen“ → passt trotzdem (Überschneidung)
  const nur = await register('betrieb');
  await nur.put('/api/my/company', { name: 'Nur Außen', contact_person: 'X', street: 'Weg 1', plz: '61130', city: 'Nidderau', email: 'a@b.de', phone: '0123 456', services: ['aussen'], mobile: true, mobile_radius_km: 10, vat_mode: 'regel' });
  assert.ok((await nur.get('/api/jobs?matching=1')).body.jobs.some((j) => j.id === r.body.id));
});

test('Umkreissuche: nur Kunden, passende Betriebe nach Entfernung, ohne Geodaten nur PLZ-Region', async () => {
  db.prepare("INSERT OR REPLACE INTO postcodes VALUES ('63694','Limeshain',50.2700,8.9800),('61130','Nidderau',50.2380,8.8667),('60311','Frankfurt',50.1109,8.6821)").run();
  const nah = await provider('regel', { name: 'Nah Mobil', plz: '61130', city: 'Nidderau', services: ['innen'], mobile: true, mobile_radius_km: 20, workshop: false });
  const fern = await provider('regel', { name: 'Fern Halle', plz: '60311', city: 'Frankfurt', services: ['komplett'], mobile: false, workshop: true });
  const kunde = await register('kunde', { role: undefined });
  await kunde.post('/api/auth/choose-role', { role: 'kunde' });

  assert.equal((await nah.get('/api/umkreis?plz=63694&bereich=mobil&radius=25')).status, 403);
  assert.equal((await kunde.get('/api/umkreis?plz=12&bereich=mobil')).status, 400);

  const mobil = (await kunde.get('/api/umkreis?plz=63694&bereich=mobil&radius=25')).body;
  const names = mobil.companies.map((c) => c.name);
  assert.ok(names.includes('Nah Mobil'));
  assert.ok(!names.includes('Fern Halle'));
  const hit = mobil.companies.find((c) => c.name === 'Nah Mobil');
  assert.ok(hit.distance_km > 5 && hit.distance_km < 15, String(hit.distance_km));
  assert.equal(hit.email, undefined); assert.equal(hit.phone, undefined); // keine Kontaktdaten

  const halle10 = (await kunde.get('/api/umkreis?plz=63694&bereich=halle&radius=10')).body;
  assert.ok(!halle10.companies.some((c) => c.name === 'Fern Halle'));
  const halle50 = (await kunde.get('/api/umkreis?plz=63694&bereich=halle&radius=50')).body;
  assert.ok(halle50.companies.some((c) => c.name === 'Fern Halle'));
  const dists = halle50.companies.map((c) => c.distance_km);
  assert.deepEqual(dists, [...dists].sort((a, b) => a - b));

  // PLZ ohne Geodaten: keine erfundenen Kilometer
  const ohne = (await kunde.get('/api/umkreis?plz=61199&bereich=mobil&radius=25')).body;
  assert.ok(ohne.notices.length > 0);
  assert.ok(ohne.companies.every((c) => c.distance_km === null));
  assert.ok(ohne.companies.some((c) => c.name === 'Nah Mobil'));
});

test('Dienstleister-Anmeldung, Portfolio, Bewertungen und Ranking', async () => {
  // Anmeldeformular für Dienstleister legt den Auftritt gleich mit an
  const bad = await client().post('/api/auth/register', { role: 'betrieb', provider_form: true, email: 'dl0@test.de', password: 'sicheres-passwort', name: 'Dana', phone: '0170 1234567', accept_terms: true, company_name: 'Glanzwerk', provider_type: 'einzelperson', plz: '61130', city: 'Nidderau', services: [], mobile: true, mobile_radius_km: 20 });
  assert.equal(bad.status, 400);
  const dl = client();
  const reg = await dl.post('/api/auth/register', { role: 'betrieb', provider_form: true, email: 'dl1@test.de', password: 'sicheres-passwort', name: 'Dana Glanz', phone: '0170 1234567', accept_terms: true, company_name: 'Glanzwerk Dana', provider_type: 'einzelperson', plz: '61130', city: 'Nidderau', services: ['innen', 'politur'], mobile: true, mobile_radius_km: 20 });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  let a = (await dl.get('/api/my/auftritt')).body;
  assert.equal(a.card.name, 'Glanzwerk Dana'); assert.equal(a.card.provider_type, 'einzelperson');
  assert.deepEqual(a.card.services, ['innen', 'politur']); assert.equal(a.card.rating.count, 0); assert.equal(a.card.rating.avg, null);
  assert.equal(a.ranking.position, null);
  const k0 = await register('kunde');
  assert.equal((await k0.get('/api/my/auftritt')).status, 403);

  // Auftritt bearbeiten: nur https-Videos
  assert.equal((await dl.put('/api/my/auftritt', { name: 'Glanzwerk Dana', provider_type: 'team', videos: [{ url: 'javascript:alert(1)' }] })).status, 400);
  assert.equal((await dl.put('/api/my/auftritt', { name: 'Glanzwerk Dana', provider_type: 'einzelperson', description: 'Seit 2015', videos: [{ url: 'https://example.com/v/1', title: 'Politur' }] })).status, 200);

  // Uploads: Galerie, Vorher/Nachher (genau 2), Logo (ersetzt)
  const png = () => new Blob([pngWithText()], { type: 'image/png' });
  const up = async (kind, n) => { const f = new FormData(); f.append('purpose', 'work_example'); f.append('kind', kind); for (let i = 0; i < n; i++) f.append('files', png(), i + '.png'); return dl.form('/api/my/company/files', f); };
  assert.equal((await up('bild', 2)).status, 200);
  assert.equal((await up('vorher_nachher', 1)).status, 400);
  assert.equal((await up('vorher_nachher', 2)).status, 200);
  assert.equal((await up('logo', 1)).status, 200);
  assert.equal((await up('logo', 1)).status, 200);
  a = (await dl.get('/api/my/auftritt')).body;
  assert.equal(a.card.gallery.length, 2); assert.equal(a.card.before_after.length, 1); assert.ok(a.card.logo);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM files WHERE company_id = ? AND kind = 'logo'").get(a.card.id).n, 1);
  assert.equal(a.card.videos[0].url, 'https://example.com/v/1');
  // Paar wird gemeinsam gelöscht
  assert.equal((await dl.del('/api/files/' + a.card.before_after[0].vorher)).status, 200);
  assert.equal((await dl.get('/api/my/auftritt')).body.card.before_after.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM files WHERE company_id = ? AND kind IN ('vorher','nachher')").get(a.card.id).n, 0);

  // Bewertung erst nach bestätigtem Auftrag, je Auftrag einmal, nur vom eigenen Kunden
  await dl.put('/api/my/company', { name: 'Glanzwerk Dana', contact_person: 'Dana Glanz', street: 'Weg 1', plz: '61130', city: 'Nidderau', email: 'dl1@test.de', phone: '0170 1234567', services: ['innen_intensiv', 'politur'], mobile: true, mobile_radius_km: 20, vat_mode: 'regel' });
  const kunde = await register('kunde'), fremd = await register('kunde');
  const rid = (await kunde.post('/api/requests', REQ)).body.id;
  const off = await dl.post(`/api/requests/${rid}/offers`, OFFER);
  const oid = (await kunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true })).body.order_id;
  assert.equal((await kunde.post(`/api/orders/${oid}/review`, { stars: 5 })).status, 409);
  await dl.post(`/api/orders/${oid}/report-done`, { payment_received: true, amount: '140,24' });
  await kunde.post(`/api/orders/${oid}/customer-confirm`, { work_done: true, amount: '140,24' });
  assert.equal((await kunde.get('/api/orders/' + oid)).body.can_review, true);
  assert.equal((await fremd.post(`/api/orders/${oid}/review`, { stars: 5 })).status, 404);
  assert.equal((await dl.post(`/api/orders/${oid}/review`, { stars: 5 })).status, 403);
  assert.equal((await kunde.post(`/api/orders/${oid}/review`, { stars: 6 })).status, 400);
  assert.equal((await kunde.post(`/api/orders/${oid}/review`, { stars: 4, strengths: ['gruendlich', 'zuverlaessig'], comment: 'Top' })).status, 200);
  assert.equal((await kunde.post(`/api/orders/${oid}/review`, { stars: 5 })).status, 409);

  a = (await dl.get('/api/my/auftritt')).body;
  assert.equal(a.card.rating.count, 1); assert.equal(a.card.rating.avg, 4);
  assert.deepEqual(a.card.rating.strengths.map((s) => s.key).sort(), ['gruendlich', 'zuverlaessig']);
  assert.equal(a.ranking.position, 1);
  const rk = (await client().get('/api/ranking?typ=einzelperson')).body.ranking;
  assert.ok(rk.some((x) => x.name === 'Glanzwerk Dana' && x.count === 1));
  assert.ok(!(await client().get('/api/ranking?typ=team')).body.ranking.some((x) => x.name === 'Glanzwerk Dana'));
  // Öffentliche Bewertungen ohne Kundennamen
  const pub = await client().get(`/api/companies/${a.card.id}/reviews`);
  assert.equal(pub.body.reviews.length, 1); assert.ok(!JSON.stringify(pub.body).includes('Person'));
});

test('Aufträge finden per Swipe: Stapel ohne Gemerkte, Übersprungene und eigene Angebote', async () => {
  const kunde = await register('kunde');
  const b = await provider();
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await kunde.post('/api/requests', { ...REQ, description: `Swipe-Test Anfrage Nummer ${i} bitte.` })).body.id);
  const deck = async () => (await b.get('/api/jobs?stapel=1&sort=new')).body;
  let d = await deck();
  for (const id of ids) assert.ok(d.jobs.some((j) => j.id === id));
  assert.equal((await client().post(`/api/jobs/${ids[0]}/skip`)).status, 401);
  assert.equal((await kunde.post(`/api/jobs/${ids[0]}/skip`)).status, 403);
  assert.equal((await b.post(`/api/jobs/${ids[0]}/skip`)).status, 200);
  assert.equal((await b.post(`/api/jobs/${ids[1]}/bookmark`)).status, 200);
  assert.equal((await b.post(`/api/requests/${ids[2]}/offers`, OFFER)).status, 200);
  d = await deck();
  for (const id of ids) assert.ok(!d.jobs.some((j) => j.id === id), 'noch im Stapel: ' + id);
  assert.ok(d.deck.skipped >= 1 && d.deck.bookmarked >= 1);
  // Liste zeigt weiterhin alles
  const list = (await b.get('/api/jobs?sort=new')).body.jobs;
  assert.ok(list.some((j) => j.id === ids[0]) && list.some((j) => j.id === ids[1]));
  // Rückgängig und alle Übersprungenen zurückholen
  assert.equal((await b.del(`/api/jobs/${ids[0]}/skip`)).status, 200);
  assert.ok((await deck()).jobs.some((j) => j.id === ids[0]));
  await b.post(`/api/jobs/${ids[0]}/skip`);
  const r = await b.del('/api/my/skips');
  assert.ok(r.body.restored >= 1);
  assert.ok((await deck()).jobs.some((j) => j.id === ids[0]));
});

test('B2B: Texterkennung und Matching für Firmenkunden', async () => {
  const { parseNeed } = require('../src/match');
  const a = parseNeed('Autohaus in 61169: 20 Gebrauchtwagen pro Monat verkaufsfertig aufbereiten, gern bei uns vor Ort.');
  assert.deepEqual(a.services, ['komplett']); assert.equal(a.plz, '61169'); assert.equal(a.volume, 20); assert.equal(a.period, 'monat'); assert.equal(a.location, 'mobil');
  const b = parseNeed('Leasingrückläufer: 8 Fahrzeuge pro Woche, Kratzer und Dellen per Smart Repair, Umkreis 50 km');
  assert.deepEqual(b.services.sort(), ['lack', 'leasing']); assert.equal(b.radius, 50); assert.equal(b.volume, 8); assert.equal(b.period, 'woche');
  const c = parseNeed('Fuhrpark mit 40 Transportern, monatliche Innenreinigung und Außenwäsche in der Halle');
  assert.deepEqual(c.services.sort(), ['aussen', 'innen']); assert.equal(c.volume, 40); assert.equal(c.location, 'betrieb');
  // Ort per Name, wenn Geodaten da sind
  db.prepare("INSERT OR REPLACE INTO postcodes VALUES ('63694','Limeshain',50.2700,8.9800),('61130','Nidderau',50.2380,8.8667),('60311','Frankfurt',50.1109,8.6821)").run();
  const team = client();
  assert.equal((await team.post('/api/auth/register', { role: 'betrieb', provider_form: true, email: 'b2b-team@test.de', password: 'sicheres-passwort', name: 'Tom', phone: '0170 1234567', accept_terms: true, company_name: 'Flottenpflege Team', provider_type: 'team', plz: '61130', city: 'Nidderau', services: ['komplett', 'innen', 'aussen'], mobile: true, mobile_radius_km: 40 })).status, 200);
  await team.put('/api/my/company', { name: 'Flottenpflege Team', contact_person: 'Tom', street: 'Weg 2', plz: '61130', city: 'Nidderau', email: 'b2b-team@test.de', phone: '0170 1234567', services: ['komplett', 'innen', 'aussen'], mobile: true, mobile_radius_km: 40, vat_mode: 'regel' });
  const nur = client();
  await nur.post('/api/auth/register', { role: 'betrieb', provider_form: true, email: 'b2b-lack@test.de', password: 'sicheres-passwort', name: 'Lia', phone: '0170 1234567', accept_terms: true, company_name: 'Nur Lack Lia', provider_type: 'einzelperson', plz: '60311', city: 'Frankfurt', services: ['lack'], workshop: true });
  await nur.put('/api/my/company', { name: 'Nur Lack Lia', contact_person: 'Lia', street: 'Weg 3', plz: '60311', city: 'Frankfurt', email: 'b2b-lack@test.de', phone: '0170 1234567', services: ['lack'], workshop: true, vat_mode: 'klein' });
  const r = (await client().get('/api/b2b/match?text=' + encodeURIComponent('Autohaus in Limeshain, 20 Gebrauchtwagen pro Monat komplett aufbereiten, bei uns vor Ort'))).body;
  assert.equal(r.need.plz, '63694');
  const top = r.companies.find((x) => x.name === 'Flottenpflege Team');
  assert.ok(top, JSON.stringify(r.companies.map((x) => x.name)));
  assert.ok(top.match.percent > 50 && top.match.reasons.some((x) => /Komplettaufbereitung/.test(x)) && top.distance_km > 5);
  assert.ok(!r.companies.some((x) => x.name === 'Nur Lack Lia')); // bietet die Leistung nicht
  assert.equal(top.email, undefined); assert.equal(top.phone, undefined);
  const lack = (await client().get('/api/b2b/match?text=' + encodeURIComponent('Kratzer und Dellen an Leasingfahrzeugen in 60311, Umkreis 30 km'))).body;
  assert.ok(lack.companies.some((x) => x.name === 'Nur Lack Lia'));
  assert.equal((await client().get('/api/b2b/match?text=a')).status, 400);
});

test('Partnerprogramm: Werbe-Link, Zuordnung, Zählung erst nach Zahlung, Rabattstaffel', async () => {
  const reg = async (body) => { const c = client(); const r = await c.post('/api/auth/register', { password: 'sicheres-passwort', phone: '0170 1234567', accept_terms: true, ...body }); return { c, r }; };
  // Vertriebspartner nur mit Gewerbe
  assert.equal((await reg({ role: 'partner', email: 'vp0@test.de', name: 'Vera P', company_name: 'VP Vertrieb' })).r.status, 400);
  const { c: vp, r: vr } = await reg({ role: 'partner', email: 'vp1@test.de', name: 'Vera Partner', company_name: 'VP Vertrieb', trade_confirmed: true });
  assert.equal(vr.status, 200, JSON.stringify(vr.body));
  assert.equal((await vp.get('/api/me')).body.user.role, 'partner');
  const p0 = (await vp.get('/api/my/partner')).body;
  assert.match(p0.code, /^MHL[A-Z2-9]{5}$/); assert.equal(p0.pct, 0); assert.equal(p0.counting, 0);
  assert.equal((await vp.get('/api/my/partner')).body.code, p0.code); // bleibt gleich
  assert.equal((await client().get('/api/partner/check?code=' + p0.code)).body.name, 'VP Vertrieb');
  assert.equal((await (await register('kunde')).get('/api/my/partner')).status, 403);

  // Drei Kunden fragen über den Partner-Link das CAR CARE VALU Pflege-Abo an, einer ohne Code
  const lead = (i, ref) => client().post('/api/valu/anfrage', { name: 'Kunde Nummer' + i, company: i === 0 ? 'Autohaus Test' : '', email: `valu${i}@test.de`, phone: '0170 1234567', plz: '63694', city: 'Limeshain', vehicles: '2', abo_type: 'komfort', rhythm: 'monatlich', consent: true, ref });
  assert.equal((await client().post('/api/valu/anfrage', { name: 'X', email: 'x@test.de', phone: '0170 1234567', plz: '63694', city: 'L', abo_type: 'komfort', rhythm: 'monatlich' })).status, 400); // ohne Einwilligung
  for (let i = 0; i < 3; i++) assert.equal((await lead(i, p0.code.toLowerCase())).body.partner, true);
  assert.equal((await lead(9, 'FALSCH')).body.partner, false);
  let p = (await vp.get('/api/my/partner')).body;
  assert.equal(p.valu.length, 3); assert.ok(p.valu.every((x) => x.status === 'registriert')); assert.equal(p.pct, 0);
  assert.ok(p.valu.some((x) => x.name === 'Autohaus Test')); assert.ok(!JSON.stringify(p.valu).includes('valu1@test.de')); // Partner sieht keine Kontaktdaten

  // Verwaltung: Abschluss ohne Zahlung zählt nicht, mit Zahlung schon, beendet nicht mehr
  const adm = await admin();
  const leads = (await adm.get('/api/admin/valu')).body.leads.filter((l) => l.referrer === 'VP Vertrieb').map((l) => l.id);
  assert.equal(leads.length, 3);
  assert.equal((await vp.post(`/api/admin/valu/${leads[0]}`, { action: 'aktiv' })).status, 403);
  assert.equal((await adm.post(`/api/admin/valu/${leads[0]}`, { action: 'bezahlt' })).status, 409);
  await adm.post(`/api/admin/valu/${leads[0]}`, { action: 'aktiv' });
  p = (await vp.get('/api/my/partner')).body; assert.equal(p.counting, 0); assert.ok(p.valu.some((x) => x.status === 'abo'));
  await adm.post(`/api/admin/valu/${leads[0]}`, { action: 'bezahlt' });
  p = (await vp.get('/api/my/partner')).body; assert.equal(p.counting, 1); assert.equal(p.pct, 10); assert.equal(p.next.pct, 25); assert.equal(p.next.missing, 2);
  for (const id of leads.slice(1)) await adm.post(`/api/admin/valu/${id}`, { action: 'aktiv_bezahlt' });
  p = (await vp.get('/api/my/partner')).body; assert.equal(p.counting, 3); assert.equal(p.pct, 25);
  await adm.post(`/api/admin/valu/${leads[2]}`, { action: 'beendet' });
  p = (await vp.get('/api/my/partner')).body; assert.equal(p.counting, 2); assert.equal(p.pct, 10); assert.ok(p.valu.some((x) => x.status === 'beendet'));
  assert.equal((await adm.get('/api/admin/partner')).body.users.find((u) => u.name === 'VP Vertrieb').counting, 2);

  // Staffel und Tarife einstellbar, mit Prüfung
  assert.equal((await adm.put('/api/admin/partner/tiers', { tiers: [{ min: 1, pct: 30 }, { min: 2, pct: 20 }] })).status, 400);
  assert.equal((await adm.put('/api/admin/partner/tiers', { tiers: [{ min: 2, pct: 20 }, { min: 1, pct: 5 }] })).status, 200);
  assert.equal((await vp.get('/api/my/partner')).body.pct, 20);
  assert.equal((await adm.put('/api/admin/partner/plans', { plans: [{ key: 'abo1', name: 'Basis', price: '29,90', active: true }] })).status, 200);
  const info = (await client().get('/api/partner/info')).body;
  assert.equal(info.plans[0].name, 'Basis'); assert.equal(info.plans[0].price_cents, 2990); assert.ok(info.plans[0].features.length);
  // Dienstleister haben ebenfalls einen Werbe-Link
  const b = await provider();
  assert.equal((await b.get('/api/my/partner')).status, 200);
});

test('Abo-Modell: Provision aus, drei Abos, Abo-Anfrage durch Dienstleister', async () => {
  db.prepare("UPDATE settings SET value = '0' WHERE key = 'commission_enabled'").run();
  try {
    assert.equal((await client().get('/api/meta')).body.commissionEnabled, false);
    const kunde = await register('kunde'); const b = await provider();
    const pv = (await b.post('/api/offers/preview', { price: '119,00' })).body.calc;
    assert.equal(pv.commissionCents, 0); assert.equal(pv.grossCents, 11900);
    const rid = (await kunde.post('/api/requests', REQ)).body.id;
    const off = (await b.post(`/api/requests/${rid}/offers`, OFFER)).body;
    const oid = (await kunde.post(`/api/offers/${off.id}/accept`, { accept_terms: true, acknowledge_intermediary: true })).body.order_id;
    assert.equal((await b.get('/api/orders/' + oid)).body.commission, undefined);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM commissions WHERE order_id = ?').get(oid).n, 0);
    await b.post(`/api/orders/${oid}/report-done`, { payment_received: true, amount: '119' });
    await kunde.post(`/api/orders/${oid}/customer-confirm`, { work_done: true, amount: '119' });
    assert.equal((await b.get('/api/orders/' + oid)).body.order.status, 'bestaetigt');
    // drei Abos mit Leistungen
    const { plans } = (await client().get('/api/abos')).body;
    assert.deepEqual(plans.map((p) => p.name), ['Basis', 'Exklusiv', 'B2B']);
    assert.ok(plans.every((p) => p.features.length >= 3 && p.tagline));
    // Abo anfragen → Verwaltung sieht Anfrage → Starten erledigt sie
    assert.equal((await kunde.post('/api/my/abo-request', { plan_key: 'abo2' })).status, 403);
    assert.equal((await b.post('/api/my/abo-request', { plan_key: 'abo9' })).status, 400);
    assert.equal((await b.post('/api/my/abo-request', { plan_key: 'abo2' })).status, 409); // noch nicht buchbar
    db.prepare('UPDATE abo_plans SET active = 1 WHERE key = ?').run('abo2');
    assert.equal((await b.post('/api/my/abo-request', { plan_key: 'abo2' })).status, 200);
    assert.equal((await b.get('/api/my/abo')).body.request.name, 'Exklusiv');
    const adm = await admin();
    const me = (await b.get('/api/me')).body.user.id;
    assert.equal((await adm.get('/api/admin/partner')).body.users.find((u) => u.id === me).request.plan_key, 'abo2');
    await adm.post(`/api/admin/users/${me}/subscription`, { action: 'start', plan_key: 'abo2', paid: true });
    const mine = (await b.get('/api/my/abo')).body;
    assert.equal(mine.subscription.plan, 'Exklusiv'); assert.equal(mine.request, null);
    assert.equal((await b.post('/api/my/abo-request', { plan_key: 'abo2' })).status, 409);
    // Verwaltung pflegt Leistungen und Laufzeit
    assert.equal((await adm.put('/api/admin/partner/plans', { plans: [{ key: 'abo1', name: 'Basis', price: '39', active: true, tagline: 'Start', features: 'A\nB\n\nC', min_term_months: '6' }] })).status, 200);
    const p1 = (await client().get('/api/abos')).body.plans[0];
    assert.deepEqual(p1.features, ['A', 'B', 'C']); assert.equal(p1.min_term_months, 6); assert.equal(p1.price_cents, 3900);
    // Provision lässt sich wieder einschalten
    assert.equal((await adm.put('/api/admin/settings', { commission_percent: '15', agency_vat_bp: 1900, commission_enabled: true })).status, 200);
    assert.equal((await client().get('/api/meta')).body.commissionEnabled, true);
  } finally { db.prepare("UPDATE settings SET value = '1' WHERE key = 'commission_enabled'").run(); }
});

test('Eigene Leistungen: Kategorien anlegen (sofort für alle), Beschreibung, „ab“-Preis, Reihenfolge, Verwaltung blendet aus', async () => {
  const p = await provider();
  // Kategorie anlegen → sofort in meta
  const a = await p.post('/api/services/custom', { label: 'ozonbehandlung', area: 'pflege' });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.label, 'Ozonbehandlung');
  assert.equal(a.body.existed, false);
  const meta = (await client().get('/api/meta')).body;
  assert.equal(meta.services[a.body.key], 'Ozonbehandlung');
  // gleiche Bezeichnung (anders geschrieben) → keine Doppelung; Standard-Bezeichnung → Standard-Schlüssel
  const p2 = await provider();
  assert.equal((await p2.post('/api/services/custom', { label: ' OZON-Behandlung ', area: 'pflege' })).body.key, a.body.key);
  assert.equal((await p2.post('/api/services/custom', { label: 'Innenreinigung', area: 'pflege' })).body.key, 'innen');
  assert.equal((await p2.post('/api/services/custom', { label: 'https://spam.de', area: 'pflege' })).status, 400);
  // Kunde kann nur angemeldete Betriebe anlegen lassen
  const k = await register('kunde');
  assert.equal((await k.post('/api/services/custom', { label: 'Test', area: 'pflege' })).status, 403);

  // Leistungen gestalten: Reihenfolge, Beschreibung, Preis
  const lackX = (await p.post('/api/services/custom', { label: 'Felgenreparatur', area: 'lack' })).body.key;
  let r = await p.put('/api/my/services', { items: [{ key: a.body.key, desc: 'Gegen Rauch- und Tiergeruch', price: '49,90' }, { key: 'innen', desc: '', price: '' }, { key: 'lack' }, { key: lackX, price: '120' }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const mine = (await p.get('/api/my/services')).body;
  assert.deepEqual(mine.services, [a.body.key, 'innen', 'lack', lackX]);
  assert.deepEqual(mine.details[a.body.key], { desc: 'Gegen Rauch- und Tiergeruch', price_cents: 4990 });
  assert.equal(mine.details.innen, undefined);
  assert.equal((await p.put('/api/my/services', { items: [{ key: 'gibtsnicht' }] })).status, 400);
  assert.equal((await p.put('/api/my/services', { items: [{ key: 'innen', price: '-5' }] })).status, 400);
  // Stammdaten speichern ohne services lässt die Leistungen unverändert
  const comp = (await p.get('/api/my/company')).body.company;
  r = await p.put('/api/my/company', { name: comp.name, contact_person: comp.contact_person, street: comp.street, plz: comp.plz, city: comp.city, email: comp.email, phone: comp.phone, mobile: comp.mobile, mobile_radius_km: String(comp.mobile_radius_km ?? 30), workshop: comp.workshop, vat_mode: comp.vat_mode });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await p.get('/api/my/services')).body.services, [a.body.key, 'innen', 'lack', lackX]);
  // öffentliches Profil zeigt Beschreibung und Preis
  const pub = (await client().get('/api/companies/' + comp.id)).body.company;
  assert.equal(pub.service_details[a.body.key].price_cents, 4990);

  // Kunde fragt die eigene Kategorie an; Lack-Kategorie nur im Lack-Bereich, „lack“ bleibt Hauptleistung
  r = await k.post('/api/requests', { ...REQ, service: undefined, services: ['innen', a.body.key] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await k.post('/api/requests', { ...REQ, service: undefined, services: [lackX] })).status, 400);
  r = await k.post('/api/requests', { ...PAINT, service: undefined, services: [lackX] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const pr = (await k.get('/api/requests/' + r.body.id)).body.request;
  assert.deepEqual(pr.services, ['lack', lackX]);

  // Verwaltung blendet aus → nicht mehr wählbar, Bezeichnung bleibt lesbar, Betrieb behält sie
  const ad = await admin();
  const list = (await ad.get('/api/admin/custom-services')).body.services;
  assert.equal(list.find((x) => x.key === a.body.key).used_by, 1);
  assert.equal((await ad.post('/api/admin/custom-services/' + a.body.key, { hidden: true })).status, 200);
  const meta2 = (await client().get('/api/meta')).body;
  assert.equal(meta2.services[a.body.key], 'Ozonbehandlung');
  assert.equal(meta2.customServices.find((x) => x.key === a.body.key).hidden, true);
  assert.equal((await k.post('/api/requests', { ...REQ, service: undefined, services: [a.body.key] })).status, 400);
  assert.equal((await p2.post('/api/services/custom', { label: 'Ozonbehandlung', area: 'pflege' })).status, 400);
  assert.equal((await p.put('/api/my/services', { items: [{ key: a.body.key }, { key: 'innen' }] })).status, 200);
  assert.equal((await p2.put('/api/my/services', { items: [{ key: a.body.key }] })).status, 400);
  // Umbenennen
  assert.equal((await ad.post('/api/admin/custom-services/' + lackX, { label: 'Felgen-Smart-Repair' })).status, 200);
  assert.equal((await client().get('/api/meta')).body.services[lackX], 'Felgen-Smart-Repair');
  assert.equal((await ad.post('/api/admin/custom-services/' + lackX, { label: 'Politur und Lackaufbereitung' })).status, 409);
});

test('Benachrichtigungen: neues Angebot, Annahme, Absage, Nachricht, Termin – nur für die Betroffenen', async () => {
  const kunde = await register('kunde');
  const gewinner = await provider();
  const verlierer = await provider();
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const o1 = (await gewinner.post(`/api/requests/${rid}/offers`, OFFER)).body.id;
  await verlierer.post(`/api/requests/${rid}/offers`, { ...OFFER, price: '99' });

  let n = (await kunde.get('/api/notifications')).body;
  assert.equal(n.unread, 2);
  assert.equal(n.items[0].kind, 'neues_angebot');
  assert.equal(n.items[0].link, '#/anfrage/' + rid);
  assert.ok(n.items[0].body.includes('116,67 €'));

  const acc = await kunde.post(`/api/offers/${o1}/accept`, { accept_terms: true, acknowledge_intermediary: true });
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  const oid = acc.body.order_id;
  const g = (await gewinner.get('/api/notifications')).body;
  assert.equal(g.items.filter((x) => x.kind !== 'neue_anfrage').length, 1);
  assert.equal(g.items[0].kind, 'angebot_angenommen');
  assert.equal(g.items[0].link, '#/auftrag/' + oid);
  assert.equal((await verlierer.get('/api/notifications')).body.items[0].kind, 'angebot_abgelehnt');

  // Nachrichten: pro Auftrag nur eine ungelesene Meldung
  await gewinner.post(`/api/orders/${oid}/messages`, { body: 'Hallo, passt Samstag?' });
  await gewinner.post(`/api/orders/${oid}/messages`, { body: 'Oder lieber Montag?' });
  n = (await kunde.get('/api/notifications')).body;
  const msgs = n.items.filter((x) => x.kind === 'nachricht');
  assert.equal(msgs.length, 1);
  assert.ok(msgs[0].body.includes('Montag'));
  // Termin
  assert.equal((await gewinner.put(`/api/orders/${oid}/schedule`, { start: '2027-01-09T09:00', end: '2027-01-09T12:00' })).status, 200);
  assert.equal((await kunde.get('/api/notifications')).body.items[0].kind, 'termin');

  // gelesen markieren: einzeln und alle; fremde IDs bleiben unberührt
  const c1 = (await kunde.get('/api/notifications/count')).body;
  assert.ok(c1.unread >= 3 && c1.last > 0);
  await verlierer.post('/api/notifications/read', { id: n.items[0].id }); // fremde Benachrichtigung
  assert.equal((await kunde.get('/api/notifications/count')).body.unread, c1.unread);
  await kunde.post('/api/notifications/read', { id: n.items[0].id });
  assert.equal((await kunde.get('/api/notifications/count')).body.unread, c1.unread - 1);
  await kunde.post('/api/notifications/read', { id: 'all' });
  assert.equal((await kunde.get('/api/notifications/count')).body.unread, 0);
  assert.equal((await client().get('/api/notifications')).status, 401);
});

test('Mitarbeiter: anlegen, Autos zuteilen, Kunde sieht Vornamen und bewertet den Mitarbeiter', async () => {
  const kunde = await register('kunde');
  const betrieb = await provider();
  const fremd = await provider();
  // anlegen
  assert.equal((await betrieb.post('/api/my/employees', { name: 'K' })).status, 400);
  const kevin = (await betrieb.post('/api/my/employees', { name: 'Kevin Schmidt', role_title: 'Aufbereiter', phone: '0151 222' })).body.id;
  const lena = (await betrieb.post('/api/my/employees', { name: 'Lena Wolf' })).body.id;
  assert.equal((await kunde.post('/api/my/employees', { name: 'Hacker' })).status, 403);

  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const off = (await betrieb.post(`/api/requests/${rid}/offers`, OFFER)).body.id;
  const oid = (await kunde.post(`/api/offers/${off}/accept`, { accept_terms: true, acknowledge_intermediary: true })).body.order_id;

  let team = (await betrieb.get('/api/my/employees')).body;
  assert.equal(team.employees.length, 2);
  assert.equal(team.unassigned.length, 1);
  assert.equal(team.unassigned[0].vehicle, 'VW Touran');

  // fremder Betrieb darf weder zuteilen noch fremde Mitarbeiter nutzen
  assert.equal((await fremd.put(`/api/orders/${oid}/employee`, { employee_id: kevin })).status, 404);
  const fremdEmp = (await fremd.post('/api/my/employees', { name: 'Fremder Mann' })).body.id;
  assert.equal((await betrieb.put(`/api/orders/${oid}/employee`, { employee_id: fremdEmp })).status, 404);
  assert.equal((await betrieb.put(`/api/orders/${oid}/employee`, { employee_id: kevin })).status, 200);
  team = (await betrieb.get('/api/my/employees')).body;
  assert.equal(team.unassigned.length, 0);
  assert.equal(team.employees.find((e) => e.id === kevin).orders[0].id, oid);

  // Kunde sieht nur den Vornamen, keine Telefonnummer; Benachrichtigung
  const view = (await kunde.get('/api/orders/' + oid)).body;
  assert.deepEqual(view.employee, { name: 'Kevin', role_title: 'Aufbereiter', color: view.employee.color, photo: null });
  assert.match(view.employee.color, /^#[0-9A-F]{6}$/i);
  assert.ok(!JSON.stringify(view).includes('0151 222'));
  assert.equal((await kunde.get('/api/notifications')).body.items[0].kind, 'mitarbeiter');
  // umteilen
  assert.equal((await betrieb.put(`/api/orders/${oid}/employee`, { employee_id: lena })).status, 200);
  assert.equal((await betrieb.put(`/api/orders/${oid}/employee`, { employee_id: kevin })).status, 200);

  // abschließen und bewerten
  await betrieb.post(`/api/orders/${oid}/report-done`, { payment_received: true, amount: '140,24' });
  await kunde.post(`/api/orders/${oid}/customer-confirm`, { work_done: true, amount: '140,24' });
  assert.equal((await kunde.post(`/api/orders/${oid}/review`, { stars: 4, employee_stars: 9 })).status, 400);
  assert.equal((await kunde.post(`/api/orders/${oid}/review`, { stars: 4, employee_stars: 5 })).status, 200);
  team = (await betrieb.get('/api/my/employees')).body;
  const k = team.employees.find((e) => e.id === kevin);
  assert.deepEqual(k.rating, { avg: 5, count: 1 });
  assert.equal(k.done, 1);
  assert.equal(k.orders.length, 0);
  // Tab „Bewertung“: Einzelbewertungen je Mitarbeiter, nur für den eigenen Betrieb
  const er = (await betrieb.get('/api/my/employee-reviews')).body.reviews;
  assert.equal(er.length, 1);
  assert.equal(er[0].employee_id, kevin);
  assert.equal(er[0].employee_stars, 5);
  assert.equal(er[0].vehicle, 'VW Touran');
  assert.ok(!JSON.stringify(er).includes('Geheimstraße'));
  assert.equal((await fremd.get('/api/my/employee-reviews')).body.reviews.length, 0);
  assert.equal((await kunde.get('/api/my/employee-reviews')).status, 403);

  // öffentliches Profil: Team erst nach Freigabe, nur Vorname, Rolle, Sterne – kein Telefon, kein Nachname
  const cid = (await betrieb.get('/api/my/company')).body.company.id;
  assert.equal(k.show_in_profile, false);
  assert.deepEqual((await client().get('/api/companies/' + cid)).body.company.team_public, []);
  assert.equal((await fremd.put('/api/my/employees/' + kevin, { show_in_profile: true })).status, 404);
  assert.equal((await betrieb.put('/api/my/employees/' + kevin, { show_in_profile: true })).status, 200);
  let pub = (await client().get('/api/companies/' + cid)).body.company.team_public;
  assert.equal(pub.length, 1);
  assert.equal(pub[0].name, 'Kevin');
  assert.equal(pub[0].role_title, 'Aufbereiter');
  assert.deepEqual(pub[0].rating, { avg: 5, count: 1 });
  assert.ok(!JSON.stringify(pub).includes('0151') && !JSON.stringify(pub).includes('Schmidt'));
  // Bearbeiten ohne das Feld lässt die Freigabe stehen; ausschalten nimmt ihn wieder raus
  assert.equal((await betrieb.put('/api/my/employees/' + kevin, { role_title: 'Teamleiter' })).status, 200);
  assert.equal((await client().get('/api/companies/' + cid)).body.company.team_public[0].role_title, 'Teamleiter');
  assert.equal((await betrieb.put('/api/my/employees/' + kevin, { show_in_profile: false })).status, 200);
  assert.deepEqual((await client().get('/api/companies/' + cid)).body.company.team_public, []);
  await betrieb.put('/api/my/employees/' + kevin, { show_in_profile: true });

  // entfernen: mit Verlauf nur deaktiviert, ohne Verlauf gelöscht
  assert.equal((await betrieb.del('/api/my/employees/' + kevin)).body.archived, true);
  assert.equal((await betrieb.del('/api/my/employees/' + lena)).body.archived, false);
  team = (await betrieb.get('/api/my/employees')).body;
  assert.equal(team.employees.length, 1);
  assert.equal(team.employees[0].active, false);
  // entfernte Mitarbeiter verschwinden aus dem öffentlichen Profil
  assert.deepEqual((await client().get('/api/companies/' + cid)).body.company.team_public, []);
});

test('Neue Anfrage: passende Dienstleister bekommen eine Benachrichtigung, unpassende nicht', async () => {
  const passt = await provider(); // bietet laut Testprofil die Leistungen aus REQ an
  const lack = await provider();
  await lack.put('/api/my/services', { items: [{ key: 'lack' }] });
  const kunde = await register('kunde');
  const { body: { id } } = await kunde.post('/api/requests', REQ);
  const n = (await passt.get('/api/notifications')).body.items.find((x) => x.kind === 'neue_anfrage' && x.link === '#/job/' + id);
  assert.ok(n, 'passender Betrieb wird benachrichtigt');
  assert.ok(!(await lack.get('/api/notifications')).body.items.some((x) => x.link === '#/job/' + id));
});

test('Umsatz Ist/Soll: erledigte zählen als Ist, geplante offene als Soll, stornierte gar nicht', async () => {
  const kunde = await register('kunde');
  const b = await provider();
  const mk = async (price, day) => {
    const { body: { id } } = await kunde.post('/api/requests', REQ);
    const off = (await b.post(`/api/requests/${id}/offers`, { ...OFFER, price })).body.id;
    const oid = (await kunde.post(`/api/offers/${off}/accept`, { accept_terms: true, acknowledge_intermediary: true })).body.order_id;
    if (day) assert.equal((await b.put(`/api/orders/${oid}/schedule`, { start: `${day}T09:00`, end: `${day}T12:00` })).status, 200);
    return oid;
  };
  const a = await mk('100', '2027-03-02'); // Woche 1, wird erledigt (weniger erhalten: 111,96 € gesamt = 95 € für den Betrieb)
  await mk('200', '2027-03-04');           // Woche 1, offen
  await mk('300', '2027-03-20');           // Woche 3, offen
  const s = await mk('400', '2027-03-03'); // storniert
  await mk('50');                          // ohne Termin
  await b.post(`/api/orders/${a}/report-done`, { payment_received: true, amount: '111,96' });
  await b.post(`/api/orders/${a}/provider-payment`, { amount: '111,96' });
  await b.post(`/api/orders/${s}/cancel`, { reason: 'abgesagt' });
  const r = (await b.get('/api/my/revenue?start=2027-03-01')).body;
  assert.equal(r.week.ist_cents, 9500);
  assert.equal(r.week.soll_cents, 29500);
  assert.equal(r.four_weeks.soll_cents, 59500);
  assert.deepEqual(r.unscheduled, { count: 1, cents: 5000 });
  assert.equal((await kunde.get('/api/my/revenue')).status, 403);
});

test('Wunsch-Mitarbeiter: Kunde wählt beim Beauftragen, wird direkt zugeteilt; Kalender liefert Mitarbeiter', async () => {
  const kunde = await register('kunde');
  const b = await provider();
  const andere = await provider();
  const kevin = (await b.post('/api/my/employees', { name: 'Kevin Schmidt', role_title: 'Aufbereiter', show_in_profile: true })).body.id;
  const fremd = (await andere.post('/api/my/employees', { name: 'Fremd Person' })).body.id;
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const off = (await b.post(`/api/requests/${rid}/offers`, OFFER)).body.id;
  const offers = (await kunde.get('/api/requests/' + rid)).body.offers;
  const team = offers.find((x) => x.id === off).company.team;
  assert.deepEqual(team.map((t) => t.name), ['Kevin']);
  assert.equal((await kunde.post(`/api/offers/${off}/accept`, { accept_terms: true, acknowledge_intermediary: true, wish_employee_id: fremd })).status, 400);
  const acc = await kunde.post(`/api/offers/${off}/accept`, { accept_terms: true, acknowledge_intermediary: true, wish_employee_id: kevin });
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  const ord = (await b.get('/api/orders/' + acc.body.order_id)).body;
  assert.equal(ord.employee.id, kevin);
  assert.equal(ord.wish_employee.name, 'Kevin Schmidt');
  assert.equal((await kunde.get('/api/orders/' + acc.body.order_id)).body.wish_employee.name, 'Kevin');
  await b.put(`/api/orders/${acc.body.order_id}/schedule`, { start: '2027-02-03T09:00', end: '2027-02-03T11:00' });
  assert.equal((await b.post('/api/my/calendar', { title: 'Urlaub Kevin', start: '2027-02-04T08:00', end: '2027-02-04T17:00', employee_id: kevin })).status, 200);
  assert.equal((await b.post('/api/my/calendar', { title: 'X', start: '2027-02-04T08:00', end: '2027-02-04T17:00', employee_id: fremd })).status, 404);
  const cal = (await b.get('/api/my/calendar?from=2027-02-01&to=2027-02-28')).body;
  assert.equal(cal.orders[0].employee_name, 'Kevin Schmidt');
  assert.equal(cal.entries[0].employee_name, 'Kevin Schmidt');
  assert.equal(cal.team.length, 1);
});

test('Team-Zugänge: Einladung per Link, Rollen-Rechte, Mitarbeiter sieht nur eigene Autos, Office-Übersicht', async () => {
  const chef = await provider();
  const kunde = await register('kunde');
  const kevin = (await chef.post('/api/my/employees', { name: 'Kevin Schmidt' })).body.id;
  // Einladungen
  const invB = await chef.post('/api/my/team/invites', { email: 'buero@team.test', name: 'Sandra', team_role: 'buero' });
  assert.equal(invB.status, 200, JSON.stringify(invB.body));
  assert.equal((await chef.post('/api/my/team/invites', { email: 'x@team.test', team_role: 'mitarbeiter' })).status, 400); // Mitarbeiter ohne Zuordnung
  const invM = (await chef.post('/api/my/team/invites', { email: 'kevin@team.test', team_role: 'mitarbeiter', employee_id: kevin })).body;
  const pub = (await client().get('/api/team-invite/' + invB.body.token)).body;
  assert.equal(pub.team_role, 'buero');
  const buero = client();
  assert.equal((await buero.post(`/api/team-invite/${invB.body.token}/accept`, { name: 'Sandra Büro', password: 'sicheres-passwort', accept_terms: true })).status, 200);
  assert.equal((await client().post(`/api/team-invite/${invB.body.token}/accept`, { name: 'X', password: 'sicheres-passwort', accept_terms: true })).status, 404); // nur einmal
  const ma = client();
  assert.equal((await ma.post(`/api/team-invite/${invM.token}/accept`, { name: 'Kevin S', password: 'sicheres-passwort', accept_terms: true })).status, 200);

  // Büro: sieht denselben Betrieb, darf Angebote abgeben, aber keine Stammdaten/Umsatz/Team
  const me = (await buero.get('/api/me')).body;
  assert.equal(me.user.team_role, 'buero');
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const off = await buero.post(`/api/requests/${rid}/offers`, OFFER);
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.equal((await buero.put('/api/my/company', { name: 'Hack' })).status, 403);
  assert.equal((await buero.get('/api/my/revenue')).status, 403);
  assert.equal((await buero.post('/api/my/team/invites', { email: 'y@team.test', team_role: 'buero' })).status, 403);
  // Kunde nimmt an → Büro bekommt Meldung mit
  const oid = (await kunde.post(`/api/offers/${off.body.id}/accept`, { accept_terms: true, acknowledge_intermediary: true })).body.order_id;
  assert.ok((await buero.get('/api/notifications')).body.items.some((n) => n.kind === 'angebot_angenommen'));

  // Mitarbeiter: sieht Auftrag erst nach Zuteilung, darf keine Aufträge suchen
  assert.equal((await ma.get('/api/orders/' + oid)).status, 404);
  assert.equal((await ma.get('/api/my/orders')).body.orders.length, 0);
  assert.equal((await ma.get('/api/jobs?stapel=1')).status, 403);
  assert.equal((await buero.put(`/api/orders/${oid}/employee`, { employee_id: kevin })).status, 200);
  assert.ok((await ma.get('/api/notifications')).body.items.some((n) => n.title.includes('zugeteilt')));
  assert.equal((await ma.get('/api/orders/' + oid)).status, 200);
  assert.equal((await ma.post(`/api/orders/${oid}/start`, {})).status, 200);
  assert.equal((await ma.get('/api/my/orders')).body.orders.length, 1);

  // Team-Liste mit Online-Status, Office-Übersicht
  const team = (await chef.get('/api/my/team')).body;
  assert.equal(team.members.length, 3);
  assert.ok(team.members.every((m) => m.online));
  const office = (await chef.get('/api/my/office')).body;
  assert.equal(office.money, true);
  assert.ok(office.activity.some((a) => a.name === 'Sandra Büro'));
  assert.equal((await buero.get('/api/my/office')).body.money, false);
  assert.equal((await buero.get('/api/my/office')).body.stats.revenue_30_cents, null);
  assert.equal((await ma.get('/api/my/office')).status, 403);

  // Zugang entfernen → abgemeldet
  const bueroId = team.members.find((m) => m.team_role === 'buero').id;
  assert.equal((await chef.del('/api/my/team/' + bueroId)).status, 200);
  assert.equal((await buero.get('/api/my/orders')).status, 401);
});

test('Abnahme: Mitarbeiter meldet zur Abnahme, Teamleiter gibt zur Nacharbeit oder nimmt ab; Büro-Export als CSV', async () => {
  const chef = await provider();
  const kunde = await register('kunde');
  const kevin = (await chef.post('/api/my/employees', { name: 'Kevin Schmidt', show_in_profile: true })).body.id;
  const join = async (email, team_role, extra = {}) => {
    const t = (await chef.post('/api/my/team/invites', { email, team_role, ...extra })).body.token;
    const c = client(); assert.equal((await c.post(`/api/team-invite/${t}/accept`, { name: email.split('@')[0], password: 'sicheres-passwort', accept_terms: true })).status, 200); return c;
  };
  const tl = await join('leiter@abn.test', 'teamleiter');
  const ma = await join('kevin@abn.test', 'mitarbeiter', { employee_id: kevin });
  const buero = await join('buero@abn.test', 'buero');
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const off = (await chef.post(`/api/requests/${rid}/offers`, OFFER)).body.id;
  const oid = (await kunde.post(`/api/offers/${off}/accept`, { accept_terms: true, acknowledge_intermediary: true, wish_employee_id: kevin })).body.order_id;

  // Mitarbeiter darf nicht selbst fertig melden, nur zur Abnahme
  assert.equal((await ma.post(`/api/orders/${oid}/report-done`, { payment_received: false })).status, 403);
  assert.equal((await ma.post(`/api/orders/${oid}/review-request`, { note: 'Sitze fertig' })).status, 200);
  assert.ok((await tl.get('/api/notifications')).body.items.some((n) => n.kind === 'abnahme'));
  { const x = await tl.get('/api/orders/' + oid); assert.equal(x.status, 200, x.text); assert.equal(x.body.abnahme.can_approve, true); }
  assert.equal((await buero.get('/api/orders/' + oid)).body.abnahme.can_approve, false);
  assert.equal((await buero.post(`/api/orders/${oid}/rework`, { reason: 'nochmal' })).status, 403);
  // Nacharbeit
  assert.equal((await tl.post(`/api/orders/${oid}/rework`, { reason: 'Kofferraum noch sandig' })).status, 200);
  assert.ok((await ma.get('/api/notifications')).body.items.some((n) => n.kind === 'nacharbeit'));
  assert.equal((await ma.get('/api/orders/' + oid)).body.abnahme.rework_note, 'Kofferraum noch sandig');
  // erneut melden, Teamleiter nimmt ab
  await ma.post(`/api/orders/${oid}/review-request`, { note: 'Kofferraum gesaugt' });
  assert.equal((await ma.get(`/api/orders/${oid}/export?type=auftrag`)).status, 403);
  assert.equal((await tl.get(`/api/orders/${oid}/export?type=auftrag`)).status, 409); // noch nicht fertig
  assert.equal((await tl.post(`/api/orders/${oid}/report-done`, { payment_received: true, amount: '140,24' })).status, 200);
  const view = (await chef.get('/api/orders/' + oid)).body;
  assert.equal(view.abnahme.approved_by, 'leiter');
  // Export
  const csvA = await chef.get(`/api/orders/${oid}/export?type=auftrag`);
  assert.equal(csvA.status, 200);
  assert.match(csvA.text, /Auftragsnummer;Datum Fertigstellung/);
  assert.match(csvA.text, /MHL-\d+;.*;100,00;19 %;19,00;119,00;21,24;140,24;140,24;Mobil beim Kunden;Kevin Schmidt;leiter/);
  const csvK = await chef.get(`/api/orders/${oid}/export?type=kunde`);
  assert.match(csvK.text, /Musterweg|Weg|Straße/);
  // Büro-Export ausschalten (nur Inhaber/Verwalter)
  assert.equal((await buero.put('/api/my/office-settings', { office_export: false })).status, 403);
  assert.equal((await chef.put('/api/my/office-settings', { office_export: false, office_email: 'buero@firma.test' })).status, 200);
  assert.equal((await chef.get(`/api/orders/${oid}/export?type=auftrag`)).status, 403);
  assert.deepEqual((await chef.get('/api/orders/' + oid)).body.office, { export: false, email: 'buero@firma.test', can_edit: true });
});

test('Mitarbeiterfoto: hochladen, Metadaten weg, nur Freigegebene öffentlich; Wunsch nur aus freigegebenem Team', async () => {
  const b = await provider();
  const fremd = await provider();
  const kunde = await register('kunde');
  const cid = (await b.get('/api/my/company')).body.company.id;
  const amir = (await b.post('/api/my/employees', { name: 'Amir Yilmaz', role_title: 'Innenraum' })).body.id;
  const ola = (await b.post('/api/my/employees', { name: 'Ola Nowak' })).body.id;
  const fd = () => { const f = new FormData(); f.append('photo', new Blob([pngWithText()], { type: 'image/png' }), 'amir.png'); return f; };
  assert.equal((await fremd.form(`/api/my/employees/${amir}/photo`, fd())).status, 404);
  const bad = new FormData(); bad.append('photo', new Blob([Buffer.from('kein bild')]), 'x.txt');
  assert.equal((await b.form(`/api/my/employees/${amir}/photo`, bad)).status, 400);
  const up = await b.form(`/api/my/employees/${amir}/photo`, fd());
  assert.equal(up.status, 200);
  const photo = up.body.photo;
  // nicht freigegeben: Foto weder öffentlich noch für fremde Betriebe, aber für den eigenen
  assert.equal((await client().get('/api/files/' + photo)).status, 404);
  assert.equal((await fremd.get('/api/files/' + photo)).status, 404);
  const own = await b.get('/api/files/' + photo);
  assert.equal(own.status, 200);
  assert.ok(!String(own.text ?? '').includes('50.1,8.9'), 'GPS-Text muss entfernt sein');
  // taucht nicht in der Portfolio-Dateiliste auf
  assert.ok(!(await b.get('/api/my/company')).body.files.some((f) => f.id === photo));
  // nicht freigegeben: nicht im Profil, nicht wählbar
  assert.deepEqual((await client().get('/api/companies/' + cid)).body.company.team, []);
  const { body: { id: rid } } = await kunde.post('/api/requests', REQ);
  const off = (await b.post(`/api/requests/${rid}/offers`, OFFER)).body.id;
  assert.equal((await kunde.post(`/api/offers/${off}/accept`, { accept_terms: true, acknowledge_intermediary: true, wish_employee_id: ola })).status, 400);
  // freigeben: Foto öffentlich, im Team mit Foto und Farbe
  await b.put('/api/my/employees/' + amir, { show_in_profile: true });
  assert.equal((await client().get('/api/files/' + photo)).status, 200);
  const team = (await client().get('/api/companies/' + cid)).body.company.team_public;
  assert.equal(team.length, 1);
  assert.equal(team[0].photo, photo);
  assert.equal(team[0].name, 'Amir');
  // Kunde wählt Amir, sieht ihn im Auftrag mit Foto – auch wenn er später ausgeblendet wird
  const oid = (await kunde.post(`/api/offers/${off}/accept`, { accept_terms: true, acknowledge_intermediary: true, wish_employee_id: amir })).body.order_id;
  assert.equal((await kunde.get('/api/orders/' + oid)).body.employee.photo, photo);
  await b.put('/api/my/employees/' + amir, { show_in_profile: false });
  assert.equal((await client().get('/api/files/' + photo)).status, 404);
  assert.equal((await kunde.get('/api/files/' + photo)).status, 200);
  // neues Foto ersetzt das alte, Entfernen löscht es
  const up2 = (await b.form(`/api/my/employees/${amir}/photo`, fd())).body.photo;
  assert.notEqual(up2, photo);
  assert.equal((await b.get('/api/files/' + photo)).status, 404);
  assert.equal((await b.del(`/api/my/employees/${amir}/photo`)).status, 200);
  assert.equal((await b.get('/api/files/' + up2)).status, 404);
  assert.equal((await b.get('/api/my/employees')).body.employees.find((e) => e.id === amir).photo, null);
});

test('Anschrift: beim Anfragen freiwillig, spätestens bei der Beauftragung Pflicht', async () => {
  const k = await register('kunde'), b = await provider();
  const { id } = (await k.post('/api/requests', { ...REQ, address_private: '', description: '' })).body;
  const of = (await b.post(`/api/requests/${id}/offers`, OFFER)).body.id;
  const ja = { accept_terms: true, acknowledge_intermediary: true };
  assert.equal((await k.post(`/api/offers/${of}/accept`, ja)).status, 400);
  const r = await k.post(`/api/offers/${of}/accept`, { ...ja, address_private: 'Spätweg 4' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(JSON.stringify((await b.get('/api/orders/' + r.body.order_id)).body).includes('Spätweg 4'));
});

test('Preisvergleich: Ortsname wird zur Postleitzahl, „ab“-Preise kommen in der Umkreissuche mit', async () => {
  db.prepare("INSERT OR REPLACE INTO postcodes VALUES ('63694','Limeshain',50.2700,8.9800),('61130','Nidderau',50.2380,8.8667),('61169','Friedberg (Hessen)',50.33,8.75),('86316','Friedberg',48.35,10.98),('60311','Frankfurt am Main',50.1109,8.6821),('60313','Frankfurt am Main',50.115,8.683)").run();
  const orte = async (n) => (await client().get('/api/orte?name=' + encodeURIComponent(n))).body.orte.map((o) => o.plz);
  assert.deepEqual(await orte('limeshain'), ['63694']);
  assert.deepEqual((await orte('Friedberg')).sort(), ['61169', '86316']); // gleichnamige Orte zur Auswahl
  assert.deepEqual(await orte('Frankfurt'), ['60311']); // große Stadt nur einmal
  assert.deepEqual(await orte('Gibtsnicht'), []);
  assert.equal((await client().get('/api/orte?name=x')).status, 400);
  const p = await provider('regel', { name: 'Preis Profi', plz: '61130', city: 'Nidderau', services: ['innen'], mobile: true, mobile_radius_km: 30, workshop: false });
  assert.equal((await p.put('/api/my/services', { items: [{ key: 'innen', desc: '', price: '89,50' }] })).status, 200);
  const c = (await client().get('/api/umkreis?plz=63694&bereich=mobil&radius=100')).body.companies.find((x) => x.name === 'Preis Profi');
  assert.equal(c.service_details.innen.price_cents, 8950);
});
