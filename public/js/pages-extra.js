'use strict';
(() => {
  const A = window.App, el = A.el;
  const fmtDT = (s) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}, ${s.slice(11, 16)} Uhr` : '–');
  const pad = (n) => String(n).padStart(2, '0');
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // ---------- Termin + Nachrichten im Auftrag ----------
  A.orderExtras = (d) => {
    const o = d.order;
    const box = el('div', { class: 'stack' });
    // Termin
    const termin = el('div', { class: 'card stack' }, el('h2', {}, 'Termin'),
      el('p', {}, o.scheduled_start ? el('b', {}, fmtDT(o.scheduled_start), ' bis ', o.scheduled_end.slice(11, 16), ' Uhr') : el('span', { class: 'muted' }, `Noch kein fester Termin. Vereinbart im Angebot: ${d.offer.appointment}`)));
    if (d.role === 'betrieb' && ['vergeben', 'in_bearbeitung'].includes(o.status)) {
      const day = A.input('day', o.scheduled_start ? o.scheduled_start.slice(0, 10) : '', { type: 'date' });
      const from = A.input('from', o.scheduled_start ? o.scheduled_start.slice(11, 16) : '09:00', { type: 'time' });
      const to = A.input('to', o.scheduled_end ? o.scheduled_end.slice(11, 16) : '12:00', { type: 'time' });
      const m = el('div');
      termin.append(el('div', { class: 'form-grid' }, A.field('Datum', day), A.field('Von', from), A.field('Bis', to)), m,
        el('div', {}, el('button', { class: 'btn ghost sm', onclick: async () => {
          try { await A.api('PUT', `/api/orders/${o.id}/schedule`, { start: `${day.value}T${from.value}`, end: `${day.value}T${to.value}` }); A.toast('Termin gespeichert – der Kunde sieht ihn im Auftrag'); A.render(); }
          catch (e) { m.replaceChildren(A.alert('err', e.message)); }
        } }, o.scheduled_start ? 'Termin ändern' : 'Termin in Kalender eintragen')));
    }
    // Nachrichten
    const list = el('div', { class: 'stack msgs', 'aria-live': 'polite' }, A.loading());
    const ta = el('textarea', { name: 'body', maxlength: 2000, placeholder: 'Nachricht schreiben …' });
    const m2 = el('div');
    const load = () => A.get(`/api/orders/${o.id}/messages`).then(({ messages }) => {
      list.replaceChildren(...(messages.length ? messages.map((x) => el('div', { class: 'msg' + (x.system ? ' sys' : x.mine ? ' mine' : '') },
        el('div', { class: 'small muted' }, x.system ? 'Hinweis' : x.mine ? 'Du' : (x.sender_name || 'Agentur'), ' · ', A.date(x.created_at), ' ', x.created_at.slice(11, 16)),
        el('div', {}, x.body))) : [el('p', { class: 'muted small' }, 'Noch keine Nachrichten.')]));
    }).catch((e) => list.replaceChildren(A.alert('err', e.message)));
    const chat = el('div', { class: 'card stack' }, el('h2', {}, 'Nachrichten'),
      el('p', { class: 'small muted' }, 'Stimmt euch hier über Termin, Anfahrt und Details ab. Nur Kunde und beauftragter Betrieb sehen diese Nachrichten (im Streitfall auch die Agentur).'),
      list);
    if (d.role !== 'admin' && o.status !== 'storniert') {
      chat.append(A.field('Neue Nachricht', ta), m2, el('div', {}, el('button', { class: 'btn primary sm', onclick: async () => {
        if (!ta.value.trim()) return;
        try { await A.post(`/api/orders/${o.id}/messages`, { body: ta.value }); ta.value = ''; m2.replaceChildren(); load(); }
        catch (e) { m2.replaceChildren(A.alert('err', e.message)); }
      } }, 'Senden')));
    }
    load();
    box.append(termin, chat);
    return box;
  };

  // ---------- Passwort ändern und Konto löschen (für alle Rollen) ----------
  A.accountCards = () => {
    const m1 = el('div'), m2 = el('div');
    const pw = el('form', { class: 'stack', novalidate: true },
      A.field('Aktuelles Passwort', el('input', { type: 'password', name: 'current_password', autocomplete: 'current-password' })),
      A.field('Neues Passwort', el('input', { type: 'password', name: 'password', autocomplete: 'new-password' }), 'Mindestens 10 Zeichen. Andere Geräte werden abgemeldet.'), m1,
      el('div', {}, el('button', { class: 'btn primary sm', type: 'submit' }, 'Passwort ändern')));
    pw.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await A.post('/api/auth/password', A.formData(pw)); pw.reset(); m1.replaceChildren(A.alert('ok', 'Dein Passwort ist geändert.')); } catch (e) { m1.replaceChildren(A.alert('err', e.message)); } });
    const out = el('div', {}, el('button', { class: 'btn ghost', type: 'button', onclick: A.logout }, 'Abmelden'));
    if (A.me.role === 'admin') return [out, pw];
    const del = el('form', { class: 'stack', novalidate: true },
      el('p', {}, 'Dein Zugang, deine Kontaktdaten und offene Anfragen oder Angebote werden gelöscht. Abgeschlossene Aufträge bleiben als Beleg erhalten', A.me.role === 'betrieb' && (A.me.team_role || 'inhaber') === 'inhaber' ? ', mit Name und Anschrift deines Betriebs.' : ', ohne deinen Namen und deine Kontaktdaten.', ' Das lässt sich nicht rückgängig machen.'),
      A.field('Passwort zur Bestätigung', el('input', { type: 'password', name: 'current_password', autocomplete: 'current-password' })),
      A.checkbox('confirm', 'Ja, mein Konto endgültig löschen', false), m2,
      el('div', {}, el('button', { class: 'btn danger sm', type: 'submit' }, 'Konto löschen')));
    del.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await A.post('/api/auth/delete-account', A.formData(del)); await A.loadMe(); A.toast('Dein Konto ist gelöscht'); A.go('#/wege'); } catch (e) { m2.replaceChildren(A.alert('err', e.message)); } });
    return [out, el('details', { class: 'card stack acc-pw' }, el('summary', {}, 'Passwort ändern'), pw), el('details', { class: 'card stack acc-del' }, el('summary', {}, 'Konto löschen'), del)];
  };
  A.route('/konto-sicherheit', () => {
    if (!A.me) { const e = new Error('Bitte anmelden'); e.status = 401; throw e; }
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Passwort & Konto'), el('p', { class: 'muted' }, 'Angemeldet als ' + A.me.email), A.me.role === 'partner' ? A.photoPicker({ photo: A.me.photo, name: A.me.name, hint: A.me.role === 'kunde' ? 'JPG oder PNG. Sieht nur ein Betrieb, den du beauftragst.' : 'JPG oder PNG. Nicht öffentlich.', upload: (f) => { const fd = new FormData(); fd.append('photo', f); return A.api('POST', '/api/my/photo', fd, true); }, remove: () => A.api('DELETE', '/api/my/photo') }) : null, A.accountCards()));
  });

  // ---------- Kundenprofil mit Fahrzeugen ----------
  A.route('/mein-profil', async () => {
    if (!A.me) { const e = new Error('Bitte anmelden'); e.status = 401; throw e; }
    const { profile, vehicles } = await A.get('/api/my/profile');
    const m = el('div');
    const pform = el('form', { class: 'card pad-lg stack', novalidate: true }, el('h2', {}, 'Persönliche Daten'),
      el('div', { class: 'form-grid' }, A.field('Name', A.input('name', profile.name)), A.field('Telefon', A.input('phone', profile.phone, { type: 'tel' }))),
      el('p', { class: 'small muted' }, `E-Mail: ${profile.email}. Diese Daten sind nicht öffentlich und gehen nur an Betriebe, die du beauftragst.`), m,
      el('div', {}, el('button', { class: 'btn primary sm', type: 'submit' }, 'Speichern')));
    pform.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await A.api('PUT', '/api/my/profile', A.formData(pform)); await A.loadMe(); A.toast('Gespeichert'); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } });
    if (A.me.role !== 'kunde') return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Mein Profil'), pform, A.accountCards()));

    const vehForm = (v) => {
      const f = el('form', { class: 'stack', novalidate: true },
        el('div', { class: 'form-grid' },
          A.field('Bezeichnung (optional)', A.input('nickname', v?.nickname, { placeholder: 'z. B. Familienauto' })),
          A.field('Marke', A.input('make', v?.make)), A.field('Modell', A.input('model', v?.model)),
          A.field('Typ', A.select('vehicle_type', A.meta.vehicleTypes, v?.vehicle_type)),
          A.field('Letzte Reinigung', A.input('last_cleaning_on', v?.last_cleaning_on || '', { type: 'date', max: isoDay(new Date()) }), 'Wird nach einem über die Plattform bestätigten Auftrag automatisch aktualisiert.')));
      const fm = el('div');
      f.append(fm, el('div', { class: 'row' }, el('button', { class: 'btn primary sm', type: 'submit' }, v ? 'Speichern' : 'Fahrzeug hinzufügen')));
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        try { if (v) await A.api('PUT', '/api/my/vehicles/' + v.id, A.formData(f)); else await A.post('/api/my/vehicles', A.formData(f)); A.toast('Fahrzeug gespeichert'); A.render(); }
        catch (e) { fm.replaceChildren(A.alert('err', e.message)); }
      });
      return f;
    };
    const daysSince = (s) => Math.floor((Date.now() - new Date(s + 'T12:00:00').getTime()) / 86400000);
    return A.page(el('div', { class: 'stack' },
      el('h1', {}, 'Mein Profil'), A.photoPicker({ photo: A.me.photo, name: A.me.name, hint: A.me.role === 'kunde' ? 'JPG oder PNG. Sieht nur ein Betrieb, den du beauftragst.' : 'JPG oder PNG. Nicht öffentlich.', upload: (f) => { const fd = new FormData(); fd.append('photo', f); return A.api('POST', '/api/my/photo', fd, true); }, remove: () => A.api('DELETE', '/api/my/photo') }),
      el('div', { class: 'layout' },
        el('div', { class: 'main stack' },
          el('h2', {}, 'Meine Fahrzeuge'),
          vehicles.length ? vehicles.map((v) => {
            const edit = el('details', {}, el('summary', { class: 'small' }, 'Bearbeiten'), vehForm(v));
            return el('article', { class: 'card stack' },
              el('div', { class: 'row between' }, el('h3', {}, v.nickname ? v.nickname + ' · ' : '', `${v.make} ${v.model}`), el('span', { class: 'chip' }, A.label('vehicleTypes', v.vehicle_type))),
              el('p', {}, el('b', {}, 'Letzte Reinigung: '), v.last_cleaning_on ? `${A.date(v.last_cleaning_on)} (vor ${daysSince(v.last_cleaning_on)} Tagen, ${v.last_cleaning_source === 'plattform' ? 'über die Plattform bestätigt' : 'selbst eingetragen'})` : 'noch nicht eingetragen'),
              el('p', { class: 'small muted' }, `${v.jobs_done} abgeschlossene Aufträge über die Plattform`),
              el('div', { class: 'row' }, el('a', { class: 'btn primary sm', href: '#/anfrage/neu' }, 'Neue Anfrage für dieses Fahrzeug'),
                el('button', { class: 'btn danger sm', onclick: async () => { if (confirm('Fahrzeug aus dem Profil löschen?')) { await A.api('DELETE', '/api/my/vehicles/' + v.id); A.render(); } } }, 'Löschen')),
              edit);
          }) : el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Noch kein Fahrzeug gespeichert.')),
          el('details', { class: 'card stack' }, el('summary', {}, 'Fahrzeug hinzufügen'), vehForm(null))),
        el('aside', { class: 'stack' }, pform, A.accountCards()))));
  });

  // ---------- Heute: die eine Seite, die sagt, was ansteht ----------
  A.route('/heute', async () => {
    if (!A.me) { const e = new Error('Bitte anmelden'); e.status = 401; throw e; }
    if (A.me.role !== 'betrieb' || A.me.team_role === 'mitarbeiter') { A.go(A.homeFor()); return el('div'); }
    const now = new Date(), today = isoDay(now), wk = new Date(now); wk.setDate(wk.getDate() - ((wk.getDay() + 6) % 7));
    const [{ orders }, deck, cal, rev] = await Promise.all([A.get('/api/my/orders'), A.get('/api/jobs?stapel=1&matching=1&sort=new'),
      A.get(`/api/my/calendar?from=${today}&to=${isoDay(new Date(now.getTime() + 30 * 864e5))}`), A.get('/api/my/revenue?start=' + isoDay(wk)).catch(() => null)]);
    const appt = new Map(cal.orders.map((o) => [o.id, o]));
    const open = new Set(cal.unscheduled.map((u) => u.id));
    const step = (o) => {
      if (o.status === 'klaerung') return 'Problem klären';
      if (o.status === 'in_bearbeitung') return 'Fertig melden';
      if (o.status === 'fertig_gemeldet' && o.provider_paid_cents == null) return o.secured ? null : 'Zahlung bestätigen';
      if (o.status === 'vergeben' && open.has(o.id)) return 'Termin eintragen';
      const a = appt.get(o.id);
      return o.status === 'vergeben' && a && a.scheduled_start.slice(0, 10) === today ? 'Arbeit beginnen' : null;
    };
    const todos = orders.map((o) => [o, step(o)]).filter(([, s]) => s);
    const incomplete = A.company && !A.company.complete;
    const n = deck.total, direct = deck.jobs.filter((j) => j.direct).length;
    const next = cal.orders.filter((o) => ['vergeben', 'in_bearbeitung'].includes(o.status)).sort((a, b) => a.scheduled_start.localeCompare(b.scheduled_start)).slice(0, 3);
    const h = now.getHours();
    return A.page(el('div', { class: 'narrow stack heute' },
      el('h1', {}, `${h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend'}${A.me.name ? ', ' + A.me.name.split(' ')[0] : ''}!`),
      incomplete ? el('section', { class: 'card stack first' }, el('h2', {}, 'Fast fertig'), el('p', {}, 'Ergänze noch deine Anschrift, dann finden dich Kunden und du kannst Angebote abgeben.'), el('a', { class: 'btn primary', href: '#/profil' }, 'Anschrift ergänzen')) : null,
      !incomplete && A.company && A.company.blocked ? el('section', { class: 'card stack first' }, el('h2', {}, '⏳ Noch nicht aktiv'), el('p', {}, A.company.blocked)) : null,
      !incomplete && A.company && A.company.pay_missing ? el('section', { class: 'card stack first' }, el('h2', {}, '💳 Stripe-Konto verbinden'), el('p', {}, 'Kunden zahlen online. Ohne Stripe-Konto kannst du keine Angebote abgeben und wirst nicht gefunden.'), el('a', { class: 'btn primary', href: '#/zahlungen' }, 'Jetzt verbinden')) : null,
      todos.length ? el('section', { class: 'stack' }, el('h2', {}, 'Das steht an'), todos.slice(0, 5).map(([o, s]) => el('a', { class: 'card todo', href: '#/auftrag/' + o.id }, el('span', {}, el('b', {}, s), el('span', { class: 'small muted' }, `${A.serviceText(o)} · ${o.vehicle}`)), el('span', { 'aria-hidden': 'true' }, '→'))),
        todos.length > 5 ? el('a', { href: '#/meine-auftraege' }, `Alle ${todos.length} ansehen`) : null) : null,
      el('section', { class: 'card stack' + (n && !incomplete && !todos.length ? ' first' : '') },
        el('h2', {}, n ? (n === 1 ? '1 neue Anfrage für dich' : `${n} neue Anfragen für dich`) : 'Gerade keine neue Anfrage'),
        el('p', { class: 'muted' }, n ? (direct ? (direct === 1 ? 'Eine davon geht direkt an dich.' : `${direct} davon gehen direkt an dich.`) : 'Schau sie dir an und gib ein Angebot ab.') : 'Sobald eine passt, meldet sich die Glocke oben.'),
        n ? el('a', { class: 'btn ' + (incomplete ? 'ghost' : 'primary'), href: '#/auftraege?matching=1' }, 'Anfragen ansehen') : null),
      next.length ? el('section', { class: 'stack' }, el('div', { class: 'row between' }, el('h2', {}, 'Nächste Termine'), el('a', { href: '#/kalender' }, 'Kalender')),
        next.map((o) => el('a', { class: 'card todo', href: '#/auftrag/' + o.id }, el('span', {}, el('b', {}, o.scheduled_start.slice(0, 10) === today ? 'Heute, ' + o.scheduled_start.slice(11, 16) + ' Uhr' : fmtDT(o.scheduled_start)), el('span', { class: 'small muted' }, `${A.serviceText(o)} · ${o.vehicle_make} ${o.vehicle_model} · ${o.city}`)), el('span', { 'aria-hidden': 'true' }, '→')))) : null,
      rev && rev.week.soll_cents ? el('p', { class: 'muted' }, 'Diese Woche: ', el('b', {}, A.eur(rev.week.ist_cents)), ` erledigt von ${A.eur(rev.week.soll_cents)}.`) : null));
  });

  // ---------- Dashboard / Kalender für Betriebe ----------
  A.route('/kalender', async (_, q) => {
    if (!A.me || A.me.role !== 'betrieb') return A.page(A.alert('err', 'Der Kalender ist für Betriebe.'));
    const now = new Date();
    const ym = /^\d{4}-\d{2}$/.test(q.get('monat') || '') ? q.get('monat') : `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const [y, mo] = ym.split('-').map(Number);
    const first = new Date(y, mo - 1, 1), last = new Date(y, mo, 0);
    const { orders: allOrders, entries: allEntries, unscheduled, team = [] } = await A.get(`/api/my/calendar?from=${isoDay(first)}&to=${isoDay(last)}`);
    // Filter nach Mitarbeiter: alle · einzelner Mitarbeiter · ohne Zuteilung
    const ma = q.get('ma') || '';
    const pick = (empId) => !ma || (ma === 'ohne' ? !empId : String(empId) === ma);
    const orders = allOrders.filter((o) => pick(o.employee_id));
    const entries = allEntries.filter((e) => !ma || (ma === 'ohne' ? !e.employee_id : !e.employee_id || String(e.employee_id) === ma));
    const maLink = (v) => { const p = new URLSearchParams(); if (q.get('monat')) p.set('monat', q.get('monat')); if (v) p.set('ma', v); return '#/kalender' + (p.toString() ? '?' + p : ''); };
    const activeTeam = team.filter((t) => t.active);
    const empChip = (name, color) => { if (!name) return null; const s = el('span', { class: 'cal-emp', title: name }, A.initials(name)); if (/^#[0-9A-Fa-f]{6}$/.test(color || '')) s.style.background = color; return s; };
    const shift = (n) => { const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
    const monLink = (m) => '#/kalender?monat=' + m + (ma ? '&ma=' + ma : '');
    // Richtung des Monatswechsels merken (für die Gleit-Animation)
    let dir = '';
    try { const prev = sessionStorage.getItem('mhl_cal_ym'); if (prev && prev !== ym) dir = prev < ym ? 'next' : 'prev'; sessionStorage.setItem('mhl_cal_ym', ym); } catch { /* egal */ }
    const byDay = {};
    // Erledigte und stornierte Aufträge bleiben zum Nachvollziehen im Kalender, aber ausgegraut
    const stateOf = (s) => (['bestaetigt', 'abgeschlossen'].includes(s) ? 'done' : s === 'storniert' ? 'cancelled' : '');
    for (const o of orders) (byDay[o.scheduled_start.slice(0, 10)] ||= []).push({ kind: 'order', emp: o.employee_name, empColor: o.employee_color, state: stateOf(o.status), status: o.status, start: o.scheduled_start, end: o.scheduled_end, title: `${A.serviceText(o)} · ${o.vehicle_make} ${o.vehicle_model}`, sub: `${o.location === 'mobil' ? 'Mobil' : 'Im Betrieb'} · ${o.city} · ${A.label('requestStatus', o.status)}`, href: '#/auftrag/' + o.id });
    for (const e of entries) (byDay[e.starts_at.slice(0, 10)] ||= []).push({ kind: 'entry', emp: e.employee_name, empColor: e.employee_color, start: e.starts_at, end: e.ends_at, title: e.title, sub: e.note, id: e.id });

    // Monatsraster (Mo–So)
    const cells = [];
    const lead = (first.getDay() + 6) % 7;
    for (let i = 0; i < lead; i++) cells.push(el('div', { class: 'cal-cell empty-cell', 'aria-hidden': 'true' }));
    const today = isoDay(now);
    for (let day = 1; day <= last.getDate(); day++) {
      const key = `${ym}-${pad(day)}`;
      const items = (byDay[key] || []).sort((a, b) => a.start.localeCompare(b.start));
      const wd = (lead + day - 1) % 7;
      const cell = el('div', { class: 'cal-cell' + (key === today ? ' today' : '') + (key < today ? ' past' : '') + (wd >= 5 ? ' weekend' : '') + (items.length ? ' busy' : '') },
        el('div', { class: 'cal-day' }, el('span', {}, day), items.length ? el('span', { class: 'cal-dots', 'aria-label': `${items.length} Termin${items.length === 1 ? '' : 'e'}` }, items.slice(0, 3).map((it) => el('i', { class: it.kind + (it.state ? ' ' + it.state : '') }))) : null),
        items.map((it) => it.href ? el('a', { class: 'cal-item order' + (it.state ? ' ' + it.state : ''), href: it.href, title: A.label('requestStatus', it.status) }, it.state === 'done' ? '✓ ' : it.state === 'cancelled' ? '✕ ' : '', empChip(it.emp, it.empColor), it.start.slice(11, 16), ' ', it.title) : el('span', { class: 'cal-item entry' }, empChip(it.emp, it.empColor), it.start.slice(11, 16), ' ', it.title)));
      cell.style.setProperty('--i', String(lead + day - 1)); // Reihenfolge fürs Einploppen (CSSOM, CSP-konform)
      cells.push(cell);
    }
    // Liste (gut lesbar am Handy)
    const days = Object.keys(byDay).sort();
    const agenda = days.length ? days.map((k) => el('div', { class: 'card stack' }, el('h3', {}, new Date(k + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long' })),
      byDay[k].sort((a, b) => a.start.localeCompare(b.start)).map((it) => el('div', { class: 'row between agenda-item' + (it.state ? ' ' + it.state : '') },
        el('div', {}, el('b', {}, `${it.start.slice(11, 16)}–${it.end.slice(11, 16)} `), empChip(it.emp, it.empColor), it.href ? el('a', { href: it.href }, it.title) : it.title, it.emp ? el('span', { class: 'small muted' }, ' · ' + it.emp) : null, it.sub ? el('div', { class: 'small muted' }, it.sub) : null),
        it.kind === 'entry' ? el('button', { class: 'link small', onclick: async () => { if (confirm('Eintrag löschen?')) { await A.api('DELETE', '/api/my/calendar/' + it.id); A.render(); } } }, 'löschen') : el('span', { class: 'chip ' + (it.state === 'done' ? '' : it.state === 'cancelled' ? 'err' : 'green') }, it.state ? (it.state === 'done' ? '✓ ' : '') + A.label('requestStatus', it.status) : 'Auftrag')))))
      : [el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Keine Termine in diesem Monat.'))];

    const em = el('div');
    const ef = el('form', { class: 'stack', novalidate: true },
      A.field('Titel', A.input('title', '', { placeholder: 'z. B. Urlaub, Werkstatt belegt' })),
      el('div', { class: 'form-grid' }, A.field('Datum', A.input('day', '', { type: 'date' })), A.field('Von', A.input('from', '08:00', { type: 'time' })), A.field('Bis', A.input('to', '17:00', { type: 'time' }))),
      activeTeam.length ? A.field('Für Mitarbeiter (optional)', A.select('employee_id', Object.fromEntries(activeTeam.map((t) => [String(t.id), t.name])), ma && ma !== 'ohne' ? ma : '', { placeholder: 'Ganzer Betrieb' })) : null,
      A.field('Notiz (optional)', A.input('note', '')), em, el('button', { class: 'btn ghost sm', type: 'submit' }, 'Eintragen'));
    ef.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = A.formData(ef);
      try { await A.post('/api/my/calendar', { title: f.title, start: `${f.day}T${f.from}`, end: `${f.day}T${f.to}`, note: f.note, employee_id: f.employee_id || undefined }); A.render(); }
      catch (e) { em.replaceChildren(A.alert('err', e.message)); }
    });
    return A.page(el('div', { class: 'stack dash' },
      unscheduled.length ? el('div', { class: 'card stack' }, el('h3', {}, 'Aufträge ohne festen Termin'),
        unscheduled.map((u) => el('p', {}, el('a', { href: '#/auftrag/' + u.id }, `#${u.id} ${A.serviceText(u)} · ${u.city}`), el('span', { class: 'small muted' }, ` – laut Angebot: ${u.appointment}`)))) : null,
      el('div', { class: 'row between', id: 'kal' },
        el('h1', {}, 'Kalender ', el('span', { class: 'cal-month ' + dir }, first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }))),
        el('div', { class: 'row' }, el('a', { class: 'btn ghost sm', href: monLink(shift(-1)) }, '← Vormonat'), el('a', { class: 'btn ghost sm', href: '#/kalender' + (ma ? '?ma=' + ma : '') }, 'Heute'), el('a', { class: 'btn ghost sm', href: monLink(shift(1)) }, 'Nächster →'))),
      activeTeam.length ? el('nav', { class: 'cal-filter', 'aria-label': 'Nach Mitarbeiter filtern' },
        el('a', { class: !ma ? 'on' : '', href: maLink(''), 'aria-current': !ma ? 'true' : null }, 'Alle', el('span', { class: 'cnt' }, String(allOrders.length))),
        activeTeam.map((t) => { const n = allOrders.filter((o) => o.employee_id === t.id).length; const a = el('a', { class: ma === String(t.id) ? 'on' : '', href: maLink(String(t.id)), 'aria-current': ma === String(t.id) ? 'true' : null }, empChip(t.name, t.color), t.name, el('span', { class: 'cnt' }, String(n))); return a; }),
        el('a', { class: ma === 'ohne' ? 'on' : '', href: maLink('ohne'), 'aria-current': ma === 'ohne' ? 'true' : null }, 'Ohne Mitarbeiter', el('span', { class: 'cnt' }, String(allOrders.filter((o) => !o.employee_id).length)))) : null,
      el('div', { class: 'cal ' + (dir ? 'slide-' + dir : 'pop'), role: 'grid', 'aria-label': 'Monatskalender' }, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => el('div', { class: 'cal-head' }, w)), cells),
      el('div', { class: 'layout' }, el('div', { class: 'main stack' }, el('h2', {}, 'Termine im Überblick'), ...agenda),
        el('aside', {}, el('details', { class: 'card stack' }, el('summary', {}, 'Eigenen Termin oder Urlaub eintragen'), ef)))));
  });
})();
