'use strict';
// Benachrichtigungen: Glocke oben mit Zähler, Liste, Hinweis beim Eintreffen, optional Browser-Mitteilung
(() => {
  const A = window.App, el = A.el;
  const btn = () => document.getElementById('bellBtn');
  let lastSeen = null; // höchste bekannte ungelesene ID
  let timer = null;
  const ICON = { angebot_angenommen: '🎉', neues_angebot: '💶', nachricht: '💬', termin: '📅', fertig_gemeldet: '✅', kunde_bestaetigt: '✅', zahlung_bestaetigt: '✅', bewertung: '⭐', storniert: '⚠️', klaerung: '⚠️', angebot_abgelehnt: '📭', anfrage_zurueckgezogen: '📭', angebot_zurueckgezogen: '📭', anfrage_geaendert: '✏️', auftrag_begonnen: '🔧', abo: '🏷️', mitarbeiter: '👤', neue_anfrage: '🆕', abnahme: '🔍', nacharbeit: '🛠️', team: '👥' };
  const ago = (s) => {
    const t = new Date(s.replace(' ', 'T') + 'Z'), m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'gerade eben'; if (m < 60) return `vor ${m} Min.`;
    const h = Math.round(m / 60); if (h < 24) return `vor ${h} Std.`;
    return t.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };
  const setCount = (n) => {
    const b = btn(); if (!b) return;
    const c = b.querySelector('.bell-count');
    c.hidden = !n; c.textContent = n > 9 ? '9+' : String(n);
    b.setAttribute('aria-label', n ? `Benachrichtigungen, ${n} ungelesen` : 'Benachrichtigungen');
    b.classList.toggle('has', !!n);
  };
  const browserNote = (title, body, link) => {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
      const n = new Notification(title, { body, icon: '/img/apple-touch-icon.png', tag: 'mhl-' + link });
      n.onclick = () => { window.focus(); if (link) location.hash = link; n.close(); };
    } catch { /* manche Browser erlauben das nur über einen Service Worker */ }
  };

  const check = async (announce) => {
    if (!A.me || !A.me.role_chosen) { setCount(0); return; }
    try {
      const r = await A.get('/api/notifications/count');
      setCount(r.unread);
      if (announce && lastSeen !== null && r.last > lastSeen) {
        const { items } = await A.get('/api/notifications');
        const fresh = items.filter((n) => !n.read && n.id > lastSeen).reverse();
        for (const n of fresh) { A.toast(`${ICON[n.kind] || '🔔'} ${n.title}`); browserNote(n.title, n.body, n.link); }
      }
      lastSeen = Math.max(lastSeen || 0, r.last);
    } catch { /* still */ }
  };

  const open = async () => {
    const list = el('div', { class: 'nt-list' }, A.loading());
    const permBox = el('div');
    const drawPerm = () => {
      if (!('Notification' in window)) { permBox.replaceChildren(); return; }
      if (Notification.permission === 'default') permBox.replaceChildren(el('button', { type: 'button', class: 'btn ghost sm', onclick: async () => { try { await Notification.requestPermission(); } catch { /* egal */ } drawPerm(); } }, '🔔 Auch als Browser-Mitteilung anzeigen'));
      else if (Notification.permission === 'denied') permBox.replaceChildren(el('p', { class: 'small muted' }, 'Browser-Mitteilungen sind blockiert. Du kannst sie in den Website-Einstellungen deines Browsers erlauben.'));
      else permBox.replaceChildren(el('p', { class: 'small muted' }, '✓ Browser-Mitteilungen sind an, solange die Seite geöffnet ist.'));
    };
    drawPerm();
    const allBtn = el('button', { type: 'button', class: 'link small' }, 'Alle als gelesen markieren');
    const d = A.dialog('Benachrichtigungen', [el('div', { class: 'row between' }, permBox, allBtn), list,
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Schließen'))]);
    d.classList.add('nt-dialog');
    const draw = async () => {
      const { items, unread } = await A.get('/api/notifications');
      setCount(unread); allBtn.hidden = !unread;
      list.replaceChildren(...(items.length ? items.map((n) => el('a', { class: 'nt-item' + (n.read ? '' : ' unread'), href: n.link || '#/', onclick: async (e) => {
        e.preventDefault();
        if (!n.read) { try { await A.post('/api/notifications/read', { id: n.id }); } catch { /* egal */ } }
        d.close(); if (n.link) { if (location.hash === n.link) A.render(); else location.hash = n.link; } else check(false);
      } },
      el('span', { class: 'nt-ic', 'aria-hidden': 'true' }, ICON[n.kind] || '🔔'),
      el('span', { class: 'nt-text' }, el('b', {}, n.title), n.body ? el('span', { class: 'small' }, n.body) : null, el('span', { class: 'small muted' }, ago(n.created_at))),
      n.read ? null : el('span', { class: 'nt-dot', 'aria-label': 'ungelesen' })))
        : [el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Noch keine Benachrichtigungen. Hier siehst du z. B. neue Angebote, angenommene Aufträge, Termine und Nachrichten.'))]));
    };
    allBtn.addEventListener('click', async () => { try { await A.post('/api/notifications/read', { id: 'all' }); await draw(); } catch (e) { A.toast(e.message); } });
    try { await draw(); } catch (e) { list.replaceChildren(A.errorBox(e)); }
  };

  A.bell = {
    refresh: () => {
      const b = btn(); if (!b) return;
      b.hidden = !(A.me && A.me.role_chosen);
      if (b.hidden) { lastSeen = null; setCount(0); return; }
      check(true);
      if (!timer) timer = setInterval(() => { if (document.visibilityState === 'visible' || ('Notification' in window && Notification.permission === 'granted')) check(true); }, 20000);
    },
    open,
  };
  document.addEventListener('DOMContentLoaded', () => { const b = btn(); if (b) b.addEventListener('click', open); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && A.me) check(true); });
})();
