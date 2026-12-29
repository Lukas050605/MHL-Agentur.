'use strict';
// Für Firmen (B2B): Autohäuser, Fuhrparks und Leasingfirmen beschreiben ihren Bedarf in einem Satz,
// MHL Match findet passende Betriebe. Die Texterkennung ist regelbasiert (keine KI).
(() => {
  const A = window.App, el = A.el;
  const DRAFT_KEY = 'mhl_anfrage_entwurf';
  const BEISPIELE = [
    'Autohaus in 61169: 20 Gebrauchtwagen pro Monat verkaufsfertig aufbereiten, gern bei uns vor Ort.',
    'Leasingrückläufer: 8 Fahrzeuge pro Woche, Kratzer und Dellen per Smart Repair, Umkreis 50 km um 60311.',
    'Fuhrpark mit 40 Transportern in 63450, monatliche Innenreinigung und Außenwäsche auf unserem Hof.',
    'Mietwagenflotte in 61130: wöchentlich Innenreinigung, Tierhaare und Geruch entfernen.',
  ];
  const USECASES = [
    ['Autohaus', 'Gebrauchtwagen verkaufsfertig', BEISPIELE[0]],
    ['Leasing', 'Rückläufer und Smart Repair', BEISPIELE[1]],
    ['Fuhrpark', 'Regelmäßige Pflege auf dem Hof', BEISPIELE[2]],
    ['Vermietung', 'Schnelle Innenreinigung', BEISPIELE[3]],
  ];
  const ico = (path, size = 22) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; }; // eigene Konstanten
  const I = {
    check: '<path d="M5 12l5 5L20 7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    car: '<path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="17" r="1.5"/><circle cx="16" cy="17" r="1.5"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
    truck: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  };
  const UC_ICONS = [I.car, I.key, I.truck, I.clock];

  // Anfrage als Firmenflotte vorbefüllen (wird vom Anfrage-Assistenten übernommen)
  const prefill = (text, need) => {
    const area = need.services.length && need.services.every((s) => s === 'lack') ? 'lack' : need.location === 'betrieb' ? 'halle' : 'mobil';
    const draft = {
      area, services: area === 'lack' ? ['lack'] : need.services.filter((s) => s !== 'lack'),
      location_pref: need.location === 'betrieb' ? 'betrieb' : need.location === 'mobil' ? 'mobil' : 'beides',
      customer_type: 'flotte', fleet_count: need.volume ? String(need.volume) : '',
      recurrence: need.period ? 'regelmaessig' : 'einmalig', description: text, plz: need.plz || '', city: need.city || '',
    };
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* egal */ }
    A.go('#/anfrage/neu');
  };

  A.route('/b2b', async (_, q) => {
    const text = (q.get('text') || '').trim();
    const ta = el('textarea', { id: 'b2bText', name: 'text', rows: 4, maxlength: 1000, 'aria-label': 'Ihr Bedarf in einem Satz' }, text);
    const msg = el('div');
    const form = el('form', { class: 'b2b-engine', novalidate: true },
      el('div', { class: 'b2b-engine-bar', 'aria-hidden': 'true' }, el('span', {}), el('span', {}), el('span', {}), el('b', {}, 'MHL Match · Betriebssuche')),
      el('div', { class: 'b2b-engine-body' },
        el('label', { for: 'b2bText', class: 'b2b-label' }, ico(I.spark, 18), 'Beschreiben Sie Ihren Bedarf in einem Satz'),
        ta,
        el('div', { class: 'b2b-examples', role: 'group', 'aria-label': 'Beispiele' },
          USECASES.map(([t, , ex]) => el('button', { type: 'button', class: 'b2b-ex', onclick: () => { ta.value = ex; ta.focus(); stopType(); } }, t))),
        msg,
        el('button', { class: 'btn b2b-go', type: 'submit' }, ico(I.search, 20), 'Passende Betriebe finden')));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = ta.value.trim();
      if (v.length < 3) { msg.replaceChildren(A.alert('err', 'Bitte beschreiben Sie kurz, was gemacht werden soll.')); return; }
      A.go('#/b2b?text=' + encodeURIComponent(v));
    });

    // Schreibmaschinen-Effekt: Beispielsätze tippen sich als Platzhalter
    let timer = null, stopped = false;
    const stopType = () => { stopped = true; clearTimeout(timer); ta.placeholder = 'z. B. ' + BEISPIELE[0]; };
    if (!text && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      let bi = 0, ci = 0, del = false;
      const tick = () => {
        if (stopped || !document.body.contains(ta)) return;
        const s = BEISPIELE[bi];
        if (!del) { ci++; ta.placeholder = s.slice(0, ci) + '▍'; if (ci >= s.length) { del = true; timer = setTimeout(tick, 2200); return; } timer = setTimeout(tick, 32); }
        else { ci = Math.max(0, ci - 3); ta.placeholder = s.slice(0, ci) + '▍'; if (!ci) { del = false; bi = (bi + 1) % BEISPIELE.length; } timer = setTimeout(tick, 14); }
      };
      timer = setTimeout(tick, 600);
      ta.addEventListener('focus', stopType, { once: true });
      window.addEventListener('hashchange', () => { stopped = true; clearTimeout(timer); }, { once: true });
    } else ta.placeholder = 'z. B. ' + BEISPIELE[0];

    let results = null;
    if (text.length >= 3) {
      const r = await A.get('/api/b2b/match?text=' + encodeURIComponent(text));
      const n = r.need;
      results = el('section', { class: 'b2b-results wrap stack', id: 'ergebnisse', 'aria-live': 'polite' },
        el('div', { class: 'b2b-recognized' },
          el('p', { class: 'au-eyebrow' }, 'Erkannt'),
          n.recognized.length ? el('div', { class: 'chips' }, n.recognized.map((x, i) => el('span', { class: 'chip b2b-chip d' + Math.min(i, 6) }, ico(I.check, 14), x.label)))
            : el('p', { class: 'muted' }, 'Wir konnten noch keine konkreten Angaben erkennen.')),
        ...r.notices.map((x) => A.alert('info', x)),
        el('div', { class: 'row between' },
          el('h2', {}, r.total === 1 ? '1 passender Betrieb' : `${r.total} passende Betriebe`),
          el('button', { class: 'btn primary', type: 'button', onclick: () => prefill(text, n) }, 'Anfrage für Ihre Flotte stellen')),
        r.companies.length
          ? el('div', { class: 'b2b-list' }, r.companies.map((c, i) => el('div', { class: 'b2b-hit' },
            el('div', { class: 'b2b-score ring m' + Math.round(c.match.percent / 5) * 5, role: 'img', 'aria-label': `Passt zu ${c.match.percent} Prozent` }, el('b', {}, c.match.percent + '%'), el('span', {}, 'Passung')),
            el('div', { class: 'b2b-hit-main' },
              A.profileCard(c, { distance_km: c.distance_km, best: i === 0, actions: [el('a', { class: 'btn ghost sm', href: '#/firma/' + c.id }, 'Portfolio ansehen')] }),
              el('ul', { class: 'b2b-reasons' }, c.match.reasons.map((x) => el('li', {}, ico(I.check, 16), x)),
                c.match.missing.length ? el('li', { class: 'miss' }, 'Nicht im Angebot: ' + c.match.missing.join(', ')) : null)))))
          : el('div', { class: 'card empty stack' }, el('h3', {}, 'Noch kein passender Betrieb im Netzwerk'),
            el('p', { class: 'muted' }, 'Stellen Sie die Anfrage trotzdem: MHL sucht für Sie passende Betriebe und meldet sich.'),
            el('div', {}, el('button', { class: 'btn primary', type: 'button', onclick: () => prefill(text, n) }, 'Anfrage stellen'))),
        el('p', { class: 'small muted' }, 'So entsteht die Passung: Leistungen, die der Betrieb anbietet, Entfernung, Kundenbewertungen aus bestätigten Aufträgen und – bei größeren Mengen – ob ein Team oder Unternehmen dahintersteht. Bezahlte Platzierungen gibt es nicht. Die Texterkennung arbeitet mit festen Regeln, nicht mit KI.'));
    }

    const page = el('div', { class: 'b2b' },
      el('section', { class: 'b2b-hero' },
        el('div', { class: 'b2b-hero-glow', 'aria-hidden': 'true' }),
        el('div', { class: 'wrap b2b-hero-grid' },
          el('div', { class: 'b2b-copy' },
            el('p', { class: 'b2b-kicker' }, 'Für Autohäuser, Fuhrparks & Leasing'),
            el('h1', {}, el('span', { class: 'b2b-l1' }, 'Sie suchen Aufbereiter?'), el('span', { class: 'b2b-l2' }, 'Wir finden die passenden Betriebe.')),
            el('p', { class: 'b2b-lead' }, 'Beschreiben Sie Ihren Bedarf in einem Satz. ', el('b', {}, 'MHL Match'), ' erkennt Leistungen, Ort, Menge und Rhythmus und zeigt passende Betriebe aus unserem Netzwerk – mobil, in der Halle oder für Lackschäden.'),
            el('ul', { class: 'b2b-points' },
              ['Kostenlos anfragen, Gesamtpreis vor der Beauftragung', 'Bewertungen nur aus echten, bestätigten Aufträgen', 'Keine bezahlten Platzierungen'].map((t) => el('li', {}, ico(I.check, 18), t))),
            el('div', { class: 'row' }, el('a', { class: 'btn b2b-go', href: '#b2bText', onclick: (e) => { e.preventDefault(); ta.focus(); } }, 'Bedarf beschreiben »'),
              el('img', { class: 'b2b-logo', src: '/img/logo-quer.webp', alt: 'MHL Agentur', width: 714, height: 210 }))),
          el('div', { class: 'b2b-engine-wrap' }, form))),
      results,
      el('section', { class: 'wrap b2b-how' },
        el('p', { class: 'au-eyebrow' }, 'So funktioniert’s für Firmen'),
        el('ol', { class: 'b2b-steps' },
          [['Bedarf beschreiben', 'Ein Satz reicht: was, wie viele, wo und wie oft.'], ['Betriebe vergleichen', 'Passung, Entfernung, Bewertungen und Portfolio auf einen Blick.'], ['Anfrage stellen', 'Betriebe senden Angebote. Kontaktdaten erst nach Ihrer Beauftragung.']]
            .map(([t, d], i) => el('li', {}, el('span', { class: 'b2b-step-no' }, String(i + 1)), el('b', {}, t), el('span', {}, d)))),
        el('p', { class: 'au-eyebrow' }, 'Typische Aufträge'),
        el('div', { class: 'b2b-uc' }, USECASES.map(([t, d, ex], i) => el('button', { type: 'button', class: 'b2b-uc-card', onclick: () => { ta.value = ex; stopType(); window.scrollTo({ top: 0, behavior: 'smooth' }); ta.focus({ preventScroll: true }); } },
          el('span', { class: 'b2b-uc-ico' }, ico(UC_ICONS[i], 26)), el('b', {}, t), el('span', {}, d), el('span', { class: 'b2b-uc-try' }, 'Beispiel ausprobieren →'))))));
    if (results) setTimeout(() => document.getElementById('ergebnisse')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    return page;
  });
})();
