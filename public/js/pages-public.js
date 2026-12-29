'use strict';
(() => {
  const A = window.App, el = A.el;

  // ---------- Einstieg: Begrüßung → Anmelden/Registrieren → Auswahl ----------
  const homeFor = () => (!A.me ? '#/konto' : !A.me.role_chosen ? '#/rolle' : A.me.role === 'admin' ? '#/verwaltung' : A.me.role === 'betrieb' ? (A.me.team_role === 'mitarbeiter' ? '#/meine-auftraege' : '#/heute') : A.me.role === 'partner' ? '#/partnerbereich' : '#/start');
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
    const timer = setTimeout(go, 3000);
    // Wer die Seite verlässt (z. B. über einen Link), soll nicht später umgeleitet werden
    window.addEventListener('hashchange', () => clearTimeout(timer), { once: true });
    return el('section', { class: 'welcome', 'aria-label': 'Begrüßung' },
      el('div', { class: 'welcome-glow', 'aria-hidden': 'true' }),
      el('h1', { class: 'welcome-title' }, line1,
        el('span', { class: 'w-logo', role: 'img', 'aria-label': 'MHL Agentur' },
          el('img', { class: 'wl', src: '/img/logo-schild.webp', alt: '', width: 720, height: 761, decoding: 'async' }), el('span', { class: 'wl-shine', 'aria-hidden': 'true' }))),
      el('div', { class: 'welcome-sub' }, A.slogan()),
      el('button', { class: 'btn primary welcome-btn', type: 'button', onclick: go }, 'Los geht’s'));
  };

  // Zwei Wege: Dienstleister oder Kunde (nach der Begrüßung, vor der Anmeldung)
  A.route('/wege', () => {
    if (A.me) { A.go(homeFor()); return el('div'); }
    document.body.classList.add('fullscreen');
    const leave = () => document.body.classList.remove('fullscreen');
    const ico = (d, box = 24) => { const x = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); for (const [k, v] of Object.entries({ viewBox: `0 0 ${box} ${box}`, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) x.setAttribute(k, v); x.innerHTML = d; return x; }; // nur eigene Icons
    const card = (n, href, img, title, text) => el('a', { class: 'st-card d' + n, href, onclick: leave },
      el('span', { class: 'st-pic' }, el('img', { src: img, alt: '', width: 616, height: 322, decoding: 'async' }), el('i', { class: 'st-gloss' }), el('i', { class: 'st-lamp' })),
      el('span', { class: 'st-body' }, el('span', {}, el('b', {}, title), el('span', { class: 'st-text' }, text)),
        el('span', { class: 'st-go' }, ico('<path d="M7 17L17 7M9 7h8v8"/>'))));
    const area = (d, t) => el('li', {}, ico(d), t);
    // Preisvergleich direkt auf der Startseite: Adresse eingeben und Preise ansehen, ohne Konto
    const vMsg = el('div', { 'aria-live': 'polite' });
    const vForm = el('form', { class: 'st-suche', novalidate: true },
      el('label', { for: 'st_plz' }, 'Preisvergleich in deiner Nähe'),
      el('div', {}, el('input', { type: 'text', name: 'plz', id: 'st_plz', maxlength: 160, autocomplete: 'postal-code', placeholder: 'Deine Adresse oder PLZ' }), el('button', { class: 'btn primary', type: 'submit' }, 'Preise vergleichen')), vMsg);
    vForm.addEventListener('submit', (ev) => { ev.preventDefault(); A.adresseSuchen(vForm, vMsg, (p) => { leave(); A.go('#/start?' + new URLSearchParams({ was: 'pflege', plz: p })); }); });
    return el('section', { class: 'st', 'aria-labelledby': 'wegeTitel' },
      el('header', { class: 'st-top' }, el('img', { src: '/img/logo-quer.webp', alt: 'MHL Agentur', width: 691, height: 210 }),
        el('nav', { 'aria-label': 'Weitere Bereiche' }, el('a', { class: 'st-link st-vgl', href: '#/start', onclick: leave }, 'Preisvergleich'), el('a', { class: 'st-link', href: '#/b2b', onclick: leave }, 'Für Firmen'), el('a', { class: 'st-link', href: '#/partner', onclick: leave }, 'Partner werden'),
          el('a', { class: 'st-login', href: '#/konto?tab=anmelden', onclick: leave }, ico('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'), 'Anmelden'))),
      el('div', { class: 'st-buehne' }, el('div', { class: 'st-gruss' }, A.fuchs('hallo', { label: 'Der MHL-Fuchs winkt zur Begrüßung' }), el('p', { class: 'st-blase' }, 'Hallo!')),
      el('div', { class: 'st-head' }, el('h1', { id: 'wegeTitel', 'aria-label': 'Wie können wir dir helfen?' }, 'Wie können wir dir helfen?'.split(' ').map((w, i) => [el(i === 4 ? 'em' : 'span', { class: 'sw' + i, 'aria-hidden': 'true' }, w), ' '])), el('p', {}, 'Du kennst den Preis, bevor jemand an dein Auto geht.'), vForm,
        el('ul', { class: 'st-plus' }, ['Preis vorher klar', 'Kostenlos anfragen', 'Kontakt geschützt', 'Echte Bewertungen'].map((t) => el('li', {}, ico('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), t))))),
      el('div', { class: 'st-cards' },
        card(1, '#/konto?tab=registrieren&rolle=betrieb', '/img/start-profi.webp', 'Ich bin Dienstleister', 'Neue Aufträge in meiner Nähe finden.'),
        card(2, '#/start', '/img/start-kunde.webp', 'Ich suche einen Profi', 'Preise in meiner Nähe vergleichen.')),
      el('ul', { class: 'st-areas' },
        area('<path d="M3 17v-3l2-1 2-4h8l3 4 2 1v3M3 17h18M6 17v2M18 17v2M7 13h10"/><path d="M20 3v4M18 5h4"/>', 'Mobile Autopflege'),
        area('<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-9h10v9M7 15h10M7 18h10"/>', 'Aufbereitung in der Halle'),
        area('<path d="M4 6h10v4H9l-2 10H4l2-10H4z"/><path d="M14 8h2M19 5h.01M19 8h.01M19 11h.01M22 3.5h.01M22 8h.01M22 12.5h.01"/>', 'Lackschäden')),
      el('div', { class: 'st-why' }, numbered(el('h2', {}, 'Dafür steht ', el('em', {}, 'MHL')), 'Vier Grundlagen, an die wir uns halten.', el('a', { class: 'btn primary', href: '#/start', onclick: leave }, 'Preise vergleichen'), [
        ['Vertrauen', 'Bewerten kann nur, wer wirklich einen Auftrag hatte. Deine Kontaktdaten bekommt nur der Betrieb, den du beauftragst.'],
        ['Klarheit', 'Gesamtpreis, Termin und Leistung stehen im Angebot, bevor jemand an dein Auto geht.'],
        ['Fairness', 'Anfragen kostet nichts. Unsere Vermittlung steht offen im Angebot. Und kein Betrieb kann sich Sterne kaufen.'],
        ['Einfachheit', 'Adresse eingeben und Preise vergleichen, ganz ohne Konto. Anmelden musst du dich erst zum Anfragen.']])),
      el('div', { class: 'st-marke' }, el('img', { src: '/img/logo-schild.webp', alt: 'MHL', width: 720, height: 761, loading: 'lazy' }), A.slogan()),
      el('nav', { class: 'st-foot', 'aria-label': 'Rechtliches' }, el('a', { href: '#/rechtliches/impressum', onclick: leave }, 'Impressum'), el('a', { href: '#/rechtliches/datenschutz', onclick: leave }, 'Datenschutz')));
  });

  // Anmelden / Registrieren auf einer Seite
  A.route('/konto', (_, q) => {
    if (A.me) { A.go(homeFor()); return el('div'); }
    const tab = q.get('tab') === 'anmelden' ? 'anmelden' : 'registrieren';
    const next = q.get('next'), zurAnfrage = !!next && next.startsWith('#/anfrage/neu');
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
        el('p', { class: 'small' }, el('a', { href: '#/passwort-vergessen' }, 'Passwort vergessen?')));
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try { await A.post('/api/auth/login', A.formData(form)); await A.loadMe(); A.go(!A.me.role_chosen && next ? '#/rolle?next=' + encodeURIComponent(next) : A.me.role_chosen && next && !(zurAnfrage && A.me.role !== 'kunde') ? next : homeFor()); }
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
      const plz = A.input('plz', '', { inputmode: 'numeric', maxlength: 5, autocomplete: 'postal-code' }), city = A.input('city', '', { autocomplete: 'address-level2' });
      A.linkPlz(plz, city);
      const radius = el('div', {}, A.field('Wie viele Kilometer fährst du?', A.input('mobile_radius_km', '30', { type: 'number', min: 1, max: 300, inputmode: 'numeric' })));
      const services = A.checks('services', A.serviceOptions(), [], 'Was machst du?', '(antippen, mehrere möglich)'); services.classList.add('compact');
      const next1 = el('button', { class: 'btn primary', type: 'button' }, 'Weiter');
      const step1 = el('div', { class: 'stack' }, services,
        el('div', { class: 'form-grid' }, A.field('PLZ', plz), A.field('Ort', city)),
        el('fieldset', {}, el('legend', {}, 'Wo arbeitest du?'), A.checkbox('mobile', 'Ich komme zum Kunden', true), radius, A.checkbox('workshop', 'In meiner Halle oder Werkstatt', false)), next1);
      const type = A.radios('provider_type', m.providerTypes, 'einzelperson', 'Du arbeitest als'); type.classList.add('compact');
      const step2 = el('div', { class: 'stack', hidden: true },
        A.field('Name deines Betriebs', A.input('company_name', '', { autocomplete: 'organization', placeholder: 'z. B. Glanzwerk Wetterau' }), 'So sehen dich Kunden.'), type,
        A.field('Dein Name', A.input('name', '', { autocomplete: 'name' })),
        A.field('Telefonnummer', A.input('phone', '', { type: 'tel', autocomplete: 'tel' }), 'Bekommen nur Kunden, die dich beauftragen.'),
        A.field('E-Mail', A.input('email', '', { type: 'email', autocomplete: 'email' })),
        A.field('Passwort', A.input('password', '', { type: 'password', autocomplete: 'new-password' }), 'Mindestens 10 Zeichen'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'accept_terms' }), el('span', {}, 'Ich habe die ', el('a', { href: '#/rechtliches/vermittlungsbedingungen', target: '_blank' }, 'Vermittlungsbedingungen'), ' und die ', el('a', { href: '#/rechtliches/datenschutz', target: '_blank' }, 'Datenschutzinformationen'), ' gelesen.')),
        el('p', { class: 'small muted' }, A.costLine() + ' ', el('a', { href: '#/abos', target: '_blank' }, 'Preise ansehen')),
        el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => { step1.hidden = false; step2.hidden = true; msg.replaceChildren(); } }, 'Zurück'), el('button', { class: 'btn primary', type: 'submit' }, 'Los geht’s')));
      form = el('form', { class: 'stack', novalidate: true }, step1, step2, msg, el('p', { class: 'small' }, el('a', { href: '#/auftraege' }, 'Erst mal offene Aufträge ansehen')));
      const sync = () => { radius.hidden = !A.formData(form).mobile; };
      form.addEventListener('change', sync); sync();
      const err1 = (f) => (!(f.services || []).length ? 'Tippe an, was du machst.' : !/^\d{5}$/.test(f.plz) ? 'Bitte deine PLZ mit 5 Ziffern angeben.' : !f.city ? 'Bitte deinen Ort angeben.' : !f.mobile && !f.workshop ? 'Bitte angeben, wo du arbeitest.' : '');
      next1.addEventListener('click', () => { const e = err1(A.formData(form)); if (e) { msg.replaceChildren(A.alert('err', e)); return; } msg.replaceChildren(); step1.hidden = true; step2.hidden = false; window.scrollTo(0, 0); });
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (step2.hidden) { next1.click(); return; }
        const f = A.formData(form);
        const need = [['company_name', 'Bitte den Namen deines Betriebs angeben'], ['name', 'Bitte deinen Namen angeben'], ['phone', 'Bitte deine Telefonnummer angeben'], ['email', 'Bitte deine E-Mail angeben'], ['password', 'Bitte ein Passwort wählen']].find(([k]) => !f[k]);
        if (need) { msg.replaceChildren(A.alert('err', need[1])); return; }
        try { await A.post('/api/auth/register', { ...f, role: 'betrieb', provider_form: true, ref }); await A.loadMe(); A.go('#/heute'); }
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
          else if (next && next.startsWith('#/anfrage')) { await A.post('/api/auth/choose-role', { role: 'kunde' }); await A.loadMe(); A.go(next); }
          else A.go('#/rolle' + (next ? '?next=' + encodeURIComponent(next) : ''));
        }
        catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
      });
    }
    return A.page(el('div', { class: 'narrow stack' },
      el('h1', {}, tab === 'anmelden' ? 'Willkommen zurück' : rolle === 'betrieb' ? 'Aufträge aus deiner Region' : rolle === 'partner' ? 'Vertriebspartner werden' : 'Konto anlegen'),
      refBox,
      zurAnfrage ? A.alert('info', 'Zum Anfragen brauchst du ein kostenloses Konto. Danach geht es direkt mit deiner Auswahl weiter. ', el('a', { href: '#/start' + (next.includes('plz=') ? '?' + next.split('?')[1] : '') }, 'Zurück zum Vergleich')) : el('p', { class: 'muted' }, 'Anmelden ist kostenlos, für Kunden und Betriebe.'),
      el('div', { class: 'card pad-lg stack' }, tabs, form)));
  });
  // ---------- Passwort vergessen: Link anfordern, dann neues Passwort setzen ----------
  A.route('/passwort-vergessen', () => {
    const msg = el('div');
    const form = el('form', { class: 'card pad-lg stack', novalidate: true },
      A.field('E-Mail', A.input('email', '', { type: 'email', autocomplete: 'email' })), msg,
      el('button', { class: 'btn primary', type: 'submit' }, 'Link anfordern'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const r = await A.post('/api/auth/forgot', A.formData(form));
        msg.replaceChildren(A.alert('ok', A.meta.mailEnabled ? 'Wenn es ein Konto mit dieser E-Mail gibt, bekommst du gleich einen Link. Er gilt 60 Minuten. Schau auch im Spam-Ordner nach.' : 'Testversion: Hier werden keine E-Mails verschickt. ',
          r.demo_link ? el('a', { href: r.demo_link }, 'Neues Passwort festlegen') : A.meta.mailEnabled ? null : 'Wenn es ein Konto mit dieser E-Mail gibt, erscheint hier der Link.'));
      } catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Passwort vergessen'),
      A.meta.resetEnabled ? [el('p', { class: 'muted' }, 'Gib deine E-Mail ein. Du bekommst einen Link, mit dem du ein neues Passwort festlegst.'), form] : A.alert('info', 'Das Zurücksetzen per E-Mail ist noch nicht aktiv. Bitte wende dich an die Agentur.'),
      el('p', {}, el('a', { href: '#/konto?tab=anmelden' }, 'Zurück zur Anmeldung'))));
  });
  A.route('/passwort-neu', (_, q) => {
    const msg = el('div');
    const form = el('form', { class: 'card pad-lg stack', novalidate: true },
      A.field('Neues Passwort', A.input('password', '', { type: 'password', autocomplete: 'new-password' }), 'Mindestens 10 Zeichen'), msg,
      el('button', { class: 'btn primary', type: 'submit' }, 'Passwort speichern'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try { await A.post('/api/auth/reset', { token: q.get('token') || '', password: A.formData(form).password }); await A.loadMe(); A.toast('Passwort geändert. Melde dich jetzt damit an.'); A.go('#/konto?tab=anmelden'); }
      catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Neues Passwort'), form, el('p', {}, el('a', { href: '#/passwort-vergessen' }, 'Neuen Link anfordern'))));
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
  // ---------- Startseite für Dienstleister: ihre Werkzeuge statt Kunden-Werbung ----------
  const SVG = {
    swipe: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M2 9l2 3-2 3M22 9l-2 3 2 3"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8 14h2M14 14h2M8 17h2"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .8 3.2 2.6 3.8 5.2"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
    star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
    gift: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18"/><path d="M12 8S10 3 7.5 4.5 9 8 12 8zM12 8s2-5 4.5-3.5S15 8 12 8z"/>',
  };
  const svg = (k, size = 26) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = SVG[k]; return s; };
  const providerHome = () => {
    const stat = (cls, label) => { const b = el('b', {}, '…'); return [el('div', { class: 'ph-stat ' + cls }, b, el('span', {}, label)), b]; };
    const [s1, n1] = stat('c1', 'passende Anfragen im Stapel'), [s2, n2] = stat('c2', 'laufende Aufträge'), [s3, n3] = stat('c3', 'Umsatz Ist diese Woche'), [s4, n4] = stat('c4', 'neue Meldungen');
    const weekStart = (() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    Promise.all([
      A.get('/api/jobs?stapel=1&matching=1&sort=new').then((r) => { n1.textContent = String(r.total); }).catch(() => { n1.textContent = '–'; }),
      A.get('/api/my/orders').then((r) => { n2.textContent = String(r.orders.filter((o) => ['vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'klaerung'].includes(o.status)).length); }).catch(() => { n2.textContent = '–'; }),
      A.get('/api/my/revenue?start=' + weekStart).then((r) => { n3.textContent = A.eur(r.week.ist_cents); }).catch(() => { n3.textContent = '–'; }),
      A.get('/api/notifications/count').then((r) => { n4.textContent = String(r.unread); }).catch(() => { n4.textContent = '–'; }),
    ]);
    const feat = (i, ico, color, title, text, href, cta) => el('a', { class: 'ph-feat ' + color + ' d' + i, href },
      el('span', { class: 'ph-ico' }, svg(ico)), el('b', {}, title), el('span', { class: 'ph-text' }, text), el('span', { class: 'ph-go' }, cta + ' →'));
    const step = (n, t, d) => el('li', {}, el('span', { class: 'ph-step-no' }, n), el('div', {}, el('b', {}, t), el('span', {}, d)));
    const name = (A.company && A.company.name) || (A.me.name || '').split(' ')[0];
    return el('div', { class: 'ph' },
      el('section', { class: 'ph-hero' }, el('div', { class: 'ph-orb o1', 'aria-hidden': 'true' }), el('div', { class: 'ph-orb o2', 'aria-hidden': 'true' }),
        el('div', { class: 'wrap ph-hero-in' },
          el('p', { class: 'ph-kicker' }, 'Dein Dienstleister-Cockpit'),
          el('h1', {}, el('span', {}, 'Mehr Aufträge.'), el('span', { class: 'ph-grad' }, 'Weniger Papierkram.')),
          el('p', { class: 'ph-lead' }, `${name ? name + ', hier' : 'Hier'} läuft alles zusammen: Anfragen swipen, Angebote mit Termin abgeben, Team einteilen und deinen Umsatz im Blick behalten.`),
          el('div', { class: 'row' }, el('a', { class: 'btn ph-btn', href: '#/auftraege' }, 'Aufträge swipen'), el('a', { class: 'btn ph-ghost', href: '#/kalender' }, 'Zur Übersicht')),
          el('div', { class: 'ph-stats' }, s1, s2, s3, s4))),
      el('section', { class: 'wrap ph-body' },
        el('p', { class: 'au-eyebrow' }, 'Deine Werkzeuge'),
        el('h2', { class: 'ph-h2' }, 'Alles, was dein Betrieb braucht'),
        el('div', { class: 'ph-grid' },
          feat(0, 'swipe', 'blue', 'Aufträge swipen', 'Rechts merken, links weg. Neue Anfragen landen automatisch im Stapel.', '#/auftraege', 'Loslegen'),
          feat(1, 'bell', 'orange', 'Glocke & Meldungen', 'Neue passende Anfrage, Angebot angenommen, Termin, Nachricht: du verpasst nichts.', '#/kalender', 'Ansehen'),
          feat(2, 'cal', 'green', 'Termin per Kalender', 'Beim Angebot Tag antippen oder den Auftrag reinziehen. Deine Termine siehst du direkt.', '#/kalender', 'Kalender'),
          feat(3, 'chart', 'purple', 'Umsatz Ist / Soll', 'Was diese Woche und in 4 Wochen reinkommt, berechnet aus deinen Aufträgen.', '#/kalender', 'Zahlen ansehen'),
          feat(4, 'team', 'blue', 'Mitarbeiter', 'Team anlegen, Autos zuteilen, Kunden bewerten die Arbeit deiner Leute.', '#/mitarbeiter', 'Team öffnen'),
          feat(5, 'list', 'green', 'Meine Leistungen', 'Eigene Kategorien, Beschreibung, „ab“-Preis und Reihenfolge, so wie du arbeitest.', '#/leistungen', 'Gestalten'),
          feat(6, 'star', 'orange', 'Dein Auftritt', 'Portfolio, Vorher-Nachher, Bewertungen und Profilkarte. Damit dich Kunden wählen.', '#/auftritt', 'Auftritt'),
          feat(7, 'gift', 'purple', 'Was kostet MHL?', A.costLine(), '#/abos', 'Preise ansehen'))),
      el('section', { class: 'wrap ph-body' },
        el('p', { class: 'au-eyebrow' }, 'So läuft’s für dich'),
        el('ol', { class: 'ph-steps' },
          step('1', 'Swipen', 'Passende Anfragen aus deiner Region durchsehen und merken.'),
          step('2', 'Angebot abgeben', 'Preis, Umfang und Termin aus dem Kalender. Fertig in einer Minute.'),
          step('3', 'Auftrag erledigen', 'Kunde nimmt an, du teilst einem Mitarbeiter zu, ihr stimmt euch per Nachricht ab.'),
          step('4', 'Bestätigen & bewerten lassen', 'Beide bestätigen, du bekommst eine Bewertung. Dein Ranking steigt.'))),
      el('section', { class: 'wrap ph-body' }, el('div', { class: 'ph-cta' },
        el('div', {}, el('b', {}, 'Bereit für den nächsten Auftrag?'), el('span', {}, 'Im Stapel warten Anfragen auf dich.')),
        el('a', { class: 'btn ph-btn', href: '#/auftraege' }, 'Jetzt swipen »'))));
  };

  // Gründe und Abläufe als nummerierte Liste: links Titel und Knopf, rechts die Punkte
  const numbered = (title, text, cta, items) => el('section', { class: 'num-sec' }, el('div', { class: 'num-head' }, title, el('p', { class: 'muted' }, text), cta),
    el('ol', { class: 'num-list' }, items.map(([t, d], i) => el('li', {}, el('span', { class: 'num', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')), el('h3', {}, t), el('p', {}, d)))));
  A.whyBlock = () => numbered(el('h2', {}, 'Warum ', el('em', {}, 'MHL?')), 'Damit du vorher weißt, was es kostet und wer an dein Auto geht.', el('a', { class: 'btn ghost', href: '#/so-funktionierts' }, 'So funktioniert’s'), [
    ['Kostenlos anfragen', 'Anfragen und vergleichen kostet nichts. Du zahlst erst, wenn du jemanden beauftragst.'],
    ['Preis vorher klar', 'Im Angebot stehen Gesamtpreis, Termin und was genau gemacht wird. Unsere Vermittlung ist schon drin.'],
    ['Deine Daten bleiben bei dir', 'Name, Nummer und Adresse bekommt nur der Betrieb, den du beauftragst.'],
    ['Echte Bewertungen', 'Sterne gibt es erst, wenn der Auftrag abgeschlossen ist.']]);
  A.route('/so-funktionierts', () => {
    if (A.me && A.me.role === 'betrieb') return providerHome();
    const area = (key, icon, eyebrow, title, text, cta) => el('a', { class: 'card pad-lg', href: '#/anfrage/neu?bereich=' + key },
      el('span', { class: 'icon' }, A.icon(icon)), el('span', { class: 'eyebrow' }, eyebrow), el('h3', {}, title), el('span', { class: 'muted' }, text), el('strong', { class: 'small' }, cta + ' →'));
    const bp = A.meta.commissionBp;
    return el('div', {},
      el('section', { class: 'hero hero-photo' }, el('div', { class: 'wrap' },
        el('div', { class: 'kicker' }, 'Mobil · In der Halle · Lackschäden'),
        el('h1', {}, 'Dein Auto. ', el('em', {}, 'Der passende Profi.')),
        el('p', { class: 'lead' }, 'Mobile Autopflege, Aufbereitung in der Werkstatt und Hilfe bei Lackschäden. Stelle kostenlos eine Anfrage und finde den passenden Betrieb.'),
        el('div', { class: 'row' }, el('a', { class: 'btn primary', href: '#/start' }, 'Preise vergleichen'), el('a', { class: 'btn onDark', href: '#/auftraege' }, 'Aufträge finden')),
        el('p', { class: 'note' }, 'Anfragen kostet nichts. Du zahlst nur, wenn du ein Angebot annimmst.'))),
      el('section', { class: 'block' }, el('div', { class: 'wrap' },
        el('h2', {}, 'Was brauchst du?'),
        el('p', { class: 'muted' }, 'Wähle einen Bereich. Wo gearbeitet wird – bei dir oder beim Betrieb – legst du in der Anfrage fest.'),
        el('div', { class: 'grid' },
          area('mobil', 'pin', 'A · Mobil', 'Mobile Aufbereitung', 'Der Dienstleister kommt zu dir oder zu einem vereinbarten Standort.', 'Anfrage starten'),
          area('halle', 'hall', 'B · Beim Betrieb', 'Aufbereitung in Halle / Werkstatt', 'Du bringst dein Fahrzeug zum Betrieb.', 'Anfrage starten'),
          area('lack', 'brush', 'C · Fachbetrieb', 'Lackschäden & Smart Repair', 'Beschreibe den Schaden und erhalte Angebote geeigneter Fachbetriebe. Ob mobil repariert werden kann, bestätigt der Betrieb.', 'Schaden beschreiben')))),
      el('section', { class: 'block' }, el('div', { class: 'wrap' },
        numbered(el('h2', {}, 'In vier Schritten zum ', el('em', {}, 'fertigen Auto')), 'Preise vergleichen geht ohne Konto. Zum Anfragen meldest du dich an.', el('a', { class: 'btn primary', href: '#/start' }, 'Los geht’s'), [
          ['Anfragen', 'Leistung, Auto und Ort angeben. Ein Foto hilft beim Preis.'],
          ['Vergleichen', 'Du siehst Gesamtpreis, Leistung und Termin. Deine Kontaktdaten sehen sie nicht.'],
          ['Beauftragen', A.meta.securePay ? 'Du zahlst etwa 20 % online an. Erst dann werden Kontaktdaten ausgetauscht.' : 'Der Vertrag läuft zwischen dir und dem Betrieb. Erst dann werden Kontaktdaten ausgetauscht.'],
          ['Abschließen', (A.meta.securePay ? 'Den Rest zahlst du online, wenn die Arbeit fertig ist.' : 'Du zahlst direkt beim Betrieb und beide bestätigen.') + ' Danach kannst du bewerten.']]))),
      A.meta.commissionEnabled ?       el('section', { class: 'block' }, el('div', { class: 'wrap' }, el('div', { class: 'card pad-lg layout' },
        el('div', { class: 'main stack' },
          el('h2', {}, 'So setzt sich der Preis zusammen'),
          el('p', {}, el('b', {}, 'Für Kunden: '), `Anfragen kostet nichts. Beauftragst du einen Betrieb, zahlst du seinen Festpreis plus ${A.pct(bp)} Vermittlung. Beides steht als Gesamtpreis im Angebot.`),
          el('p', {}, el('b', {}, 'Für Betriebe: '), 'Profil und Angebote sind kostenlos, ohne Monatsgebühr. Du behältst deinen ganzen Festpreis und gibst nur die Vermittlung weiter, die der Kunde mitbezahlt hat.' + (A.meta.securePay ? ' Für die Online-Zahlung zieht Stripe eine Gebühr ab.' : '')),
          el('p', { class: 'muted' }, A.meta.securePay ? 'Sagt der Betrieb ab, bekommst du alles zurück. Sagst du selbst ab, behält MHL die Vermittlung.' : 'Bei abgelehnten oder stornierten Aufträgen fällt keine Vermittlung an.')),
        el('aside', { class: 'calc', 'aria-label': 'Rechenbeispiel' },
          el('p', { class: 'eyebrow' }, `Rechenbeispiel (${A.pct(bp)})`),
          el('div', {}, el('span', {}, 'Festpreis des Betriebs'), el('b', {}, '100,00 €')),
          el('div', {}, el('span', {}, 'Vermittlung MHL ' + A.pct(bp)), el('b', {}, A.eur(bp))),
          A.meta.agencyVatBp ? el('div', { class: 'muted' }, el('span', {}, `zzgl. ${A.pct(A.meta.agencyVatBp)} USt. auf die Vermittlung`), el('span', {}, A.eur(Math.round(bp * A.meta.agencyVatBp / 10000)))) : null,
          el('div', { class: 'sum' }, el('span', {}, 'Gesamtpreis für den Kunden'), el('span', {}, A.eur(10000 + bp + Math.round(bp * A.meta.agencyVatBp / 10000)))))))) : el('section', { class: 'block' }, el('div', { class: 'wrap stack' },
        el('h2', {}, 'Fair für beide Seiten'),
        el('p', {}, el('b', {}, 'Für Kunden: '), 'Die Vermittlung ist kostenlos. Du zahlst nur den vereinbarten Angebotspreis an den Betrieb.'),
        el('p', {}, el('b', {}, 'Für Betriebe: '), 'Keine Provision. Ein festes Monats-Abo – Basis, Exklusiv mit Gebietsschutz oder B2B für Firmenaufträge. Dein ganzer Auftragswert bleibt bei dir.'),
        el('div', {}, el('a', { class: 'btn primary', href: '#/abos' }, 'Abos für Betriebe ansehen')))),
      el('section', { class: 'band' }, el('div', { class: 'wrap block row between' },
        el('div', { class: 'narrow' }, el('h2', {}, 'Du bist Aufbereiter oder Lackierer?'),
          el('p', {}, 'Unternehmensprofil anlegen, mobil, stationär oder beides angeben und passende Anfragen ansehen. ' + A.costLine())),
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

  // Öffentliches Team: nur freigegebene Mitarbeiter, Vorname + Rolle + Foto + Sterne (Anzahl immer dabei)
  A.teamBlock = (c) => {
    const team = c.team_public || [];
    if (!team.length || !A.teamCard) return null;
    return el('section', { class: 'card stack tk-page' }, A.slashTitle ? A.slashTitle('h2', 'Unser Team') : el('h2', {}, 'Unser Team'),
      el('p', { class: 'small muted' }, 'Sterne vergeben Kunden nach bestätigten Aufträgen für die Arbeit des jeweiligen Mitarbeiters. Ein Abo hat darauf keinen Einfluss.'),
      el('div', { class: 'tk-grid public' }, team.map((m, i) => { const c = A.teamCard(m); c.style.setProperty('--i', String(i)); return c; })));
  };

  A.route('/firma/:id', async ({ id }) => {
    const [{ company: c }, { reviews }] = await Promise.all([A.get('/api/companies/' + encodeURIComponent(id)), A.get('/api/companies/' + encodeURIComponent(id) + '/reviews')]);
    const own = A.me && A.company && A.company.id === c.id;
    return A.page(el('div', { class: 'stack narrow' },
      own ? A.alert('info', 'So sehen Kunden dein Portfolio. ', el('a', { href: '#/auftritt?seite=portfolio' }, 'Portfolio bearbeiten')) : null,
      el('h1', { class: 'sr' }, c.name),
      A.profileCard(c),
      (!A.me || A.me.role === 'kunde') && c.services.length ? el('div', {}, el('a', { class: 'btn primary', href: '#/anfrage/neu?betrieb=' + c.id }, 'Diesen Betrieb anfragen')) : null,
      c.description ? el('div', { class: 'card' }, el('h2', {}, 'Über ' + c.name), el('p', { class: 'pre' }, c.description)) : null,
      el('div', { class: 'card stack' }, el('h2', {}, 'Leistungen & Einsatzgebiet'), A.serviceDetailList(c),
        el('p', { class: 'small muted' }, [c.mobile ? `Mobil im Umkreis von ${c.mobile_radius_km || '?'} km um ${c.city} (PLZ ${c.plz_area})` : null, c.workshop ? 'Arbeiten in der eigenen Halle/Werkstatt' : null].filter(Boolean).join(' · '))),
      ...A.portfolioBlocks(c),
      A.teamBlock(c),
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

  // ---------- Rechtliches ----------
  // Offene Prüfpunkte und der Hinweis darauf sind nur für die Verwaltung sichtbar
  const isAdmin = () => !!A.me && A.me.role === 'admin';
  const M = (t) => isAdmin() ? el('span', { class: 'missing' }, `[Noch prüfen: ${t}]`) : null;
  const draft = () => isAdmin() ? el('div', { class: 'draft' }, el('b', {}, 'Nur für dich sichtbar: noch nicht anwaltlich geprüft. '), 'Die markierten Punkte sollte eine Anwältin oder ein Anwalt vor dem Start mit echten Kunden prüfen.') : null;
  const legal = {
    impressum: () => [el('h1', {}, 'Impressum'),
      el('h2', {}, 'Angaben gemäß § 5 DDG'),
      el('p', {}, el('b', {}, 'MHL Agentur'), el('br'), 'Vermittlung von Aufträgen für mobile Fahrzeugaufbereitung, Fahrzeugaufbereitung in der Halle und Lackreparaturen'),
      el('p', {}, 'Lukas Scheuermann', el('br'), 'Himbacher Str. 10', el('br'), '63694 Limeshain', el('br'), 'Deutschland'),
      el('h2', {}, 'Kontakt'),
      el('p', {}, 'E-Mail: ', el('a', { href: 'mailto:mhl.agentur@gmail.com' }, 'mhl.agentur@gmail.com'), el('br'), 'Telefon: ', el('a', { href: 'tel:+4915126718415' }, '+49 151 26718415')),
      el('h2', {}, 'Datenquellen'),
      el('p', {}, 'Postleitzahlen und Koordinaten stammen von ', el('a', { href: 'https://www.geonames.org/', target: '_blank', rel: 'noopener' }, 'GeoNames'), ' (', el('a', { href: 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener' }, 'CC BY 4.0'), '). Die Koordinaten wurden je Postleitzahl gemittelt und gerundet.')],
    datenschutz: () => [el('h1', {}, 'Datenschutzinformationen'), draft(),
      el('h2', {}, '1. Verantwortlicher'), el('p', {}, 'Lukas Scheuermann, MHL Agentur, Himbacher Str. 10, 63694 Limeshain. E-Mail: ', el('a', { href: 'mailto:mhl.agentur@gmail.com' }, 'mhl.agentur@gmail.com'), ', Telefon: ', el('a', { href: 'tel:+4915126718415' }, '+49 151 26718415')),
      el('h2', {}, '2. Welche Daten wir verarbeiten'),
      el('p', {}, 'Konto: Name, E-Mail, Passwort (nur als Hash gespeichert), optional Telefon und Profilbild. Anfragen: Fahrzeug, Leistung, PLZ/Ort, optionale genaue Anschrift, Beschreibung, optionale Fotos. Betriebe: Firmendaten, Kontaktdaten, Leistungen, Nachweise. Aufträge: Angebote, Status, Nachrichten, Termine, Vorher- und Nachher-Fotos, Bestätigungen, Zahlungsstand, Bewertungen und Widerrufe. Zur Sicherheit protokollieren wir wichtige Vorgänge wie Anmeldungen und Änderungen.'),
      el('p', {}, 'E-Mails: Bei neuen Anfragen und Angeboten, Beauftragung, Termin, Fertigmeldung, Zahlung, Storno und Widerruf sowie beim Zurücksetzen des Passworts schicken wir eine Nachricht an die hinterlegte Adresse. Dafür nutzen wir Gmail, einen Dienst von Google. Dabei können Daten auch in den USA verarbeitet werden. ', M('Vertrag zur Auftragsverarbeitung mit dem E-Mail-Anbieter prüfen')),
      A.meta.onlinePay && A.meta.onlinePay.enabled ? el('p', {}, 'Online-Zahlung: Wenn du online bezahlst, leiten wir dich zu Stripe (Stripe Payments Europe, Ltd., Irland) weiter. Dafür übermitteln wir deine E-Mail-Adresse, Leistung und Fahrzeug, die Auftragsnummer und den Betrag. Karten- und Kontodaten gibst du nur bei Stripe ein, wir sehen und speichern sie nicht. Stimmst du der automatischen Abbuchung zu, speichert Stripe dein Zahlungsmittel für den Restbetrag. Nach Abschluss oder Storno des Auftrags lassen wir es dort löschen. Betriebe, die Online-Zahlung nutzen, legen dafür ein eigenes Konto bei Stripe an; wir übermitteln Firmenname und E-Mail-Adresse. Dabei können Daten auch in den USA verarbeitet werden. Rechtsgrundlage ist die Abwicklung des Vertrags (Art. 6 Abs. 1 lit. b DSGVO). ', M('Angaben zu Stripe rechtlich prüfen')) : null,
      el('h2', {}, '3. Zwecke und Rechtsgrundlagen'),
      el('p', {}, 'Vermittlung und Durchführung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO); gesetzliche Aufbewahrungspflichten für Abrechnungsdaten (Art. 6 Abs. 1 lit. c DSGVO); Missbrauchsabwehr und Sicherheit (Art. 6 Abs. 1 lit. f DSGVO).'),
      el('h2', {}, '4. Weitergabe'),
      el('p', {}, 'In der öffentlichen Auftragsübersicht erscheinen keine Namen, E-Mail-Adressen, Telefonnummern oder genauen Anschriften, sondern nur ein ungefährer Standort (PLZ-Bereich und Ort). Kontaktdaten erhalten ausschließlich die Beteiligten eines verbindlich vergebenen Auftrags, und zwar nur zu dessen Durchführung. Fotos sind nur für angemeldete Betriebe sichtbar; Metadaten wie GPS-Koordinaten werden beim Hochladen entfernt.'),
      el('h2', {}, '5. Hosting und Auftragsverarbeiter'), el('p', {}, 'Die Plattform und ihre Datenbank laufen beim Anbieter Render (Render Services, Inc., USA) auf Servern in Frankfurt am Main. Weil der Anbieter in den USA sitzt, ist ein Zugriff von dort nicht ausgeschlossen. Render ist nach eigenen Angaben nach dem EU-US Data Privacy Framework zertifiziert. ', M('Vertrag zur Auftragsverarbeitung mit Render abschließen und prüfen')),
      el('h2', {}, '6. Speicherdauer'), el('p', {}, 'Wir speichern deine Daten, solange dein Konto besteht oder wir sie für einen Auftrag brauchen. Anfragen, aus denen kein Auftrag wurde, leeren wir 6 Monate nach der letzten Änderung automatisch, samt Fotos, Ort und Beschreibung. Meldungen löschen wir nach 12 Monaten. Fotos, Nachrichten und Protokolle zu Aufträgen behalten wir, solange sie als Nachweis gebraucht werden, zum Beispiel bei Reklamationen. Abrechnungsdaten bewahren wir so lange auf, wie es das Steuer- und Handelsrecht verlangt, je nach Unterlage 6 bis 10 Jahre. ', M('gesetzliche Aufbewahrungsfristen und Fristen für Auftragsfotos, Nachrichten und Protokolle prüfen')),
      el('p', {}, 'Dein Konto kannst du selbst löschen. Dabei entfernen wir deinen Namen, deine Kontaktdaten, Anschriften, Fahrzeuge und offene Anfragen. Abgeschlossene Aufträge bleiben ohne diese Kundendaten erhalten, samt Fotos, Nachrichten und Bewertungen.'),
      el('h2', {}, '7. Cookies'), el('p', {}, 'Wir verwenden nur technisch notwendige Cookies: „sid“ hält dich bis zu 30 Tage angemeldet. „mhl_geraet“ wird nur bei der Verwaltung gesetzt und erkennt das freigegebene Gerät. Außerdem merkt sich dein Browser lokal, ob du das helle oder dunkle Design nutzt, welche Anleitungen du gesehen hast und, bis du den Tab schließt, eine angefangene Anfrage. Keine Analyse- oder Werbe-Cookies, keine externen Schriftarten.'),
      el('h2', {}, '8. Deine Rechte'), el('p', {}, 'Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit, Widerspruch sowie Beschwerde bei einer Aufsichtsbehörde, zum Beispiel beim Hessischen Beauftragten für Datenschutz und Informationsfreiheit.')],
    vermittlungsbedingungen: () => [el('h1', {}, 'Vermittlungsbedingungen'), draft(),
      el('h2', {}, '1. Rolle der Agentur'), el('p', {}, 'Die MHL Agentur betreibt eine Plattform, über die Kundinnen und Kunden Anfragen einstellen und Betriebe Angebote abgeben können. Die Agentur ist ausschließlich Vermittlerin. Verträge über Fahrzeugaufbereitung oder Reparatur kommen direkt zwischen dem Kunden und dem ausführenden Betrieb zustande. Die Agentur wird nicht Vertragspartei dieser Verträge und schuldet weder die Durchführung noch einen bestimmten Erfolg.'),
      el('h2', {}, '2. Kosten für Kunden'), el('p', {}, A.meta.commissionEnabled ? 'Registrierung, Anfragen und Angebotsvergleich sind für Kunden kostenlos. Nimmt der Kunde ein Angebot an, zahlt er den dort genannten Gesamtpreis. Er besteht aus dem Festpreis des Betriebs und der Vermittlungsgebühr der MHL Agentur. Beide Beträge werden vor der Annahme einzeln angezeigt. Der Kunde zahlt den Gesamtpreis an den Betrieb, der die Vermittlungsgebühr für die Agentur entgegennimmt und an sie weiterleitet. ' + (A.meta.securePay ? 'Mit der Annahme zahlt der Kunde online über Stripe eine Anzahlung von 20 % des Gesamtpreises, mindestens die Vermittlungsgebühr zuzüglich 0,50 €. Der Vertrag mit dem Betrieb kommt erst mit Eingang der Anzahlung zustande, danach werden die Kontaktdaten freigegeben. Den Rest zahlt der Kunde nach der Fertigmeldung online. Hat er bei der Anzahlung zugestimmt und meldet er innerhalb von 3 Tagen nach der Fertigmeldung kein Problem, wird der Rest automatisch vom gespeicherten Zahlungsmittel abgebucht. Darauf wird er mit der Fertigmeldung hingewiesen. Aus der Anzahlung wird die Vermittlungsgebühr automatisch einbehalten. Storniert der Kunde, behält die Agentur die Vermittlungsgebühr, die übrige Anzahlung wird erstattet. Storniert der Betrieb, erscheint er nicht oder reagiert er 48 Stunden nicht, wird die Anzahlung vollständig erstattet. Gesetzliche Rechte, insbesondere ein Widerrufsrecht, bleiben unberührt. ' : 'Wird der Auftrag storniert, fällt keine Vermittlungsgebühr an. ') : 'Die Nutzung der Plattform und die Vermittlung sind für Kunden kostenlos. Für die Leistung selbst zahlt der Kunde den im angenommenen Angebot genannten Preis direkt an den Betrieb. ', A.meta.commissionEnabled ? M('Anzahlung, Einbehalt der Vermittlungsgebühr bei Storno, Rechnungsstellung und Widerruf rechtlich und steuerlich prüfen') : null),
      el('h2', {}, '3. Kosten für Betriebe'), A.meta.commissionEnabled
        ? el('p', {}, 'Profil, Ansehen von Anfragen und Abgabe von Angeboten sind kostenlos; es gibt keine Monatsgebühr. Der Betrieb behält seinen Festpreis. Für jeden über die Plattform vermittelten, ausgeführten und bezahlten Auftrag leitet er die vom Kunden mitbezahlte Vermittlungsgebühr an die Agentur weiter. Maßgeblich ist der bei Angebotsabgabe angezeigte und gespeicherte Satz auf den Festpreis, zuzüglich gesetzlicher Umsatzsteuer, soweit diese anfällt. ' + (A.meta.securePay ? 'Storniert der Betrieb nach der Anzahlung, erscheint er nicht oder storniert der Kunde, weil der Betrieb 48 Stunden nicht reagiert hat, bekommt der Kunde die Anzahlung vollständig zurück und der Betrieb trägt die Vermittlungsgebühr. ' : 'Für abgelehnte, stornierte oder vollständig erstattete Aufträge fällt keine Gebühr an. ') + (A.meta.securePay ? 'Betriebe ohne Abo rechnen ausschließlich online über ein eigenes Stripe-Konto ab. Die Gebühren von Stripe trägt der Betrieb. Neue Betriebe werden vor dem ersten Angebot durch die Agentur freigeschaltet. Nach 2 Absagen oder bestätigtem Nichterscheinen innerhalb von 90 Tagen prüft die Agentur den Einzelfall, hört den Betrieb an und kann ihn vorübergehend pausieren. Den Grund teilt sie ihm per E-Mail mit. ' + (A.meta.commissionBp > 1500 ? 'Als Ausgleich verringert die Agentur ihre Vermittlungsgebühr bei Online-Zahlung um ' + A.pct(Math.min(100, A.meta.commissionBp - 1500)) + ' des Festpreises zugunsten des Betriebs. Der Gesamtpreis für den Kunden ändert sich dadurch nicht. ' : '') : ''), M('Zahlungsziel, Rechnungsstellung, Umgang mit Teilerstattungen prüfen'))
        : el('p', {}, 'Betriebe zahlen keine Provision auf vermittelte Aufträge. Die Nutzung der Plattform für Betriebe erfolgt über ein Abo (Basis, Exklusiv oder B2B) zum jeweils vereinbarten monatlichen Preis. Leistungsumfang, Preis und Mindestlaufzeit ergeben sich aus der Abo-Übersicht zum Zeitpunkt des Abschlusses. ', M('Abo-Bedingungen: Preise, Mindestlaufzeit, Kündigungsfrist, Zahlungsweise, Gebietsschutz-Regeln bei Exklusiv, Gründerphase')),
      A.meta.securePay ? el('div', { class: 'stack' }, el('h2', {}, '3a. Keine Umgehung der Plattform'), el('p', {}, 'Kunden und Betriebe dürfen vor der Beauftragung keine Kontaktdaten austauschen. Aufträge, die über die Plattform angebahnt wurden, werden über die Plattform beauftragt und bezahlt. Barzahlung oder Überweisung an der Plattform vorbei ist nur Betrieben mit Abo erlaubt. Bei Verstößen kann die Agentur Konten pausieren oder sperren. ', M('Umgehungsverbot, Dauer und mögliche Vertragsstrafe rechtlich prüfen'))) : null,
      el('h2', {}, '4. Angebote'), el('p', {}, 'Angebote müssen den Leistungsumfang, den Ausführungsort, Termin oder Zeitfenster, den Festpreis einschließlich anfallender Steuern und enthaltener Anfahrtskosten sowie die geschätzte Dauer enthalten. Zusatzleistungen sind nur geschuldet, wenn sie ausdrücklich benannt und vereinbart sind. Fotos ersetzen keine Begutachtung. Eine mobile Lackreparatur gilt erst als möglich, wenn der Fachbetrieb dies im Angebot bestätigt.'),
      el('h2', {}, '5. Bestätigung und Klärung'), el('p', {}, A.meta.securePay ? 'Der Betrieb dokumentiert die Arbeit mit Fotos und meldet sie fertig. Mit der Restzahlung bestätigt der Kunde die Durchführung. Meldet eine Seite ein Problem, ist die Restzahlung angehalten, bis die Agentur den Vorgang geprüft hat.' : 'Nach Abschluss bestätigen Betrieb und Kunde getrennt die Durchführung und den gezahlten Betrag. Bezahlt der Kunde online, bestätigt er damit die Durchführung, und die Zahlung wird automatisch eingetragen. Bei abweichenden Angaben prüft die Agentur den Vorgang manuell.'),
      el('h2', {}, '6. Haftung'), el('p', {}, 'Die Agentur haftet unbeschränkt bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit und nach dem Produkthaftungsgesetz. Bei einfacher Fahrlässigkeit haftet sie nur, wenn sie eine wesentliche Vertragspflicht verletzt, also eine Pflicht, auf deren Einhaltung Nutzer regelmäßig vertrauen dürfen. Dann ist die Haftung auf den vorhersehbaren, vertragstypischen Schaden begrenzt. Für die Arbeiten am Fahrzeug haftet der ausführende Betrieb.'),
      el('h2', {}, '7. Laufzeit und Kündigung'), el('p', {}, 'Der Nutzungsvertrag läuft auf unbestimmte Zeit. Kunden und Betriebe können ihn jederzeit kündigen, per Kontolöschung oder E-Mail. Die Agentur kann mit einer Frist von 30 Tagen per E-Mail kündigen und nennt Betrieben den Grund. Das Recht zur fristlosen Kündigung aus wichtigem Grund bleibt unberührt. Laufende Aufträge werden noch abgewickelt.'),
      el('h2', {}, '8. Recht und Gerichtsstand'), el('p', {}, 'Es gilt deutsches Recht. Zwingende Verbraucherschutzvorschriften des Staates, in dem ein Verbraucher lebt, bleiben anwendbar. Für den Gerichtsstand gelten die gesetzlichen Regeln. ', M('Haftung, Kündigung und Gerichtsstand prüfen'))],
    verbraucherinformationen: () => [el('h1', {}, 'Verbraucherinformationen'), draft(),
      el('h2', {}, 'Wer ist mein Vertragspartner?'), el('p', {}, 'Für die Aufbereitung oder Reparatur ist dein Vertragspartner der Betrieb, dessen Angebot du annimmst. Name, Anschrift, Telefon und E-Mail des Betriebs siehst du im Bestellfenster, bevor du bezahlst, und danach in deinem Auftrag und in der Bestätigungs-Mail. Für die Nutzung der Plattform ist die MHL Agentur dein Vertragspartner.', ' ', M('prüfen, welche Pflichtangaben des Betriebs schon vor der Annahme gezeigt werden müssen')),
      el('h2', {}, 'Wesentliche Eigenschaften und Preis'), el('p', {}, 'Leistungsumfang, Ausführungsort, Termin und der Gesamtpreis inklusive Steuern und Anfahrt stehen im Angebot. ' + (A.meta.commissionEnabled ? 'Der Gesamtpreis enthält die Vermittlungsgebühr der MHL Agentur, die dort einzeln ausgewiesen ist.' : 'Für Kunden fällt keine Vermittlungsgebühr an.')),
      el('h2', {}, 'Zahlung'), el('p', {}, A.meta.securePay ? 'Beim Beauftragen zahlst du online über Stripe eine Anzahlung, den Rest nach der Fertigmeldung. Beide Beträge siehst du vorher. Zahlungsempfänger ist der Betrieb. Sagst du selbst ab, behält MHL die Vermittlungsgebühr. Sagt der Betrieb ab, bekommst du alles zurück. Nur bei Betrieben mit Abo bezahlst du direkt beim Betrieb.' : 'Du bezahlst den Gesamtpreis direkt beim Betrieb auf dem mit ihm vereinbarten Weg. ' + (A.meta.onlinePay && A.meta.onlinePay.enabled ? 'Bietet der Betrieb Online-Zahlung an, kannst du nach der Fertigmeldung auch im Auftrag über Stripe bezahlen. Zahlungsempfänger ist der Betrieb.' : 'Über die Plattform werden derzeit keine Zahlungen abgewickelt.')),
      el('h2', {}, 'Widerrufsrecht'), el('p', {}, 'Einen Widerruf kannst du jederzeit online erklären: ', el('a', { href: '#/widerruf' }, 'Vertrag widerrufen'), '.'), el('p', {}, 'Ob und wie dir beim Vertrag mit dem Betrieb ein Widerrufsrecht zusteht (z. B. bei Fernabsatz oder außerhalb von Geschäftsräumen geschlossenen Verträgen), hängt vom Einzelfall ab. Der Betrieb ist verpflichtet, dich darüber zu informieren. ', M('Muster-Widerrufsbelehrung für Betriebe und Hinweis zum vorzeitigen Beginn der Dienstleistung durch Rechtsberatung erstellen lassen')),
      el('h2', {}, 'Beschwerden'), el('p', {}, 'Bei Problemen nutze im Auftrag die Funktion „Problem melden“. Die Agentur vermittelt, kann aber keine Leistung des Betriebs garantieren.')],
  };
  // Widerruf online erklären (zwei Schritte: ausfüllen, dann bestätigen)
  A.route('/widerruf', async (_, q) => {
    const nr = q.get('auftrag') || '', me = A.me && A.me.role === 'kunde' ? A.me : null, msg = el('div'), box = el('div', { class: 'card pad-lg stack' });
    const name = A.input('name', me ? me.name : '', { autocomplete: 'name' }), mail = A.input('email', me ? me.email : '', { type: 'email', autocomplete: 'email' });
    const ref = A.input('order_ref', nr, { placeholder: 'z. B. 12' }), PART = { beide: 'Fahrzeugarbeiten und Vermittlung', arbeit: 'Nur die Fahrzeugarbeiten', vermittlung: 'Nur die Vermittlung' }, part = A.select('part', PART, 'beide');
    const form = () => { msg.replaceChildren(); box.replaceChildren(A.field('Dein Name', name), A.field('Auftragsnummer', ref, 'Steht in deinem Auftrag und in der Bestätigungs-Mail.'), A.field('Was möchtest du widerrufen?', part), A.field('E-Mail für die Eingangsbestätigung', mail), msg,
      el('div', {}, el('button', { class: 'btn primary', type: 'button', onclick: () => {
        if (!name.value.trim() || !ref.value.trim() || !/.+@.+\..+/.test(mail.value)) { msg.replaceChildren(A.alert('err', 'Bitte füll Name, Auftragsnummer und E-Mail aus.')); return; }
        check();
      } }, 'Weiter'))); };
    const check = () => { msg.replaceChildren(); box.replaceChildren(el('h2', {}, 'Bitte prüfen'), el('p', {}, `Hiermit widerrufe ich, ${name.value.trim()}, den Vertrag zu Auftrag ${ref.value.trim()}: ${PART[part.value]}.`), el('p', { class: 'small muted' }, `Die Bestätigung geht an ${mail.value.trim()}. Einen Grund musst du nicht angeben.`), msg,
      el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: async (e) => { const b = e.currentTarget; b.disabled = true;
        try { const r = await A.post('/api/widerruf', { name: name.value, order_ref: ref.value, part: part.value, email: mail.value });
          box.replaceChildren(A.alert('ok', el('b', {}, 'Dein Widerruf ist eingegangen. '), `Eingang: ${r.received}.`), el('p', {}, r.mail ? 'Du bekommst gleich eine Bestätigung per E-Mail.' : 'Bitte mach dir einen Screenshot als Nachweis.')); window.scrollTo(0, 0);
        } catch (er) { b.disabled = false; msg.replaceChildren(A.alert('err', er.message)); } } }, 'Widerruf bestätigen'), el('button', { class: 'btn ghost', type: 'button', onclick: form }, 'Zurück'))); window.scrollTo(0, 0); };
    form();
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Vertrag widerrufen'), el('p', { class: 'muted' }, 'Für Verbraucher. Ein Konto brauchst du dafür nicht.'), box));
  });
  A.route('/rechtliches/:page', ({ page }) => {
    const f = legal[page];
    if (!f) throw new Error('Seite nicht gefunden');
    return A.page(el('article', { class: 'narrow legal stack' }, ...f()));
  });
})();
