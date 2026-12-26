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
    const pw = el('form', { class: 'card pad-lg stack', novalidate: true }, el('h2', {}, 'Passwort ändern'),
      A.field('Aktuelles Passwort', el('input', { type: 'password', name: 'current_password', autocomplete: 'current-password' })),
      A.field('Neues Passwort', el('input', { type: 'password', name: 'password', autocomplete: 'new-password' }), 'Mindestens 10 Zeichen. Andere Geräte werden abgemeldet.'), m1,
      el('div', {}, el('button', { class: 'btn primary sm', type: 'submit' }, 'Passwort ändern')));
    pw.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await A.post('/api/auth/password', A.formData(pw)); pw.reset(); m1.replaceChildren(A.alert('ok', 'Dein Passwort ist geändert.')); } catch (e) { m1.replaceChildren(A.alert('err', e.message)); } });
    if (A.me.role === 'admin') return [pw];
    const del = el('form', { class: 'stack', novalidate: true },
      el('p', {}, 'Dein Zugang, deine Kontaktdaten und offene Anfragen oder Angebote werden gelöscht. Abgeschlossene Aufträge bleiben als Beleg erhalten', A.me.role === 'betrieb' && (A.me.team_role || 'inhaber') === 'inhaber' ? ', mit Name und Anschrift deines Betriebs.' : ', ohne deinen Namen und deine Kontaktdaten.', ' Das lässt sich nicht rückgängig machen.'),
      A.field('Passwort zur Bestätigung', el('input', { type: 'password', name: 'current_password', autocomplete: 'current-password' })),
      A.checkbox('confirm', 'Ja, mein Konto endgültig löschen', false), m2,
      el('div', {}, el('button', { class: 'btn danger sm', type: 'submit' }, 'Konto löschen')));
    del.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await A.post('/api/auth/delete-account', A.formData(del)); await A.loadMe(); A.toast('Dein Konto ist gelöscht'); A.go('#/wege'); } catch (e) { m2.replaceChildren(A.alert('err', e.message)); } });
    return [pw, el('details', { class: 'card stack acc-del' }, el('summary', {}, 'Konto löschen'), del)];
  };
  A.route('/konto-sicherheit', () => {
    if (!A.me) { const e = new Error('Bitte anmelden'); e.status = 401; throw e; }
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Passwort & Konto'), el('p', { class: 'muted' }, 'Angemeldet als ' + A.me.email), A.accountCards()));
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
      el('h1', {}, 'Mein Profil'),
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
          el('div', { class: 'card stack' }, el('h3', {}, 'Fahrzeug hinzufügen'), vehForm(null))),
        el('aside', { class: 'stack' }, pform, A.accountCards()))));
  });

  // ---------- Dashboard / Kalender für Betriebe ----------
  A.route('/kalender', async (_, q) => {
    if (!A.me || A.me.role !== 'betrieb') return A.page(A.alert('err', 'Der Kalender ist für Betriebe.'));
    const now = new Date();
    const ym = /^\d{4}-\d{2}$/.test(q.get('monat') || '') ? q.get('monat') : `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const [y, mo] = ym.split('-').map(Number);
    const first = new Date(y, mo - 1, 1), last = new Date(y, mo, 0);
    const in60 = new Date(now.getTime() + 60 * 864e5);
    const [{ orders: allOrders, entries: allEntries, unscheduled, team = [] }, myOrders, upcoming, offersR, deckR] = await Promise.all([
      A.get(`/api/my/calendar?from=${isoDay(first)}&to=${isoDay(last)}`), A.get('/api/my/orders'),
      A.get(`/api/my/calendar?from=${isoDay(now)}&to=${isoDay(in60)}`),
      A.get('/api/my/offers').catch(() => ({ offers: [] })), A.get('/api/jobs?stapel=1&matching=1&sort=new').catch(() => ({ total: 0 }))]);
    const weekStart = (() => { const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDay(d); })();
    const rev = await A.get('/api/my/revenue?start=' + weekStart).catch(() => null);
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
    const active = myOrders.orders.filter((o) => ['vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'klaerung'].includes(o.status));
    // ---------- Kopf: Begrüßung, nächster Termin mit Live-Countdown ----------
    const h = now.getHours();
    const hello = h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
    const firstName = (A.me.name || '').split(' ')[0];
    const nextItems = [
      ...upcoming.orders.filter((o) => !stateOf(o.status)).map((o) => ({ kind: 'order', start: o.scheduled_start, end: o.scheduled_end, title: A.serviceText(o), sub: `${o.vehicle_make} ${o.vehicle_model} · ${o.location === 'mobil' ? 'Mobil' : 'Halle'} · ${o.city}`, href: '#/auftrag/' + o.id })),
      ...upcoming.entries.map((e) => ({ kind: 'entry', start: e.starts_at, end: e.ends_at, title: e.title, sub: e.note })),
    ].filter((x) => x.end.replace('T', ' ') >= isoDay(now) + ' ' + `${pad(now.getHours())}:${pad(now.getMinutes())}`).sort((x1, x2) => x1.start.localeCompare(x2.start));
    const nextOrder = nextItems.find((x) => x.kind === 'order');
    const cd = el('b', { class: 'dh-count' });
    const tickCd = () => {
      if (!nextOrder) return;
      const ms = new Date(nextOrder.start.replace(' ', 'T')) - new Date();
      if (ms <= 0) { cd.textContent = 'läuft gerade'; return; }
      const m = Math.floor(ms / 6e4), d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
      cd.textContent = 'in ' + (d ? `${d} Tag${d === 1 ? '' : 'en'} ` : '') + (d || hh ? `${hh} Std ` : '') + `${mm} Min`;
    };
    tickCd();
    const cdTimer = setInterval(() => { if (!document.body.contains(cd)) { clearInterval(cdTimer); return; } tickCd(); }, 15000);

    // ---------- Zahlen, die hochzählen ----------
    const openOffers = offersR.offers.filter((o) => o.status === 'offen').length;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const counter = (n) => {
      const b = el('b', { class: 'dk-num' }, reduce ? String(n) : '0');
      if (!reduce && n > 0) { const t0 = performance.now() + 250, dur = 900; const step = (t) => { const p = Math.min(1, Math.max(0, (t - t0) / dur)); b.textContent = String(Math.round(n * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
      return b;
    };
    const ICONS = {
      swipe: '<rect x="6" y="3" width="12" height="17" rx="2" transform="rotate(-8 12 11)"/><path d="M4 20h7"/>',
      work: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
      offer: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
      cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    };
    const svg = (k) => { const x = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); x.setAttribute('viewBox', '0 0 24 24'); x.setAttribute('width', '26'); x.setAttribute('height', '26'); x.setAttribute('fill', 'none'); x.setAttribute('stroke', 'currentColor'); x.setAttribute('stroke-width', '2'); x.setAttribute('stroke-linecap', 'round'); x.setAttribute('stroke-linejoin', 'round'); x.setAttribute('aria-hidden', 'true'); x.innerHTML = ICONS[k]; return x; }; // eigene Konstanten
    const monthCount = orders.length;
    const tile = (k, n, label, href, cls) => el('a', { class: 'dk-tile ' + cls, href, onclick: href === '#kal' ? (e) => { e.preventDefault(); document.getElementById('kal')?.scrollIntoView({ behavior: 'smooth' }); } : null }, el('span', { class: 'dk-ico' }, svg(k)), counter(n), el('span', { class: 'dk-label' }, label));

    // ---------- „Als Nächstes“-Zeitstrahl ----------
    const timeline = nextItems.slice(0, 5);
    const tl = el('section', { class: 'card stack dh-next' }, el('h2', {}, 'Als Nächstes'),
      timeline.length ? el('ol', { class: 'tl' }, timeline.map((it, i) => {
        const isToday = it.start.slice(0, 10) === today;
        const li = el('li', { class: 'tl-item ' + it.kind + (isToday ? ' now' : '') },
          el('span', { class: 'tl-dot', 'aria-hidden': 'true' }),
          el('div', { class: 'tl-body' },
            el('span', { class: 'tl-when' }, isToday ? 'Heute' : new Date(it.start.slice(0, 10) + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }), ' · ', it.start.slice(11, 16), '–', it.end.slice(11, 16)),
            it.href ? el('a', { href: it.href, class: 'tl-title' }, it.title) : el('b', { class: 'tl-title' }, it.title),
            it.sub ? el('span', { class: 'small muted' }, it.sub) : null));
        li.style.setProperty('--i', String(i));
        return li;
      })) : el('div', { class: 'dh-empty' }, el('p', { class: 'muted' }, 'Keine Termine in den nächsten 60 Tagen.'), el('a', { class: 'btn primary sm', href: '#/auftraege' }, 'Neue Aufträge swipen')));

    return A.page(el('div', { class: 'stack dash' },
      el('section', { class: 'dh' },
        el('div', { class: 'dh-glow', 'aria-hidden': 'true' }),
        el('div', { class: 'dh-text' },
          el('p', { class: 'dh-date' }, now.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })),
          el('h1', {}, `${hello}${firstName ? ', ' + firstName : ''}!`),
          nextOrder ? el('p', { class: 'dh-sub' }, 'Nächster Auftrag ', cd, ': ', el('a', { href: nextOrder.href }, nextOrder.title))
            : el('p', { class: 'dh-sub' }, deckR.total ? `${deckR.total} passende Anfrage${deckR.total === 1 ? '' : 'n'} warten auf dich.` : 'Heute ist es ruhig – Zeit fürs Portfolio?')),
        el('div', { class: 'dh-actions' },
          el('a', { class: 'btn dh-go', href: '#/auftraege' }, 'Aufträge swipen'),
          el('a', { class: 'btn dh-ghost', href: '#/auftritt' }, 'Mein Auftritt')),
        rev ? el('div', { class: 'dh-rev', role: 'group', 'aria-label': 'Umsatz Ist und Soll' },
          [['Diese Woche', rev.week], ['Nächste 4 Wochen', rev.four_weeks]].map(([label, w]) => {
            const pct = w.soll_cents ? Math.round((w.ist_cents / w.soll_cents) * 100) : 0;
            const bar = el('span', { class: 'dh-bar-in' }); bar.style.width = pct + '%';
            const dm = (s) => new Date(s + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
            return el('div', { class: 'dh-rev-box' },
              el('div', { class: 'dh-rev-head' }, el('b', {}, label), el('span', { class: 'small' }, `${dm(w.from)}–${dm(w.to)}`)),
              el('div', { class: 'dh-rev-nums' },
                el('div', {}, el('span', { class: 'small' }, 'Ist'), el('strong', {}, A.eur(w.ist_cents))),
                el('div', {}, el('span', { class: 'small' }, 'Soll'), el('strong', {}, A.eur(w.soll_cents)))),
              el('span', { class: 'dh-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': `${pct} % erreicht` }, bar),
              el('span', { class: 'small dh-rev-foot' }, w.soll_cents ? `${pct} % erreicht · ${w.done} erledigt, ${w.open} offen (${A.eur(w.offen_cents)})` : 'Noch keine Aufträge mit Termin in diesem Zeitraum'));
          }),
          rev.unscheduled.count ? el('p', { class: 'small dh-rev-note' }, `+ ${rev.unscheduled.count} Auftrag${rev.unscheduled.count === 1 ? '' : 'e'} ohne Termin (${A.eur(rev.unscheduled.cents)}) – noch in keinem Zeitraum enthalten. `, el('a', { href: '#/meine-auftraege' }, 'Termin eintragen')) : null) : null),
      el('div', { class: 'dk' },
        tile('swipe', deckR.total || 0, 'Neue passende Anfragen', '#/auftraege', 't1'),
        tile('work', active.length, 'Laufende Aufträge', '#/meine-auftraege', 't2'),
        tile('offer', openOffers, 'Offene Angebote', '#/meine-angebote', 't3'),
        tile('cal', monthCount, 'Termine im ' + first.toLocaleDateString('de-DE', { month: 'long' }), '#kal', 't4')),
      tl,
      A.company && !A.company.complete ? A.alert('warn', 'Vervollständige dein ', el('a', { href: '#/profil' }, 'Unternehmensprofil'), ', um Angebote abgeben zu können.') : null,
      unscheduled.length ? el('div', { class: 'card stack' }, el('h3', {}, 'Aufträge ohne festen Termin'),
        unscheduled.map((u) => el('p', {}, el('a', { href: '#/auftrag/' + u.id }, `#${u.id} ${A.serviceText(u)} · ${u.city}`), el('span', { class: 'small muted' }, ` – laut Angebot: ${u.appointment}`)))) : null,
      el('div', { class: 'row between', id: 'kal' },
        el('h2', {}, 'Kalender ', el('span', { class: 'cal-month ' + dir }, first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }))),
        el('div', { class: 'row' }, el('a', { class: 'btn ghost sm', href: monLink(shift(-1)) }, '← Vormonat'), el('a', { class: 'btn ghost sm', href: '#/kalender' + (ma ? '?ma=' + ma : '') }, 'Heute'), el('a', { class: 'btn ghost sm', href: monLink(shift(1)) }, 'Nächster →'))),
      activeTeam.length ? el('nav', { class: 'cal-filter', 'aria-label': 'Nach Mitarbeiter filtern' },
        el('a', { class: !ma ? 'on' : '', href: maLink(''), 'aria-current': !ma ? 'true' : null }, 'Alle', el('span', { class: 'cnt' }, String(allOrders.length))),
        activeTeam.map((t) => { const n = allOrders.filter((o) => o.employee_id === t.id).length; const a = el('a', { class: ma === String(t.id) ? 'on' : '', href: maLink(String(t.id)), 'aria-current': ma === String(t.id) ? 'true' : null }, empChip(t.name, t.color), t.name, el('span', { class: 'cnt' }, String(n))); return a; }),
        el('a', { class: ma === 'ohne' ? 'on' : '', href: maLink('ohne'), 'aria-current': ma === 'ohne' ? 'true' : null }, 'Ohne Mitarbeiter', el('span', { class: 'cnt' }, String(allOrders.filter((o) => !o.employee_id).length)))) : null,
      el('div', { class: 'cal ' + (dir ? 'slide-' + dir : 'pop'), role: 'grid', 'aria-label': 'Monatskalender' }, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => el('div', { class: 'cal-head' }, w)), cells),
      el('div', { class: 'layout' }, el('div', { class: 'main stack' }, el('h2', {}, 'Termine im Überblick'), ...agenda),
        el('aside', { class: 'card stack' }, el('h3', {}, 'Eigenen Eintrag hinzufügen'), el('p', { class: 'small muted' }, 'Für Blockzeiten, Urlaub oder Termine außerhalb der Plattform. Nur für dich sichtbar.'), ef))));
  });
})();
