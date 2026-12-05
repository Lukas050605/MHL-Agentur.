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

  // Öffentliche Seite „Partner werden“
  A.route('/partner', async () => {
    const info = await A.get('/api/partner/info');
    const isProvider = A.me && A.me.role === 'betrieb', isPartner = A.me && A.me.role === 'partner';
    const cta = isPartner ? el('a', { class: 'btn pp-go', href: '#/partnerbereich' }, 'Zu deinem Partnerbereich')
      : isProvider ? el('a', { class: 'btn pp-go', href: '#/auftritt?seite=partner' }, 'Deinen Werbe-Link holen')
        : el('a', { class: 'btn pp-go', href: '#/konto?tab=registrieren&rolle=partner' }, 'Jetzt Vertriebspartner werden »');
    return el('div', { class: 'pp' },
      el('section', { class: 'pp-top' }, el('div', { class: 'pp-top-glow', 'aria-hidden': 'true' }),
        el('div', { class: 'wrap pp-top-grid' },
          el('div', {},
            el('p', { class: 'b2b-kicker' }, 'MHL Partnerprogramm'),
            el('h1', {}, el('span', { class: 'b2b-l1' }, 'Gut im Verkaufen?'), el('span', { class: 'b2b-l2' }, 'Verkauf Valu-Abos – zahl bei MHL weniger.')),
            el('p', { class: 'b2b-lead' }, 'Empfiehl das ', el('b', {}, 'CAR CARE VALU Pflege-Abo'), ' – regelmäßige mobile Fahrzeugpflege für Privatkunden und Firmen. Für jeden aktiven Valu-Abo-Kunden, den du bringst, steigt dein Rabatt auf dein MHL-Abo – bis zu ', el('b', {}, (info.tiers.length ? info.tiers[info.tiers.length - 1].pct : 100) + ' %'), '.'),
            el('div', { class: 'row' }, cta)),
          el('div', { class: 'pp-stack', 'aria-hidden': 'true' }, info.tiers.slice().reverse().map((t, i) => el('div', { class: 'pp-stack-row d' + i }, el('b', {}, t.pct + ' %'), el('span', {}, `ab ${t.min} Valu-Kunde${t.min === 1 ? '' : 'n'}`)))))),
      el('section', { class: 'wrap pp-body stack' },
        el('p', { class: 'au-eyebrow' }, 'So funktioniert’s'),
        el('ol', { class: 'b2b-steps' },
          [['Link holen', 'Nach der Registrierung bekommst du deinen persönlichen Werbe-Link und Code.'], ['Valu-Abo empfehlen', 'Teil den Link mit Bekannten, Kunden und Firmen. Wer darüber das CAR CARE VALU Pflege-Abo anfragt, gehört zu dir.'], ['Rabatt sichern', 'Sobald dein Kunde sein Valu-Abo abschließt und die erste Zahlung da ist, zählt er für deine Rabattstufe bei MHL.']]
            .map(([t, d], i) => el('li', {}, el('span', { class: 'b2b-step-no' }, String(i + 1)), el('b', {}, t), el('span', {}, d)))),
        el('p', { class: 'au-eyebrow' }, 'Wer mitmachen kann'),
        el('div', { class: 'b2b-uc' },
          el('div', { class: 'b2b-uc-card' }, el('span', { class: 'b2b-uc-ico' }, ico(I.brush, 26)), el('b', {}, 'Dienstleister bei MHL'), el('span', {}, 'Du findest deinen Werbe-Link direkt in deinem Dienstleisterbereich unter „Partnerprogramm“.')),
          el('div', { class: 'b2b-uc-card' }, el('span', { class: 'b2b-uc-ico' }, ico(I.brief, 26)), el('b', {}, 'Vertriebspartner mit Gewerbe'), el('span', {}, 'Du machst selbst keine Aufbereitung, kennst aber viele Betriebe? Melde dich als Vertriebspartner an.'))),
        el('p', { class: 'au-eyebrow' }, 'Dein Rabatt gilt auf diese MHL-Abos'),
        el('div', { class: 'b2b-uc' }, info.plans.map((p) => el('a', { class: 'b2b-uc-card', href: '#/abos' }, el('span', { class: 'b2b-uc-ico' }, ico(I.tag, 26)), el('b', {}, p.name), el('span', {}, p.tagline || ''), el('span', { class: 'b2b-uc-try' }, p.active ? priceText(p) : 'Startet bald')))),
        el('div', { class: 'pp-valu card' }, el('div', {}, el('b', {}, 'Was du verkaufst: das CAR CARE VALU Pflege-Abo'), el('p', { class: 'muted' }, 'Alltagspflege statt teurer Einmal-Aufbereitung: Innenreinigung oder Innen + Außen im festen Rhythmus, mobil vor Ort in Limeshain und der Wetterau – für Privatkunden und Firmenflotten.')),
          el('a', { class: 'btn ghost', href: '#/valu' }, 'Valu-Seite ansehen')),
        el('p', { class: 'au-eyebrow' }, 'Gut zu wissen'),
        el('div', { class: 'pp-faq' },
          [['Wann zählt ein Kunde?', 'Sobald sein CAR CARE VALU Pflege-Abo abgeschlossen und die erste Zahlung eingegangen ist. Kündigt er, zählt er ab dann nicht mehr.'],
            ['Bekomme ich Geld ausgezahlt?', 'Nein. Du bekommst Rabatt auf dein MHL-Abo (Basis, Exklusiv oder B2B), gestaffelt nach der Anzahl aktiver Valu-Kunden, die du gebracht hast.'],
            ['Sehe ich die Daten meiner Kunden?', 'Du siehst Namen bzw. Firma, das gewählte Abo und den Stand. Kontaktdaten bleiben bei CAR CARE VALU.'],
            ['Brauche ich ein Gewerbe?', 'Als Vertriebspartner ja. Dienstleister bei MHL sind automatisch dabei.'],
            ['Wo sehe ich meinen Stand?', 'In deinem Partnerbereich: Werbe-Link, Rabattstufe und alle, die du geworben hast.']]
            .map(([q2, a]) => el('details', { class: 'card' }, el('summary', {}, q2), el('p', {}, a))))));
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
