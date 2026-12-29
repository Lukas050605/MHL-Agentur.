'use strict';
// Preisvergleich in der Suche (#/start): Adresse → Postleitzahl, eine Leistung, alle Preise in der Nähe sortiert und gefiltert.
// Preise sind die „ab“-Preise der Betriebe inklusive Vermittlung. Verbindlich ist erst das Angebot.
(() => {
  const A = window.App, el = A.el;
  const STUFEN = [10, 25, 50, 100];
  const SORT = { preis: 'Preis', naehe: 'Entfernung', sterne: 'Bewertung' };
  const ORT = { alle: 'Egal', mobil: 'Kommt zu mir', betrieb: 'Ich bringe es hin' };
  const VORWAHL = { pflege: 'innen', glanz: 'politur', lack: 'lack' };
  const GLANZ = ['politur', 'versiegelung', 'komplett'];
  const km = (d) => d.toLocaleString('de-DE') + ' km';

  // Aus „Himbacher Str. 10, 63694 Limeshain“ wird 63694. Straße und Hausnummer verlassen das Gerät nicht.
  // Ohne Postleitzahl wird nur der Ortsname nachgeschlagen. Ergebnis: { plz } | { orte: [...] } | { fehler }
  A.adresseZuPlz = async (text) => {
    const plz = (String(text).match(/\b\d{5}\b/g) || []).pop();
    if (plz) return { plz };
    const ort = String(text).split(',').pop().trim();
    if (ort.length < 2 || /\d/.test(ort)) return { fehler: 'Bitte gib deine Adresse mit Postleitzahl ein, z. B. 63694 Limeshain.' };
    const { orte } = await A.get('/api/orte?' + new URLSearchParams({ name: ort }));
    if (!orte.length) return { fehler: `„${ort}“ habe ich nicht gefunden. Gib am besten deine Postleitzahl ein.` };
    return orte.length === 1 ? { plz: orte[0].plz } : { orte };
  };

  // Formular mit Feld „plz“ auswerten: weiter mit der Postleitzahl, sonst Ortsauswahl oder Hinweis zeigen
  A.adresseSuchen = async (form, msg, weiter) => {
    try {
      const r = await A.adresseZuPlz(A.formData(form).plz);
      if (r.plz) weiter(r.plz);
      else if (r.orte) msg.replaceChildren(el('div', { class: 'card stack' }, el('b', {}, 'Welchen Ort meinst du?'), el('div', { class: 'radius-quick' }, r.orte.map((o) => el('button', { type: 'button', class: 'rq', onclick: () => weiter(o.plz) }, `${o.plz} ${o.city}`)))));
      else msg.replaceChildren(A.alert('err', r.fehler));
    } catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
  };

  const preisVon = (c, s) => { const d = (c.service_details || {})[s]; return d && d.price_cents ? A.withFee(d.price_cents) : null; };

  A.vergleich = async ({ was, plz, q }) => {
    const parts = await Promise.all((was === 'lack' ? ['lack'] : ['mobil', 'halle']).map((bereich) => A.get('/api/umkreis?' + new URLSearchParams({ plz, bereich, radius: 100 }))));
    const passt = (s) => (was === 'lack' ? A.serviceArea(s) === 'lack' : was === 'glanz' ? GLANZ.includes(s) : A.serviceArea(s) !== 'lack');
    const alle = [...new Map(parts.flatMap((p) => p.companies).map((c) => [c.id, c])).values()].map((c) => ({
      ...c, angebot: c.services.filter(passt),
      kommt: c.mobile && (c.distance_km == null || c.mobile_radius_km == null || c.distance_km <= c.mobile_radius_km),
    })).filter((c) => c.angebot.length && (c.kommt || c.workshop));
    const notices = parts[0].notices, city = parts[0].origin.city, mitKm = !notices.length;

    // Auswahl der Leistung: nur, was hier jemand anbietet. Vorgewählt ist die übliche, sonst die häufigste.
    const zahl = {}; for (const c of alle) for (const s of c.angebot) zahl[s] = (zahl[s] || 0) + 1;
    const leistungen = Object.keys(zahl).sort((a, b) => zahl[b] - zahl[a] || A.label('services', a).localeCompare(A.label('services', b), 'de'));
    const gewaehlt = q.get('leistung');
    const st = {
      leistung: leistungen.includes(gewaehlt) ? gewaehlt : leistungen.includes(VORWAHL[was]) ? VORWAHL[was] : leistungen[0] || '',
      ort: ORT[q.get('ort')] ? q.get('ort') : 'alle', sort: SORT[q.get('sort')] ? q.get('sort') : 'preis', km: STUFEN.includes(Number(q.get('km'))) ? Number(q.get('km')) : 0,
    };
    // Ohne eigene Wahl wächst der Umkreis von allein, bis jemand gefunden ist
    const imOrt = (c) => st.ort === 'alle' || (st.ort === 'mobil' ? c.kommt : c.workshop);
    const kandidaten = () => alle.filter((c) => c.angebot.includes(st.leistung) && imOrt(c));
    const umkreis = () => st.km || STUFEN.slice(1).find((r) => kandidaten().some((c) => c.distance_km <= r)) || 100;
    const anfrage = (extra = {}) => '#/anfrage/neu?' + new URLSearchParams({ was, plz, ...(st.leistung ? { leistung: st.leistung } : {}), ...(st.ort !== 'alle' ? { ort: st.ort } : {}), ...extra });

    const kopf = el('div', { class: 'stack' }), liste = el('div', { class: 'stack', id: 'vgListe' });
    const box = el('section', { class: 'stack vg', id: 'treffer' }, kopf, liste);

    const zeile = (c, preis, marken) => {
      const d = (c.service_details || {})[st.leistung] || {};
      return el('article', { class: 'pcard vg-row' + (marken.includes('Günstigster Preis') ? ' best' : '') },
        el('div', { class: 'vg-main' },
          marken.length ? el('div', { class: 'chips' }, marken.map((t) => el('span', { class: 'chip green' }, t))) : null,
          el('div', { class: 'pc-head' },
            el('span', { class: 'pc-pic' }, c.logo ? el('img', { src: '/api/files/' + c.logo, alt: '', loading: 'lazy' }) : el('span', { class: 'pc-initials', 'aria-hidden': 'true' }, A.initials(c.name))),
            el('div', { class: 'pc-id' }, el('h3', {}, c.name),
              el('p', { class: 'small muted' }, [c.city, c.distance_km != null ? 'ca. ' + km(c.distance_km) + ' entfernt' : null].filter(Boolean).join(' · ')), A.ratingLine(c.rating))),
          el('div', { class: 'chips' }, c.kommt ? el('span', { class: 'chip' }, 'Kommt zu dir') : null, c.workshop ? el('span', { class: 'chip' }, 'Du bringst es hin') : null),
          d.desc ? el('p', { class: 'small muted vg-desc' }, d.desc) : null),
        el('div', { class: 'vg-side' },
          el('div', { class: 'vg-preis' }, el('span', { class: 'small muted' }, A.label('services', st.leistung)),
            preis != null ? el('b', {}, el('small', {}, 'ab '), A.eur(preis)) : el('b', { class: 'ohne' }, 'Preis auf Anfrage'),
            preis != null && A.meta.commissionBp ? el('span', { class: 'small muted' }, 'inkl. Vermittlung') : null),
          el('div', { class: 'vg-knopf' }, el('a', { class: 'btn primary sm', href: anfrage({ betrieb: c.id }) }, !A.me ? 'Anmelden & anfragen' : preis != null ? 'Festpreis anfragen' : 'Preis anfragen'),
            el('a', { class: 'btn ghost sm', href: '#/firma/' + c.id }, 'Ansehen'))));
    };

    const zeichnen = () => {
      const r = umkreis();
      const treffer = kandidaten().filter((c) => c.distance_km == null || c.distance_km <= r).map((c) => ({ c, preis: preisVon(c, st.leistung) }));
      const nachKm = (a, b) => (a.c.distance_km ?? 1e9) - (b.c.distance_km ?? 1e9);
      const nachPreis = (a, b) => (a.preis ?? 1e12) - (b.preis ?? 1e12);
      const note = (x) => (x.c.rating.count ? (12 + x.c.rating.sum) / (3 + x.c.rating.count) : 0); // wie im Ranking gewichtet
      const nachNote = (a, b) => note(b) - note(a);
      const name = (a, b) => a.c.name.localeCompare(b.c.name, 'de');
      const folge = { preis: [nachPreis, nachKm], naehe: [nachKm, nachPreis], sterne: [nachNote, nachPreis, nachKm] }[st.sort];
      treffer.sort((a, b) => { for (const f of [...folge, name]) { const x = f(a, b); if (x) return x; } return 0; });
      const preise = treffer.map((x) => x.preis).filter((p) => p != null).sort((a, b) => a - b), n = treffer.length;
      const nahe = Math.min(...treffer.map((x) => x.c.distance_km ?? Infinity)), beste = Math.max(0, ...treffer.map(note));
      const marken = (x) => (n < 2 ? [] : [
        preise.length > 1 && x.preis === preise[0] ? 'Günstigster Preis' : null,
        Number.isFinite(nahe) && x.c.distance_km === nahe ? 'Am nächsten dran' : null,
        beste && note(x) === beste ? 'Beste Bewertung' : null].filter(Boolean));

      const wahl = (name, label, map, value, attrs) => { const s = A.select('vg_' + name, map, String(value), attrs); if (!attrs) s.querySelector('option[value=""]').remove();
        s.addEventListener('change', () => { st[name] = name === 'km' ? Number(s.value) : s.value; merken(); zeichnen(); document.getElementById('f_vg_' + name)?.focus(); }); return A.field(label, s); };
      const bieten = alle.length;
      kopf.replaceChildren(
        n ? A.fuchsSagt('sucht', preise.length > 1 ? `Gefunden! ${n} Profis, der günstigste fängt bei ${A.eur(preise[0])} an.` : n === 1 ? 'Gefunden! Dieser Profi passt zu deiner Suche.' : `Gefunden! ${n} Profis passen zu deiner Suche.`) : '',
        el('h2', {}, bieten ? 'Preise in deiner Nähe' : 'Hier ist noch kein Profi dabei'),
        ...notices.map((x) => A.alert('info', x)),
        bieten ? el('div', { class: 'card vg-filter' },
          wahl('leistung', 'Leistung', Object.fromEntries(leistungen.map((s) => [s, A.label('services', s)])), st.leistung),
          wahl('ort', 'Wo?', ORT, st.ort),
          mitKm ? wahl('km', 'Umkreis', Object.fromEntries(STUFEN.map((x) => [x, x + ' km'])), r) : null,
          wahl('sort', 'Sortieren nach', mitKm ? SORT : { preis: SORT.preis, sterne: SORT.sterne }, st.sort)) : '',
        bieten ? el('p', { class: 'small muted', role: 'status' }, `${n === 1 ? '1 Profi' : n + ' Profis'} ${mitKm ? `bis ${r} km um ${plz}${city ? ' ' + city : ''}` : 'in der PLZ-Region ' + plz.slice(0, 2)}`,
          preise.length > 2 ? ` · Preise von ${A.eur(preise[0])} bis ${A.eur(preise.at(-1))}, im Schnitt ${A.eur(Math.round(preise.reduce((a, b) => a + b, 0) / preise.length))}` : '') : '');
      liste.replaceChildren(
        ...treffer.map((x) => zeile(x.c, x.preis, marken(x))),
        n > 1 ? el('div', { class: 'card stack all-cta' }, el('b', {}, 'Lieber gleich feste Preise? Einmal anfragen, alle passenden Betriebe können antworten.'), el('div', {}, el('a', { class: 'btn primary', href: anfrage() }, 'Angebote von allen holen'))) : '',
        n ? '' : el('div', { class: 'card stack' }, el('p', {}, bieten ? 'Mit diesen Filtern gibt es gerade keinen Treffer. Vergrößere den Umkreis oder wähl bei „Wo?“ „Egal“.' : 'Stell deine Anfrage trotzdem ein. Sobald ein passender Betrieb dazukommt, kann er dir ein Angebot machen.'), el('div', {}, el('a', { class: 'btn primary', href: anfrage() }, 'Anfrage einstellen'))),
        n ? el('details', { class: 'more-box vg-info' }, el('summary', {}, 'So vergleichen wir'),
          el('div', { class: 'stack small muted' },
            el('p', {}, '„ab“-Preise legen die Betriebe selbst fest. Sie sind der Einstieg für diese Leistung, Größe und Zustand deines Autos können den Preis ändern. Verbindlich ist der Festpreis im Angebot.'),
            el('p', {}, 'Die Reihenfolge richtet sich nur nach dem, was du oben auswählst. Bei gleichem Preis kommt der nähere Betrieb zuerst, Betriebe ohne Preis stehen hinten. Niemand kann sich einen besseren Platz kaufen.'),
            mitKm ? el('p', {}, 'Entfernungen sind Luftlinie zwischen den Postleitzahlen.') : null)) : '',
        el('p', { class: 'small muted' }, (A.me ? '' : 'Anschauen kannst du alles ohne Konto, zum Anfragen meldest du dich an. ') + 'Anfragen kostet nichts. Deine Kontaktdaten bekommt nur der Betrieb, den du beauftragst.'));
    };
    // Filter in die Adresse schreiben: Zurück aus einem Profil landet wieder im selben Vergleich
    const merken = () => { const x = { was, plz, leistung: st.leistung, ort: st.ort, sort: st.sort, ...(st.km ? { km: st.km } : {}) }; history.replaceState(history.state, '', '#/start?' + new URLSearchParams(x)); };
    zeichnen();
    return box;
  };
})();
