'use strict';
// Nach dem Merken zeigen, wo die Anfrage jetzt liegt: erst „Mehr“, dann „Gemerkte Anfragen“. Am Handy: Profil.
(() => {
  const A = window.App, el = A.el;
  const KEY = 'mhl-merk-hinweis';
  const get = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
  const count = (n) => { try { localStorage.setItem(KEY, String(n)); } catch { /* egal */ } };
  const shown = (x) => !!x && x.getClientRects().length > 0;
  let stop = () => {};
  let fresh = false; // am Handy: Eintrag auf der Profil-Seite beim nächsten Öffnen hervorheben

  A.showSaved = () => {
    stop();
    const timers = [], glowing = new Set();
    let bubble = null, opened = null, moved = false;
    // Das Menü klappt über dem Herz-Knopf auf: Erst wenn die Maus sich bewegt, nimmt es Klicks an
    const onMove = () => { moved = true; if (opened) opened.classList.remove('merk-durch'); };
    const glow = (x) => { glowing.forEach((g) => g.classList.remove('merk-glow')); glowing.clear(); x.classList.add('merk-glow'); glowing.add(x); };
    // side: unter dem Ziel, links daneben oder darüber
    const say = (target, text, side) => {
      if (bubble) bubble.remove();
      bubble = el('div', { class: 'merk-bubble ' + side, role: 'status' }, text);
      document.body.append(bubble);
      const t = target.getBoundingClientRect(), b = { width: bubble.offsetWidth, height: bubble.offsetHeight }, pad = 10;
      const x = side === 'links' ? t.left - b.width - 14 : t.left + t.width / 2 - b.width / 2;
      const y = side === 'links' ? t.top + t.height / 2 - b.height / 2 : side === 'oben' ? t.top - b.height - 14 : t.bottom + 14;
      const left = Math.max(pad, Math.min(x, document.documentElement.clientWidth - b.width - pad));
      bubble.style.left = left + 'px'; bubble.style.top = Math.max(pad, y) + 'px';
      bubble.style.setProperty('--pfeil', Math.max(16, Math.min(t.left + t.width / 2 - left, b.width - 16)) + 'px');
    };
    const end = () => {
      timers.forEach(clearTimeout); glowing.forEach((g) => g.classList.remove('merk-glow'));
      if (bubble) bubble.remove();
      if (opened) { opened.classList.remove('merk-durch'); if (!(moved && opened.matches(':hover'))) opened.open = false; }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('hashchange', end); stop = () => {};
    };
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    stop = end;
    // kurz warten, bis die Leiste neu gezeichnet ist
    later(() => {
      window.addEventListener('hashchange', end);
      const more = document.querySelector('#nav details.nav-more'), profil = document.querySelector('#tabbar a[href="#/auftritt"]');
      if (shown(profil)) {
        fresh = true; glow(profil); say(profil, 'Deine Anfrage ist jetzt hier: Profil → Gemerkte Anfragen', 'oben'); later(end, 4200); return;
      }
      if (!more || !shown(more)) { end(); A.toast('Gemerkt'); return; }
      const n = get(), head = more.querySelector('summary');
      glow(head); say(head, 'Deine Anfrage ist jetzt hier', 'unten');
      if (n >= 5) { later(end, 2600); return; } // danach kurz halten, damit das Menü beim Swipen nicht stört
      count(n + 1);
      later(() => {
        if (!more.open) { more.open = true; opened = more; more.classList.add('merk-durch'); later(() => window.addEventListener('pointermove', onMove), 50); }
        const item = more.querySelector('a[href="#/gemerkt"]');
        if (!shown(item)) { end(); return; }
        glow(item); say(item, 'Hier bei „Gemerkt“', 'links');
        later(end, 3200);
      }, 1500);
    }, 350);
  };

  A.markSaved = (link) => { if (fresh && link) { fresh = false; link.classList.add('merk-glow'); setTimeout(() => { if (link.isConnected) link.scrollIntoView({ block: 'center' }); }, 400); setTimeout(() => link.classList.remove('merk-glow'), 5000); } };
})();
