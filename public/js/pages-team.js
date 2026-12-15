'use strict';
// Mitarbeiter: Team verwalten, Aufträge zuteilen, Bewertungen je Mitarbeiter sehen (nur für den Dienstleister)
// Dazu die Teamkarte (auch öffentlich unter „Unser Team“) mit Foto, Sternen und 3D-Neigung.
(() => {
  const A = window.App, el = A.el;
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const okColor = (c) => (/^#[0-9A-Fa-f]{6}$/.test(c || '') ? c : '');
  const comma = (n) => String(n).replace('.', ',');

  const fmtWhen = (o) => {
    if (o.scheduled_start) {
      const d = new Date(o.scheduled_start);
      return `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${o.scheduled_start.slice(11, 16)}${o.scheduled_end ? '–' + o.scheduled_end.slice(11, 16) : ''} Uhr`;
    }
    return o.appointment ? `Geplant: ${o.appointment}` : 'Noch kein Termin';
  };

  // Farbe des Mitarbeiters als CSS-Variable (über CSSOM, kein Inline-Style-Attribut wegen CSP)
  const tint = (node, color) => { const c = okColor(color); if (c) node.style.setProperty('--c', c); return node; };

  // Avatar: Foto oder Initialen, mit leuchtendem Ring in der Farbe des Mitarbeiters
  A.empAvatar = (e, cls = '') => {
    const av = el('span', { class: 'tk-av ' + cls, 'aria-hidden': 'true' },
      e.photo ? el('img', { src: '/api/files/' + e.photo, alt: '', loading: 'lazy' }) : A.initials(e.name));
    return tint(av, e.color);
  };

  const empStars = (r) => (r && r.count
    ? el('span', { class: 'tk-rating' }, A.stars(r.avg), el('b', {}, comma(Number(r.avg).toFixed(1))), el('span', { class: 'muted' }, `(${r.count})`))
    : el('span', { class: 'tk-rating small muted' }, 'Noch keine Bewertung'));

  // 3D: Karte neigt sich zur Maus (am Handy beim Wischen über die Karte). Aus bei „Bewegung reduzieren“.
  A.tilt = (node) => {
    if (reduced()) return node;
    node.classList.add('tilt');
    const move = (ev) => {
      const r = node.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) - 0.5;
      const y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) - 0.5;
      node.style.transform = `perspective(800px) rotateY(${(x * 14).toFixed(2)}deg) rotateX(${(-y * 14).toFixed(2)}deg) translateZ(0)`;
      node.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
      node.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
      node.classList.add('tilting');
    };
    const reset = () => { node.style.transform = ''; node.classList.remove('tilting'); };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerleave', reset);
    node.addEventListener('pointercancel', reset);
    node.addEventListener('pointerup', (ev) => { if (ev.pointerType !== 'mouse') reset(); });
    return node;
  };

  // Teamkarte, wie Kunden sie sehen (Profil „Unser Team“, Vorschau für den Betrieb)
  A.teamCard = (m) => A.tilt(tint(el('article', { class: 'tk-card tk-public' },
    el('span', { class: 'tk-glow', 'aria-hidden': 'true' }),
    A.empAvatar(m, 'lg'),
    el('h3', { class: 'tk-name' }, m.name),
    m.role_title ? el('p', { class: 'tk-role' }, m.role_title) : null,
    empStars(m.rating)), m.color));

  // ---------- Dialog: Mitarbeiter anlegen / bearbeiten (mit Foto) ----------
  const empDialog = (e) => {
    const name = A.input('emp_name', e ? e.name : '', { maxlength: 80, placeholder: 'z. B. Kevin Schmidt', autocomplete: 'off' });
    const role = A.input('emp_role', e ? e.role_title : '', { maxlength: 60, placeholder: 'z. B. Aufbereiter, Lackierer, Azubi' });
    const phone = A.input('emp_phone', e ? e.phone : '', { type: 'tel', maxlength: 40, placeholder: '+49 …' });
    const showBox = A.checkbox('emp_show', 'Im Profil zeigen', e ? !!e.show_in_profile : false);
    const show = showBox.querySelector('input');
    const m = el('div');

    // Foto: Vorschau sofort, hochgeladen wird beim Speichern
    let picked = null, removePhoto = false, previewUrl = null;
    const file = el('input', { type: 'file', accept: 'image/jpeg,image/png', class: 'sr', id: 'emp_photo' });
    const av = el('label', { class: 'tk-av lg tk-pick', for: 'emp_photo', title: 'Foto auswählen' });
    tint(av, e && e.color);
    const removeBtn = el('button', { class: 'link small', type: 'button' }, 'Foto entfernen');
    const pickTxt = el('label', { class: 'link', for: 'emp_photo' });
    const paintAv = () => {
      const src = previewUrl || (!removePhoto && e && e.photo ? '/api/files/' + e.photo : null);
      av.replaceChildren(src ? el('img', { src, alt: 'Foto des Mitarbeiters' }) : el('span', { class: 'tk-plus', 'aria-hidden': 'true' }, '+'));
      pickTxt.textContent = src ? 'Foto ändern' : 'Foto hinzufügen';
      removeBtn.hidden = !src;
    };
    file.addEventListener('change', () => {
      const f = file.files[0]; if (!f) return;
      if (!/^image\/(jpeg|png)$/.test(f.type)) { m.replaceChildren(A.alert('err', 'Bitte ein Foto im Format JPG oder PNG wählen.')); file.value = ''; return; }
      if (f.size > 8 * 1024 * 1024) { m.replaceChildren(A.alert('err', 'Das Foto ist größer als 8 MB.')); file.value = ''; return; }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      picked = f; removePhoto = false; previewUrl = URL.createObjectURL(f); m.replaceChildren(); paintAv();
    });
    removeBtn.addEventListener('click', () => { picked = null; file.value = ''; if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = null; removePhoto = true; paintAv(); });
    paintAv();

    const saveBtn = el('button', { class: 'btn primary', type: 'button' }, e ? 'Speichern' : 'Hinzufügen');
    const save = async () => {
      saveBtn.disabled = true;
      try {
        const body = { name: name.value, role_title: role.value, phone: phone.value, show_in_profile: show.checked };
        let id = e && e.id;
        if (e) await A.api('PUT', '/api/my/employees/' + id, body); else id = (await A.post('/api/my/employees', body)).id;
        if (picked) { const fd = new FormData(); fd.append('photo', picked); await A.api('POST', `/api/my/employees/${id}/photo`, fd, true); }
        else if (removePhoto && e && e.photo) await A.api('DELETE', `/api/my/employees/${id}/photo`);
        d.close(); A.toast(e ? 'Gespeichert' : 'Mitarbeiter hinzugefügt'); A.render();
      } catch (er) { m.replaceChildren(A.alert('err', er.message)); saveBtn.disabled = false; }
    };
    saveBtn.addEventListener('click', save);
    const d = A.dialog(e ? 'Mitarbeiter bearbeiten' : 'Mitarbeiter hinzufügen', [
      el('div', { class: 'tk-photo-row' }, av, file,
        el('div', { class: 'stack tight' }, pickTxt, el('span', { class: 'small muted' }, 'JPG oder PNG, bis 8 MB. Standortdaten werden entfernt.'), removeBtn)),
      A.field('Vor- und Nachname', name, 'Kunden sehen nur den Vornamen.'),
      A.field('Rolle oder Aufgabe', role), A.field('Telefon (optional, nur intern)', phone),
      el('div', { class: 'stack tight' }, showBox,
        el('p', { class: 'small muted' }, 'Kunden sehen dann auf deiner Profilseite Vorname, Rolle, Foto und Sterne mit Anzahl und können ihn sich als Wunsch-Mitarbeiter aussuchen. Nur mit Einverständnis des Mitarbeiters.')),
      m,
      el('div', { class: 'row' }, saveBtn, el('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Abbrechen'))]);
    d.addEventListener('close', () => { if (previewUrl) URL.revokeObjectURL(previewUrl); });
    [name, role, phone].forEach((i) => i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } }));
    setTimeout(() => name.focus(), 50);
  };

  // Vorschau: so sieht der Kunde die Teamkarte
  const previewDialog = (e) => {
    const d = A.dialog('So sehen Kunden ' + (e.name.split(/\s+/)[0] || e.name), [
      el('div', { class: 'tk-preview' }, A.teamCard({ name: e.name.split(/\s+/)[0], role_title: e.role_title, color: e.color, photo: e.photo, rating: e.rating })),
      e.show_in_profile ? el('p', { class: 'small muted' }, 'Diese Karte steht auf deiner Profilseite unter „Unser Team“.')
        : el('p', { class: 'small muted' }, 'Gerade nicht im Profil. Schalte „Im Profil“ ein, damit Kunden die Karte sehen.'),
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Schließen'))]);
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

  const toggleProfile = async (e) => {
    if (!e.show_in_profile && !confirm(`${e.name} im öffentlichen Profil zeigen? Kunden sehen dann Vorname, Rolle, Foto und Sterne. Bitte nur mit Einverständnis des Mitarbeiters.`)) return;
    try { await A.api('PUT', '/api/my/employees/' + e.id, { show_in_profile: !e.show_in_profile }); A.toast(e.show_in_profile ? 'Im Profil ausgeblendet' : 'Im Profil sichtbar'); A.render(); } catch (er) { A.toast(er.message); }
  };
  const removeEmp = async (e) => {
    if (!confirm(`${e.name} entfernen? Laufende Aufträge werden wieder frei.`)) return;
    try { const r = await A.api('DELETE', '/api/my/employees/' + e.id); A.toast(r.archived ? 'Entfernt (Bewertungen bleiben erhalten)' : 'Entfernt'); A.render(); } catch (er) { A.toast(er.message); }
  };

  const ICON = {
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .8 3.2 2.6 3.8 5.2"/>',
    car: '<path d="M5 16l1.5-5.5A2 2 0 0 1 8.4 9h7.2a2 2 0 0 1 1.9 1.5L19 16"/><rect x="3" y="16" width="18" height="4" rx="1.5"/><circle cx="7.5" cy="18" r=".5"/><circle cx="16.5" cy="18" r=".5"/>',
    open: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M17 9l4 4M21 9l-4 4"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 10"/>',
    eye: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.6A9.7 9.7 0 0 1 12 5.5C18.5 5.5 22 12 22 12a17 17 0 0 1-3.2 4M6.2 6.9C3.6 8.6 2 12 2 12s3.5 6.5 10 6.5c1.6 0 3-.4 4.3-1"/>',
  };
  const icon = (k) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICON[k]; return s; };

  A.route('/mitarbeiter', async () => {
    if (!A.me || A.me.role !== 'betrieb') { A.go('#/'); return el('div'); }
    const { employees, unassigned } = await A.get('/api/my/employees');
    const active = employees.filter((e) => e.active), former = employees.filter((e) => !e.active);
    const busy = active.reduce((n, e) => n + e.orders.length, 0);

    // Teamkarte im Dienstleisterbereich
    const card = (e) => tint(el('article', { class: 'tk-card tk-own' },
      el('span', { class: 'tk-glow', 'aria-hidden': 'true' }),
      el('div', { class: 'tk-top' },
        el('button', { class: 'tk-badge' + (e.show_in_profile ? ' on' : ''), type: 'button', 'aria-pressed': String(!!e.show_in_profile),
          title: e.show_in_profile ? 'Kunden sehen diesen Mitarbeiter in deinem Profil. Tippen zum Ausblenden.' : 'Nicht im Profil sichtbar. Tippen zum Einblenden.',
          onclick: () => toggleProfile(e) }, icon(e.show_in_profile ? 'eye' : 'eyeOff'), e.show_in_profile ? 'Im Profil' : 'Nicht im Profil'),
        el('button', { class: 'tk-x', type: 'button', 'aria-label': e.name + ' entfernen', title: 'Entfernen', onclick: () => removeEmp(e) }, '✕')),
      A.empAvatar(e, 'lg'),
      el('h3', { class: 'tk-name' }, e.name),
      el('p', { class: 'tk-role' }, e.role_title || 'Mitarbeiter'),
      empStars(e.rating),
      e.phone ? el('a', { class: 'tk-phone small', href: 'tel:' + e.phone.replace(/[^+\d]/g, '') }, '📞 ', e.phone) : null,
      el('div', { class: 'tk-stats' },
        el('span', {}, icon('car'), el('b', {}, String(e.orders.length)), ' aktuell'),
        el('span', {}, icon('check'), el('b', {}, String(e.done)), ' erledigt')),
      e.orders.length ? el('div', { class: 'tk-cars' }, el('h4', {}, `Aktuelle Autos (${e.orders.length})`),
        el('ul', { class: 'tm-orders' }, e.orders.map((o) => orderRow(o, active, e.id)))) : null,
      el('div', { class: 'tk-actions' },
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => empDialog(e) }, '✎ Bearbeiten'),
        el('button', { class: 'btn soft sm', type: 'button', onclick: () => previewDialog(e) }, 'Kundenansicht'))), e.color);

    const stat = (ic, n, label, cls = '') => el('div', { class: 'tk-stat ' + cls }, icon(ic), el('b', {}, String(n)), el('span', { class: 'small muted' }, label));

    return A.page(el('div', { class: 'stack tk-page' },
      el('div', { class: 'row between' },
        el('div', {}, el('h1', {}, 'Mein Team'), el('p', { class: 'muted' }, 'Wer hat welches Auto? Teile Aufträge zu und sieh, wie Kunden die Arbeit deiner Leute bewerten.')),
        el('button', { class: 'btn primary', type: 'button', onclick: () => empDialog(null) }, '+ Mitarbeiter')),
      el('div', { class: 'tk-summary card' },
        stat('team', active.length, 'Mitarbeiter'), stat('car', busy, 'Autos zugeteilt'), stat('open', unassigned.length, 'Ohne Mitarbeiter', unassigned.length ? 'warn' : '')),
      unassigned.length ? el('section', { class: 'card stack tm-open' }, el('h2', {}, 'Noch nicht zugeteilt'),
        active.length ? null : el('p', { class: 'small muted' }, 'Leg zuerst einen Mitarbeiter an, dann kannst du ihm Autos zuteilen.'),
        el('ul', { class: 'tm-orders' }, unassigned.map((o) => orderRow(o, active, null)))) : null,
      active.length ? el('div', { class: 'tk-grid' }, active.map(card))
        : el('div', { class: 'card empty stack' }, el('h2', {}, 'Noch keine Mitarbeiter'), el('p', { class: 'muted' }, 'Tipp auf das Plus, um deinen ersten Mitarbeiter anzulegen. Danach kannst du ihm Aufträge zuteilen.'),
          el('div', {}, el('button', { class: 'btn primary', type: 'button', onclick: () => empDialog(null) }, '+ Mitarbeiter hinzufügen'))),
      former.length ? el('details', { class: 'card' }, el('summary', {}, `Ehemalige (${former.length})`),
        el('ul', { class: 'tm-former' }, former.map((e) => el('li', { class: 'row between' }, el('span', { class: 'row' }, A.empAvatar(e, 'sm'), el('b', {}, e.name), empStars(e.rating), el('span', { class: 'small muted' }, `${e.done} erledigt`)),
          el('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await A.api('PUT', '/api/my/employees/' + e.id, { active: true }); A.render(); } catch (er) { A.toast(er.message); } } }, 'Wieder aktivieren'))))) : null,
      el('button', { class: 'tm-fab', type: 'button', 'aria-label': 'Mitarbeiter hinzufügen', title: 'Mitarbeiter hinzufügen', onclick: () => empDialog(null) }, '+')));
  });

  // Im Auftrag: Betrieb teilt zu, Kunde sieht, wer kommt
  A.employeeBox = (d) => {
    const o = d.order;
    const wishLine = d.wish_employee ? el('p', { class: 'small wish-note' }, '⭐ Wunsch des Kunden: ', el('b', {}, d.wish_employee.name)) : null;
    if (d.role === 'kunde') return d.employee ? el('div', { class: 'card row tm-who' }, A.empAvatar(d.employee, 'md'),
      el('div', {}, el('span', { class: 'small muted' }, 'Kümmert sich um dein Auto'), el('br'), el('b', {}, d.employee.name), d.employee.role_title ? el('span', { class: 'small muted' }, ' · ' + d.employee.role_title) : null)) : null;
    if (d.role !== 'betrieb') return d.employee ? el('p', { class: 'small' }, 'Mitarbeiter: ', d.employee.name) : null;
    const editable = ['vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'klaerung'].includes(o.status);
    if (!editable) return d.employee ? el('div', { class: 'card row tm-who' }, A.empAvatar(d.employee, 'md'), el('div', {}, el('span', { class: 'small muted' }, 'Ausgeführt von '), el('b', {}, d.employee.name))) : null;
    return el('div', { class: 'card stack' }, el('h3', {}, 'Mitarbeiter'), wishLine,
      (d.employees || []).length
        ? el('div', { class: 'row' }, d.employee ? A.empAvatar(d.employee, 'sm') : null, assignSelect(o, d.employees, d.employee ? d.employee.id : null), el('a', { class: 'small', href: '#/mitarbeiter' }, 'Team ansehen'))
        : el('p', { class: 'small muted' }, 'Noch keine Mitarbeiter angelegt. ', el('a', { href: '#/mitarbeiter' }, 'Mitarbeiter hinzufügen')));
  };
})();
