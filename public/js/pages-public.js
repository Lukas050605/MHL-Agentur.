'use strict';
(() => {
  const A = window.App, el = A.el;

  // ---------- Einstieg: Begrüßung → Anmelden/Registrieren → Auswahl ----------
  const homeFor = () => (!A.me ? '#/konto' : !A.me.role_chosen ? '#/rolle' : A.me.role === 'admin' ? '#/verwaltung' : A.me.role === 'betrieb' ? '#/auftritt' : A.me.role === 'partner' ? '#/partnerbereich' : '#/start');
  A.homeFor = homeFor;

  A.route('/', () => {
    if (A.me) { A.go(homeFor()); return el('div'); }
    return A.route.welcome();
  });
  A.route.welcome = () => {
    document.body.classList.add('fullscreen');
    const words = 'Herzlich willkommen bei'.split(' ');
    let i = 0;
    const line1 = el('span', { class: 'w-line' }, words.map((w) => el('span', { class: 'w-word', 'data-i': String(i++) }, w)));
    line1.querySelectorAll('.w-word').forEach((s) => s.classList.add('d' + s.dataset.i));
    const go = () => { clearTimeout(timer); A.go('#/wege'); };
    const timer = setTimeout(go, 5200);
    // Wer die Seite verlässt (z. B. über einen Link), soll nicht später umgeleitet werden
    window.addEventListener('hashchange', () => clearTimeout(timer), { once: true });
    const layer = (k) => el('img', { class: 'wl wl-' + k, src: '/img/logo-' + k + '.webp', alt: '', width: 1086, height: 362, decoding: 'async' });
    return el('section', { class: 'welcome', 'aria-label': 'Begrüßung' },
      el('div', { class: 'welcome-glow', 'aria-hidden': 'true' }),
      el('h1', { class: 'welcome-title' }, line1,
        el('span', { class: 'w-logo', role: 'img', 'aria-label': 'MHL Agentur' },
          layer('linie'), layer('mhl'), layer('agentur'), layer('stern'), el('span', { class: 'wl-shine', 'aria-hidden': 'true' }))),
      el('p', { class: 'welcome-sub' }, 'Aufbereitung mobil, in der Halle & Lackschäden'),
      el('button', { class: 'btn primary welcome-btn', type: 'button', onclick: go }, 'Los geht’s'));
  };

  // Zwei Wege: Dienstleister oder Kunde (nach der Begrüßung, vor der Anmeldung)
  A.route('/wege', () => {
    if (A.me) { A.go(homeFor()); return el('div'); }
    document.body.classList.add('fullscreen');
    const leave = () => document.body.classList.remove('fullscreen');
    const card = (n, rolle, img, alt, title, text, cta) => el('a', { class: 'weg-card d' + n, href: '#/konto?tab=registrieren&rolle=' + rolle, onclick: leave },
      el('span', { class: 'weg-img' }, el('img', { src: img, alt, width: 738, height: 355, decoding: 'async' })),
      el('span', { class: 'weg-body' },
        el('span', { class: 'weg-title' }, title),
        el('span', { class: 'weg-text' }, text),
        el('span', { class: 'weg-btn' }, cta, el('span', { class: 'weg-arrow', 'aria-hidden': 'true' }, '→'))));
    return el('section', { class: 'wege', 'aria-labelledby': 'wegeTitel' },
      el('div', { class: 'wege-glow', 'aria-hidden': 'true' }),
      el('div', { class: 'wege-brand' }, el('img', { src: '/img/logo.webp', alt: 'MHL Agentur', width: 1086, height: 362, class: 'wege-logo' }), el('small', {}, 'Autopflege & Lackschäden')),
      el('h1', { id: 'wegeTitel', class: 'wege-title' }, 'Wie können wir dir helfen?'),
      el('p', { class: 'wege-sub' }, 'Autopflege und ', el('b', {}, 'Lackschäden'), '. Die passenden Profis an ', el('b', {}, 'deiner Seite'), '.'),
      el('div', { class: 'wege-cards' },
        card(1, 'betrieb', '/img/weg-dienstleister.jpg', 'Aufbereiter poliert den Lack eines schwarzen Autos in der Halle', 'Ich bin Dienstleister', 'Neue Kunden finden und passende Aufträge erhalten.', 'Als Dienstleister starten'),
        card(2, 'kunde', '/img/weg-kunde.jpg', 'Zufriedene Kundin vor ihrem frisch gepflegten Auto', 'Ich suche eine Dienstleistung', 'Den passenden Profi für dein Fahrzeug finden.', 'Dienstleistung finden')),
      el('p', { class: 'wege-areas' }, el('span', {}, 'Mobile Autopflege'), el('span', {}, 'Aufbereitung in der Halle'), el('span', {}, 'Lackschäden')),
      el('p', { class: 'wege-login' }, 'Schon registriert? ', el('a', { href: '#/konto?tab=anmelden', onclick: leave }, 'Anmelden'), ' · Autohaus, Fuhrpark oder Leasing? ', el('a', { href: '#/b2b', onclick: leave }, 'Für Firmen'), ' · Gut im Verkaufen? ', el('a', { href: '#/partner', onclick: leave }, 'Partner werden')));
  });

  // Anmelden / Registrieren auf einer Seite
  A.route('/konto', (_, q) => {
    if (A.me) { A.go(homeFor()); return el('div'); }
    const tab = q.get('tab') === 'anmelden' ? 'anmelden' : 'registrieren';
    const next = q.get('next');
    const rolle = { kunde: 'kunde', betrieb: 'betrieb', partner: 'partner' }[q.get('rolle')] || '';
    const ref = A.refCode();
    const refBox = el('div');
    if (ref && tab !== 'anmelden') A.get('/api/partner/check?code=' + encodeURIComponent(ref)).then((r) => { if (r.valid) refBox.replaceChildren(A.alert('ok', 'Du wurdest von ', el('b', {}, r.name), ' zu MHL eingeladen.')); }).catch(() => {});
    const msg = el('div');
    const tabs = el('div', { class: 'tabs', role: 'tablist' },
      ['registrieren', 'anmelden'].map((t) => el('button', { role: 'tab', type: 'button', 'aria-selected': t === tab ? 'true' : 'false', class: t === tab ? 'on' : '',
        onclick: () => A.go('#/konto?tab=' + t + (next ? '&next=' + encodeURIComponent(next) : '') + (rolle ? '&rolle=' + rolle : '')) }, t === 'anmelden' ? 'Anmelden' : 'Registrieren')));
    let form;
    if (tab === 'anmelden') {
      form = el('form', { class: 'stack', novalidate: true },
        A.field('E-Mail', A.input('email', '', { type: 'email', autocomplete: 'email', required: true })),
        A.field('Passwort', A.input('password', '', { type: 'password', autocomplete: 'current-password', required: true })),
        msg, el('button', { class: 'btn primary', type: 'submit' }, 'Anmelden'),
        el('p', { class: 'small muted' }, 'Passwort vergessen? Die automatische Zurücksetzung per E-Mail ist noch nicht aktiv. Bitte wende dich an die Agentur.'));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try { await A.post('/api/auth/login', A.formData(form)); await A.loadMe(); A.go(A.me.role_chosen && next ? next : homeFor()); }
        catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
      });
    } else if (rolle === 'partner') {
      // Anmeldung als Vertriebspartner (mit Gewerbe)
      form = el('form', { class: 'stack', novalidate: true },
        el('div', { class: 'form-grid' },
          A.field('Dein Name', A.input('name', '', { autocomplete: 'name', required: true })),
          A.field('Name deines Gewerbes', A.input('company_name', '', { autocomplete: 'organization', required: true, placeholder: 'z. B. Müller Vertrieb' }))),
        el('div', { class: 'form-grid' },
          A.field('E-Mail', A.input('email', '', { type: 'email', autocomplete: 'email', required: true })),
          A.field('Telefonnummer', A.input('phone', '', { type: 'tel', autocomplete: 'tel', required: true }))),
        A.field('Passwort', A.input('password', '', { type: 'password', autocomplete: 'new-password', minlength: 10, required: true }), 'Mindestens 10 Zeichen'),
        A.checkbox('trade_confirmed', 'Ich habe ein angemeldetes Gewerbe.', false),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'accept_terms' }), el('span', {}, 'Ich habe die ', el('a', { href: '#/rechtliches/vermittlungsbedingungen', target: '_blank' }, 'Vermittlungsbedingungen'), ' und die ', el('a', { href: '#/rechtliches/datenschutz', target: '_blank' }, 'Datenschutzinformationen'), ' gelesen.')),
        msg, el('button', { class: 'btn primary', type: 'submit' }, 'Als Vertriebspartner registrieren'));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const f = A.formData(form);
        if (!f.trade_confirmed) { msg.replaceChildren(A.alert('err', 'Vertriebspartner brauchen ein angemeldetes Gewerbe.')); return; }
        try { await A.post('/api/auth/register', { ...f, role: 'partner', ref }); await A.loadMe(); A.go('#/partnerbereich'); }
        catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
      });
    } else if (rolle === 'betrieb') {
      // Anmeldeformular für Dienstleister
      const m = A.meta;
      const radius = el('div', {}, A.field('Wie weit fährst du? Umkreis in km', A.input('mobile_radius_km', '30', { type: 'number', min: 1, max: 300, inputmode: 'numeric' })));
      form = el('form', { class: 'stack', novalidate: true },
        el('h2', {}, 'Über dich'),
        el('div', { class: 'form-grid' },
          A.field('Dein Name', A.input('name', '', { autocomplete: 'name', required: true }), 'Ansprechpartner, nicht öffentlich'),
          A.field('Name deines Auftritts', A.input('company_name', '', { autocomplete: 'organization', required: true, placeholder: 'z. B. Glanzwerk Wetterau' }), 'So sehen dich Kunden in Suche und Ranking')),
        A.radios('provider_type', m.providerTypes, '', 'Du bist …', { einzelperson: 'Du arbeitest allein', team: 'Ihr seid ein kleines Team', unternehmen: 'Betrieb mit Angestellten' }),
        el('h2', {}, 'Wo und was'),
        el('div', { class: 'form-grid' },
          A.field('PLZ', A.input('plz', '', { inputmode: 'numeric', maxlength: 5, autocomplete: 'postal-code', required: true })),
          A.field('Ort', A.input('city', '', { autocomplete: 'address-level2', required: true }))),
        el('fieldset', {}, el('legend', {}, 'Wo arbeitest du?'), el('div', { class: 'stack tight' }, A.checkbox('mobile', 'Mobil beim Kunden', true), radius, A.checkbox('workshop', 'In meiner Halle / Werkstatt', false))),
        A.checks('services', A.serviceOptions(), [], 'Welche Leistungen bietest du an?', '(mehrere möglich)'),
        el('p', { class: 'small muted' }, 'Fehlt etwas? Nach der Anmeldung legst du unter „Meine Leistungen“ eigene Kategorien an und ergänzt Beschreibung und „ab“-Preis.'),
        el('h2', {}, 'Zugang'),
        el('div', { class: 'form-grid' },
          A.field('E-Mail', A.input('email', '', { type: 'email', autocomplete: 'email', required: true })),
          A.field('Telefonnummer', A.input('phone', '', { type: 'tel', autocomplete: 'tel', required: true }), 'Nicht öffentlich. Nur Kunden, die dich beauftragen, bekommen sie.')),
        A.field('Passwort', A.input('password', '', { type: 'password', autocomplete: 'new-password', minlength: 10, required: true }), 'Mindestens 10 Zeichen'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'accept_terms' }), el('span', {}, 'Ich habe die ', el('a', { href: '#/rechtliches/vermittlungsbedingungen', target: '_blank' }, 'Vermittlungsbedingungen'), ' und die ', el('a', { href: '#/rechtliches/datenschutz', target: '_blank' }, 'Datenschutzinformationen'), ' gelesen.')),
        el('p', { class: 'small muted' }, 'Keine Provision. Nach dem Start wählst du eines von drei Abos (Basis, Exklusiv, B2B) – in der Gründerphase kostenlos oder vergünstigt. ', el('a', { href: '#/abos', target: '_blank' }, 'Abos ansehen'), ' · ', el('a', { href: '#/wege' }, 'Doch als Kunde registrieren?')),
        msg, el('button', { class: 'btn primary', type: 'submit' }, 'Als Dienstleister registrieren'));
      const sync = () => { radius.hidden = !A.formData(form).mobile; };
      form.addEventListener('change', sync); sync();
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const f = A.formData(form);
        const need = [['name', 'Bitte deinen Namen angeben'], ['company_name', 'Bitte den Namen deines Auftritts angeben'], ['provider_type', 'Bitte wählen: Einzelperson, Team oder Unternehmen'], ['plz', 'Bitte die PLZ angeben'], ['city', 'Bitte den Ort angeben'], ['email', 'Bitte deine E-Mail angeben'], ['phone', 'Bitte deine Telefonnummer angeben'], ['password', 'Bitte ein Passwort wählen']].find(([k]) => !f[k]);
        if (need) { msg.replaceChildren(A.alert('err', need[1])); return; }
        if (!f.mobile && !f.workshop) { msg.replaceChildren(A.alert('err', 'Bitte angeben, ob du mobil, in der Halle oder beides arbeitest.')); return; }
        if (!(f.services || []).length) { msg.replaceChildren(A.alert('err', 'Bitte mindestens eine Leistung auswählen.')); return; }
        try { await A.post('/api/auth/register', { ...f, role: 'betrieb', provider_form: true, ref }); await A.loadMe(); A.go('#/auftritt'); }
        catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
      });
    } else {
      form = el('form', { class: 'stack', novalidate: true },
        A.field('Name', A.input('name', '', { autocomplete: 'name', required: true })),
        A.field('E-Mail', A.input('email', '', { type: 'email', autocomplete: 'email', required: true, placeholder: 'z. B. name@gmail.com' })),
        A.field('Telefonnummer', A.input('phone', '', { type: 'tel', autocomplete: 'tel', required: true, placeholder: 'z. B. 0170 1234567' }), 'Nicht öffentlich. Nur dein späterer Vertragspartner bekommt sie.'),
        A.field('Passwort', A.input('password', '', { type: 'password', autocomplete: 'new-password', minlength: 10, required: true }), 'Mindestens 10 Zeichen'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'accept_terms' }), el('span', {}, 'Ich habe die ', el('a', { href: '#/rechtliches/vermittlungsbedingungen', target: '_blank' }, 'Vermittlungsbedingungen'), ' und die ', el('a', { href: '#/rechtliches/datenschutz', target: '_blank' }, 'Datenschutzinformationen'), ' gelesen.')),
        rolle ? el('p', { class: 'small muted' }, 'Du registrierst dich als ', el('b', {}, rolle === 'betrieb' ? 'Dienstleister' : 'Kunde'), '. ', el('a', { href: '#/wege' }, 'Ändern')) : null,
        msg, el('button', { class: 'btn primary', type: 'submit' }, 'Kostenlos registrieren'));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const f = A.formData(form);
        if (!f.phone || f.phone.replace(/\D/g, '').length < 6) { msg.replaceChildren(A.alert('err', 'Bitte gib deine Telefonnummer an.')); return; }
        if (rolle) f.role = rolle;
        if (ref) f.ref = ref;
        try {
          await A.post('/api/auth/register', f); await A.loadMe();
          if (rolle) A.go(rolle === 'betrieb' ? '#/profil' : (next && next.startsWith('#/anfrage') ? next : '#/start'));
          else A.go('#/rolle' + (next ? '?next=' + encodeURIComponent(next) : ''));
        }
        catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
      });
    }
    return A.page(el('div', { class: 'narrow stack' },
      el('h1', {}, tab === 'anmelden' ? 'Willkommen zurück' : rolle === 'betrieb' ? 'Als Dienstleister anmelden' : rolle === 'partner' ? 'Vertriebspartner werden' : 'Konto anlegen'),
      refBox,
      el('p', { class: 'muted' }, 'MHL-Agentur. – kostenlos für Kunden, keine Provision für Betriebe.'),
      el('div', { class: 'card pad-lg stack' }, tabs, form)));
  });
  A.route('/anmelden', (_, q) => { A.go('#/konto?tab=anmelden' + (q.get('next') ? '&next=' + encodeURIComponent(q.get('next')) : '')); return el('div'); });
  A.route('/registrieren', (_, q) => { A.go('#/konto?tab=registrieren' + (q.get('next') ? '&next=' + encodeURIComponent(q.get('next')) : '')); return el('div'); });

  // Auswahl nach der Registrierung
  A.route('/rolle', async (_, q) => {
    if (!A.me) { A.go('#/konto'); return el('div'); }
    if (A.me.role_chosen) { A.go(homeFor()); return el('div'); }
    const msg = el('div');
    const pick = (role) => async () => {
      try {
        await A.post('/api/auth/choose-role', { role });
        await A.loadMe();
        const next = q.get('next');
        A.go(role === 'betrieb' ? '#/profil' : (next && next.startsWith('#/anfrage') ? next : '#/start'));
      } catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    };
    const card = (role, icon, title, text, list) => el('button', { type: 'button', class: 'role-card', onclick: pick(role) },
      el('span', { class: 'icon' }, A.icon(icon)), el('span', { class: 'role-title' }, title), el('span', { class: 'muted' }, text),
      el('ul', { class: 'small' }, list.map((x) => el('li', {}, x))), el('span', { class: 'btn primary' }, 'Weiter als ' + (role === 'kunde' ? 'Kunde' : 'Profi')));
    return A.page(el('div', { class: 'stack' },
      el('h1', {}, `Hallo ${A.me.name}, was möchtest du tun?`),
      el('div', { class: 'grid' },
        card('kunde', 'car', 'Ich suche einen Profi', 'Für mein Auto: Reinigung, Aufbereitung oder Lackschaden.', ['Kostenlos Anfrage stellen', 'Angebote vergleichen', 'Fahrzeuge & letzte Reinigung im Profil']),
        card('betrieb', 'brush', 'Ich bin der Profi', 'Aufbereiter, Lackierer oder Smart-Repair-Betrieb – mobil oder mit Halle.', ['Kostenloses Firmenprofil', 'Passende Aufträge finden', 'Kalender & Aufträge im Dashboard'])),
      msg,
      el('p', { class: 'small muted' }, 'Die Auswahl gilt für dieses Konto. Ändern kann sie später nur die Agentur.')));
  });

  // ---------- Infoseite (frühere Startseite) ----------
  A.route('/so-funktionierts', () => {
    const area = (key, icon, eyebrow, title, text, cta) => el('a', { class: 'card pad-lg', href: '#/anfrage/neu?bereich=' + key },
      el('span', { class: 'icon' }, A.icon(icon)), el('span', { class: 'eyebrow' }, eyebrow), el('h3', {}, title), el('span', { class: 'muted' }, text), el('strong', { class: 'small' }, cta + ' →'));
    const step = (n, t, d) => el('div', { class: 'card stack' }, el('span', { class: 'step-no' }, n), el('h3', {}, t), el('p', { class: 'muted' }, d));
    const bp = A.meta.commissionBp;
    return el('div', {},
      el('section', { class: 'hero' }, el('div', { class: 'wrap' },
        el('div', { class: 'kicker' }, 'Mobil · In der Halle · Lackschäden'),
        el('h1', {}, 'Dein Auto. Der passende Profi.'),
        el('p', { class: 'lead' }, 'Mobile Autopflege, Aufbereitung in der Werkstatt und Hilfe bei Lackschäden. Stelle kostenlos eine Anfrage und finde den passenden Betrieb.'),
        el('div', { class: 'row' }, el('a', { class: 'btn primary', href: '#/anfrage/neu' }, 'Kostenlos Auftrag einstellen'), el('a', { class: 'btn onDark', href: '#/auftraege' }, 'Aufträge finden')),
        el('p', { class: 'note' }, 'Die Vermittlung ist für Kunden kostenlos. Die Aufbereitung oder Reparatur selbst kostet den vereinbarten Angebotspreis.'))),
      el('section', { class: 'block' }, el('div', { class: 'wrap' },
        el('h2', {}, 'Was brauchst du?'),
        el('p', { class: 'muted' }, 'Wähle einen Bereich. Wo gearbeitet wird – bei dir oder beim Betrieb – legst du in der Anfrage fest.'),
        el('div', { class: 'grid' },
          area('mobil', 'pin', 'A · Mobil', 'Mobile Aufbereitung', 'Der Dienstleister kommt zu dir oder zu einem vereinbarten Standort.', 'Anfrage starten'),
          area('halle', 'hall', 'B · Beim Betrieb', 'Aufbereitung in Halle / Werkstatt', 'Du bringst dein Fahrzeug zum Betrieb.', 'Anfrage starten'),
          area('lack', 'brush', 'C · Fachbetrieb', 'Lackschäden & Smart Repair', 'Beschreibe den Schaden und erhalte Angebote geeigneter Fachbetriebe. Ob mobil repariert werden kann, bestätigt der Betrieb.', 'Schaden beschreiben')))),
      el('section', { class: 'block' }, el('div', { class: 'wrap' },
        el('h2', {}, "So funktioniert's"),
        el('div', { class: 'grid g4' },
          step('1', 'Anfrage einstellen', 'Leistung, Fahrzeug, Ort und Zeitraum angeben. Fotos sind freiwillig.'),
          step('2', 'Angebote vergleichen', 'Betriebe nennen Endpreis, Leistungsumfang, Ausführungsort und Termin. Deine Kontaktdaten bleiben verborgen.'),
          step('3', 'Betrieb beauftragen', 'Der Vertrag kommt zwischen dir und dem Betrieb zustande. Erst dann werden Kontaktdaten ausgetauscht.'),
          step('4', 'Abschluss bestätigen', 'Du bezahlst direkt beim Betrieb. Beide Seiten bestätigen Durchführung und Zahlung.')))),
      A.meta.commissionEnabled ?       el('section', { class: 'block' }, el('div', { class: 'wrap' }, el('div', { class: 'card pad-lg layout' },
        el('div', { class: 'main stack' },
          el('h2', {}, 'Transparente Provision'),
          el('p', {}, el('b', {}, 'Für Kunden: '), 'Die Vermittlung ist kostenlos. Es gibt keine Vermittlungsgebühr. Du zahlst nur den vereinbarten Angebotspreis an den Betrieb.'),
          el('p', {}, el('b', {}, 'Für Betriebe: '), `Profil, Ansehen von Anfragen und Angebote sind kostenlos, ohne Monatsgebühr. Nur für einen über die Plattform vermittelten, ausgeführten und bezahlten Auftrag berechnen wir ${A.pct(bp)} Provision auf den Netto-Auftragswert.`),
          el('p', { class: 'muted' }, 'Keine Provision auf abgelehnte oder stornierte Aufträge.')),
        el('aside', { class: 'calc', 'aria-label': 'Rechenbeispiel' },
          el('p', { class: 'eyebrow' }, 'Rechenbeispiel (15 %)'),
          el('div', {}, el('span', {}, 'Kundenpreis inkl. 19 % USt.'), el('b', {}, '119,00 €')),
          el('div', {}, el('span', {}, 'Netto-Auftragswert'), el('b', {}, '100,00 €')),
          el('div', {}, el('span', {}, 'Provision 15 %'), el('b', {}, '15,00 €')),
          el('div', { class: 'muted' }, el('span', {}, 'ggf. zzgl. 19 % USt. auf die Provision'), el('span', {}, '2,85 €')),
          el('div', { class: 'sum' }, el('span', {}, 'Beim Betrieb verbleiben netto'), el('span', {}, '85,00 €')))))) : el('section', { class: 'block' }, el('div', { class: 'wrap stack' },
        el('h2', {}, 'Fair für beide Seiten'),
        el('p', {}, el('b', {}, 'Für Kunden: '), 'Die Vermittlung ist kostenlos. Du zahlst nur den vereinbarten Angebotspreis an den Betrieb.'),
        el('p', {}, el('b', {}, 'Für Betriebe: '), 'Keine Provision. Ein festes Monats-Abo – Basis, Exklusiv mit Gebietsschutz oder B2B für Firmenaufträge. Dein ganzer Auftragswert bleibt bei dir.'),
        el('div', {}, el('a', { class: 'btn primary', href: '#/abos' }, 'Abos für Betriebe ansehen')))),
      el('section', { class: 'band' }, el('div', { class: 'wrap block row between' },
        el('div', { class: 'narrow' }, el('h2', {}, 'Du bist Aufbereiter oder Lackierer?'),
          el('p', {}, 'Unternehmensprofil anlegen, mobil, stationär oder beides angeben und passende Anfragen ansehen. Keine Provision, festes Abo.')),
        el('a', { class: 'btn dark', href: A.me ? '#/auftraege' : '#/konto' }, A.me ? 'Aufträge finden' : 'Kostenlos registrieren'))));
  });

  // ---------- Öffentliches Betriebsprofil ----------
  A.companyBadges = (c) => el('div', { class: 'stack' },
    el('div', { class: 'chips' },
      c.mobile ? el('span', { class: 'chip green' }, `Mobil${c.mobile_radius_km ? ' bis ' + c.mobile_radius_km + ' km' : ''}`) : null,
      c.workshop ? el('span', { class: 'chip purple' }, 'Halle / Werkstatt') : null,
      c.vat_mode === 'klein' ? el('span', { class: 'chip' }, 'Kleinunternehmer (§ 19 UStG, laut Selbstauskunft)') : null),
    c.verified.length
      ? el('div', { class: 'chips' }, c.verified.map((v) => el('span', { class: 'chip green' }, `✓ Geprüft durch die Agentur: ${{ gewerbe: 'Gewerbenachweis', versicherung: 'Versicherungsnachweis', sonstiges: 'Nachweis' }[v.kind]} (${A.date(v.checked_at)})`)))
      : el('p', { class: 'small muted' }, 'Noch keine Nachweise durch die Agentur geprüft.'));

  A.route('/firma/:id', async ({ id }) => {
    const [{ company: c }, { reviews }] = await Promise.all([A.get('/api/companies/' + encodeURIComponent(id)), A.get('/api/companies/' + encodeURIComponent(id) + '/reviews')]);
    const own = A.me && A.company && A.company.id === c.id;
    return A.page(el('div', { class: 'stack narrow' },
      own ? A.alert('info', 'So sehen Kunden dein Portfolio. ', el('a', { href: '#/auftritt?seite=portfolio' }, 'Portfolio bearbeiten')) : null,
      el('h1', { class: 'sr' }, c.name),
      A.profileCard(c),
      c.description ? el('div', { class: 'card' }, el('h2', {}, 'Über ' + c.name), el('p', { class: 'pre' }, c.description)) : null,
      el('div', { class: 'card stack' }, el('h2', {}, 'Leistungen & Einsatzgebiet'), A.serviceDetailList(c),
        el('p', { class: 'small muted' }, [c.mobile ? `Mobil im Umkreis von ${c.mobile_radius_km || '?'} km um ${c.city} (PLZ ${c.plz_area})` : null, c.workshop ? 'Arbeiten in der eigenen Halle/Werkstatt' : null].filter(Boolean).join(' · '))),
      ...A.portfolioBlocks(c),
      el('section', { class: 'card stack' }, el('h2', {}, 'Kundenbewertungen'), A.ratingLine(c.rating, true), A.reviewList(reviews)),
      A.companyBadges(c),
      el('div', { class: 'card stack' }, el('h3', {}, 'Selbstauskunft des Betriebs'), el('p', { class: 'small muted' }, 'Diese Angaben wurden vom Betrieb selbst gemacht und von der Agentur nicht geprüft, sofern oben kein Prüfvermerk steht.'),
        el('p', {}, el('b', {}, 'Versicherung: '), c.self_declared.insurance || 'keine Angabe'),
        el('p', {}, el('b', {}, 'Gewerbliche Tätigkeit: '), c.self_declared.trade || 'keine Angabe')),
      el('div', {}, el('button', { class: 'link small', onclick: () => A.reportDialog('company', c.id) }, 'Profil melden'))));
  });

  A.reportDialog = (type, id) => {
    if (!A.me) { A.go('#/anmelden?next=' + encodeURIComponent(location.hash)); return; }
    const ta = el('textarea', { name: 'reason', required: true });
    const msg = el('div');
    const d = A.dialog('Inhalt melden', [A.field('Was ist das Problem?', ta), msg, el('div', { class: 'row' },
      el('button', { class: 'btn primary', onclick: async () => { try { await A.post('/api/reports', { target_type: type, target_id: id, reason: ta.value }); d.close(); A.toast('Danke, die Meldung wurde an die Agentur übermittelt.'); } catch (e) { msg.replaceChildren(A.alert('err', e.message)); } } }, 'Melden'),
      el('button', { class: 'btn ghost', onclick: () => d.close() }, 'Abbrechen'))]);
  };

  // ---------- Rechtliches (Entwürfe) ----------
  const M = (t) => el('span', { class: 'missing' }, `[FEHLT: ${t}]`);
  const draft = () => el('div', { class: 'draft' }, el('b', {}, 'Entwurf – rechtlich prüfen lassen. '), 'Dieser Text ist eine Vorlage und keine Rechtsberatung. Fehlende Angaben sind markiert. Vor dem Livegang durch eine Rechtsanwältin oder einen Rechtsanwalt prüfen lassen.');
  const legal = {
    impressum: () => [el('h1', {}, 'Impressum'), draft(),
      el('h2', {}, 'Angaben gemäß § 5 DDG'),
      el('p', {}, 'MHL Agentur – Aufbereitung mobil, in der Halle & Lackschäden'),
      el('p', {}, 'Inhaber/in bzw. vertretungsberechtigte Person: ', M('vollständiger Name')), el('p', {}, 'Rechtsform: ', M('z. B. Einzelunternehmen, GmbH')),
      el('p', {}, 'Anschrift: ', M('ladungsfähige Anschrift')), el('p', {}, 'E-Mail: ', M('E-Mail-Adresse'), ' · Telefon: ', M('Telefonnummer')),
      el('p', {}, 'Umsatzsteuer-ID gemäß § 27a UStG: ', M('USt-IdNr., falls vorhanden')), el('p', {}, 'Handelsregister: ', M('Registergericht und Nummer, falls eingetragen')),
      el('h2', {}, 'Verbraucherstreitbeilegung'), el('p', {}, 'Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen. ', M('prüfen, ob diese Aussage zutrifft'))],
    datenschutz: () => [el('h1', {}, 'Datenschutzinformationen'), draft(),
      el('h2', {}, '1. Verantwortlicher'), el('p', {}, M('Name und Anschrift des Verantwortlichen, Kontakt')),
      el('h2', {}, '2. Welche Daten wir verarbeiten'),
      el('p', {}, 'Konto: Name, E-Mail, Passwort (nur als Hash gespeichert), optional Telefon. Anfragen: Fahrzeug, Leistung, PLZ/Ort, optionale genaue Anschrift, Beschreibung, optionale Fotos. Betriebe: Firmendaten, Kontaktdaten, Leistungen, Nachweise. Aufträge: Angebote, Status, Bestätigungen, Provisionsdaten.'),
      el('h2', {}, '3. Zwecke und Rechtsgrundlagen'),
      el('p', {}, 'Vermittlung und Durchführung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO); gesetzliche Aufbewahrungspflichten für Abrechnungsdaten (Art. 6 Abs. 1 lit. c DSGVO); Missbrauchsabwehr und Sicherheit (Art. 6 Abs. 1 lit. f DSGVO).'),
      el('h2', {}, '4. Weitergabe'),
      el('p', {}, 'In der öffentlichen Auftragsübersicht erscheinen keine Namen, E-Mail-Adressen, Telefonnummern oder genauen Anschriften, sondern nur ein ungefährer Standort (PLZ-Bereich und Ort). Kontaktdaten erhalten ausschließlich die Beteiligten eines verbindlich vergebenen Auftrags, und zwar nur zu dessen Durchführung. Fotos sind nur für angemeldete Betriebe sichtbar; Metadaten wie GPS-Koordinaten werden beim Hochladen entfernt.'),
      el('h2', {}, '5. Hosting und Auftragsverarbeiter'), el('p', {}, M('Hosting-Anbieter, Serverstandort, Auftragsverarbeitungsvertrag')),
      el('h2', {}, '6. Speicherdauer'), el('p', {}, M('Löschfristen festlegen, z. B. Anfragen ohne Auftrag nach X Monaten; Abrechnungsdaten 8 bzw. 10 Jahre gemäß HGB/AO')),
      el('h2', {}, '7. Cookies'), el('p', {}, 'Wir verwenden ausschließlich ein technisch notwendiges Sitzungs-Cookie für die Anmeldung. Keine Analyse- oder Werbe-Cookies, keine externen Schriftarten.'),
      el('h2', {}, '8. Deine Rechte'), el('p', {}, 'Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit, Widerspruch sowie Beschwerde bei einer Aufsichtsbehörde. ', M('zuständige Aufsichtsbehörde'))],
    vermittlungsbedingungen: () => [el('h1', {}, 'Vermittlungsbedingungen'), draft(),
      el('h2', {}, '1. Rolle der Agentur'), el('p', {}, 'Die MHL Agentur betreibt eine Plattform, über die Kundinnen und Kunden Anfragen einstellen und Betriebe Angebote abgeben können. Die Agentur ist ausschließlich Vermittlerin. Verträge über Fahrzeugaufbereitung oder Reparatur kommen direkt zwischen dem Kunden und dem ausführenden Betrieb zustande. Die Agentur wird nicht Vertragspartei dieser Verträge und schuldet weder die Durchführung noch einen bestimmten Erfolg.'),
      el('h2', {}, '2. Kosten für Kunden'), el('p', {}, 'Die Nutzung der Plattform und die Vermittlung sind für Kunden kostenlos. Für die Leistung selbst zahlt der Kunde den im angenommenen Angebot genannten Endpreis direkt an den Betrieb.'),
      el('h2', {}, '3. Kosten für Betriebe'), A.meta.commissionEnabled
        ? el('p', {}, 'Profil, Ansehen von Anfragen und Abgabe von Angeboten sind kostenlos; es gibt keine Monatsgebühr. Für jeden über die Plattform vermittelten, ausgeführten und bezahlten Auftrag schuldet der Betrieb der Agentur eine Provision auf den Netto-Auftragswert. Maßgeblich ist der bei Angebotsabgabe angezeigte und gespeicherte Provisionssatz, zuzüglich gesetzlicher Umsatzsteuer, soweit diese anfällt. Für abgelehnte, stornierte oder vollständig erstattete Aufträge fällt keine Provision an. ', M('Zahlungsziel, Rechnungsstellung, Umgang mit Teilerstattungen prüfen'))
        : el('p', {}, 'Betriebe zahlen keine Provision auf vermittelte Aufträge. Die Nutzung der Plattform für Betriebe erfolgt über ein Abo (Basis, Exklusiv oder B2B) zum jeweils vereinbarten monatlichen Preis. Leistungsumfang, Preis und Mindestlaufzeit ergeben sich aus der Abo-Übersicht zum Zeitpunkt des Abschlusses. ', M('Abo-Bedingungen: Preise, Mindestlaufzeit, Kündigungsfrist, Zahlungsweise, Gebietsschutz-Regeln bei Exklusiv, Gründerphase')),
      el('h2', {}, '4. Angebote'), el('p', {}, 'Angebote müssen den Leistungsumfang, den Ausführungsort, Termin oder Zeitfenster, den Endpreis für den Kunden einschließlich anfallender Steuern und enthaltener Anfahrtskosten sowie die geschätzte Dauer enthalten. Zusatzleistungen sind nur geschuldet, wenn sie ausdrücklich benannt und vereinbart sind. Fotos ersetzen keine Begutachtung. Eine mobile Lackreparatur gilt erst als möglich, wenn der Fachbetrieb dies im Angebot bestätigt.'),
      el('h2', {}, '5. Bestätigung und Klärung'), el('p', {}, 'Nach Abschluss bestätigen Betrieb und Kunde getrennt die Durchführung und den gezahlten Betrag. Bei abweichenden Angaben prüft die Agentur den Vorgang manuell.'),
      el('h2', {}, '6. Haftung, Laufzeit, Kündigung, Gerichtsstand'), el('p', {}, M('durch Rechtsberatung zu ergänzen'))],
    verbraucherinformationen: () => [el('h1', {}, 'Verbraucherinformationen'), draft(),
      el('h2', {}, 'Wer ist mein Vertragspartner?'), el('p', {}, 'Für die Aufbereitung oder Reparatur ist dein Vertragspartner der Betrieb, dessen Angebot du annimmst. Name, Anschrift und Kontaktdaten des Betriebs siehst du vor der Annahme im Angebot und nach der Beauftragung vollständig in deinem Auftrag. Für die Nutzung der Plattform ist die MHL Agentur dein Vertragspartner (kostenlos).'),
      el('h2', {}, 'Wesentliche Eigenschaften und Preis'), el('p', {}, 'Leistungsumfang, Ausführungsort, Termin und der Gesamtpreis inklusive Steuern und Anfahrt stehen im Angebot. Für Kunden fällt keine Vermittlungsgebühr an.'),
      el('h2', {}, 'Zahlung'), el('p', {}, 'Du bezahlst direkt beim Betrieb auf dem mit ihm vereinbarten Weg. Über die Plattform werden derzeit keine Zahlungen abgewickelt.'),
      el('h2', {}, 'Widerrufsrecht'), el('p', {}, 'Ob und wie dir beim Vertrag mit dem Betrieb ein Widerrufsrecht zusteht (z. B. bei Fernabsatz oder außerhalb von Geschäftsräumen geschlossenen Verträgen), hängt vom Einzelfall ab. Der Betrieb ist verpflichtet, dich darüber zu informieren. ', M('Muster-Widerrufsbelehrung für Betriebe und Hinweis zum vorzeitigen Beginn der Dienstleistung durch Rechtsberatung erstellen lassen')),
      el('h2', {}, 'Beschwerden'), el('p', {}, 'Bei Problemen nutze im Auftrag die Funktion „Problem melden“. Die Agentur vermittelt, kann aber keine Leistung des Betriebs garantieren.')],
  };
  A.route('/rechtliches/:page', ({ page }) => {
    const f = legal[page];
    if (!f) throw new Error('Seite nicht gefunden');
    return A.page(el('article', { class: 'narrow legal stack' }, ...f()));
  });
})();
