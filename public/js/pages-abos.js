'use strict';
// Drei Abo-Modelle für Dienstleister (Basis, Exklusiv, B2B). Keine Provision.
// Namen, Preise, Leistungen und Laufzeit pflegt die Verwaltung unter „Abos & Partner“.
(() => {
  const A = window.App, el = A.el;
  const ico = (path, size = 18) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2.2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; }; // eigene Konstanten
  const CHECK = '<path d="M5 12l5 5L20 7"/>';
  const BADGE = { abo2: 'Mit Gebietsschutz', abo3: 'Für Teams & Firmen' };
  A.priceLabel = (p) => (p.price_cents != null ? [el('b', { class: 'ab-price' }, A.eur(p.price_cents).replace(/,00\s/, ' ')), el('span', { class: 'ab-per' }, ' / Monat zzgl. USt.')] : [el('b', { class: 'ab-price soon' }, 'Preis folgt')]);

  // Karten für die drei Abos; action(p) liefert den Knopf je Abo
  A.aboCards = (plans, action) => el('div', { class: 'ab-grid' }, plans.map((p, i) => el('article', { class: 'ab-card d' + i + (p.key === 'abo2' ? ' featured' : '') },
    BADGE[p.key] ? el('span', { class: 'ab-badge' }, BADGE[p.key]) : null,
    el('h3', {}, p.name),
    el('p', { class: 'ab-tag' }, p.tagline || ''),
    el('p', { class: 'ab-price-row' }, ...A.priceLabel(p)),
    el('p', { class: 'small muted ab-term' }, p.min_term_months ? `Mindestlaufzeit ${p.min_term_months} Monate` : 'Laufzeit wird noch festgelegt'),
    el('ul', { class: 'ab-feats' }, p.features.map((f) => el('li', {}, ico(CHECK), f))),
    action ? action(p) : null)));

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
    return el('div', { class: 'ab' },
      el('section', { class: 'ab-top' }, el('div', { class: 'wrap' },
        el('p', { class: 'b2b-kicker' }, 'Für Aufbereiter, Lackierer & Smart Repair'),
        el('h1', {}, el('span', { class: 'b2b-l1' }, 'Drei Abos. Keine Provision.'), el('span', { class: 'b2b-l2' }, 'Du behältst deinen ganzen Auftragswert.')),
        el('p', { class: 'b2b-lead' }, 'Du zahlst MHL einen festen Monatsbetrag – egal wie viele Aufträge du über die Plattform bekommst. Für Kunden bleibt die Vermittlung kostenlos.'))),
      el('section', { class: 'wrap ab-body stack' },
        A.aboCards(plans, action),
        el('div', { class: 'ab-notes' },
          el('p', {}, el('b', {}, 'Gründerphase: '), 'Die ersten Betriebe je Bereich starten kostenlos oder vergünstigt. Frag uns einfach.'),
          el('p', {}, el('b', {}, 'Fair: '), 'Ein Abo ändert nichts an deinen Sternen oder deinem Platz im Ranking. Die entstehen nur aus echten Kundenbewertungen.'),
          el('p', {}, el('b', {}, 'Partnerprogramm: '), 'Verkauf das CAR CARE VALU Pflege-Abo und bekomm bis zu 100 % Rabatt auf dein MHL-Abo. ', el('a', { href: '#/partner' }, 'So funktioniert’s')),
          el('p', {}, el('b', {}, 'In Planung: '), 'Kleine eigene Website innerhalb von MHL und Videodrehs für deine Kanäle – als Zusatz zu den Abos.'))));
  });
})();
