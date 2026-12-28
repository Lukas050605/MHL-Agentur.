'use strict';
// Online-Zahlung mit einem nachgebauten Stripe. Die Signaturprüfung ist die echte aus der Stripe-Bibliothek.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Stripe = require('stripe');
const { createApp } = require('../src/server');
const { paymentsFromEnv, ensureWebhook } = require('../src/stripe-client');
const { hashPassword } = require('../src/auth');

const real = new Stripe('sk_test_x'), SECRET = 'whsec_test';
const calls = [], sessions = {}, accounts = {};
let hooks = [], nr = 0;
const fake = {
  webhooks: real.webhooks,
  webhookEndpoints: { create: async (p) => { const w = { id: 'we_' + ++nr, secret: 'whsec_' + nr, status: 'enabled', ...p }; hooks.push(w); return w; }, retrieve: async (id) => { const w = hooks.find((x) => x.id === id); if (!w) throw Object.assign(new Error('weg'), { statusCode: 404 }); return w; }, del: async (id) => { hooks = hooks.filter((x) => x.id !== id); } },
  accounts: { retrieve: async (id) => accounts[id] },
  paymentIntents: { retrieve: async (id, p, o) => { assert.ok(o.stripeAccount); return { latest_charge: { balance_transaction: { currency: 'eur', net: 9901, available_on: 1799000000 } } }; } },
  balance: { retrieve: async () => ({ available: [{ currency: 'eur', amount: 0 }], pending: [{ currency: 'eur', amount: 9901 }] }) },
  payouts: { list: async () => ({ data: [{ currency: 'eur', amount: 5000, arrival_date: 1799000000, status: 'pending' }] }) },
  v2: { core: {
    accounts: { create: async (p) => { const a = { id: 'acct_' + ++nr, charges_enabled: false, details_submitted: false }; accounts[a.id] = a; calls.push(['account', p]); return a; } },
    accountLinks: { create: async (p) => { calls.push(['link', p]); return { url: 'https://connect.stripe.com/setup/x' }; } },
  } },
  checkout: { sessions: {
    create: async (p, o) => { const s = { id: 'cs_' + ++nr, status: 'open', payment_status: 'unpaid', currency: 'eur', url: 'https://checkout.stripe.com/c/' + nr, metadata: p.metadata, amount_total: p.line_items[0].price_data.unit_amount, payment_intent: null }; sessions[s.id] = s; calls.push(['session', p, o]); return s; },
    retrieve: async (id, p, o) => { assert.ok(o.stripeAccount); return sessions[id]; }, expire: async (id) => { sessions[id].status = 'expired'; return sessions[id]; } } },
};
let server, base, db, dir, admin;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-pay-'));
  const app = createApp({ dataDir: dir, authLimit: 1000, securePay: false, payments: { stripe: fake, baseUrl: 'https://mhl.test', mode: 'test', webhookSecret: SECRET } });
  db = app.locals.db;
  db.prepare("INSERT INTO users (email, pw_hash, name, role) VALUES ('admin@test.de', ?, 'Admin', 'admin')").run(hashPassword('admin-passwort-123'));
  await new Promise((r) => { server = app.listen(0, r); }); base = 'http://127.0.0.1:' + server.address().port;
  admin = client(); assert.equal((await admin('POST', '/api/auth/login', { email: 'admin@test.de', password: 'admin-passwort-123' })).status, 200);
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
function client() {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json', Cookie: cookie }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}
let u = 0;
const reg = async (role) => { const c = client(); const r = await c('POST', '/api/auth/register', { role, email: `p${++u}@test.de`, password: 'sicheres-passwort', name: 'Person ' + u, phone: '0170 1234567', accept_terms: true }); assert.equal(r.status, 200, JSON.stringify(r.body)); return c; };
const hook = async (type, object, { account, livemode = false, secret = SECRET } = {}) => {
  const payload = JSON.stringify({ id: 'evt_' + ++nr, object: 'event', type, livemode, account, data: { object } });
  return (await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'stripe-signature': real.webhooks.generateTestHeaderString({ payload, secret }) }, body: payload })).status;
};
async function setup({ connect = true, done = true } = {}) {
  const k = await reg('kunde'), b = await reg('betrieb');
  const ok = async (p) => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
  await ok(b('PUT', '/api/my/company', { name: 'Glanz GmbH', contact_person: 'Max', street: 'Weg 1', plz: '61130', city: 'Nidderau', email: 'info@glanz.test', phone: '06187 1111', services: ['innen_intensiv'], mobile: true, mobile_radius_km: 30, workshop: true, vat_mode: 'klein' }));
  let account = null;
  if (connect) { await ok(b('POST', '/api/my/zahlungen/verbinden')); account = db.prepare('SELECT stripe_account_id a FROM companies ORDER BY id DESC').get().a; accounts[account].charges_enabled = true; assert.equal(await hook('account.updated', accounts[account], { account }), 200); }
  const rq = await ok(k('POST', '/api/requests', { area: 'mobil', service: 'innen_intensiv', location_pref: 'mobil', customer_type: 'privat', vehicle_make: 'VW', vehicle_model: 'Touran', vehicle_type: 'van', plz: '61130', city: 'Nidderau', address_private: 'Geheimstraße 7', timeframe: 'zwei_wochen', recurrence: 'einmalig', description: 'Hundehaare im Kofferraum und Flecken.', budget_none: true, mobile_parking: 'ja', mobile_power: 'nein', mobile_water: 'unsicher' }));
  const rid = rq.id ?? rq.request_id;
  await ok(b('POST', `/api/requests/${rid}/offers`, { location: 'mobil', scope: 'Innenraum komplett saugen und Sitze shampoonieren.', appointment: 'Dienstag', duration: '4 Stunden', price: '100,00', travel_included: true }));
  const offer = db.prepare('SELECT id FROM offers WHERE request_id = ?').get(rid).id;
  const id = (await ok(k('POST', `/api/offers/${offer}/accept`, { accept_terms: true, acknowledge_intermediary: true }))).order_id;
  if (done) await ok(b('POST', `/api/orders/${id}/report-done`, {}));
  const order = () => db.prepare('SELECT * FROM orders WHERE id = ?').get(id), com = () => db.prepare('SELECT * FROM commissions WHERE order_id = ?').get(id);
  const pay = () => k('POST', `/api/orders/${id}/pay`, { work_done: true });
  const paid = () => Object.assign(sessions[order().stripe_session_id], { status: 'complete', payment_status: 'paid', payment_intent: 'pi_' + id });
  return { k, b, id, account, order, com, pay, paid };
}

test('Online bezahlen: Vermittlung geht automatisch an MHL, Auftrag ist fertig, doppelte Meldung schadet nicht', async () => {
  const s = await setup();
  assert.equal((await s.k('POST', `/api/orders/${s.id}/pay`, {})).status, 400); // ohne bestätigte Durchführung
  assert.equal((await s.b('POST', `/api/orders/${s.id}/pay`, { work_done: true })).status, 403);
  const fremd = await reg('kunde'); assert.equal((await fremd('POST', `/api/orders/${s.id}/pay`, { work_done: true })).status, 404);
  const r = await s.pay(); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.url, /^https:\/\/checkout\.stripe\.com/);
  const [, p, opt] = calls.filter((c) => c[0] === 'session').at(-1);
  assert.equal(p.line_items[0].price_data.unit_amount, 11600); assert.equal(p.payment_intent_data.application_fee_amount, 1500); assert.equal(opt.stripeAccount, s.account);
  assert.equal((await s.pay()).body.url, r.body.url); // zweiter Klick öffnet dieselbe Bezahlseite
  assert.equal((await s.k('POST', `/api/orders/${s.id}/pay/check`)).body.paid, false); assert.equal(s.order().status, 'fertig_gemeldet');
  const x = s.paid();
  assert.equal(await hook('checkout.session.completed', x, { account: s.account, secret: 'whsec_falsch' }), 400); assert.equal(s.order().paid_online_at, null);
  await hook('checkout.session.completed', x, { account: 'acct_fremd' }); assert.equal(s.order().paid_online_at, null);
  await hook('checkout.session.completed', x, { account: s.account, livemode: true }); assert.equal(s.order().paid_online_at, null);
  assert.equal(await hook('checkout.session.completed', x, { account: s.account }), 200); assert.equal(await hook('checkout.session.completed', x, { account: s.account }), 200);
  const o = s.order(), c = s.com();
  assert.equal(o.status, 'abgeschlossen'); assert.equal(o.provider_paid_cents, 11600); assert.equal(o.customer_paid_cents, 11600);
  assert.equal(c.status, 'bezahlt'); assert.match(c.invoice_number, /^TEST-/); assert.equal(db.setting('invoice_counter'), '0'); // Test verbraucht keine echte Rechnungsnummer
  assert.deepEqual({ ...db.prepare('SELECT COUNT(*) n, SUM(amount_cents) s FROM payments WHERE commission_id = ?').get(c.id) }, { n: 1, s: 1500 });
  assert.equal((await s.pay()).status, 409);
  const d = (await s.k('GET', `/api/orders/${s.id}`)).body; assert.equal(d.can_review, true); assert.equal(d.order.stripe_session_id, undefined);
  assert.ok(!JSON.stringify((await s.k('GET', `/api/companies/${o.company_id}`)).body).includes('acct_'));
  assert.equal(c.amount_cents, 1500); assert.equal(c.rate_bp, 1500); assert.equal(o.online_credit_cents, 100);
  const pay = (await s.b('GET', `/api/orders/${s.id}/auszahlung`)).body;
  assert.deepEqual([pay.gross_cents, pay.commission_cents, pay.stripe_fee_cents, pay.net_cents, pay.credit_cents], [11600, 1500, 199, 9901, 100]);
  assert.equal((await s.k('GET', `/api/orders/${s.id}/auszahlung`)).status, 403); assert.equal((await (await reg('betrieb'))('GET', `/api/orders/${s.id}/auszahlung`)).status, 404);
  const money = (await s.b('GET', '/api/my/zahlungen')).body.money; assert.equal(money.pending_cents, 9901); assert.equal(money.payouts.length, 1);
  // Rückerstattung durch den Betrieb: Vermittlung geht in Klärung
  await hook('charge.refunded', { payment_intent: o.stripe_payment_intent, amount_refunded: 11600 }, { account: s.account });
  assert.equal(s.order().refund_cents, 11600); assert.equal(s.com().status, 'klaerung');
});

test('Rückkehr ohne Webhook, Bankeinzug in Bearbeitung und abgelehnt', async () => {
  const s = await setup(); await s.pay();
  Object.assign(sessions[s.order().stripe_session_id], { status: 'complete' });
  assert.deepEqual((await s.k('POST', `/api/orders/${s.id}/pay/check`)).body, { paid: false, processing: true });
  assert.equal((await s.pay()).status, 409); // nicht doppelt bezahlen
  await hook('checkout.session.async_payment_failed', sessions[s.order().stripe_session_id], { account: s.account });
  assert.equal((await s.pay()).status, 200); s.paid();
  assert.equal((await s.k('POST', `/api/orders/${s.id}/pay/check`)).body.paid, true); assert.equal(s.order().status, 'abgeschlossen');
});

test('Bar bestätigt: Bezahlseite wird geschlossen; kommt trotzdem Geld, geht es in Klärung', async () => {
  const s = await setup(); await s.pay();
  assert.equal((await s.b('POST', `/api/orders/${s.id}/provider-payment`, { amount: '116,00' })).status, 200);
  await new Promise((r) => setTimeout(r, 20)); assert.equal(sessions[s.order().stripe_session_id].status, 'expired');
  assert.equal((await s.pay()).status, 409);
  await hook('checkout.session.completed', s.paid(), { account: s.account });
  assert.equal(s.order().status, 'klaerung'); assert.equal(s.com().status, 'klaerung');
});

test('Kein Bezahlknopf ohne Stripe-Konto, vor der Fertigmeldung oder ohne Schlüssel', async () => {
  const a = await setup({ connect: false }); assert.equal((await a.k('GET', `/api/orders/${a.id}`)).body.online_pay.available, false); assert.equal((await a.pay()).status, 409);
  const b = await setup({ done: false }); assert.equal((await b.pay()).status, 409);
  assert.equal((await b.b('GET', '/api/my/zahlungen')).body.state, 'aktiv');
  assert.equal(paymentsFromEnv({}), null); assert.equal(paymentsFromEnv({ STRIPE_SECRET_KEY: 'pk_live_x', PUBLIC_URL: 'https://x.de' }), null);
  assert.equal(paymentsFromEnv({ STRIPE_SECRET_KEY: 'sk_live_x', RENDER_EXTERNAL_URL: 'https://x.de/' }, () => fake).mode, 'live');
});

test('Webhook wird einmal angelegt und bei neuer Adresse ersetzt', async () => {
  const p = () => ({ stripe: fake, baseUrl: 'https://a.de', mode: 'test', webhookSecret: null });
  const a = p(); await ensureWebhook(a, db); const b = p(); await ensureWebhook(b, db);
  assert.equal(hooks.length, 1); assert.equal(a.webhookSecret, b.webhookSecret); assert.equal(hooks[0].connect, true);
  await ensureWebhook({ ...p(), baseUrl: 'https://b.de' }, db); assert.equal(hooks.length, 1); assert.match(hooks[0].url, /^https:\/\/b\.de/);
});

test('Lehnt Stripe ab, sieht man im Testmodus den Grund, aber nie den Schlüssel', async () => {
  const s = await setup({ connect: false, done: false }), create = fake.v2.core.accounts.create;
  fake.v2.core.accounts.create = async () => { throw new Stripe.errors.StripeInvalidRequestError({ message: 'Bitte Plattformprofil ausfüllen sk_test_geheim123' }); };
  try {
    const r = await s.b('POST', '/api/my/zahlungen/verbinden');
    assert.equal(r.status, 502); assert.match(r.body.error, /Plattformprofil/); assert.doesNotMatch(r.body.error, /geheim123/);
  } finally { fake.v2.core.accounts.create = create; }
});

test('Bar bezahlt bleibt die Vermittlung bei 16 %, alte 15-%-Datenbank wird einmal umgestellt', async () => {
  const s = await setup();
  await s.b('POST', `/api/orders/${s.id}/provider-payment`, { amount: '116,00' });
  assert.equal(s.com().amount_cents, 1600); assert.equal(s.com().rate_bp, 1600);
  const { openDb } = require('../src/db'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'mhl-satz-'));
  let x = openDb(d); x.prepare("UPDATE settings SET value = '1500' WHERE key = 'commission_bp'").run(); x.prepare("DELETE FROM settings WHERE key = 'satz_16'").run(); x.close();
  x = openDb(d); assert.equal(x.setting('commission_bp'), '1600');
  x.prepare("UPDATE settings SET value = '1500' WHERE key = 'commission_bp'").run(); x.close(); // später bewusst geändert: bleibt
  x = openDb(d); assert.equal(x.setting('commission_bp'), '1500'); x.close(); fs.rmSync(d, { recursive: true, force: true });
});
