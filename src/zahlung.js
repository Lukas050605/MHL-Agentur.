'use strict';
// Online-Zahlung über Stripe Connect.
// Der Kunde zahlt direkt an den Betrieb (dessen eigenes Stripe-Konto). Die Vermittlung zieht Stripe dabei
// automatisch ab und schreibt sie der MHL Agentur gut. MHL hat das Geld des Betriebs nie in der Hand.
// payments: { stripe, baseUrl, mode: 'test'|'live', webhookSecret } oder null. Ohne webhookSecret ist alles aus.

/** Meldungen von Stripe. Muss vor express.json() stehen, weil die Signatur über die unveränderten Daten geht. */
function mountWebhook(app, express, payments, handlers) {
  if (!payments) return;
  app.post('/api/stripe/webhook', express.raw({ type: () => true, limit: '1mb' }), (req, res) => {
    if (!payments.webhookSecret) return res.status(503).end();
    let ev;
    try { ev = payments.stripe.webhooks.constructEvent(req.body, req.get('stripe-signature') || '', payments.webhookSecret); } catch { return res.status(400).end(); }
    try { handlers.event(ev); res.json({ received: true }); } catch (e) { console.error('Stripe-Meldung nicht verarbeitet:', e); res.status(500).end(); } // Stripe versucht es erneut
  });
}

function mountPayments(app, payments, ctx) {
  const { db, need, HttpError, loadOrder, companyById, requireCompany, commissionOf, setOrderStatus, setCommission, markCleaned, notify, audit, sysMsg, orderLabel, companyUserId, formatCents, truthy } = ctx;
  const on = () => !!(payments && payments.webhookSecret);
  const ha = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res)).then((r) => res.json(r)).catch((e) => {
    if (e instanceof HttpError) return next(e);
    if (e && e.type && /^Stripe/.test(e.type)) { console.error('Stripe:', e.type, e.code || '', e.message); 
      // Im Testmodus den genauen Grund zeigen, damit die Einrichtung klappt. Bei echtem Geld bleibt er im Protokoll.
      const why = payments.mode === 'test' && e.message ? ` Stripe meldet: ${String(e.message).replace(/\b(sk|rk)_\w+/g, '…').slice(0, 500)}` : ' Bitte versuch es gleich noch einmal.';
      return next(new HttpError(502, 'Stripe ist gerade nicht erreichbar oder hat die Anfrage abgelehnt.' + why));
    }
    return next(e);
  });
  const orderById = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  const admins = () => db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
  const tellAdmins = (title, body, link) => { for (const a of admins()) notify(a.id, 'zahlung', title, body, link); };
  // Konto gilt nur in der Umgebung (Test oder echt), in der es angelegt wurde
  const accountOf = (c) => (on() && c.stripe_account_id && c.stripe_mode === payments.mode ? c.stripe_account_id : null);
  const companyReady = (c) => !!(accountOf(c) && c.stripe_ready);
  // Was MHL über 15 % hinaus nimmt (höchstens 1 %), bleibt bei Online-Zahlung beim Betrieb: Ausgleich für die Stripe-Gebühr.
  // Der Kunde zahlt immer denselben Preis, egal wie er bezahlt. Ein Aufschlag fürs Online-Zahlen wäre verboten (§ 270a BGB).
  const share = (o) => {
    const k = commissionOf(o.id); if (!k) return { rate: 0, amount: 0, vat: 0, credit: 0 };
    const bp = o.fixed_cents == null ? 0 : Math.min(100, Math.max(0, k.rate_bp - 1500));
    if (!bp || o.paid_online_at) return { rate: k.rate_bp, amount: k.amount_cents, vat: k.vat_cents, credit: 0 };
    const amount = Math.round(k.amount_cents * (k.rate_bp - bp) / k.rate_bp), vat = Math.round(amount * k.vat_bp / 10000);
    return { rate: k.rate_bp - bp, amount, vat, credit: k.amount_cents + k.vat_cents - amount - vat };
  };
  const feeOf = (o) => { const s = share(o); return s.amount + s.vat; };
  const payable = (o) => o.status === 'fertig_gemeldet' && o.provider_paid_cents == null && o.customer_paid_cents == null && !o.paid_online_at && !o.refund_cents && o.gross_cents >= 50;

  const busy = new Set();
  const once = async (key, fn) => {
    if (busy.has(key)) throw new HttpError(409, 'Einen Moment, das läuft gerade schon.');
    busy.add(key); try { return await fn(); } finally { busy.delete(key); }
  };

  // ---------- Zahlung ist da ----------
  function finalize(session, account) {
    if (!session || session.payment_status !== 'paid') return false;
    const id = Number(session.metadata && session.metadata.mhl_order);
    if (!id) return false;
    return db.tx(() => {
      const o = orderById(id);
      if (!o) return false;
      const c = companyById(o.company_id);
      if (!account || account !== accountOf(c)) { console.error('Stripe: Konto passt nicht zu Auftrag', id); return false; }
      if (o.paid_online_at) {
        if (o.stripe_payment_intent !== session.payment_intent) { tellAdmins('Doppelt online bezahlt', `Auftrag #${o.id} wurde ein zweites Mal bezahlt. Bitte eine Zahlung erstatten.`, '#/auftrag/' + o.id); audit(null, 'online_doppelt', 'order', o.id, session.id); }
        return true;
      }
      const amount = session.amount_total, k = commissionOf(o.id), cut = share(o), fee = cut.amount + cut.vat;
      const clean = o.status === 'fertig_gemeldet' && o.provider_paid_cents == null && o.customer_paid_cents == null && amount === o.gross_cents && session.currency === 'eur' && !o.refund_cents;
      db.prepare("UPDATE orders SET paid_online_at = datetime('now'), stripe_payment_intent = ?, provider_paid_cents = ?, provider_paid_at = datetime('now'), customer_paid_cents = ?, customer_confirmed_at = datetime('now') WHERE id = ?")
        .run(session.payment_intent || null, amount, amount, o.id);
      // Die Vermittlung hat Stripe schon an MHL überwiesen
      const recorder = admins()[0];
      if (k && cut.credit) {
        db.prepare('UPDATE commissions SET rate_bp = ?, amount_cents = ?, vat_cents = ? WHERE id = ?').run(cut.rate, cut.amount, cut.vat, k.id);
        db.prepare('UPDATE orders SET online_credit_cents = ? WHERE id = ?').run(cut.credit, o.id);
      }
      if (k && fee > 0 && recorder) db.prepare("INSERT INTO payments (commission_id, amount_cents, received_on, reference, recorded_by) VALUES (?,?,date('now'),?,?)").run(k.id, fee, `Stripe ${session.payment_intent || session.id}`, recorder.id);
      if (clean) {
        if (k) {
          let number = 'TEST-' + k.id;
          if (payments.mode === 'live') {
            const n = Number(db.setting('invoice_counter')) + 1;
            db.prepare("UPDATE settings SET value = ? WHERE key = 'invoice_counter'").run(String(n));
            number = `AMP-${new Date().getFullYear()}-${String(n).padStart(5, '0')}`;
          }
          db.prepare("UPDATE commissions SET status = 'bezahlt', invoice_number = COALESCE(invoice_number, ?), invoiced_at = COALESCE(invoiced_at, datetime('now')), note = ?, updated_at = datetime('now') WHERE id = ?")
            .run(number, payments.mode === 'live' ? 'Online über Stripe bezahlt' : 'TESTZAHLUNG über Stripe, kein echtes Geld', k.id);
        }
        setOrderStatus(o, 'abgeschlossen');
        markCleaned(o);
      } else {
        const why = `Online bezahlt (${formatCents(amount)}), obwohl der Auftrag schon anders bestätigt, storniert oder in Klärung war`;
        setOrderStatus(o, 'klaerung', { dispute_reason: [o.dispute_reason, why].filter(Boolean).join(' | ') });
        setCommission(o.id, 'klaerung', why);
        tellAdmins('Online-Zahlung prüfen', `Auftrag #${o.id}: ${why}.`, '#/auftrag/' + o.id);
      }
      sysMsg(o.id, `Der Kunde hat ${formatCents(amount)} online bezahlt.`);
      audit(null, 'online_bezahlt', 'order', o.id, `${formatCents(amount)} ${payments.mode}`);
      notify(companyUserId(o.company_id), 'online_bezahlt', 'Online bezahlt 💶', `Der Kunde hat „${orderLabel(o)}“ online bezahlt (${formatCents(amount)}). Die Vermittlung ist schon abgezogen. Das Geld zahlt dir Stripe auf dein Bankkonto aus.`, '#/auftrag/' + o.id);
      notify(o.customer_id, 'zahlung_bestaetigt', 'Zahlung angekommen', `Danke! Deine Zahlung für „${orderLabel(o)}“ ist da. Du kannst den Betrieb jetzt bewerten.`, '#/auftrag/' + o.id);
      return true;
    });
  }

  const event = (ev) => {
    const x = ev.data.object;
    if (ev.livemode !== (payments.mode === 'live')) return;
    if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') finalize(x, ev.account);
    else if (ev.type === 'checkout.session.async_payment_failed') {
      const o = orderById(Number(x.metadata && x.metadata.mhl_order));
      if (!o || o.stripe_session_id !== x.id || o.paid_online_at) return;
      db.prepare('UPDATE orders SET stripe_session_id = NULL WHERE id = ?').run(o.id);
      notify(o.customer_id, 'zahlung', 'Zahlung hat nicht geklappt', `Deine Bank hat die Zahlung für „${orderLabel(o)}“ abgelehnt. Bitte versuch es noch einmal.`, '#/auftrag/' + o.id);
    } else if (ev.type === 'account.updated') {
      db.prepare('UPDATE companies SET stripe_ready = ? WHERE stripe_account_id = ? AND stripe_mode = ?').run(x.charges_enabled ? 1 : 0, x.id, payments.mode);
    } else if (ev.type === 'charge.refunded' || ev.type === 'charge.dispute.created') {
      const o = x.payment_intent && db.prepare('SELECT o.* FROM orders o JOIN companies c ON c.id = o.company_id WHERE o.stripe_payment_intent = ? AND c.stripe_account_id = ?').get(x.payment_intent, ev.account || '');
      if (!o) return;
      if (ev.type === 'charge.refunded') {
        const refunded = Math.min(x.amount_refunded, o.gross_cents);
        if (refunded <= o.refund_cents) return; // schon erfasst
        const text = `Rückerstattung ${formatCents(refunded)} über Stripe. Anteilige Vermittlung zurückgeben und Gutschrift erstellen.`;
        db.tx(() => { db.prepare("UPDATE orders SET refund_cents = ?, updated_at = datetime('now') WHERE id = ?").run(refunded, o.id); setCommission(o.id, 'klaerung', text); });
        tellAdmins('Rückerstattung an Kunden', `Auftrag #${o.id}: ${text}`, '#/verwaltung?tab=provisionen');
      } else {
        setCommission(o.id, 'klaerung', 'Kunde hat die Zahlung bei seiner Bank angefochten');
        tellAdmins('Zahlung angefochten', `Auftrag #${o.id}: Der Kunde hat die Zahlung bei seiner Bank angefochten. Der Betrieb muss in seinem Stripe-Konto antworten.`, '#/auftrag/' + o.id);
        notify(companyUserId(o.company_id), 'zahlung', 'Zahlung angefochten', `Der Kunde hat die Zahlung für „${orderLabel(o)}“ bei seiner Bank angefochten. Bitte antworte in deinem Stripe-Konto.`, '#/auftrag/' + o.id);
      }
      audit(null, ev.type, 'order', o.id);
    }
  };

  // Offene Bezahlseite schließen, sobald anders bezahlt oder ein Problem gemeldet wurde
  const closeCheckout = (orderId) => {
    const o = orderById(orderId);
    if (!on() || !o || !o.stripe_session_id || o.paid_online_at) return;
    const account = accountOf(companyById(o.company_id));
    if (account) Promise.resolve().then(() => payments.stripe.checkout.sessions.expire(o.stripe_session_id, {}, { stripeAccount: account })).catch(() => { /* schon bezahlt oder abgelaufen, dann meldet sich Stripe */ });
  };

  // ---------- Kunde ----------
  app.post('/api/orders/:id/pay', need('kunde'), ha((req) => once('order' + Number(req.params.id), async () => {
    const { o } = loadOrder(req);
    if (!on()) throw new HttpError(409, 'Online-Zahlung ist gerade nicht verfügbar');
    if (!payable(o)) throw new HttpError(409, 'Dieser Auftrag kann gerade nicht online bezahlt werden');
    if (!truthy((req.body || {}).work_done)) throw new HttpError(400, 'Bitte bestätige die Durchführung oder melde ein Problem');
    const c = companyById(o.company_id), account = accountOf(c), opt = { stripeAccount: account };
    if (!companyReady(c)) throw new HttpError(409, 'Dieser Betrieb nimmt noch keine Online-Zahlungen an. Bitte bezahle direkt beim Betrieb.');
    if (o.stripe_session_id) {
      const old = await payments.stripe.checkout.sessions.retrieve(o.stripe_session_id, {}, opt).catch((e) => { if (e.statusCode === 404) return null; throw e; });
      if (old && old.status === 'open' && old.url) return { url: old.url };
      if (old && old.status === 'complete') {
        if (finalize(old, account)) return { paid: true };
        throw new HttpError(409, 'Deine Zahlung wird noch von der Bank bearbeitet. Du bekommst eine Meldung, sobald sie da ist.');
      }
    }
    const fee = feeOf(o), link = `${payments.baseUrl}/#/auftrag/${o.id}`;
    const meta = { mhl_order: String(o.id) };
    const s = await payments.stripe.checkout.sessions.create({
      mode: 'payment', locale: 'de', customer_email: req.user.email, client_reference_id: 'MHL-' + o.id, metadata: meta,
      line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: o.gross_cents, product_data: { name: orderLabel(o).slice(0, 200), description: `Auftrag MHL-${o.id} bei ${c.name}`.slice(0, 200) } } }],
      payment_intent_data: { ...(fee > 0 && fee < o.gross_cents ? { application_fee_amount: fee } : {}), description: `Auftrag MHL-${o.id}`, metadata: meta },
      success_url: link + '?bezahlt=1', cancel_url: link,
    }, opt);
    db.prepare('UPDATE orders SET stripe_session_id = ? WHERE id = ?').run(s.id, o.id);
    if (!payable(orderById(o.id))) { closeCheckout(o.id); throw new HttpError(409, 'Der Auftrag wurde gerade anders bestätigt. Bitte lade die Seite neu.'); }
    audit(req.user.id, 'online_zahlung_start', 'order', o.id);
    return { url: s.url };
  })));

  // Rückkehr von Stripe: Stand direkt nachfragen, falls die Meldung noch unterwegs ist
  app.post('/api/orders/:id/pay/check', need('kunde'), ha(async (req) => {
    const { o } = loadOrder(req);
    if (o.paid_online_at) return { paid: true };
    const account = on() && accountOf(companyById(o.company_id));
    if (!account || !o.stripe_session_id) return { paid: false };
    const s = await payments.stripe.checkout.sessions.retrieve(o.stripe_session_id, {}, { stripeAccount: account });
    return { paid: finalize(s, account), processing: s.status === 'complete' && s.payment_status !== 'paid' };
  }));

  // Betrieb: was von der Online-Zahlung wirklich ankommt
  app.get('/api/orders/:id/auszahlung', need('betrieb'), ha(async (req) => {
    let { o } = loadOrder(req);
    if (!['inhaber', 'verwalter', 'buero'].includes(req.user.team_role)) throw new HttpError(403, 'Das sehen nur Inhaber, Verwalter und Büro.');
    if (!o.paid_online_at) return { paid: false };
    const account = on() && accountOf(companyById(o.company_id));
    if (o.stripe_net_cents == null && account && o.stripe_payment_intent) {
      const pi = await payments.stripe.paymentIntents.retrieve(o.stripe_payment_intent, { expand: ['latest_charge.balance_transaction'] }, { stripeAccount: account });
      const bt = pi.latest_charge && pi.latest_charge.balance_transaction;
      if (bt && typeof bt === 'object' && bt.currency === 'eur') {
        db.prepare('UPDATE orders SET stripe_net_cents = ?, stripe_available_on = ? WHERE id = ?').run(bt.net, bt.available_on ? new Date(bt.available_on * 1000).toISOString().slice(0, 10) : null, o.id);
        o = orderById(o.id);
      }
    }
    const k = commissionOf(o.id), fee = k ? k.amount_cents + k.vat_cents : 0, net = o.stripe_net_cents;
    return { paid: true, gross_cents: o.gross_cents, commission_cents: fee, credit_cents: o.online_credit_cents, net_cents: net, stripe_fee_cents: net == null ? null : o.gross_cents - fee - net, available_on: o.stripe_available_on, refund_cents: o.refund_cents };
  }));

  // ---------- Betrieb: eigenes Stripe-Konto verbinden ----------
  const boss = (req) => { if (!['inhaber', 'verwalter'].includes(req.user.team_role)) throw new HttpError(403, 'Das dürfen nur Inhaber und Verwalter.'); return requireCompany(req); };
  // Guthaben und nächste Auszahlungen. Klappt die Abfrage nicht, bleibt die Seite trotzdem nutzbar.
  const moneyOf = async (a) => {
    try {
      const opt = { stripeAccount: a.id }, eur = (l) => (l || []).filter((x) => x.currency === 'eur').reduce((n, x) => n + x.amount, 0);
      const [b, p] = await Promise.all([payments.stripe.balance.retrieve({}, opt), payments.stripe.payouts.list({ limit: 5 }, opt)]);
      const sched = a.settings && a.settings.payouts && a.settings.payouts.schedule;
      return { available_cents: eur(b.available), pending_cents: eur(b.pending), manual: !!sched && sched.interval === 'manual',
        payouts: p.data.filter((x) => x.currency === 'eur').map((x) => ({ amount_cents: x.amount, arrival: new Date(x.arrival_date * 1000).toISOString().slice(0, 10), status: x.status })) };
    } catch (e) { console.error('Stripe: Guthaben nicht abrufbar:', e.message); return null; }
  };
  app.get('/api/my/zahlungen', need('betrieb'), ha(async (req) => {
    const c = boss(req), account = accountOf(c);
    if (!on()) return { enabled: false };
    if (!account) return { enabled: true, test: payments.mode === 'test', state: 'neu' };
    const a = await payments.stripe.accounts.retrieve(account);
    db.prepare('UPDATE companies SET stripe_ready = ? WHERE id = ?').run(a.charges_enabled ? 1 : 0, c.id);
    return { enabled: true, test: payments.mode === 'test', state: a.charges_enabled ? 'aktiv' : a.details_submitted ? 'pruefung' : 'unvollstaendig', payouts: !!a.payouts_enabled, money: a.charges_enabled ? await moneyOf(a) : null };
  }));
  app.post('/api/my/zahlungen/verbinden', need('betrieb'), ha((req) => once('company' + requireCompany(req).id, async () => {
    const c = boss(req);
    if (!on()) throw new HttpError(409, 'Online-Zahlung ist gerade nicht verfügbar');
    if (!c.name || !c.email) throw new HttpError(409, 'Bitte trag zuerst deine Stammdaten ein');
    let account = accountOf(c);
    if (!account) {
      // Eigenes, vollwertiges Stripe-Konto: Der Betrieb ist Verkäufer, trägt die Stripe-Gebühr und haftet selbst für Rückbuchungen
      // Accounts v2: Stripe lässt neue Plattformen Konten nur noch hierüber anlegen
      const a = await payments.stripe.v2.core.accounts.create({
        contact_email: c.email, display_name: c.name, dashboard: 'full', identity: { country: 'de' }, metadata: { mhl_company: String(c.id) },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
      });
      account = a.id;
      db.prepare('UPDATE companies SET stripe_account_id = ?, stripe_mode = ?, stripe_ready = 0 WHERE id = ?').run(account, payments.mode, c.id);
      audit(req.user.id, 'stripe_konto', 'company', c.id, payments.mode);
    }
    const back = payments.baseUrl + '/#/zahlungen';
    const l = await payments.stripe.v2.core.accountLinks.create({ account, use_case: { type: 'account_onboarding', account_onboarding: { refresh_url: back, return_url: back } } });
    return { url: l.url };
  })));

  return {
    event, closeCheckout,
    meta: () => ({ enabled: on(), test: on() && payments.mode === 'test' }),
    forOrder: (o) => ({ available: on() && payable(o) && companyReady(companyById(o.company_id)), started: !!o.stripe_session_id && !o.paid_online_at, test: on() && payments.mode === 'test', company_ready: companyReady(companyById(o.company_id)) }),
  };
}

module.exports = { mountWebhook, mountPayments };
