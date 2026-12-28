'use strict';
// Markiert immer genau das, was als Nächstes zu tun ist: orange umrandet mit einem kleinen Schild daran.
(() => {
  const A = window.App;
  const clear = (x) => { x.classList.remove('next-step'); x.removeAttribute('data-next'); };
  /** Ein Element als nächsten Schritt markieren. Gibt das Element zurück. */
  A.markNext = (x, text = 'Nächster Schritt') => { if (x) { x.classList.add('next-step'); x.setAttribute('data-next', '👉 ' + text); } return x; };
  /** Führt durch ein Formular. steps: [[Element, Text, erledigt?]], der letzte Schritt ist der Absenden-Knopf. */
  A.guide = (root, steps) => {
    let now = null;
    const update = () => {
      const s = steps.find(([x, , done]) => x && !x.hidden && !(done && done())) || steps[steps.length - 1];
      if (s[0] === now) return;
      if (now) clear(now);
      now = s[0]; A.markNext(now, s[1]);
    };
    // erst beim Verlassen eines Feldes weiterspringen, nicht mitten im Tippen
    root.addEventListener('change', update);
    update();
    return update;
  };
})();
