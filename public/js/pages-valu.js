'use strict';
// CAR CARE VALU Pflege-Abo auf der MHL-Website. Partner-Links (?ref=CODE) führen hierher;
// der Code wird mit der Anfrage gespeichert und ordnet den Kunden dem Partner zu.
(() => {
  const A = window.App, el = A.el;
  const ico = (path, size = 24) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; }; // eigene Konstanten
  const I = {
    pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    truck: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
  };

  A.route('/valu', async (_, q) => {
    const ref = (q.get('ref') || A.refCode() || '').toUpperCase();
    const refBox = el('div');
    if (ref) A.get('/api/partner/check?code=' + encodeURIComponent(ref)).then((r) => { if (r.valid) refBox.replaceChildren(A.alert('ok', 'Empfohlen von ', el('b', {}, r.name), '.')); }).catch(() => {});
    const msg = el('div');
    const form = el('form', { class: 'card pad-lg stack valu-form', id: 'valuForm', novalidate: true },
      el('h2', {}, 'Unverbindlich anfragen'),
      el('p', { class: 'muted' }, 'Wir melden uns, stimmen Termin und Rhythmus ab und sagen dir den Preis. Erst dann entscheidest du.'),
      refBox,
      A.radios('abo_type', { komfort: 'Komfort Abo', innen_aussen: 'Innen + Außen Abo', unsicher: 'Bitte beraten' }, 'komfort', 'Welches Abo?', { komfort: 'Regelmäßige Innenreinigung', innen_aussen: 'Innenreinigung plus Außenwäsche', unsicher: 'Wir finden das Passende' }),
      A.radios('rhythm', { monatlich: 'Monatlich', zweiwoechentlich: 'Alle 2 Wochen', woechentlich: 'Wöchentlich' }, 'monatlich', 'Wie oft?'),
      el('div', { class: 'form-grid' },
        A.field('Name', A.input('name', '', { autocomplete: 'name', required: true })),
        A.field('Firma (optional)', A.input('company', '', { autocomplete: 'organization' }), 'Für Firmen mit mehreren Fahrzeugen'),
        A.field('E-Mail', A.input('email', '', { type: 'email', autocomplete: 'email', required: true })),
        A.field('Telefon', A.input('phone', '', { type: 'tel', autocomplete: 'tel', required: true })),
        A.field('PLZ', A.input('plz', '', { inputmode: 'numeric', maxlength: 5, autocomplete: 'postal-code', required: true })),
        A.field('Ort', A.input('city', '', { autocomplete: 'address-level2', required: true })),
        A.field('Anzahl Fahrzeuge', A.input('vehicles', '1', { type: 'number', min: 1, max: 500, inputmode: 'numeric' })),
        A.field('Partner-Code (falls vorhanden)', A.input('ref', ref, { placeholder: 'z. B. MHLAB12C', autocapitalize: 'characters' }))),
      A.field('Nachricht (optional)', el('textarea', { name: 'message', maxlength: 1000 }), 'Fahrzeug, Wunschtag, Besonderheiten wie Tierhaare'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'consent' }), el('span', {}, 'Ich bin einverstanden, dass meine Angaben zur Bearbeitung der Anfrage an CAR CARE VALU gehen. Hat mich ein Partner empfohlen, sieht er nur meinen Namen bzw. meine Firma und den Stand der Anfrage. ', el('a', { href: '#/rechtliches/datenschutz', target: '_blank' }, 'Datenschutz'))),
      msg, el('button', { class: 'btn valu-go', type: 'submit' }, 'Abo unverbindlich anfragen'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = A.formData(form);
      const need = [['name', 'Bitte deinen Namen angeben'], ['email', 'Bitte deine E-Mail angeben'], ['phone', 'Bitte deine Telefonnummer angeben'], ['plz', 'Bitte die PLZ angeben'], ['city', 'Bitte den Ort angeben']].find(([k]) => !f[k]);
      if (need) { msg.replaceChildren(A.alert('err', need[1])); return; }
      if (!f.consent) { msg.replaceChildren(A.alert('err', 'Bitte stimme der Weitergabe deiner Angaben zu.')); return; }
      try {
        const r = await A.post('/api/valu/anfrage', f);
        form.replaceChildren(el('div', { class: 'valu-done stack' }, el('span', { class: 'valu-done-ico' }, ico(I.check, 40)),
          el('h2', {}, 'Danke, deine Anfrage ist da!'),
          el('p', {}, 'CAR CARE VALU meldet sich in Kürze bei dir, um Termin, Rhythmus und Preis abzustimmen.'),
          r.partner ? el('p', { class: 'small muted' }, 'Deine Empfehlung wurde deinem Partner zugeordnet.') : null));
        form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });

    const card = (icon, title, text) => el('div', { class: 'valu-usp' }, el('span', { class: 'valu-usp-ico' }, ico(icon)), el('b', {}, title), el('span', {}, text));
    return el('div', { class: 'valu' },
      el('section', { class: 'valu-top' }, el('div', { class: 'valu-glow', 'aria-hidden': 'true' }),
        el('div', { class: 'wrap valu-top-grid' },
          el('div', {},
            el('p', { class: 'valu-brand' }, el('b', {}, 'CAR CARE VALU'), el('span', {}, 'Partner von MHL Agentur')),
            el('h1', {}, el('span', {}, 'Dein Auto. Einfach'), el('span', { class: 'valu-hl' }, 'immer sauber.')),
            el('p', { class: 'valu-lead' }, 'Das Pflege-Abo für den Alltag: Wir kommen im festen Rhythmus zu dir und halten dein Fahrzeug innen – oder innen und außen – sauber. Kein Termin-Stress, keine teure Grundaufbereitung.'),
            el('div', { class: 'row' }, el('a', { class: 'btn valu-go', href: '#valuForm', onclick: (e) => { e.preventDefault(); document.getElementById('valuForm').scrollIntoView({ behavior: 'smooth' }); } }, 'Jetzt unverbindlich anfragen'),
              el('a', { class: 'btn valu-ghost', href: 'https://carcarevalu.de', target: '_blank', rel: 'noopener noreferrer' }, 'carcarevalu.de ↗'))),
          el('div', { class: 'valu-cards' },
            el('article', { class: 'valu-abo d0' }, el('span', { class: 'valu-abo-tag' }, 'Innen'), el('h3', {}, 'Komfort Abo'), el('p', {}, 'Regelmäßige Innenreinigung deines Fahrzeugs im festen Rhythmus.'), el('b', {}, 'Preis auf Anfrage')),
            el('article', { class: 'valu-abo d1' }, el('span', { class: 'valu-abo-tag' }, 'Innen + außen'), el('h3', {}, 'Innen + Außen Abo'), el('p', {}, 'Innenreinigung plus Außenwäsche – nur im Abo erhältlich.'), el('b', {}, 'Preis auf Anfrage'))))),
      el('section', { class: 'wrap valu-body stack' },
        el('div', { class: 'valu-usps' },
          card(I.pin, 'Mobil zu dir', 'Zu Hause, auf der Arbeit oder auf dem Firmenhof – in Limeshain und der Wetterau.'),
          card(I.cal, 'Fester Rhythmus', 'Monatlich, alle 2 Wochen oder wöchentlich. Du musst an nichts denken.'),
          card(I.spark, 'Alltagspflege', 'Regelmäßig statt selten und teuer: dein Auto bleibt dauerhaft in gutem Zustand.'),
          card(I.truck, 'Auch für Firmen', 'Flotten, Leasing- und Dienstwagen – auf Wunsch mit festen Tagen.')),
        form));
  });
})();
