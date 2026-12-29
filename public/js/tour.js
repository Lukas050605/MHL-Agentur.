'use strict';
// Mitmach-Tour: Der Fuchs begleitet durch die echten Seiten, wechselt sie selbst, markiert die richtige Stelle und merkt, wenn etwas erledigt ist.
// Er klickt und speichert nie selbst. Alles, was zählt, macht der Nutzer.
// Schritte stehen in pages-tutorial.js. Felder eines Schritts:
//   t Titel, x Erklärung, wo Adresse (Text oder Funktion, die eine Adresse oder null liefert), sonst Ersatzadresse bei null
//   ziel  Stellen zum Markieren, die erste sichtbare zählt: 'css' oder 'css::Text im Element'
//   vorher Stelle, die zuerst angetippt werden muss, wenn das Ziel noch nicht zu sehen ist
//   tun   was genau zu machen ist, ok Muster für den erfolgreichen Aufruf („PUT /api/…“), klick/feld: erledigt beim Antippen/Ausfüllen
//   schon Funktion: ist es schon erledigt? leer Text, wenn es hier noch nichts gibt, echt Warnung: hat echte Folgen
(() => {
  const A = window.App, el = A.el;
  const KEY = 'mhl_tour';
  let T = null; // { liste: [Anleitung], g, i, alle, pause }
  let S = null; // laufender Schritt
  let box = null, ring = null, uhr = null, lauf = 0;

  const merken = () => { try { if (T) sessionStorage.setItem(KEY, JSON.stringify(T)); else sessionStorage.removeItem(KEY); } catch { /* egal */ } };
  const lesen = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } };
  const pfad = (h) => (h || '').split('?')[0];
  // Bei diesen Seiten entscheidet der Teil nach dem Fragezeichen, was zu sehen ist
  const gleich = (a, b) => (/^#\/(auftritt|mitarbeiter|verwaltung)$/.test(pfad(b)) ? a === b : pfad(a) === pfad(b));
  const sichtbar = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const guide = () => A.GUIDES[T.liste[T.g]];
  const schritte = () => A.tourSteps(T.liste[T.g]);

  // Ein Feld wird samt Beschriftung markiert, versteckte Auswahlknöpfe über ihre Gruppe
  const flaeche = (e) => {
    if (!e.matches('input,select,textarea')) return e;
    if (e.type === 'file' && e.id === 'profilbild') return e.closest('.photo-pick') || e;
    if (e.type === 'radio' || (e.type === 'checkbox' && e.dataset.multi)) return e.closest('fieldset') || e.closest('label') || e;
    return e.closest('label') || e;
  };
  const suche = (liste) => {
    const app = document.getElementById('app');
    for (const z of [].concat(liste || [])) {
      const [css, text] = z.split('::');
      for (const e of app.querySelectorAll(css)) {
        if (text && !e.textContent.includes(text)) continue;
        const f = flaeche(e);
        if (sichtbar(f)) return f;
        const zu = f.closest('details:not([open])'); // eingeklappt: aufmachen und zeigen
        if (zu && sichtbar(zu)) { zu.open = true; if (sichtbar(f)) return f; }
      }
    }
    return null;
  };

  // ---------- Anzeige ----------
  const bauen = () => {
    if (box) return;
    ring = el('div', { class: 'tour-ring', 'aria-hidden': 'true', hidden: true });
    box = el('aside', { class: 'tour', 'aria-label': 'Der Fuchs zeigt dir, wie es geht' });
    document.body.append(ring, box);
    document.body.classList.add('tour-an');
    uhr = setInterval(takt, 200);
    window.addEventListener('scroll', ringSetzen, { passive: true }); window.addEventListener('resize', ringSetzen, { passive: true });
  };
  const abbauen = () => {
    clearInterval(uhr); uhr = null;
    window.removeEventListener('scroll', ringSetzen); window.removeEventListener('resize', ringSetzen);
    if (box) box.remove(); if (ring) ring.remove(); box = ring = null;
    document.body.classList.remove('tour-an', 'tour-tippt');
  };
  const ringSetzen = () => {
    if (!ring) return;
    const z = S && S.ziel;
    if (!z || !sichtbar(z) || S.fertig === 'jetzt' || S.weg) { ring.hidden = true; return; }
    const r = z.getBoundingClientRect(), p = 7;
    // nur im freien Bereich zwischen Kopfzeile und Fuchs zeichnen
    const oben = Math.max(r.top - p, 70), unten = Math.min(r.bottom + p, box.lastChild.getBoundingClientRect().top - 4);
    if (unten - oben < 14) { ring.hidden = true; return; }
    ring.hidden = false;
    ring.style.left = Math.max(2, r.left - p) + 'px'; ring.style.top = oben + 'px';
    ring.style.width = Math.min(r.width + 2 * p, document.documentElement.clientWidth - 4) + 'px'; ring.style.height = unten - oben + 'px';
  };
  const hinrollen = () => {
    if (!S || !S.ziel) return;
    const r = S.ziel.getBoundingClientRect(), kopf = 84, schmal = window.innerWidth <= 760, unten = (box ? box.querySelector(schmal ? '.tour-fuchs' : '.tour-blase').getBoundingClientRect().top : window.innerHeight) - 18;
    if (r.top >= kopf && r.bottom <= unten) return;
    const platz = unten - kopf, y = r.height > platz ? kopf + 14 : kopf + (platz - r.height) / 2;
    window.scrollTo({ top: Math.max(0, window.scrollY + r.top - y), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const letzter = () => T.i === schritte().length - 1 && T.g === T.liste.length - 1;
  const zeichnen = () => {
    if (!box || !S) return;
    const g = guide(), alle = schritte(), s = S.s;
    const pose = S.fertig ? 'jubelt' : S.weg ? 'zeigt' : S.leer ? 'sucht' : S.ziel ? 'zeigt' : 'marke';
    if (box.dataset.pose !== pose || !box.firstChild) { box.dataset.pose = pose; box.replaceChildren(el('div', { class: 'tour-fuchs' }, A.fuchsBueste(pose)), el('div', { class: 'tour-blase' })); }
    const inhalt = [];
    if (S.weg) inhalt.push(el('p', {}, 'Du bist gerade auf einer anderen Seite. Schau dich ruhig um, ich warte.'));
    else {
      inhalt.push(el('p', {}, s.x));
      if (S.sperre) inhalt.push(el('p', { class: 'tour-tun' }, S.sperre));
      else if (S.leer) inhalt.push(el('p', { class: 'tour-tun' }, S.leer));
      else if (S.fertig) inhalt.push(el('p', { class: 'tour-ok' }, S.fertig === 'schon' ? '✓ Hast du schon erledigt.' : '✓ Super, erledigt!'));
      else if (S.vorher) inhalt.push(el('p', { class: 'tour-tun' }, '👉 ' + (s.vorherText || 'Tipp zuerst auf die markierte Stelle, dann geht’s hier weiter.')));
      else if (s.tun) inhalt.push(el('p', { class: 'tour-tun' }, '👉 ' + s.tun));
      if (s.echt && !S.fertig && !S.leer && !S.sperre) inhalt.push(el('p', { class: 'tour-echt' }, '⚠️ ' + s.echt));
      if (S.offen) inhalt.push(el('p', { class: 'tour-echt', role: 'alert' }, 'Du hast hier etwas geändert, aber noch nicht gespeichert. Speicher erst oder tipp noch mal auf „Überspringen“.'));
    }
    const knopf = (cls, text, fn) => el('button', { type: 'button', class: 'btn sm ' + cls, onclick: fn }, text);
    const weiter = S.weg ? knopf('primary tour-weiter', 'Zurück zum Schritt', () => zeige())
      : knopf((S.fertig || S.leer || S.sperre || !(s.tun) ? 'primary' : 'ghost') + ' tour-weiter', letzter() ? 'Fertig' : S.fertig || !s.tun || S.leer || S.sperre ? 'Weiter' : 'Überspringen', vor);
    const blase = box.lastChild;
    blase.replaceChildren(
      el('div', { class: 'tour-kopf' }, el('span', {}, `${g.titel} · Schritt ${T.i + 1} von ${alle.length}` + (T.liste.length > 1 ? ` · Bereich ${T.g + 1}/${T.liste.length}` : '')),
        el('button', { type: 'button', class: 'tour-x', 'aria-label': 'Tour beenden', title: 'Tour beenden', onclick: ende }, '✕')),
      el('div', { class: 'tut-bar', 'aria-hidden': 'true' }, alle.map((_s, x) => el('span', { class: x <= T.i ? 'on' : '' }))),
      el('div', { class: 'tour-text', 'aria-live': 'polite' }, el('h2', {}, s.t), ...inhalt),
      el('div', { class: 'tour-knoepfe' }, T.i || T.g ? knopf('ghost', 'Zurück', zurueck) : null,
        S.ziel && !S.weg && S.fertig !== 'jetzt' ? el('button', { type: 'button', class: 'link small tour-zeig', onclick: hinrollen }, 'Stelle zeigen') : null, weiter));
    // Klebende Leisten der Seite (z. B. Speichern) rücken über den Fuchs
    document.body.style.setProperty('--tour-h', Math.round(window.innerHeight - blase.getBoundingClientRect().top) + 'px');
  };

  // ---------- Ablauf ----------
  const OFFEN = /^#\/(start|b2b|partner|abos)$/;
  const darf = (rolle, wo) => {
    const me = A.me && A.me.role_chosen ? A.me.role : '';
    if (!me) return typeof wo === 'string' && OFFEN.test(pfad(wo));
    if (rolle === 'kunde') return me === 'kunde';
    if (rolle === 'betrieb' || rolle === 'mitarbeiter') return me === 'betrieb';
    if (rolle === 'admin') return me === 'admin';
    return true;
  };
  const sperrText = (rolle) => {
    if (A.me) return 'Diesen Bereich gibt es nur mit einem anderen Konto. Ich erklär ihn dir hier trotzdem.';
    const reg = '#/konto?tab=registrieren' + (rolle === 'betrieb' || rolle === 'mitarbeiter' ? '&rolle=betrieb' : rolle === 'kunde' ? '&rolle=kunde' : '');
    return ['Zum Mitmachen brauchst du ein Konto. ', el('a', { href: reg }, 'Kostenlos registrieren'), ' oder ', el('a', { href: '#/konto?tab=anmelden' }, 'anmelden'), '.'];
  };

  const zeige = async () => {
    const nr = ++lauf, s = schritte()[T.i], g = guide();
    merken(); bauen();
    S = { s, ziel: null, seit: Date.now(), hash: null };
    if (s.wo && !darf(g.rolle, s.wo)) { S.sperre = sperrText(g.rolle); S.hash = location.hash; zeichnen(); ringSetzen(); return; }
    let wo = s.wo;
    if (typeof wo === 'function') {
      if (!darf(g.rolle, null)) { S.sperre = sperrText(g.rolle); S.hash = location.hash; zeichnen(); ringSetzen(); return; }
      zeichnen();
      try { wo = await wo(); } catch { wo = null; }
      if (nr !== lauf || !T) return;
      if (!wo) { wo = s.sonst; S.leer = s.leer || 'Hier gibt es bei dir gerade noch nichts.'; }
    }
    S.hash = wo || (S.leer ? null : location.hash);
    if (wo && !gleich(location.hash, wo)) location.hash = wo;
    zeichnen(); ringSetzen();
  };

  const takt = () => {
    if (!T || !S || T.pause) return;
    if (S.sperre || S.weg) { ringSetzen(); return; }
    const app = document.getElementById('app'), laedt = !!app.querySelector(':scope > .wrap > .loading');
    if (laedt) { S.seit = Date.now(); return; }
    if (!S.leer && !S.geprueft && s0(S)) {
      S.geprueft = true;
      try { if (S.s.schon && S.s.schon()) { S.fertig = 'schon'; S.neu = true; } } catch { /* dann eben normal */ }
    }
    const z = S.leer ? null : suche(S.s.ziel), v = !z && !S.leer && S.s.vorher ? suche(S.s.vorher) : null, neu = z || v;
    const fehlt = S.s.ziel && !neu && !S.leer && !S.fertig && Date.now() - S.seit > 2500;
    if (fehlt) { S.leer = S.s.leer || 'Diese Stelle ist bei dir gerade nicht zu sehen. Das kann daran liegen, dass hier noch nichts ansteht.'; S.neu = true; }
    if (neu !== S.ziel || !!v !== !!S.vorher || S.neu) {
      const erst = neu && !S.gerollt; S.ziel = neu; S.vorher = !!v; S.neu = false; zeichnen();
      if (erst) { S.gerollt = true; const n = lauf; setTimeout(() => { if (n === lauf) hinrollen(); }, 420); }
      else if (neu && !S.fertig) setTimeout(hinrollen, 60);
    }
    ringSetzen();
  };
  const s0 = (x) => Date.now() - x.seit > 250; // Seite kurz stehen lassen, bevor geprüft wird

  const erledigt = () => { if (S && !S.fertig && !S.leer && !S.sperre && !S.vorher) { S.fertig = 'jetzt'; S.offen = false; zeichnen(); ringSetzen(); } };
  const vor = () => {
    if (S.s.ok && S.geaendert && !S.fertig && !S.offen) { S.offen = true; S.ziel = null; S.gerollt = false; zeichnen(); return; }
    if (T.i < schritte().length - 1) T.i++;
    else { A.tourMark(T.liste[T.g]); if (T.g < T.liste.length - 1) { T.g++; T.i = 0; } else { schluss(); return; } }
    zeige();
  };
  const zurueck = () => { if (T.i) T.i--; else if (T.g) { T.g--; T.i = schritte().length - 1; } zeige(); };
  const ende = () => { T = null; S = null; lauf++; merken(); abbauen(); if (pfad(location.hash) === '#/tutorial') A.render(); };
  const schluss = () => {
    const viele = T.liste.length > 1, k = T.liste[T.g];
    const rest = viele ? null : A.tourNext(k);
    T = null; S = null; lauf++; merken(); if (ring) ring.hidden = true; clearInterval(uhr); uhr = null;
    box.dataset.pose = 'ende';
    box.replaceChildren(el('div', { class: 'tour-fuchs' }, A.fuchsBueste('jubelt')), el('div', { class: 'tour-blase' },
      el('div', { class: 'tour-text' }, el('h2', {}, viele ? 'Geschafft, du kennst jetzt alles!' : 'Geschafft!'), el('p', {}, viele ? 'Wenn du etwas noch mal sehen willst, findest du mich im Tutorial.' : rest ? `Als Nächstes zeig ich dir gern „${A.GUIDES[rest].titel}“.` : 'Du findest mich jederzeit im Tutorial.')),
      el('div', { class: 'tour-knoepfe' }, el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { ende(); A.go('#/tutorial'); } }, 'Zum Tutorial'),
        el('button', { type: 'button', class: 'btn sm primary tour-weiter', onclick: () => { ende(); if (rest) A.tourStart([rest]); } }, rest ? 'Weitermachen' : 'Schließen'))));
  };

  A.tourStart = (liste, von = {}) => { abbauen(); T = { liste, g: von.g || 0, i: von.i || 0 }; zeige(); };
  A.tourRest = () => T || lesen();
  A.tourWeiter = () => { const t = T || lesen(); if (!t) return; T = { ...t, pause: false }; if (T.g >= T.liste.length || !A.GUIDES[T.liste[T.g]] || T.i >= schritte().length) { ende(); return; } zeige(); };
  A.tourEnde = () => ende();

  // Seitenwechsel: gehört er zum nächsten Schritt, geht es von allein weiter. Sonst wartet der Fuchs.
  window.addEventListener('hashchange', () => {
    if (!T || !S) return;
    const p = pfad(location.hash);
    if (T.pause) return;
    if (p === '#/tutorial') { T.pause = true; merken(); lauf++; abbauen(); return; }
    S.ziel = null; S.gerollt = false; S.seit = Date.now(); ringSetzen();
    if (S.hash && gleich(location.hash, S.hash)) { if (S.weg) { S.weg = false; } S.neu = true; return; }
    const n = schritte()[T.i + 1];
    if (n && !S.sperre && ((typeof n.wo === 'string' && gleich(location.hash, n.wo)) || (n.pfad && n.pfad.test(p)))) {
      T.i++; lauf++; merken();
      S = { s: n, ziel: null, seit: Date.now(), hash: location.hash }; zeichnen(); return;
    }
    if (S.sperre) { S.hash = location.hash; return; }
    S.weg = true; zeichnen();
  });

  // Erledigt? Nur mithören, was die Seite selbst erfolgreich gespeichert hat
  const api = A.api;
  A.api = async (method, url, ...rest) => {
    const r = await api(method, url, ...rest);
    if (method !== 'GET' && S && S.s.ok && !S.weg && S.s.ok.test(method + ' ' + url)) erledigt();
    return r;
  };
  document.addEventListener('click', (e) => { if (S && S.s.klick && !S.vorher && S.ziel && S.ziel.contains(e.target)) erledigt(); }, true);
  for (const art of ['change', 'input']) document.getElementById('app').addEventListener(art, (e) => {
    if (!S || S.weg) return;
    S.geaendert = true;
    if (art === 'change' && S.s.feld && S.ziel && S.ziel.contains(e.target) && (e.target.type === 'checkbox' || e.target.type === 'radio' ? e.target.checked : e.target.value)) erledigt();
  });
  // Handy: Beim Tippen macht sich der Fuchs klein, damit die Tastatur nichts verdeckt
  const tippt = (e) => e.target.matches && e.target.matches('#app input:not([type=radio]):not([type=checkbox]):not([type=file]), #app textarea');
  document.addEventListener('focusin', (e) => { if (box && tippt(e)) document.body.classList.add('tour-tippt'); });
  document.addEventListener('focusout', (e) => { if (tippt(e)) document.body.classList.remove('tour-tippt'); });
  // Nach dem Abmelden ist die Tour vorbei
  const logout = A.logout; A.logout = async () => { ende(); await logout(); };

  // Nach einem Neuladen (z. B. zurück von Stripe) geht es an derselben Stelle weiter
  A.tourLaden = () => { const t = lesen(); if (t && !t.pause && Array.isArray(t.liste) && pfad(location.hash) !== '#/tutorial') {
    T = t; const g = A.GUIDES[t.liste[t.g]], s = g && schritte()[t.i];
    // Auf einer anderen Seite neu geladen: dort bleiben und warten
    if (s && typeof s.wo === 'string' && darf(g.rolle, s.wo) && !gleich(location.hash, s.wo)) { bauen(); S = { s, ziel: null, seit: Date.now(), hash: s.wo, weg: true }; zeichnen(); } else A.tourWeiter();
  } };
})();
