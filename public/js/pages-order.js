'use strict';
(() => {
  const A = window.App, el = A.el;
  const STEPS = ['vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'bestaetigt', 'abgeschlossen'];

  A.route('/meine-auftraege', async () => {
    const { orders } = await A.get('/api/my/orders');
    const isB = A.me.role === 'betrieb';
    return A.page(el('div', { class: 'stack' }, el('h1', {}, isB ? 'Meine Aufträge' : 'Meine beauftragten Betriebe'),
      orders.length ? orders.map((o) => el('article', { class: 'card stack' },
        el('div', { class: 'chips' }, A.statusChip(o.status), isB && o.commission ? el('span', { class: 'chip' }, A.label('commissionStatus', o.commission.status)) : null),
        el('h3', {}, A.serviceText(o), ' · ', o.vehicle),
        el('p', { class: 'muted small' }, `${isB ? '' : o.company_name + ' · '}${A.eur(o.gross_cents)} · beauftragt am ${A.date(o.created_at)}`),
        el('div', {}, el('a', { class: 'btn primary sm', href: '#/auftrag/' + o.id }, 'Öffnen'))))
        : el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Noch keine Aufträge.'))));
  });

  A.route('/auftrag/:id', async ({ id }, q) => {
    const back = q && q.get('bezahlt') ? await A.payReturn(id) : null;
    if (back) history.replaceState(null, '', '#/auftrag/' + encodeURIComponent(id));
    const d = await A.get('/api/orders/' + encodeURIComponent(id));
    const o = d.order, off = d.offer, role = d.role;
    const msg = el('div');
    const act = (url, body, ok) => async () => { try { await A.post(url, body ? body() : {}); A.toast(ok); A.render(); } catch (e) { msg.replaceChildren(A.alert('err', e.message)); } };
    const amountInput = () => A.input('amount', (o.gross_cents / 100).toFixed(2).replace('.', ','), { inputmode: 'decimal' });

    const disputeDialog = () => {
      const ta = el('textarea', {}); const m = el('div');
      const dl = A.dialog('Problem melden', [el('p', {}, sec ? 'MHL prüft den Vorgang. Bis zur Klärung wird nichts weiter bezahlt.' : 'Die Agentur prüft den Vorgang manuell. Bis zur Klärung wird keine Vermittlung abgerechnet.'), A.field('Was ist passiert?', ta), m,
        el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: async () => { try { await A.post(`/api/orders/${o.id}/dispute`, { reason: ta.value }); dl.close(); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, 'Meldung senden'), el('button', { class: 'btn ghost', onclick: () => dl.close() }, 'Abbrechen'))]);
    };
    const cancelDialog = () => {
      const ci = d.online_pay && d.online_pay.cancel;
      const rule = !ci ? null : role === 'betrieb' ? `Der Kunde bekommt seine Anzahlung von ${A.eur(d.online_pay.deposit_cents)} komplett zurück. Die Vermittlung trägt dein Betrieb, sie geht von deinem Stripe-Guthaben ab. Ab 2 Absagen in 90 Tagen prüft MHL deinen Betrieb.`
        : ci.free ? `Der Betrieb hat 48 Stunden nicht reagiert. Du bekommst deine ganze Anzahlung von ${A.eur(ci.refund_cents)} zurück.`
          : `Du bekommst ${A.eur(ci.refund_cents)} zurück. MHL behält ${A.eur(ci.keep_cents)} für die Vermittlung. Gesetzliche Rechte bleiben unberührt. Liegt es am Betrieb, nutze stattdessen „Problem melden“.`;
      const ta = el('textarea', {}); const m = el('div');
      const dl = A.dialog('Auftrag stornieren', [rule ? A.alert('warn', rule) : el('p', {}, 'Eine Stornierung ist möglich, solange die Fertigstellung noch nicht gemeldet wurde. Für stornierte Aufträge fällt keine Vermittlung an. Vertragliche Ansprüche zwischen Kunde und Betrieb bleiben davon unberührt.'), A.field('Grund', ta), m,
        el('div', { class: 'row' }, el('button', { class: 'btn danger', onclick: async () => { try { await A.post(`/api/orders/${o.id}/cancel`, { reason: ta.value }); dl.close(); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, 'Verbindlich stornieren'), el('button', { class: 'btn ghost', onclick: () => dl.close() }, 'Zurück'))]);
    };

    const actions = [];
    const sec = !!(d.online_pay && d.online_pay.secured); // online angezahlt: kein Bargeld, Fotos Pflicht
    // Vorher-/Nachher-Fotos: Betrieb lädt hoch, Kunde sieht sie vor der Restzahlung
    const photoRow = (kind) => {
      const l = (o.photos || []).filter((p) => p.kind === kind);
      return l.length ? el('div', { class: 'photos' }, l.map((p) => el('figure', {}, el('a', { href: '/api/files/' + p.id, target: '_blank', rel: 'noopener' }, el('img', { src: '/api/files/' + p.id, alt: kind === 'vorher' ? 'Vorher-Foto' : 'Nachher-Foto', loading: 'lazy' })), el('figcaption', {}, kind === 'vorher' ? 'Vorher' : 'Nachher')))) : null;
    };
    const photoAdd = (kind) => {
      const inp = el('input', { type: 'file', accept: 'image/jpeg,image/png', multiple: true }), m = el('div');
      inp.addEventListener('change', async () => {
        if (!inp.files.length) return;
        const fd = new FormData(); fd.append('kind', kind); for (const f of inp.files) fd.append('photos', f);
        m.replaceChildren(el('span', { class: 'small muted' }, 'Wird hochgeladen …'));
        try { await A.api('POST', `/api/orders/${o.id}/photos`, fd, true); A.toast('📷 Gespeichert'); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); }
      });
      return el('div', { class: 'stack' }, photoRow(kind), A.field(kind === 'vorher' ? '📷 Vorher-Fotos (empfohlen)' : '📷 Nachher-Fotos (Pflicht)', inp, kind === 'vorher' ? 'Dein Beleg für den Zustand vor der Arbeit.' : 'Der Kunde sieht sie, bevor er den Rest bezahlt.'), m);
    };
    const hasAfter = (o.photos || []).some((p) => p.kind === 'nachher');
    // ---------- Betrieb: klarer „Nächster Schritt“ statt loser Knöpfe ----------
    const rv = d.abnahme || {};
    const isMa = rv.team_role === 'mitarbeiter';
    // Mitarbeiter: zur Abnahme melden statt selbst fertig melden
    const reviewBox = () => {
      const note = el('textarea', { rows: 2, maxlength: 1000, placeholder: 'z. B. Fleck auf dem Rücksitz ging nicht ganz raus. Kofferraum zusätzlich gesaugt.' });
      const m = el('div');
      return el('div', { class: 'stack' },
        rv.rework_note ? A.alert('warn', el('b', {}, '🛠️ Nacharbeit: '), rv.rework_note) : null,
        A.field('Hinweis für die Abnahme (optional)', note), m,
        el('button', { class: 'btn primary ns-big', onclick: async () => { try { await A.post(`/api/orders/${o.id}/review-request`, { note: note.value }); A.toast('🔍 Zur Abnahme gemeldet'); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, '🔍 Fertig – zur Abnahme melden'));
    };
    const reworkDialog = () => {
      const ta = el('textarea', { rows: 3 }); const m = el('div');
      const dl = A.dialog('Nacharbeit nötig', [el('p', { class: 'muted' }, 'Was muss noch gemacht werden? Der Mitarbeiter bekommt eine Meldung. Der Kunde sieht das nicht.'), A.field('Was fehlt?', ta), m,
        el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: async () => { try { await A.post(`/api/orders/${o.id}/rework`, { reason: ta.value }); dl.close(); A.toast('🛠️ Zur Nacharbeit zurückgegeben'); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, 'Zurückgeben'), el('button', { class: 'btn ghost', onclick: () => dl.close() }, 'Abbrechen'))]);
    };
    if (role === 'betrieb' && ['vergeben', 'in_bearbeitung', 'fertig_gemeldet'].includes(o.status) && !(o.status === 'fertig_gemeldet' && (o.provider_paid_cents != null || isMa))) {
      const paidState = { v: null }; // null = noch nicht gewählt, true/false
      const amt = amountInput();
      const amtField = A.field('Erhaltener Betrag in €', amt, `Vereinbart waren ${A.eur(o.gross_cents)}${o.fixed_cents != null && o.gross_cents > o.fixed_cents ? ' inklusive Vermittlung' : ''}. Weicht der Betrag ab, trag den tatsächlichen ein.`);
      amtField.hidden = true;
      const pm = el('div');
      const choice = (val, ico, title, sub) => el('button', { type: 'button', class: 'ns-choice', 'aria-pressed': 'false', onclick: (e) => {
        paidState.v = val; pm.replaceChildren();
        e.currentTarget.parentElement.querySelectorAll('.ns-choice').forEach((b) => b.setAttribute('aria-pressed', b === e.currentTarget ? 'true' : 'false'));
        amtField.hidden = !val;
        e.currentTarget.dispatchEvent(new Event('change', { bubbles: true }));
      } }, el('span', { class: 'ns-ico', 'aria-hidden': 'true' }, ico), el('span', {}, el('b', {}, title), el('span', { class: 'small' }, sub)));
      const doneBox = (guided) => {
        if (sec) {
          const add = photoAdd('nachher'), m = el('div');
          const go = el('button', { class: 'btn primary ns-big', onclick: async () => {
            if (!hasAfter) { m.replaceChildren(A.alert('err', 'Bitte lade zuerst mindestens ein Nachher-Foto hoch.')); return; }
            try { await A.post(`/api/orders/${o.id}/report-done`, {}); A.toast('✅ Fertig gemeldet, der Kunde bezahlt jetzt den Rest'); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); }
          } }, '✅ Fertigstellung melden');
          const b = el('div', { class: 'stack' }, add, m, go);
          if (guided) A.guide(b, [[add.querySelector('label') || add, 'Zuerst Foto hochladen', () => hasAfter], [go, 'Jetzt fertig melden']]);
          return b;
        }
        const b = el('div', { class: 'stack' },
        el('p', { class: 'ns-q' }, 'Hat der Kunde schon bezahlt?'),
        el('div', { class: 'ns-choices' }, choice(true, '💶', 'Ja, Geld ist da', 'Bar, Karte oder Überweisung erhalten'), choice(false, '⏳', 'Noch nicht', 'Kunde zahlt später, du bestätigst dann')),
        amtField, pm,
        el('button', { class: 'btn primary ns-big', onclick: async () => {
          if (paidState.v === null) { pm.replaceChildren(A.alert('err', 'Bitte wähle, ob der Kunde schon bezahlt hat.')); return; }
          try { await A.post(`/api/orders/${o.id}/report-done`, { payment_received: paidState.v, amount: amt.value }); A.toast('✅ Fertigstellung gemeldet, der Kunde bestätigt jetzt'); A.render(); }
          catch (e) { pm.replaceChildren(A.alert('err', e.message)); }
        } }, '✅ Fertigstellung melden'));
        if (guided) A.guide(b, [[b.querySelector('.ns-choices'), 'Zuerst auswählen', () => paidState.v !== null], [b.querySelector('.ns-big'), 'Jetzt fertig melden']]);
        return b; };
      let card;
      if (o.status === 'vergeben') {
        const later = el('details', { class: 'ns-later' }, el('summary', {}, isMa ? 'Schon fertig? Direkt zur Abnahme melden' : 'Schon fertig? Direkt Fertigstellung melden'), isMa ? reviewBox() : doneBox());
        card = el('section', { class: 'card ns ns-start' },
          el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Nächster Schritt'), el('h2', {}, '🔧 Mit der Arbeit beginnen'),
            el('p', { class: 'muted' }, o.scheduled_start ? `Termin: ${A.date(o.scheduled_start)}, ${o.scheduled_start.slice(11, 16)} Uhr. Tipp auf „Arbeit beginnen“, sobald du am Auto bist. Der Kunde bekommt eine Meldung.` : 'Tipp auf „Arbeit beginnen“, sobald du am Auto bist. Der Kunde bekommt eine Meldung.')),
          A.markNext(el('button', { class: 'btn primary ns-big', onclick: act(`/api/orders/${o.id}/start`, null, '🔧 Los geht’s! Status: in Bearbeitung') }, 'Arbeit beginnen')),
          sec ? photoAdd('vorher') : null, later);
      } else if (o.status === 'in_bearbeitung' && isMa) {
        card = rv.requested_at
          ? el('section', { class: 'card ns ns-wait' }, el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Abnahme'), el('h2', {}, '⏳ Wartet auf Abnahme'),
            el('p', { class: 'muted' }, `Du hast das Auto am ${A.date(rv.requested_at)} zur Abnahme gemeldet. Dein Teamleiter prüft es und meldet die Fertigstellung.`)))
          : el('section', { class: 'card ns ns-done' }, el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Nächster Schritt'), el('h2', {}, '🔍 Auto fertig? Zur Abnahme melden'),
            el('p', { class: 'muted' }, 'Wenn du fertig bist, meldest du das Auto hier. Dein Teamleiter oder Stationsleiter nimmt es ab und meldet die Fertigstellung.')), reviewBox());
      } else if (o.status === 'in_bearbeitung' && rv.requested_at) {
        const box = el('div', { class: 'stack', hidden: true }, doneBox());
        card = el('section', { class: 'card ns ns-review' },
          el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Abnahme'), el('h2', {}, `🔍 ${rv.by || 'Mitarbeiter'} meldet: Auto fertig`),
            el('p', { class: 'muted' }, `Gemeldet am ${A.date(rv.requested_at)}. Prüf das Auto. Passt alles, nimm es ab und melde die Fertigstellung.`)),
          rv.note ? el('blockquote', { class: 'ns-note' }, rv.note) : null,
          rv.can_approve ? el('div', { class: 'ns-choices' },
            el('button', { type: 'button', class: 'btn primary ns-big', onclick: (e) => { box.hidden = false; e.currentTarget.parentElement.hidden = true; } }, '✅ Abnehmen'),
            el('button', { type: 'button', class: 'btn ghost ns-big', onclick: reworkDialog }, '🛠️ Nacharbeit nötig'))
            : A.alert('info', 'Abnehmen dürfen Inhaber, Verwalter und Teamleiter.'),
          box);
      } else if (o.status === 'in_bearbeitung') {
        card = el('section', { class: 'card ns ns-done' },
          el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Nächster Schritt'), el('h2', {}, '✅ Auftrag fertig melden'),
            el('p', { class: 'muted' }, sec ? 'Wenn alles erledigt ist, lädst du ein Foto hoch und meldest fertig. Danach bezahlt der Kunde den Rest online.' : 'Wenn alles erledigt ist, meldest du hier die Fertigstellung. Danach bestätigt der Kunde Durchführung und Zahlung.')),
          rv.rework_note ? A.alert('warn', el('b', {}, '🛠️ Zur Nacharbeit zurückgegeben: '), rv.rework_note) : null,
          doneBox(true));
      } else if (sec) {
        card = el('section', { class: 'card ns ns-wait' }, el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Fast fertig'), el('h2', {}, d.online_pay.rest_cents ? '⏳ Kunde bezahlt den Rest' : '⏳ Kunde bestätigt'),
          el('p', { class: 'muted' }, d.online_pay.rest_cents ? `Offen sind noch ${A.eur(d.online_pay.rest_cents)}. ${d.online_pay.auto_due ? `Zahlt der Kunde nicht selbst, wird der Rest am ${A.date(d.online_pay.auto_due)} automatisch abgebucht. ` : d.online_pay.auto_state === 'fehlgeschlagen' ? 'Die automatische Abbuchung hat nicht geklappt, der Kunde wurde gebeten, selbst zu bezahlen. ' : ''}Du bekommst eine Meldung, sobald das Geld da ist. Nimm kein Bargeld an.` : 'Es ist schon alles bezahlt. Du musst nichts mehr tun.')));
      } else {
        const a2 = amountInput(); const m2 = el('div');
        card = el('section', { class: 'card ns ns-pay' },
          el('div', { class: 'ns-head' }, el('span', { class: 'ns-step' }, 'Letzter Schritt'), el('h2', {}, '💶 Zahlungseingang bestätigen'),
            el('p', { class: 'muted' }, 'Sobald das Geld vom Kunden da ist, bestätige es hier. Erst wenn beide Seiten bestätigt haben, ist der Auftrag abgeschlossen.')),
          d.online_pay && d.online_pay.company_ready ? A.alert('info', 'Der Kunde kann jetzt online bezahlen. Dann wird das hier von allein erledigt. Bestätige nur, wenn du das Geld bar oder per Überweisung bekommen hast.') : null,
          A.field('Tatsächlich erhaltener Betrag in €', a2), m2,
          el('button', { class: 'btn primary ns-big', onclick: async () => { try { await A.post(`/api/orders/${o.id}/provider-payment`, { amount: a2.value }); A.toast('Zahlungseingang bestätigt'); A.render(); } catch (e) { m2.replaceChildren(A.alert('err', e.message)); } } }, '💶 Zahlung erhalten'));
        if (!(d.online_pay && d.online_pay.company_ready)) A.markNext(card.querySelector('.ns-big'), 'Wenn das Geld da ist');
      }
      actions.push(card);
    }
    const payPhotos = sec && (o.photos || []).length ? el('div', { class: 'stack' }, photoRow('vorher'), photoRow('nachher')) : null;
    const payBox = A.payBox(d, payPhotos);
    if (payBox) actions.push(payBox);
    if (role === 'kunde' && sec && o.status === 'fertig_gemeldet' && !payBox) actions.push(A.alert('info', (d.online_pay.auto_state === 'bank' || d.online_pay.auto_state === 'laeuft' ? 'Der Rest wird gerade automatisch abgebucht. Du musst nichts tun.' : 'Die Restzahlung ist gerade nicht möglich. Bitte versuch es später noch einmal. Zahl nichts bar.')));
    if (role === 'kunde' && !sec && o.status === 'fertig_gemeldet' && o.customer_paid_cents == null) {
      const amt = amountInput(); const done = el('input', { type: 'checkbox' });
      const box = (...kids) => (payBox ? el('details', { class: 'card ns-later' }, el('summary', {}, 'Schon bar oder per Überweisung bezahlt?'), el('div', { class: 'stack' }, ...kids)) : el('div', { class: 'card stack' }, ...kids));
      actions.push(box(el('h3', {}, 'Durchführung und Bezahlung bestätigen'),
        el('label', { class: 'check' }, done, el('span', {}, 'Die Arbeit wurde durchgeführt.')), A.field('Von mir an den Betrieb gezahlter Betrag in €', amt),
        el('button', { class: 'btn primary', onclick: act(`/api/orders/${o.id}/customer-confirm`, () => ({ work_done: done.checked, amount: amt.value }), 'Danke für deine Bestätigung') }, 'Bestätigen')));
    }
    // Seltene Aktionen klein und weiter unten, damit niemand aus Versehen storniert
    const secondary = [];
    const noShow = () => { const ta = el('textarea', {}), m = el('div');
      const dl = A.dialog('Betrieb ist nicht erschienen', [el('p', {}, 'MHL fragt beim Betrieb nach und entscheidet. War er wirklich nicht da, bekommst du deine ganze Anzahlung zurück.'), A.field('Was ist passiert? (Datum und Uhrzeit)', ta), m,
        el('div', { class: 'row' }, el('button', { class: 'btn primary', onclick: async () => { try { await A.post(`/api/orders/${o.id}/nicht-erschienen`, { reason: ta.value }); dl.close(); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, 'Melden'), el('button', { class: 'btn ghost', onclick: () => dl.close() }, 'Abbrechen'))]); };
    if (role === 'kunde' && o.status !== 'storniert') secondary.push(el('a', { class: 'btn ghost sm', href: '#/widerruf?auftrag=' + o.id }, 'Vertrag widerrufen'));
    if (role === 'kunde' && sec && ['vergeben', 'in_bearbeitung'].includes(o.status)) secondary.push(el('button', { class: 'btn ghost sm', onclick: noShow }, 'Betrieb ist nicht erschienen'));
    if (role !== 'admin' && !isMa && ['vergeben', 'in_bearbeitung'].includes(o.status)) secondary.push(el('button', { class: 'btn ghost sm danger-text', onclick: cancelDialog }, 'Auftrag stornieren'));
    if (role !== 'admin' && !['storniert', 'abgeschlossen', 'klaerung'].includes(o.status)) secondary.push(el('button', { class: 'link small', onclick: disputeDialog }, 'Problem melden'));

    const tileC = (who, ok, okText, waitText) => el('div', { class: 'cf-tile ' + (ok ? 'ok' : 'wait') }, el('span', { class: 'cf-ico', 'aria-hidden': 'true' }, ok ? '✓' : '⏳'),
      el('div', {}, el('b', {}, who), el('span', { class: 'small' }, ok ? okText : waitText)));
    const confirmState = el('div', { class: 'cf-grid' },
      tileC(role === 'betrieb' ? 'Du (Betrieb)' : 'Betrieb', o.provider_paid_cents != null, `Zahlung ${A.eur(o.provider_paid_cents)} ${o.paid_online_at ? 'online ' : ''}erhalten`, ['vergeben', 'in_bearbeitung'].includes(o.status) ? 'Noch nicht fertig gemeldet' : 'Zahlungseingang noch offen'),
      tileC(role === 'kunde' ? 'Du (Kunde)' : 'Kunde', o.customer_paid_cents != null, `Durchführung und Zahlung ${A.eur(o.customer_paid_cents)} bestätigt`, o.status === 'fertig_gemeldet' ? 'Bestätigung steht noch aus' : 'Bestätigt nach der Fertigmeldung'));

    const secState = sec && o.status === 'storniert' ? el('div', { class: 'cf-grid' },
      tileC('Anzahlung', true, `${A.eur(d.online_pay.deposit_cents)} bezahlt`, ''),
      tileC('Rückzahlung', true, o.refund_cents ? `${A.eur(o.refund_cents)} gehen zurück an den Kunden` : 'Keine Rückzahlung', ''),
      o.paid_online_at ? null : tileC('Rest', true, 'Entfällt', ''))
      : sec ? el('div', { class: 'cf-grid' },
      tileC('Anzahlung', true, `${A.eur(d.online_pay.deposit_cents)} bezahlt`, ''),
      tileC('Arbeit', !!o.done_reported_at, 'Fertig gemeldet', 'Noch nicht fertig gemeldet'),
      d.online_pay.deposit_cents < o.gross_cents ? tileC('Rest', !!o.paid_online_at, 'Online bezahlt', `${A.eur(d.online_pay.rest_cents)} offen`) : null) : null;
    const cc = d.company_contact, cu = d.customer_contact, k = d.commission;
    return A.page(el('div', { class: 'stack' },
      el('div', { class: 'chips' }, A.statusChip(o.status)),
      el('h1', {}, `Auftrag #${o.id}: ${A.serviceText(d.request)}`),
      el('ol', { class: 'chips', 'aria-label': 'Ablauf' }, STEPS.filter((s) => !sec || s !== 'bestaetigt').map((s) => el('li', { class: 'chip ' + (STEPS.indexOf(s) <= STEPS.indexOf(o.status) ? 'green' : '') }, A.label('requestStatus', s)))),
      o.status === 'klaerung' ? A.alert('warn', el('b', {}, 'In Klärung: '), o.dispute_reason || '', ' Die Agentur meldet sich.') : null,
      o.status === 'storniert' ? A.alert('err', 'Storniert: ', o.cancel_reason || '') : null,
      back, msg,
      role !== 'kunde' ? null : o.status === 'vergeben' ? A.fuchsSagt('jubelt', el('b', {}, 'Glückwunsch, dein Auftrag steht! '), `${o.company_name || d.company_contact.name} ist beauftragt.`)
        : o.status === 'fertig_gemeldet' ? A.fuchsSagt('prueft', el('b', {}, 'Schau genau hin. '), 'Prüf dein Auto in Ruhe. Passt etwas nicht, tipp unten auf „Problem melden“.')
          : ['bestaetigt', 'abgeschlossen'].includes(o.status) ? A.fuchsSagt('jubelt', el('b', {}, 'Glückwunsch, alles erledigt! '), 'Viel Freude mit deinem Auto.') : null,
      el('div', { class: 'layout' },
        el('div', { class: 'main stack' },
          actions.length ? el('div', { class: 'stack' }, ...actions) : null,
          el('div', { class: 'card stack' }, el('h2', {}, 'Vereinbarung'),
            el('p', { class: 'small muted' }, `Vertrag zwischen Kunde und ${cc.name}. Die MHL Agentur hat vermittelt und ist nicht Vertragspartei.`),
            el('div', { class: 'facts' },
              el('span', {}, el('b', {}, 'Gesamtpreis: '), A.eur(o.gross_cents)),
              el('span', {}, el('b', {}, 'Festpreis des Betriebs: '), A.eur(o.fixed_cents ?? o.gross_cents), off.provider_vat_bp ? ` inkl. ${A.pct(off.provider_vat_bp)} USt.` : ' (Kleinunternehmer)'),
              o.fixed_cents != null && o.gross_cents > o.fixed_cents ? el('span', {}, el('b', {}, `Vermittlung MHL (${A.pct(o.commission_bp)}): `), A.eur(o.gross_cents - o.fixed_cents)) : null,
              el('span', {}, el('b', {}, 'Ort: '), off.location === 'mobil' ? 'Mobil beim Kunden' : 'Beim Betrieb'),
              el('span', {}, el('b', {}, 'Termin: '), off.appointment), el('span', {}, el('b', {}, 'Dauer: '), off.duration),
              off.location === 'mobil' ? el('span', {}, el('b', {}, 'Anfahrt: '), off.travel_included ? 'im Preis enthalten' : off.travel_note) : null,
              el('span', {}, el('b', {}, 'Beauftragt am: '), A.date(o.created_at))),
            el('p', {}, el('b', {}, 'Leistungsumfang: '), off.scope),
            off.extras ? el('p', {}, el('b', {}, 'Zusatzleistungen nur nach Absprache: '), off.extras) : null,
            o.refund_cents ? A.alert('info', `${sec ? 'Zurück an den Kunden' : 'Erfasste Rückerstattung'}: ${A.eur(o.refund_cents)}`) : null),
          A.employeeBox ? A.employeeBox(d) : null,
          A.orderExtras(d),
          (o.photos || []).length && !(payBox && payPhotos) ? el('div', { class: 'card stack' }, el('h2', {}, 'Vorher und nachher'), photoRow('vorher'), photoRow('nachher')) : null,
          el('div', { class: 'card stack' }, el('h2', {}, sec ? 'Bezahlung' : 'Bestätigungen'), secState || confirmState),
          A.officeBox(d),
          secondary.length ? el('div', { class: 'row ns-secondary' }, ...secondary) : null,
          A.reviewBox ? A.reviewBox(d) : null,
          el('div', { class: 'card stack' }, el('h3', {}, 'Anfrage'), A.requestFacts(d.request), A.requestDetails(d.request))),
        el('aside', { class: 'stack' },
          el('div', { class: 'card stack' }, el('h3', {}, 'Ausführender Betrieb'),
            el('p', {}, el('b', {}, cc.name), el('br'), cc.contact_person, el('br'), cc.street, el('br'), `${cc.plz} ${cc.city}`),
            cc.workshop_address ? el('p', { class: 'small' }, 'Halle/Werkstatt: ', cc.workshop_address) : null,
            el('p', {}, el('a', { href: 'tel:' + cc.phone }, cc.phone), el('br'), el('a', { href: 'mailto:' + cc.email }, cc.email))),
          cu ? el('div', { class: 'card stack' }, el('h3', {}, 'Kunde'), cu.photo ? el('img', { class: 'cu-photo', src: '/api/files/' + cu.photo, alt: 'Profilbild von ' + cu.name }) : null, el('p', {}, el('b', {}, cu.name), el('br'), cu.address || '(keine genaue Anschrift angegeben)', el('br'), `${cu.plz} ${cu.city}`),
            el('p', {}, cu.phone ? el('a', { href: 'tel:' + cu.phone }, cu.phone) : 'kein Telefon angegeben', el('br'), el('a', { href: 'mailto:' + cu.email }, cu.email)),
            el('p', { class: 'small muted' }, 'Diese Daten dürfen nur für diesen Auftrag verwendet werden.')) : null,
          role === 'betrieb' && (o.paid_online_at || sec) ? A.payoutBox(o.id) : null,
          k ? el('div', { class: 'card calc stack' }, el('h3', {}, o.fixed_cents != null ? 'Vermittlung an MHL' : 'Provision'),
            el('div', {}, el('span', {}, 'Status'), el('b', {}, A.label('commissionStatus', k.status))),
            el('div', {}, el('span', {}, o.fixed_cents != null ? 'Dein Festpreis' : 'Netto-Auftragswert'), el('b', {}, A.eur(k.net_cents))),
            el('div', {}, el('span', {}, 'Satz (gespeichert)'), el('b', {}, A.pct(k.rate_bp))),
            el('div', {}, el('span', {}, 'Betrag'), el('b', {}, A.eur(k.amount_cents))),
            k.vat_bp ? el('div', {}, el('span', {}, `USt. ${A.pct(k.vat_bp)}`), el('b', {}, A.eur(k.vat_cents))) : null,
            k.invoice_number ? el('div', {}, el('span', {}, 'Rechnung'), el('b', {}, k.invoice_number)) : null,
            el('p', { class: 'small muted' }, sec ? (k.status === 'storniert' ? 'Der Kunde hat sein Geld zurück, es fällt keine Vermittlung an.' : 'Schon mit der Anzahlung abgezogen, du musst nichts überweisen.') : k.status === 'voraussichtlich' ? (o.fixed_cents != null ? 'Der Kunde zahlt sie mit dem Gesamtpreis an dich. ' : '') + 'Fällig wird sie erst, wenn beide Seiten Durchführung und Bezahlung bestätigt haben.' : (o.paid_online_at ? 'Schon bei der Online-Zahlung abgezogen, du musst nichts überweisen. ' : '') + 'Die Rechnung der Agentur erhältst du gesondert.')) : null))));
  });

  // ---------- Fertiger Auftrag fürs Büro: Auftragsbogen und Exporte für Lexware Office, sevDesk & Co. ----------
  A.officeBox = (d) => {
    const o = d.order, rv = d.abnahme || {}, of = d.office;
    if (d.role !== 'betrieb' || !of || rv.team_role === 'mitarbeiter') return null;
    const done = ['fertig_gemeldet', 'bestaetigt', 'abgeschlossen'].includes(o.status);
    const settings = () => {
      if (!of.can_edit) return null;
      const on = el('input', { type: 'checkbox', checked: of.export });
      const mail = A.input('office_email', of.email || '', { type: 'email', placeholder: 'z. B. buero@deinbetrieb.de oder deine Beleg-E-Mail aus sevDesk' });
      const m = el('div');
      return el('details', { class: 'ns-later' }, el('summary', {}, '⚙️ Einstellungen fürs Büro'),
        el('div', { class: 'stack' }, el('label', { class: 'check' }, on, el('span', {}, 'Fertigen Auftrag fürs Büro anbieten (Auftragsbogen und CSV-Exporte)')),
          A.field('E-Mail vom Büro (optional)', mail, 'Damit „Ans Büro schicken“ die richtige Adresse vorschlägt.'), m,
          el('div', {}, el('button', { class: 'btn ghost sm', type: 'button', onclick: async () => { try { await A.api('PUT', '/api/my/office-settings', { office_export: on.checked, office_email: mail.value }); A.toast('Gespeichert'); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, 'Speichern'))));
    };
    if (!of.export) return of.can_edit ? el('section', { class: 'card stack' }, el('h2', {}, '🗂️ Fertiger Auftrag fürs Büro'), el('p', { class: 'small muted' }, 'Ist ausgeschaltet.'), settings()) : null;
    if (!done) return el('section', { class: 'card stack of-box' }, el('h2', {}, '🗂️ Fertiger Auftrag fürs Büro'),
      el('p', { class: 'small muted' }, 'Sobald die Fertigstellung gemeldet ist, bekommst du hier den Auftragsbogen und die Daten für Lexware Office, sevDesk & Co.'), settings());
    const summary = `Fertiger Auftrag MHL-${o.id}: ${A.serviceText(d.request)} · ${d.request.vehicle}\nKunde: ${d.customer_contact ? d.customer_contact.name : ''}\nBetrag: ${A.eur(o.provider_paid_cents ?? o.gross_cents)}\nAuftragsbogen und CSV-Dateien liegen im MHL-Dienstleisterbereich unter Auftrag #${o.id}.`;
    return el('section', { class: 'card stack of-box' },
      el('div', { class: 'row between' }, el('h2', {}, '🗂️ Fertiger Auftrag fürs Büro'), rv.approved_by ? el('span', { class: 'chip green' }, `✓ abgenommen von ${rv.approved_by}`) : null),
      el('p', { class: 'small muted' }, 'Für die Rechnung und Buchhaltung: Auftragsbogen als PDF für die Belege, Kunde und Auftrag als CSV-Datei. Lexware Office und sevDesk importieren CSV-Dateien, die Spalten ordnest du beim Import einmal per Auswahl zu.'),
      el('div', { class: 'of-actions' },
        el('a', { class: 'of-act-btn', href: `#/auftrag/${o.id}/bogen` }, el('span', { class: 'of-act-ico' }, '📄'), el('span', {}, el('b', {}, 'Auftragsbogen'), el('span', { class: 'small' }, 'Drucken oder als PDF speichern'))),
        el('a', { class: 'of-act-btn', href: `/api/orders/${o.id}/export?type=auftrag`, download: `MHL-${o.id}-Auftrag.csv` }, el('span', { class: 'of-act-ico' }, '📊'), el('span', {}, el('b', {}, 'Auftrag als CSV'), el('span', { class: 'small' }, 'Netto, USt., Brutto, Leistung'))),
        el('a', { class: 'of-act-btn', href: `/api/orders/${o.id}/export?type=kunde`, download: `MHL-${o.id}-Kunde.csv` }, el('span', { class: 'of-act-ico' }, '👤'), el('span', {}, el('b', {}, 'Kunde als CSV'), el('span', { class: 'small' }, 'Für den Kontakt-Import'))),
        el('a', { class: 'of-act-btn', href: `mailto:${encodeURIComponent(of.email || '')}?subject=${encodeURIComponent(`Fertiger Auftrag MHL-${o.id}`)}&body=${encodeURIComponent(summary)}` }, el('span', { class: 'of-act-ico' }, '✉️'), el('span', {}, el('b', {}, 'Ans Büro schicken'), el('span', { class: 'small' }, of.email ? of.email : 'E-Mail-Programm öffnen')))),
      el('p', { class: 'small muted' }, 'Tipp: Den Auftragsbogen als PDF kannst du in Lexware Office und sevDesk als Beleg hochladen oder an deine Beleg-E-Mail-Adresse schicken.'),
      settings());
  };

  A.route('/auftrag/:id/bogen', async ({ id }) => {
    const d = await A.get('/api/orders/' + encodeURIComponent(id));
    const o = d.order, off = d.offer, r = d.request, cc = d.company_contact, cu = d.customer_contact || {}, rv = d.abnahme || {};
    const fixed = o.fixed_cents ?? o.gross_cents, vat = fixed - o.net_cents;
    const row = (k, v) => el('tr', {}, el('th', {}, k), el('td', {}, v || '–'));
    return el('div', { class: 'bogen-page' },
      el('div', { class: 'bogen-tools no-print' }, el('a', { class: 'btn ghost sm', href: '#/auftrag/' + o.id }, '← Zurück zum Auftrag'), el('button', { class: 'btn primary sm', type: 'button', onclick: () => window.print() }, '🖨️ Drucken / als PDF speichern')),
      el('article', { class: 'bogen' },
        el('header', {}, el('div', {}, el('h1', {}, 'Auftragsbogen'), el('p', {}, `Auftrag MHL-${o.id}`)),
          el('div', { class: 'bogen-firm' }, el('b', {}, cc.name), el('br'), cc.street, el('br'), `${cc.plz} ${cc.city}`, el('br'), cc.phone, el('br'), cc.email)),
        el('section', {}, el('h2', {}, 'Kunde'), el('p', {}, el('b', {}, cu.name || ''), el('br'), cu.address || '', el('br'), `${cu.plz || ''} ${cu.city || ''}`, el('br'), [cu.phone, cu.email].filter(Boolean).join(' · '))),
        el('section', {}, el('h2', {}, 'Auftrag'), el('table', {},
          row('Leistung', A.serviceText(r)), row('Fahrzeug', r.vehicle), row('Leistungsumfang', off.scope),
          row('Ausführungsort', off.location === 'mobil' ? 'Mobil beim Kunden' : 'Im Betrieb'),
          row('Termin', o.scheduled_start ? `${A.date(o.scheduled_start)}, ${o.scheduled_start.slice(11, 16)}–${(o.scheduled_end || '').slice(11, 16)} Uhr` : off.appointment),
          row('Beauftragt am', A.date(o.created_at)), row('Fertig gemeldet am', o.done_reported_at ? A.date(o.done_reported_at) : ''),
          row('Ausgeführt von', d.employee ? d.employee.name : ''), row('Abgenommen von', rv.approved_by ? `${rv.approved_by}${rv.approved_at ? ' am ' + A.date(rv.approved_at) : ''}` : ''))),
        el('section', {}, el('h2', {}, 'Betrag'), el('table', { class: 'bogen-sum' },
          row('Netto', A.eur(o.net_cents)), row(off.provider_vat_bp ? `USt. ${A.pct(off.provider_vat_bp)}` : 'USt.', off.provider_vat_bp ? A.eur(vat) : 'keine (Kleinunternehmer, § 19 UStG)'),
          o.gross_cents > fixed ? [row('Festpreis', A.eur(fixed)), row(`Vermittlung MHL (${A.pct(o.commission_bp)})`, A.eur(o.gross_cents - fixed))] : null,
          el('tr', { class: 'total' }, el('th', {}, 'Gesamtpreis'), el('td', {}, A.eur(o.gross_cents))),
          row('Zahlung erhalten', o.provider_paid_cents != null ? A.eur(o.provider_paid_cents) : 'noch offen'))),
        el('footer', {}, el('p', {}, 'Dieser Auftragsbogen ist ein Leistungsnachweis und keine Rechnung. Die Rechnung erstellst du in deinem Buchhaltungsprogramm.'),
          el('div', { class: 'bogen-sign' }, el('span', {}, 'Abnahme / Unterschrift'), el('span', {}, 'Datum')))));
  });
})();
