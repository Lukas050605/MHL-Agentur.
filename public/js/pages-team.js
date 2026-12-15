'use strict';
// Mitarbeiter & Mitarbeiter-Bewertungen
// - „Mein Team“ (#/mitarbeiter): Teamkarten, die sich in 3D umdrehen (vorne Karte, hinten Details mit Autos)
// - Tabs: Mitarbeiter · Kundenansicht · Bewertung
// - Teamkarte auch öffentlich („Unser Team“) mit Foto, Sternen und 3D-Neigung
(() => {
  const A = window.App, el = A.el;
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const fxOn = () => !window.MHLfx || window.MHLfx.on();
  const okColor = (c) => (/^#[0-9A-Fa-f]{6}$/.test(c || '') ? c : '');
  const comma = (n) => String(n).replace('.', ',');
  const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
  const STATUS = { vergeben: 'Vergeben', in_bearbeitung: 'In Bearbeitung', fertig_gemeldet: 'Fertig gemeldet', klaerung: 'In Klärung' };

  const fmtWhen = (o) => {
    if (o.scheduled_start) {
      const d = new Date(o.scheduled_start);
      return `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${o.scheduled_start.slice(11, 16)}${o.scheduled_end ? '–' + o.scheduled_end.slice(11, 16) : ''} Uhr`;
    }
    return o.appointment ? `Geplant: ${o.appointment}` : 'Noch kein Termin';
  };

  // Farbe des Mitarbeiters als CSS-Variable (über CSSOM, kein Inline-Style-Attribut wegen CSP)
  const tint = (node, color) => { const c = okColor(color); if (c) node.style.setProperty('--c', c); return node; };

  // ---------- Symbole ----------
  const ICON = {
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .8 3.2 2.6 3.8 5.2"/>',
    car: '<path d="M5 16l1.5-5.5A2 2 0 0 1 8.4 9h7.2a2 2 0 0 1 1.9 1.5L19 16"/><rect x="3" y="16" width="18" height="4" rx="1.5"/><circle cx="7.5" cy="18" r=".5"/><circle cx="16.5" cy="18" r=".5"/>',
    open: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M17 9l4 4M21 9l-4 4"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 10"/>',
    eye: '<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.6A9.7 9.7 0 0 1 12 5.5C18.5 5.5 22 12 22 12a17 17 0 0 1-3.2 4M6.2 6.9C3.6 8.6 2 12 2 12s3.5 6.5 10 6.5c1.6 0 3-.4 4.3-1"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    cube: '<path d="M12 2.8l8 4.4v9.6l-8 4.4-8-4.4V7.2z"/><path d="M4 7.2l8 4.4 8-4.4M12 11.6v9.6"/>',
    pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    flip: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7"/><path d="M20 4v4.7h-4.7"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3"/><path d="M4 20v-4.7h4.7"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    dots: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  };
  const icon = (k, size = 20) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', String(size)); s.setAttribute('height', String(size)); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = ICON[k]; return s; };

  // Dekor: fließende Lichtlinien oben rechts (wie im Entwurf), rein optisch
  const waves = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'tk-waves'); s.setAttribute('viewBox', '0 0 300 140'); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 6; i++) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', `M0 ${110 - i * 6} C 80 ${120 - i * 10}, 150 ${30 + i * 8}, 300 ${18 + i * 7}`); p.style.setProperty('--d', String(i)); s.append(p); }
    return s; };

  // Überschrift mit „///“
  A.slashTitle = (tag, text) => el(tag, { class: 'tk-title' }, text, el('span', { class: 'tk-slashes', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')));

  // Avatar: Foto oder Initialen, Ring in der Farbe des Mitarbeiters. Groß: mit umlaufendem Lichtring.
  A.empAvatar = (e, cls = '') => {
    const av = tint(el('span', { class: 'tk-av ' + cls, 'aria-hidden': 'true' },
      e.photo ? el('img', { src: '/api/files/' + e.photo, alt: '', loading: 'lazy' }) : A.initials(e.name)), e.color);
    return cls.includes('lg') ? tint(el('span', { class: 'tk-avwrap', 'aria-hidden': 'true' }, av), e.color) : av;
  };

  const empStars = (r) => (r && r.count
    ? el('span', { class: 'tk-rating' }, A.stars(r.avg), el('b', {}, comma(Number(r.avg).toFixed(1))), el('span', { class: 'muted' }, `(${r.count})`))
    : el('span', { class: 'tk-rating small muted' }, 'Noch keine Bewertung'));

  // Zahl hochzählen
  const countUp = (node, n) => {
    if (reduced() || !n) { node.textContent = String(n); return node; }
    node.textContent = '0';
    const t0 = performance.now(), dur = 700;
    const step = (t) => { const p = Math.min(1, (t - t0) / dur); node.textContent = String(Math.round(n * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
    return node;
  };

  // 3D: Karte neigt sich zur Maus. Aus, wenn 3D ausgeschaltet oder „Bewegung reduzieren“.
  A.tilt = (node) => {
    node.classList.add('tilt');
    const move = (ev) => {
      if (!fxOn() || reduced() || ev.pointerType === 'touch') return;
      const r = node.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) - 0.5;
      const y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) - 0.5;
      node.style.transform = `perspective(900px) rotateY(${(x * 12).toFixed(2)}deg) rotateX(${(-y * 12).toFixed(2)}deg)`;
      node.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`);
      node.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`);
      node.classList.add('tilting');
    };
    const reset = () => { node.style.transform = ''; node.classList.remove('tilting'); };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerleave', reset);
    node.addEventListener('pointercancel', reset);
    return node;
  };

  // Karten nacheinander einblenden
  const stagger = (nodes) => { nodes.forEach((n, i) => n.style.setProperty('--i', String(i))); return nodes; };

  // Öffentliche Teamkarte (Profil „Unser Team“, Kundenansicht, Vorschau)
  A.teamCard = (m) => A.tilt(tint(el('article', { class: 'tk-card tk-public tk-in' },
    el('span', { class: 'tk-glow', 'aria-hidden': 'true' }), el('span', { class: 'tk-dots', 'aria-hidden': 'true' }), waves(),
    A.empAvatar(m, 'lg'),
    el('h3', { class: 'tk-name' }, m.name),
    m.role_title ? el('p', { class: 'tk-role' }, m.role_title) : null,
    empStars(m.rating)), m.color));

  // 3D-Schalter (nur im Team-Bereich)
  const fxToggle = () => {
    const b = el('button', { class: 'tk-fx', type: 'button', 'aria-pressed': String(fxOn()), title: '3D-Effekte an/aus' }, icon('cube', 18), '3D');
    b.addEventListener('click', () => { const on = window.MHLfx ? window.MHLfx.toggle() : true; b.setAttribute('aria-pressed', String(on)); A.toast(on ? '3D-Effekte an' : '3D-Effekte aus'); });
    return b;
  };

  // ---------- Dialog: Mitarbeiter anlegen / bearbeiten (mit Foto) ----------
  const empDialog = (e) => {
    const name = A.input('emp_name', e ? e.name : '', { maxlength: 80, placeholder: 'z. B. Kevin Schmidt', autocomplete: 'off' });
    const role = A.input('emp_role', e ? e.role_title : '', { maxlength: 60, placeholder: 'z. B. Aufbereiter, Lackierer, Azubi' });
    const phone = A.input('emp_phone', e ? e.phone : '', { type: 'tel', maxlength: 40, placeholder: '+49 …' });
    const showBox = A.checkbox('emp_show', 'Im Profil zeigen', e ? !!e.show_in_profile : false);
    const show = showBox.querySelector('input');
    const m = el('div');

    let picked = null, removePhoto = false, previewUrl = null;
    const file = el('input', { type: 'file', accept: 'image/jpeg,image/png', class: 'sr', id: 'emp_photo' });
    const av = el('label', { class: 'tk-av lg tk-pick', for: 'emp_photo', title: 'Foto auswählen' });
    const removeBtn = el('button', { class: 'link small', type: 'button' }, 'Foto entfernen');
    const pickTxt = el('label', { class: 'link', for: 'emp_photo' });
    const paintAv = () => {
      const src = previewUrl || (!removePhoto && e && e.photo ? '/api/files/' + e.photo : null);
      av.replaceChildren(src ? el('img', { src, alt: 'Foto des Mitarbeiters' }) : el('span', { class: 'tk-plus', 'aria-hidden': 'true' }, '+'));
      av.classList.toggle('has', !!src);
      pickTxt.textContent = src ? 'Foto ändern' : 'Foto hinzufügen';
      removeBtn.hidden = !src;
    };
    file.addEventListener('change', () => {
      const f = file.files[0]; if (!f) return;
      if (!/^image\/(jpeg|png)$/.test(f.type)) { m.replaceChildren(A.alert('err', 'Bitte ein Foto im Format JPG oder PNG wählen.')); file.value = ''; return; }
      if (f.size > 8 * 1024 * 1024) { m.replaceChildren(A.alert('err', 'Das Foto ist größer als 8 MB.')); file.value = ''; return; }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      picked = f; removePhoto = false; previewUrl = URL.createObjectURL(f); m.replaceChildren(); paintAv();
      av.classList.remove('pop'); void av.offsetWidth; av.classList.add('pop');
    });
    removeBtn.addEventListener('click', () => { picked = null; file.value = ''; if (previewUrl) URL.revokeObjectURL(previewUrl); previewUrl = null; removePhoto = true; paintAv(); });
    paintAv();

    const saveBtn = el('button', { class: 'btn tk-primary', type: 'button' }, e ? 'Speichern' : 'Hinzufügen');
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
        el('p', { class: 'small muted' }, 'Nur Vorname, Rolle, Foto und Sterne mit Anzahl. Kunden können ihn sich dann auch als Wunsch-Mitarbeiter aussuchen. Nur mit Einverständnis des Mitarbeiters.')),
      m,
      el('div', { class: 'row tk-dlg-actions' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Abbrechen'), saveBtn)]);
    d.classList.add('tk-dialog');
    d.addEventListener('close', () => { if (previewUrl) URL.revokeObjectURL(previewUrl); });
    [name, role, phone].forEach((i) => i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); save(); } }));
    setTimeout(() => name.focus(), 50);
  };

  // Vorschau: so sieht der Kunde die Teamkarte
  const previewDialog = (e) => {
    const d = A.dialog('So sehen Kunden ' + firstName(e.name), [
      el('div', { class: 'tk-preview' }, A.teamCard({ name: firstName(e.name), role_title: e.role_title, color: e.color, photo: e.photo, rating: e.rating })),
      e.show_in_profile ? el('p', { class: 'small muted' }, 'Diese Karte steht auf deiner Profilseite unter „Unser Team“.')
        : el('p', { class: 'small muted' }, 'Gerade nicht im Profil. Schalte „Im Profil“ ein, damit Kunden die Karte sehen.'),
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Schließen'))]);
    d.classList.add('tk-dialog');
  };

  // ---------- Zuteilen ----------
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
  // „Zuteilen“ bei einem Auto: an jemand anderen geben oder Zuteilung lösen
  const reassignDialog = (o, emps, current) => {
    const d = A.dialog(`${o.vehicle || 'Auto'} zuteilen`, [
      el('p', { class: 'small muted' }, `${A.serviceText(o)} · ${fmtWhen(o)}`),
      el('div', { class: 'tk-pick-list' },
        emps.map((e) => el('button', { class: 'tk-pick-item' + (e.id === current ? ' on' : ''), type: 'button', onclick: () => { d.close(); if (e.id !== current) assign(o.id, e.id); } },
          A.empAvatar(e, 'sm'), el('span', {}, el('b', {}, e.name), el('span', { class: 'small muted' }, e.role_title || 'Mitarbeiter')), e.id === current ? el('span', { class: 'chip green' }, 'aktuell') : null))),
      el('div', { class: 'row' },
        current ? el('button', { class: 'btn ghost', type: 'button', onclick: () => { d.close(); assign(o.id, null); } }, 'Zuteilung lösen') : null,
        el('a', { class: 'btn ghost', href: '#/auftrag/' + o.id, onclick: () => d.close() }, 'Auftrag öffnen'),
        el('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Abbrechen'))]);
    d.classList.add('tk-dialog');
  };
  // „+ Auto zuteilen“: freie Autos diesem Mitarbeiter geben
  const addCarDialog = (e, unassigned) => {
    const d = A.dialog(`Auto für ${firstName(e.name)}`, [
      unassigned.length
        ? el('div', { class: 'tk-pick-list' }, unassigned.map((o) => el('button', { class: 'tk-pick-item', type: 'button', onclick: () => { d.close(); assign(o.id, e.id); } },
          el('span', { class: 'tk-car-ic', 'aria-hidden': 'true' }, icon('car')), el('span', {}, el('b', {}, o.vehicle || 'Fahrzeug'), el('span', { class: 'small muted' }, `${A.serviceText(o)} · ${fmtWhen(o)}`)))))
        : el('p', { class: 'muted' }, 'Gerade gibt es keine freien Autos. Alle laufenden Aufträge sind schon zugeteilt.'),
      el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Schließen'))]);
    d.classList.add('tk-dialog');
  };

  const toggleProfile = async (e) => {
    if (!e.show_in_profile && !confirm(`${e.name} im öffentlichen Profil zeigen? Kunden sehen dann Vorname, Rolle, Foto und Sterne. Bitte nur mit Einverständnis des Mitarbeiters.`)) return;
    try { await A.api('PUT', '/api/my/employees/' + e.id, { show_in_profile: !e.show_in_profile }); A.toast(e.show_in_profile ? 'Im Profil ausgeblendet' : 'Im Profil sichtbar'); A.render(); } catch (er) { A.toast(er.message); }
  };
  const removeEmp = async (e) => {
    if (!confirm(`${e.name} entfernen? Laufende Aufträge werden wieder frei.`)) return;
    try { const r = await A.api('DELETE', '/api/my/employees/' + e.id); A.toast(r.archived ? 'Entfernt (Bewertungen bleiben erhalten)' : 'Entfernt'); A.render(); } catch (er) { A.toast(er.message); }
  };

  // ⋯-Menü auf der Karte
  const dotsMenu = (items) => {
    const wrap = el('div', { class: 'tk-menu' });
    const list = el('div', { class: 'tk-menu-list', role: 'menu', hidden: true });
    const btn = el('button', { class: 'tk-iconbtn', type: 'button', 'aria-label': 'Mehr', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('dots'));
    const outside = (ev) => { if (!wrap.contains(ev.target)) close(); };
    const close = () => { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); };
    btn.addEventListener('click', () => {
      if (!list.hidden) { close(); return; }
      list.hidden = false; btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', outside, true);
      const first = list.querySelector('button'); if (first) first.focus();
    });
    list.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { close(); btn.focus(); } });
    items.forEach(([ic, label, fn, cls]) => list.append(el('button', { type: 'button', role: 'menuitem', class: cls || '', onclick: () => { close(); fn(); } }, icon(ic, 18), label)));
    wrap.append(btn, list);
    return wrap;
  };

  // ---------- Teamkarte im Dienstleisterbereich: vorne Karte, hinten Details ----------
  const flipCard = (e, active, unassigned) => {
    const box = el('div', { class: 'tk-flip tk-in' });
    const inner = el('div', { class: 'tk-inner' });
    let front, backFace;
    const setSide = (back) => {
      box.classList.toggle('flipped', back);
      front.inert = back; backFace.inert = !back;
      front.setAttribute('aria-hidden', String(back)); backFace.setAttribute('aria-hidden', String(!back));
      setTimeout(() => { const f = back ? backFace.querySelector('.tk-iconbtn') : front.querySelector('.tk-details'); if (f) f.focus({ preventScroll: true }); }, fxOn() && !reduced() ? 420 : 0);
    };

    front = tint(el('article', { class: 'tk-card tk-face tk-front', 'aria-label': 'Teamkarte ' + e.name },
      el('span', { class: 'tk-glow', 'aria-hidden': 'true' }), el('span', { class: 'tk-dots', 'aria-hidden': 'true' }), waves(),
      el('div', { class: 'tk-top' },
        el('button', { class: 'tk-badge' + (e.show_in_profile ? ' on' : ''), type: 'button', 'aria-pressed': String(!!e.show_in_profile),
          title: e.show_in_profile ? 'Kunden sehen diesen Mitarbeiter in deinem Profil. Tippen zum Ausblenden.' : 'Nicht im Profil sichtbar. Tippen zum Einblenden.',
          onclick: () => toggleProfile(e) }, icon(e.show_in_profile ? 'eye' : 'eyeOff', 16), e.show_in_profile ? 'Im Profil' : 'Nicht im Profil'),
        dotsMenu([['pen', 'Bearbeiten', () => empDialog(e)], ['eye', 'Kundenansicht', () => previewDialog(e)], ['trash', 'Entfernen', () => removeEmp(e), 'danger']])),
      A.empAvatar(e, 'lg'),
      el('h3', { class: 'tk-name' }, e.name),
      el('p', { class: 'tk-role' }, e.role_title || 'Mitarbeiter'),
      empStars(e.rating),
      el('div', { class: 'tk-stats' },
        el('span', {}, icon('car', 18), el('b', {}, String(e.orders.length)), ' aktuell'),
        el('span', {}, icon('check', 18), el('b', {}, String(e.done)), ' erledigt')),
      el('div', { class: 'tk-actions' },
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => empDialog(e) }, icon('pen', 18), 'Bearbeiten'),
        el('button', { class: 'btn soft sm tk-details', type: 'button', onclick: () => setSide(true) }, icon('flip', 18), 'Details'))), e.color);

    backFace = tint(el('article', { class: 'tk-card tk-face tk-back', 'aria-label': 'Details ' + e.name },
      el('span', { class: 'tk-glow', 'aria-hidden': 'true' }),
      el('div', { class: 'tk-back-head' }, A.empAvatar(e, 'md'),
        el('div', { class: 'tk-back-name' }, el('b', {}, e.name), el('span', { class: 'small muted' }, e.role_title || 'Mitarbeiter')),
        el('button', { class: 'tk-iconbtn', type: 'button', 'aria-label': 'Zurück zur Teamkarte', onclick: () => setSide(false) }, icon('x'))),
      e.phone ? el('a', { class: 'tk-phone', href: 'tel:' + e.phone.replace(/[^+\d]/g, '') }, icon('phone', 18), e.phone)
        : el('button', { class: 'tk-phone link', type: 'button', onclick: () => empDialog(e) }, icon('phone', 18), 'Keine Nummer hinterlegt'),
      el('div', { class: 'tk-cars' }, el('h4', {}, `Aktuelle Autos (${e.orders.length})`),
        e.orders.length ? el('ul', { class: 'tk-car-list' }, e.orders.map((o) => el('li', {},
          el('a', { href: '#/auftrag/' + o.id, class: 'tk-car-main' }, el('b', {}, o.vehicle || 'Fahrzeug'), el('span', { class: 'small muted' }, STATUS[o.status] || o.status)),
          el('button', { class: 'link tk-assign', type: 'button', onclick: () => reassignDialog(o, active, e.id) }, 'Zuteilen'))))
          : el('p', { class: 'small muted' }, 'Gerade kein Auto zugeteilt.')),
      el('div', { class: 'tk-back-actions' },
        el('button', { class: 'btn soft sm', type: 'button', onclick: () => addCarDialog(e, unassigned) }, icon('plus', 18), 'Auto zuteilen'),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => setSide(false) }, icon('flip', 18), 'Zur Teamkarte'))), e.color);

    inner.append(front, backFace);
    box.append(inner);
    backFace.inert = true; backFace.setAttribute('aria-hidden', 'true');
    return A.tilt(box);
  };

  // ---------- Tab „Bewertung“: Einzelbewertungen je Mitarbeiter ----------
  const ratingsTab = (all, active, reviews) => {
    let sel = 'alle';
    const list = el('div', { class: 'stack' });
    const paint = () => {
      const rows = reviews.filter((r) => sel === 'alle' || r.employee_id === Number(sel));
      list.replaceChildren(rows.length ? el('ul', { class: 'tk-reviews' }, stagger(rows.map((r) => {
        const e = all.find((x) => x.id === r.employee_id) || { name: 'Ehemaliger Mitarbeiter' };
        return el('li', { class: 'tk-review tk-in' },
          A.empAvatar(e, 'md'),
          el('div', { class: 'stack tight' },
            el('div', { class: 'row between' }, el('b', {}, e.name), el('span', { class: 'small muted' }, A.date(r.created_at))),
            el('span', { class: 'tk-rating' }, A.stars(r.employee_stars), el('b', {}, `${r.employee_stars} / 5`)),
            el('a', { class: 'small', href: '#/auftrag/' + r.order_id }, `${r.vehicle} · ${A.serviceText(r)}`),
            r.strengths.length ? el('div', { class: 'chips' }, r.strengths.map((k) => el('span', { class: 'chip blue' }, A.meta.strengths[k] || k))) : null,
            r.comment ? el('p', { class: 'small tk-quote' }, '„', r.comment, '“') : null));
      }))) : el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Noch keine Mitarbeiter-Bewertungen. Kunden bewerten den Mitarbeiter, der ihrem Auto zugeteilt war, sobald der Auftrag von beiden Seiten bestätigt ist.')));
    };
    const pills = el('div', { class: 'tk-pills', role: 'group', 'aria-label': 'Nach Mitarbeiter filtern' });
    [['alle', 'Alle', reviews.length], ...active.map((e) => [String(e.id), firstName(e.name), e.rating.count])].forEach(([k, label, n]) => {
      const b = el('button', { type: 'button', class: k === sel ? 'on' : '', 'aria-pressed': String(k === sel) }, label, el('span', { class: 'cnt' }, String(n)));
      b.addEventListener('click', () => { sel = k; pills.querySelectorAll('button').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); paint(); });
      pills.append(b);
    });
    // Rangliste: wer kommt bei Kunden am besten an (nur mit Bewertungen, nach Schnitt und Anzahl)
    const ranked = active.filter((e) => e.rating.count).sort((a, b) => b.rating.avg - a.rating.avg || b.rating.count - a.rating.count);
    paint();
    return el('div', { class: 'stack' },
      ranked.length ? el('section', { class: 'card stack' }, el('h2', {}, 'Bei Kunden am beliebtesten'),
        el('ol', { class: 'tk-rank' }, stagger(ranked.map((e, i) => el('li', { class: 'tk-in' }, el('span', { class: 'tk-rank-no' }, String(i + 1)), A.empAvatar(e, 'sm'),
          el('b', {}, e.name), empStars(e.rating)))))) : null,
      pills, list);
  };

  // ---------- Seite „Mein Team“ ----------
  A.route('/mitarbeiter', async () => {
    if (!A.me || A.me.role !== 'betrieb') { A.go('#/'); return el('div'); }
    const params = new URLSearchParams(location.hash.split('?')[1] || '');
    const tab = ['mitarbeiter', 'kunden', 'bewertung'].includes(params.get('tab')) ? params.get('tab') : 'mitarbeiter';
    const [{ employees, unassigned }, rv] = await Promise.all([A.get('/api/my/employees'), tab === 'bewertung' ? A.get('/api/my/employee-reviews') : Promise.resolve(null)]);
    const active = employees.filter((e) => e.active), former = employees.filter((e) => !e.active);
    const busy = active.reduce((n, e) => n + e.orders.length, 0);

    // Tabs mit gleitendem Strich
    const TABS = [['mitarbeiter', 'Mitarbeiter', 'team'], ['kunden', 'Kundenansicht', 'eye'], ['bewertung', 'Bewertung', 'star']];
    const bar = el('span', { class: 'tk-tabbar', 'aria-hidden': 'true' });
    const tabs = el('nav', { class: 'tk-tabs', 'aria-label': 'Team-Bereich' },
      TABS.map(([k, label, ic]) => el('a', { href: '#/mitarbeiter' + (k === 'mitarbeiter' ? '' : '?tab=' + k), class: k === tab ? 'on' : '', 'aria-current': k === tab ? 'page' : null }, icon(ic, 18), label)), bar);
    const placeBar = () => { const on = tabs.querySelector('a.on'); if (!on || !tabs.isConnected) return; bar.style.setProperty('--x', on.offsetLeft + 'px'); bar.style.setProperty('--w', on.offsetWidth + 'px'); };
    // Der Strich gleitet vom zuletzt gewählten Tab zum neuen
    const last = A._tkTab;
    A._tkTab = tab;
    requestAnimationFrame(() => {
      const from = last && tabs.querySelector(`a[href$="${last === 'mitarbeiter' ? '#/mitarbeiter' : 'tab=' + last}"]`);
      if (from && last !== tab) { bar.style.setProperty('--x', from.offsetLeft + 'px'); bar.style.setProperty('--w', from.offsetWidth + 'px'); }
      else placeBar();
      requestAnimationFrame(() => { bar.classList.add('ready'); placeBar(); });
    });
    window.addEventListener('resize', placeBar, { passive: true });

    const head = el('div', { class: 'tk-head' }, tabs, fxToggle());
    const stat = (ic, n, label, cls = '') => el('div', { class: 'tk-stat ' + cls }, icon(ic), countUp(el('b'), n), el('span', { class: 'small muted' }, label));
    let body;

    if (tab === 'kunden') {
      const shown = active.filter((e) => e.show_in_profile);
      const hidden = active.filter((e) => !e.show_in_profile);
      body = el('div', { class: 'stack' },
        el('div', { class: 'row between tk-pagehead' }, A.slashTitle('h1', 'Unser Team'), A.company ? el('a', { class: 'btn ghost sm', href: '#/firma/' + A.company.id }, 'Ganzes Profil ansehen') : null),
        el('p', { class: 'muted' }, 'So sehen Kunden dein Team auf deiner Profilseite. Nur Vorname, Rolle, Foto und Sterne.'),
        shown.length ? el('div', { class: 'tk-grid public' }, stagger(shown.map((e) => A.teamCard({ name: firstName(e.name), role_title: e.role_title, color: e.color, photo: e.photo, rating: e.rating }))))
          : el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Noch niemand im Profil. Tippe bei einem Mitarbeiter auf „Nicht im Profil“, um ihn zu zeigen.')),
        hidden.length ? el('p', { class: 'small muted' }, 'Nicht im Profil: ', hidden.map((e) => firstName(e.name)).join(', ')) : null);
    } else if (tab === 'bewertung') {
      body = el('div', { class: 'stack' }, A.slashTitle('h1', 'Bewertungen'),
        el('p', { class: 'muted' }, 'Jede Bewertung, die Kunden für die Arbeit deiner Mitarbeiter abgegeben haben. Ein Abo hat darauf keinen Einfluss.'),
        ratingsTab(employees, active, rv.reviews));
    } else {
      body = el('div', { class: 'stack' },
        el('div', { class: 'row between tk-pagehead' },
          A.slashTitle('h1', 'Mein Team'),
          el('button', { class: 'btn tk-primary sm', type: 'button', onclick: () => empDialog(null) }, icon('plus', 18), 'Mitarbeiter')),
        el('div', { class: 'tk-summary' },
          stat('team', active.length, 'Mitarbeiter'), stat('car', busy, 'Autos zugeteilt'), stat('open', unassigned.length, 'Ohne Mitarbeiter', unassigned.length ? 'warn' : '')),
        unassigned.length && active.length ? el('section', { class: 'card stack tm-open' }, el('h2', {}, 'Noch nicht zugeteilt'),
          el('ul', { class: 'tm-orders' }, unassigned.map((o) => el('li', { class: 'tm-order' },
            el('span', { class: 'tm-car', 'aria-hidden': 'true' }, '🚗'),
            el('a', { href: '#/auftrag/' + o.id, class: 'tm-order-main' }, el('b', {}, o.vehicle || 'Fahrzeug'), el('span', { class: 'small' }, A.serviceText(o)), el('span', { class: 'small muted' }, fmtWhen(o))),
            el('span', { class: 'tm-order-side' }, A.statusChip(o.status), assignSelect(o, active, null)))))) : null,
        active.length ? el('div', { class: 'tk-grid' }, stagger(active.map((e) => flipCard(e, active, unassigned))))
          : el('div', { class: 'card empty stack' }, el('h2', {}, 'Noch keine Mitarbeiter'), el('p', { class: 'muted' }, 'Leg deinen ersten Mitarbeiter an. Danach kannst du ihm Autos zuteilen und Kunden können seine Arbeit bewerten.'),
            el('div', {}, el('button', { class: 'btn tk-primary', type: 'button', onclick: () => empDialog(null) }, '+ Mitarbeiter hinzufügen'))),
        former.length ? el('details', { class: 'card' }, el('summary', {}, `Ehemalige (${former.length})`),
          el('ul', { class: 'tm-former' }, former.map((e) => el('li', { class: 'row between' }, el('span', { class: 'row' }, A.empAvatar(e, 'sm'), el('b', {}, e.name), empStars(e.rating), el('span', { class: 'small muted' }, `${e.done} erledigt`)),
            el('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await A.api('PUT', '/api/my/employees/' + e.id, { active: true }); A.render(); } catch (er) { A.toast(er.message); } } }, 'Wieder aktivieren'))))) : null,
        el('button', { class: 'tm-fab', type: 'button', 'aria-label': 'Mitarbeiter hinzufügen', title: 'Mitarbeiter hinzufügen', onclick: () => empDialog(null) }, '+'));
    }
    return A.page(el('div', { class: 'stack tk-page' }, head, body));
  });

  // Im Auftrag: Betrieb teilt zu, Kunde sieht, wer kommt
  A.employeeBox = (d) => {
    const o = d.order;
    const wishLine = d.wish_employee ? el('p', { class: 'small wish-note' }, '⭐ Wunsch des Kunden: ', el('b', {}, d.wish_employee.name)) : null;
    if (d.role === 'kunde') return d.employee ? tint(el('div', { class: 'card row tm-who tk-in' }, A.empAvatar(d.employee, 'md'),
      el('div', {}, el('span', { class: 'small muted' }, 'Kümmert sich um dein Auto'), el('br'), el('b', {}, d.employee.name), d.employee.role_title ? el('span', { class: 'small muted' }, ' · ' + d.employee.role_title) : null)), d.employee.color) : null;
    if (d.role !== 'betrieb') return d.employee ? el('p', { class: 'small' }, 'Mitarbeiter: ', d.employee.name) : null;
    const editable = ['vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'klaerung'].includes(o.status);
    if (!editable) return d.employee ? el('div', { class: 'card row tm-who' }, A.empAvatar(d.employee, 'md'), el('div', {}, el('span', { class: 'small muted' }, 'Ausgeführt von '), el('b', {}, d.employee.name))) : null;
    return el('div', { class: 'card stack' }, el('h3', {}, 'Mitarbeiter'), wishLine,
      (d.employees || []).length
        ? el('div', { class: 'row' }, d.employee ? A.empAvatar(d.employee, 'sm') : null, assignSelect(o, d.employees, d.employee ? d.employee.id : null), el('a', { class: 'small', href: '#/mitarbeiter' }, 'Team ansehen'))
        : el('p', { class: 'small muted' }, 'Noch keine Mitarbeiter angelegt. ', el('a', { href: '#/mitarbeiter' }, 'Mitarbeiter hinzufügen')));
  };
})();
