'use strict';
// Gemeinsame Helfer. Alle Nutzerinhalte werden als Text eingefügt (kein innerHTML mit Fremddaten).
window.App = (() => {
  const A = { meta: null, me: null, company: null, routes: [] };

  A.el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'required' || k === 'multiple') e[k] = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return e;
  };
  const el = A.el;

  // Statisches, vertrauenswürdiges SVG (nur eigene Icons)
  const ICONS = {
    pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    hall: '<path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-7h10v7"/><path d="M7 17h10"/>',
    brush: '<path d="M4 20l6-6"/><path d="M14 4l6 6-8 8-6-6z"/><path d="M15 9l-2 2"/>',
    car: '<path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="17" r="1.5"/><circle cx="16" cy="17" r="1.5"/>',
  };
  A.icon = (name) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('width', '30'); s.setAttribute('height', '30'); s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name]; // eigene Konstante, keine Fremddaten
    return s;
  };

  A.api = async (method, url, body, isForm = false) => {
    const opt = { method, headers: { 'X-Requested-With': 'fetch' }, credentials: 'same-origin' };
    if (body !== undefined) {
      if (isForm) opt.body = body; else { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    }
    let res;
    try { res = await fetch(url, opt); } catch { throw new Error('Keine Verbindung zum Server. Bitte Internetverbindung prüfen und erneut versuchen.'); }
    let data = null;
    try { data = await res.json(); } catch { /* leer */ }
    if (!res.ok) { const e = new Error((data && data.error) || `Fehler ${res.status}`); e.status = res.status; throw e; }
    return data;
  };
  A.get = (u) => A.api('GET', u);
  A.post = (u, b) => A.api('POST', u, b ?? {});

  A.eur = (c) => (c === null || c === undefined ? '–' : (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));
  A.pct = (bp) => (bp / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' %';
  A.time = (s) => { const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); return isNaN(d) ? '' : d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }; // Server speichert UTC, angezeigt wird die Ortszeit
  A.date = (s) => { if (!s) return '–'; const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
  // Wählbare Leistungen: Standard + eigene Kategorien der Dienstleister (ohne ausgeblendete). area: 'pflege' | 'lack' | undefined = alle
  A.serviceArea = (k) => (k === 'lack' ? 'lack' : ((A.meta.customServices || []).find((c) => c.key === k)?.area || 'pflege'));
  A.isCustomService = (k) => (A.meta.customServices || []).some((c) => c.key === k);
  A.serviceOptions = (area) => {
    const hidden = new Set((A.meta.customServices || []).filter((c) => c.hidden).map((c) => c.key));
    return Object.fromEntries(Object.entries(A.meta.services).filter(([k]) => !hidden.has(k) && (!area || A.serviceArea(k) === area)));
  };
  // Leistungen eines Betriebs mit eigener Beschreibung und „ab“-Preis
  A.serviceDetailList = (c) => el('ul', { class: 'svc-list' }, (c.services || []).map((k) => {
    const d = (c.service_details || {})[k] || {};
    return el('li', {}, el('div', { class: 'svc-head' }, el('b', {}, A.label('services', k)), d.price_cents != null ? el('span', { class: 'svc-price' }, 'ab ' + A.eur(A.withFee(d.price_cents))) : null),
      d.desc ? el('p', { class: 'small muted' }, d.desc) : null);
  }));
  A.label = (map, k) => (A.meta && A.meta[map] && A.meta[map][k]) || k || '–';

  A.toast = (msg) => {
    const t = el('div', { class: 'toast', role: 'status' }, msg);
    document.body.append(t); setTimeout(() => t.remove(), 3500);
  };
  A.alert = (kind, ...kids) => el('div', { class: 'alert ' + kind, role: kind === 'err' ? 'alert' : 'status' }, ...kids);
  A.slogan = () => el('p', { class: 'slogan' }, 'Dein Auto. Dein Profi. ', el('em', {}, 'Deine Wahl.'));
  A.loading = () => el('div', { class: 'loading' }, A.fuchsKopf(), 'Wird geladen …');
  A.loadingSuche = () => el('div', { class: 'loading fx-suchlauf' }, A.fuchsBueste('sucht'), 'Der Fuchs vergleicht Preise in deiner Nähe …');
  A.errorBox = (e, retry) => el('div', { class: 'stack' }, A.alert('err', e.message || String(e)), retry ? el('div', {}, el('button', { class: 'btn ghost', onclick: retry }, 'Erneut versuchen')) : null);

  A.statusChip = (s) => {
    const cls = { offen: 'green', angebote: 'blue', vergeben: 'purple', in_bearbeitung: 'purple', fertig_gemeldet: 'blue', bestaetigt: 'green', abgeschlossen: '', storniert: 'err', zurueckgezogen: 'err', klaerung: 'warn' }[s] ?? '';
    return el('span', { class: 'chip ' + cls }, A.label('requestStatus', s));
  };
  A.locChip = (l) => el('span', { class: 'chip ' + ({ mobil: 'green', betrieb: 'purple', beides: 'blue' }[l] || '') }, { mobil: 'Mobil beim Kunden', betrieb: 'Halle / Werkstatt', beides: 'Flexibel: mobil oder Betrieb' }[l] || l);

  // Formularfelder
  A.field = (label, input, hint) => el('label', { class: 'f' }, label, hint ? el('span', { class: 'hint' }, hint) : null, input);
  A.input = (name, value, attrs = {}) => el('input', { type: 'text', name, id: 'f_' + name, value: value ?? '', ...attrs });
  A.select = (name, map, value, { placeholder = 'Bitte wählen', ...attrs } = {}) =>
    el('select', { name, id: 'f_' + name, ...attrs }, el('option', { value: '' }, placeholder),
      Object.entries(map).map(([k, v]) => el('option', { value: k, selected: k === value }, v)));
  A.radios = (name, map, value, legend, hints = {}) => el('fieldset', {}, el('legend', {}, legend),
    el('div', { class: 'choices' }, Object.entries(map).map(([k, v]) => el('label', { class: 'choice' },
      el('input', { type: 'radio', name, value: k, checked: k === value }), el('span', {}, v, hints[k] ? el('small', {}, hints[k]) : null)))));
  // Mehrfachauswahl als große Karten
  A.checks = (name, map, values, legend, hint) => el('fieldset', {}, el('legend', {}, legend, hint ? el('span', { class: 'legend-hint' }, ' ' + hint) : null),
    el('div', { class: 'choices' }, Object.entries(map).map(([k, v]) => el('label', { class: 'choice multi' },
      el('input', { type: 'checkbox', name, value: k, 'data-multi': '1', checked: (values || []).includes(k) }), el('span', {}, v)))));
  A.serviceList = (x) => {
    if (Array.isArray(x.services) && x.services.length) return x.services;
    if (typeof x.services === 'string') { try { const l = JSON.parse(x.services); if (Array.isArray(l) && l.length) return l; } catch { /* alt */ } }
    return x.service ? [x.service] : [];
  };
  A.serviceText = (x) => A.serviceList(x).map((s) => A.label('services', s)).join(' + ');
  A.checkbox = (name, label, checked) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name, checked }), el('span', {}, label));
  A.formData = (form) => {
    const o = {};
    for (const e of form.elements) {
      if (!e.name || e.type === 'file') continue;
      if (e.type === 'checkbox') { if (e.dataset.multi) { (o[e.name] ||= []); if (e.checked) o[e.name].push(e.value); } else o[e.name] = e.checked; }
      else if (e.type === 'radio') { if (e.checked) o[e.name] = e.value; else if (!(e.name in o)) o[e.name] = ''; }
      else o[e.name] = e.value;
    }
    return o;
  };

  A.dialog = (title, bodyNodes) => {
    const d = el('dialog', { 'aria-label': title }, el('div', { class: 'card pad-lg stack' }, el('h2', {}, title), ...bodyNodes));
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal();
    return d;
  };

  // Füllt den Ort, sobald die Postleitzahl komplett ist. Von Hand Eingetipptes bleibt stehen.
  A.linkPlz = (plz, city) => {
    let auto = city.value ? null : '';
    const run = async () => {
      if (!/^\d{5}$/.test(plz.value) || (city.value && city.value !== auto)) return;
      try { const r = await A.get('/api/plz/' + plz.value); if (r.city && (!city.value || city.value === auto)) { city.value = r.city; auto = r.city; } } catch { /* dann eben von Hand */ }
    };
    plz.addEventListener('input', run); run();
  };
  A.photoNotice = () => A.alert('info', 'Fotos sind freiwillig. Bitte achte darauf, dass Kennzeichen, Personen und Dokumente möglichst nicht zu sehen sind. Erlaubt: JPG oder PNG, je höchstens 8 MB. Standortdaten (EXIF) entfernen wir automatisch.');

  // Router
  A.route = (pattern, fn) => A.routes.push({ re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });
  A.go = (hash) => { if (location.hash === hash) A.render(); else location.hash = hash; };
  A.render = async () => {
    const path = (location.hash.replace(/^#/, '') || '/').split('?')[0];
    const params = new URLSearchParams(location.hash.split('?')[1] || '');
    // Werbe-Link (?ref=CODE) merken, bis sich jemand registriert
    if (params.get('ref')) { try { sessionStorage.setItem('mhl_ref', params.get('ref').trim().toUpperCase().slice(0, 16)); } catch { /* egal */ } }
    const root = document.getElementById('app');
    document.body.classList.remove('fullscreen');
    // Nach der Registrierung zuerst auswählen: Profi suchen oder Profi sein
    if (A.me && !A.me.role_chosen && path !== '/rolle' && !path.startsWith('/rechtliches/')) { A.go('#/rolle'); return; }
    document.getElementById('nav').classList.remove('open');
    document.getElementById('menuBtn').setAttribute('aria-expanded', 'false');
    for (const r of A.routes) {
      const m = r.re.exec(path);
      if (!m) continue;
      root.replaceChildren(el('div', { class: 'wrap' }, path === '/start' && params.get('plz') ? A.loadingSuche() : A.loading()));
      try {
        const node = await r.fn({ ...(m.groups || {}) }, params);
        root.replaceChildren(node);
      } catch (e) {
        if (e.status === 401) { A.go('#/anmelden?next=' + encodeURIComponent(location.hash)); return; }
        root.replaceChildren(el('div', { class: 'wrap page' }, A.errorBox(e, () => A.render())));
      }
      A.renderNav(path);
      if (A.bell) A.bell.refresh();
      if (A.teamBtn) A.teamBtn.refresh();
      window.scrollTo(0, 0);
      root.focus({ preventScroll: true });
      return;
    }
    root.replaceChildren(el('div', { class: 'wrap page' }, el('h1', {}, 'Seite nicht gefunden'), A.fuchsSagt('sucht', 'Hier habe ich nichts gefunden. ', el('a', { href: '#/' }, 'Zur Startseite'))));
  };
  A.refCode = () => { try { return sessionStorage.getItem('mhl_ref') || ''; } catch { return ''; } };
  A.page = (...kids) => el('div', { class: 'wrap page' }, ...kids);

  A.loadMe = async () => {
    const r = await A.get('/api/me');
    A.me = r.user; A.company = r.company;
  };
  // Rundes Profilbild zum Antippen: wählt ein Bild und lädt es hoch
  A.photoPicker = ({ photo, name, hint, upload, remove }) => {
    const msg = el('div');
    const inp = el('input', { type: 'file', accept: 'image/jpeg,image/png', class: 'sr', id: 'profilbild' });
    inp.addEventListener('change', async () => {
      if (!inp.files.length) return;
      msg.replaceChildren(el('span', { class: 'small muted' }, 'Wird hochgeladen …'));
      try { await upload(inp.files[0]); await A.loadMe(); A.toast('Profilbild gespeichert'); A.render(); } catch (e) { inp.value = ''; msg.replaceChildren(A.alert('err', e.message)); }
    });
    return el('div', { class: 'photo-pick' }, inp,
      el('label', { for: 'profilbild', class: 'pp-round' }, photo ? el('img', { src: '/api/files/' + photo, alt: 'Dein Profilbild' }) : el('span', { 'aria-hidden': 'true' }, A.initials(name)), el('i', { 'aria-hidden': 'true' }, '+')),
      el('div', { class: 'stack tight' }, el('label', { for: 'profilbild', class: 'btn ghost sm' }, photo ? 'Bild ändern' : 'Profilbild hochladen'),
        photo ? el('button', { class: 'link small', type: 'button', onclick: async () => { try { await remove(); await A.loadMe(); A.toast('Bild entfernt'); A.render(); } catch (e) { msg.replaceChildren(A.alert('err', e.message)); } } }, 'Bild entfernen') : null,
        el('span', { class: 'small muted' }, hint), msg));
  };
  A.logout = async () => { await A.post('/api/auth/logout'); await A.loadMe(); A.go('#/wege'); };
  // Alles, was man selten braucht: am Computer unter „Mehr“, am Handy auf der Profil-Seite
  A.moreLinks = () => {
    const t = A.me.team_role || 'inhaber', office = ['buero', 'teamleiter'].includes(t);
    return [['#/kalender', 'Kalender'], ['#/meine-angebote', 'Meine Angebote'], ['#/gemerkt', 'Gemerkte Anfragen'], ...(office ? [] : [['#/leistungen', 'Leistungen & Preise'], ['#/profil', 'Stammdaten'], ['#/zahlungen', 'Online-Zahlung']]),
      ['#/mitarbeiter', 'Mitarbeiter'], ['#/office', 'Büro-Übersicht'], ...(t === 'inhaber' ? [['#/team', 'Team-Zugänge']] : []), ...(office ? [] : [['#/abos', 'Preise']]), ['#/konto-sicherheit', 'Passwort & Konto']];
  };
  A.renderNav = (path) => {
    const nav = document.getElementById('nav');
    const isActive = (href) => { const h = href.split('?')[0], p = '#' + path; return h !== '#/' && (p === h || p.startsWith(h + '/')); };
    const link = (href, text) => el('a', { href, class: isActive(href) ? 'active' : null, 'aria-current': isActive(href) ? 'page' : null }, text);
    const NAV_ICONS = { home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>', doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>', help: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V17c3.5 2.5 8.5 2.5 12 0v-5.5"/><path d="M22 9v6"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>' };
    const iconLink = (href, text, ic) => { const a = link(href, text); const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = NAV_ICONS[ic]; a.prepend(s); a.classList.add('has-icon'); return a; }; // eigene Konstanten
    const items = [];
    const role = A.me && A.me.role;
    // Der Preisvergleich ist für Kunden: Auf den Seiten für Dienstleister und Partner steht er nicht im Menü
    const fuerProfis = /^\/(auftraege|job|abos|partner)(\/|$)/.test(path) || (path === '/konto' && /[?&]rolle=(betrieb|partner)/.test(location.hash));
    if (!role) items.push(fuerProfis ? null : link('#/start', 'Preisvergleich'), link('#/konto?tab=registrieren&rolle=betrieb', 'Für Aufbereiter'), link('#/b2b', 'Für Firmen'), link('#/tutorial', 'Tutorial'), link('#/konto?tab=anmelden', 'Anmelden'));
    if (A.me && !A.me.role_chosen) items.length = 0;
    // Wenige feste Punkte: am Computer oben, am Handy als Leiste unten
    let tabs = [];
    if (role === 'kunde' && A.me.role_chosen) tabs = [['#/start', 'Vergleichen', 'search'], ['#/meine-anfragen', 'Anfragen', 'doc'], ['#/tutorial', 'Tutorial', 'help'], ['#/mein-profil', 'Profil', 'user']];
    const teamRole = (A.me && A.me.team_role) || 'inhaber';
    if (role === 'betrieb' && A.me.role_chosen && teamRole === 'mitarbeiter') {
      items.push(iconLink('#/meine-auftraege', 'Meine Autos', 'doc'), iconLink('#/kalender', 'Kalender', 'home'), link('#/tutorial', 'Tutorial'), link('#/konto-sicherheit', 'Passwort & Konto'),
        el('button', { class: 'link', onclick: A.logout }, 'Abmelden'));
    } else if (role === 'betrieb' && A.me.role_chosen) tabs = [['#/heute', 'Heute', 'home'], ['#/auftraege', 'Anfragen', 'search'], ['#/meine-auftraege', 'Aufträge', 'doc'], ['#/tutorial', 'Tutorial', 'help'], ['#/auftritt', 'Profil', 'user']];
    const parent = { '/anfrage': '#/meine-anfragen', '/auftrag': role === 'kunde' ? '#/meine-anfragen' : '#/meine-auftraege', '/job': '#/auftraege', '/kalender': '#/heute', '/meine-angebote': '#/auftraege', '/gemerkt': '#/auftraege' };
    const here = path === '/anfrage/neu' ? '#/start' : parent['/' + path.split('/')[1]] || '#' + path;
    const tab = ([href, text, ic]) => { const a = iconLink(href, text, ic); const on = here === href; a.classList.toggle('active', on); if (on) a.setAttribute('aria-current', 'page'); return a; };
    items.push(...tabs.map(tab));
    if (tabs.length && role === 'betrieb') items.push(el('details', { class: 'nav-more' }, el('summary', {}, 'Mehr'), el('div', { class: 'nav-more-menu' }, A.moreLinks().map(([h, t]) => link(h, t)), el('button', { class: 'link', onclick: A.logout }, 'Abmelden'))));
    const bar = document.getElementById('tabbar');
    bar.replaceChildren(...tabs.map(tab)); bar.hidden = !tabs.length;
    document.body.classList.toggle('has-tabs', !!tabs.length);
    if (role === 'partner') items.push(link('#/partnerbereich', 'Partnerbereich'), link('#/valu', 'Valu-Abo'), link('#/partner', 'So funktioniert’s'), link('#/tutorial', 'Tutorial'), link('#/konto-sicherheit', 'Passwort & Konto'));
    if (role === 'admin') items.push(link('#/verwaltung', 'Verwaltung'), link('#/auftraege', 'Auftragsübersicht'), link('#/tutorial', 'Tutorial'), link('#/konto-sicherheit', 'Passwort & Konto'));
    if (role && role !== 'betrieb') items.push(el('button', { class: 'link', onclick: async () => { await A.post('/api/auth/logout'); await A.loadMe(); A.go('#/'); } }, 'Abmelden'));
    nav.replaceChildren(...items.filter(Boolean));
    document.body.classList.toggle('logged-in', !!role);
    // immer nur ein Aufklapp-Menü offen
    const drops = nav.querySelectorAll('details.nav-more');
    drops.forEach((d) => d.addEventListener('toggle', () => { if (d.open) drops.forEach((x) => { if (x !== d) x.open = false; }); }));
    // Profil-Symbol oben rechts: führt immer zurück in den eigenen Bereich
    const chip = document.getElementById('userChip');
    if (chip) {
      const dest = role === 'betrieb' ? (teamRole === 'mitarbeiter' ? ['#/meine-auftraege', 'Deine Autos'] : ['#/heute', 'Heute']) : role === 'partner' ? ['#/partnerbereich', 'Dein Partnerbereich'] : role === 'kunde' ? ['#/mein-profil', 'Mein Profil'] : role === 'admin' ? ['#/verwaltung', 'Verwaltung'] : null;
      chip.hidden = !dest || (A.me && !A.me.role_chosen);
      if (dest && !chip.hidden) {
        const name = (role === 'betrieb' && A.company && A.company.name) || (role === 'partner' && A.me.company_name) || A.me.name || '';
        chip.href = dest[0]; chip.title = dest[1]; chip.setAttribute('aria-label', dest[1] + (name ? ': ' + name : ''));
        chip.classList.toggle('active', ('#' + path).startsWith(dest[0]));
        chip.replaceChildren(el('span', { class: 'uc-avatar', 'aria-hidden': 'true' }, A.me.photo ? el('img', { src: '/api/files/' + A.me.photo, alt: '' }) : (name.trim()[0] || '?').toUpperCase()), el('span', { class: 'uc-name' }, name));
      }
    }
    document.getElementById('menuBtn').hidden = items.length === 0;
  };
  return A;
})();
// Aufklapp-Menüs in der Navigation schließen, wenn man daneben tippt oder Esc drückt
document.addEventListener('click', (e) => { document.querySelectorAll('#nav details.nav-more[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('#nav details.nav-more[open]').forEach((d) => { d.open = false; d.querySelector('summary')?.focus(); }); });
