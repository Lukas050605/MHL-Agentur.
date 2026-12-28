'use strict';
// Nach dem Merken: Lichtkreis um „Mehr“. Klickt man drauf, wandert er auf „Gemerkte Anfragen“. Am Handy: erst Profil, dann der Eintrag dort.
// Der Lichtkreis bleibt, bis man die gemerkten Anfragen öffnet. Es klappt nichts von allein auf.
(() => {
  const A = window.App, el = A.el;
  const shown = (x) => !!x && x.getClientRects().length > 0;
  let pending = false, bubble = null, timer = null;

  const quiet = () => { clearTimeout(timer); if (bubble) bubble.remove(); bubble = null; };
  const say = (target, text, side) => {
    quiet();
    bubble = el('div', { class: 'merk-bubble ' + side, role: 'status' }, text);
    document.body.append(bubble);
    const t = target.getBoundingClientRect(), w = bubble.offsetWidth, h = bubble.offsetHeight, pad = 10;
    const x = side === 'links' ? t.left - w - 18 : t.left + t.width / 2 - w / 2;
    const y = side === 'links' ? t.top + t.height / 2 - h / 2 : side === 'oben' ? t.top - h - 18 : t.bottom + 18;
    const left = Math.max(pad, Math.min(x, document.documentElement.clientWidth - w - pad));
    bubble.style.left = left + 'px'; bubble.style.top = Math.max(pad, y) + 'px';
    bubble.style.setProperty('--pfeil', Math.max(16, Math.min(t.left + t.width / 2 - left, w - 16)) + 'px');
    timer = setTimeout(quiet, 4000);
  };
  const parts = () => {
    const more = document.querySelector('#nav details.nav-more');
    return { more, head: more && more.querySelector('summary'), item: more && more.querySelector('a[href="#/gemerkt"]'), profil: document.querySelector('#tabbar a[href="#/auftritt"]') };
  };
  const draw = () => {
    document.querySelectorAll('#nav .lichtkreis, #tabbar .lichtkreis').forEach((x) => x.classList.remove('lichtkreis'));
    if (!pending) return;
    const { more, head, item, profil } = parts();
    if (head) (more.open ? item : head)?.classList.add('lichtkreis');
    if (profil && location.hash.split('?')[0] !== '#/auftritt') profil.classList.add('lichtkreis');
  };
  const done = () => { pending = false; quiet(); draw(); };

  // Die Leiste wird bei jedem Seitenwechsel neu gezeichnet, der Lichtkreis soll bleiben
  const renderNav = A.renderNav;
  A.renderNav = (path) => {
    renderNav(path); quiet();
    if (path === '/gemerkt' || !A.me || A.me.role !== 'betrieb') pending = false;
    const { more, item } = parts();
    if (more) more.addEventListener('toggle', () => { draw(); if (pending && more.open && shown(item)) say(item, 'Hier ist deine Anfrage', 'links'); else quiet(); });
    draw();
  };

  A.showSaved = () => {
    pending = true;
    // kurz warten, bis die Leiste neu gezeichnet ist
    setTimeout(() => {
      if (!pending) return;
      draw();
      const { more, head, profil } = parts();
      if (shown(profil)) say(profil, 'Deine Anfrage ist jetzt hier. Tipp drauf!', 'oben');
      else if (shown(head) && !more.open) say(head, 'Deine Anfrage ist jetzt hier. Klick drauf!', 'unten');
      else if (!head) { done(); A.toast('Gemerkt'); }
    }, 350);
  };

  // Handy: Eintrag „Gemerkte Anfragen“ auf der Profil-Seite
  A.markSaved = (link) => {
    if (!pending || !link) return;
    link.classList.add('lichtkreis');
    setTimeout(() => { if (shown(link) && shown(document.getElementById('tabbar'))) link.scrollIntoView({ block: 'center' }); }, 400);
  };
})();
