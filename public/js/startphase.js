'use strict';
// „MHL startet bald“: Hinweis für Besucher ohne Konto, solange die Verwaltung die Anmeldung geschlossen hält
(() => {
  const A = window.App, el = A.el, renderNav = A.renderNav;
  A.renderNav = (path) => {
    renderNav(path);
    const old = document.getElementById('startphase');
    if (old) old.remove();
    if (!A.meta || A.meta.signupOpen !== false || A.me) return;
    document.querySelector('header.top').after(el('div', { id: 'startphase', class: 'startphase', role: 'status' }, el('b', {}, 'MHL startet bald. '), 'Schau dich gern schon um. Registrieren und bestellen geht zum Start.'));
  };
})();
