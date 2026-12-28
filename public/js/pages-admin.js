'use strict';
(() => {
  const A = window.App, el = A.el;
  const TABS = { uebersicht: 'Übersicht', anfragen: 'Anfragen', betriebe: 'Betriebe & Nachweise', meldungen: 'Meldungen', auftraege: 'Aufträge & Streitfälle', provisionen: 'Provisionen', partner: 'Abos & Partner', leistungen: 'Eigene Leistungen', einstellungen: 'Einstellungen', protokoll: 'Protokoll' };
  const table = (head, rows) => el('div', { class: 'tablebox' }, el('table', {}, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows)));
  const prompt2 = (title, fields, onOk) => {
    const inputs = fields.map(([name, label, value, attrs]) => [name, attrs && attrs.textarea ? el('textarea', {}, value || '') : A.input(name, value || '', attrs || {}), label]);
    const m = el('div');
    const d = A.dialog(title, [...inputs.map(([, i, l]) => A.field(l, i)), m, el('div', { class: 'row' },
      el('button', { class: 'btn primary', onclick: async () => { const v = Object.fromEntries(inputs.map(([n, i]) => [n, i.value])); try { await onOk(v); d.close(); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, 'Speichern'),
      el('button', { class: 'btn ghost', onclick: () => d.close() }, 'Abbrechen'))]);
  };

  const views = {
    async leistungen() {
      const { services } = await A.get('/api/admin/custom-services');
      const area = { pflege: 'Aufbereitung', lack: 'Lack & Smart Repair' };
      const set = async (key, body) => { try { await A.post('/api/admin/custom-services/' + encodeURIComponent(key), body); A.meta = await A.get('/api/meta'); A.toast('Gespeichert'); A.render(); } catch (e) { A.toast(e.message); } };
      return el('div', { class: 'stack' },
        A.alert('info', 'Diese Kategorien haben Dienstleister selbst angelegt. Sie sind sofort für alle Kunden wählbar. Du kannst sie umbenennen, dem anderen Bereich zuordnen oder ausblenden. Ausgeblendete Kategorien sind nicht mehr wählbar, alte Anfragen behalten ihre Bezeichnung.'),
        services.length ? table(['Bezeichnung', 'Bereich', 'Angelegt von', 'Genutzt von', 'Status', ''], services.map((r) => el('tr', {},
          el('td', {}, el('b', {}, r.label)), el('td', {}, area[r.area]), el('td', {}, r.creator_name || '–', el('br'), el('span', { class: 'small muted' }, r.creator_email || '')),
          el('td', {}, `${r.used_by} Betrieb${r.used_by === 1 ? '' : 'en'}`),
          el('td', {}, el('span', { class: 'chip ' + (r.hidden ? 'err' : 'green') }, r.hidden ? 'Ausgeblendet' : 'Sichtbar')),
          el('td', {}, el('div', { class: 'row' },
            el('button', { class: 'btn ghost sm', onclick: () => prompt2('Umbenennen', [['label', 'Bezeichnung', r.label]], (v) => A.post('/api/admin/custom-services/' + encodeURIComponent(r.key), v).then(async () => { A.meta = await A.get('/api/meta'); })) }, 'Umbenennen'),
            el('button', { class: 'btn ghost sm', onclick: () => set(r.key, { area: r.area === 'lack' ? 'pflege' : 'lack' }) }, '→ ' + area[r.area === 'lack' ? 'pflege' : 'lack']),
            el('button', { class: 'btn ghost sm', onclick: () => set(r.key, { hidden: !r.hidden }) }, r.hidden ? 'Einblenden' : 'Ausblenden'))))))
          : el('div', { class: 'card empty' }, el('p', { class: 'muted' }, 'Noch keine eigenen Leistungen angelegt.')));
    },
    async partner() {
      const [d, { leads }] = await Promise.all([A.get('/api/admin/partner'), A.get('/api/admin/valu')]);
      const msg = el('div');
      const planRows = d.plans.map((p) => el('fieldset', { class: 'stack' }, el('legend', {}, p.name),
        el('div', { class: 'form-grid' },
          A.field('Name', A.input('pn_' + p.key, p.name)),
          A.field('Preis pro Monat in € netto (leer = folgt)', A.input('pp_' + p.key, p.price_cents != null ? String(p.price_cents / 100).replace('.', ',') : '', { inputmode: 'decimal' })),
          A.field('Mindestlaufzeit in Monaten (leer = offen)', A.input('pt_' + p.key, p.min_term_months ?? '', { inputmode: 'numeric' }))),
        A.field('Kurzbeschreibung', A.input('pg_' + p.key, p.tagline)),
        A.field('Leistungen (eine pro Zeile)', el('textarea', { name: 'pf_' + p.key, rows: 5 }, p.features.join('\n'))),
        A.checkbox('pa_' + p.key, 'Buchbar (Preis wird öffentlich angezeigt)', !!p.active)));
      const planForm = el('form', { class: 'card stack', novalidate: true }, el('h3', {}, 'Die drei MHL-Abos für Dienstleister'), ...planRows, el('button', { class: 'btn primary', type: 'submit' }, 'Abos speichern'));
      planForm.addEventListener('submit', async (e) => { e.preventDefault(); const f = A.formData(planForm);
        try { await A.api('PUT', '/api/admin/partner/plans', { plans: d.plans.map((p) => ({ key: p.key, name: f['pn_' + p.key], price: f['pp_' + p.key], active: !!f['pa_' + p.key], tagline: f['pg_' + p.key], features: f['pf_' + p.key], min_term_months: f['pt_' + p.key] })) }); A.toast('Abos gespeichert'); A.render(); } catch (er) { msg.replaceChildren(A.alert('err', er.message)); } });
      const tierRows = [...d.tiers, { min: '', pct: '' }, { min: '', pct: '' }].slice(0, 8).map((t, i) => el('div', { class: 'form-grid' },
        A.field(`Stufe ${i + 1}: ab … aktiven Abo-Kunden`, A.input('tm_' + i, String(t.min), { inputmode: 'numeric' })), A.field('Rabatt in %', A.input('tp_' + i, String(t.pct), { inputmode: 'numeric' }))));
      const tierForm = el('form', { class: 'card stack', novalidate: true }, el('h3', {}, 'Rabattstaffel (Rabatt auf MHL-Abos je aktivem Valu-Kunden)'), el('p', { class: 'small muted' }, 'Leere Zeilen werden ignoriert. Gilt sofort für alle Partner.'), ...tierRows, el('button', { class: 'btn primary', type: 'submit' }, 'Staffel speichern'));
      tierForm.addEventListener('submit', async (e) => { e.preventDefault(); const f = A.formData(tierForm);
        const tiers = tierRows.map((_, i) => ({ min: f['tm_' + i], pct: f['tp_' + i] })).filter((t) => t.min !== '' && t.pct !== '');
        try { await A.api('PUT', '/api/admin/partner/tiers', { tiers }); A.toast('Staffel gespeichert'); A.render(); } catch (er) { msg.replaceChildren(A.alert('err', er.message)); } });
      const act = (id, body) => async () => { try { await A.post(`/api/admin/users/${id}/subscription`, body()); A.toast('Gespeichert'); A.render(); } catch (er) { msg.replaceChildren(A.alert('err', er.message)); } };
      const rows = d.users.map((u) => {
        const sel = A.select('plan_' + u.id, Object.fromEntries(d.plans.map((p) => [p.key, p.name])), u.request ? u.request.plan_key : '', { placeholder: 'Abo wählen', 'aria-label': 'Abo für ' + u.name });
        return el('tr', {},
          el('td', {}, el('b', {}, u.name), el('br'), el('span', { class: 'small muted' }, u.email)),
          el('td', {}, u.role === 'partner' ? 'Vertriebspartner' : 'Dienstleister'),
          el('td', {}, u.referred_by || '–'),
          el('td', {}, u.subscription ? `${u.subscription.plan} · ${u.subscription.paid_at ? 'bezahlt ' + A.date(u.subscription.paid_at) : 'Zahlung offen'}` : 'kein Abo',
            u.request ? [el('br'), el('span', { class: 'chip blue' }, 'Angefragt: ' + u.request.name)] : null),
          el('td', {}, `${u.counting} → ${u.pct} %`),
          el('td', {}, el('div', { class: 'row' },
            u.subscription ? [
              u.subscription.paid_at ? null : el('button', { class: 'btn ghost sm', onclick: act(u.id, () => ({ action: 'paid' })) }, 'Zahlung erhalten'),
              el('button', { class: 'btn danger sm', onclick: act(u.id, () => ({ action: 'end' })) }, 'Abo beenden')]
              : [sel, el('button', { class: 'btn ghost sm', onclick: act(u.id, () => ({ action: 'start', plan_key: sel.value })) }, 'Abo starten'),
                el('button', { class: 'btn primary sm', onclick: act(u.id, () => ({ action: 'start', plan_key: sel.value, paid: true })) }, 'Starten + bezahlt')])));
      });
      const vact = (id, action) => async () => { try { await A.post(`/api/admin/valu/${id}`, { action }); A.toast('Gespeichert'); A.render(); } catch (er) { msg.replaceChildren(A.alert('err', er.message)); } };
      const valuRows = leads.map((l) => el('tr', {},
        el('td', {}, A.date(l.created_at)),
        el('td', {}, el('b', {}, l.name), l.company ? [el('br'), l.company] : null, el('br'), el('span', { class: 'small' }, el('a', { href: 'mailto:' + l.email }, l.email), ' · ', el('a', { href: 'tel:' + l.phone }, l.phone))),
        el('td', {}, `${l.plz} ${l.city}`),
        el('td', {}, `${l.abo} · ${l.rhythm_label} · ${l.vehicles} Fzg.`, l.message ? [el('br'), el('span', { class: 'small muted' }, l.message)] : null),
        el('td', {}, l.referrer ? `${l.referrer} (${l.ref_code})` : '–'),
        el('td', {}, el('span', { class: 'chip ' + (l.status === 'aktiv' && l.paid_at ? 'green' : l.status === 'aktiv' ? 'blue' : ['abgelehnt', 'beendet'].includes(l.status) ? 'err' : '') }, l.status_label)),
        el('td', {}, el('div', { class: 'row' },
          l.status === 'neu' ? [el('button', { class: 'btn primary sm', onclick: vact(l.id, 'aktiv_bezahlt') }, 'Abo + bezahlt'), el('button', { class: 'btn ghost sm', onclick: vact(l.id, 'aktiv') }, 'Abo, Zahlung offen'), el('button', { class: 'btn ghost sm', onclick: vact(l.id, 'abgelehnt') }, 'Kein Abschluss')] : null,
          l.status === 'aktiv' && !l.paid_at ? el('button', { class: 'btn primary sm', onclick: vact(l.id, 'bezahlt') }, 'Zahlung erhalten') : null,
          l.status === 'aktiv' ? el('button', { class: 'btn danger sm', onclick: vact(l.id, 'beendet') }, 'Abo beendet') : null,
          ['abgelehnt', 'beendet'].includes(l.status) ? el('button', { class: 'btn ghost sm', onclick: vact(l.id, 'neu') }, 'Zurücksetzen') : null))));
      return el('div', { class: 'stack' },
        A.alert('info', 'Partner verkaufen das CAR CARE VALU Pflege-Abo und bekommen dafür Rabatt auf ihr MHL-Abo. Ein Valu-Kunde zählt erst, wenn du hier Abschluss und erste Zahlung bestätigt hast. MHL-Abos der Dienstleister trägst du bis zur Online-Zahlung ebenfalls hier ein.'),
        msg,
        el('h3', {}, `CAR CARE VALU – Abo-Anfragen (${leads.length})`),
        leads.length ? table(['Datum', 'Kunde', 'Ort', 'Wunsch', 'Partner', 'Stand', 'Aktionen'], valuRows) : el('p', { class: 'muted' }, 'Noch keine Anfragen über die Valu-Seite.'),
        el('div', { class: 'grid' }, planForm, tierForm),
        el('h3', {}, 'Dienstleister & Vertriebspartner'),
        table(['Name', 'Rolle', 'Geworben von', 'MHL-Abo', 'Aktive Valu-Kunden → Rabatt', 'Aktionen'], rows));
    },
    async uebersicht() {
      const o = await A.get('/api/admin/overview');
      const c = o.commissions;
      const tile = (t, v, s) => el('div', { class: 'card stack' }, el('span', { class: 'small muted' }, t), el('strong', { class: 'eyebrow' }, v), s ? el('span', { class: 'small muted' }, s) : null);
      return el('div', { class: 'stack' },
        o.geo_available ? null : A.alert('warn', 'Keine PLZ-Geodaten importiert: Umkreissuche und Entfernungen sind deaktiviert. Siehe README → „Postleitzahlen importieren“.'),
        el('div', { class: 'grid g4' },
          tile('Offene Anfragen', o.requests_open), tile('Aufträge gesamt', o.orders_total), tile('Streitfälle', o.disputes), tile('Offene Meldungen', o.reports_open)),
        el('h3', {}, 'Provisionen (brutto) nach Status'),
        el('div', { class: 'grid g4' }, Object.entries(c).map(([k, v]) => tile(A.label('commissionStatus', k), A.eur(v.s), `${v.n} Vorgänge`))),
        el('h3', {}, 'Tatsächliche Zahlungseingänge'),
        el('div', { class: 'grid g4' }, tile('Erfasste Zahlungseingänge', A.eur(o.payments_received_cents), 'manuell aus dem Kontoauszug erfasst')),
        A.alert('info', 'Eine erfasste oder in Rechnung gestellte Provision ist noch keine eingegangene Zahlung. Zahlungseingänge werden getrennt erfasst.'));
    },
    async anfragen() {
      const { requests } = await A.get('/api/admin/requests');
      return table(['#', 'Leistung', 'Kunde', 'Ort', 'Status', 'Sichtbar', ''], requests.map((r) => el('tr', {},
        el('td', {}, r.id), el('td', {}, A.serviceText(r), el('br'), el('span', { class: 'small muted' }, `${r.vehicle_make} ${r.vehicle_model}`)), el('td', {}, r.customer_email),
        el('td', {}, `${r.plz} ${r.city}`), el('td', {}, A.statusChip(r.display_status)), el('td', {}, r.hidden ? 'ausgeblendet' : 'ja'),
        el('td', {}, el('a', { href: '#/job/' + r.id }, 'Ansehen'), ' · ', el('button', { class: 'link', onclick: async () => { await A.post(`/api/admin/requests/${r.id}/hide`, { hidden: !r.hidden }); A.render(); } }, r.hidden ? 'einblenden' : 'ausblenden')))));
    },
    async betriebe() {
      const { companies } = await A.get('/api/admin/companies');
      if (!companies.length) return el('div', { class: 'card empty' }, 'Noch keine Betriebe registriert.');
      return el('div', { class: 'stack' }, companies.map((c) => el('div', { class: 'card stack' },
        el('div', { class: 'row between' }, el('h3', {}, c.name || '(ohne Namen)', ' ', el('span', { class: 'small muted' }, c.login_email)), el('div', { class: 'chips' }, c.waiting ? el('span', { class: 'chip warn' }, 'Wartet auf Freigabe') : null, c.paused_reason ? el('span', { class: 'chip err' }, 'Pausiert: ' + c.paused_reason) : null, c.abo ? el('span', { class: 'chip blue' }, 'Abo') : el('span', { class: 'chip ' + (c.pay_ready ? 'green' : '') }, c.pay_ready ? 'Stripe verbunden' : 'Stripe fehlt'), c.strikes ? el('span', { class: 'chip warn' }, `${c.strikes} Absagen in 90 Tagen`) : null,
          c.complete ? el('span', { class: 'chip green' }, 'Profil vollständig') : el('span', { class: 'chip warn' }, 'unvollständig'), c.locked ? el('span', { class: 'chip err' }, 'gesperrt') : null)),
        el('p', { class: 'small' }, `${c.street}, ${c.plz} ${c.city} · ${c.phone} · ${c.vat_mode === 'klein' ? 'Kleinunternehmer' : 'USt-pflichtig'} · ${c.mobile ? 'mobil' : ''} ${c.workshop ? 'Halle/Werkstatt' : ''}`),
        el('p', { class: 'small' }, el('b', {}, 'Selbstauskunft Versicherung: '), c.self_insurance || '–', el('br'), el('b', {}, 'Selbstauskunft Gewerbe: '), c.self_trade || '–'),
        el('div', {}, el('b', {}, 'Hochgeladene Nachweise: '), c.files.length ? c.files.map((f) => el('span', {}, el('a', { href: '/api/files/' + f.id, target: '_blank' }, f.label || f.id), ' ')) : 'keine'),
        el('div', {}, el('b', {}, 'Dokumentierte Prüfungen: '), c.verifications.length ? el('ul', {}, c.verifications.map((v) => el('li', {}, `${v.kind} · ${A.date(v.checked_at)} durch ${v.checked_by_email}: ${v.note}${v.revoked_at ? ' (widerrufen)' : ''} `, v.revoked_at ? null : el('button', { class: 'link', onclick: async () => { await A.post(`/api/admin/verifications/${v.id}/revoke`); A.render(); } }, 'widerrufen')))) : 'keine'),
        el('div', { class: 'row' },
          c.waiting && c.complete ? el('button', { class: 'btn primary sm', onclick: async () => { try { await A.post(`/api/admin/companies/${c.id}/freigabe`, { action: 'freigeben' }); A.toast('Freigeschaltet'); A.render(); } catch (e) { A.toast(e.message); } } }, 'Freischalten') : null,
          c.paused_reason ? el('button', { class: 'btn primary sm', onclick: async () => { try { await A.post(`/api/admin/companies/${c.id}/freigabe`, { action: 'fortsetzen' }); A.render(); } catch (e) { A.toast(e.message); } } }, 'Wieder freigeben')
            : el('button', { class: 'btn ghost sm', onclick: () => prompt2('Betrieb pausieren', [['reason', 'Grund (bekommt der Betrieb per E-Mail)', '']], (v) => A.post(`/api/admin/companies/${c.id}/freigabe`, { action: 'pausieren', ...v })) }, 'Pausieren'),
          el('button', { class: 'btn ghost sm', onclick: () => prompt2('Prüfung dokumentieren', [['kind', 'Art (gewerbe, versicherung, sonstiges)', 'gewerbe'], ['file_id', 'Datei-ID des geprüften Nachweises (optional)', c.files[0] ? c.files[0].id : ''], ['valid_until', 'Gültig bis (JJJJ-MM-TT, optional)', ''], ['note', 'Prüfvermerk: was wurde wie geprüft?', '', { textarea: true }]], (v) => A.post(`/api/admin/companies/${c.id}/verify`, v)) }, 'Nachweis als geprüft dokumentieren'),
          el('button', { class: 'btn danger sm', onclick: async () => { if (confirm(c.locked ? 'Betrieb entsperren?' : 'Betrieb sperren? Er wird sofort abgemeldet.')) { await A.post(`/api/admin/companies/${c.id}/lock`, { locked: !c.locked }); A.render(); } } }, c.locked ? 'Entsperren' : 'Sperren')))));
    },
    async meldungen() {
      const { reports } = await A.get('/api/admin/reports');
      return table(['#', 'Art', 'Ziel', 'Grund', 'Von', 'Status', ''], reports.map((r) => el('tr', {},
        el('td', {}, r.id), el('td', {}, r.target_type), el('td', {}, r.target_type === 'request' ? el('a', { href: '#/job/' + r.target_id }, 'Anfrage #' + r.target_id) : r.target_type === 'company' ? el('a', { href: '#/firma/' + r.target_id }, 'Betrieb #' + r.target_id) : 'Angebot #' + r.target_id),
        el('td', {}, r.reason), el('td', {}, r.reporter_email), el('td', {}, r.status, r.admin_note ? ': ' + r.admin_note : ''),
        el('td', {}, r.status === 'offen' ? el('button', { class: 'link', onclick: () => prompt2('Meldung erledigen', [['note', 'Vermerk', ''], ['hide_target', 'Inhalt ausblenden? (ja/nein)', 'nein']], (v) => A.post(`/api/admin/reports/${r.id}/resolve`, { note: v.note, hide_target: v.hide_target.trim().toLowerCase() === 'ja' })) }, 'Erledigen') : null))));
    },
    async auftraege() {
      const [{ orders }, { withdrawals }] = await Promise.all([A.get('/api/admin/orders'), A.get('/api/admin/widerrufe')]);
      const wd = withdrawals.length ? el('section', { class: 'stack' }, el('h3', {}, 'Widerrufe'), table(['Eingang', 'Auftrag', 'Name', 'Umfang', 'Stand'], withdrawals.map((w) => el('tr', {},
        el('td', {}, A.date(w.received_at)), el('td', {}, w.order_id ? el('a', { href: '#/auftrag/' + w.order_id }, '#' + w.order_id) : `„${w.order_ref}“, bitte zuordnen`), el('td', {}, w.name, el('br'), el('a', { class: 'small', href: 'mailto:' + w.email }, w.email)), el('td', {}, w.part),
        el('td', {}, w.done_at ? 'Erledigt: ' + w.note : el('button', { class: 'link', onclick: () => prompt2('Widerruf erledigt', [['note', 'Was wurde gemacht?', '']], (v) => A.post(`/api/admin/widerrufe/${w.id}/erledigt`, v)) }, 'Als erledigt eintragen')))))) : null;
      return el('div', { class: 'stack' }, wd, el('h3', {}, 'Aufträge'), table(['#', 'Leistung', 'Betrieb', 'Kunde', 'Preis', 'Status', 'Bestätigungen', 'Aktionen'], orders.map((o) => el('tr', {},
        el('td', {}, el('a', { href: '#/auftrag/' + o.id }, o.id)), el('td', {}, A.serviceText(o)), el('td', {}, o.company_name), el('td', {}, o.customer_email),
        el('td', {}, A.eur(o.gross_cents), o.refund_cents ? el('div', { class: 'small' }, 'Erstattet: ' + A.eur(o.refund_cents)) : null),
        el('td', {}, A.statusChip(o.status), o.dispute_reason ? el('div', { class: 'small muted' }, o.dispute_reason) : null),
        el('td', { class: 'small' }, `Betrieb: ${o.provider_paid_cents != null ? A.eur(o.provider_paid_cents) : '–'}`, el('br'), `Kunde: ${o.customer_paid_cents != null ? A.eur(o.customer_paid_cents) : '–'}`, o.deposit_paid_at ? [el('br'), `💳 Anzahlung ${A.eur(o.deposit_cents)}`] : null, o.paid_online_at ? [el('br'), '💳 online bezahlt'] : null),
        el('td', {}, o.deposit_paid_at ? el('div', { class: 'stack' },
          (A.meta.onlinePay || {}).test && o.status === 'fertig_gemeldet' && o.auto_ok && o.auto_due_at && !o.auto_state && !o.paid_online_at ? el('button', { class: 'link', onclick: async (e) => { const b = e.currentTarget; b.disabled = true;
            try { const x = await A.post(`/api/admin/orders/${o.id}/abbuchung-test`); A.toast(x.paid ? 'Der Rest ist abgebucht.' : x.auto_state === 'bank' ? 'Die Bank bearbeitet die Abbuchung noch.' : 'Die Abbuchung hat nicht geklappt. Der Kunde wurde informiert.'); A.render(); } catch (er) { b.disabled = false; A.toast(er.message); } } }, 'Test: Rest jetzt abbuchen') : null,
          ...(['klaerung', 'fertig_gemeldet', 'vergeben', 'in_bearbeitung'].includes(o.status) ? [
            o.status === 'klaerung' ? ['fortsetzen', 'Geklärt, weiterlaufen lassen'] : null,
            ['erstatten', 'Stornieren, alles zurück (auch deine Vermittlung)'], ['nicht_erschienen', 'Betrieb war nicht da: alles zurück, Betrieb zahlt die Vermittlung'], ['abschliessen', 'Ohne weitere Zahlung abschließen']].filter(Boolean).map(([action, t]) =>
            el('button', { class: 'link', onclick: () => prompt2(t, [['note', 'Begründung', '', { textarea: true }]], (v) => A.post(`/api/admin/orders/${o.id}/resolve`, { action, ...v })) }, t)) : []),
          o.paid_online_at && o.status !== 'storniert' ? el('button', { class: 'link', onclick: () => prompt2('Geld an den Kunden zurückzahlen', [['amount', 'Betrag (€)', ''], ['note', 'Grund', '']], (v) => A.post(`/api/admin/orders/${o.id}/refund`, v)) }, 'Teil zurückzahlen') : null)
          : el('div', { class: 'stack' },
          ['klaerung', 'fertig_gemeldet', 'vergeben', 'in_bearbeitung'].includes(o.status) ? el('button', { class: 'link', onclick: () => prompt2('Als durchgeführt & bezahlt bestätigen', [['paid_amount', 'Tatsächlich gezahlter Gesamtpreis (€)', (o.gross_cents / 100).toFixed(2).replace('.', ',')], ['note', 'Klärungsvermerk (Beleg, Rücksprache …)', '', { textarea: true }]], (v) => A.post(`/api/admin/orders/${o.id}/resolve`, { action: 'bestaetigen', ...v })) }, 'Klären: bestätigen') : null,
          ['klaerung', 'fertig_gemeldet', 'vergeben', 'in_bearbeitung'].includes(o.status) ? el('button', { class: 'link', onclick: () => prompt2('Auftrag stornieren', [['note', 'Begründung', '', { textarea: true }]], (v) => A.post(`/api/admin/orders/${o.id}/resolve`, { action: 'stornieren', ...v })) }, 'Klären: stornieren') : null,
          o.status !== 'storniert' ? el('button', { class: 'link', onclick: () => prompt2('Rückerstattung erfassen', [['amount', 'Erstatteter Betrag an den Kunden (brutto, €)', ''], ['note', 'Vermerk', '']], (v) => A.post(`/api/admin/orders/${o.id}/refund`, v)) }, 'Rückerstattung') : null))))));
    },
    async provisionen() {
      const { commissions } = await A.get('/api/admin/commissions');
      return el('div', { class: 'stack' },
        A.meta.commissionEnabled ? null : A.alert('info', 'Die Provision ist derzeit ausgeschaltet (Abo-Modell). Hier stehen nur ältere Provisionen. Einschalten unter „Einstellungen“.'),
        el('div', { class: 'row' }, el('a', { class: 'btn ghost sm', href: '/api/admin/export/commissions.csv' }, 'Abrechnungsübersicht exportieren (CSV)')),
        A.alert('info', 'Die PDF-Rechnung selbst wird noch nicht erzeugt. „Rechnung erstellen“ vergibt eine fortlaufende, eindeutige Rechnungsnummer; die Rechnung schreibst du vorerst in deinem Buchhaltungsprogramm.'),
        table(['#', 'Auftrag', 'Betrieb', 'Berechnet auf', 'Vermittlung', 'USt.', 'Status', 'Rechnung', 'Eingang', 'Aktionen'], commissions.map((k) => el('tr', {},
          el('td', {}, k.id), el('td', {}, el('a', { href: '#/auftrag/' + k.order_id }, k.order_id), el('div', { class: 'small muted' }, A.label('requestStatus', k.order_status))),
          el('td', {}, k.company_name), el('td', {}, A.eur(k.net_cents)), el('td', {}, `${A.eur(k.amount_cents)} (${A.pct(k.rate_bp)})`), el('td', {}, A.eur(k.vat_cents)),
          el('td', {}, A.label('commissionStatus', k.status), k.note ? el('div', { class: 'small muted' }, k.note) : null), el('td', {}, k.invoice_number || '–'), el('td', {}, A.eur(k.paid_cents)),
          el('td', {}, el('div', { class: 'stack' },
            k.status === 'abrechenbar' ? el('button', { class: 'link', onclick: async () => { try { const r = await A.post(`/api/admin/commissions/${k.id}/invoice`); A.toast('Rechnungsnummer ' + r.invoice_number); A.render(); } catch (e) { A.toast(e.message); } } }, 'Rechnung erstellen') : null,
            k.invoice_number && ['rechnung_erstellt', 'klaerung'].includes(k.status) ? el('button', { class: 'link', onclick: () => prompt2('Zahlungseingang erfassen', [['amount', 'Betrag (€)', ((k.amount_cents + k.vat_cents - k.paid_cents) / 100).toFixed(2).replace('.', ',')], ['received_on', 'Eingangsdatum (JJJJ-MM-TT)', new Date().toISOString().slice(0, 10)], ['reference', 'Verwendungszweck / Beleg', k.invoice_number]], (v) => A.post(`/api/admin/commissions/${k.id}/payment`, v)) }, 'Zahlung erfassen') : null,
            !['storniert', 'bezahlt'].includes(k.status) ? el('button', { class: 'link', onclick: () => prompt2('Status ändern', [['status', 'Neuer Status (klaerung, abrechenbar, storniert)', 'klaerung'], ['note', 'Vermerk', '']], (v) => A.post(`/api/admin/commissions/${k.id}/status`, v)) }, 'Status ändern') : null))))));
    },
    async einstellungen() {
      const s = await A.get('/api/admin/settings');
      const pct = A.input('commission_percent', String(s.commission_bp / 100).replace('.', ','), { inputmode: 'decimal' });
      const vat = A.select('agency_vat_bp', { 1900: '19 % (Agentur ist umsatzsteuerpflichtig)', 0: '0 % (Agentur ist Kleinunternehmer)' }, String(s.agency_vat_bp));
      const m = el('div');
      const on = el('input', { type: 'checkbox', checked: s.commission_enabled });
      const op = A.meta.onlinePay || {};
      const payInfo = A.alert(op.enabled ? (op.test ? 'warn' : 'ok') : 'info', el('b', {}, 'Online-Zahlung: '), op.enabled ? (op.test ? 'an, im Testmodus. Es fließt kein echtes Geld.' : 'an. Deine Vermittlung landet automatisch in deinem Stripe-Konto.') : 'aus. Zum Einschalten bei Render STRIPE_SECRET_KEY eintragen.');
      const flip = async () => { try { await A.post('/api/admin/signup', { open: !s.signup_open }); A.meta = await A.get('/api/meta'); A.toast('Gespeichert'); A.render(); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } };
      const start = el('div', { class: 'stack' }, el('h3', {}, 'Startphase'), el('p', {}, s.signup_open ? 'Neue Kunden und Betriebe können sich registrieren.' : '„MHL startet bald“ ist an. Neue Konten sind gesperrt, bestehende Konten funktionieren weiter.'),
        el('div', {}, el('button', { class: 'btn ' + (s.signup_open ? 'ghost' : 'primary'), type: 'button', onclick: flip }, s.signup_open ? 'Auf „MHL startet bald“ stellen' : 'MHL jetzt für alle öffnen')));
      return el('div', { class: 'card pad-lg stack narrow' }, start, payInfo, el('h3', {}, 'Vermittlung für künftige Angebote'),
        el('label', { class: 'check' }, on, el('span', {}, el('b', {}, 'Vermittlung einschalten'), ' – kommt auf den Festpreis des Betriebs oben drauf, der Kunde zahlt sie. Abos erscheinen als „Bald verfügbar“, bis du sie unter „Abos & Partner“ auf buchbar stellst.')),
        A.field('Vermittlung in % vom Festpreis', pct), A.field('Umsatzsteuer auf die Vermittlung', vat),
        A.alert('info', 'Änderungen gelten nur für künftig abgegebene Angebote. Der beim Angebot gezeigte Satz wird gespeichert und gilt für den daraus entstehenden Auftrag.'), m,
        el('button', { class: 'btn primary', onclick: async () => { try { const r = await A.api('PUT', '/api/admin/settings', { commission_percent: pct.value, agency_vat_bp: Number(vat.value), commission_enabled: on.checked }); m.replaceChildren(A.alert('ok', r.note)); A.meta = await A.get('/api/meta'); } catch (e) { m.replaceChildren(A.alert('err', e.message)); } } }, 'Speichern'));
    },
    async protokoll() {
      const { audit } = await A.get('/api/admin/audit');
      return table(['Zeit', 'Nutzer', 'Aktion', 'Objekt', 'Details'], audit.map((a) => el('tr', {}, el('td', {}, a.created_at), el('td', {}, a.email || '–'), el('td', {}, a.action), el('td', {}, `${a.entity} ${a.entity_id ?? ''}`), el('td', {}, a.detail))));
    },
  };

  A.route('/verwaltung', async (_, q) => {
    if (!A.me || A.me.role !== 'admin') return A.page(A.alert('err', 'Kein Zugriff. Dieser Bereich ist nur für die Agentur.'));
    const tab = TABS[q.get('tab')] ? q.get('tab') : 'uebersicht';
    const body = el('div', {}, A.loading());
    views[tab]().then((n) => body.replaceChildren(n)).catch((e) => body.replaceChildren(A.errorBox(e, () => A.render())));
    return A.page(el('div', { class: 'stack' }, el('h1', {}, 'Verwaltung'),
      el('div', { class: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([k, v]) => el('button', { role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', class: k === tab ? 'on' : '', onclick: () => A.go('#/verwaltung?tab=' + k) }, v))),
      body));
  });
})();
