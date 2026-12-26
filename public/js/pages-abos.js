'use strict';
// Preise für Dienstleister: Start auf Provisionsbasis, drei Abos (Basis, Exklusiv, B2B) folgen.
// Namen, Preise, Leistungen und Laufzeit pflegt die Verwaltung unter „Abos & Partner“.
(() => {
  const A = window.App, el = A.el;
  const ico = (path, size = 18) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2.2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; }; // eigene Konstanten
  const CHECK = '<path d="M5 12l5 5L20 7"/>';
  const BADGE = { abo2: 'Mit Gebietsschutz', abo3: 'Für Teams & Firmen' };
  A.priceLabel = (p) => (p.price_cents != null ? [el('b', { class: 'ab-price' }, A.eur(p.price_cents).replace(/,00\s/, ' ')), el('span', { class: 'ab-per' }, ' / Monat zzgl. USt.')] : [el('b', { class: 'ab-price soon' }, 'Preis folgt')]);

  // Aufteilung des Gesamtpreises: Festpreis des Betriebs + Vermittlung (für Kunden und Auftragsansicht)
  A.feeRows = (o) => (o.fee_cents > 0 ? [el('div', {}, el('span', {}, 'Festpreis des Betriebs'), el('b', {}, A.eur(o.fixed_cents))), el('div', {}, el('span', {}, `Vermittlung MHL (${A.pct(o.commission_bp || A.meta.commissionBp)})`), el('b', {}, A.eur(o.fee_cents)))] : []);
  // Betriebspreis → Preis, den Kunden sehen (inkl. Vermittlung)
  A.withFee = (c) => { const f = Math.round(c * (A.meta.commissionBp || 0) / 10000); return c + f + Math.round(f * (A.meta.agencyVatBp || 0) / 10000); };
  // Kurzer Kostensatz für Formulare und Hinweise
  A.costLine = () => (A.meta.commissionEnabled ? `Für dich kostenlos: Du behältst deinen Festpreis. Der Kunde zahlt ${A.pct(A.meta.commissionBp)} Vermittlung oben drauf.` : 'Keine Provision, festes Monats-Abo.');
  // Modell zum Start: Provision
  A.provisionCard = (action) => {
    const bp = A.meta.commissionBp, share = Math.round(10000 * bp / 10000);
    return el('section', { class: 'pv-card' },
      el('div', {}, el('span', { class: 'pv-now' }, 'Jetzt verfügbar'), el('h2', {}, 'Provisionsbasis'),
        el('p', { class: 'pv-big' }, el('b', {}, A.pct(bp)), el('span', {}, 'zahlt der Kunde oben drauf')), action || null),
      el('div', {}, el('ul', { class: 'ab-feats' }, ['Du behältst deinen ganzen Festpreis', 'Keine Grundgebühr und keine Laufzeit', 'Der Kunde sieht den Gesamtpreis, bevor er beauftragt', 'Du kassierst den Gesamtpreis und gibst die Vermittlung nach dem Auftrag an MHL weiter'].map((f) => el('li', {}, ico(CHECK), f))),
        el('p', { class: 'pv-ex' }, el('b', {}, 'Beispiel: '), `Dein Festpreis ${A.eur(10000)} + ${A.eur(share)} Vermittlung = ${A.eur(10000 + share)} für den Kunden. Dir bleiben ${A.eur(10000)}.`, A.meta.agencyVatBp ? ` Auf die Provision kommen ${A.pct(A.meta.agencyVatBp)} USt.` : '')));
  };

  // Karten für die drei Abos; action(p) liefert den Knopf je Abo
  A.aboCards = (plans, action) => el('div', { class: 'ab-grid' }, plans.map((p, i) => el('article', { class: 'ab-card d' + i + (p.active ? (p.key === 'abo2' ? ' featured' : '') : ' is-soon') },
    p.active ? (BADGE[p.key] ? el('span', { class: 'ab-badge' }, BADGE[p.key]) : null) : el('span', { class: 'ab-badge' }, 'Bald verfügbar'),
    el('h3', {}, p.name),
    el('p', { class: 'ab-tag' }, p.tagline || ''),
    !p.active ? null : el('p', { class: 'ab-price-row' }, ...A.priceLabel(p)),
    !p.active ? null : el('p', { class: 'small muted ab-term' }, p.min_term_months ? `Mindestlaufzeit ${p.min_term_months} Monate` : 'Laufzeit wird noch festgelegt'),
    el('ul', { class: 'ab-feats' }, p.features.map((f) => el('li', {}, ico(CHECK), f))),
    p.active && action ? action(p) : null)));

  A.route('/abos', async () => {
    const { plans } = await A.get('/api/abos');
    const role = A.me && A.me.role;
    let mine = null;
    if (role === 'betrieb') mine = await A.get('/api/my/abo');
    const action = (p) => {
      if (role === 'betrieb') {
        if (mine.subscription && mine.subscription.plan_key === p.key) return el('span', { class: 'btn ab-btn current' }, 'Dein aktuelles Abo');
        if (mine.request && mine.request.plan_key === p.key) return el('span', { class: 'btn ab-btn current' }, 'Angefragt – wir melden uns');
        return el('button', { class: 'btn ab-btn', type: 'button', onclick: async () => { try { await A.post('/api/my/abo-request', { plan_key: p.key }); A.toast(`${p.name} angefragt. Wir melden uns zur Freischaltung.`); A.render(); } catch (e) { A.toast(e.message); } } }, p.name + ' anfragen');
      }
      if (role) return null;
      return el('a', { class: 'btn ab-btn', href: '#/konto?tab=registrieren&rolle=betrieb' }, 'Als Dienstleister starten');
    };
    const prov = A.meta.commissionEnabled;
    const start = role === 'betrieb' ? el('a', { class: 'btn primary', href: '#/auftraege' }, 'Aufträge finden') : role ? null : el('a', { class: 'btn primary', href: '#/konto?tab=registrieren&rolle=betrieb' }, 'Kostenlos starten');
    return el('div', { class: 'ab' },
      el('section', { class: 'ab-top' }, el('div', { class: 'wrap' },
        el('p', { class: 'b2b-kicker' }, 'Für Aufbereiter, Lackierer & Smart Repair'),
        prov ? el('h1', {}, el('span', { class: 'b2b-l1' }, 'Starte kostenlos.'), el('span', { class: 'b2b-l2' }, 'Behalte deinen ganzen Preis.')) : el('h1', {}, el('span', { class: 'b2b-l1' }, 'Drei Abos. Keine Provision.'), el('span', { class: 'b2b-l2' }, 'Du behältst deinen ganzen Auftragswert.')),
        el('p', { class: 'b2b-lead' }, prov ? 'Du nennst deinen Festpreis. Unsere Vermittlung kommt für den Kunden oben drauf, nur wenn er dich beauftragt.' : 'Du zahlst MHL einen festen Monatsbetrag. Für Kunden bleibt die Vermittlung kostenlos.'))),
      el('section', { class: 'wrap ab-body stack' },
        prov ? A.provisionCard(start) : null,
        prov ? el('h2', { class: 'ab-next' }, plans.some((p) => p.active) ? 'Oder als Abo' : 'Bald auch als Abo') : null,
        A.aboCards(plans, action),
        el('div', { class: 'ab-notes' },
          el('p', {}, el('b', {}, 'Fair: '), 'Kein Modell ändert etwas an deinen Sternen oder deinem Platz im Ranking. Die entstehen nur aus echten Kundenbewertungen.'))));
  });
})();
