'use strict';
// Partnerprogramm: Dienstleister und Vertriebspartner (mit Gewerbe) verkaufen das CAR CARE VALU
// Pflege-Abo und bekommen dafür Rabatt auf die drei MHL-Abos (Staffel). Ein Valu-Kunde zählt erst,
// wenn sein Abo abgeschlossen und die erste Zahlung eingegangen ist – und nur, solange es läuft.
(() => {
  const A = window.App, el = A.el;
  const ico = (path, size = 22) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; }; // eigene Konstanten
  const I = {
    link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .8 3.2 2.6 3.8 5.2"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
    brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
    brush: '<path d="M4 20l6-6"/><path d="M14 4l6 6-8 8-6-6z"/>',
  };
  const statusChip = { zaehlt: 'green', abo: 'blue', registriert: '', beendet: 'err' };
  const linkFor = (code) => `${location.origin}/#/valu?ref=${encodeURIComponent(code)}`;
  const priceText = (p) => (p.price_cents != null ? A.eur(p.price_cents) + ' / Monat' : 'Preis folgt');

  const tierCards = (tiers, pct) => el('ol', { class: 'pp-tiers' }, tiers.map((t) => el('li', { class: pct >= t.pct ? 'on' : '' },
    el('b', {}, t.pct + ' %'), el('span', {}, `ab ${t.min} aktive${t.min === 1 ? 'm' : 'n'} Abo-Kunde${t.min === 1 ? '' : 'n'}`))));

  // Baustein für Partnerbereich und Dienstleisterbereich
  A.partnerPanel = (d) => {
    const link = linkFor(d.code);
    const linkInput = el('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Dein Werbe-Link', class: 'pp-link-input', onclick: (e) => e.target.select() });
    const copy = async () => {
      try { await navigator.clipboard.writeText(link); A.toast('Link kopiert'); }
      catch { linkInput.select(); A.toast('Link markiert – jetzt mit Strg + C kopieren'); }
    };
    const shareText = `Dein Auto einfach regelmäßig sauber – mit dem CAR CARE VALU Pflege-Abo. Mobil bei dir vor Ort in Limeshain und der Wetterau. Hier unverbindlich anfragen: ${link}`;
    const share = async () => { if (navigator.share) { try { await navigator.share({ title: 'MHL Agentur', text: shareText }); } catch { /* abgebrochen */ } } else copy(); };
    return [
      el('div', { class: 'pp-hero' },
        el('div', { class: 'pp-pct' }, el('span', {}, 'Dein Rabatt auf MHL-Abos'), el('b', {}, d.pct + ' %'),
          el('span', {}, d.counting === 1 ? '1 aktiver Valu-Abo-Kunde' : `${d.counting} aktive Valu-Abo-Kunden`)),
        el('div', { class: 'pp-next' },
          d.next ? [el('p', {}, el('b', {}, `Noch ${d.next.missing} bis ${d.next.pct} %`)),
            el('progress', { max: String(d.next.min), value: String(d.counting), 'aria-label': `Fortschritt bis ${d.next.pct} Prozent` })]
            : el('p', {}, el('b', {}, 'Höchste Stufe erreicht. Stark!')),
          el('p', { class: 'small muted' }, 'Ein Valu-Kunde zählt, sobald sein CAR CARE VALU Pflege-Abo abgeschlossen und die erste Zahlung eingegangen ist – und so lange er es behält.'))),
      el('section', { class: 'card stack' },
        el('h2', {}, 'Dein Werbe-Link'),
        el('p', { class: 'muted' }, 'Der Link führt auf die Seite des CAR CARE VALU Pflege-Abos. Wer darüber anfragt, wird dir zugeordnet – Privatkunden genauso wie Firmen mit Fahrzeugflotte.'),
        el('div', { class: 'pp-link' }, linkInput,
          el('button', { type: 'button', class: 'btn primary', onclick: copy }, ico(I.copy, 18), 'Kopieren'),
          el('button', { type: 'button', class: 'btn ghost', onclick: share }, ico(I.share, 18), 'Teilen'),
          el('a', { class: 'btn ghost', href: 'https://wa.me/?text=' + encodeURIComponent(shareText), target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp')),
        el('p', { class: 'small muted' }, 'Dein Code: ', el('b', { class: 'pp-code' }, d.code), ' – den können Kunden auch im Anfrageformular selbst eintragen.')),
      el('section', { class: 'card stack' }, el('h2', {}, 'Rabattstaffel'), tierCards(d.tiers, d.pct),
        el('p', { class: 'small muted' }, 'Der Rabatt gilt auf dein MHL-Abo: ', d.plans.map((p) => `${p.name} – ${priceText(p)}`).join(' · '), '. ', el('a', { href: '#/abos' }, 'Abos ansehen'))),
      el('section', { class: 'card stack' }, el('h2', {}, `Deine Valu-Kunden (${d.valu.length})`),
        d.valu.length
          ? el('ul', { class: 'pp-refs' }, d.valu.map((r) => el('li', {},
            el('span', { class: 'pp-ref-name' }, el('b', {}, r.name), el('span', { class: 'small muted' }, `${r.abo} · ${r.vehicles} Fahrzeug${r.vehicles === 1 ? '' : 'e'} · angefragt ${A.date(r.created_at)}`)),
            el('span', { class: 'chip ' + (statusChip[r.status] || '') }, r.label))))
          : el('p', { class: 'muted' }, 'Noch keine Anfrage über deinen Link. Teil ihn mit Leuten und Firmen, deren Autos regelmäßig sauber sein sollen!')),
    ];
  };

  // ================= Öffentliche Seite „Partner werden“: drei Modelle zur Wahl =================
  // 1) Valu-Abos verkaufen → Rabatt aufs MHL-Abo · 2) Abo: feste Monatsgebühr, keine Provision · 3) Provision: keine Grundgebühr, MHL verdient anteilig mit
  const MODELS = (info) => {
    const pct = (bp) => String(bp / 100).replace('.', ',') + ' %';
    const rate = info.commission_bp || 1500;
    const ex = 12000; // Rechenbeispiel: 120 € netto
    const plansTxt = info.plans.filter((p) => p.key !== 'abo3').map((p) => `${p.name}: ${p.price_cents != null ? A.eur(p.price_cents) + ' / Monat' : 'Preis folgt'}`).join(' · ');
    return [
      { key: 'valu', no: '01', icon: I.users, color: 'blue', title: 'Valu-Abos verkaufen', claim: 'Empfehlen statt zahlen', short: 'Du verkaufst das CAR CARE VALU Pflege-Abo und dein MHL-Abo wird günstiger, bis es gar nichts mehr kostet.',
        fit: ['Du kennst viele Autofahrer, Firmen oder Fuhrparks', 'Du redest gern mit Leuten und verkaufst nebenbei', 'Du willst dein MHL-Abo auf 0 € drücken'],
        steps: [['Werbe-Link holen', 'Nach der Anmeldung bekommst du deinen persönlichen Link und Code.'], ['Valu-Abo empfehlen', 'Teil den Link per WhatsApp, Instagram oder im Gespräch. Wer darüber anfragt, gehört zu dir.'], ['Kunde schließt ab', 'Der Kunde zählt, sobald sein Pflege-Abo läuft und die erste Zahlung da ist.'], ['Rabatt steigt automatisch', 'Je mehr aktive Valu-Kunden, desto höher dein Rabatt aufs MHL-Abo.']],
        cost: el('div', { class: 'pw-tiers' }, info.tiers.map((t) => el('div', {}, el('b', {}, t.pct + ' %'), el('span', {}, `ab ${t.min} Valu-Kunde${t.min === 1 ? '' : 'n'}`)))),
        costNote: 'Rabatt auf dein MHL-Abo, solange deine Valu-Kunden ihr Abo behalten. Es wird kein Geld ausgezahlt.',
        example: `Du hast 5 aktive Valu-Kunden. Dein MHL-Abo kostet dann nur noch die Hälfte. Bei 10 Kunden zahlst du gar nichts mehr.`,
        faq: [['Wann zählt ein Kunde?', 'Sobald sein CAR CARE VALU Pflege-Abo abgeschlossen und die erste Zahlung eingegangen ist. Kündigt er, zählt er ab dann nicht mehr.'], ['Brauche ich ein Gewerbe?', 'Ja. Als Dienstleister bei MHL bist du automatisch dabei, als reiner Vertriebspartner brauchst du ein angemeldetes Gewerbe.'], ['Sehe ich die Kontaktdaten?', 'Du siehst Name bzw. Firma, das gewählte Abo und den Stand. Kontaktdaten bleiben bei CAR CARE VALU.']] },
      { key: 'abo', no: '02', icon: I.tag, color: 'green', title: 'Abo-Modell', claim: 'Fester Preis, 0 % Provision', short: 'Du zahlst eine feste Monatsgebühr. Alles, was du über MHL verdienst, bleibt komplett bei dir.',
        fit: ['Du hast regelmäßig Aufträge und willst planbare Kosten', 'Du willst keine Provision pro Auftrag abgeben', 'Du willst alle Funktionen (Profilkarte, voller Kalender, unbegrenzt Anfragen)'],
        steps: [['Als Dienstleister anmelden', 'Profil anlegen, Leistungen und Einsatzgebiet eintragen.'], ['Abo wählen', 'Basis oder Exklusiv. Die Agentur schaltet dein Abo frei.'], ['Aufträge holen', 'Anfragen swipen, Angebote abgeben, Aufträge erledigen.'], ['Komplett behalten', 'Keine Abgabe pro Auftrag. Du zahlst nur dein Abo.']],
        cost: el('div', { class: 'pw-plans' }, info.plans.filter((p) => p.key !== 'abo3').map((p) => el('div', {}, el('b', {}, p.name), el('strong', {}, p.price_cents != null ? A.eur(p.price_cents) : 'Preis folgt'), el('span', { class: 'small' }, p.price_cents != null ? 'pro Monat' : 'wird noch festgelegt'), p.tagline ? el('span', { class: 'small' }, p.tagline) : null))),
        costNote: 'Feste Monatsgebühr, keine Provision auf deine Aufträge. ' + (info.plans.some((p) => p.min_term_months) ? 'Mindestlaufzeit siehe Abo.' : ''),
        example: `Du machst im Monat 10 Aufträge à 120 € netto = 1.200 €. Davon bleiben dir 1.200 €. Du zahlst nur dein Abo (${plansTxt}).`,
        faq: [['Kann ich später wechseln?', 'Ja. Du kannst jederzeit zwischen Abo und Provision wechseln. Die Agentur stellt das für dich um.'], ['Kann ich das Abo mit Valu-Rabatt verbilligen?', 'Ja! Das Abo-Modell lässt sich mit Modell 01 kombinieren: Verkauf Valu-Abos und dein Abo wird günstiger.'], ['Was ist der Unterschied zwischen Basis und Exklusiv?', 'Basis: bis zu 10 Anfragen im Monat, eingeschränkte Funktionen. Exklusiv: unbegrenzt Anfragen und alle Funktionen.']] },
      { key: 'provision', no: '03', icon: I.link, color: 'orange', title: 'Provisionsbasis', claim: '0 € Grundgebühr', short: 'Du zahlst nichts im Voraus. Nur wenn du über die Website einen Kunden findest, verdient MHL anteilig mit.',
        fit: ['Du startest gerade und willst kein Risiko', 'Du hast nur ab und zu Zeit für Aufträge', 'Du willst MHL erst mal ausprobieren'],
        steps: [['Kostenlos anmelden', 'Profil anlegen, Leistungen und Einsatzgebiet eintragen. Keine Gebühr.'], ['Anfragen ansehen', 'Swipe durch passende Anfragen und gib Angebote ab.'], ['Auftrag erledigen', 'Du machst den Job und der Kunde bezahlt dich direkt.'], ['MHL bekommt seinen Anteil', `Erst wenn beide Seiten Durchführung und Zahlung bestätigt haben, berechnet MHL ${pct(rate)} vom Netto-Auftragswert.`]],
        cost: el('div', { class: 'pw-big' }, el('strong', {}, pct(rate)), el('span', {}, 'vom Netto-Auftragswert, nur bei vermittelten und erledigten Aufträgen')),
        costNote: `Keine Grundgebühr, keine Mindestlaufzeit. Auf die Provision kommt ggf. ${pct(info.agency_vat_bp || 1900)} USt.`,
        example: `Auftrag über ${A.eur(ex)} netto → MHL-Anteil ${A.eur(Math.round(ex * rate / 10000))}, dir bleiben ${A.eur(ex - Math.round(ex * rate / 10000))}. Kein Auftrag = 0 € Kosten.`,
        faq: [['Wann wird die Provision fällig?', 'Erst wenn der Auftrag erledigt ist und Kunde und Betrieb die Zahlung bestätigt haben. Stornierte Aufträge kosten nichts.'], ['Gibt es Einschränkungen?', 'Im Provisionsmodell siehst du alle Anfragen und kannst Angebote abgeben. Einige Extras wie Profilkarte und voller Kalender gibt es nur im Abo.'], ['Lohnt sich irgendwann ein Abo?', 'Wenn du regelmäßig Aufträge machst, rechnet sich das Abo schnell. In deinem Bereich siehst du, wie viel Provision du bisher gezahlt hast.']] },
    ];
  };

  const ctaFor = (m) => {
    const isProvider = A.me && A.me.role === 'betrieb', isPartner = A.me && A.me.role === 'partner';
    if (m.key === 'valu') return isPartner ? ['#/partnerbereich', 'Zu deinem Partnerbereich'] : isProvider ? ['#/auftritt?seite=partner', 'Deinen Werbe-Link holen'] : ['#/konto?tab=registrieren&rolle=partner', 'Jetzt Vertriebspartner werden'];
    if (m.key === 'abo') return isProvider ? ['#/abos', 'Abo wählen'] : ['#/konto?tab=registrieren&rolle=betrieb', 'Als Dienstleister anmelden'];
    return isProvider ? ['#/auftraege', 'Du bist schon dabei: Aufträge finden'] : ['#/konto?tab=registrieren&rolle=betrieb', 'Kostenlos als Dienstleister anmelden'];
  };

  const detail = (m) => {
    const [href, label] = ctaFor(m);
    return el('div', { class: 'pw-detail pw-' + m.color },
      el('div', { class: 'pw-detail-head' }, el('span', { class: 'pw-no' }, m.no), el('div', {}, el('p', { class: 'pw-claim' }, m.claim), el('h2', {}, m.title)), el('span', { class: 'pw-ico' }, ico(m.icon, 30))),
      el('p', { class: 'pw-short' }, m.short),
      el('div', { class: 'pw-cols' },
        el('section', {}, el('h3', {}, 'So funktioniert’s'), el('ol', { class: 'pw-steps' }, m.steps.map(([t, d], i) => el('li', { style: null }, el('span', { class: 'pw-step-no' }, String(i + 1)), el('div', {}, el('b', {}, t), el('span', {}, d)))))),
        el('section', { class: 'stack' }, el('h3', {}, 'Was es kostet / was du bekommst'), m.cost, el('p', { class: 'small pw-muted' }, m.costNote),
          el('div', { class: 'pw-example' }, el('b', {}, 'Rechenbeispiel'), el('span', {}, m.example)),
          el('h3', {}, 'Passt zu dir, wenn …'), el('ul', { class: 'pw-fit' }, m.fit.map((f) => el('li', {}, ico(I.check, 18), el('span', {}, f)))))),
      el('div', { class: 'pw-faq' }, m.faq.map(([q, a]) => el('details', {}, el('summary', {}, q), el('p', {}, a)))),
      el('div', { class: 'pw-cta' }, el('a', { class: 'btn pp-go', href }, label + ' »')));
  };

  // Vollbild-Auswahl mit Animation
  const chooser = (info, startKey) => {
    const models = MODELS(info);
    const ov = el('div', { class: 'pw-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Partnermodell wählen' });
    const close = () => { ov.classList.add('out'); document.removeEventListener('keydown', onKey); setTimeout(() => { ov.remove(); document.body.classList.remove('pw-lock'); }, 300); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const body = el('div', { class: 'pw-body' });
    const tabs = el('div', { class: 'pw-tabs', role: 'tablist' });
    const show = (key) => {
      const m = models.find((x) => x.key === key);
      tabs.querySelectorAll('button').forEach((b) => { const on = b.dataset.k === key; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
      ov.classList.add('picked');
      body.replaceChildren(detail(m));
      if (window.matchMedia('(max-width: 900px)').matches) setTimeout(() => body.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      try { history.replaceState(null, '', '#/partner?modell=' + key); } catch { /* egal */ }
    };
    models.forEach((m, i) => tabs.append(el('button', { type: 'button', role: 'tab', class: 'pw-card pw-' + m.color + ' d' + i, 'data-k': m.key, onclick: () => show(m.key) },
      el('span', { class: 'pw-no' }, m.no), el('span', { class: 'pw-ico' }, ico(m.icon, 28)), el('b', {}, m.title), el('span', { class: 'pw-claim' }, m.claim), el('span', { class: 'pw-short small' }, m.short), el('span', { class: 'pw-more' }, 'Genau ansehen →'))));
    ov.append(
      el('div', { class: 'pw-burst', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => el('i', { class: 'r' + i }))),
      el('button', { type: 'button', class: 'pw-close', 'aria-label': 'Schließen', onclick: close }, '✕'),
      el('div', { class: 'pw-inner' },
        el('p', { class: 'pw-kicker' }, 'MHL Partnerprogramm'),
        el('h2', { class: 'pw-title' }, el('span', {}, 'Wie willst du'), ' ', el('span', { class: 'pw-grad' }, 'Partner werden?')),
        el('p', { class: 'pw-sub' }, 'Drei Wege, ein Ziel: mehr Aufträge. Tipp auf ein Modell, dann erklären wir dir genau, wie es läuft.'),
        tabs, body));
    document.body.append(ov); document.body.classList.add('pw-lock');
    document.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', () => { if (document.body.contains(ov)) { ov.remove(); document.body.classList.remove('pw-lock'); } }, { once: true });
    requestAnimationFrame(() => ov.classList.add('in'));
    if (startKey) setTimeout(() => show(startKey), 650);
    else setTimeout(() => tabs.querySelector('button')?.focus({ preventScroll: true }), 700);
  };

  A.route('/partner', async (_, q) => {
    const info = await A.get('/api/partner/info');
    const models = MODELS(info);
    const go = (key) => chooser(info, key);
    const startBtn = el('button', { type: 'button', class: 'btn pp-go pw-start', onclick: () => go(null) }, 'Partner werden »');
    if (['valu', 'abo', 'provision'].includes(q.get('modell'))) setTimeout(() => go(q.get('modell')), 50);
    return el('div', { class: 'pp' },
      el('section', { class: 'pp-top' }, el('div', { class: 'pp-top-glow', 'aria-hidden': 'true' }),
        el('div', { class: 'wrap pp-top-grid' },
          el('div', {},
            el('p', { class: 'b2b-kicker' }, 'MHL Partnerprogramm'),
            el('h1', {}, el('span', { class: 'b2b-l1' }, 'Werde Partner.'), el('span', { class: 'b2b-l2' }, 'Du entscheidest, wie.')),
            el('p', { class: 'b2b-lead' }, 'Verkauf Valu-Abos und zahl weniger, nimm ein festes Abo ohne Provision oder starte kostenlos auf Provisionsbasis. Für Aufbereiter, Lackierer und Vertriebsprofis.'),
            el('div', { class: 'row' }, startBtn)),
          el('div', { class: 'pw-preview' }, models.map((m, i) => el('button', { type: 'button', class: 'pw-mini pw-' + m.color + ' d' + i, onclick: () => go(m.key) },
            el('span', { class: 'pw-no' }, m.no), el('div', {}, el('b', {}, m.title), el('span', {}, m.claim)), el('span', { class: 'pw-arrow', 'aria-hidden': 'true' }, '→')))))),
      el('section', { class: 'wrap pp-body stack' },
        el('p', { class: 'au-eyebrow' }, 'Die drei Modelle im Vergleich'),
        el('div', { class: 'pw-table-wrap' }, el('table', { class: 'pw-table' },
          el('thead', {}, el('tr', {}, el('th', {}, ''), models.map((m) => el('th', {}, m.no + ' ' + m.title)))),
          el('tbody', {},
            el('tr', {}, el('th', {}, 'Grundgebühr'), el('td', {}, 'MHL-Abo, mit Rabatt bis 0 €'), el('td', {}, 'Feste Monatsgebühr'), el('td', {}, '0 €')),
            el('tr', {}, el('th', {}, 'Pro Auftrag'), el('td', {}, 'je nach Abo'), el('td', {}, '0 % Provision'), el('td', {}, String((info.commission_bp || 1500) / 100).replace('.', ',') + ' % vom Netto')),
            el('tr', {}, el('th', {}, 'Ideal für'), el('td', {}, 'Verkaufstalente'), el('td', {}, 'Betriebe mit vielen Aufträgen'), el('td', {}, 'Einsteiger')),
            el('tr', {}, el('th', {}, ''), models.map((m) => el('td', {}, el('button', { type: 'button', class: 'link', onclick: () => go(m.key) }, 'Genau erklärt →'))))))),
        el('p', { class: 'small muted' }, 'Modelle lassen sich kombinieren: Wer Valu-Abos verkauft, bekommt den Rabatt auf sein Abo. Wechseln ist jederzeit möglich.'),
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn primary', onclick: () => go(null) }, 'Partner werden'))));
  });

  A.route('/partnerbereich', async () => {
    if (!A.me) { A.go('#/konto?tab=anmelden&next=' + encodeURIComponent('#/partnerbereich')); return el('div'); }
    if (A.me.role === 'betrieb') { A.go('#/auftritt?seite=partner'); return el('div'); }
    if (A.me.role !== 'partner') return A.page(A.alert('warn', 'Der Partnerbereich ist für Vertriebspartner und Dienstleister.'));
    const d = await A.get('/api/my/partner');
    return el('div', { class: 'au' }, el('div', { class: 'wrap au-inner stack' },
      el('header', { class: 'au-head' }, el('div', {},
        el('p', { class: 'au-eyebrow' }, 'Dein Partnerbereich'),
        el('h1', {}, 'Hallo ' + (A.me.name || '').split(' ')[0] + '!'),
        el('p', { class: 'au-sub' }, 'Verkauf das CAR CARE VALU Pflege-Abo und spare bei deinem MHL-Abo.'))),
      ...A.partnerPanel(d)));
  });
})();
