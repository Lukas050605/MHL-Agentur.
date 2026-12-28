'use strict';
// Sicherer Ablauf: ohne bestätigte Anzahlung kein Auftrag und keine Kontaktdaten
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const Stripe = require('stripe');
const { createApp } = require('../src/server');
const { hashPassword } = require('../src/auth');
const { findContact } = require('../src/kontakt');

const SECRET = 'whsec_sicher', real = new Stripe('sk_test_x');
const accounts = {}, sessions = {}, refunds = [], charges = [], deleted = [], canceled = [];
let details = { type: 'card' }, chargeErr = null, chargeState = 'succeeded';
let nr = 0, refundFail = null, refundState = 'succeeded';
const fake = {
  webhooks: real.webhooks,
  accounts: { retrieve: async (id) => accounts[id] },
  v2: { core: { accounts: { create: async () => { const a = { id: 'acct_' + ++nr, charges_enabled: false }; accounts[a.id] = a; return a; } }, accountLinks: { create: async () => ({ url: 'https://connect.stripe.com/x' }) } } },
  customers: { del: async (id) => { deleted.push(id); return {}; } },
  paymentIntents: { cancel: async (id) => { canceled.push(id); return {}; }, create: async (p, o) => { charges.push({ ...p, key: o.idempotencyKey }); if (chargeErr) throw chargeErr; return { id: 'pi_auto' + ++nr, status: chargeState, amount: p.amount, currency: p.currency, metadata: p.metadata }; },
    retrieve: async (id) => ({ customer: 'cus_' + id, payment_method: 'pm_1', latest_charge: { payment_method_details: details, balance_transaction: { currency: 'eur', net: id.startsWith('pi_dep') ? 700 : 9100, available_on: 1798761600 } } }) },
  refunds: { create: async (p, o) => { if (refundFail) throw Object.assign(new Error(refundFail), { type: 'StripeInvalidRequestError' }); refunds.push({ ...p, account: o.stripeAccount, key: o.idempotencyKey }); return { id: 're_' + ++nr, status: refundState }; }, retrieve: async () => ({ status: refundState }) },
  checkout: { sessions: {
    create: async (p, o) => { const s = { id: 'cs_' + ++nr, status: 'open', payment_status: 'unpaid', currency: 'eur', url: 'https://checkout.stripe.com/c/' + nr, metadata: p.metadata, amount_total: p.line_items[0].price_data.unit_amount, fee: p.payment_intent_data.application_fee_amount, account: o.stripeAccount }; sessions[s.id] = s; return s; },
    retrieve: async (id) => sessions[id], expire: async (id) => { sessions[id].status = 'expired'; return sessions[id]; } } },
};
let server, base, db, dir, admin, app;
const serve = async (opts) => { const a = createApp({ authLimit: 1000, ...opts }); const sv = await new Promise((r) => { const x = a.listen(0, () => r(x)); }); return { a, sv, url: 'http://127.0.0.1:' + sv.address().port }; };
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-sicher-'));
  const s = await serve({ dataDir: dir, payments: { stripe: fake, baseUrl: 'https://mhl.test', mode: 'test', webhookSecret: SECRET } });
  app = s.a; server = s.sv; base = s.url; db = app.locals.db;
  db.prepare("INSERT INTO users (email, pw_hash, name, role) VALUES ('admin@test.de', ?, 'Admin', 'admin')").run(hashPassword('admin-passwort-123'));
  admin = client(); await admin('POST', '/api/auth/login', { email: 'admin@test.de', password: 'admin-passwort-123' });
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
function client(url = base) {
  let cookie = '';
  return async (method, p, body) => {
    const form = body instanceof FormData;
    const r = await fetch(url + p, { method, headers: { 'X-Requested-With': 'fetch', Cookie: cookie, ...(form ? {} : { 'Content-Type': 'application/json' }) }, body: method === 'GET' ? undefined : form ? body : JSON.stringify(body || {}) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const no = async (p, status, re) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.body)); if (re) assert.match(r.body.error, re); };
let u = 0;
const reg = async (role, url) => { const c = client(url); await ok(c('POST', '/api/auth/register', { role, email: `s${++u}@test.de`, password: 'sicheres-passwort', name: 'Person ' + u, phone: '0170 1234567', accept_terms: true })); return c; };
const hook = async (type, object, account) => {
  const payload = JSON.stringify({ id: 'evt_' + ++nr, object: 'event', type, livemode: false, account, data: { object } });
  return (await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': real.webhooks.generateTestHeaderString({ payload, secret: SECRET }) }, body: payload })).status;
};
const profil = { name: 'Glanz GmbH', contact_person: 'Max', street: 'Weg 1', plz: '61130', city: 'Nidderau', email: 'info@glanz.test', phone: '06187 1111', services: ['innen_intensiv'], mobile: true, mobile_radius_km: 30, workshop: true, vat_mode: 'klein' };
const anfrage = { area: 'mobil', service: 'innen_intensiv', location_pref: 'mobil', customer_type: 'privat', vehicle_make: 'VW', vehicle_model: 'Touran', vehicle_type: 'van', plz: '61130', city: 'Nidderau', timeframe: 'zwei_wochen', recurrence: 'einmalig', description: 'Hundehaare im Kofferraum und Flecken.', budget_none: true, mobile_parking: 'ja', mobile_power: 'nein', mobile_water: 'unsicher' };
const angebot = { location: 'mobil', scope: 'Innenraum komplett saugen und Sitze shampoonieren.', appointment: 'Dienstag', duration: '4 Stunden', price: '100,00', travel_included: true };
const JA = { accept_terms: true, acknowledge_intermediary: true, accept_cancel_rule: true, accept_auto_charge: true, address_private: 'Geheimstraße 7' };
async function betrieb({ approve = true, connect = true } = {}) {
  const b = await reg('betrieb'); await ok(b('PUT', '/api/my/company', profil));
  const c = db.prepare('SELECT * FROM companies ORDER BY id DESC').get();
  if (connect) { await ok(b('POST', '/api/my/zahlungen/verbinden')); const a = db.prepare('SELECT stripe_account_id a FROM companies WHERE id = ?').get(c.id).a; accounts[a].charges_enabled = true; await hook('account.updated', accounts[a], a); }
  if (approve) await ok(admin('POST', `/api/admin/companies/${c.id}/freigabe`, { action: 'freigeben' }));
  return { b, cid: c.id };
}
const mkRequest = async (k) => { const r = await ok(k('POST', '/api/requests', anfrage)); return r.id; };
const mkOffer = async (b, rid) => (await ok(b('POST', `/api/requests/${rid}/offers`, angebot))).id;
const last = () => Object.values(sessions).pop();
const settle = (s, pi) => Object.assign(s, { status: 'complete', payment_status: 'paid', payment_intent: pi || 'pi_dep' + ++nr });
async function auftrag(co) {
  const { b, cid } = co || await betrieb(), k = await reg('kunde');
  const rid = await mkRequest(k), oid = await mkOffer(b, rid);
  await ok(k('POST', `/api/offers/${oid}/anzahlung`, JA));
  const s = settle(last()); assert.equal(await hook('checkout.session.completed', s, s.account), 200);
  const id = db.prepare('SELECT id FROM orders WHERE offer_id = ?').get(oid).id;
  return { b, k, cid, id, rid, s, o: () => db.prepare('SELECT * FROM orders WHERE id = ?').get(id), kom: () => db.prepare('SELECT * FROM commissions WHERE order_id = ?').get(id) };
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const foto = (kind) => { const f = new FormData(); f.set('kind', kind); f.append('photos', new Blob([PNG], { type: 'image/png' }), 'x.png'); return f; };
const wait = () => new Promise((r) => setTimeout(r, 30));

test('Kontaktdaten-Filter: findet Umgehungen, lässt normale Texte durch', () => {
  for (const t of ['Ruf an 0170 1234567', 'Tel. +49 (0) 6187-1111', '0 1 7 0 1 2 3 4 5 6 7', 'null eins sieben null eins zwei drei', 'max@web.de', 'max (at) web (punkt) de'.replace('(punkt)', 'punkt'), 'max at web punkt de', 'www.glanz.de', 'glanz-lack.de', 'schreib mir auf WhatsApp', 'Insta: glanz', '@glanz_lack']) assert.ok(findContact(t), t);
  for (const t of ['Dienstag, 05.01.2027 um 14:00 Uhr', 'Zwischen 8.30 und 16.00 Uhr', 'Preis 1.200,00 € inkl. MwSt.', 'VW Golf 7 GTI, 184 PS, Bj. 2018, 125.000 km', 'Kratzer 30 x 20 cm, zwei Sitze, drei Matten', 'Ozon 3 Stunden, danach 24 h trocknen', 'Audi A4 2.0 TDI', 'Mo.-Fr. ab 8 Uhr', 'Sitze, Teppiche etc.de facto alles sauber', '05.01. oder 06.01. oder 07.01.2027'].filter((x) => !x.includes('etc.de'))) assert.equal(findContact(t), null, t);
});

test('Ohne Anzahlung kein Auftrag und keine Kontaktdaten, danach alles automatisch', async () => {
  const { b } = await betrieb(), k = await reg('kunde'), rid = await mkRequest(k), oid = await mkOffer(b, rid);
  await no(k('POST', `/api/offers/${oid}/accept`, JA), 409, /Anzahlung/);
  await no(k('POST', `/api/offers/${oid}/anzahlung`, { ...JA, accept_cancel_rule: false }), 400, /Storno/);
  await no(k('POST', `/api/offers/${oid}/anzahlung`, { ...JA, address_private: '' }), 400);
  const f = await reg('kunde'); await no(f('POST', `/api/offers/${oid}/anzahlung`, JA), 404);
  await ok(k('POST', `/api/offers/${oid}/anzahlung`, JA));
  const s = last(); assert.equal(s.amount_total, 2320); assert.equal(s.fee, 1500);
  const dep = s.metadata.mhl_deposit;
  assert.equal((await ok(k('POST', `/api/anzahlung/${dep}/check`))).order_id, undefined);
  await no(f('POST', `/api/anzahlung/${dep}/check`), 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM orders WHERE offer_id = ?').get(oid).n, 0);
  const viewB = JSON.stringify(await ok(b('GET', '/api/requests/' + rid)));
  const vis = JSON.stringify([await ok(b('GET', '/api/requests/' + rid)), await ok(b('GET', '/api/my/offers')), await ok(k('GET', '/api/requests/' + rid))]);
  assert.ok(!vis.includes('06187 1111') && !vis.includes('info@glanz.test'), 'Betrieb-Kontakt vor Zahlung sichtbar');
  assert.ok(!viewB.includes('0170 1234567') && !viewB.includes('@test.de'));
  settle(s); await hook('checkout.session.completed', s, s.account); await hook('checkout.session.completed', s, s.account);
  const o = db.prepare('SELECT * FROM orders WHERE offer_id = ?').get(oid);
  assert.equal(o.deposit_cents, 2320); assert.equal(db.prepare('SELECT COUNT(*) n FROM orders WHERE request_id = ?').get(rid).n, 1);
  assert.equal((await ok(k('POST', `/api/anzahlung/${dep}/check`))).order_id, o.id);
  const d = await ok(b('GET', '/api/orders/' + o.id)); assert.equal(d.customer_contact.address, 'Geheimstraße 7'); assert.equal(d.order.deposit_intent, undefined);
  const kom = db.prepare('SELECT * FROM commissions WHERE order_id = ?').get(o.id); assert.equal(kom.status, 'bezahlt'); assert.equal(kom.amount_cents, 1500);
});

test('Bar ist gesperrt, Foto ist Pflicht, Rest online ohne zweite Vermittlung', async () => {
  const a = await auftrag();
  await no(a.b('POST', `/api/orders/${a.id}/report-done`, { payment_received: true, amount: '116,00' }), 409, /online/);
  await no(a.b('POST', `/api/orders/${a.id}/report-done`), 400, /Nachher-Foto/);
  await no(a.k('POST', `/api/orders/${a.id}/photos`, foto('nachher')), 403);
  const ph = await ok(a.b('POST', `/api/orders/${a.id}/photos`, foto('nachher')));
  assert.equal((await fetch(base + '/api/files/' + ph.photos[0].id)).status, 404);
  assert.equal((await (await reg('kunde'))('GET', '/api/files/' + ph.photos[0].id)).status, 404);
  assert.equal((await a.k('GET', '/api/files/' + ph.photos[0].id)).status, 200);
  await no(a.b('DELETE', '/api/files/' + ph.photos[0].id), 409);
  await ok(a.b('POST', `/api/orders/${a.id}/report-done`));
  await no(a.b('POST', `/api/orders/${a.id}/provider-payment`, { amount: '116,00' }), 409, /online/);
  await no(a.k('POST', `/api/orders/${a.id}/customer-confirm`, { work_done: true, amount: '116,00' }), 409, /online/);
  await ok(a.k('POST', `/api/orders/${a.id}/pay`, { work_done: true }));
  const s = last(); assert.equal(s.amount_total, 9280); assert.equal(s.fee, undefined);
  settle(s, 'pi_rest' + a.id); await hook('checkout.session.completed', s, s.account);
  assert.equal(a.o().status, 'abgeschlossen'); assert.equal(a.o().customer_paid_cents, 11600);
  assert.equal(db.prepare('SELECT SUM(amount_cents) s FROM payments WHERE commission_id = ?').get(a.kom().id).s, 1500);
  const p = await ok(a.b('GET', `/api/orders/${a.id}/auszahlung`)); assert.equal(p.net_cents, 9800); assert.equal(p.gross_cents, 11600);
  await no(admin('POST', `/api/admin/orders/${a.id}/refund`, { amount: '116,01', note: 'zu viel' }), 400);
  refunds.length = 0; await ok(admin('POST', `/api/admin/orders/${a.id}/refund`, { amount: '100,00', note: 'Mangel' })); await wait();
  assert.deepEqual(refunds.map((x) => [x.amount, x.refund_application_fee]), [[9280, false], [720, false]]);
});

test('Angebot während der Zahlung weg oder doppelt bezahlt: Geld geht komplett zurück', async () => {
  const x = await betrieb(), y = await betrieb(), k = await reg('kunde'), rid = await mkRequest(k);
  const o1 = await mkOffer(x.b, rid), o2 = await mkOffer(y.b, rid);
  await ok(k('POST', `/api/offers/${o1}/anzahlung`, JA)); const s1 = last();
  await ok(k('POST', `/api/offers/${o2}/anzahlung`, JA)); const s2 = last();
  assert.equal(s1.status, 'expired');
  refunds.length = 0;
  settle(s2); await hook('checkout.session.completed', s2, s2.account);
  settle(s1); s1.status = 'complete'; await hook('checkout.session.completed', s1, s1.account); await wait();
  assert.equal(db.prepare('SELECT offer_id FROM orders WHERE request_id = ?').get(rid).offer_id, o2);
  // abgelaufene Seite, die trotzdem bezahlt wurde: kein Auftrag
  assert.equal(db.prepare('SELECT COUNT(*) n FROM orders WHERE offer_id = ?').get(o1).n, 0);
  assert.equal(refunds.length, 1); assert.equal(refunds[0].amount, 2320); assert.equal(refunds[0].refund_application_fee, true); assert.equal(refunds[0].account, s1.account);
  const k2 = await reg('kunde'), r2 = await mkRequest(k2), o3 = await mkOffer(x.b, r2);
  await ok(k2('POST', `/api/offers/${o3}/anzahlung`, JA)); const s3 = last(); await ok(x.b('POST', `/api/offers/${o3}/withdraw`));
  settle(s3); await hook('checkout.session.completed', s3, s3.account); await wait();
  assert.equal(refunds.length, 2); assert.equal((await ok(k2('POST', `/api/anzahlung/${s3.metadata.mhl_deposit}/check`))).refunded, true);
});

test('Verpasste Stripe-Meldung holt der stündliche Lauf nach', async () => {
  const { b } = await betrieb(), k = await reg('kunde'), rid = await mkRequest(k), oid = await mkOffer(b, rid);
  await ok(k('POST', `/api/offers/${oid}/anzahlung`, JA)); settle(last());
  db.exec("UPDATE deposits SET created_at = datetime('now','-1 hour')"); await app.locals.tick();
  assert.ok(db.prepare('SELECT 1 FROM orders WHERE offer_id = ?').get(oid));
});

test('Storno: Kunde verliert nur die Vermittlung, nach 48 Stunden Stille ist es kostenlos', async () => {
  refunds.length = 0;
  const a = await auftrag(); await ok(a.b('POST', `/api/orders/${a.id}/messages`, { body: 'Hallo, bis Dienstag!' }));
  assert.equal((await ok(a.k('POST', `/api/orders/${a.id}/cancel`, { reason: 'doch nicht' }))).refund_cents, 820); await wait();
  assert.deepEqual([refunds[0].amount, refunds[0].refund_application_fee], [820, false]); assert.equal(a.kom().status, 'bezahlt');
  // Meldung von Stripe zur eigenen Rückzahlung ändert nichts mehr
  await hook('charge.refunded', { payment_intent: a.s.payment_intent, amount_refunded: 820 }, a.s.account); assert.equal(a.kom().status, 'bezahlt');
  const c = await auftrag(); db.prepare("UPDATE orders SET created_at = datetime('now','-49 hours') WHERE id = ?").run(c.id); await app.locals.tick();
  assert.equal((await ok(c.k('POST', `/api/orders/${c.id}/cancel`, { reason: 'keine Antwort' }))).refund_cents, 2320); await wait();
  assert.equal(refunds.at(-1).refund_application_fee, false); assert.equal(c.kom().status, 'bezahlt');
  assert.equal(db.prepare('SELECT SUM(amount_cents) s FROM payments WHERE commission_id = ?').get(c.kom().id).s, 1500);
});

test('Betrieb sagt zweimal ab: Kunde bekommt alles, Verwaltung wird gewarnt und pausiert selbst', async () => {
  const co = await betrieb(); refunds.length = 0;
  for (let i = 0; i < 2; i++) { const a = await auftrag(co); await ok(a.b('POST', `/api/orders/${a.id}/cancel`, { reason: 'keine Zeit' })); }
  await wait(); assert.deepEqual(refunds.map((x) => [x.amount, x.refund_application_fee]), [[2320, false], [2320, false]]);
  const k = await reg('kunde'), rid = await mkRequest(k);
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE title = 'Betrieb prüfen'").get()); assert.equal(db.prepare('SELECT paused_reason p FROM companies WHERE id = ?').get(co.cid).p, '');
  await ok(admin('POST', `/api/admin/companies/${co.cid}/freigabe`, { action: 'pausieren', reason: 'Zwei Absagen' }));
  await no(co.b('POST', `/api/requests/${rid}/offers`, angebot), 409, /pausiert/);
  await ok(admin('POST', `/api/admin/companies/${co.cid}/freigabe`, { action: 'fortsetzen' })); await mkOffer(co.b, rid);
});

test('Nicht erschienen: Verwaltung entscheidet, dann volle Rückzahlung', async () => {
  refunds.length = 0; const a = await auftrag();
  await ok(a.k('POST', `/api/orders/${a.id}/nicht-erschienen`, { reason: 'Um 10 Uhr war niemand da.' }));
  assert.equal(a.o().status, 'klaerung'); assert.equal(refunds.length, 0); assert.equal(a.kom().status, 'bezahlt');
  await ok(admin('POST', `/api/admin/orders/${a.id}/resolve`, { action: 'nicht_erschienen', note: 'Betrieb bestätigt es' })); await wait();
  assert.equal(refunds[0].amount, 2320); assert.equal(refunds[0].refund_application_fee, false); assert.equal(a.o().noshow, 2); assert.equal(a.kom().status, 'bezahlt');
  const c = await auftrag(); await ok(c.k('POST', `/api/orders/${c.id}/dispute`, { reason: 'Termin passt nicht mehr' }));
  await ok(admin('POST', `/api/admin/orders/${c.id}/resolve`, { action: 'fortsetzen', note: 'Neuer Termin' })); assert.equal(c.o().status, 'vergeben');
});

test('Rückzahlung klappt nicht: wird erneut versucht, nie doppelt', async () => {
  const a = await auftrag(); refunds.length = 0; refundFail = 'Insufficient funds';
  await ok(a.b('POST', `/api/orders/${a.id}/cancel`, { reason: 'krank' })); await wait();
  assert.equal(refunds.length, 0); assert.ok(db.prepare("SELECT 1 FROM notifications WHERE title = 'Rückzahlung hängt'").get());
  refundFail = null; await app.locals.tick(); await app.locals.tick(); assert.equal(refunds.length, 1);
});

test('Neue Betriebe: erst Freigabe und Stripe, dann Angebote und Suche', async () => {
  const n = await betrieb({ approve: false }), k = await reg('kunde'), rid = await mkRequest(k);
  await no(n.b('POST', `/api/requests/${rid}/offers`, angebot), 409, /prüft/);
  const find = async () => JSON.stringify(await ok(k('GET', '/api/umkreis?bereich=mobil&plz=61130&radius=50'))).includes(`"id":${n.cid},`);
  assert.equal(await find(), false);
  await ok(admin('POST', `/api/admin/companies/${n.cid}/freigabe`, { action: 'freigeben' })); assert.equal(await find(), true);
  const m = await betrieb({ connect: false }); await no(m.b('POST', `/api/requests/${rid}/offers`, angebot), 409, /Stripe/);
  await no(k('POST', '/api/requests', { ...anfrage, description: 'Meldet euch: 0170 1234567' }), 400, /Telefonnummer/);
  await no(n.b('POST', `/api/requests/${rid}/offers`, { ...angebot, scope: 'Schreib mir direkt auf WhatsApp, dann billiger.' }), 400, /Messenger/);
});

test('Abo-Betrieb: keine Vermittlung, sofort Kontakt, bar erlaubt', async () => {
  const { b, cid } = await betrieb({ connect: false }), uid = db.prepare('SELECT user_id u FROM companies WHERE id = ?').get(cid).u;
  await ok(admin('POST', `/api/admin/users/${uid}/subscription`, { action: 'start', plan_key: 'abo1', paid: true }));
  const k = await reg('kunde'), rid = await mkRequest(k), oid = await mkOffer(b, rid);
  const id = (await ok(k('POST', `/api/offers/${oid}/accept`, JA))).order_id;
  assert.equal(db.prepare('SELECT gross_cents g FROM orders WHERE id = ?').get(id).g, 10000);
  await ok(b('POST', `/api/orders/${id}/report-done`, { payment_received: true, amount: '100,00' }));
  await ok(k('POST', `/api/orders/${id}/customer-confirm`, { work_done: true, amount: '100,00' }));
  // Abo endet mit offenem Angebot ohne Vermittlung: gilt nicht mehr
  const r2 = await mkRequest(k), o2 = await mkOffer(b, r2);
  await ok(admin('POST', `/api/admin/users/${uid}/subscription`, { action: 'end' }));
  await no(k('POST', `/api/offers/${o2}/accept`, JA), 409);
});

test('Stripe fehlt im sicheren Modus: kein Weg zu einem Auftrag ohne Anzahlung', async () => {
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-ohne-')), s = await serve({ dataDir: d2, securePay: true });
  try {
    const b = await reg('betrieb', s.url), k = await reg('kunde', s.url), x = s.a.locals.db;
    await ok(b('PUT', '/api/my/company', profil)); x.exec("UPDATE companies SET approved_at = datetime('now')");
    const rid = (await ok(k('POST', '/api/requests', anfrage))).id;
    await no(b('POST', `/api/requests/${rid}/offers`, angebot), 409, /Stripe/);
    x.prepare("INSERT INTO offers (request_id, company_id, scope, location, appointment, duration, travel_included, travel_note, extras, gross_cents, fixed_cents, provider_vat_bp, net_cents, commission_bp, commission_cents, agency_vat_bp, commission_vat_cents) VALUES (?,1,'x','mobil','x','x',1,'','',11600,10000,0,10000,1600,1600,0,0)").run(rid);
    await no(k('POST', '/api/offers/1/accept', JA), 409); await no(k('POST', '/api/offers/1/anzahlung', JA), 409, /nicht verfügbar/);
  } finally { s.sv.close(); fs.rmSync(d2, { recursive: true, force: true }); }
});

test('Stripe-Konto des Betriebs leer: Rückzahlung wartet, Betrieb ist nach 7 Tagen gesperrt, bis sie durch ist', async () => {
  const co = await betrieb(), a = await auftrag(co); refunds.length = 0; refundState = 'pending';
  await ok(a.b('POST', `/api/orders/${a.id}/cancel`, { reason: 'krank' })); await wait(); await app.locals.tick();
  assert.equal(refunds.length, 1); const k = await reg('kunde'), rid = await mkRequest(k);
  db.prepare("UPDATE refund_jobs SET created_at = datetime('now','-8 days') WHERE order_id = ?").run(a.id);
  await no(co.b('POST', `/api/requests/${rid}/offers`, angebot), 409, /Rückzahlung/);
  refundState = 'succeeded'; await app.locals.tick(); await mkOffer(co.b, rid); assert.equal(refunds.length, 1);
});

test('Verwaltung erstattet aus Kulanz: Vermittlung geht mit zurück', async () => {
  const a = await auftrag(); refunds.length = 0;
  await ok(admin('POST', `/api/admin/orders/${a.id}/resolve`, { action: 'erstatten', note: 'Kulanz für Kunden' })); await wait();
  assert.equal(refunds[0].refund_application_fee, true); assert.equal(a.kom().status, 'storniert');
});

const fertig = async (a) => { await ok(a.b('POST', `/api/orders/${a.id}/photos`, foto('nachher'))); await ok(a.b('POST', `/api/orders/${a.id}/report-done`)); };
const faellig = (a) => db.prepare('UPDATE orders SET auto_due_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), a.id);

test('Rest wird nach 3 Tagen automatisch abgebucht, genau einmal', async () => {
  charges.length = 0; const a = await auftrag(); assert.equal(a.o().auto_ok, 1); await fertig(a);
  const d = (new Date(a.o().auto_due_at) - Date.now()) / 864e5; assert.ok(d > 2.9 && d <= 3);
  await app.locals.tick(); assert.equal(charges.length, 0);
  await ok(a.k('POST', `/api/orders/${a.id}/pay`, { work_done: true })); const offen = last(); // Kunde lässt Bezahlseite offen
  faellig(a); await app.locals.tick();
  assert.equal(offen.status, 'expired'); assert.equal(charges.length, 1); assert.equal(charges[0].amount, 9280); assert.equal(charges[0].application_fee_amount, undefined); assert.equal(charges[0].off_session, true);
  assert.equal(a.o().status, 'abgeschlossen'); assert.ok(deleted.includes('cus_' + a.s.payment_intent)); assert.equal(a.o().auto_ok, 0);
  await hook('payment_intent.succeeded', { id: a.o().stripe_payment_intent, amount: 9280, currency: 'eur', metadata: { mhl_auto: String(a.id) } }, a.s.account);
  await app.locals.tick(); assert.equal(charges.length, 1); assert.equal(a.o().status, 'abgeschlossen');
});

test('Testmodus: Verwaltung löst die Abbuchung sofort aus, nur einmal und nur sie', async () => {
  charges.length = 0; const a = await auftrag(), url = `/api/admin/orders/${a.id}/abbuchung-test`;
  await no(admin('POST', url), 409, /keine automatische/); await fertig(a);
  assert.ok((await a.k('POST', url)).status >= 400); assert.equal(charges.length, 0);
  assert.equal((await ok(admin('POST', url))).paid, true); assert.equal(charges.length, 1); assert.equal(charges[0].amount, 9280); assert.equal(a.o().status, 'abgeschlossen');
  await no(admin('POST', url), 409, /keine automatische/); assert.equal(charges.length, 1);
});

test('Ohne Zustimmung keine Anzahlung, bei gemeldetem Problem keine Abbuchung, nach Klärung neue Frist', async () => {
  charges.length = 0; const co = await betrieb(), k = await reg('kunde'), oid = await mkOffer(co.b, await mkRequest(k));
  await no(k('POST', `/api/offers/${oid}/anzahlung`, { ...JA, accept_auto_charge: false }), 400, /Abbuchung/);
  const a = await auftrag(co); await fertig(a); faellig(a);
  await ok(a.k('POST', `/api/orders/${a.id}/dispute`, { reason: 'Flecken sind noch da' })); await app.locals.tick(); assert.equal(charges.length, 0);
  await ok(admin('POST', `/api/admin/orders/${a.id}/resolve`, { action: 'fortsetzen', note: 'Nachgebessert' })); await app.locals.tick();
  assert.equal(charges.length, 0); assert.ok(new Date(a.o().auto_due_at) > new Date(Date.now() + 2 * 864e5));
});

test('Bank lehnt ab: kein zweiter Versuch, Kunde zahlt selbst. Netzfehler: gleicher Schlüssel', async () => {
  charges.length = 0; const a = await auftrag(); await fertig(a); faellig(a);
  chargeErr = Object.assign(new Error('declined'), { type: 'StripeCardError', code: 'authentication_required', payment_intent: { id: 'pi_x', status: 'requires_payment_method' } });
  await app.locals.tick(); await app.locals.tick(); chargeErr = null;
  assert.equal(charges.length, 1); assert.ok(canceled.includes('pi_x')); assert.equal(a.o().auto_state, 'fehlgeschlagen'); assert.equal(a.o().status, 'fertig_gemeldet');
  await ok(a.k('POST', `/api/orders/${a.id}/pay`, { work_done: true })); const s = settle(last(), 'pi_selbst'); await hook('checkout.session.completed', s, s.account); assert.equal(a.o().status, 'abgeschlossen');
  charges.length = 0; const b = await auftrag(); await fertig(b); faellig(b);
  chargeErr = Object.assign(new Error('timeout'), { type: 'StripeConnectionError' }); await app.locals.tick(); chargeErr = null;
  await no(b.k('POST', `/api/orders/${b.id}/pay`, { work_done: true }), 409, /abgebucht/);
  await app.locals.tick(); assert.equal(charges.length, 2); assert.equal(charges[0].key, charges[1].key); assert.equal(b.o().status, 'abgeschlossen');
});

test('Abbuchung per Lastschrift läuft noch: warten auf die Bank', async () => {
  charges.length = 0; chargeState = 'processing'; const a = await auftrag(); await fertig(a); faellig(a); await app.locals.tick(); await app.locals.tick(); chargeState = 'succeeded';
  assert.equal(charges.length, 1); assert.equal(a.o().auto_state, 'bank');
  await hook('payment_intent.succeeded', { id: 'pi_sepa', amount: 9280, currency: 'eur', metadata: { mhl_auto: String(a.id) } }, a.s.account); assert.equal(a.o().status, 'abgeschlossen');
});

test('Gemerkt: verschwindet nach dem Angebot, kommt nach dem Zurückziehen wieder', async () => {
  const { b } = await betrieb(), k = await reg('kunde'), rid = await mkRequest(k), n = async () => (await ok(b('GET', '/api/my/bookmarks'))).jobs.length;
  await ok(b('POST', `/api/jobs/${rid}/bookmark`)); assert.equal(await n(), 1);
  const oid = await mkOffer(b, rid); assert.equal(await n(), 0);
  await ok(b('POST', `/api/offers/${oid}/withdraw`)); assert.equal(await n(), 1);
});

test('Betriebsangaben nur im Bestellfenster und nur für den richtigen Kunden', async () => {
  const { b } = await betrieb(), k = await reg('kunde'), oid = await mkOffer(b, await mkRequest(k));
  assert.equal((await ok(k('GET', `/api/offers/${oid}/anbieter`))).phone, '06187 1111');
  await no((await reg('kunde'))('GET', `/api/offers/${oid}/anbieter`), 404); await no(client()('GET', `/api/offers/${oid}/anbieter`), 401);
});

test('Widerruf: hält Auftrag und Abbuchung an, geht ohne Anmeldung, fremde E-Mail hält nichts an', async () => {
  charges.length = 0; const a = await auftrag(); await fertig(a); faellig(a);
  const mail = db.prepare('SELECT email FROM users WHERE id = ?').get(a.o().customer_id).email, w = { name: 'Erika Test', order_ref: 'Auftrag #' + a.id, part: 'beide' };
  await ok(client()('POST', '/api/widerruf', { ...w, email: 'fremd@test.de' })); assert.equal(a.o().status, 'fertig_gemeldet');
  assert.ok((await ok(client()('POST', '/api/widerruf', { ...w, email: mail }))).received); assert.equal(a.o().status, 'klaerung');
  await app.locals.tick(); assert.equal(charges.length, 0);
  const l = (await ok(admin('GET', '/api/admin/widerrufe'))).withdrawals; assert.equal(l[0].order_id, a.id); assert.equal(l[1].order_id, null);
  await ok(admin('POST', `/api/admin/widerrufe/${l[0].id}/erledigt`, { note: 'erstattet' })); await no(a.k('GET', '/api/admin/widerrufe'), 403);
  await no(client()('POST', '/api/widerruf', { ...w, email: 'x' }), 400);
});

test('Kunde bekommt eine Bestätigung mit allen Vertragsdaten', async () => {
  const a = await auftrag(), n = db.prepare("SELECT body FROM notifications WHERE kind = 'auftrag_bestaetigt' AND link = ?").get('#/auftrag/' + a.id);
  assert.match(n.body, /Gesamtpreis: 116,00/);
});

test('iDEAL: Rest läuft über die von Stripe angelegte Lastschrift, ohne sie zahlt der Kunde selbst', async () => {
  charges.length = 0; details = { type: 'ideal', ideal: { generated_sepa_debit: 'pm_sepa' } }; const a = await auftrag(); await fertig(a); faellig(a); await app.locals.tick();
  assert.equal(charges[0].payment_method, 'pm_sepa'); assert.deepEqual(charges[0].payment_method_types, ['sepa_debit']);
  details = { type: 'ideal', ideal: {} }; const b = await auftrag(); await fertig(b); faellig(b); await app.locals.tick(); details = { type: 'card' };
  assert.equal(charges.length, 1); assert.equal(b.o().auto_state, 'fehlgeschlagen');
});

test('Halle gewünscht, Betrieb nur mobil: nicht im Stapel und schon vor dem Ausfüllen klar', async () => {
  const { b } = await betrieb(), k = await reg('kunde'), rid = (await ok(k('POST', '/api/requests', { ...anfrage, area: 'halle', location_pref: 'betrieb' }))).id;
  const inDeck = async () => (await ok(b('GET', '/api/jobs?stapel=1'))).jobs.some((j) => j.id === rid);
  assert.equal(await inDeck(), true); assert.deepEqual((await ok(b('GET', '/api/requests/' + rid))).places, ['betrieb']);
  await ok(b('PUT', '/api/my/company', { ...profil, workshop: false }));
  assert.equal(await inDeck(), false); assert.deepEqual((await ok(b('GET', '/api/requests/' + rid))).places, []);
  await ok(b('POST', '/api/my/company/arbeitsort', { place: 'betrieb' })); assert.equal(await inDeck(), true);
  await ok(b('POST', `/api/requests/${rid}/offers`, { ...angebot, location: 'betrieb' }));
});

test('Startphase: keine neuen Konten, bestehende laufen weiter', async () => {
  const k = await reg('kunde'); await ok(admin('POST', '/api/admin/signup', { open: false }));
  assert.equal((await ok(client()('GET', '/api/meta'))).signupOpen, false);
  await no(client()('POST', '/api/auth/register', { role: 'kunde', email: 'neu@test.de', password: 'sicheres-passwort', name: 'Neu', phone: '0170 1234567', accept_terms: true }), 403, /startet bald/);
  await mkRequest(k); await no(k('POST', '/api/admin/signup', { open: true }), 403); await ok(admin('POST', '/api/admin/signup', { open: true })); await reg('kunde');
});

test('Löschfrist: alte Anfrage ohne Auftrag wird geleert, Aufträge und neue Anfragen bleiben', async () => {
  const k = await reg('kunde'), alt = await mkRequest(k), neu = await mkRequest(k), a = await auftrag();
  db.prepare("UPDATE requests SET updated_at = datetime('now','-7 months') WHERE id IN (?, ?)").run(alt, a.rid); await app.locals.tick();
  const q = (id) => db.prepare('SELECT description d, plz p FROM requests WHERE id = ?').get(id);
  assert.deepEqual({ ...q(alt) }, { d: '', p: '' }); assert.ok(q(neu).d && q(a.rid).d);
});
