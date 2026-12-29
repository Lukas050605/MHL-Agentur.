'use strict';
(() => {
  const A = window.App, el = A.el;
  const DRAFT_KEY = 'mhl_anfrage_entwurf';
  const saveDraft = (d) => { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* egal */ } };
  const loadDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } };
  const clearDraft = () => { try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* egal */ } };

  // ---------- Anfrage-Assistent (neu & bearbeiten) ----------
  // Ablauf: 1 Was und wo → 2 Auto und Foto → 3 Kontakt (nur ohne Konto). Die Anschrift wird erst bei der Beauftragung gefragt.
  // Ohne Anmeldung ausfüllbar: Das Konto entsteht erst im letzten Schritt beim Absenden.
  const loadTarget = async (existing, q) => {
    const id = existing ? existing.target && existing.target.id : /^\d+$/.test(q.get('betrieb') || '') && q.get('betrieb');
    if (!id) return null;
    try { return (await A.get('/api/companies/' + id)).company; }
    catch (e) { if (existing) return null; throw new Error('Dieser Betrieb ist gerade nicht verfügbar. Stell deine Anfrage bitte an alle passenden Betriebe.'); }
  };
  async function wizard(existing, q) {
    const m = A.meta;
    const was = q.get('was');
    const areaFromQ = was === 'lack' ? 'lack' : was ? 'mobil' : { mobil: 'mobil', halle: 'halle', lack: 'lack' }[q.get('bereich')] || '';
    const [{ profile, vehicles }, target] = await Promise.all([
      A.me ? A.get('/api/my/profile') : { profile: { name: '', phone: '', email: '' }, vehicles: [] },
      loadTarget(existing, q)]);
    const guest = !A.me;
    // Gezielte Anfrage: nur Bereiche, Orte und Leistungen anbieten, die der Betrieb auch macht
    const only = target && !(existing && existing.target.open) ? target : null;
    const pick = (map, ok) => Object.fromEntries(Object.entries(map).filter(([k]) => ok(k)));
    const care = only && only.services.some((s) => A.serviceArea(s) !== 'lack');
    const areas = only ? pick(m.areas, (k) => (k === 'lack' ? only.services.includes('lack') : care && (k === 'mobil' ? only.mobile : only.workshop))) : m.areas;
    const locations = only ? pick(m.locations, (k) => (k === 'mobil' ? only.mobile : k === 'betrieb' ? only.workshop : only.mobile && only.workshop)) : m.locations;
    const defaultLoc = (area) => { const w = { mobil: 'mobil', halle: 'betrieb', lack: 'beides' }[area]; return locations[w] ? w : Object.keys(locations)[0]; };
    const d = existing || loadDraft() || {};
    if (!existing && areaFromQ && (!d.area || (areaFromQ === 'lack') !== (d.area === 'lack'))) { d.area = areaFromQ; d.location_pref = ''; d.services = []; }
    if (!existing && was === 'glanz' && !(d.services || []).length) d.services = ['politur'];
    if (!existing && /^\d{5}$/.test(q.get('plz') || '')) d.plz = q.get('plz');
    if (d.area && !areas[d.area]) d.area = '';
    if (!d.area) d.area = Object.keys(areas)[0];
    if (d.location_pref && !locations[d.location_pref]) d.location_pref = '';
    if (!d.location_pref) d.location_pref = defaultLoc(d.area);
    const budgetEuro = d.budget_cents != null ? String(d.budget_cents / 100).replace('.', ',') : (d.budget || '');
    let step = 1;
    const STEPS = ['Was und wo', 'Dein Auto', ...(guest ? ['Kontakt'] : [])], LAST = STEPS.length;

    const form = el('form', { class: 'stack', id: 'wizardForm', novalidate: true });
    const sec = (n, ...kids) => el('section', { class: 'card pad-lg stack', 'data-step': n }, ...kids);
    const services = (area) => { const o = A.serviceOptions(area === 'lack' ? 'lack' : 'pflege'); return only ? pick(o, (k) => only.services.includes(k)) : o; };
    const serviceBox = el('div');
    const kindOf = () => { const r = form.querySelector('input[name=kind]:checked'); return r ? r.value : d.area === 'lack' ? 'lack' : 'pflege'; };
    const areaOf = (f) => (kindOf() === 'lack' ? 'lack' : f.location_pref === 'betrieb' ? 'halle' : 'mobil');
    const renderServices = () => {
      const lack = kindOf() === 'lack';
      const had = d.services || (d.service ? [d.service] : []);
      const pre = lack ? ['lack', ...had.filter((s) => s !== 'lack' && A.serviceArea(s) === 'lack')] : had.filter((s) => A.serviceArea(s) !== 'lack');
      const opts = services(lack ? 'lack' : 'pflege');
      if (!lack && Object.keys(opts).length === 1) pre.splice(0, 9, Object.keys(opts)[0]);
      const box = A.checks('services', opts, pre, lack ? 'Leistung' : 'Was genau?', lack ? undefined : '(antippen, mehrere möglich)');
      box.classList.add('compact'); box.hidden = lack && Object.keys(opts).length < 2;
      serviceBox.replaceChildren(box);
    };
    const paintBox = el('div', { class: 'stack' },
      el('p', { class: 'small muted' }, 'Unsicher? Dann lass es so stehen, der Betrieb schaut sich das Foto an. Ob es mobil geht, bestätigt er im Angebot.'),
      el('div', { class: 'form-grid' },
        A.field('Betroffenes Bauteil', A.select('damage_part', m.parts, d.damage_part || 'unsicher')),
        A.field('Schadensart', A.select('damage_type', m.damageTypes, d.damage_type || 'unsicher')),
        A.field('Ungefähre Größe', A.select('damage_size', m.damageSizes, d.damage_size || 'unsicher'))));
    const mobileBox = el('div', { class: 'stack' }, el('h3', {}, 'Wenn der Betrieb zu dir kommt'),
      A.radios('mobile_parking', m.tristate, d.mobile_parking || 'unsicher', 'Geeigneter Stellplatz vorhanden?'),
      A.radios('mobile_power', m.tristate, d.mobile_power || 'unsicher', 'Strom verfügbar?'),
      A.radios('mobile_water', m.tristate, d.mobile_water || 'unsicher', 'Wasser verfügbar (falls benötigt)?'));
    const fleetBox = el('div', {}, A.field('Anzahl der Fahrzeuge', A.input('fleet_count', d.fleet_count || '', { type: 'number', min: 1, inputmode: 'numeric' })));
    const isPaint = (f) => (f.services || []).includes('lack');

    // Fahrzeug: gespeichertes wählen oder neu eingeben
    const vehOpts = Object.fromEntries(vehicles.map((v) => [String(v.id), `${v.nickname ? v.nickname + ': ' : ''}${v.make} ${v.model}`]));
    const vehHints = Object.fromEntries(vehicles.map((v) => [String(v.id), v.last_cleaning_on ? 'Letzte Reinigung: ' + A.date(v.last_cleaning_on) : 'Letzte Reinigung: unbekannt']));
    const newVeh = el('div', { class: 'stack' },
      el('div', { class: 'form-grid' },
        A.field('Marke', A.input('vehicle_make', d.vehicle_make, { placeholder: 'z. B. VW' })),
        A.field('Modell', A.input('vehicle_model', d.vehicle_model, { placeholder: 'z. B. Golf' })),
        A.field('Fahrzeugtyp', A.select('vehicle_type', m.vehicleTypes, d.vehicle_type))),
      existing ? null : A.checkbox('save_vehicle', 'Fahrzeug in meinem Profil speichern', true));
    const vehChoice = vehicles.length ? A.radios('vehicle_id', { ...vehOpts, '': 'Anderes Fahrzeug eingeben' }, d.vehicle_id ? String(d.vehicle_id) : String(vehicles[0].id), 'Welches Fahrzeug?', { ...vehHints, '': 'Marke, Modell und Typ angeben' }) : null;

    const photosBox = el('div', { class: 'stack' });
    const renderPhotos = () => {
      const f = A.formData(form);
      photosBox.replaceChildren(el('h3', {}, 'Foto dazu? ', el('span', { class: 'legend-hint' }, '(hilft beim Preis)')), el('p', { class: 'small muted' }, 'JPG oder PNG. Bitte ohne Kennzeichen und Personen. Standortdaten entfernen wir.'),
        isPaint(f)
          ? el('div', { class: 'form-grid' },
            A.field('Detailfoto des Schadens', el('input', { type: 'file', name: 'photo_detail', accept: 'image/jpeg,image/png', multiple: true })),
            A.field('Übersichtsbild (ganzes Bauteil/Fahrzeugseite)', el('input', { type: 'file', name: 'photo_uebersicht', accept: 'image/jpeg,image/png', multiple: true })))
          : A.field('Foto auswählen', el('input', { type: 'file', name: 'photo_allgemein', accept: 'image/jpeg,image/png', multiple: true })),
        ...(existing ? [el('p', { class: 'small muted' }, 'Bereits hochgeladene Fotos verwaltest du in der Anfrage-Ansicht.')] : []));
    };

    // Gast: Konto im letzten Schritt anlegen oder anmelden
    const newBox = el('div', { class: 'stack' },
      el('div', { class: 'form-grid' },
        A.field('Name', A.input('acc_name', '', { autocomplete: 'name' })),
        A.field('Telefon', A.input('acc_phone', '', { type: 'tel', autocomplete: 'tel' }), 'Bekommt nur der Betrieb, den du beauftragst.')),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'acc_terms' }), el('span', {}, 'Ich habe die ', el('a', { href: '#/rechtliches/vermittlungsbedingungen', target: '_blank' }, 'Vermittlungsbedingungen'), ' und die ', el('a', { href: '#/rechtliches/datenschutz', target: '_blank' }, 'Datenschutzinformationen'), ' gelesen.')));
    const modes = A.radios('acc_mode', { neu: 'Neu hier', login: 'Ich hab schon ein Konto' }, 'neu', 'Bist du schon dabei?'); modes.classList.add('compact');
    const accountBox = guest ? el('div', { class: 'stack' },
      modes,
      el('div', { class: 'form-grid' },
        A.field('E-Mail', A.input('acc_email', '', { type: 'email', autocomplete: 'email' })),
        A.field('Passwort', A.input('acc_password', '', { type: 'password', autocomplete: 'current-password' }), 'Neues Konto: mindestens 10 Zeichen')),
      newBox) : null;

    const kinds = { ...(!only || care ? { pflege: 'Reinigung & Pflege' } : {}), ...(areas.lack ? { lack: 'Kratzer & Lackschaden' } : {}) };
    const kindBox = A.radios('kind', kinds, d.area === 'lack' ? 'lack' : 'pflege', 'Worum geht’s?'); kindBox.classList.add('compact'); kindBox.hidden = Object.keys(kinds).length < 2;
    const LOC = { mobil: 'Zu mir kommen', betrieb: 'Ich bringe es hin', beides: 'Beides okay' };
    const locBox = A.radios('location_pref', pick(LOC, (k) => locations[k]), d.location_pref, 'Wo soll’s passieren?'); locBox.classList.add('compact');
    const plzIn = A.input('plz', d.plz, { inputmode: 'numeric', maxlength: 5, autocomplete: 'postal-code' }), cityIn = A.input('city', d.city, { autocomplete: 'address-level2' });
    A.linkPlz(plzIn, cityIn);
    const more = el('details', { class: 'more-box', open: existing || d.customer_type === 'flotte' ? true : null }, el('summary', {}, 'Mehr angeben (freiwillig)'),
      el('div', { class: 'stack' },
        A.field('Budget in €', A.input('budget', budgetEuro, { inputmode: 'decimal', placeholder: 'z. B. 150' }), 'Was darf es insgesamt kosten? Betriebe sehen es.'),
        A.radios('recurrence', { einmalig: 'Einmalig', regelmaessig: 'Regelmäßig' }, d.recurrence || 'einmalig', 'Wie oft?'),
        A.radios('customer_type', { privat: 'Mein Auto', flotte: 'Firmenflotte' }, d.customer_type || 'privat', 'Privat oder Firma?'), fleetBox, mobileBox,
        target && !existing ? A.checkbox('target_open', `Auch andere Betriebe dürfen mir ein Angebot machen (sonst sieht nur ${target.name} die Anfrage)`, false) : null));
    form.append(
      sec(1, kindBox, serviceBox, locBox,
        el('div', { class: 'form-grid' }, A.field('Postleitzahl', plzIn), A.field('Ort', cityIn))),
      sec(2, vehChoice, newVeh, paintBox, photosBox,
        A.field('Noch was wichtig? (freiwillig)', el('textarea', { name: 'description', id: 'f_description', maxlength: 3000, placeholder: 'z. B. Hundehaare im Kofferraum' }, d.description || ''), 'Bitte keine Namen, Nummern oder Adressen.'),
        A.field('Wann?', A.select('timeframe', m.timeframes, d.timeframe || 'flexibel')), more),
      ...(guest ? [sec(3, el('h2', {}, 'Wohin mit den Angeboten?'), el('p', { class: 'small muted' }, 'Deine Kontaktdaten bekommt nur der Betrieb, den du beauftragst.'), accountBox)] : []));

    const msg = el('div');
    const progress = el('div', { class: 'progress p' + LAST, role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': LAST });
    const stepLabel = el('p', { class: 'small muted' });
    // Der Fuchs begleitet durch die Schritte
    const FUCHS = { 1: ['zeigt', 'Tipp an, was dein Auto braucht, und sag mir, wo es steht.'], 2: ['prueft', 'Je genauer du dein Auto beschreibst, desto besser passt der Preis. Ein Foto hilft.'], 3: ['marke', 'Letzter Schritt. Wohin dürfen die Angebote kommen?'] };
    const fuchs = el('div', { 'aria-live': 'polite' }); let fuchsStep = 0;
    const fuchsZeigen = () => { if (fuchsStep === step) return; fuchsStep = step; fuchs.replaceChildren(existing ? '' : A.fuchsSagt(...FUCHS[step])); };
    const back = el('button', { type: 'button', class: 'btn ghost' }, 'Zurück');
    const next = el('button', { type: 'button', class: 'btn primary' }, 'Weiter');
    const submit = el('button', { type: 'submit', form: 'wizardForm', class: 'btn primary' }, existing ? 'Änderungen speichern' : 'Kostenlos anfragen');

    const sync = () => {
      const f = A.formData(form);
      paintBox.hidden = !isPaint(f);
      mobileBox.hidden = f.location_pref === 'betrieb' || !f.location_pref;
      fleetBox.hidden = f.customer_type !== 'flotte';
      newVeh.hidden = vehicles.length > 0 && f.vehicle_id !== '';
      for (const s of form.querySelectorAll('[data-step]')) s.hidden = Number(s.dataset.step) !== step;
      progress.replaceChildren(...STEPS.map((_, i) => el('span', { class: i < step ? 'on' : '' })));
      progress.setAttribute('aria-valuenow', step);
      fuchsZeigen();
      stepLabel.textContent = `Schritt ${step} von ${LAST} · ${STEPS[step - 1]}`;
      if (guest) newBox.hidden = f.acc_mode === 'login';
      back.hidden = step === 1; next.hidden = step === LAST; submit.hidden = step !== LAST;
      if (!existing) { const x = { ...f, area: areaOf(f) }; delete x.kind; for (const k of Object.keys(x)) if (k.startsWith('acc_')) delete x[k]; saveDraft(x); }
    };
    const checkStep = () => {
      const f = A.formData(form);
      if (step === 1 && !(f.services || []).length) return 'Tippe an, was gemacht werden soll.';
      if (step === 1 && !/^\d{5}$/.test(f.plz)) return 'Bitte deine Postleitzahl mit 5 Ziffern angeben.';
      const need = { 1: [['city', 'Bitte den Ort angeben']], 2: vehicles.length && f.vehicle_id ? [] : [['vehicle_make', 'Welche Marke ist dein Auto?'], ['vehicle_model', 'Welches Modell ist dein Auto?'], ['vehicle_type', 'Bitte den Fahrzeugtyp wählen']] }[step] || [];
      if (step === 2 && f.customer_type === 'flotte') need.push(['fleet_count', 'Bitte die Anzahl der Fahrzeuge angeben']);
      const miss = need.find(([k]) => !f[k]);
      return miss ? miss[1] : null;
    };
    form.addEventListener('change', (e) => {
      if (e.target.name === 'kind') { renderServices(); const r = form.querySelector(`input[name=location_pref][value=${defaultLoc(e.target.value === 'lack' ? 'lack' : 'mobil')}]`); if (r) r.checked = true; renderPhotos(); }
      if (e.target.name === 'services') renderPhotos();
      sync();
    });
    form.addEventListener('input', () => msg.replaceChildren()); // Fehlermeldung weg, sobald jemand sie behebt
    next.addEventListener('click', () => { const err = checkStep(); if (err) { msg.replaceChildren(A.alert('err', err)); return; } msg.replaceChildren(); step++; sync(); window.scrollTo(0, 0); });
    back.addEventListener('click', () => { msg.replaceChildren(); step--; sync(); });

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = A.formData(form);
      if (step < LAST) { next.click(); return; }
      const err = checkStep(); if (err) { msg.replaceChildren(A.alert('err', err)); return; }
      f.area = areaOf(f); delete f.kind; f.budget_none = !f.budget;
      f.address_private = existing ? existing.address_private : '';
      if (guest && !A.me) {
        const need = [['acc_email', 'Bitte deine E-Mail angeben'], ['acc_password', 'Bitte ein Passwort angeben'], ...(f.acc_mode === 'login' ? [] : [['acc_name', 'Bitte deinen Namen angeben'], ['acc_phone', 'Bitte deine Telefonnummer angeben'], ['acc_terms', 'Bitte bestätige die Vermittlungsbedingungen und die Datenschutzinformationen']])].find(([k]) => !f[k]);
        if (need) { msg.replaceChildren(A.alert('err', need[1])); return; }
      }
      submit.disabled = true; msg.replaceChildren(A.loading());
      try {
        if (guest && !A.me) {
          if (f.acc_mode === 'login') {
            await A.post('/api/auth/login', { email: f.acc_email, password: f.acc_password });
            const { user } = await A.get('/api/me');
            if (user && !user.role_chosen) await A.post('/api/auth/choose-role', { role: 'kunde' });
            else if (user && user.role !== 'kunde') { await A.post('/api/auth/logout'); throw new Error('Das ist kein Kundenkonto. Bitte nimm ein anderes Konto oder leg mit einer anderen E-Mail ein neues an.'); }
          } else await A.post('/api/auth/register', { role: 'kunde', name: f.acc_name, phone: f.acc_phone, email: f.acc_email, password: f.acc_password, accept_terms: f.acc_terms, ref: A.refCode() });
          await A.loadMe(); // ab hier angemeldet: Ein zweiter Versuch legt kein weiteres Konto an
        }
        for (const k of Object.keys(f)) if (k.startsWith('acc_')) delete f[k];
        let id;
        if (existing) { await A.api('PUT', '/api/requests/' + existing.id, f); id = existing.id; }
        else id = (await A.post('/api/requests', { ...f, target_company_id: target ? target.id : undefined })).id;
        const problems = [];
        for (const label of ['allgemein', 'detail', 'uebersicht']) {
          const inp = form.querySelector(`input[name=photo_${label}]`);
          if (!inp || !inp.files.length) continue;
          const fd = new FormData(); fd.append('label', label);
          for (const file of inp.files) fd.append('photos', file);
          try { await A.api('POST', `/api/requests/${id}/photos`, fd, true); } catch (e) { problems.push(e.message); }
        }
        clearDraft(); await A.loadMe();
        A.go('#/anfrage/' + id + (problems.length ? '?fotofehler=' + encodeURIComponent(problems.join(' · ')) : ''));
        A.toast(existing ? 'Anfrage gespeichert' : target ? `Deine Anfrage ist bei ${target.name}` : 'Deine Anfrage ist online');
      } catch (e) { msg.replaceChildren(A.alert('err', e.message)); submit.disabled = false; }
    });

    renderServices(); renderPhotos(); sync();
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, existing ? 'Anfrage bearbeiten' : target ? 'Anfrage an ' + target.name : 'Was soll gemacht werden?'),
      target && !existing ? A.alert('info', 'Deine Anfrage geht direkt an ', el('b', {}, target.name), '. ', el('a', { href: '#/anfrage/neu' }, 'Lieber an alle passenden Betriebe')) : null,
      fuchs, stepLabel, progress, form,
      msg, el('div', { class: 'row between wiz-actions' }, back, next, submit)));
  }

  // ---------- Start nach der Anmeldung: Profi in der Nähe finden ----------
  A.route('/start', async (_, q) => {
    if (A.me && A.me.role !== 'kunde') { A.go(A.homeFor()); return el('div'); }
    const NEEDS = {
      pflege: ['Innen & außen sauber', '/img/bereich-mobil.jpg'],
      glanz: ['Politur & Glanz', '/img/bereich-halle.jpg'],
      lack: ['Kratzer & Lackschaden', '/img/bereich-lack.jpg'],
    };
    const was = NEEDS[q.get('was')] ? q.get('was') : 'pflege';
    const plz = /^\d{5}$/.test(q.get('plz') || '') ? q.get('plz') : '';
    const msg = el('div');
    const form = el('form', { class: 'find stack', novalidate: true },
      el('fieldset', { class: 'needs' }, el('legend', { class: 'sr' }, 'Was braucht dein Auto?'),
        Object.entries(NEEDS).map(([k, [t, img]]) => el('label', { class: 'need' }, el('input', { type: 'radio', name: 'was', value: k, checked: k === was }), el('span', {}, el('img', { src: img, alt: '', width: 684, height: 248 }), el('b', {}, t))))),
      el('div', { class: 'find-row' }, A.field('Deine Postleitzahl', A.input('plz', plz, { inputmode: 'numeric', maxlength: 5, autocomplete: 'postal-code', placeholder: 'z. B. 61169' })),
        el('button', { class: 'btn primary', type: 'submit' }, 'Profis zeigen')), msg);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const f = A.formData(form);
      if (!/^\d{5}$/.test(f.plz)) { msg.replaceChildren(A.alert('err', 'Bitte gib deine Postleitzahl mit 5 Ziffern ein.')); return; }
      A.go('#/start?' + new URLSearchParams({ was: f.was, plz: f.plz }));
    });

    let results = null;
    if (plz) {
      // Umkreis wächst von allein, bis jemand gefunden ist. Mobil und Halle kommen in eine Liste.
      let companies = [], notices = [], city = null, km = 0;
      for (km of [25, 50, 100]) {
        const parts = await Promise.all((was === 'lack' ? ['lack'] : ['mobil', 'halle']).map((bereich) => A.get('/api/umkreis?' + new URLSearchParams({ plz, bereich, radius: km }))));
        const seen = new Map();
        for (const c of parts.flatMap((p) => p.companies)) if (was !== 'glanz' || c.services.some((s) => ['politur', 'versiegelung', 'komplett'].includes(s))) seen.set(c.id, c);
        companies = [...seen.values()].sort((a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9));
        notices = parts[0].notices; city = parts[0].origin.city;
        if (companies.length || notices.length) break;
      }
      const newReq = '#/anfrage/neu?' + new URLSearchParams({ was, plz });
      const n = companies.length;
      results = el('section', { class: 'stack', id: 'treffer' },
        n ? A.fuchsSagt('sucht', n === 1 ? 'Gefunden! Dieser Profi passt zu deiner Suche.' : `Gefunden! ${n} Profis passen zu deiner Suche.`) : null,
        el('h2', {}, n ? `${n === 1 ? '1 Profi' : n + ' Profis'} in deiner Nähe` : 'Hier ist noch kein Profi dabei'),
        el('p', { class: 'small muted' }, notices.length ? 'PLZ-Region ' + plz.slice(0, 2) : `Bis ${km} km um ${plz}${city ? ' ' + city : ''}`),
        ...notices.map((x) => A.alert('info', x)),
        n > 1 ? el('div', { class: 'card stack all-cta' }, el('b', {}, 'Am einfachsten: einmal anfragen, Angebote vergleichen.'), el('a', { class: 'btn primary', href: newReq }, 'Angebote von allen holen')) : null,
        n ? companies.map((c, i) => A.profileCard(c, { distance_km: c.distance_km, best: i === 0 && n > 1 && c.distance_km != null ? 'Am nächsten dran' : false, actions: [
          el('a', { class: 'btn primary sm', href: newReq + '&betrieb=' + c.id }, 'Anfragen'),
          el('a', { class: 'btn ghost sm', href: '#/firma/' + c.id }, 'Ansehen')] }))
          : el('div', { class: 'card stack' }, el('p', {}, 'Stell deine Anfrage trotzdem ein. Sobald ein passender Betrieb dazukommt, kann er dir ein Angebot machen.'), el('div', {}, el('a', { class: 'btn primary', href: newReq }, 'Anfrage einstellen'))),
        el('p', { class: 'small muted' }, 'Anfragen kostet nichts. Deine Kontaktdaten bekommt nur der Betrieb, den du beauftragst.'));
      if (!A.reduceScroll) setTimeout(() => document.getElementById('treffer')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    }
    return A.page(el('div', { class: 'narrow stack' }, el('p', { class: 'eyebrow-line' }, 'Profis in deiner Nähe'), el('h1', { class: 'h-center' }, 'Was braucht ', el('em', {}, 'dein Auto?')), form, results), results ? null : A.whyBlock());
  });

  A.route('/anfrage/neu', (_, q) => wizard(null, q));
  A.route('/anfrage/:id/bearbeiten', async ({ id }, q) => {
    const r = await A.get('/api/requests/' + encodeURIComponent(id));
    if (!r.editable) return A.page(A.alert('warn', 'Diese Anfrage kann nicht mehr bearbeitet werden, weil der Auftrag bereits vergeben oder die Anfrage geschlossen ist.'));
    const x = r.request;
    return wizard({ ...x, id: x.id, target: x.target, plz: x.plz, address_private: x.address_private, vehicle_id: x.vehicle_id }, q);
  });

  // ---------- Meine Anfragen ----------
  A.route('/meine-anfragen', async () => {
    if (!A.me) { const e = new Error('Bitte anmelden'); e.status = 401; throw e; }
    const { requests } = await A.get('/api/my/requests');
    const nextId = (requests.find((r) => r.offers && !r.order_id && ['offen', 'angebote'].includes(r.status)) || {}).id;
    const look = (r) => { const a = el('a', { class: 'btn primary sm', href: '#/anfrage/' + r.id }, r.offers ? 'Angebote vergleichen' : 'Anfrage ansehen'); return r.id === nextId ? A.markNext(a, 'Nächster Schritt: Angebot ansehen') : a; };
    return A.page(el('div', { class: 'stack' },
      el('div', { class: 'row between' }, el('h1', {}, 'Meine Anfragen'), el('a', { class: 'btn primary', href: '#/anfrage/neu' }, 'Neue Anfrage')),
      requests.length ? requests.map((r) => el('article', { class: 'card stack' },
        el('div', { class: 'chips' }, A.statusChip(r.status), A.locChip(r.location_pref), r.offers ? el('span', { class: 'chip blue' }, `${r.offers} Angebot${r.offers === 1 ? '' : 'e'}`) : null),
        el('h3', {}, A.serviceText(r), ' · ', r.vehicle),
        el('p', { class: 'muted small' }, `Erstellt am ${A.date(r.created_at)} · ${r.city}`),
        el('div', { class: 'row' }, look(r),
          r.order_id ? el('a', { class: 'btn ghost sm', href: '#/auftrag/' + r.order_id }, 'Zum Auftrag') : null)))
        : el('div', { class: 'card empty' }, A.fuchsBueste('zeigt', { klasse: 'fx-mitte' }), el('h3', {}, 'Noch keine Anfragen'), el('p', { class: 'muted' }, 'Stelle jetzt kostenlos deine erste Anfrage ein.'), el('a', { class: 'btn primary', href: '#/anfrage/neu' }, 'Anfrage einstellen'))));
  });

  A.requestFacts = (r) => el('div', { class: 'facts' },
    el('span', {}, el('b', {}, 'Fahrzeug: '), r.vehicle, ' · ', A.label('vehicleTypes', r.vehicle_type)),
    el('span', {}, el('b', {}, 'Gebiet: '), `PLZ ${r.area_approx} ${r.city}`),
    el('span', {}, el('b', {}, 'Zeitraum: '), A.label('timeframes', r.timeframe)),
    el('span', {}, el('b', {}, 'Budget: '), r.budget_cents != null ? A.eur(r.budget_cents) : 'Noch keine Preisvorstellung'),
    el('span', {}, el('b', {}, 'Kunde: '), r.customer_type === 'flotte' ? `Firmenflotte (${r.fleet_count} Fahrzeuge)` : 'Privat'),
    el('span', {}, el('b', {}, 'Rhythmus: '), r.recurrence === 'regelmaessig' ? 'Regelmäßig' : 'Einmalig'),
    r.distance_km != null ? el('span', {}, el('b', {}, 'Entfernung: '), `ca. ${r.distance_km.toLocaleString('de-DE')} km (Luftlinie zwischen PLZ-Mittelpunkten)`) : null);
  A.requestDetails = (r) => el('div', { class: 'stack' },
    r.description ? el('p', {}, r.description) : null,
    r.damage_part ? el('div', { class: 'facts' }, el('span', {}, el('b', {}, 'Bauteil: '), A.label('parts', r.damage_part)), el('span', {}, el('b', {}, 'Schaden: '), A.label('damageTypes', r.damage_type)), el('span', {}, el('b', {}, 'Größe: '), A.label('damageSizes', r.damage_size))) : null,
    r.mobile_parking ? el('div', { class: 'facts' }, el('span', {}, el('b', {}, 'Stellplatz: '), A.label('tristate', r.mobile_parking)), el('span', {}, el('b', {}, 'Strom: '), A.label('tristate', r.mobile_power)), el('span', {}, el('b', {}, 'Wasser: '), A.label('tristate', r.mobile_water))) : null,
    r.photos && r.photos.length ? el('div', { class: 'photos' }, r.photos.map((p) => el('figure', {}, el('a', { href: '/api/files/' + p.id, target: '_blank', rel: 'noopener' }, el('img', { src: '/api/files/' + p.id, alt: 'Foto zur Anfrage', loading: 'lazy' })), el('figcaption', {}, { detail: 'Detailfoto', uebersicht: 'Übersicht', allgemein: 'Foto' }[p.label])))) : null);

  // ---------- Anfrage-Ansicht für Kunden: Angebote vergleichen ----------
  A.route('/anfrage/:id', async ({ id }, q) => {
    let back = null;
    if (q && q.get('anzahlung')) {
      const res = await A.depositReturn(q.get('anzahlung'));
      if (res.order_id) { A.toast('✅ Anzahlung ist da, Betrieb ist beauftragt'); location.replace('#/auftrag/' + res.order_id); return el('div'); }
      back = res.note; history.replaceState(null, '', '#/anfrage/' + encodeURIComponent(id));
    }
    const data = await A.get('/api/requests/' + encodeURIComponent(id));
    if (A.me.role === 'betrieb') { A.go('#/job/' + id); return el('div'); }
    const r = data.request;
    const open = data.offers.filter((o) => o.status === 'offen');
    const onlyOne = data.editable && r.target && !r.target.open;
    const openForAll = async () => { try { await A.post(`/api/requests/${r.id}/open`); A.toast('Jetzt können auch andere Betriebe anbieten'); A.render(); } catch (e) { A.toast(e.message); } };
    const photoMsg = el('div');
    const photoInput = el('input', { type: 'file', accept: 'image/jpeg,image/png', multiple: true });
    const upload = async () => {
      if (!photoInput.files.length) return;
      const fd = new FormData(); fd.append('label', 'allgemein'); for (const f of photoInput.files) fd.append('photos', f);
      try { await A.api('POST', `/api/requests/${r.id}/photos`, fd, true); A.render(); } catch (e) { photoMsg.replaceChildren(A.alert('err', e.message)); }
    };
    const withdraw = async () => {
      if (!confirm('Anfrage wirklich zurückziehen? Betriebe können dann keine Angebote mehr abgeben.')) return;
      try { await A.post(`/api/requests/${r.id}/withdraw`); A.toast('Anfrage zurückgezogen'); A.render(); } catch (e) { A.toast(e.message); }
    };
    const offerCard = (o) => el('article', { class: 'card stack' },
      el('div', { class: 'row between' }, el('h3', {}, el('a', { href: '#/firma/' + o.company.id }, o.company.name)), el('strong', { class: 'of-price' }, A.eur(o.gross_cents), el('small', {}, 'Gesamtpreis'))),
      el('div', { class: 'chips' }, A.locChip(o.location), o.status !== 'offen' ? el('span', { class: 'chip' }, { angenommen: 'Angenommen', abgelehnt: 'Nicht gewählt', zurueckgezogen: 'Zurückgezogen' }[o.status]) : null,
        o.request_changed_after ? el('span', { class: 'chip warn' }, 'Anfrage wurde nach diesem Angebot geändert') : null),
      A.companyBadges(o.company),
      el('div', { class: 'facts' },
        el('span', {}, el('b', {}, 'Termin: '), o.appointment), el('span', {}, el('b', {}, 'Dauer: '), o.duration),
        el('span', {}, el('b', {}, 'Anfahrt: '), o.location === 'mobil' ? (o.travel_included ? 'im Preis enthalten' : o.travel_note) : 'entfällt (beim Betrieb)'),
        el('span', {}, el('b', {}, o.fee_cents ? 'Festpreis des Betriebs: ' : 'Preis: '), o.fee_cents ? A.eur(o.fixed_cents) + ' ' : '', o.provider_vat_bp ? `inkl. ${A.pct(o.provider_vat_bp)} USt.` : '(Kleinunternehmer, keine USt. ausgewiesen)'),
        o.fee_cents ? el('span', {}, el('b', {}, `Vermittlung MHL (${A.pct(o.commission_bp)}): `), A.eur(o.fee_cents)) : null),
      el('div', {}, el('b', {}, 'Leistungsumfang'), el('p', {}, o.scope)),
      o.extras ? el('div', {}, el('b', {}, 'Mögliche Zusatzleistungen (nur nach ausdrücklicher Vereinbarung)'), el('p', {}, o.extras)) : null,
      o.status === 'offen' && data.editable ? el('div', { class: 'row' }, (open.length === 1 ? (b) => A.markNext(b, 'Nächster Schritt: prüfen und beauftragen') : (b) => b)(el('button', { class: 'btn primary', onclick: () => acceptDialog(o) }, 'Weiter zur Bestellung')), el('button', { class: 'link small', onclick: () => A.reportDialog('offer', o.id) }, 'Angebot melden')) : null);

    const acceptDialog = (o) => {
      const msg = el('div'), seller = el('div', {}, el('p', { class: 'small muted' }, 'Angaben zum Betrieb werden geladen …'));
      A.get(`/api/offers/${o.id}/anbieter`).then((c) => seller.replaceChildren(el('p', {}, el('b', {}, 'Dein Vertragspartner für die Arbeit: '), el('br'), c.name, el('br'), c.contact_person, el('br'), `${c.street}, ${c.plz} ${c.city}`, el('br'), `${c.phone} · ${c.email}`))).catch((e) => seller.replaceChildren(A.alert('err', e.message)));
      const team = (o.company && o.company.team) || [];
      const addr = A.input('accept_address', '', { autocomplete: 'street-address' });
      const c1 = el('input', { type: 'checkbox' }), c2 = el('input', { type: 'checkbox' }), c3 = el('input', { type: 'checkbox' }), c4 = el('input', { type: 'checkbox' });
      const op = A.meta.onlinePay || {}, auto = !!(o.deposit && o.deposit.rest_cents && op.auto); // Rest wird später automatisch abgebucht
      const dep = o.deposit; // sicherer Ablauf: erst Anzahlung, dann Auftrag und Kontaktdaten
      const send = async (e) => {
        const b = e.currentTarget; b.disabled = true;
        const body = { acknowledge_intermediary: c1.checked, accept_terms: c2.checked, accept_cancel_rule: c3.checked, accept_auto_charge: c4.checked, address_private: addr.value || undefined, wish_employee_id: (d.querySelector('input[name=wish]:checked') || {}).value || undefined };
        try {
          const res = await A.post(`/api/offers/${o.id}/${dep ? 'anzahlung' : 'accept'}`, body);
          if (res.url) { window.addEventListener('pageshow', () => { b.disabled = false; }, { once: true }); A.toStripe(res.url); return; }
          d.close(); A.go('#/auftrag/' + res.order_id);
        } catch (er) { b.disabled = false; msg.replaceChildren(A.alert('err', er.message)); }
      };
      const d = A.dialog('Verbindlich beauftragen', [
        el('div', { class: 'calc' },
          el('div', {}, el('span', {}, 'Ausführender Betrieb'), el('b', {}, o.company.name)),
          el('div', {}, el('span', {}, 'Ausführungsort'), el('b', {}, o.location === 'mobil' ? 'Mobil bei dir' : 'Beim Betrieb')),
          el('div', {}, el('span', {}, 'Termin / Zeitfenster'), el('b', {}, o.appointment)),
          ...A.feeRows(o),
          el('div', { class: 'sum' }, el('span', {}, 'Gesamtpreis'), el('span', {}, A.eur(o.gross_cents))),
          dep ? el('div', {}, el('span', {}, dep.rest_cents ? 'Jetzt anzahlen' : 'Jetzt bezahlen'), el('b', {}, A.eur(dep.cents))) : null,
          dep && dep.rest_cents ? el('div', {}, el('span', {}, 'Rest erst nach der Arbeit'), el('b', {}, A.eur(dep.rest_cents))) : null),
        seller,
        dep ? A.depositInfo(o) : null,
        el('p', {}, el('b', {}, 'Leistungsumfang: '), o.scope),
        team.length ? el('fieldset', { class: 'wish' }, el('legend', {}, 'Wunsch-Mitarbeiter', el('span', { class: 'legend-hint' }, ' (optional)')),
          el('p', { class: 'small muted' }, `Hast du bei ${o.company.name} jemanden, der dein Auto machen soll? Der Betrieb sieht deinen Wunsch und teilt ihn direkt zu.`),
          el('div', { class: 'wish-list' },
            el('label', { class: 'wish-opt' }, el('input', { type: 'radio', name: 'wish', value: '', checked: true }), el('span', { class: 'wish-av any', 'aria-hidden': 'true' }, '★'), el('span', {}, el('b', {}, 'Egal'), el('span', { class: 'small muted' }, 'Wer gerade Zeit hat'))),
            team.map((m) => el('label', { class: 'wish-opt' }, el('input', { type: 'radio', name: 'wish', value: String(m.id) }), A.empAvatar ? A.empAvatar(m, 'sm') : el('span', { class: 'wish-av', 'aria-hidden': 'true' }, A.initials(m.name)),
              el('span', {}, el('b', {}, m.name), el('span', { class: 'small muted' }, [m.role_title, m.rating && m.rating.count ? `★ ${String(m.rating.avg).replace('.', ',')} (${m.rating.count})` : null].filter(Boolean).join(' · ') || 'Mitarbeiter')))))) : null,
        r.address_private ? null : A.field('Deine Straße und Hausnummer', addr, 'Bekommt nur dieser Betrieb.'),
        el('label', { class: 'check' }, c1, el('span', {}, `Mir ist bewusst: Mit der Beauftragung schließe ich einen Vertrag direkt mit ${o.company.name}. Die MHL Agentur vermittelt nur und wird nicht Vertragspartner.`)),
        el('label', { class: 'check' }, c2, el('span', {}, 'Ich habe Preis, Leistungsumfang und Termin geprüft. Ich bezahle den Gesamtpreis' + (o.fee_cents ? ` inklusive ${A.eur(o.fee_cents)} Vermittlung` : '') + (dep ? ' online über Stripe an den Betrieb. Nach der Anzahlung werden meine Kontaktdaten an diesen Betrieb weitergegeben. ' : ' direkt beim Betrieb. Meine Kontaktdaten werden dafür an diesen Betrieb weitergegeben. '), el('a', { href: '#/rechtliches/verbraucherinformationen', target: '_blank' }, 'Verbraucherinformationen'))),
        dep ? el('label', { class: 'check' }, c3, el('span', {}, `Ich kenne die Storno-Regel: Sage ich selbst ab, bekomme ich ${A.eur(Math.max(0, dep.cents - dep.fee_cents))} von ${A.eur(dep.cents)} zurück. ${A.eur(Math.min(dep.fee_cents, dep.cents))} behält MHL für die Vermittlung. Sagt der Betrieb ab, bekomme ich alles zurück. Meldet er sich 48 Stunden nicht, kann ich kostenlos absagen. Gesetzliche Rechte bleiben unberührt.`)) : null,
        auto ? el('label', { class: 'check' }, c4, el('span', {}, `Ich stimme zu: Mein Zahlungsmittel wird bei Stripe gespeichert. Melde ich nach der Fertigmeldung ${op.auto_days} Tage lang kein Problem, wird der Rest von ${A.eur(dep.rest_cents)} automatisch abgebucht. Danach wird es wieder gelöscht.`)) : null,
        dep && !dep.ready ? A.alert('warn', 'Dieser Betrieb kann gerade keine Zahlungen annehmen. Bitte versuch es später noch einmal.') : null,
        dep && A.meta.onlinePay && A.meta.onlinePay.test ? A.testHint() : null,
        msg,
        el('div', { class: 'row' },
          el('button', { class: 'btn primary', onclick: send }, 'Zahlungspflichtig bestellen'),
          el('button', { class: 'btn ghost', onclick: () => d.close() }, 'Abbrechen'))]);
      A.guide(d, [[r.address_private ? null : addr.closest('label'), 'Anschrift eintragen', () => !!addr.value.trim()], [c1.closest('label'), 'Lesen und bestätigen', () => c1.checked], [c2.closest('label'), 'Lesen und bestätigen', () => c2.checked], [dep ? c3.closest('label') : null, 'Lesen und bestätigen', () => c3.checked], [auto ? c4.closest('label') : null, 'Lesen und bestätigen', () => c4.checked], [d.querySelector('button.btn.primary'), dep ? 'Weiter zur sicheren Zahlung' : 'Jetzt beauftragen']]);
    };

    return A.page(el('div', { class: 'stack' }, back,
      q.get('fotofehler') ? A.alert('warn', 'Die Anfrage wurde gespeichert, aber nicht alle Fotos konnten hochgeladen werden: ' + q.get('fotofehler')) : null,
      el('div', { class: 'chips' }, A.statusChip(r.status), A.locChip(r.location_pref)),
      el('h1', {}, A.serviceText(r), ' · ', r.vehicle),
      el('div', { class: 'layout' },
        el('div', { class: 'main stack' },
          el('h2', {}, data.offers.length ? `Angebote (${open.length} offen)` : 'Angebote'),
          data.order_id ? A.alert('ok', 'Du hast einen Betrieb beauftragt. ', el('a', { href: '#/auftrag/' + data.order_id }, 'Zum Auftrag')) : null,
          onlyOne ? el('div', { class: 'card stack' }, el('p', {}, 'Diese Anfrage sieht nur ', el('b', {}, r.target.name), '.'), el('div', {}, el('button', { class: 'btn ghost sm', onclick: openForAll }, 'Für alle passenden Betriebe öffnen'))) : null,
          open.length > 1 ? A.alert('info', 'Sortiert nach Gesamtpreis. Vergleiche auch Leistungsumfang, Termin und Betrieb – der günstigste Preis ist nicht immer das passende Angebot.') : null,
          data.offers.length ? data.offers.map(offerCard) : el('div', { class: 'card empty' }, data.editable ? A.fuchsBueste('sucht', { klasse: 'fx-mitte' }) : null, el('h3', {}, 'Noch keine Angebote'), el('p', { class: 'muted' }, (onlyOne ? `${r.target.name} hat deine Anfrage bekommen. Das Angebot erscheint hier.` : 'Passende Betriebe sehen deine Anfrage jetzt in der Auftragsübersicht. Neue Angebote erscheinen hier.')
            + (A.meta.mailEnabled ? ' Wir schicken dir eine E-Mail, sobald eins da ist.' : ' Bitte schau gelegentlich vorbei, E-Mails verschicken wir noch nicht.')))),
        el('aside', { class: 'card stack' },
          el('h3', {}, 'Deine Anfrage'), A.requestFacts(r), A.requestDetails(r),
          r.address_private ? el('p', { class: 'small muted' }, 'Genaue Anschrift (nur für den beauftragten Betrieb): ', r.address_private) : null,
          data.editable ? el('div', { class: 'stack' },
            el('h3', {}, 'Fotos ergänzen'), A.photoNotice(), photoInput, el('button', { class: 'btn ghost sm', onclick: upload }, 'Hochladen'), photoMsg,
            r.photos.length ? el('div', { class: 'stack' }, r.photos.map((p) => el('button', { class: 'link small', onclick: async () => { if (confirm('Foto löschen?')) { await A.api('DELETE', '/api/files/' + p.id); A.render(); } } }, 'Foto löschen (' + ({ detail: 'Detail', uebersicht: 'Übersicht', allgemein: 'allgemein' }[p.label]) + ')'))) : null,
            el('div', { class: 'row' }, el('a', { class: 'btn ghost sm', href: `#/anfrage/${r.id}/bearbeiten` }, 'Bearbeiten'), el('button', { class: 'btn danger sm', onclick: withdraw }, 'Zurückziehen'))) : null))));
  });
})();
