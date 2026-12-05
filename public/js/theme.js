'use strict';
// Hell/Dunkel: früh setzen (vor dem ersten Zeichnen), damit nichts aufblitzt.
// Gespeicherte Wahl gewinnt, sonst Systemeinstellung.
(() => {
  const KEY = 'mhl_theme';
  const get = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const sys = () => (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const apply = (t) => {
    document.documentElement.dataset.theme = t;
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.setAttribute('content', t === 'dark' ? '#0F1417' : '#1F2427');
  };
  apply(get() || sys());
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (!get()) apply(sys()); });
  window.MHLTheme = {
    current: () => document.documentElement.dataset.theme,
    toggle() {
      const next = this.current() === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.add('theme-anim');
      apply(next); try { localStorage.setItem(KEY, next); } catch { /* egal */ }
      setTimeout(() => document.documentElement.classList.remove('theme-anim'), 450);
      return next;
    },
  };
})();
