'use strict';
// Online-Zahlung über Stripe: Bezahlen im Auftrag (Kunde) und eigenes Stripe-Konto verbinden (Betrieb)
(() => {
  const A = window.App, el = A.el;
  // Nur zu Stripe weiterleiten, nie woanders hin
  const toStripe = (url) => { const u = new URL(url); if (u.protocol !== 'https:' || !/(^|\.)stripe\.com$/.test(u.hostname)) throw new Error('Unerwartete Adresse. Bitte versuch es noch einmal.'); location.href = url; };
  const testHint = () => A.alert('warn', el('b', {}, 'Testmodus: '), 'Es fließt kein echtes Geld. Testkarte: 4242 4242 4242 4242, beliebiges Datum in der Zukunft, beliebige Prüfnummer.');

  // Karte im Auftrag für den Kunden, null wenn nicht möglich
  A.payBox = (d) => {
    const o = d.order, p = d.online_pay;
    if (d.role !== 'kunde' || !p || !p.available) return null;
    const done = el('input', { type: 'checkbox' }), msg = el('div');
    const btn = el('button', { class: 'btn primary ns-big', type: 'button', onclick: async () => {
      if (!done.checked) { msg.replaceChildren(A.alert('err', 'Bitte bestätige erst, dass die Arbeit durchgeführt wurde. Stimmt etwas nicht, nutze „Problem melden“.')); return; }
      btn.disabled = true; msg.replaceChildren(el('span', { class: 'small muted' }, 'Sichere Bezahlseite wird geöffnet …'));
      try { const r = await A.post(`/api/orders/${o.id}/pay`, { work_done: true }); if (r.paid) A.render(); else toStripe(r.url); }
      catch (e) { btn.disabled = false; msg.replaceChildren(A.alert('err', e.message)); }
    } }, `${A.eur(o.gross_cents)} online bezahlen`);
    // Zurück von der Bezahlseite: automatisch wieder freigeben
    window.addEventListener('pageshow', () => { btn.disabled = false; msg.replaceChildren(); }, { once: true });
    const box = el('section', { class: 'card ns ns-pay' },
      el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Letzter Schritt'), el('h2', {}, '💳 Online bezahlen'),
        el('p', { class: 'muted' }, 'Du bezahlst sicher über Stripe. Danach ist der Auftrag fertig, du musst nichts weiter bestätigen.')),
      p.test ? testHint() : null,
      el('label', { class: 'check' }, done, el('span', {}, 'Die Arbeit wurde durchgeführt.')), msg, btn);
    A.guide(box, [[done.closest('label'), 'Zuerst bestätigen', () => done.checked], [btn, 'Jetzt bezahlen']]);
    return box;
  };

  // Rückkehr von Stripe
  A.payReturn = async (id) => {
    let r = { paid: false };
    for (let i = 0; i < 4; i++) {
      try { r = await A.post(`/api/orders/${id}/pay/check`); } catch { /* gleich noch einmal */ }
      if (r.paid || r.processing) break;
      await new Promise((ok) => setTimeout(ok, 1500));
    }
    if (r.paid) return A.alert('ok', el('b', {}, 'Danke, deine Zahlung ist da! '), 'Der Auftrag ist abgeschlossen.');
    return A.alert('info', r.processing ? 'Deine Bank bearbeitet die Zahlung noch. Du bekommst eine Meldung, sobald sie da ist. Bitte nicht noch einmal bezahlen.' : 'Die Zahlung ist noch nicht bestätigt. Schau in ein paar Minuten noch einmal hier rein, bevor du es erneut versuchst.');
  };

  A.route('/zahlungen', async () => {
    if (!A.me) { A.go('#/anmelden?next=' + encodeURIComponent('#/zahlungen')); return el('div'); }
    if (A.me.role !== 'betrieb') return A.page(A.alert('err', 'Diese Seite ist für Betriebe.'));
    const s = await A.get('/api/my/zahlungen');
    const msg = el('div');
    const connect = (text) => { const b = el('button', { class: 'btn primary', type: 'button', onclick: async () => { b.disabled = true; try { toStripe((await A.post('/api/my/zahlungen/verbinden')).url); } catch (e) { b.disabled = false; msg.replaceChildren(A.alert('err', e.message)); } } }, text); return b; };
    const dash = () => el('a', { class: 'btn ghost', href: 'https://dashboard.stripe.com/', target: '_blank', rel: 'noopener' }, 'Stripe-Konto öffnen');
    const state = !s.enabled ? [el('h2', {}, 'Bald verfügbar'), el('p', {}, 'Online-Zahlung ist noch nicht eingeschaltet. Bis dahin zahlen Kunden direkt bei dir.')]
      : s.state === 'aktiv' ? [el('h2', {}, '✅ Online-Zahlung ist an'), el('p', {}, 'Nach deiner Fertigmeldung können Kunden sofort online bezahlen. Den Zahlungseingang trägt MHL dann selbst ein.'),
        s.payouts ? null : A.alert('warn', 'Auszahlungen sind noch nicht frei. Schau in deinem Stripe-Konto, was noch fehlt.'), el('div', {}, dash())]
        : s.state === 'pruefung' ? [el('h2', {}, '⏳ Stripe prüft deine Angaben'), el('p', {}, 'Das dauert manchmal ein paar Tage. Fehlt noch etwas, siehst du es bei Stripe.'), msg, el('div', { class: 'row' }, connect('Angaben ergänzen'), dash())]
          : s.state === 'unvollstaendig' ? [el('h2', {}, 'Fast geschafft'), el('p', {}, 'Bei Stripe fehlen noch Angaben. Mach einfach da weiter, wo du aufgehört hast.'), msg, el('div', {}, connect('Bei Stripe weitermachen'))]
            : [el('h2', {}, 'Online-Zahlung einschalten'), el('p', {}, 'Du legst ein eigenes Konto bei Stripe an. Halte deinen Ausweis, deine IBAN und deine Firmendaten bereit.'), msg, el('div', {}, connect('Mit Stripe verbinden'))];
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Online-Zahlung'),
      s.enabled && s.test ? testHint() : null,
      el('section', { class: 'card stack' }, ...state),
      el('section', { class: 'card stack' }, el('h2', {}, 'So funktioniert’s'),
        el('ol', {}, el('li', {}, 'Du meldest den Auftrag fertig.'), el('li', {}, 'Der Kunde bezahlt den Gesamtpreis online an dich.'), el('li', {}, 'Die Vermittlung für MHL wird automatisch abgezogen. Du musst nichts überweisen.'), el('li', {}, 'Stripe zahlt den Rest auf dein Bankkonto aus.')),
        el('p', {}, el('b', {}, 'Kosten: '), 'Stripe zieht für jede Online-Zahlung eine eigene Gebühr von deinem Anteil ab. Die aktuellen Preise stehen bei ', el('a', { href: 'https://stripe.com/de/pricing', target: '_blank', rel: 'noopener' }, 'Stripe'), '. MHL verdient daran nichts.'),
        el('p', { class: 'muted' }, 'Online-Zahlung ist freiwillig. Bar oder per Überweisung geht weiterhin, auch wenn sie eingeschaltet ist.'))));
  });
})();
