'use strict';
// Verbindung zu Stripe. Aktiv nur, wenn STRIPE_SECRET_KEY gesetzt ist. Schlüssel nie ins Repository schreiben.
// Den Webhook legt der Server beim Start selbst an und merkt sich das Prüfgeheimnis in der Datenbank.
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'payment_intent.succeeded', 'payment_intent.payment_failed', 'charge.refunded', 'refund.failed', 'charge.dispute.created', 'account.updated'];

function paymentsFromEnv(env = process.env, makeClient) {
  const key = (env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  if (!/^(sk|rk)_(test|live)_/.test(key)) { console.warn('Online-Zahlung ist aus. STRIPE_SECRET_KEY muss mit sk_test_ oder sk_live_ beginnen'); return null; }
  const baseUrl = (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) { console.warn('Online-Zahlung ist aus. Es fehlt: PUBLIC_URL'); return null; }
  const stripe = makeClient ? makeClient(key) : new (require('stripe'))(key, { maxNetworkRetries: 2, timeout: 20000 });
  return { stripe, baseUrl, mode: /_live_/.test(key) ? 'live' : 'test', webhookSecret: (env.STRIPE_WEBHOOK_SECRET || '').trim() || null };
}

/** Sorgt dafür, dass Stripe Zahlungen an diese Adresse meldet. Erst danach ist die Online-Zahlung an. */
async function ensureWebhook(payments, db) {
  if (payments.webhookSecret) return;
  const name = 'stripe_webhook_' + payments.mode, url = payments.baseUrl + '/api/stripe/webhook';
  let old = null; try { old = JSON.parse(db.setting(name) || 'null'); } catch { /* neu anlegen */ }
  if (old && old.url === url && old.secret) {
    const still = await payments.stripe.webhookEndpoints.retrieve(old.id).catch((e) => { if (e.statusCode === 404) return null; throw e; });
    if (still && still.status !== 'disabled') {
      if (EVENTS.some((e) => !(still.enabled_events || []).includes(e))) await payments.stripe.webhookEndpoints.update(old.id, { enabled_events: EVENTS });
      payments.webhookSecret = old.secret; return; }
  }
  const w = await payments.stripe.webhookEndpoints.create({ url, connect: true, enabled_events: EVENTS, description: 'MHL Agentur: Zahlungen' });
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(name, JSON.stringify({ id: w.id, url, secret: w.secret }));
  payments.webhookSecret = w.secret;
  if (old && old.id) await payments.stripe.webhookEndpoints.del(old.id).catch(() => {});
}

module.exports = { paymentsFromEnv, ensureWebhook, EVENTS };
