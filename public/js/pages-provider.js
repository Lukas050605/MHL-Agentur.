'use strict';
(() => {
  const A = window.App, el = A.el;

  const jobCard = (j, onBookmark) => el('article', { class: 'card stack' },
    el('div', { class: 'chips' }, j.direct ? el('span', { class: 'chip blue' }, 'Direkt an dich') : null, A.locChip(j.location_pref), A.statusChip(j.status), j.service === 'lack' ? el('span', { class: 'chip warn' }, 'Lackschaden') : null, j.photo_count ? el('span', { class: 'chip' }, `${j.photo_count} Foto${j.photo_count === 1 ? '' : 's'}`) : null),
    el('h3', {}, A.serviceText(j)),
    A.requestFacts(j),
    el('p', {}, j.description),
    el('div', { class: 'row' },
      el('a', { class: 'btn primary sm', href: '#/job/' + j.id }, 'Details ansehen'),
      A.me && A.me.role === 'betrieb' ? el('button', { class: 'btn ghost sm', 'aria-pressed': j.bookmarked ? 'true' : 'false', onclick: () => onBookmark(j) }, j.bookmarked ? 'Gemerkt ✓' : 'Merken') : null));

  const toggleBookmark = async (j) => {
    try { await A.api(j.bookmarked ? 'DELETE' : 'POST', `/api/jobs/${j.id}/bookmark`); j.bookmarked = !j.bookmarked; A.render(); if (j.bookmarked) { A.lastSaved = j.id; A.showSaved(); } else A.toast('Nicht mehr gemerkt'); }
    catch (e) { A.toast(e.message); }
  };

  // ---------- Aufträge finden: Kartenstapel zum Swipen (rechts = merken, links = weg) ----------
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function swipeDeck(jobs, deck, refetch) {
    let idx = 0;
    const known = new Set(jobs.map((j) => j.id));
    const history = [];
    const live = el('p', { class: 'sr', 'aria-live': 'polite' });
    const stack = el('div', { class: 'deck', 'aria-label': 'Anfragen zum Durchwischen' });
    const counter = el('p', { class: 'small muted deck-count' });
    const undoBtn = el('button', { type: 'button', class: 'sw-btn undo', 'aria-label': 'Rückgängig', title: 'Rückgängig' }, '↶');
    const nopeBtn = el('button', { type: 'button', class: 'sw-btn nope', 'aria-label': 'Weg: Anfrage überspringen', title: 'Weg (Pfeil links)' }, '✕');
    const infoLink = el('a', { class: 'sw-btn info', 'aria-label': 'Details ansehen', title: 'Details' }, 'i');
    const likeBtn = el('button', { type: 'button', class: 'sw-btn like', 'aria-label': 'Merken: Anfrage interessiert mich', title: 'Merken (Pfeil rechts)' }, '♥');
    const controls = el('div', { class: 'sw-controls' }, undoBtn, nopeBtn, infoLink, likeBtn);

    const card = (j) => el('article', { class: 'scard', 'data-id': String(j.id) },
      el('span', { class: 'stamp like', 'aria-hidden': 'true' }, 'MERKEN'),
      el('span', { class: 'stamp nope', 'aria-hidden': 'true' }, 'WEG'),
      el('div', { class: 'chips' }, j.direct ? el('span', { class: 'chip blue' }, 'Direkt an dich') : null, A.locChip(j.location_pref), j.service === 'lack' ? el('span', { class: 'chip warn' }, 'Lackschaden') : null,
        j.photo_count ? el('span', { class: 'chip' }, `${j.photo_count} Foto${j.photo_count === 1 ? '' : 's'}`) : null,
        j.customer_type === 'flotte' ? el('span', { class: 'chip purple' }, 'Firmenflotte') : null),
      el('h2', {}, A.serviceText(j)),
      el('p', { class: 'sc-budget' }, j.budget_cents != null ? A.eur(j.budget_cents) : 'Kein Budget angegeben', el('span', { class: 'small muted' }, j.budget_cents != null ? ' Budget des Kunden' : '')),
      A.requestFacts(j),
      el('p', { class: 'sc-desc' }, j.description));

    const render = () => {
      const left = jobs.length - idx;
      undoBtn.disabled = !history.length;
      if (left <= 0) {
        stack.replaceChildren(el('div', { class: 'card empty deck-end stack' },
          el('h2', {}, 'Alles durchgeschaut'),
          el('p', { class: 'muted' }, 'Für deine Filter gibt es gerade keine weiteren Anfragen. Neue Anfragen erscheinen hier automatisch, sobald ein Kunde eine einstellt. Zusätzlich meldet sich die Glocke.'),
          deck && (deck.bookmarked || deck.skipped || history.length) ? el('p', { class: 'small muted' }, 'Gemerkte und weggewischte Anfragen kommen nicht noch einmal in den Stapel. Gemerkte findest du unter „Gemerkt“ und in der Liste.') : null,
          el('div', { class: 'row' },
            refetch ? el('button', { class: 'btn ghost', type: 'button', onclick: () => poll(true) }, '↻ Jetzt nach neuen suchen') : null,
            el('a', { class: 'btn primary', href: '#/gemerkt' }, 'Gemerkte ansehen'),
            el('button', { class: 'btn ghost', type: 'button', onclick: async () => { try { const r = await A.api('DELETE', '/api/my/skips'); A.toast(r.restored ? `${r.restored} Anfrage${r.restored === 1 ? '' : 'n'} wieder im Stapel` : 'Keine übersprungenen Anfragen'); A.render(); } catch (e) { A.toast(e.message); } } }, 'Übersprungene wieder anzeigen'))));
        counter.textContent = '';
        nopeBtn.disabled = likeBtn.disabled = true; infoLink.removeAttribute('href'); infoLink.classList.add('off');
        return;
      }
      nopeBtn.disabled = likeBtn.disabled = false; infoLink.classList.remove('off');
      infoLink.href = '#/job/' + jobs[idx].id;
      counter.textContent = `${idx + 1} von ${jobs.length}`;
      const cards = jobs.slice(idx, idx + 3).map(card).reverse(); // oberste Karte zuletzt im DOM
      cards.forEach((c, i) => c.classList.add('pos' + (cards.length - 1 - i)));
      stack.replaceChildren(...cards);
      drag(cards[cards.length - 1]);
    };

    let busy = false;
    const decide = (dir, cardEl) => {
      if (busy || idx >= jobs.length) return;
      busy = true;
      const j = jobs[idx];
      const top = cardEl || stack.querySelector('.scard.pos0');
      const done = () => { busy = false; idx++; render(); };
      history.push({ j, dir });
      A.api('POST', `/api/jobs/${j.id}/${dir === 'right' ? 'bookmark' : 'skip'}`)
        .then(() => { if (dir === 'right') { A.lastSaved = j.id; A.showSaved(); } }, (e) => A.toast(e.message));
      live.textContent = dir === 'right' ? 'Gemerkt' : 'Übersprungen';
      if (!top || reduceMotion()) { done(); return; }
      top.classList.add('fly', dir);
      top.style.transform = `translate(${dir === 'right' ? 140 : -140}vw, -40px) rotate(${dir === 'right' ? 30 : -30}deg)`;
      setTimeout(done, 280);
    };
    const undo = async () => {
      const last = history.pop(); if (!last || busy) return;
      try { await A.api('DELETE', `/api/jobs/${last.j.id}/${last.dir === 'right' ? 'bookmark' : 'skip'}`); } catch (e) { A.toast(e.message); }
      idx = Math.max(0, idx - 1); live.textContent = 'Rückgängig gemacht'; render();
    };

    function drag(c) {
      let sx = 0, sy = 0, dx = 0, dy = 0, on = false;
      const like = c.querySelector('.stamp.like'), nope = c.querySelector('.stamp.nope');
      c.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        on = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; c.classList.add('dragging');
        try { c.setPointerCapture(e.pointerId); } catch { /* egal */ }
      });
      c.addEventListener('pointermove', (e) => {
        if (!on) return;
        dx = e.clientX - sx; dy = e.clientY - sy;
        c.style.transform = `translate(${dx}px, ${dy * 0.25}px) rotate(${dx / 18}deg)`;
        like.style.opacity = String(Math.max(0, Math.min(1, dx / 100)));
        nope.style.opacity = String(Math.max(0, Math.min(1, -dx / 100)));
      });
      const end = () => {
        if (!on) return; on = false; c.classList.remove('dragging');
        if (Math.abs(dx) > 110) { decide(dx > 0 ? 'right' : 'left', c); return; }
        c.style.transform = ''; like.style.opacity = ''; nope.style.opacity = '';
      };
      c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    }

    nopeBtn.addEventListener('click', () => decide('left'));
    likeBtn.addEventListener('click', () => decide('right'));
    undoBtn.addEventListener('click', undo);
    const onKey = (e) => {
      if (e.target.closest && e.target.closest('input, select, textarea')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); decide('left'); }
      if (e.key === 'ArrowRight') { e.preventDefault(); decide('right'); }
    };
    // Neue Anfragen nachladen, ohne den Stapel neu zu starten: sie kommen direkt als nächste Karte
    const poll = async (manual) => {
      if (!refetch || busy) return;
      try {
        const r = await refetch();
        const fresh = r.jobs.filter((j) => !known.has(j.id));
        fresh.forEach((j) => known.add(j.id));
        if (fresh.length) {
          const wasEmpty = idx >= jobs.length;
          // ist gerade eine Karte offen, bleibt sie oben; die neuen kommen direkt dahinter
          jobs.splice(wasEmpty ? idx : idx + 1, 0, ...fresh);
          A.toast(fresh.length === 1 ? '🆕 1 neue Anfrage im Stapel' : `🆕 ${fresh.length} neue Anfragen im Stapel`);
          if (wasEmpty) render(); else counter.textContent = `${idx + 1} von ${jobs.length}`;
        } else if (manual) A.toast('Gerade keine neuen Anfragen');
      } catch (e) { if (manual) A.toast(e.message); }
    };
    const timer = setInterval(() => { if (document.visibilityState === 'visible') poll(false); }, 20000);
    document.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', () => { document.removeEventListener('keydown', onKey); clearInterval(timer); }, { once: true });
    render();
    return el('div', { class: 'swipe stack' }, counter, stack, controls, live,
      el('p', { class: 'small muted sw-hint' }, 'Nach rechts wischen = merken, nach links = weg. Am Computer gehen auch die Pfeiltasten.'),
      deck && (deck.skipped || deck.bookmarked) ? el('p', { class: 'small muted sw-hint' }, `${deck.bookmarked} gemerkt · ${deck.skipped} übersprungen`) : null);
  }

  // ---------- Aufträge finden ----------
  A.route('/auftraege', async (_, q) => {
    const m = A.meta;
    const f = Object.fromEntries(q.entries());
    const form = el('form', { class: 'stack', 'aria-label': 'Filter' },
      A.field('Ort / Postleitzahl', A.input('plz', f.plz, { inputmode: 'numeric', maxlength: 5, placeholder: 'z. B. 61130' })),
      A.field('Umkreis', A.select('radius', { 10: '10 km', 25: '25 km', 50: '50 km', 100: '100 km' }, f.radius, { placeholder: 'Beliebig', disabled: !m.geoAvailable }), m.geoAvailable ? null : 'Erst verfügbar, wenn PLZ-Geodaten importiert sind.'),
      A.field('Ausführungsort', A.select('loc', { mobil: 'Mobile Aufträge', betrieb: 'Halle / Werkstatt' }, f.loc, { placeholder: 'Alle' })),
      A.checkbox('lack', 'Nur Lackschäden', f.lack === '1'),
      A.field('Leistungsart', A.select('service', A.serviceOptions(), f.service, { placeholder: 'Alle Leistungen' })),
      el('div', { class: 'form-grid' }, A.field('Budget ab €', A.input('budget_min', f.budget_min, { inputmode: 'decimal' })), A.field('bis €', A.input('budget_max', f.budget_max, { inputmode: 'decimal' }))),
      A.field('Kunde', A.select('customer_type', { privat: 'Privatkunde', flotte: 'Firmenflotte' }, f.customer_type, { placeholder: 'Alle' })),
      A.field('Rhythmus', A.select('recurrence', { einmalig: 'Einmalig', regelmaessig: 'Regelmäßig' }, f.recurrence, { placeholder: 'Alle' })),
      A.me && A.me.role === 'betrieb' ? A.checkbox('matching', 'Nur zu meinem Profil passende', f.matching === '1') : null,
      el('button', { class: 'btn primary', type: 'submit' }, 'Filtern'),
      el('a', { href: '#/auftraege', class: 'small' }, 'Filter zurücksetzen'));
    const sort = A.select('sort', { new: 'Neueste zuerst', distance: 'Entfernung', budget: 'Budget (höchstes zuerst)' }, f.sort || 'new', { placeholder: 'Sortierung', 'aria-label': 'Sortierung' });
    const isProvider = A.me && A.me.role === 'betrieb';
    const swipe = isProvider && f.ansicht !== 'liste';
    const toQuery = () => {
      const d = A.formData(form); d.sort = sort.value; if (f.ansicht) d.ansicht = f.ansicht;
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(d)) { if (v === true) p.set(k, '1'); else if (v && v !== false) p.set(k, v); }
      return p.toString();
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); A.go('#/auftraege?' + toQuery()); });
    sort.addEventListener('change', () => A.go('#/auftraege?' + toQuery()));

    const results = el('section', { class: 'main stack', 'aria-label': 'Ergebnisse', 'aria-live': 'polite' }, A.loading());
    const apiQ = new URLSearchParams(f); if (!apiQ.get('sort')) apiQ.set('sort', 'new'); apiQ.delete('ansicht');
    const viewLink = (ansicht) => { const p = new URLSearchParams(f); if (ansicht) p.set('ansicht', ansicht); else p.delete('ansicht'); return '#/auftraege' + (p.toString() ? '?' + p : ''); };
    const viewSwitch = isProvider ? el('div', { class: 'seg light', role: 'group', 'aria-label': 'Ansicht' },
      el('a', { href: viewLink(''), class: swipe ? 'on' : '', 'aria-current': swipe ? 'true' : null }, 'Swipen'),
      el('a', { href: viewLink('liste'), class: swipe ? '' : 'on', 'aria-current': swipe ? null : 'true' }, 'Als Liste')) : null;

    if (swipe) {
      apiQ.set('stapel', '1');
      const box = el('div', {}, A.loading());
      A.get('/api/jobs?' + apiQ.toString()).then((r) => {
        box.replaceChildren(swipeDeck(r.jobs, r.deck, () => A.get('/api/jobs?' + apiQ.toString())), ...r.notices.map((n) => el('p', { class: 'small muted sw-hint' }, n)));
      }).catch((e) => box.replaceChildren(A.errorBox(e, () => A.render())));
      const active = Object.keys(f).filter((k) => !['ansicht', 'sort'].includes(k)).length;
      return A.page(el('div', { class: 'swipe-page stack' },
        el('div', { class: 'row between' }, el('h1', {}, 'Aufträge finden'), viewSwitch),
        A.company && !A.company.complete ? A.alert('warn', 'Vervollständige dein ', el('a', { href: '#/profil' }, 'Unternehmensprofil'), ', um Angebote abgeben zu können.') : null,
        el('details', { class: 'card sw-filter', open: active ? true : null }, el('summary', {}, 'Filter' + (active ? ` (${active} aktiv)` : '')), form),
        box));
    }
    A.get('/api/jobs?' + apiQ.toString()).then((r) => {
      results.replaceChildren(
        el('p', { class: 'small muted' }, `${r.total} offene Anfrage${r.total === 1 ? '' : 'n'}${r.origin ? ` · Entfernung ab ${r.origin.plz || ''} ${r.origin.city || ''}` : ''}`),
        ...r.notices.map((n) => A.alert('info', n)),
        ...(r.jobs.length ? r.jobs.map((j) => jobCard(j, toggleBookmark))
          : [el('div', { class: 'card empty' }, el('h3', {}, 'Keine passenden Anfragen gefunden'), el('p', { class: 'muted' }, 'Ändere die Filter oder schau später noch einmal vorbei.'), el('a', { class: 'btn ghost', href: '#/auftraege' }, 'Alle Anfragen anzeigen'))]));
    }).catch((e) => results.replaceChildren(A.errorBox(e, () => A.render())));

    return A.page(el('div', { class: 'stack' },
      el('div', { class: 'row between' },
        el('div', {}, el('h1', {}, 'Aufträge finden'), el('p', { class: 'muted' }, 'Ansehen ist kostenlos. Kontaktdaten erhalten Betriebe erst nach einer verbindlichen Beauftragung.')),
        el('div', { class: 'row' }, viewSwitch, el('label', { class: 'f' }, 'Sortierung', sort))),
      !A.me ? A.alert('info', 'Details und Fotos sehen angemeldete Betriebe. ', el('a', { href: '#/konto' }, 'Kostenlos registrieren')) : null,
      A.me && A.me.role === 'betrieb' && A.company && !A.company.complete ? A.alert('warn', 'Vervollständige dein ', el('a', { href: '#/profil' }, 'Unternehmensprofil'), ', um Angebote abgeben zu können.') : null,
      el('div', { class: 'layout' }, el('aside', { class: 'card' }, form), results)));
  });

  A.route('/gemerkt', async () => {
    const { jobs } = await A.get('/api/my/bookmarks');
    const cards = jobs.map((j) => jobCard(j, toggleBookmark));
    // zuletzt gemerkte zuerst, sonst die oberste, für die noch ein Angebot fehlt
    const todo = jobs.findIndex((j) => j.can_offer && j.id === A.lastSaved), nr = todo >= 0 ? todo : jobs.findIndex((j) => j.can_offer);
    if (nr >= 0) A.markNext(cards[nr].querySelector('a.btn.primary'), 'Nächster Schritt: ansehen und Angebot abgeben');
    return A.page(el('div', { class: 'stack' }, el('h1', {}, 'Gemerkte Anfragen'),
      jobs.length ? cards : el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Hier ist nichts offen. Anfragen, für die du schon ein Angebot abgegeben hast, stehen unter „Meine Angebote“.'), el('div', { class: 'row' }, el('a', { class: 'btn primary', href: '#/auftraege' }, 'Aufträge finden'), el('a', { class: 'btn ghost', href: '#/meine-angebote' }, 'Meine Angebote')))));
  });

  // ---------- Termin-Kalender fürs Angebot: Tag antippen oder den Auftrag auf einen Tag ziehen ----------
  const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const deDate = (d) => `${WD[d.getDay()]}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  function terminPicker({ title, locOptions, location, onPick, onType }) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let month = new Date(today.getFullYear(), today.getMonth(), 1);
    let picked = null;
    let busy = { orders: [], entries: [] };
    const grid = el('div', { class: 'tp-grid', role: 'grid', 'aria-label': 'Kalender' });
    const head = el('div', { class: 'tp-month' });
    const dayInfo = el('div', { class: 'stack tight' });
    const from = el('input', { type: 'time', value: '09:00', step: 900, 'aria-label': 'Beginn' });
    const to = el('input', { type: 'time', value: '13:00', step: 900, 'aria-label': 'Ende' });
    const wholeDay = A.checkbox('tp_ganztags', 'Ganztags / Uhrzeit nach Absprache', false);
    const wdIn = wholeDay.querySelector('input');
    const locBox = Object.keys(locOptions).length > 1 ? A.radios('tp_loc', locOptions, location || '', 'Wo?') : el('p', { class: 'small muted' }, el('b', {}, 'Wo: '), Object.values(locOptions)[0]);
    const msg = el('div');
    const job = el('div', { class: 'tp-job', role: 'button', tabindex: '0', 'aria-label': 'Diesen Auftrag auf einen Tag ziehen' }, '⠿ ', el('b', {}, title), el('span', { class: 'small' }, ' auf einen Tag ziehen'));

    const itemsOn = (day) => [
      ...busy.orders.filter((o) => o.status !== 'storniert' && (o.scheduled_start || '').slice(0, 10) === day).map((o) => ({ t: (o.scheduled_start || '').slice(11, 16), label: 'Auftrag: ' + A.serviceText(o) })),
      ...busy.entries.filter((e) => (e.starts_at || '').slice(0, 10) === day).map((e) => ({ t: (e.starts_at || '').slice(11, 16), label: e.title })),
    ].sort((a, b) => a.t.localeCompare(b.t));

    const select = (d) => {
      if (d < today) return;
      picked = d; msg.replaceChildren(); drawGrid(); drawDay();
      setTimeout(() => from.focus({ preventScroll: true }), 0);
    };
    const drawDay = () => {
      if (!picked) { dayInfo.replaceChildren(el('p', { class: 'small muted' }, 'Tipp auf einen Tag oder zieh den Auftrag auf den Wunschtag.')); return; }
      const its = itemsOn(iso(picked));
      dayInfo.replaceChildren(el('h3', {}, deDate(picked)),
        its.length ? el('ul', { class: 'tp-busy' }, its.map((x) => el('li', {}, el('b', {}, x.t || '–'), ' ', x.label))) : el('p', { class: 'small muted' }, 'An diesem Tag ist noch nichts eingetragen.'),
        el('div', { class: 'row tp-times' }, el('label', { class: 'f' }, 'Von', from), el('label', { class: 'f' }, 'Bis', to)),
        el('div', { class: 'radius-quick' }, [['Vormittags', '08:00', '12:00'], ['Nachmittags', '13:00', '17:00'], ['Ganzer Tag', '08:00', '17:00']].map(([l, a, b]) => el('button', { type: 'button', class: 'rq', onclick: () => { from.value = a; to.value = b; wdIn.checked = false; syncTimes(); } }, l))),
        wholeDay);
    };
    const syncTimes = () => { from.disabled = to.disabled = wdIn.checked; };
    wdIn.addEventListener('change', syncTimes);

    const drawGrid = () => {
      head.replaceChildren(
        el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': 'Voriger Monat', disabled: month <= new Date(today.getFullYear(), today.getMonth(), 1), onclick: () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); load(); } }, '‹'),
        el('b', {}, month.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })),
        el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': 'Nächster Monat', onclick: () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); load(); } }, '›'));
      const first = (month.getDay() + 6) % 7; // Montag zuerst
      const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
      const cells = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => el('div', { class: 'tp-wd', 'aria-hidden': 'true' }, w));
      for (let i = 0; i < first; i++) cells.push(el('div', { class: 'tp-empty' }));
      for (let n = 1; n <= days; n++) {
        const d = new Date(month.getFullYear(), month.getMonth(), n);
        const k = iso(d), cnt = itemsOn(k).length, past = d < today;
        const on = picked && iso(picked) === k;
        cells.push(el('button', { type: 'button', class: 'tp-day' + (on ? ' on' : '') + (iso(today) === k ? ' today' : '') + (cnt ? ' busy' : ''), 'data-day': k, disabled: past,
          'aria-label': `${deDate(d)}${cnt ? `, ${cnt} Termin${cnt === 1 ? '' : 'e'}` : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => select(d) },
        el('span', {}, String(n)), cnt ? el('i', { class: 'tp-dot' }, cnt > 1 ? String(cnt) : '') : null));
      }
      grid.replaceChildren(...cells);
    };
    const load = async () => {
      drawGrid();
      const end = new Date(month.getFullYear(), month.getMonth() + 1, 0);
      try { busy = await A.get(`/api/my/calendar?from=${iso(month)}&to=${iso(end)}`); } catch { busy = { orders: [], entries: [] }; }
      drawGrid(); drawDay();
    };

    // Ziehen mit Finger oder Maus (Pointer Events, funktioniert auch am Handy)
    job.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      const ghost = el('div', { class: 'tp-ghost' }, title);
      document.querySelector('dialog[open]').append(ghost);
      let over = null;
      const moveTo = (x, y) => {
        ghost.style.transform = `translate(${x + 8}px, ${y + 8}px)`;
        const t = document.elementFromPoint(x, y);
        const day = t && t.closest ? t.closest('.tp-day:not([disabled])') : null;
        if (over && over !== day) over.classList.remove('drop');
        over = day; if (over) over.classList.add('drop');
      };
      moveTo(e.clientX, e.clientY);
      const mv = (ev) => moveTo(ev.clientX, ev.clientY);
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        ghost.remove();
        if (over) { const [y, m, d] = over.dataset.day.split('-').map(Number); over.classList.remove('drop'); select(new Date(y, m - 1, d)); }
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    job.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); grid.querySelector('.tp-day:not([disabled])')?.focus(); } });

    const ok = el('button', { type: 'button', class: 'btn primary' }, 'Termin übernehmen');
    const d = A.dialog('Termin wählen', [locBox, el('div', { class: 'tp' }, job, head, grid), dayInfo, msg,
      el('div', { class: 'row' }, ok,
        el('button', { type: 'button', class: 'btn ghost', onclick: () => { d.close(); onType(); } }, 'Lieber selbst eintippen'),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Abbrechen'))]);
    d.classList.add('tp-dialog');
    ok.addEventListener('click', () => {
      if (!picked) { msg.replaceChildren(A.alert('err', 'Bitte zuerst einen Tag wählen.')); return; }
      const loc = Object.keys(locOptions).length > 1 ? (d.querySelector('input[name=tp_loc]:checked') || {}).value : Object.keys(locOptions)[0];
      if (!loc) { msg.replaceChildren(A.alert('err', 'Bitte wählen, wo der Auftrag stattfindet.')); return; }
      let text = deDate(picked), minutes = null;
      if (!wdIn.checked) {
        if (!from.value || !to.value || to.value <= from.value) { msg.replaceChildren(A.alert('err', 'Bitte eine gültige Uhrzeit angeben: „Bis“ muss nach „Von“ liegen.')); return; }
        text += `, ${from.value}–${to.value} Uhr`;
        const [h1, m1] = from.value.split(':').map(Number), [h2, m2] = to.value.split(':').map(Number);
        minutes = h2 * 60 + m2 - (h1 * 60 + m1);
      } else text += ', Uhrzeit nach Absprache';
      d.close();
      onPick({ text, location: loc, minutes });
    });
    load();
  }

  // ---------- Anfrage-Detail für Betriebe + Angebot ----------
  A.route('/job/:id', async ({ id }) => {
    if (!A.me) { const e = new Error('Bitte anmelden'); e.status = 401; throw e; }
    if (A.me.role === 'kunde') { A.go('#/anfrage/' + id); return el('div'); }
    const data = await A.get('/api/requests/' + encodeURIComponent(id));
    if (A.me.role === 'admin') return A.page(el('div', { class: 'stack' }, el('h1', {}, 'Anfrage #' + id), A.requestFacts(data.request), A.requestDetails(data.request)));
    const r = data.request;
    const openOffer = data.my_offers.find((o) => o.status === 'offen');
    const places = data.places || [], shown = places.length ? places : [r.location_pref === 'beides' ? 'mobil' : r.location_pref];
    const locOptions = Object.fromEntries(shown.map((x) => [x, x === 'mobil' ? 'Mobil beim Kunden' : 'Beim Betrieb (Halle/Werkstatt)']));

    // Halle oder mobil fehlt im Profil: hier mit einem Klick ergänzen
    const placeBox = () => {
      const want = r.location_pref === 'betrieb' ? 'betrieb' : 'mobil', m = el('div');
      return el('div', { class: 'stack' },
        A.alert('info', want === 'betrieb' ? 'Der Kunde möchte sein Auto in eine Halle oder Werkstatt bringen. In deinem Profil steht bisher nur „mobil“.' : 'Der Kunde möchte, dass du zu ihm kommst. In deinem Profil steht bisher nur „Halle/Werkstatt“.'),
        el('p', { class: 'ns-q' }, want === 'betrieb' ? 'Hast du eine Halle oder Werkstatt?' : 'Fährst du auch zum Kunden?'), m,
        el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: async () => { try { await A.post('/api/my/company/arbeitsort', { place: want }); await A.loadMe(); A.toast('Im Profil ergänzt'); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, want === 'betrieb' ? 'Ja, ich habe eine Halle' : 'Ja, ich komme zum Kunden'),
          el('a', { class: 'btn ghost', href: '#/auftraege' }, 'Nein, andere Anfragen ansehen')));
    };

    const withCommission = !!A.meta.commissionEnabled;
    const preview = el('div', { class: 'calc', 'aria-live': 'polite' },
      el('div', { class: 'calc-budget' }, el('span', {}, 'Budget des Kunden'), el('b', {}, r.budget_cents != null ? A.eur(r.budget_cents) : 'keins angegeben')),
      el('p', { class: 'small muted' }, withCommission ? 'Gib deinen Festpreis ein, dann siehst du, was der Kunde insgesamt zahlt.' : 'Keine Provision: Du zahlst nur dein MHL-Abo und behältst den ganzen Auftragswert.'));
    const msg = el('div');
    const priceInput = A.input('price', '', { inputmode: 'decimal', placeholder: 'z. B. 119,00' });
    const feas = el('div', {}, A.checkbox('feasibility_confirmed', 'Ich habe die Angaben und Fotos geprüft und halte die Reparatur mobil für machbar. (Ohne diese Bestätigung bitte im Betrieb anbieten.)', false));
    const travel = el('div', { class: 'stack' }, A.checkbox('travel_included', 'Anfahrtskosten sind im Festpreis enthalten', true), A.field('Hinweis zur Anfahrt (falls nicht enthalten: Betrag nennen)', A.input('travel_note', '')));
    // Termin: Kalender öffnen (Tag antippen oder Auftrag auf einen Tag ziehen); freies Eintippen bleibt möglich
    const apptInput = A.input('appointment', '', { placeholder: 'Antippen: Kalender öffnen', autocomplete: 'off' });
    const durInput = A.input('duration', '', { placeholder: 'z. B. ca. 4 Stunden' });
    let typing = false;
    const openPicker = () => terminPicker({
      title: A.serviceText(r), locOptions,
      location: (form.querySelector('input[name=location]:checked') || {}).value,
      onPick: ({ text, location, minutes }) => {
        apptInput.value = text; typing = false;
        const radio = form.querySelector(`input[name=location][value="${location}"]`); if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); }
        if (minutes && !durInput.value.trim()) durInput.value = minutes % 60 ? `ca. ${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.` : `ca. ${minutes / 60} Stunde${minutes === 60 ? '' : 'n'}`;
        form.dispatchEvent(new Event('change'));
        A.toast('Termin übernommen');
      },
      onType: () => { typing = true; apptInput.placeholder = 'z. B. KW 49, Di–Do vormittags'; apptInput.focus(); },
    });
    apptInput.addEventListener('click', () => { if (!typing) openPicker(); });
    apptInput.addEventListener('keydown', (e) => { if (!typing && (e.key === 'Enter' || e.key === 'ArrowDown')) { e.preventDefault(); openPicker(); } });
    const apptWrap = el('div', { class: 'tp-field' }, apptInput, el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': 'Kalender öffnen', title: 'Kalender öffnen', onclick: openPicker }, '📅'));
    const form = el('form', { class: 'stack', novalidate: true },
      A.radios('location', locOptions, Object.keys(locOptions).length === 1 ? Object.keys(locOptions)[0] : '', 'Ausführungsort'),
      feas, travel,
      A.field('Leistungsumfang', el('textarea', { name: 'scope', maxlength: 3000 }), 'Was genau ist im Preis enthalten?'),
      el('div', { class: 'form-grid' },
        A.field('Termin oder Zeitfenster', apptWrap, 'Antippen öffnet den Kalender. Du kannst auch frei eintippen.'),
        A.field('Geschätzte Dauer', durInput)),
      A.field('Dein Festpreis in € (inkl. anfallender Steuern)', priceInput, withCommission ? `Den behältst du ganz. Für den Kunden kommen ${A.pct(A.meta.commissionBp)} Vermittlung oben drauf.` : null),
      A.field('Mögliche Zusatzleistungen (optional, ausdrücklich benennen)', el('textarea', { name: 'extras', maxlength: 1000 }), 'z. B. „Ozonbehandlung gegen Geruch: 40 € extra, nur nach Absprache“'),
      el('h3', {}, 'So setzt sich der Preis zusammen'), preview, msg,
      A.meta.securePay && !(A.company && A.company.abo) ? el('p', { class: 'small muted' }, 'Sagst du nach der Anzahlung ab, erscheinst nicht oder meldest dich 48 Stunden nicht und der Kunde storniert, bekommt er alles zurück und du trägst die Vermittlung.') : null,
      el('button', { class: 'btn primary', type: 'submit' }, 'Angebot verbindlich senden'));
    const sync = () => {
      const f = A.formData(form);
      feas.hidden = !(r.service === 'lack' && f.location === 'mobil');
      travel.hidden = f.location !== 'mobil';
    };
    form.addEventListener('change', sync);
    const f$ = (n) => form.querySelector(`[name="${n}"]`), filled = (n) => () => !!f$(n).value.trim();
    const startGuide = () => A.guide(form, [
      [f$('location').closest('fieldset'), 'Ort wählen', () => !!form.querySelector('input[name=location]:checked')],
      [feas, 'Machbarkeit bestätigen', () => f$('feasibility_confirmed').checked],
      [f$('scope').closest('label'), 'Was ist enthalten?', filled('scope')],
      [f$('appointment').closest('label'), 'Termin wählen', filled('appointment')],
      [f$('duration').closest('label'), 'Dauer eintragen', filled('duration')],
      [f$('price').closest('label'), 'Festpreis eintragen', filled('price')],
      [form.querySelector('button[type=submit]'), 'Prüfen und absenden'],
    ]);
    let t;
    priceInput.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        if (!priceInput.value.trim()) return;
        try {
          const { calc: k, vat_mode } = await A.post('/api/offers/preview', { price: priceInput.value });
          // Budget des Kunden zum Vergleich
          const bud = r.budget_cents;
          const diff = bud != null ? k.grossCents - bud : null;
          preview.replaceChildren(...[
            el('div', { class: 'calc-budget' }, el('span', {}, 'Budget des Kunden'), el('b', {}, bud != null ? A.eur(bud) : 'keins angegeben')),
            el('div', {}, el('span', {}, 'Dein Festpreis'), el('b', {}, A.eur(k.fixedCents))),
            ...(k.commissionTotalCents ? [el('div', {}, el('span', {}, `Vermittlung MHL (${A.pct(k.commissionBp)}${k.agencyVatBp ? ' zzgl. USt.' : ''})`), el('b', {}, '+ ' + A.eur(k.commissionTotalCents)))] : []),
            el('div', {}, el('span', {}, 'Gesamtpreis für den Kunden'), el('b', {}, A.eur(k.grossCents))),
            diff != null ? el('div', { class: 'calc-diff ' + (diff > 0 ? 'over' : 'ok') }, el('span', {}, diff > 0 ? 'Über dem Budget' : diff < 0 ? 'Unter dem Budget' : 'Genau im Budget'),
              el('b', {}, (diff > 0 ? '+' : diff < 0 ? '−' : '') + A.eur(Math.abs(diff)) + (bud ? ` (${diff > 0 ? '+' : diff < 0 ? '−' : ''}${Math.round(Math.abs(diff) / bud * 100)} %)` : ''))) : null,
            el('div', { class: 'sum' }, el('span', {}, 'Dir bleiben'), el('span', {}, A.eur(k.fixedCents))),
            el('p', { class: 'small muted' }, (vat_mode === 'klein' ? 'Kleinunternehmer: ohne USt. ' : `Netto ${A.eur(k.netCents)}, dazu ${A.eur(k.providerVatCents)} USt. `) + (!k.commissionTotalCents ? '' : A.meta.securePay ? 'Die Vermittlung geht automatisch von der Anzahlung ab, du musst nichts überweisen. Stripe zieht für die Online-Zahlung noch eine Gebühr ab.' + (k.commissionBp > 1500 ? ` Als Ausgleich überlässt dir MHL ${A.eur(Math.round(k.fixedCents * Math.min(100, k.commissionBp - 1500) / 10000))}.` : '') : 'Der Kunde zahlt dir den Gesamtpreis. Die Vermittlung gibst du nach dem Auftrag an MHL weiter.'))].filter(Boolean));
        } catch (e) { preview.replaceChildren(A.alert('err', e.message)); }
      }, 300);
    });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try { await A.post(`/api/requests/${r.id}/offers`, A.formData(form)); A.toast('Angebot gesendet'); A.render(); }
      catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });
    sync(); startGuide();

    const offerBox = data.order_id ? A.alert('ok', 'Du wurdest beauftragt. ', el('a', { href: '#/auftrag/' + data.order_id }, 'Zum Auftrag'))
      : openOffer ? el('div', { class: 'stack' }, A.alert('ok', `Dein Angebot liegt dem Kunden vor: Festpreis ${A.eur(openOffer.fixed_cents)}, Gesamtpreis ${A.eur(openOffer.gross_cents)}.`), openOffer.request_changed_after ? A.alert('warn', 'Der Kunde hat die Anfrage nach deinem Angebot geändert. Prüfe, ob dein Angebot noch passt.') : null,
        el('button', { class: 'btn danger sm', onclick: async () => { if (confirm('Angebot zurückziehen?')) { await A.post(`/api/offers/${openOffer.id}/withdraw`); A.render(); } } }, 'Angebot zurückziehen'))
        : r.status === 'offen' || r.status === 'angebote'
          ? (A.company && A.company.complete ? form : A.alert('warn', 'Bitte vervollständige zuerst dein ', el('a', { href: '#/profil' }, 'Unternehmensprofil'), '.'))
          : A.alert('info', 'Für diese Anfrage können keine Angebote mehr abgegeben werden.');

    return A.page(el('div', { class: 'stack' },
      el('a', { href: '#/auftraege', class: 'small' }, '← Zur Übersicht'),
      el('div', { class: 'chips' }, r.direct ? el('span', { class: 'chip blue' }, 'Direkt an dich') : null, A.locChip(r.location_pref), A.statusChip(r.status)),
      el('h1', {}, A.serviceText(r)),
      // Anfrage oben, „Angebot abgeben“ darunter in voller Breite
      el('div', { class: 'stack job-detail' },
        el('div', { class: 'card stack' }, A.requestFacts(r), A.requestDetails(r)),
        el('div', { class: 'row' }, el('button', { class: 'btn ghost sm', onclick: () => toggleBookmark({ id: r.id, bookmarked: data.bookmarked }) }, data.bookmarked ? 'Gemerkt ✓' : 'Merken'), el('button', { class: 'link small', onclick: () => A.reportDialog('request', r.id) }, 'Anfrage melden')),
        el('section', { class: 'card pad-lg stack', id: 'angebot' }, el('h2', {}, 'Angebot abgeben'),
          A.company && A.company.complete && A.company.blocked ? A.alert('warn', A.company.blocked) : A.company && A.company.complete && A.company.pay_missing ? A.alert('warn', 'Verbinde zuerst dein Stripe-Konto, dann kannst du Angebote abgeben. ', el('a', { href: '#/zahlungen' }, 'Jetzt verbinden')) : null,
          !openOffer && !data.order_id && !places.length ? placeBox() : offerBox))));
  });

  A.route('/meine-angebote', async () => {
    const { offers } = await A.get('/api/my/offers');
    const st = { offen: ['Liegt dem Kunden vor', 'blue'], angenommen: ['Angenommen', 'green'], abgelehnt: ['Nicht gewählt', ''], zurueckgezogen: ['Zurückgezogen', ''] };
    return A.page(el('div', { class: 'stack' }, el('h1', {}, 'Meine Angebote'),
      offers.length ? el('div', { class: 'tablebox' }, el('table', {}, el('thead', {}, el('tr', {}, ['Anfrage', 'Gebiet', 'Dein Festpreis', 'Kunde zahlt', 'Status', ''].map((x) => el('th', {}, x)))),
        el('tbody', {}, offers.map((o) => el('tr', {},
          el('td', {}, A.serviceText(o), el('br'), el('span', { class: 'small muted' }, o.vehicle)),
          el('td', {}, `${o.area_approx} ${o.city}`), el('td', {}, A.eur(o.fixed_cents)),
          el('td', {}, A.eur(o.gross_cents)),
          el('td', {}, el('span', { class: 'chip ' + st[o.status][1] }, st[o.status][0])),
          el('td', {}, o.order_id ? el('a', { href: '#/auftrag/' + o.order_id }, 'Auftrag') : el('a', { href: '#/job/' + o.request_id }, 'Anfrage')))))))
        : el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Noch keine Angebote abgegeben.'), el('a', { class: 'btn primary', href: '#/auftraege' }, 'Aufträge finden'))));
  });

  // ---------- Meine Leistungen: auswählen, eigene Kategorien, Beschreibung, „ab“-Preis, Reihenfolge ----------
  A.route('/leistungen', async () => {
    if (!A.me || A.me.role !== 'betrieb') { A.go('#/'); return el('div'); }
    const data = await A.get('/api/my/services');
    const toEuro = (c) => (c == null ? '' : String(c / 100).replace('.', ','));
    // Arbeitskopie: [{ key, desc, price }]
    let items = data.services.map((k) => ({ key: k, desc: data.details[k]?.desc || '', price: toEuro(data.details[k]?.price_cents) }));
    let dirty = false;
    const msg = el('div');
    const listBox = el('div', { class: 'stack' });
    const addBox = el('div', { class: 'stack' });
    const saveBtn = el('button', { class: 'btn primary', type: 'button' }, 'Leistungen speichern');
    const areaName = { pflege: 'Aufbereitung', lack: 'Lack & Smart Repair' };

    const markDirty = () => { dirty = true; saveBtn.textContent = 'Änderungen speichern'; };
    const move = (i, dir) => { const j = i + dir; if (j < 0 || j >= items.length) return; [items[i], items[j]] = [items[j], items[i]]; markDirty(); draw(); listBox.querySelectorAll('.svc-item')[j]?.querySelector(dir < 0 ? '.up' : '.down')?.focus(); };
    const remove = (i) => { items.splice(i, 1); markDirty(); draw(); };
    const add = (key) => { if (items.some((x) => x.key === key)) return; items.push({ key, desc: '', price: '' }); markDirty(); draw(); };

    const row = (it, i) => {
      const desc = el('textarea', { rows: 2, maxlength: 200, placeholder: 'z. B. Sitze, Teppiche und Kofferraum, inkl. Fleckenentfernung' }, it.desc);
      const price = A.input('price_' + i, it.price, { inputmode: 'decimal', placeholder: 'z. B. 89' });
      desc.addEventListener('input', () => { it.desc = desc.value; markDirty(); });
      price.addEventListener('input', () => { it.price = price.value; markDirty(); });
      return el('div', { class: 'card svc-item stack' },
        el('div', { class: 'row between' },
          el('div', { class: 'row' }, el('span', { class: 'svc-no' }, String(i + 1)), el('h3', {}, A.label('services', it.key)),
            el('span', { class: 'chip' + (A.serviceArea(it.key) === 'lack' ? ' warn' : '') }, areaName[A.serviceArea(it.key)]),
            A.isCustomService(it.key) ? el('span', { class: 'chip purple' }, 'Eigene Kategorie') : null),
          el('div', { class: 'row svc-tools' },
            el('button', { type: 'button', class: 'btn ghost sm up', 'aria-label': 'Nach oben', title: 'Nach oben', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
            el('button', { type: 'button', class: 'btn ghost sm down', 'aria-label': 'Nach unten', title: 'Nach unten', disabled: i === items.length - 1, onclick: () => move(i, 1) }, '↓'),
            el('button', { type: 'button', class: 'btn ghost sm', 'aria-label': 'Entfernen', title: 'Entfernen', onclick: () => remove(i) }, '✕'))),
        el('div', { class: 'form-grid svc-fields' },
          A.field('Kurzbeschreibung (optional)', desc, 'Max. 200 Zeichen. Erscheint auf deinem Profil.'),
          A.field('„ab“-Preis in € (optional)', price, 'Erscheint im Preisvergleich.' + (A.meta.commissionEnabled ? ' Kunden sehen ihn inklusive Vermittlung.' : ''))));
    };

    const countH = el('h2', {});
    // Eigene Leistung erstellen: Name, Bereich, Beschreibung und „ab“-Preis in einem Schritt
    const createDialog = () => {
      const name = A.input('cd_name', '', { maxlength: 40, placeholder: 'z. B. Ozonbehandlung, Motorwäsche, Scheinwerfer aufbereiten', autocomplete: 'off' });
      const area = A.radios('cd_area', areaName, 'pflege', 'Bereich');
      const desc = el('textarea', { rows: 2, maxlength: 200, placeholder: 'Was ist drin? z. B. Geruchsentfernung mit Ozongerät, ca. 2 Stunden' });
      const price = A.input('cd_price', '', { inputmode: 'decimal', placeholder: 'z. B. 49' });
      const m = el('div');
      const save = async () => {
        m.replaceChildren();
        try {
          const r = await A.post('/api/services/custom', { label: name.value, area: (d.querySelector('input[name=cd_area]:checked') || {}).value || 'pflege' });
          A.meta = await A.get('/api/meta');
          if (!r.existed) data.mine++;
          const ex = items.find((x) => x.key === r.key);
          if (ex) { if (desc.value) ex.desc = desc.value; if (price.value) ex.price = price.value; }
          else items.push({ key: r.key, desc: desc.value, price: price.value });
          markDirty(); d.close(); draw();
          A.toast(r.existed ? `„${r.label}“ gab es schon und ist jetzt bei dir drin. Speichern nicht vergessen!` : `„${r.label}“ erstellt. Speichern nicht vergessen!`);
          listBox.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) { m.replaceChildren(A.alert('err', e.message)); }
      };
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      const d = A.dialog('Eigene Leistung erstellen', [
        el('p', { class: 'small muted' }, 'Deine Leistung fehlt in der Liste? Leg sie hier an. Sie ist sofort für alle Kunden im Anfrage-Formular wählbar.'),
        A.field('Name der Leistung', name), area,
        A.field('Kurzbeschreibung (optional)', desc), A.field('„ab“-Preis in € (optional)', price), m,
        el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn primary', onclick: save }, 'Erstellen'), el('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Abbrechen'))]);
      setTimeout(() => name.focus(), 50);
    };

    const drawAdd = () => {
      const chosen = new Set(items.map((x) => x.key));
      const group = (area) => {
        const free = Object.entries(A.serviceOptions(area)).filter(([k]) => !chosen.has(k));
        return el('div', { class: 'stack tight' }, el('p', { class: 'small muted' }, areaName[area]),
          free.length ? el('div', { class: 'radius-quick' }, free.map(([k, v]) => el('button', { type: 'button', class: 'rq', onclick: () => add(k) }, '+ ' + v)))
            : el('p', { class: 'small muted' }, 'Alles schon ausgewählt.'));
      };
      const name = A.input('neu_name', '', { maxlength: 40, placeholder: 'z. B. Ozonbehandlung, Motorwäsche, Scheinwerfer aufbereiten' });
      const area = A.select('neu_area', areaName, 'pflege', { placeholder: 'Bereich wählen' });
      const nMsg = el('div');
      const create = el('button', { type: 'button', class: 'btn primary sm' }, 'Kategorie anlegen');
      create.addEventListener('click', async () => {
        nMsg.replaceChildren();
        try {
          const r = await A.post('/api/services/custom', { label: name.value, area: area.value });
          A.meta = await A.get('/api/meta');
          if (!r.existed) data.mine++;
          add(r.key);
          A.toast(r.existed ? `„${r.label}“ gab es schon und ist jetzt bei dir drin` : `„${r.label}“ angelegt und für alle Kunden wählbar`);
        } catch (e) { nMsg.replaceChildren(A.alert('err', e.message)); }
      });
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); create.click(); } });
      addBox.replaceChildren(
        el('h2', {}, 'Leistung hinzufügen'), group('pflege'), group('lack'),
        el('div', { class: 'card stack svc-new' },
          el('h3', {}, 'Eigene Kategorie anlegen'),
          el('p', { class: 'small muted' }, `Deine Leistung fehlt? Leg sie an. Sie erscheint sofort für alle Kunden im Anfrage-Formular und andere Dienstleister können sie auch wählen. Gibt es die Bezeichnung schon, wird die vorhandene genommen. Du hast ${data.mine} von ${data.limit} eigenen Kategorien angelegt.`),
          el('div', { class: 'form-grid' }, A.field('Name der Leistung', name), A.field('Bereich', area)),
          nMsg, el('div', {}, create)));
    };

    const draw = () => {
      countH.textContent = `Deine Leistungen (${items.length})`;
      listBox.replaceChildren(...(items.length ? items.map(row)
        : [A.alert('warn', 'Noch keine Leistung ausgewählt. Wähle unten mindestens eine aus, sonst findest du keine passenden Aufträge.')]));
      drawAdd();
    };

    saveBtn.addEventListener('click', async () => {
      msg.replaceChildren();
      try {
        await A.api('PUT', '/api/my/services', { items });
        dirty = false; saveBtn.textContent = 'Leistungen speichern';
        await A.loadMe(); A.toast('Leistungen gespeichert'); A.render();
      } catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });
    const guard = (e) => { if (dirty && !confirm('Du hast ungespeicherte Änderungen. Trotzdem verlassen?')) { e.preventDefault(); history.back(); } };
    window.addEventListener('hashchange', guard, { once: true });
    draw();

    const sticky = el('div', { class: 'svc-save' }, msg, saveBtn);
    return A.page(el('div', { class: 'stack narrow' },
      el('div', { class: 'row between' }, el('h1', {}, 'Meine Leistungen'), A.company ? el('a', { href: '#/firma/' + A.company.id }, 'So sehen Kunden das') : null),
      el('p', { class: 'muted' }, 'Gestalte deinen Bereich selbst: Wähle aus, was du anbietest, lege eigene Kategorien an, ergänze Beschreibung und „ab“-Preis und bestimme die Reihenfolge auf deinem Profil. Die Leistungen bestimmen auch, welche Anfragen zu dir passen.'),
      el('div', { class: 'row between' }, countH, el('button', { type: 'button', class: 'btn primary', onclick: createDialog }, '+ Eigene Leistung erstellen')),
      items.some((x) => !x.price) ? A.alert('info', 'Kunden vergleichen Preise in ihrer Nähe. Leistungen ohne „ab“-Preis stehen dort hinten als „Preis auf Anfrage“.') : null, listBox, sticky, addBox));
  });

  // ---------- Unternehmensprofil ----------
  A.route('/profil', async () => {
    const { company: c, files, verifications, complete } = await A.get('/api/my/company');
    const msg = el('div');
    const radius = el('div', {}, A.field('Mobiles Einsatzgebiet: Umkreis in km', A.input('mobile_radius_km', c.mobile_radius_km ?? '', { type: 'number', min: 1, max: 300, inputmode: 'numeric' })));
    const wsBox = el('div', {}, A.field('Adresse der Halle/Werkstatt (falls abweichend)', A.input('workshop_address', c.workshop_address)));
    const form = el('form', { class: 'stack', novalidate: true },
      el('div', { class: 'form-grid' },
        A.field('Firmenname', A.input('name', c.name)), A.field('Ansprechpartner', A.input('contact_person', c.contact_person)),
        A.field('Straße und Hausnummer', A.input('street', c.street)), A.field('PLZ', A.input('plz', c.plz, { inputmode: 'numeric', maxlength: 5 })), A.field('Ort', A.input('city', c.city)),
        A.field('E-Mail für Aufträge', A.input('email', c.email, { type: 'email' })), A.field('Telefon', A.input('phone', c.phone, { type: 'tel' }))),
      el('p', { class: 'small muted' }, 'Anschrift, E-Mail und Telefon sind nicht öffentlich. Kunden sehen sie erst im letzten Bestellfenster, direkt vor dem Bezahlen. Öffentlich sind Firmenname, Ort und PLZ-Bereich.'),
      el('fieldset', {}, el('legend', {}, 'Angebotene Leistungen'),
        el('div', { class: 'choices' }, Object.entries({ ...A.serviceOptions(), ...Object.fromEntries(c.services.map((k) => [k, A.label('services', k)])) }).map(([k, v]) => el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'services', value: k, 'data-multi': '1', checked: c.services.includes(k) }), el('span', {}, v)))),
        el('p', {}, el('a', { class: 'btn ghost sm', href: '#/leistungen' }, 'Leistungen gestalten'), ' ', el('span', { class: 'small muted' }, 'Eigene Kategorien anlegen, Beschreibung, „ab“-Preis und Reihenfolge.'))),
      el('fieldset', {}, el('legend', {}, 'Wo arbeitest du?'), A.checkbox('mobile', 'Mobil beim Kunden', c.mobile), radius, A.checkbox('workshop', 'Halle / Werkstatt vorhanden', c.workshop), wsBox),
      A.radios('vat_mode', { regel: 'Umsatzsteuerpflichtig (19 %)', klein: 'Kleinunternehmer (§ 19 UStG)' }, c.vat_mode, 'Umsatzsteuer', { regel: 'Deine Festpreise enthalten 19 % USt.', klein: 'Keine USt. auf deinen Rechnungen; Netto = Festpreis' }),
      A.field('Beschreibung des Betriebs', el('textarea', { name: 'description', maxlength: 3000 }, c.description)),
      el('h3', {}, 'Selbstauskunft'),
      A.alert('info', 'Selbstauskünfte werden Kunden als „Selbstauskunft“ angezeigt. Ein Prüfvermerk erscheint erst, wenn die Agentur einen hochgeladenen Nachweis geprüft und dokumentiert hat.'),
      A.field('Angaben zur Versicherung', A.input('self_insurance', c.self_insurance, { placeholder: 'z. B. Betriebshaftpflicht bei …' })),
      A.field('Angaben zur gewerblichen Tätigkeit', A.input('self_trade', c.self_trade, { placeholder: 'z. B. Gewerbe angemeldet seit …' })),
      msg, el('button', { class: 'btn primary', type: 'submit' }, 'Profil speichern'));
    const sync = () => { const f = A.formData(form); radius.hidden = !f.mobile; wsBox.hidden = !f.workshop; };
    form.addEventListener('change', sync); sync();
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = A.formData(form);
      // eigene Reihenfolge behalten: bisherige zuerst, neu angehakte hinten dran
      f.services = [...c.services.filter((k) => f.services.includes(k)), ...f.services.filter((k) => !c.services.includes(k))];
      try { await A.api('PUT', '/api/my/company', f); await A.loadMe(); A.toast('Profil gespeichert'); A.render(); }
      catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });

    const uploader = (purpose, title, accept, extra) => {
      const inp = el('input', { type: 'file', accept, multiple: true });
      const label = purpose === 'proof' ? A.input('proof_label', '', { placeholder: 'z. B. Gewerbeanmeldung, Versicherungsbestätigung 2026' }) : null;
      const um = el('div');
      return el('div', { class: 'card stack' }, el('h3', {}, title), extra, label ? A.field('Bezeichnung', label) : null, inp,
        el('button', { class: 'btn ghost sm', onclick: async () => {
          if (!inp.files.length) return;
          const fd = new FormData(); fd.append('purpose', purpose); if (label) fd.append('label', label.value);
          for (const f of inp.files) fd.append('files', f);
          try { await A.api('POST', '/api/my/company/files', fd, true); A.render(); } catch (e) { um.replaceChildren(A.alert('err', e.message)); }
        } }, 'Hochladen'), um,
        el('div', { class: 'photos' }, files.filter((f) => f.purpose === purpose).map((f) => el('figure', {},
          f.mime === 'application/pdf' ? el('a', { href: '/api/files/' + f.id }, 'PDF: ' + (f.label || 'Nachweis')) : el('img', { src: '/api/files/' + f.id, alt: f.label || 'Bild' }),
          el('figcaption', {}, f.label, ' ', el('button', { class: 'link small', onclick: async () => { if (confirm('Datei löschen?')) { try { await A.api('DELETE', '/api/files/' + f.id); A.render(); } catch (e) { A.toast(e.message); } } } }, 'löschen'))))));
    };

    return A.page(el('div', { class: 'stack' },
      el('div', { class: 'row between' }, el('h1', {}, 'Unternehmensprofil'), c.name ? el('a', { href: '#/firma/' + c.id }, 'Öffentliche Ansicht') : null),
      complete ? A.alert('ok', 'Dein Profil ist vollständig. Du kannst Angebote abgeben.') : A.alert('warn', 'Bitte fülle Firmendaten, Kontakt, Leistungen und Arbeitsort aus, um Angebote abgeben zu können.'),
      el('div', { class: 'layout' },
        el('div', { class: 'main card pad-lg' }, form),
        el('aside', { class: 'stack' },
          el('div', { class: 'card stack' }, el('h3', {}, 'Geprüfte Nachweise'),
            verifications.filter((v) => !v.revoked_at).length
              ? verifications.filter((v) => !v.revoked_at).map((v) => el('p', { class: 'small' }, `✓ ${{ gewerbe: 'Gewerbenachweis', versicherung: 'Versicherung', sonstiges: 'Nachweis' }[v.kind]} – geprüft am ${A.date(v.checked_at)}${v.valid_until ? ', gültig bis ' + A.date(v.valid_until) : ''}`))
              : el('p', { class: 'small muted' }, 'Noch keine Prüfung. Lade unten Nachweise hoch; die Agentur prüft sie manuell.')),
          uploader('proof', 'Nachweise (nur für die Agentur)', 'application/pdf,image/jpeg,image/png', el('p', { class: 'small muted' }, 'PDF, JPG oder PNG. Nicht öffentlich sichtbar.')),
          uploader('work_example', 'Arbeitsbeispiele (öffentlich)', 'image/jpeg,image/png', A.photoNotice())))));
  });
})();
