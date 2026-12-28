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
  const { orderMail, canMail, safe, hasAbo, checkAccept, acceptOffer, reqTitle, db, need, HttpError, loadOrder, companyById, requireCompany, commissionOf, setOrderStatus, setCommission, markCleaned, notify, audit, sysMsg, orderLabel, companyUserId, formatCents, truthy } = ctx;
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

  // ---------- Sicherer Ablauf: erst Anzahlung, dann Auftrag und Kontaktdaten ----------
  // 20 % vom Gesamtpreis, mindestens aber die Vermittlung plus 50 Cent. Bliebe fast nichts übrig, wird alles sofort bezahlt.
  const needsDeposit = (c) => safe && !hasAbo(c);
  const depositFor = (o) => {
    const bp = o.fixed_cents == null ? 0 : Math.min(100, Math.max(0, o.commission_bp - 1500));
    const amount = o.commission_bp ? Math.round(o.commission_cents * (o.commission_bp - bp) / o.commission_bp) : 0;
    const fee = amount + Math.round(amount * o.agency_vat_bp / 10000);
    let cents = Math.min(o.gross_cents, Math.max(Math.round(o.gross_cents * 0.2), fee + 50));
    if (o.gross_cents - cents < 50) cents = o.gross_cents;
    return { cents, fee };
  };
  // Rest automatisch abbuchen: 3 Tage nach der Fertigmeldung, wenn der Kunde kein Problem meldet.
  // Bei echtem Geld nur, wenn E-Mails gehen. Sonst würde der Kunde die Ankündigung vielleicht nie sehen.
  const AUTO_DAYS = 3;
  const autoOn = () => on() && (payments.mode === 'test' || canMail);
  const scheduleAuto = (o) => {
    if (!o.auto_ok || !autoOn() || o.paid_online_at || restOf(o) <= 0) return null;
    const due = new Date(Date.now() + AUTO_DAYS * 864e5).toISOString();
    db.prepare("UPDATE orders SET auto_due_at = ?, auto_state = '', auto_started_at = NULL WHERE id = ?").run(due, o.id);
    return due;
  };
  const dayOf = (iso) => new Date(iso).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
  const autoBusy = (o) => ['laeuft', 'bank'].includes(o.auto_state);
  const restOf = (o) => o.gross_cents - o.deposit_cents;
  // Was passiert, wenn der Kunde absagt? Kostenlos nur, wenn der Betrieb 48 Stunden lang gar nicht reagiert hat.
  const cancelInfo = (o) => {
    if (!o.deposit_paid_at) return null;
    const k = commissionOf(o.id), fee = k ? k.amount_cents + k.vat_cents : 0;
    const free = !o.provider_reacted_at && Date.now() - new Date(o.created_at.replace(' ', 'T') + 'Z').getTime() > 48 * 3600e3;
    return { free, refund_cents: free ? o.deposit_cents : Math.max(0, o.deposit_cents - fee), keep_cents: free ? 0 : Math.min(fee, o.deposit_cents) };
  };
  // Rückzahlungen laufen über eine Liste: Klappt eine nicht, wird sie stündlich erneut versucht und die Verwaltung gewarnt.
  const queueRefund = ({ order, customerId, account, intent, cents, withFee }) => {
    if (cents <= 0) return null;
    if (order) db.prepare("UPDATE orders SET refund_cents = refund_cents + ?, updated_at = datetime('now') WHERE id = ?").run(cents, order.id);
    return Number(db.prepare('INSERT INTO refund_jobs (order_id, customer_id, account, payment_intent, amount_cents, with_fee) VALUES (?,?,?,?,?,?)').run(order ? order.id : null, customerId, account, intent, cents, withFee ? 1 : 0).lastInsertRowid);
  };
  const running = new Set();
  const runRefund = async (id) => {
    const j = db.prepare('SELECT * FROM refund_jobs WHERE id = ?').get(id);
    if (!j || ['fertig', 'wartet'].includes(j.status) || !on() || running.has(id)) return;
    running.add(id);
    try {
      const x = await payments.stripe.refunds.create({ payment_intent: j.payment_intent, amount: j.amount_cents, refund_application_fee: !!j.with_fee }, { stripeAccount: j.account, idempotencyKey: `mhl-erstattung-${payments.mode}-${j.id}-${j.key_nr}` });
      if (x.status === 'failed') throw Object.assign(new Error('Rückzahlung fehlgeschlagen'), { type: 'StripeInvalidRequestError' });
      // „pending“: Auf dem Stripe-Konto des Betriebs ist noch zu wenig frei. Stripe zahlt aus, sobald Geld da ist.
      db.prepare('UPDATE refund_jobs SET status = ?, refund_id = ?, error = NULL, tries = tries + 1 WHERE id = ?').run(x.status === 'pending' ? 'wartet' : 'fertig', x.id, id);
      audit(null, 'erstattet', 'order', j.order_id, formatCents(j.amount_cents));
    } catch (e) {
      // Nur bei einer eindeutigen Ablehnung einen neuen Schlüssel nehmen. Bei Netzfehlern bleibt er gleich, sonst ginge Geld doppelt zurück.
      const refused = e.type === 'StripeInvalidRequestError';
      if (e.code === 'charge_already_refunded') { db.prepare("UPDATE refund_jobs SET status = 'fertig', error = ? WHERE id = ?").run(e.code, id); return; }
      db.prepare("UPDATE refund_jobs SET status = 'fehler', tries = tries + 1, key_nr = key_nr + ?, error = ? WHERE id = ?").run(refused ? 1 : 0, String(e.message).slice(0, 300), id);
      console.error('Rückzahlung fehlgeschlagen:', id, e.message);
      if (j.tries === 0) tellAdmins('Rückzahlung hängt', `${j.order_id ? `Auftrag #${j.order_id}: ` : ''}${formatCents(j.amount_cents)} konnten noch nicht erstattet werden (${String(e.message).slice(0, 120)}). MHL versucht es stündlich weiter.`, j.order_id ? '#/auftrag/' + j.order_id : '');
    } finally { running.delete(id); }
  };
  const go = (id) => { if (id) runRefund(id).catch((e) => console.error(e)); };

  // Gleich nach der Annahme: Provision ist da, Rechnungsnummer vergeben
  const settleCommission = (o, k, cut, intent) => {
    const fee = cut.amount + cut.vat, recorder = admins()[0];
    if (cut.credit) {
      db.prepare('UPDATE commissions SET rate_bp = ?, amount_cents = ?, vat_cents = ? WHERE id = ?').run(cut.rate, cut.amount, cut.vat, k.id);
      db.prepare('UPDATE orders SET online_credit_cents = ? WHERE id = ?').run(cut.credit, o.id);
    }
    if (fee > 0 && recorder) db.prepare("INSERT INTO payments (commission_id, amount_cents, received_on, reference, recorded_by) VALUES (?,?,date('now'),?,?)").run(k.id, fee, `Stripe ${intent}`, recorder.id);
  };
  const closeCommission = (k) => {
    let number = 'TEST-' + k.id;
    if (payments.mode === 'live') {
      const n = Number(db.setting('invoice_counter')) + 1;
      db.prepare("UPDATE settings SET value = ? WHERE key = 'invoice_counter'").run(String(n));
      number = `AMP-${new Date().getFullYear()}-${String(n).padStart(5, '0')}`;
    }
    db.prepare("UPDATE commissions SET status = 'bezahlt', invoice_number = COALESCE(invoice_number, ?), invoiced_at = COALESCE(invoiced_at, datetime('now')), note = ?, updated_at = datetime('now') WHERE id = ?")
      .run(number, payments.mode === 'live' ? 'Online über Stripe bezahlt' : 'TESTZAHLUNG über Stripe, kein echtes Geld', k.id);
  };

  // Anzahlung bestätigt: Erst jetzt entsteht der Auftrag. Geht das nicht mehr (Angebot weg, schon vergeben), geht das Geld komplett zurück.
  const autoFailed = (o, why) => {
    if (db.prepare("UPDATE orders SET auto_state = 'fehlgeschlagen' WHERE id = ? AND auto_state <> 'fehlgeschlagen' AND paid_online_at IS NULL").run(o.id).changes === 0) return;
    audit(null, 'abbuchung_fehlgeschlagen', 'order', o.id, why);
    sysMsg(o.id, 'Der Rest konnte nicht automatisch abgebucht werden. Bitte im Auftrag online bezahlen.');
    notify(o.customer_id, 'rest_offen', 'Abbuchung hat nicht geklappt', `Der Rest von ${formatCents(restOf(o))} für „${orderLabel(o)}“ konnte nicht abgebucht werden. Bitte bezahl ihn jetzt selbst im Auftrag.`, '#/auftrag/' + o.id);
    notify(companyUserId(o.company_id), 'zahlung', 'Abbuchung hat nicht geklappt', `Die Bank hat den Rest für „${orderLabel(o)}“ abgelehnt. Der Kunde wurde gebeten, selbst zu bezahlen.`, '#/auftrag/' + o.id);
  };
  const autoDone = (pi, account) => finalize({ metadata: { mhl_order: pi.metadata.mhl_auto }, payment_status: 'paid', amount_total: pi.amount, currency: pi.currency, payment_intent: pi.id, id: pi.id, auto: true }, account);
  const autoCharge = (id) => once('order' + id, async () => {
    let o = orderById(id);
    const account = accountOf(companyById(o.company_id)), opt = { stripeAccount: account };
    if (!account || !autoOn()) return;
    // Hat der Kunde gerade selbst eine Bezahlseite offen? Dann erst schließen, damit nie doppelt bezahlt wird.
    if (o.stripe_session_id && o.auto_state !== 'laeuft') {
      const s = await payments.stripe.checkout.sessions.retrieve(o.stripe_session_id, {}, opt);
      if (s.status === 'complete') { finalize(s, account); return; }
      if (s.status === 'open') await payments.stripe.checkout.sessions.expire(o.stripe_session_id, {}, opt);
    }
    const dep = await payments.stripe.paymentIntents.retrieve(o.deposit_intent, { expand: ['latest_charge'] }, opt);
    // iDEAL und Bancontact gelten nur einmal. Stripe legt dabei eine SEPA-Lastschrift an, die wird für den Rest genommen.
    const det = (dep.latest_charge && dep.latest_charge.payment_method_details) || {}, sepa = [det.ideal, det.bancontact].map((x) => x && x.generated_sepa_debit).find(Boolean);
    const method = sepa ? (sepa.id || sepa) : ['ideal', 'bancontact'].includes(det.type) ? null : dep.payment_method;
    o = orderById(id); // Stand kann sich in der Zwischenzeit geändert haben, zum Beispiel durch „Problem melden“
    if (!payable(o) || !o.auto_due_at || new Date(o.auto_due_at) > new Date()) return;
    if (!dep.customer || !method) { autoFailed(o, 'Kein gespeichertes Zahlungsmittel'); return; }
    // Unklarer Stand nach einem Netzfehler: mit demselben Schlüssel wiederholen, aber nur solange Stripe ihn sicher kennt
    if (o.auto_state === 'laeuft' && Date.now() - new Date(o.auto_started_at).getTime() > 20 * 3600e3) {
      db.prepare("UPDATE orders SET auto_state = 'bank' WHERE id = ?").run(id);
      tellAdmins('Abbuchung prüfen', `Auftrag #${id}: Es ist unklar, ob Stripe den Rest abgebucht hat. Bitte im Stripe-Konto des Betriebs nachsehen.`, '#/auftrag/' + id);
      return;
    }
    if (o.auto_state !== 'laeuft') db.prepare("UPDATE orders SET auto_state = 'laeuft', auto_started_at = ? WHERE id = ?").run(new Date().toISOString(), id);
    const started = orderById(id).auto_started_at;
    try {
      const pi = await payments.stripe.paymentIntents.create({ amount: restOf(o), currency: 'eur', customer: dep.customer, payment_method: method, ...(sepa ? { payment_method_types: ['sepa_debit'] } : {}), off_session: true, confirm: true,
        description: `Restbetrag zu Auftrag MHL-${id}`, metadata: { mhl_auto: String(id) } }, { ...opt, idempotencyKey: `mhl-rest-${payments.mode}-${id}-${started}` });
      if (pi.status === 'succeeded') autoDone(pi, account);
      else if (pi.status === 'processing') db.prepare("UPDATE orders SET auto_state = 'bank' WHERE id = ? AND auto_state = 'laeuft'").run(id);
      else { await payments.stripe.paymentIntents.cancel(pi.id, {}, opt); autoFailed(o, pi.status); }
    } catch (e) {
      if (e.type === 'StripeCardError' || e.type === 'StripeInvalidRequestError') {
        const pi = e.payment_intent; // offene Zahlung schließen, damit sie später nicht doch noch durchgeht
        if (pi && pi.id && pi.status !== 'canceled') await payments.stripe.paymentIntents.cancel(pi.id, {}, opt).catch((x) => console.error('Abbuchung nicht geschlossen:', id, x.message));
        autoFailed(o, String(e.code || e.message).slice(0, 200));
      } else throw e;
    }
  });
  function finalizeDeposit(session, account) {
    if (!session || session.payment_status !== 'paid') return null;
    const id = Number(session.metadata && session.metadata.mhl_deposit);
    const p = id && db.prepare('SELECT * FROM deposits WHERE id = ?').get(id);
    if (!p) return null;
    if (['auftrag', 'erstattet'].includes(p.status)) return p.order_id ? { order_id: p.order_id } : { refunded: true };
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(p.offer_id);
    if (!offer || !account || account !== accountOf(companyById(offer.company_id))) { console.error('Stripe: Konto passt nicht zur Anzahlung', id); return null; }
    let problem = session.amount_total !== p.amount_cents || session.currency !== 'eur' ? 'Der bezahlte Betrag passt nicht' : null;
    if (!problem) {
      try {
        const orderId = db.tx(() => {
          const oid = acceptOffer(p.offer_id, p.customer_id, JSON.parse(p.data));
          db.prepare("UPDATE orders SET deposit_cents = ?, deposit_paid_at = datetime('now'), deposit_intent = ?, auto_ok = ? WHERE id = ?").run(p.amount_cents, session.payment_intent || null, JSON.parse(p.data).auto ? 1 : 0, oid);
          const o = orderById(oid), k = commissionOf(oid);
          if (k) { settleCommission(o, k, share(o), session.payment_intent || session.id); closeCommission(commissionOf(oid)); }
          db.prepare("UPDATE deposits SET status = 'auftrag', order_id = ? WHERE id = ?").run(oid, id);
          sysMsg(oid, `Die Anzahlung von ${formatCents(p.amount_cents)} ist da. Die Kontaktdaten sind freigegeben.`);
          return oid;
        });
        orderMail(orderId);
        audit(p.customer_id, 'accept', 'order', orderId, `Anzahlung ${formatCents(p.amount_cents)} ${payments.mode}`);
        return { order_id: orderId };
      } catch (e) { if (!(e instanceof HttpError)) throw e; problem = e.message; }
    }
    const job = db.tx(() => {
      db.prepare("UPDATE deposits SET status = 'erstattet' WHERE id = ?").run(id);
      return queueRefund({ customerId: p.customer_id, account, intent: session.payment_intent, cents: session.amount_total, withFee: p.fee_cents > 0 });
    });
    notify(p.customer_id, 'zahlung', 'Anzahlung geht zurück', `Die Beauftragung hat nicht geklappt: ${problem}. Du bekommst deine Anzahlung vollständig zurück.`, '#/anfrage/' + offer.request_id);
    audit(p.customer_id, 'anzahlung_zurueck', 'offer', p.offer_id, problem);
    go(job);
    return { refunded: true };
  }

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
      const amount = session.amount_total, dep = o.deposit_cents, k = dep ? null : commissionOf(o.id); // mit Anzahlung ist die Vermittlung schon bezahlt
      const clean = o.status === 'fertig_gemeldet' && o.provider_paid_cents == null && o.customer_paid_cents == null && amount === restOf(o) && session.currency === 'eur' && !o.refund_cents;
      db.prepare("UPDATE orders SET paid_online_at = datetime('now'), stripe_payment_intent = ?, provider_paid_cents = ?, provider_paid_at = datetime('now'), customer_paid_cents = ?, customer_confirmed_at = datetime('now') WHERE id = ?")
        .run(session.payment_intent || null, dep + amount, dep + amount, o.id);
      // Die Vermittlung hat Stripe schon an MHL überwiesen
      if (k) settleCommission(o, k, share({ ...o, paid_online_at: null }), session.payment_intent || session.id);
      if (clean) {
        if (k) closeCommission(k);
        setOrderStatus(o, 'abgeschlossen');
        markCleaned(o);
      } else {
        const why = `Online bezahlt (${formatCents(amount)}), obwohl der Auftrag schon anders bestätigt, storniert oder in Klärung war`;
        setOrderStatus(o, 'klaerung', { dispute_reason: [o.dispute_reason, why].filter(Boolean).join(' | ') });
        setCommission(o.id, 'klaerung', why);
        tellAdmins('Online-Zahlung prüfen', `Auftrag #${o.id}: ${why}.`, '#/auftrag/' + o.id);
      }
      sysMsg(o.id, session.auto ? `Der Rest von ${formatCents(amount)} wurde automatisch abgebucht.` : `Der Kunde hat ${formatCents(amount)} online bezahlt.`);
      audit(null, 'online_bezahlt', 'order', o.id, `${formatCents(amount)} ${payments.mode}`);
      notify(companyUserId(o.company_id), 'online_bezahlt', 'Online bezahlt 💶', `${session.auto ? 'Der Rest wurde automatisch abgebucht:' : 'Der Kunde hat online bezahlt:'} „${orderLabel(o)}“ (${formatCents(amount)}). ${dep ? 'Die Vermittlung war schon in der Anzahlung enthalten.' : 'Die Vermittlung ist schon abgezogen.'} Das Geld zahlt dir Stripe auf dein Bankkonto aus.`, '#/auftrag/' + o.id);
      notify(o.customer_id, 'zahlung_bestaetigt', 'Zahlung angekommen', `${session.auto ? `Der Rest von ${formatCents(amount)} für „${orderLabel(o)}“ wurde wie vereinbart abgebucht.` : `Danke! Deine Zahlung für „${orderLabel(o)}“ ist da.`} Du kannst den Betrieb jetzt bewerten.`, '#/auftrag/' + o.id);
      return true;
    });
  }

  const event = (ev) => {
    const x = ev.data.object;
    if (ev.livemode !== (payments.mode === 'live')) return;
    if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') { if (x.metadata && x.metadata.mhl_deposit) finalizeDeposit(x, ev.account); else finalize(x, ev.account); }
    else if (ev.type === 'payment_intent.succeeded') { if (x.metadata && x.metadata.mhl_auto) autoDone(x, ev.account); }
    else if (ev.type === 'payment_intent.payment_failed') {
      const o = x.metadata && x.metadata.mhl_auto && orderById(Number(x.metadata.mhl_auto));
      if (o && ev.account === accountOf(companyById(o.company_id))) autoFailed(o, String((x.last_payment_error || {}).code || 'abgelehnt'));
    }
    else if (ev.type === 'refund.failed') {
      const j = db.prepare('SELECT * FROM refund_jobs WHERE refund_id = ?').get(x.id);
      if (!j) return;
      db.prepare("UPDATE refund_jobs SET status = 'fehler', key_nr = key_nr + 1, error = ? WHERE id = ?").run(String(x.failure_reason || 'abgelehnt'), j.id);
      tellAdmins('Rückzahlung fehlgeschlagen', `${j.order_id ? `Auftrag #${j.order_id}: ` : ''}${formatCents(j.amount_cents)} kamen nicht beim Kunden an. MHL versucht es erneut.`, j.order_id ? '#/auftrag/' + j.order_id : '');
    } else if (ev.type === 'checkout.session.async_payment_failed' && x.metadata && x.metadata.mhl_deposit) {
      const p = db.prepare("SELECT d.*, f.request_id FROM deposits d JOIN offers f ON f.id = d.offer_id WHERE d.id = ? AND d.status = 'offen'").get(Number(x.metadata.mhl_deposit));
      if (!p || p.session_id !== x.id) return;
      db.prepare("UPDATE deposits SET status = 'abgelehnt' WHERE id = ?").run(p.id);
      notify(p.customer_id, 'zahlung', 'Anzahlung hat nicht geklappt', 'Deine Bank hat die Zahlung abgelehnt. Das Angebot ist noch offen, bitte versuch es noch einmal.', '#/anfrage/' + p.request_id);
    } else if (ev.type === 'checkout.session.async_payment_failed') {
      const o = orderById(Number(x.metadata && x.metadata.mhl_order));
      if (!o || o.stripe_session_id !== x.id || o.paid_online_at) return;
      db.prepare('UPDATE orders SET stripe_session_id = NULL WHERE id = ?').run(o.id);
      notify(o.customer_id, 'zahlung', 'Zahlung hat nicht geklappt', `Deine Bank hat die Zahlung für „${orderLabel(o)}“ abgelehnt. Bitte versuch es noch einmal.`, '#/auftrag/' + o.id);
    } else if (ev.type === 'account.updated') {
      db.prepare('UPDATE companies SET stripe_ready = ? WHERE stripe_account_id = ? AND stripe_mode = ?').run(x.charges_enabled ? 1 : 0, x.id, payments.mode);
    } else if (ev.type === 'charge.refunded' || ev.type === 'charge.dispute.created') {
      const o = x.payment_intent && db.prepare('SELECT o.* FROM orders o JOIN companies c ON c.id = o.company_id WHERE ? IN (o.stripe_payment_intent, o.deposit_intent) AND c.stripe_account_id = ?').get(x.payment_intent, ev.account || '');
      if (!o) return;
      if (ev.type === 'charge.refunded') {
        // Eigene Rückzahlungen sind schon verbucht. Alles darüber hat der Betrieb selbst in Stripe erstattet.
        const own = db.prepare('SELECT COALESCE(SUM(amount_cents),0) s FROM refund_jobs WHERE payment_intent = ?').get(x.payment_intent).s;
        const other = db.prepare('SELECT COALESCE(SUM(amount_cents),0) s FROM refund_jobs WHERE order_id = ? AND payment_intent <> ?').get(o.id, x.payment_intent).s;
        if (own && x.amount_refunded <= own) return;
        const refunded = Math.min(x.amount_refunded + other, o.gross_cents);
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

  // ---------- Kunde: Angebot mit Anzahlung beauftragen ----------
  app.post('/api/offers/:id/anzahlung', need('kunde'), ha((req) => once('kunde' + req.user.id, async () => {
    if (!on()) throw new HttpError(409, 'Beauftragen geht gerade nicht, weil die Online-Zahlung nicht verfügbar ist. Bitte versuch es später noch einmal.');
    const b = req.body || {};
    const { o, r, data } = checkAccept(Number(req.params.id), req.user.id, b);
    const c = companyById(o.company_id), account = accountOf(c), opt = { stripeAccount: account };
    if (!needsDeposit(c)) throw new HttpError(409, 'Für diesen Betrieb ist keine Anzahlung nötig. Bitte lade die Seite neu.');
    if (!companyReady(c)) throw new HttpError(409, 'Dieser Betrieb kann gerade keine Zahlungen annehmen. Bitte wähl ein anderes Angebot oder versuch es später noch einmal.');
    if (!truthy(b.accept_cancel_rule)) throw new HttpError(400, 'Bitte bestätige die Storno-Regel');
    const auto = autoOn() && depositFor(o).cents < o.gross_cents;
    if (auto && !truthy(b.accept_auto_charge)) throw new HttpError(400, 'Bitte stimm der automatischen Abbuchung des Restbetrags zu');
    data.auto = auto;
    if (o.gross_cents < 100) throw new HttpError(409, 'Der Betrag ist für eine Online-Zahlung zu klein');
    const { cents, fee } = depositFor(o);
    // Ältere, noch offene Bezahlseiten zu dieser Anfrage schließen, damit nichts doppelt bezahlt wird
    for (const p of db.prepare("SELECT d.*, f.company_id FROM deposits d JOIN offers f ON f.id = d.offer_id WHERE f.request_id = ? AND d.status = 'offen' AND d.session_id IS NOT NULL").all(r.id)) {
      const acc = accountOf(companyById(p.company_id)); if (!acc) continue;
      const old = await payments.stripe.checkout.sessions.retrieve(p.session_id, {}, { stripeAccount: acc }).catch((e) => { if (e.statusCode === 404) return null; throw e; });
      if (old && old.status === 'complete') {
        const done = finalizeDeposit(old, acc);
        if (done && done.order_id) return { order_id: done.order_id };
        if (!done) throw new HttpError(409, 'Deine Anzahlung wird noch von der Bank bearbeitet. Du bekommst eine Meldung, sobald sie da ist.');
        continue;
      }
      if (old && old.status === 'open') await payments.stripe.checkout.sessions.expire(p.session_id, {}, { stripeAccount: acc });
      db.prepare("UPDATE deposits SET status = 'abgelaufen' WHERE id = ? AND status = 'offen'").run(p.id);
    }
    const id = Number(db.prepare('INSERT INTO deposits (offer_id, customer_id, amount_cents, fee_cents, data) VALUES (?,?,?,?,?)').run(o.id, req.user.id, cents, fee, JSON.stringify(data)).lastInsertRowid);
    const meta = { mhl_deposit: String(id) }, link = `${payments.baseUrl}/#/anfrage/${r.id}`, all = cents === o.gross_cents;
    const s = await payments.stripe.checkout.sessions.create({
      mode: 'payment', locale: 'de', customer_email: req.user.email, client_reference_id: 'MHL-A-' + id, metadata: meta, expires_at: Math.floor(Date.now() / 1000) + 45 * 60,
      line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: cents, product_data: { name: `${all ? '' : 'Anzahlung: '}${reqTitle(r)} · ${r.vehicle_make} ${r.vehicle_model}`.slice(0, 200), description: (all ? `Gesamtpreis ${formatCents(o.gross_cents)}, Betrieb: ${c.name}` : `Rest ${formatCents(o.gross_cents - cents)} erst nach der Arbeit. Betrieb: ${c.name}`).slice(0, 200) } } }],
      payment_intent_data: { ...(fee > 0 && fee < cents ? { application_fee_amount: fee } : {}), description: `Anzahlung MHL-A-${id}`, metadata: meta, ...(auto ? { setup_future_usage: 'off_session' } : {}) },
      ...(auto ? { customer_creation: 'always' } : {}),
      success_url: `${link}?anzahlung=${id}`, cancel_url: link,
    }, opt);
    db.prepare('UPDATE deposits SET session_id = ? WHERE id = ?').run(s.id, id);
    audit(req.user.id, 'anzahlung_start', 'offer', o.id, formatCents(cents));
    return { url: s.url };
  })));
  app.post('/api/anzahlung/:id/check', need('kunde'), ha(async (req) => {
    const p = db.prepare('SELECT d.*, f.company_id FROM deposits d JOIN offers f ON f.id = d.offer_id WHERE d.id = ? AND d.customer_id = ?').get(Number(req.params.id), req.user.id);
    if (!p) throw new HttpError(404, 'Nicht gefunden');
    if (p.order_id) return { order_id: p.order_id };
    if (p.status === 'erstattet') return { refunded: true };
    const account = on() && accountOf(companyById(p.company_id));
    if (!account || !p.session_id) return {};
    const s = await payments.stripe.checkout.sessions.retrieve(p.session_id, {}, { stripeAccount: account });
    return finalizeDeposit(s, account) || { processing: s.status === 'complete' };
  }));

  // ---------- Kunde: Rest nach der Arbeit ----------
  app.post('/api/orders/:id/pay', need('kunde'), ha((req) => once('order' + Number(req.params.id), async () => {
    const { o } = loadOrder(req);
    if (!on()) throw new HttpError(409, 'Online-Zahlung ist gerade nicht verfügbar');
    if (!payable(o)) throw new HttpError(409, 'Dieser Auftrag kann gerade nicht online bezahlt werden');
    if (autoBusy(o)) throw new HttpError(409, 'Der Rest wird gerade automatisch abgebucht. Bitte nicht noch einmal bezahlen.');
    if (!truthy((req.body || {}).work_done)) throw new HttpError(400, 'Bitte bestätige die Durchführung oder melde ein Problem');
    // Alles schon mit der Anzahlung bezahlt: Die Bestätigung reicht
    if (o.deposit_cents && restOf(o) === 0) {
      db.tx(() => {
        db.prepare("UPDATE orders SET provider_paid_cents = gross_cents, provider_paid_at = datetime('now'), customer_paid_cents = gross_cents, customer_confirmed_at = datetime('now'), paid_online_at = datetime('now'), stripe_payment_intent = deposit_intent WHERE id = ?").run(o.id);
        setOrderStatus(o, 'abgeschlossen'); markCleaned(o); sysMsg(o.id, 'Der Kunde hat die Durchführung bestätigt.');
      });
      notify(companyUserId(o.company_id), 'online_bezahlt', 'Kunde hat bestätigt', `„${orderLabel(o)}“ ist abgeschlossen und komplett bezahlt.`, '#/auftrag/' + o.id);
      return { paid: true };
    }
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
    const fee = o.deposit_cents ? 0 : feeOf(o), due = restOf(o), link = `${payments.baseUrl}/#/auftrag/${o.id}`;
    const meta = { mhl_order: String(o.id) };
    const s = await payments.stripe.checkout.sessions.create({
      mode: 'payment', locale: 'de', customer_email: req.user.email, client_reference_id: 'MHL-' + o.id, metadata: meta,
      line_items: [{ quantity: 1, price_data: { currency: 'eur', unit_amount: due, product_data: { name: orderLabel(o).slice(0, 200), description: `${o.deposit_cents ? 'Restbetrag zu ' : ''}Auftrag MHL-${o.id} bei ${c.name}`.slice(0, 200) } } }],
      payment_intent_data: { ...(fee > 0 && fee < due ? { application_fee_amount: fee } : {}), description: `Auftrag MHL-${o.id}`, metadata: meta },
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
    if (!o.paid_online_at && !o.deposit_paid_at) return { paid: false };
    const account = on() && accountOf(companyById(o.company_id));
    const netOf = async (intent) => {
      const pi = await payments.stripe.paymentIntents.retrieve(intent, { expand: ['latest_charge.balance_transaction'] }, { stripeAccount: account });
      const bt = pi.latest_charge && pi.latest_charge.balance_transaction;
      return bt && typeof bt === 'object' && bt.currency === 'eur' ? { net: bt.net, on: bt.available_on ? new Date(bt.available_on * 1000).toISOString().slice(0, 10) : null } : null;
    };
    const intents = [...new Set([o.deposit_paid_at && o.deposit_intent, o.paid_online_at && o.stripe_payment_intent].filter(Boolean))];
    let net = o.stripe_net_cents, day = o.stripe_available_on;
    if (net == null && account && intents.length) {
      const parts = await Promise.all(intents.map(netOf));
      if (parts.every(Boolean)) {
        net = parts.reduce((n, p) => n + p.net, 0); day = parts.map((p) => p.on).filter(Boolean).sort().pop() || null;
        if (o.paid_online_at) db.prepare('UPDATE orders SET stripe_net_cents = ?, stripe_available_on = ? WHERE id = ?').run(net, day, o.id); // erst merken, wenn alles bezahlt ist
      }
    }
    const k = commissionOf(o.id), fee = k ? k.amount_cents + k.vat_cents : 0, got = o.paid_online_at ? o.gross_cents : o.deposit_cents;
    return { paid: true, partial: !o.paid_online_at, open_cents: o.gross_cents - got, gross_cents: got, commission_cents: fee, credit_cents: o.online_credit_cents, net_cents: net, stripe_fee_cents: net == null ? null : got - fee - net, available_on: day, refund_cents: o.refund_cents };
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

  // ---------- Regelmäßig: hängende Rückzahlungen, offene Restzahlungen, stille Betriebe ----------
  const tick = async () => {
    if (!on()) return;
    for (const j of db.prepare("SELECT * FROM refund_jobs WHERE status = 'wartet' LIMIT 100").all()) {
      try {
        const x = await payments.stripe.refunds.retrieve(j.refund_id, {}, { stripeAccount: j.account });
        if (x.status === 'succeeded') db.prepare("UPDATE refund_jobs SET status = 'fertig' WHERE id = ?").run(j.id);
        else if (['failed', 'canceled'].includes(x.status)) db.prepare("UPDATE refund_jobs SET status = 'fehler', key_nr = key_nr + 1, error = ? WHERE id = ? AND status = 'wartet'").run(String(x.failure_reason || x.status), j.id);
      } catch (e) { console.error('Rückzahlung nicht abrufbar:', j.id, e.message); }
    }
    for (const j of db.prepare("SELECT id FROM refund_jobs WHERE status IN ('offen','fehler') ORDER BY id LIMIT 50").all()) await runRefund(j.id);
    // Verpasste Meldungen von Stripe nachholen: Jede offene Bezahlseite wird direkt bei Stripe nachgefragt
    for (const p of db.prepare("SELECT d.id, d.session_id, f.company_id FROM deposits d JOIN offers f ON f.id = d.offer_id WHERE d.status = 'offen' AND d.created_at < datetime('now','-10 minutes') ORDER BY d.id LIMIT 100").all()) {
      const account = accountOf(companyById(p.company_id));
      try {
        const x = p.session_id && account ? await payments.stripe.checkout.sessions.retrieve(p.session_id, {}, { stripeAccount: account }) : null;
        if (x && x.payment_status === 'paid') finalizeDeposit(x, account);
        else if (!x || x.status === 'expired') db.prepare("UPDATE deposits SET status = 'abgelaufen' WHERE id = ? AND status = 'offen'").run(p.id);
      } catch (e) { console.error('Anzahlung nicht abrufbar:', p.id, e.message); }
    }
    for (const o of db.prepare("SELECT * FROM orders WHERE stripe_session_id IS NOT NULL AND paid_online_at IS NULL AND status IN ('fertig_gemeldet','klaerung') LIMIT 100").all()) {
      const account = accountOf(companyById(o.company_id)); if (!account) continue;
      try { const x = await payments.stripe.checkout.sessions.retrieve(o.stripe_session_id, {}, { stripeAccount: account }); if (x.payment_status === 'paid') finalize(x, account); } catch (e) { console.error('Zahlung nicht abrufbar:', o.id, e.message); }
    }
    for (const o of db.prepare("SELECT id FROM orders WHERE auto_due_at IS NOT NULL AND auto_due_at <= ? AND auto_state IN ('','laeuft') AND status = 'fertig_gemeldet' AND paid_online_at IS NULL LIMIT 100").all(new Date().toISOString())) {
      try { await autoCharge(o.id); } catch (e) { console.error('Abbuchung nicht möglich, neuer Versuch später:', o.id, e.message); }
    }
    // Auftrag vorbei: gespeichertes Zahlungsmittel bei Stripe löschen
    for (const o of db.prepare("SELECT * FROM orders WHERE auto_ok = 1 AND status IN ('abgeschlossen','storniert') LIMIT 100").all()) {
      const account = accountOf(companyById(o.company_id)); if (!account) continue;
      try {
        const dep = await payments.stripe.paymentIntents.retrieve(o.deposit_intent, {}, { stripeAccount: account });
        if (dep.customer) await payments.stripe.customers.del(dep.customer, {}, { stripeAccount: account }).catch((e) => { if (e.code !== 'resource_missing') throw e; });
        db.prepare('UPDATE orders SET auto_ok = 0 WHERE id = ?').run(o.id);
      } catch (e) { console.error('Zahlungsmittel nicht gelöscht:', o.id, e.message); }
    }
    const days = (s) => (Date.now() - new Date(s).getTime()) / 864e5;
    for (const o of db.prepare("SELECT * FROM orders WHERE deposit_paid_at IS NOT NULL AND status = 'fertig_gemeldet' AND paid_online_at IS NULL AND reminded < 3 AND auto_state NOT IN ('laeuft','bank')").all()) {
      const d = days(o.done_reported_at), step = d >= 7 ? 3 : d >= 5 ? 2 : d >= 2 ? 1 : 0;
      if (step <= o.reminded) continue;
      db.prepare('UPDATE orders SET reminded = ? WHERE id = ?').run(step, o.id);
      notify(o.customer_id, 'rest_offen', 'Restbetrag ist noch offen', `„${orderLabel(o)}“ ist fertig. ${o.auto_due_at && o.auto_state === '' ? `Der Rest von ${formatCents(restOf(o))} wird am ${dayOf(o.auto_due_at)} automatisch abgebucht. Stimmt etwas nicht, melde vorher ein Problem.` : `Bitte bezahl den Rest von ${formatCents(restOf(o))} oder melde ein Problem.`}`, '#/auftrag/' + o.id);
      if (step === 3) tellAdmins('Kunde zahlt den Rest nicht', `Auftrag #${o.id}: ${formatCents(restOf(o))} sind seit 7 Tagen offen.`, '#/auftrag/' + o.id);
    }
    for (const o of db.prepare("SELECT * FROM orders WHERE deposit_paid_at IS NOT NULL AND status = 'vergeben' AND provider_reacted_at IS NULL AND reminded = 0 AND created_at < datetime('now','-48 hours')").all()) {
      db.prepare('UPDATE orders SET reminded = -1 WHERE id = ?').run(o.id);
      notify(o.customer_id, 'betrieb_still', 'Der Betrieb hat sich noch nicht gemeldet', `Bei „${orderLabel(o)}“ kannst du jetzt kostenlos stornieren. Du bekommst dann die ganze Anzahlung zurück.`, '#/auftrag/' + o.id);
      notify(companyUserId(o.company_id), 'betrieb_still', 'Bitte melde dich beim Kunden', `Seit 48 Stunden keine Reaktion zu „${orderLabel(o)}“. Der Kunde kann jetzt kostenlos stornieren.`, '#/auftrag/' + o.id);
    }
  };

  /** Nur im Testmodus: Frist überspringen und den Rest sofort abbuchen, wie es sonst nach 3 Tagen passiert */
  const autoNow = async (id) => {
    if (!on() || payments.mode !== 'test') throw new HttpError(400, 'Das geht nur im Testmodus');
    const c = db.prepare("UPDATE orders SET auto_due_at = ? WHERE id = ? AND auto_ok = 1 AND auto_due_at IS NOT NULL AND auto_state = '' AND status = 'fertig_gemeldet' AND paid_online_at IS NULL").run(new Date(Date.now() - 1000).toISOString(), id).changes;
    if (!c) throw new HttpError(409, 'Bei diesem Auftrag ist keine automatische Abbuchung geplant');
    await autoCharge(id);
    return { paid: !!orderById(id).paid_online_at, auto_state: orderById(id).auto_state };
  };

  /** Was der Kunde bezahlt und noch nicht zurückbekommen hat */
  const paidOf = (o) => (o.deposit_paid_at ? (o.paid_online_at ? o.gross_cents : o.deposit_cents) : 0) - o.refund_cents;
  /** Rückzahlung in einer laufenden Transaktion vormerken: erst vom Rest, dann von der Anzahlung. Danach run(jobs) aufrufen. */
  const refund = (o, cents, giveFeeBack) => {
    const account = companyById(o.company_id).stripe_account_id, jobs = [];
    const back = (intent) => db.prepare('SELECT COALESCE(SUM(amount_cents),0) s FROM refund_jobs WHERE payment_intent = ?').get(intent).s;
    const hadFee = !!(db.prepare('SELECT fee_cents f FROM deposits WHERE order_id = ?').get(o.id) || {}).f;
    let left = cents;
    for (const [intent, amount, isDeposit] of [[o.paid_online_at && restOf(o) > 0 && o.stripe_payment_intent, restOf(o), false], [o.deposit_intent, o.deposit_cents, true]]) {
      if (!intent || left <= 0) continue;
      const part = Math.min(left, amount - back(intent));
      if (part <= 0) continue;
      jobs.push(queueRefund({ order: o, customerId: o.customer_id, account, intent, cents: part, withFee: isDeposit && giveFeeBack && hadFee }));
      left -= part;
    }
    return jobs;
  };
  /** Vermittlung zurückgeben: Buchung ausgleichen und Provision auf null setzen */
  const voidCommission = (o, note) => {
    const k = commissionOf(o.id); if (!k) return;
    const got = db.prepare('SELECT COALESCE(SUM(amount_cents),0) s FROM payments WHERE commission_id = ?').get(k.id).s, by = admins()[0];
    if (got > 0 && by) db.prepare("INSERT INTO payments (commission_id, amount_cents, received_on, reference, recorded_by) VALUES (?,?,date('now'),?,?)").run(k.id, -got, 'Zurück an den Kunden', by.id);
    const real = k.invoice_number && !k.invoice_number.startsWith('TEST-');
    db.prepare("UPDATE commissions SET status = 'storniert', net_cents = 0, amount_cents = 0, vat_cents = 0, note = ?, updated_at = datetime('now') WHERE id = ?").run(note + (real ? ' Bitte Rechnungskorrektur schreiben.' : ''), k.id);
  };

  return {
    event, closeCheckout, tick, autoNow, scheduleAuto, dayOf, autoBusy, needsDeposit, depositFor, cancelInfo, paidOf, refund, voidCommission, run: (l) => l.forEach(go), companyReady: (c) => companyReady(c),
    meta: () => ({ enabled: on(), auto: autoOn(), auto_days: AUTO_DAYS, test: on() && payments.mode === 'test' }),
    forOrder: (o) => ({ auto_due: !o.paid_online_at && o.auto_state === '' && o.status === 'fertig_gemeldet' ? o.auto_due_at : null, auto_state: o.auto_state, auto_ok: !!o.auto_ok, available: on() && payable(o) && !autoBusy(o) && companyReady(companyById(o.company_id)), started: !!o.stripe_session_id && !o.paid_online_at, test: on() && payments.mode === 'test', secured: !!o.deposit_paid_at, deposit_cents: o.deposit_cents, rest_cents: o.paid_online_at ? 0 : restOf(o), can_confirm: on() && !!o.deposit_paid_at && payable(o), cancel: cancelInfo(o), company_ready: companyReady(companyById(o.company_id)) }),
  };
}

module.exports = { mountWebhook, mountPayments };
