'use strict';
// Kalender-Werkzeuge: Zeit-Planer (Tag + Uhrzeit-Kacheln + Dauer, wie bei Stripe/Calendly)
// und Export in den eigenen Kalender (Google-Link, .ics-Datei mit Erinnerung, Kalender-Abo).
(() => {
  const A = window.App, el = A.el;
  const pad = (n) => String(n).padStart(2, '0');
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const toHHMM = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const DUR = [[30, '30 Min'], [60, '1 Std'], [90, '1,5 Std'], [120, '2 Std'], [180, '3 Std'], [240, '4 Std'], ['tag', 'Ganzer Tag']];
  const QUICK = ['Urlaub', 'Werkstatt belegt', 'Privat', 'Kundentermin', 'Material holen'];

  /**
   * Öffnet den Zeit-Planer.
   * opts: { title, day, start, end, withTitle, quickTitles, submitLabel, onSave(async {day,start,end,title,note}) }
   */
  A.slotPicker = (opts) => {
    const today = isoDay(new Date());
    const st = {
      day: opts.day || today,
      start: opts.start || null,
      dur: opts.start && opts.end ? toMin(opts.end) - toMin(opts.start) : 60,
      view: (opts.day || today).slice(0, 7),
      busy: [],
    };
    const msg = el('div');
    const titleIn = opts.withTitle ? A.input('title', opts.titleValue || '', { placeholder: 'z. B. Urlaub, Werkstatt belegt', 'aria-label': 'Titel' }) : null;
    const noteIn = opts.withTitle ? A.input('note', '', { placeholder: 'Notiz (optional)', 'aria-label': 'Notiz' }) : null;
    const monthBox = el('div', { class: 'sp-month' });
    const slotBox = el('div', { class: 'sp-slots', role: 'listbox', 'aria-label': 'Uhrzeit wählen' });
    const durBox = el('div', { class: 'sp-durs', role: 'group', 'aria-label': 'Dauer' });
    const summary = el('p', { class: 'sp-summary', 'aria-live': 'polite' });
    const save = el('button', { class: 'btn primary', type: 'button' }, opts.submitLabel || 'Eintragen');

    const endMin = () => (st.dur === 'tag' ? toMin('17:00') : toMin(st.start) + st.dur);
    const startMin = () => (st.dur === 'tag' ? toMin('08:00') : toMin(st.start));
    const overlaps = (s, e) => st.busy.some((b) => s < b.e && e > b.s);
    const renderSummary = () => {
      const d = new Date(st.day + 'T12:00:00');
      const dayTxt = d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long' });
      if (st.dur !== 'tag' && !st.start) { summary.replaceChildren(el('b', {}, dayTxt), ' · Uhrzeit wählen'); save.disabled = true; return; }
      const s = startMin(), e = endMin();
      const clash = overlaps(s, e);
      summary.replaceChildren(el('b', {}, dayTxt), ` · ${toHHMM(s)}–${toHHMM(Math.min(e, 24 * 60 - 1))} Uhr`, ...(clash ? [el('span', { class: 'sp-warn' }, ' · überschneidet sich mit einem Termin')] : []));
      save.disabled = e > 24 * 60;
    };
    const renderSlots = () => {
      const nowMin = st.day === today ? new Date().getHours() * 60 + new Date().getMinutes() : -1;
      const list = [];
      for (let m = 6 * 60; m <= 21 * 60; m += 30) list.push(m);
      slotBox.replaceChildren(...list.map((m, i) => {
        const len = st.dur === 'tag' ? 30 : st.dur;
        const isBusy = overlaps(m, m + 30), past = m < nowMin;
        const on = st.dur !== 'tag' && st.start === toHHMM(m);
        const inRange = st.dur !== 'tag' && st.start && m > toMin(st.start) && m < toMin(st.start) + len;
        const b = el('button', { type: 'button', role: 'option', 'aria-selected': on ? 'true' : 'false', class: 'sp-slot' + (on ? ' on' : '') + (inRange ? ' range' : '') + (isBusy ? ' busy' : '') + (past ? ' past' : ''), disabled: past || st.dur === 'tag',
          title: isBusy ? 'Belegt' : '', onclick: () => { st.start = toHHMM(m); renderSlots(); renderSummary(); } }, toHHMM(m));
        b.style.setProperty('--i', String(i));
        return b;
      }));
    };
    const renderDurs = () => durBox.replaceChildren(...DUR.map(([v, t]) => el('button', { type: 'button', class: 'sp-dur' + (st.dur === v ? ' on' : ''), 'aria-pressed': st.dur === v ? 'true' : 'false', onclick: () => { st.dur = v; renderDurs(); renderSlots(); renderSummary(); } }, t)));
    const loadBusy = async () => {
      st.busy = [];
      try {
        const r = await A.get(`/api/my/calendar?from=${st.day}&to=${st.day}`);
        st.busy = [...r.orders.map((o) => [o.scheduled_start, o.scheduled_end, 'order-' + o.id]), ...r.entries.map((e) => [e.starts_at, e.ends_at, 'entry-' + e.id])]
          .filter(([, , id]) => id !== opts.ignoreId)
          .map(([s, e]) => ({ s: toMin(s.slice(11, 16)), e: toMin(e.slice(11, 16)) }));
      } catch { /* ohne Belegung weiter */ }
      renderSlots(); renderSummary();
    };
    const renderMonth = () => {
      const [y, mo] = st.view.split('-').map(Number);
      const first = new Date(y, mo - 1, 1), last = new Date(y, mo, 0);
      const lead = (first.getDay() + 6) % 7;
      const cells = [];
      for (let i = 0; i < lead; i++) cells.push(el('span', { class: 'sp-day empty' }));
      for (let d = 1; d <= last.getDate(); d++) {
        const key = `${st.view}-${pad(d)}`;
        cells.push(el('button', { type: 'button', class: 'sp-day' + (key === st.day ? ' on' : '') + (key === today ? ' today' : ''), disabled: key < today, 'aria-pressed': key === st.day ? 'true' : 'false',
          'aria-label': new Date(key + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }),
          onclick: () => { st.day = key; renderMonth(); loadBusy(); } }, String(d)));
      }
      const move = (n) => () => { const d = new Date(y, mo - 1 + n, 1); st.view = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; monthBox.classList.remove('next', 'prev'); void monthBox.offsetWidth; monthBox.classList.add(n > 0 ? 'next' : 'prev'); renderMonth(); };
      monthBox.replaceChildren(
        el('div', { class: 'sp-mhead' }, el('button', { type: 'button', class: 'sp-nav', 'aria-label': 'Vormonat', disabled: st.view <= today.slice(0, 7), onclick: move(-1) }, '‹'),
          el('b', {}, first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })), el('button', { type: 'button', class: 'sp-nav', 'aria-label': 'Nächster Monat', onclick: move(1) }, '›')),
        el('div', { class: 'sp-grid' }, WD.map((w) => el('span', { class: 'sp-wd' }, w)), cells));
    };

    save.addEventListener('click', async () => {
      if (opts.withTitle && !titleIn.value.trim()) { msg.replaceChildren(A.alert('err', 'Bitte einen Titel angeben.')); titleIn.focus(); return; }
      save.disabled = true;
      try {
        await opts.onSave({ day: st.day, start: toHHMM(startMin()), end: toHHMM(endMin()), title: titleIn ? titleIn.value.trim() : '', note: noteIn ? noteIn.value.trim() : '' });
        dlg.close();
      } catch (e) { msg.replaceChildren(A.alert('err', e.message)); save.disabled = false; }
    });

    const dlg = A.dialog(opts.title || 'Termin wählen', [
      el('div', { class: 'sp' },
        el('div', { class: 'sp-left' }, monthBox),
        el('div', { class: 'sp-right stack' },
          opts.withTitle ? el('div', { class: 'stack tight' }, titleIn,
            el('div', { class: 'sp-quick' }, (opts.quickTitles || QUICK).map((t) => el('button', { type: 'button', class: 'chip sp-qt', onclick: () => { titleIn.value = t; } }, t)))) : null,
          el('div', {}, el('p', { class: 'sp-label' }, 'Dauer'), durBox),
          el('div', {}, el('p', { class: 'sp-label' }, 'Uhrzeit'), slotBox,
            el('p', { class: 'small muted sp-legend' }, el('span', { class: 'sp-key busy' }), ' belegt')),
          noteIn)),
      summary, msg,
      el('div', { class: 'row' }, save, el('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Abbrechen'))]);
    dlg.classList.add('sp-dialog');
    renderMonth(); renderDurs(); renderSlots(); renderSummary(); loadBusy();
    return dlg;
  };

  // ---------- In den eigenen Kalender übertragen ----------
  const utc = (local) => new Date(local.replace(' ', 'T')).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  A.icsFile = (ev) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MHL Agentur//Termin//DE', 'BEGIN:VEVENT',
    `UID:${ev.uid || Date.now() + '@mhl-agentur'}`, `DTSTAMP:${utc(new Date().toISOString().slice(0, 16))}`, `DTSTART:${utc(ev.start)}`, `DTEND:${utc(ev.end)}`,
    `SUMMARY:${esc(ev.title)}`, ev.description ? `DESCRIPTION:${esc(ev.description)}` : null, ev.location ? `LOCATION:${esc(ev.location)}` : null,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(ev.title)}`, 'TRIGGER:-PT60M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
  const googleUrl = (ev) => 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates: `${utc(ev.start)}/${utc(ev.end)}`, details: ev.description || '', location: ev.location || '', ctz: 'Europe/Berlin' });
  const download = (name, text) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
    const a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  const calIcon = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '16'); s.setAttribute('height', '16'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>'; return s; }; // eigene Konstante
  // Kleines Menü „In meinen Kalender“ für einen Termin
  A.addToCalendar = (ev, { small } = {}) => el('details', { class: 'atc' + (small ? ' small' : '') },
    el('summary', { class: 'btn ghost sm' }, calIcon(), 'In meinen Kalender'),
    el('div', { class: 'atc-menu' },
      el('a', { href: googleUrl(ev), target: '_blank', rel: 'noopener noreferrer' }, 'Google Kalender'),
      el('button', { type: 'button', class: 'link', onclick: () => download('mhl-termin.ics', A.icsFile(ev)) }, 'Apple / Outlook / Handy (.ics)'),
      el('span', { class: 'small muted' }, 'Mit Erinnerung 1 Stunde vorher')));

  // Kalender-Abo: alle Termine automatisch im eigenen Kalender
  A.calendarSync = async () => {
    const box = el('section', { class: 'card stack cal-sync' }, el('h3', {}, 'Mit deinem Kalender verbinden'));
    const render = (token) => {
      const httpsUrl = `${location.origin}/api/ical/${token}.ics`;
      const webcal = httpsUrl.replace(/^https?:/, 'webcal:');
      const inp = el('input', { type: 'text', readonly: true, value: httpsUrl, 'aria-label': 'Kalender-Abo-Link', class: 'pp-link-input', onclick: (e) => e.target.select() });
      box.replaceChildren(el('h3', {}, 'Mit deinem Kalender verbinden'),
        el('p', { class: 'small muted' }, 'Alle MHL-Aufträge und eigenen Einträge erscheinen automatisch in deinem Kalender – mit Erinnerung 1 Stunde vorher. Neue Termine kommen von selbst dazu (je nach Kalender-App alle paar Stunden).'),
        ...(A.meta.demo ? [A.alert('warn', 'In der Testversion gibt es keinen Server, den dein Kalender abfragen könnte. Das Kalender-Abo funktioniert erst in der Live-Version. Einzelne Termine kannst du schon jetzt mit „In meinen Kalender“ übertragen.')] : []),
        el('div', { class: 'row' },
          el('a', { class: 'btn primary sm', href: webcal }, 'iPhone / Mac / Outlook'),
          el('a', { class: 'btn ghost sm', href: 'https://calendar.google.com/calendar/u/0/r/settings/addbyurl', target: '_blank', rel: 'noopener noreferrer' }, 'Google Kalender')),
        el('div', { class: 'pp-link' }, inp, el('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(httpsUrl); A.toast('Link kopiert'); } catch { inp.select(); } } }, 'Kopieren')),
        el('p', { class: 'small muted' }, 'Google: Link kopieren, dann bei Google Kalender „Per URL hinzufügen“ einfügen. Der Link ist geheim – wer ihn hat, sieht deine Termine.'),
        el('div', { class: 'row' },
          el('button', { class: 'link small', type: 'button', onclick: async () => { if (!confirm('Neuen Link erzeugen? Der alte funktioniert dann nicht mehr.')) return; const r = await A.post('/api/my/ical'); render(r.token); } }, 'Neuen Link erzeugen'),
          el('button', { class: 'link small', type: 'button', onclick: async () => { await A.api('DELETE', '/api/my/ical'); renderOff(); } }, 'Verbindung beenden')));
    };
    const renderOff = () => box.replaceChildren(el('h3', {}, 'Mit deinem Kalender verbinden'),
      el('p', { class: 'small muted' }, 'Google, Apple oder Outlook: Alle Termine automatisch in deinem Kalender, mit Erinnerung 1 Stunde vorher.'),
      el('div', {}, el('button', { class: 'btn primary sm', type: 'button', onclick: async () => { const r = await A.post('/api/my/ical'); render(r.token); } }, 'Kalender-Abo einrichten')));
    try { const { token } = await A.get('/api/my/ical'); if (token) render(token); else renderOff(); } catch (e) { box.append(A.alert('err', e.message)); }
    return box;
  };
})();
