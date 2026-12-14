'use strict';
// Team-Zugänge (mehrere Logins pro Dienstleister), Team-Symbol mit Online-Status, Einladung per Link und Office-Übersicht
(() => {
  const A = window.App, el = A.el;
  const ROLE = { inhaber: 'Inhaber', verwalter: 'Verwalter', buero: 'Büro', teamleiter: 'Teamleiter', mitarbeiter: 'Mitarbeiter' };
  const ROLE_TXT = {
    verwalter: 'Darf alles wie du, nur keine Zugänge vergeben oder entfernen.',
    buero: 'Aufträge swipen, Angebote abgeben, Termine, Nachrichten und Team einteilen. Kein Abo, keine Zahlen, keine Stammdaten.',
    teamleiter: 'Wie Büro, plus Abnahme: prüft fertige Autos der Mitarbeiter und meldet die Fertigstellung (z. B. Stationsleiter).',
    mitarbeiter: 'Sieht nur seine zugeteilten Autos und Termine, beginnt die Arbeit und meldet sein Auto zur Abnahme.',
  };
  const tr = () => (A.me && A.me.team_role) || 'inhaber';
  A.teamRole = tr;
  const ago = (s) => {
    if (!s) return 'noch nie';
    const m = Math.round((Date.now() - new Date(s.replace(' ', 'T') + 'Z')) / 60000);
    if (m < 3) return 'gerade online'; if (m < 60) return `vor ${m} Min.`; const h = Math.round(m / 60); if (h < 24) return `vor ${h} Std.`;
    return `vor ${Math.round(h / 24)} Tag${Math.round(h / 24) === 1 ? '' : 'en'}`;
  };
  const agoAct = (s) => { const t = ago(s); return t === 'gerade online' ? 'gerade eben' : t; };
  const avatar = (name, online) => el('span', { class: 'tz-av' }, A.initials(name), el('i', { class: 'tz-dot ' + (online ? 'on' : 'off'), 'aria-hidden': 'true' }));
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); A.toast('Link kopiert'); } catch { prompt('Link kopieren:', text); } };

  // ---------- Team-Symbol neben dem Mond ----------
  const btn = () => document.getElementById('teamBtn');
  const refreshBtn = async () => {
    const b = btn(); if (!b) return;
    const show = !!(A.me && A.me.role === 'betrieb' && A.me.role_chosen);
    b.hidden = !show; if (!show) return;
    try {
      const { members } = await A.get('/api/my/team');
      const on = members.filter((m) => m.online && m.id !== A.me.id).length;
      const c = b.querySelector('.team-count'); c.hidden = !on; c.textContent = String(on);
      b.setAttribute('aria-label', on ? `Team: ${on} weitere online` : 'Team');
    } catch { /* still */ }
  };
  const openTeam = async () => {
    const list = el('div', { class: 'tz-list' }, A.loading());
    const d = A.dialog('Dein Team', [list, el('div', { class: 'row' },
      tr() !== 'mitarbeiter' ? el('a', { class: 'btn primary sm', href: '#/office', onclick: () => d.close() }, 'Office-Übersicht') : null,
      tr() === 'inhaber' ? el('a', { class: 'btn ghost sm', href: '#/team', onclick: () => d.close() }, '+ Zugang einladen') : null,
      el('button', { class: 'btn ghost sm', type: 'button', onclick: () => d.close() }, 'Schließen'))]);
    try {
      const { members } = await A.get('/api/my/team');
      members.sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
      list.replaceChildren(...members.map((m) => el('div', { class: 'tz-row' }, avatar(m.name, m.online),
        el('div', {}, el('b', {}, m.name + (m.id === A.me.id ? ' (du)' : '')), el('span', { class: 'small muted' }, `${ROLE[m.team_role]} · ${m.online ? 'online' : 'zuletzt ' + ago(m.last_seen_at)}`)),
        el('span', { class: 'chip ' + (m.online ? 'green' : '') }, m.online ? 'Online' : 'Offline'))),
      ...(members.length === 1 ? [el('p', { class: 'small muted' }, 'Noch alleine? Lade dein Büro oder deine Mitarbeiter ein, dann sieht hier jeder, wer gerade online ist.')] : []));
    } catch (e) { list.replaceChildren(A.errorBox(e)); }
  };
  document.addEventListener('DOMContentLoaded', () => { const b = btn(); if (b) b.addEventListener('click', openTeam); });
  A.teamBtn = { refresh: refreshBtn };
  setInterval(() => { if (document.visibilityState === 'visible') refreshBtn(); }, 60000);

  // ---------- Team & Zugänge ----------
  A.route('/team', async () => {
    if (!A.me || A.me.role !== 'betrieb') { A.go('#/'); return el('div'); }
    const [{ members, invites, can_manage }, emps] = await Promise.all([A.get('/api/my/team'), A.get('/api/my/employees').catch(() => ({ employees: [] }))]);
    const employees = emps.employees.filter((e) => e.active);
    const empOpts = Object.fromEntries(employees.map((e) => [String(e.id), e.name]));
    const linkOf = (path) => `${location.origin}/${path}`;

    const inviteBox = () => {
      const email = A.input('inv_email', '', { type: 'email', placeholder: 'buero@deinbetrieb.de', autocomplete: 'off' });
      const name = A.input('inv_name', '', { placeholder: 'z. B. Sandra (optional)' });
      const role = A.radios('inv_role', { buero: 'Büro', teamleiter: 'Teamleiter', mitarbeiter: 'Mitarbeiter', verwalter: 'Verwalter' }, 'buero', 'Rolle');
      const roleHelp = el('p', { class: 'small muted' }, ROLE_TXT.buero);
      const empField = A.field('Welcher Mitarbeiter ist das?', A.select('inv_emp', empOpts, '', { placeholder: employees.length ? 'Bitte wählen' : 'Erst unter „Mitarbeiter“ anlegen' }), 'Damit er nur seine eigenen Autos sieht.');
      empField.hidden = true;
      const m = el('div'), out = el('div');
      role.addEventListener('change', () => { const v = role.querySelector('input:checked').value; roleHelp.textContent = ROLE_TXT[v]; empField.hidden = v !== 'mitarbeiter'; });
      const send = async () => {
        m.replaceChildren(); out.replaceChildren();
        try {
          const v = role.querySelector('input:checked').value;
          const r = await A.post('/api/my/team/invites', { email: email.value, name: name.value, team_role: v, employee_id: v === 'mitarbeiter' ? empField.querySelector('select').value : undefined });
          const link = linkOf(r.path);
          const txt = `Hi${name.value ? ' ' + name.value : ''}! Hier ist dein Zugang zu unserem MHL-Dienstleisterbereich (${ROLE[v]}): ${link}`;
          out.replaceChildren(el('div', { class: 'card stack tz-link' }, el('b', {}, '✅ Einladung erstellt, 7 Tage gültig'),
            el('input', { type: 'text', readonly: true, value: link, onclick: (e) => e.target.select(), 'aria-label': 'Einladungslink' }),
            el('div', { class: 'row' }, el('button', { class: 'btn primary sm', type: 'button', onclick: () => copy(link) }, 'Link kopieren'),
              el('a', { class: 'btn ghost sm', href: 'https://wa.me/?text=' + encodeURIComponent(txt), target: '_blank', rel: 'noopener noreferrer' }, 'Per WhatsApp schicken'),
              el('a', { class: 'btn ghost sm', href: `mailto:${encodeURIComponent(email.value)}?subject=${encodeURIComponent('Dein Zugang zu MHL')}&body=${encodeURIComponent(txt)}` }, 'Per E-Mail')),
            el('p', { class: 'small muted' }, 'Wer den Link öffnet, legt sein eigenes Passwort fest und ist sofort in deinem Team.')));
          email.value = ''; name.value = '';
        } catch (e) { m.replaceChildren(A.alert('err', e.message)); }
      };
      return el('section', { class: 'card stack' }, el('h2', {}, '+ Zugang einladen'),
        el('div', { class: 'form-grid' }, A.field('E-Mail', email), A.field('Name (optional)', name)), role, roleHelp, empField, m,
        el('div', {}, el('button', { class: 'btn primary', type: 'button', onclick: send }, 'Einladungslink erstellen')), out);
    };

    const memberRow = (mm) => {
      const isOwner = mm.team_role === 'inhaber';
      const controls = can_manage && !isOwner ? el('div', { class: 'row' },
        (() => { const s = el('select', { 'aria-label': 'Rolle ändern', class: 'tm-select' }, Object.entries({ verwalter: 'Verwalter', buero: 'Büro', teamleiter: 'Teamleiter', mitarbeiter: 'Mitarbeiter' }).map(([k, v]) => el('option', { value: k, selected: mm.team_role === k }, v)));
          s.addEventListener('change', async () => {
            let employee_id;
            if (s.value === 'mitarbeiter' && !mm.employee_id) {
              const pick = prompt('Welcher Mitarbeiter ist das? Nummer eingeben:\n' + employees.map((e, i) => `${i + 1}: ${e.name}`).join('\n'));
              const e = employees[Number(pick) - 1]; if (!e) { s.value = mm.team_role; return; } employee_id = e.id;
            }
            try { await A.api('PUT', '/api/my/team/' + mm.id, { team_role: s.value, employee_id }); A.toast('Rolle geändert'); A.render(); } catch (e) { A.toast(e.message); s.value = mm.team_role; }
          }); return s; })(),
        el('button', { class: 'btn ghost sm danger-text', type: 'button', onclick: async () => { if (!confirm(`Zugang von ${mm.name} entfernen? Die Person wird sofort abgemeldet.`)) return; try { await A.api('DELETE', '/api/my/team/' + mm.id); A.toast('Zugang entfernt'); A.render(); } catch (e) { A.toast(e.message); } } }, 'Entfernen')) : null;
      return el('div', { class: 'tz-row card' }, avatar(mm.name, mm.online),
        el('div', {}, el('b', {}, mm.name + (mm.id === A.me.id ? ' (du)' : '')), el('span', { class: 'small muted' }, [mm.email, mm.employee_name ? 'Mitarbeiter: ' + mm.employee_name : null, mm.online ? 'online' : 'zuletzt ' + ago(mm.last_seen_at)].filter(Boolean).join(' · '))),
        el('span', { class: 'chip ' + (isOwner ? 'purple' : mm.team_role === 'mitarbeiter' ? '' : 'blue') }, ROLE[mm.team_role]), controls);
    };

    return A.page(el('div', { class: 'stack narrow' },
      el('div', { class: 'row between' }, el('h1', {}, 'Team & Zugänge'), el('a', { class: 'btn ghost sm', href: '#/office' }, 'Office-Übersicht')),
      el('p', { class: 'muted' }, 'Jeder im Team bekommt einen eigenen Login. So kann dein Büro Aufträge holen und Angebote schreiben, und deine Leute sehen ihre Autos, ohne dass ihr euch ein Passwort teilt.'),
      el('div', { class: 'tz-roles' }, Object.entries(ROLE_TXT).map(([k, t]) => el('div', { class: 'card' }, el('b', {}, ROLE[k]), el('span', { class: 'small muted' }, t)))),
      el('h2', {}, `Im Team (${members.length})`), ...members.map(memberRow),
      can_manage ? inviteBox() : el('p', { class: 'small muted' }, 'Zugänge vergibt nur der Inhaber.'),
      can_manage && invites.length ? el('section', { class: 'card stack' }, el('h3', {}, 'Offene Einladungen'),
        ...invites.map((i) => el('div', { class: 'row between' }, el('span', {}, el('b', {}, i.name || i.email), el('span', { class: 'small muted' }, ` · ${ROLE[i.team_role]} · ${i.email}`)),
          el('button', { class: 'link small', type: 'button', onclick: async () => { await A.api('DELETE', '/api/my/team/invites/' + i.id); A.render(); } }, 'Zurückziehen'))),
        el('p', { class: 'small muted' }, 'Den Link siehst du aus Sicherheitsgründen nur direkt nach dem Erstellen. Erstell sonst einfach eine neue Einladung.')) : null));
  });

  // ---------- Einladung annehmen ----------
  A.route('/team-einladung', async (_, q) => {
    const t = q.get('t') || '';
    let inv;
    try { inv = await A.get('/api/team-invite/' + encodeURIComponent(t)); } catch (e) { return A.page(el('div', { class: 'stack narrow' }, el('h1', {}, 'Einladung'), A.alert('err', e.message))); }
    if (A.me) return A.page(el('div', { class: 'stack narrow' }, el('h1', {}, 'Einladung von ' + inv.company), A.alert('warn', 'Du bist gerade mit einem anderen Konto angemeldet. Melde dich ab und öffne den Link erneut.'),
      el('button', { class: 'btn primary', type: 'button', onclick: async () => { await A.post('/api/auth/logout'); await A.loadMe(); A.render(); } }, 'Abmelden')));
    const msg = el('div');
    const form = el('form', { class: 'card pad-lg stack', novalidate: true },
      A.field('E-Mail', A.input('email', inv.email, { readonly: true })),
      A.field('Dein Name', A.input('name', inv.name, { autocomplete: 'name' })),
      A.field('Telefon (optional)', A.input('phone', '', { type: 'tel', autocomplete: 'tel' })),
      A.field('Passwort festlegen', A.input('password', '', { type: 'password', autocomplete: 'new-password' }), 'Mindestens 10 Zeichen.'),
      A.checkbox('accept_terms', el('span', {}, 'Ich akzeptiere die ', el('a', { href: '#/rechtliches/vermittlungsbedingungen', target: '_blank' }, 'Nutzungsbedingungen'), ' und habe die ', el('a', { href: '#/rechtliches/datenschutz', target: '_blank' }, 'Datenschutzinformationen'), ' gelesen.'), false),
      msg, el('button', { class: 'btn primary', type: 'submit' }, 'Zugang aktivieren'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); const f = A.formData(form);
      try { await A.post(`/api/team-invite/${encodeURIComponent(t)}/accept`, { name: f.name, phone: f.phone, password: f.password, accept_terms: f.accept_terms }); await A.loadMe(); A.toast(`Willkommen im Team von ${inv.company}!`); A.go(inv.team_role === 'mitarbeiter' ? '#/meine-auftraege' : '#/office'); }
      catch (er) { msg.replaceChildren(A.alert('err', er.message)); }
    });
    return A.page(el('div', { class: 'stack narrow' },
      el('p', { class: 'au-eyebrow' }, 'Team-Einladung'), el('h1', {}, `Willkommen bei ${inv.company}`),
      el('p', { class: 'muted' }, `Du wurdest als ${inv.role_label} eingeladen. ${ROLE_TXT[inv.team_role]}`), form));
  });

  // ---------- Office-Übersicht ----------
  A.route('/office', async () => {
    if (!A.me || A.me.role !== 'betrieb') { A.go('#/'); return el('div'); }
    if (tr() === 'mitarbeiter') { A.go('#/meine-auftraege'); return el('div'); }
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const today = new Date();
    const d = await A.get('/api/my/office?start=' + iso(today));
    const online = d.members.filter((m) => m.online);
    const todoCount = d.todos.reduce((n, t) => n + t.items.length, 0);

    // Plantafel
    const days = [...Array(7)].map((_, i) => { const x = new Date(today); x.setDate(x.getDate() + i); return x; });
    const rows = [...d.plan.employees.map((e) => ({ id: e.id, name: e.name, color: e.color })), { id: null, name: 'Ohne Mitarbeiter' }];
    const cell = (row, day) => {
      const k = iso(day);
      const its = [...d.plan.orders.filter((o) => o.day === k && (o.employee_id || null) === row.id).map((o) => el('a', { class: 'pt-item order' + (['bestaetigt', 'abgeschlossen'].includes(o.status) ? ' done' : ''), href: '#/auftrag/' + o.id, title: o.label }, el('b', {}, o.from), ' ', o.label)),
        ...d.plan.blocks.filter((b) => b.day === k && (b.employee_id || null) === row.id).map((b) => el('span', { class: 'pt-item block', title: b.title }, el('b', {}, b.from), ' ', b.title))];
      return el('td', { class: k === iso(today) ? 'today' : '' }, its.length ? its : el('span', { class: 'pt-free', 'aria-label': 'frei' }, '–'));
    };
    const plan = el('div', { class: 'pt-wrap' }, el('table', { class: 'pt' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Team'), days.map((x) => el('th', { class: iso(x) === iso(today) ? 'today' : '' }, x.toLocaleDateString('de-DE', { weekday: 'short' }), el('br'), x.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }))))),
      el('tbody', {}, rows.filter((r) => r.id !== null || d.plan.orders.some((o) => !o.employee_id) || !d.plan.employees.length).map((r) => el('tr', {},
        el('th', {}, (() => { const a = el('span', { class: 'cal-emp' }, r.id ? A.initials(r.name) : '?'); if (/^#[0-9A-Fa-f]{6}$/.test(r.color || '')) a.style.background = r.color; return a; })(), ' ', r.name),
        days.map((x) => cell(r, x)))))));

    const s = d.stats;
    const statTile = (v, l, cls = '') => el('div', { class: 'of-stat ' + cls }, el('b', {}, v), el('span', {}, l));
    return A.page(el('div', { class: 'stack of' },
      el('section', { class: 'of-hero' },
        el('div', {}, el('p', { class: 'ph-kicker' }, 'Office'), el('h1', {}, 'Was läuft gerade?'),
          el('p', {}, `${online.length} von ${d.members.length} im Team online · ${todoCount} offene To-do${todoCount === 1 ? '' : 's'}`)),
        el('div', { class: 'row' }, el('a', { class: 'btn ph-btn', href: '#/auftraege' }, 'Aufträge swipen'), tr() === 'inhaber' ? el('a', { class: 'btn ph-ghost', href: '#/team' }, 'Team & Zugänge') : null)),
      el('div', { class: 'of-stats' },
        statTile(String(s.active_orders), 'laufende Aufträge'),
        statTile(`${s.accepted_30}/${s.offers_30}`, 'Angebote angenommen (30 Tage)'),
        statTile(s.accept_rate == null ? '–' : s.accept_rate + ' %', 'Annahmequote'),
        statTile(s.rating && s.rating.count ? String(s.rating.avg).replace('.', ',') + ' ★' : '–', s.rating && s.rating.count ? `${s.rating.count} Bewertungen` : 'noch keine Bewertung'),
        d.money ? statTile(A.eur(s.revenue_30_cents), 'Umsatz 30 Tage', 'money') : null,
        d.money ? statTile(A.eur(s.pipeline_cents), 'in Arbeit (offen)', 'money') : null),
      el('div', { class: 'of-grid' },
        el('section', { class: 'card stack' }, el('h2', {}, 'Team'),
          ...d.members.sort((a, b) => (b.online - a.online)).map((m) => el('div', { class: 'tz-row' }, avatar(m.name, m.online),
            el('div', {}, el('b', {}, m.name), el('span', { class: 'small muted' }, `${ROLE[m.team_role]} · ${m.online ? 'online' : 'zuletzt ' + ago(m.last_seen_at)}`))))),
        el('section', { class: 'card stack' }, el('h2', {}, 'To-dos'),
          todoCount ? d.todos.filter((t) => t.items.length).map((t) => el('details', { class: 'of-todo', open: true }, el('summary', {}, t.title, el('span', { class: 'cnt' }, String(t.items.length))),
            el('ul', {}, t.items.slice(0, 8).map((i) => el('li', {}, el('a', { href: i.link }, i.label))))))
            : el('p', { class: 'muted' }, '🎉 Alles erledigt. Nichts offen.'))),
      el('section', { class: 'card stack' }, el('div', { class: 'row between' }, el('h2', {}, 'Plantafel: nächste 7 Tage'), el('a', { class: 'small', href: '#/kalender' }, 'Zum Kalender')), plan),
      el('section', { class: 'card stack' }, el('h2', {}, 'Wer hat was gemacht?'),
        d.activity.length ? el('ul', { class: 'of-act' }, d.activity.map((a) => el('li', {}, el('span', { class: 'tz-av sm' }, A.initials(a.name)),
          el('span', {}, el('b', {}, a.name), ' ', a.link ? el('a', { href: a.link }, a.text) : a.text), el('span', { class: 'small muted' }, agoAct(a.created_at)))))
          : el('p', { class: 'muted' }, 'Noch keine Aktivität.'))));
  });
})();
