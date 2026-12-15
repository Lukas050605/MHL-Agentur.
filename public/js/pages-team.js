'use strict';
// Mitarbeiter: Team verwalten, Aufträge zuteilen, Bewertungen je Mitarbeiter sehen (nur für den Dienstleister)
(() => {
  const A = window.App, el = A.el;
  const fmtWhen = (o) => {
    if (o.scheduled_start) {
      const d = new Date(o.scheduled_start);
      return `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${o.scheduled_start.slice(11, 16)}${o.scheduled_end ? '–' + o.scheduled_end.slice(11, 16) : ''} Uhr`;
    }
    return o.appointment ? `Geplant: ${o.appointment}` : 'Noch kein Termin';
  };
  const empRating = (r) => (r.count
    ? el('span', { class: 'rating' }, A.stars(r.avg), el('b', {}, String(r.avg).replace('.', ',')), el('span', { class: 'small muted' }, `(${r.count})`))
    : el('span', { class: 'small muted' }, 'Noch keine Bewertung'));

  const empDialog = (e) => {
    const name = A.input('emp_name', e ? e.name : '', { maxlength: 80, placeholder: 'z. B. Kevin Schmidt', autocomplete: 'off' });
    const role = A.input('emp_role', e ? e.role_title : '', { maxlength: 60, placeholder: 'z. B. Aufbereiter, Lackierer, Azubi' });
    const phone = A.input('emp_phone', e ? e.phone : '', { type: 'tel', maxlength: 40, placeholder: 'optional, nur für dich sichtbar' });
    const showBox = A.checkbox('emp_show', 'Im öffentlichen Profil zeigen', e ? !!e.show_in_profile : false);
    const show = showBox.querySelector('input');
    const m = el('div');
    const save = async () => {
      try {
        const body = { name: name.value, role_title: role.value, phone: phone.value, show_in_profile: show.checked };
        if (e) await A.api('PUT', '/api/my/employees/' + e.id, body); else await A.post('/api/my/employees', body);
        d.close(); A.toast(e ? 'Gespeichert' : 'Mitarbeiter hinzugefügt'); A.render();
      } catch (er) { m.replaceChildren(A.alert('err', er.message)); }
    };
    const d = A.dialog(e ? 'Mitarbeiter bearbeiten' : 'Mitarbeiter hinzufügen', [
      A.field('Name', name, 'Kunden sehen nur den Vornamen, wenn du den Mitarbeiter einem Auftrag zuteilst.'),
      A.field('Aufgabe / Rolle (optional)', role), A.field('Telefon (optional)', phone),
      el('div', { class: 'stack tight' }, showBox, el('p', { class: 'small muted' }, 'Kunden sehen dann auf deiner Profilseite Vorname, Rolle und Sterne. Schalte das nur ein, wenn der Mitarbeiter einverstanden ist.')), m,
      el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: save }, e ? 'Speichern' : 'Hinzufügen'),
        el('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Abbrechen'))]);
    [name, role, phone].forEach((i) => i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } }));
    setTimeout(() => name.focus(), 50);
  };

  const assign = async (orderId, empId) => {
    try { await A.api('PUT', `/api/orders/${orderId}/employee`, { employee_id: empId || null }); A.toast(empId ? 'Zugeteilt' : 'Zuteilung entfernt'); A.render(); }
    catch (e) { A.toast(e.message); }
  };
  const assignSelect = (o, emps, current) => {
    const s = el('select', { 'aria-label': 'Mitarbeiter zuteilen', class: 'tm-select' },
      el('option', { value: '' }, current ? '– Niemand –' : 'Zuteilen …'),
      emps.map((e) => el('option', { value: String(e.id), selected: current === e.id }, e.name)));
    s.addEventListener('change', () => assign(o.id, s.value ? Number(s.value) : null));
    return s;
  };
  const orderRow = (o, emps, current) => el('li', { class: 'tm-order' },
    el('span', { class: 'tm-car', 'aria-hidden': 'true' }, '🚗'),
    el('a', { href: '#/auftrag/' + o.id, class: 'tm-order-main' },
      el('b', {}, o.vehicle || 'Fahrzeug'), el('span', { class: 'small' }, A.serviceText(o)),
      el('span', { class: 'small muted' }, `${fmtWhen(o)} · ${o.location === 'mobil' ? 'Mobil' : 'Halle'}${o.city ? ', ' + o.city : ''}`)),
    el('span', { class: 'tm-order-side' }, A.statusChip(o.status), assignSelect(o, emps, current)));

  A.route('/mitarbeiter', async () => {
    if (!A.me || A.me.role !== 'betrieb') { A.go('#/'); return el('div'); }
    const { employees, unassigned } = await A.get('/api/my/employees');
    const active = employees.filter((e) => e.active), former = employees.filter((e) => !e.active);
    const busy = active.reduce((n, e) => n + e.orders.length, 0);

    const card = (e) => el('article', { class: 'card stack tm-card' },
      el('div', { class: 'row between tm-head' },
        el('div', { class: 'row' },
          (() => { const a = el('span', { class: 'tm-avatar', 'aria-hidden': 'true' }, A.initials(e.name)); if (/^#[0-9A-Fa-f]{6}$/.test(e.color || '')) a.style.background = e.color; return a; })(),
          el('div', { class: 'stack tight' }, el('h3', {}, e.name), el('span', { class: 'small muted' }, [e.role_title, e.phone].filter(Boolean).join(' · ') || 'Mitarbeiter'), empRating(e.rating),
            el('button', { class: 'tm-vis' + (e.show_in_profile ? ' on' : ''), type: 'button', 'aria-pressed': String(!!e.show_in_profile),
              title: e.show_in_profile ? 'Kunden sehen diesen Mitarbeiter in deinem Profil. Tippen zum Ausblenden.' : 'Nicht im Profil sichtbar. Tippen zum Einblenden.',
              onclick: async () => {
                if (!e.show_in_profile && !confirm(`${e.name} im öffentlichen Profil zeigen? Kunden sehen dann Vorname, Rolle und Sterne. Bitte nur mit Einverständnis des Mitarbeiters.`)) return;
                try { await A.api('PUT', '/api/my/employees/' + e.id, { show_in_profile: !e.show_in_profile }); A.toast(e.show_in_profile ? 'Im Profil ausgeblendet' : 'Im Profil sichtbar'); A.render(); } catch (er) { A.toast(er.message); }
              } }, e.show_in_profile ? '👁 Im Profil sichtbar' : '🚫 Nicht im Profil'))),
        el('div', { class: 'row' },
          el('button', { class: 'btn ghost sm', type: 'button', onclick: () => empDialog(e) }, 'Bearbeiten'),
          el('button', { class: 'btn ghost sm', type: 'button', 'aria-label': 'Entfernen', title: 'Entfernen', onclick: async () => {
            if (!confirm(`${e.name} entfernen? Laufende Aufträge werden wieder frei.`)) return;
            try { const r = await A.api('DELETE', '/api/my/employees/' + e.id); A.toast(r.archived ? 'Entfernt (Bewertungen bleiben erhalten)' : 'Entfernt'); A.render(); } catch (er) { A.toast(er.message); }
          } }, '✕'))),
      el('div', { class: 'tm-stats small' }, el('span', {}, el('b', {}, String(e.orders.length)), ` ${e.orders.length === 1 ? 'Auto' : 'Autos'} aktuell`), el('span', {}, el('b', {}, String(e.done)), ' erledigt')),
      e.orders.length ? el('ul', { class: 'tm-orders' }, e.orders.map((o) => orderRow(o, active, e.id)))
        : el('p', { class: 'small muted' }, 'Gerade kein Auto zugeteilt.'));

    const addBtn = el('button', { class: 'tm-fab', type: 'button', 'aria-label': 'Mitarbeiter hinzufügen', title: 'Mitarbeiter hinzufügen', onclick: () => empDialog(null) }, '+');
    return A.page(el('div', { class: 'stack' },
      el('div', { class: 'row between' },
        el('div', {}, el('h1', {}, 'Mitarbeiter'), el('p', { class: 'muted' }, 'Wer hat welches Auto? Teile Aufträge zu und sieh, wie Kunden die Arbeit deiner Leute bewerten.')),
        el('button', { class: 'btn primary', type: 'button', onclick: () => empDialog(null) }, '+ Mitarbeiter')),
      el('div', { class: 'tm-summary' },
        el('div', { class: 'card' }, el('b', {}, String(active.length)), el('span', { class: 'small muted' }, 'Mitarbeiter')),
        el('div', { class: 'card' }, el('b', {}, String(busy)), el('span', { class: 'small muted' }, 'Autos zugeteilt')),
        el('div', { class: 'card' + (unassigned.length ? ' warn' : '') }, el('b', {}, String(unassigned.length)), el('span', { class: 'small muted' }, 'ohne Mitarbeiter'))),
      unassigned.length ? el('section', { class: 'card stack tm-open' }, el('h2', {}, 'Noch nicht zugeteilt'),
        active.length ? null : el('p', { class: 'small muted' }, 'Leg zuerst einen Mitarbeiter an, dann kannst du ihm Autos zuteilen.'),
        el('ul', { class: 'tm-orders' }, unassigned.map((o) => orderRow(o, active, null)))) : null,
      active.length ? el('div', { class: 'tm-grid' }, active.map(card))
        : el('div', { class: 'card empty stack' }, el('h2', {}, 'Noch keine Mitarbeiter'), el('p', { class: 'muted' }, 'Tipp auf das Plus, um deinen ersten Mitarbeiter anzulegen. Danach kannst du ihm Aufträge zuteilen.'),
          el('div', {}, el('button', { class: 'btn primary', type: 'button', onclick: () => empDialog(null) }, '+ Mitarbeiter hinzufügen'))),
      former.length ? el('details', { class: 'card' }, el('summary', {}, `Ehemalige (${former.length})`),
        el('ul', { class: 'tm-former' }, former.map((e) => el('li', { class: 'row between' }, el('span', {}, el('b', {}, e.name), ' ', empRating(e.rating), el('span', { class: 'small muted' }, ` · ${e.done} erledigt`)),
          el('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await A.api('PUT', '/api/my/employees/' + e.id, { active: true }); A.render(); } catch (er) { A.toast(er.message); } } }, 'Wieder aktivieren'))))) : null,
      addBtn));
  });

  // Im Auftrag: Betrieb teilt zu, Kunde sieht, wer kommt
  A.employeeBox = (d) => {
    const o = d.order;
    const wishLine = d.wish_employee ? el('p', { class: 'small wish-note' }, '⭐ Wunsch des Kunden: ', el('b', {}, d.wish_employee.name)) : null;
    if (d.role === 'kunde') return d.employee ? el('div', { class: 'card row tm-who' }, el('span', { class: 'tm-avatar', 'aria-hidden': 'true' }, A.initials(d.employee.name)),
      el('div', {}, el('span', { class: 'small muted' }, 'Kümmert sich um dein Auto'), el('br'), el('b', {}, d.employee.name), d.employee.role_title ? el('span', { class: 'small muted' }, ' · ' + d.employee.role_title) : null)) : null;
    if (d.role !== 'betrieb') return d.employee ? el('p', { class: 'small' }, 'Mitarbeiter: ', d.employee.name) : null;
    const editable = ['vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'klaerung'].includes(o.status);
    if (!editable) return d.employee ? el('div', { class: 'card' }, el('span', { class: 'small muted' }, 'Ausgeführt von '), el('b', {}, d.employee.name)) : null;
    return el('div', { class: 'card stack' }, el('h3', {}, 'Mitarbeiter'), wishLine,
      (d.employees || []).length
        ? el('div', { class: 'row' }, assignSelect(o, d.employees, d.employee ? d.employee.id : null), el('a', { class: 'small', href: '#/mitarbeiter' }, 'Team ansehen'))
        : el('p', { class: 'small muted' }, 'Noch keine Mitarbeiter angelegt. ', el('a', { href: '#/mitarbeiter' }, 'Mitarbeiter hinzufügen')));
  };
})();
