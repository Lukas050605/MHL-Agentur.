'use strict';
// Auftritt auf MHL: Profilkarte, Portfolio, Bewertungen & Ranking, Dienstleisterbereich
(() => {
  const A = window.App, el = A.el;

  // ---------- Bausteine ----------
  // Sterne als Text mit überlagerter Füllung (halbe Sterne über CSS-Klassen, kein Inline-Style wegen CSP)
  A.stars = (avg, big) => {
    const half = avg == null ? 0 : Math.round(avg * 2);
    return el('span', { class: 'stars r' + half + (big ? ' big' : ''), role: 'img', 'aria-label': avg == null ? 'Noch keine Bewertungen' : `${String(avg).replace('.', ',')} von 5 Sternen` },
      el('span', { class: 'stars-off', 'aria-hidden': 'true' }, '★★★★★'), el('span', { class: 'stars-on', 'aria-hidden': 'true' }, '★★★★★'));
  };
  A.ratingLine = (r, big) => r && r.count
    ? el('span', { class: 'rating' }, A.stars(r.avg, big), el('b', {}, String(r.avg).replace('.', ',') + ' / 5'), el('span', { class: 'muted' }, r.count === 1 ? '1 Kundenbewertung' : r.count + ' Kundenbewertungen'))
    : el('span', { class: 'rating none' }, A.stars(null, big), el('span', { class: 'muted' }, 'Noch keine Bewertungen'));
  A.initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const areaChips = (c) => [
    c.mobile ? el('span', { class: 'chip' }, 'Mobil' + (c.mobile_radius_km ? ` (${c.mobile_radius_km} km)` : '')) : null,
    c.workshop ? el('span', { class: 'chip' }, 'In der Halle') : null,
    (c.services || []).includes('lack') ? el('span', { class: 'chip' }, 'Lackschäden') : null];

  // Profilkarte: erscheint in Suche und Ranking, Klick öffnet das Portfolio
  A.profileCard = (c, { distance_km, best, actions, preview } = {}) => {
    const m = A.meta;
    const pic = c.logo ? el('img', { src: '/api/files/' + c.logo, alt: 'Foto oder Logo von ' + c.name, loading: 'lazy' }) : el('span', { class: 'pc-initials', 'aria-hidden': 'true' }, A.initials(c.name));
    const strengths = (c.rating && c.rating.strengths) || [];
    return el('article', { class: 'pcard' + (best ? ' best' : '') + (preview ? ' preview' : '') },
      best ? el('span', { class: 'chip green pc-flag' }, 'Bester Treffer') : null,
      el('div', { class: 'pc-head' },
        el('span', { class: 'pc-pic' }, pic),
        el('div', { class: 'pc-id' },
          el('h3', {}, c.name || 'Dein Name'),
          el('p', { class: 'small muted' }, [m.providerTypes[c.provider_type] || 'Anbieter', c.city].filter(Boolean).join(' · ') + (distance_km != null ? ` · ca. ${distance_km.toLocaleString('de-DE')} km` : '')),
          A.ratingLine(c.rating))),
      strengths.length ? el('div', { class: 'chips pc-strengths', 'aria-label': 'Stärken laut Kundenbewertungen' }, strengths.map((s) => el('span', { class: 'chip blue' }, '✓ ' + m.strengths[s.key]))) : null,
      el('div', { class: 'chips' }, areaChips(c), (c.services || []).filter((s) => s !== 'lack').slice(0, 3).map((s) => el('span', { class: 'chip' }, A.label('services', s)))),
      actions ? el('div', { class: 'row pc-actions' }, actions) : null);
  };

  const reviewItem = (r) => el('li', { class: 'review' },
    el('div', { class: 'row between' }, A.stars(r.stars), el('span', { class: 'small muted' }, A.date(r.created_at))),
    r.strengths.length ? el('div', { class: 'chips' }, r.strengths.map((k) => el('span', { class: 'chip blue' }, A.meta.strengths[k] || k))) : null,
    r.comment ? el('p', {}, r.comment) : null);
  A.reviewList = (list) => list.length
    ? el('ul', { class: 'reviews' }, list.map(reviewItem))
    : el('p', { class: 'muted' }, 'Noch keine Bewertungen. Bewertungen entstehen nur aus Aufträgen, die über MHL vermittelt und von beiden Seiten bestätigt wurden.');

  const fileImg = (id, alt) => el('img', { src: '/api/files/' + id, alt, loading: 'lazy' });
  A.portfolioBlocks = (c) => [
    c.gallery.length ? el('section', { class: 'card stack' }, el('h2', {}, 'Bilder'),
      el('div', { class: 'gallery' }, c.gallery.map((f) => el('figure', {}, fileImg(f.id, f.label || 'Arbeitsbeispiel von ' + c.name), f.label ? el('figcaption', {}, f.label) : null)))) : null,
    c.before_after.length ? el('section', { class: 'card stack' }, el('h2', {}, 'Vorher – nachher'),
      el('div', { class: 'ba-list' }, c.before_after.map((p) => el('figure', { class: 'ba' },
        el('div', { class: 'ba-pair' },
          el('div', {}, fileImg(p.vorher, 'Vorher' + (p.label ? ': ' + p.label : '')), el('span', { class: 'ba-tag' }, 'Vorher')),
          el('div', {}, fileImg(p.nachher, 'Nachher' + (p.label ? ': ' + p.label : '')), el('span', { class: 'ba-tag after' }, 'Nachher'))),
        p.label ? el('figcaption', {}, p.label) : null)))) : null,
    c.videos.length ? el('section', { class: 'card stack' }, el('h2', {}, 'Videos'),
      el('ul', { class: 'video-links' }, c.videos.map((v) => { let host = ''; try { host = new URL(v.url).hostname.replace(/^www\./, ''); } catch { /* egal */ }
        return el('li', {}, el('a', { href: v.url, target: '_blank', rel: 'noopener noreferrer' }, '▶ ', v.title || 'Video ansehen', ' ', el('span', { class: 'small muted' }, '(' + host + ', öffnet neuen Tab)'))); }))) : null];

  // ---------- Dienstleisterbereich ----------
  const SEITEN = {
    uebersicht: ['Übersicht', '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'],
    portfolio: ['Mein Portfolio', '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'],
    bewertungen: ['Bewertungen & Ranking', '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'],
    profilkarte: ['Meine Profilkarte', '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.5 16c.8-1.6 2-2.4 3.5-2.4s2.7.8 3.5 2.4"/><path d="M14 10h4M14 13h4"/>'],
    website: ['Website & Inhalte', '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'],
  };
  const navIcon = (path) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '22'); s.setAttribute('height', '22'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; }; // eigene Konstanten

  const planned = (icon, title, text, note) => el('div', { class: 'card dl-plan' },
    el('span', { class: 'dl-plan-icon' }, navIcon(icon)),
    el('div', { class: 'stack tight' }, el('div', { class: 'row' }, el('h3', {}, title), el('span', { class: 'chip blue' }, 'Geplant')), el('p', {}, text), el('p', { class: 'small muted' }, note)));
  const PLAN_WEB = ['<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', 'Deine kleine Website', 'Eine eigene Seite innerhalb von MHL, mit deinem Portfolio, deinen Bewertungen und deinem Kontaktweg.', 'Abo-Zuordnung und Umfang sind noch offen.'];
  const PLAN_VID = ['<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>', 'Videodrehs & regelmäßige Inhalte', 'Videos für dein Gewerbe und deine Social-Media-Kanäle.', 'Umfang und Drehhäufigkeit sind noch offen.'];

  async function seiteUebersicht(d) {
    const c = d.card;
    const thumbs = c.gallery.slice(0, 3);
    return [
      el('div', { class: 'dl-over' },
        el('section', { class: 'card stack dl-a-pf' },
          el('div', { class: 'row between' }, el('h2', {}, 'Mein Portfolio'), el('a', { class: 'dl-edit', href: '#/auftritt?seite=portfolio' }, 'Bearbeiten')),
          el('p', { class: 'small muted' }, 'Deine Leistungen, Fotos und Referenzen.'),
          el('div', { class: 'dl-thumbs' }, thumbs.length ? thumbs.map((f) => el('figure', {}, fileImg(f.id, f.label || 'Arbeitsbeispiel'), f.label ? el('figcaption', {}, f.label) : null))
            : [0, 1, 2].map(() => el('a', { class: 'dl-thumb-empty', href: '#/auftritt?seite=portfolio' }, '+ Bild hinzufügen'))),
          el('div', { class: 'chips' }, areaChips(c)),
          el('a', { class: 'btn primary', href: '#/auftritt?seite=portfolio' }, 'Portfolio bearbeiten')),
        el('section', { class: 'card stack dl-a-card' },
          el('h2', {}, 'Deine Profilkarte'),
          A.profileCard(c, { preview: true }),
          el('a', { class: 'btn primary', href: '#/firma/' + c.id }, 'Profil ansehen')),
        el('section', { class: 'card stack dl-a-rank' },
          el('h2', {}, 'Dein Kundenranking'),
          el('div', { class: 'seg', role: 'group', 'aria-label': 'Ranking je Art' }, Object.entries(A.meta.providerTypes).map(([k, v]) =>
            el('a', { href: '#/auftritt?seite=bewertungen&typ=' + k, class: k === d.ranking.type ? 'on' : '' }, v))),
          el('p', {}, el('b', {}, 'Sterne aus Bewertungen abgeschlossener Aufträge.')),
          el('p', { class: 'small muted' }, `Du bist als ${A.meta.providerTypes[d.ranking.type]} gelistet. Bewertungen gelten jeweils für das ausgewählte Profil.`),
          d.ranking.position ? el('p', { class: 'dl-rank' }, el('b', {}, `Platz ${d.ranking.position}`), ` von ${d.ranking.total}`) : el('p', { class: 'dl-rank' }, A.ratingLine(c.rating)))),
      el('div', { class: 'dl-grid two' }, planned(...PLAN_WEB), planned(...PLAN_VID))];
  }

  async function seitePortfolio(d) {
    const c = d.card, m = A.meta;
    const msg = el('div');
    const vids = [...c.videos, { url: '', title: '' }, { url: '', title: '' }].slice(0, 6);
    const vidRows = vids.map((v, i) => el('div', { class: 'form-grid' },
      A.field(`Video ${i + 1}: Titel`, A.input('vt' + i, v.title, { placeholder: 'z. B. Innenraum Golf 7 – vorher/nachher' })),
      A.field(`Video ${i + 1}: Link`, A.input('vu' + i, v.url, { type: 'url', placeholder: 'https://youtube.com/… oder Instagram/TikTok' }))));
    const form = el('form', { class: 'card stack', novalidate: true },
      el('h2', {}, 'Dein Auftritt'),
      A.field('Name deines Auftritts', A.input('name', c.name, { required: true }), 'So erscheinst du in Suche und Ranking.'),
      A.radios('provider_type', m.providerTypes, c.provider_type, 'Du bist …', { einzelperson: 'Du arbeitest allein', team: 'Ihr seid ein kleines Team', unternehmen: 'Betrieb mit Angestellten' }),
      A.field('Über dich und deine Arbeit', el('textarea', { name: 'description', maxlength: 3000 }, c.description || ''), 'Was machst du besonders gut? Welche Fahrzeuge, welche Produkte, seit wann?'),
      el('h3', {}, 'Videos'), el('p', { class: 'small muted' }, 'Links zu deinen Videos, z. B. auf YouTube, Instagram oder TikTok. Sie öffnen sich in einem neuen Tab.'),
      ...vidRows, msg, el('button', { class: 'btn primary', type: 'submit' }, 'Speichern'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = A.formData(form);
      const videos = vids.map((_, i) => ({ title: f['vt' + i] || '', url: (f['vu' + i] || '').trim() })).filter((v) => v.url);
      try { await A.api('PUT', '/api/my/auftritt', { name: f.name, provider_type: f.provider_type, description: f.description, videos }); A.toast('Auftritt gespeichert'); A.render(); }
      catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });

    const del = (id) => async () => { if (!confirm('Bild löschen?')) return; try { await A.api('DELETE', '/api/files/' + id); A.render(); } catch (e) { A.toast(e.message); } };
    const upload = async (kind, files, label, out) => {
      const fd = new FormData(); fd.append('purpose', 'work_example'); fd.append('kind', kind); fd.append('label', label || '');
      for (const f of files) fd.append('files', f);
      try { await A.api('POST', '/api/my/company/files', fd, true); A.toast('Hochgeladen'); A.render(); } catch (e) { out.replaceChildren(A.alert('err', e.message)); }
    };
    const gIn = el('input', { type: 'file', accept: 'image/jpeg,image/png', multiple: true, id: 'up_bild' }); const gLab = A.input('glabel', '', { placeholder: 'z. B. Innenreinigung SUV' }); const gMsg = el('div');
    const vIn = el('input', { type: 'file', accept: 'image/jpeg,image/png', id: 'up_vorher' }); const nIn = el('input', { type: 'file', accept: 'image/jpeg,image/png', id: 'up_nachher' });
    const vLab = A.input('vlabel', '', { placeholder: 'z. B. Polsterreinigung Rücksitz' }); const vMsg = el('div');

    return [
      form,
      el('section', { class: 'card stack' }, el('div', { class: 'row between' }, el('h2', {}, 'Leistungen & Einsatzgebiet'), el('a', { class: 'dl-edit', href: '#/profil' }, 'In den Stammdaten ändern')),
        el('div', { class: 'chips' }, c.services.map((s) => el('span', { class: 'chip' }, A.label('services', s)))),
        el('p', {}, [d.area.mobile ? `Mobil im Umkreis von ${d.area.mobile_radius_km || '?'} km um ${d.area.plz} ${d.area.city}` : null, d.area.workshop ? 'Arbeiten in der eigenen Halle/Werkstatt' : null].filter(Boolean).join(' · ') || 'Noch kein Einsatzgebiet angegeben.')),
      el('section', { class: 'card stack' }, el('h2', {}, 'Bilder (' + c.gallery.length + ' von 12)'), A.photoNotice(),
        el('div', { class: 'form-grid' }, A.field('Bilder auswählen', gIn), A.field('Bildunterschrift (optional)', gLab)),
        el('div', {}, el('button', { class: 'btn ghost', type: 'button', onclick: () => gIn.files.length && upload('bild', gIn.files, gLab.value, gMsg) }, 'Hochladen')), gMsg,
        el('div', { class: 'gallery' }, c.gallery.map((f) => el('figure', {}, fileImg(f.id, f.label || 'Arbeitsbeispiel'), el('figcaption', {}, f.label, ' ', el('button', { class: 'link small', type: 'button', onclick: del(f.id) }, 'löschen')))))),
      el('section', { class: 'card stack' }, el('h2', {}, 'Vorher – nachher (' + c.before_after.length + ' von 6)'),
        el('p', { class: 'small muted' }, 'Zeig den Unterschied: ein Bild vorher, eins nachher, möglichst aus dem gleichen Blickwinkel.'),
        el('div', { class: 'form-grid' }, A.field('Vorher', vIn), A.field('Nachher', nIn), A.field('Beschreibung (optional)', vLab)),
        el('div', {}, el('button', { class: 'btn ghost', type: 'button', onclick: () => {
          if (!vIn.files.length || !nIn.files.length) { vMsg.replaceChildren(A.alert('err', 'Bitte je ein Bild für Vorher und Nachher wählen.')); return; }
          upload('vorher_nachher', [vIn.files[0], nIn.files[0]], vLab.value, vMsg);
        } }, 'Vergleich hochladen')), vMsg,
        el('div', { class: 'ba-list' }, c.before_after.map((p) => el('figure', { class: 'ba' },
          el('div', { class: 'ba-pair' }, el('div', {}, fileImg(p.vorher, 'Vorher'), el('span', { class: 'ba-tag' }, 'Vorher')), el('div', {}, fileImg(p.nachher, 'Nachher'), el('span', { class: 'ba-tag after' }, 'Nachher'))),
          el('figcaption', {}, p.label, ' ', el('button', { class: 'link small', type: 'button', onclick: del(p.vorher) }, 'Vergleich löschen'))))))];
  }

  async function seiteBewertungen(d, q) {
    const m = A.meta, c = d.card;
    const typ = m.providerTypes[q.get('typ')] ? q.get('typ') : d.ranking.type;
    const { ranking } = await A.get('/api/ranking?typ=' + typ);
    return [
      el('section', { class: 'card stack' }, el('h2', {}, 'Deine Bewertungen'),
        el('div', { class: 'dl-score' }, A.ratingLine(c.rating, true)),
        c.rating.strengths.length ? el('div', { class: 'stack tight' }, el('p', { class: 'small muted' }, 'Am häufigsten genannte Stärken:'), el('div', { class: 'chips' }, c.rating.strengths.map((s) => el('span', { class: 'chip blue' }, `✓ ${m.strengths[s.key]} (${s.count}×)`)))) : null,
        A.reviewList(d.reviews)),
      el('section', { class: 'card stack' }, el('h2', {}, 'Ranking'),
        el('div', { class: 'seg', role: 'group', 'aria-label': 'Ranking je Art' }, Object.entries(m.providerTypes).map(([k, v]) => el('a', { href: '#/auftritt?seite=bewertungen&typ=' + k, class: k === typ ? 'on' : '' }, v))),
        ranking.length
          ? el('ol', { class: 'rank-list' }, ranking.map((x) => el('li', { class: x.id === c.id ? 'me' : '' },
            el('span', { class: 'rank-no' }, x.rank + '.'), el('a', { href: '#/firma/' + x.id }, x.name), el('span', { class: 'small muted' }, x.city),
            el('span', { class: 'rank-score' }, A.stars(x.avg), ` ${String(x.avg).replace('.', ',')} (${x.count})`))))
          : el('p', { class: 'muted' }, `In der Kategorie „${m.providerTypes[typ]}“ gibt es noch keine Bewertungen.`),
        el('p', { class: 'small muted' }, 'So entsteht das Ranking: Es zählen nur Sterne aus Aufträgen, die über MHL vermittelt und von beiden Seiten bestätigt wurden. Neben dem Durchschnitt steht immer die Anzahl. Wenige Bewertungen werden vorsichtig gewichtet, damit eine einzelne Bewertung nicht sofort ganz nach oben führt. Ein Abo oder andere Zahlungen haben keinen Einfluss auf Sterne und Ranking.'))];
  }

  async function seiteProfilkarte(d) {
    const c = d.card;
    const inp = el('input', { type: 'file', accept: 'image/jpeg,image/png', id: 'up_logo' }); const out = el('div');
    return [
      el('div', { class: 'dl-grid two' },
        el('section', { class: 'card stack' }, el('h2', {}, 'So sehen Kunden dich'), A.profileCard(c, { preview: true }),
          el('p', { class: 'small muted' }, 'Diese Karte erscheint in der Umkreissuche und im Ranking. Ein Klick öffnet dein vollständiges Portfolio.')),
        el('section', { class: 'card stack' }, el('h2', {}, 'Foto oder Logo'),
          el('p', { class: 'small muted' }, 'Ein freundliches Foto von dir oder dein Logo. JPG oder PNG, höchstens 8 MB. Standortdaten werden entfernt.'),
          A.field('Bild auswählen', inp), out,
          el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: async () => {
            if (!inp.files.length) return;
            const fd = new FormData(); fd.append('purpose', 'work_example'); fd.append('kind', 'logo'); fd.append('files', inp.files[0]);
            try { await A.api('POST', '/api/my/company/files', fd, true); A.toast('Bild gespeichert'); A.render(); } catch (e) { out.replaceChildren(A.alert('err', e.message)); }
          } }, c.logo ? 'Bild ersetzen' : 'Bild hochladen'),
          c.logo ? el('button', { class: 'btn ghost', type: 'button', onclick: async () => { try { await A.api('DELETE', '/api/files/' + c.logo); A.render(); } catch (e) { A.toast(e.message); } } }, 'Entfernen') : null),
          el('h3', {}, 'Stärken auf deiner Karte'),
          el('p', { class: 'small muted' }, 'Kunden kreuzen bei ihrer Bewertung an, was sie besonders gut fanden, z. B. Gründlichkeit oder Zuverlässigkeit. Die drei häufigsten erscheinen automatisch auf deiner Karte. Selbst eintragen kannst du sie nicht, so bleiben sie glaubwürdig.'),
          el('h3', {}, 'Name, Art und Ort'),
          el('p', { class: 'small muted' }, 'Änderst du unter ', el('a', { href: '#/auftritt?seite=portfolio' }, 'Mein Portfolio'), ' und in den ', el('a', { href: '#/profil' }, 'Stammdaten'), '.')))];
  }

  async function seiteWebsite() {
    return [el('div', { class: 'dl-grid two' }, planned(...PLAN_WEB), planned(...PLAN_VID)),
      el('p', { class: 'small muted' }, 'Beides ist in Planung. Wie es ins Abo passt, wie viel enthalten ist und wie oft gedreht wird, steht noch nicht fest. Ein Abo ändert nichts an deinen Sternen und deinem Platz im Ranking.')];
  }

  A.route('/auftritt', async (_, q) => {
    if (!A.me) { A.go('#/konto?tab=anmelden&next=' + encodeURIComponent(location.hash)); return el('div'); }
    if (A.me.role !== 'betrieb') { A.go(A.homeFor()); return el('div'); }
    const seite = SEITEN[q.get('seite')] ? q.get('seite') : 'uebersicht';
    const d = await A.get('/api/my/auftritt');
    const body = await ({ uebersicht: seiteUebersicht, portfolio: seitePortfolio, bewertungen: seiteBewertungen, profilkarte: seiteProfilkarte, website: seiteWebsite }[seite])(d, q);
    return el('div', { class: 'dl' },
      el('div', { class: 'dl-inner' },
        el('nav', { class: 'dl-side', 'aria-label': 'Dienstleisterbereich' },
          el('p', { class: 'dl-side-title' }, 'Dienstleisterbereich'),
          Object.entries(SEITEN).map(([k, [t, ic]]) => el('a', { href: '#/auftritt?seite=' + k, class: k === seite ? 'on' : '', 'aria-current': k === seite ? 'page' : null }, navIcon(ic), el('span', {}, t)))),
        el('div', { class: 'dl-main stack' },
          el('header', { class: 'dl-head' },
            el('div', {}, el('h1', {}, seite === 'uebersicht' ? 'Dein Auftritt auf MHL' : SEITEN[seite][0]),
              seite === 'uebersicht' ? el('p', {}, 'Zeige deine Arbeit. Baue Vertrauen auf. Gewinne neue Kunden.') : null)),
          d.complete ? null : A.alert('warn', 'Damit du Angebote abgeben kannst, fehlen noch Angaben in deinen ', el('a', { href: '#/profil' }, 'Stammdaten'), ' (z. B. Anschrift und Ansprechpartner).'),
          ...body)));
  });

  // ---------- Bewertung im Auftrag (Kunde) ----------
  A.reviewBox = (d) => {
    if (d.review) return el('div', { class: 'card stack' }, el('h3', {}, 'Deine Bewertung'), A.reviewList([d.review]));
    if (!d.can_review) return null;
    const m = A.meta, msg = el('div');
    const form = el('form', { class: 'card stack', novalidate: true },
      el('h3', {}, 'Wie zufrieden warst du?'),
      el('p', { class: 'small muted' }, 'Deine Bewertung erscheint ohne deinen Namen im Profil des Betriebs. Sie hilft anderen Kunden bei der Wahl.'),
      el('fieldset', { class: 'star-input' }, el('legend', {}, 'Sterne'),
        [5, 4, 3, 2, 1].map((n) => [el('input', { type: 'radio', name: 'stars', value: String(n), id: 'star' + n }), el('label', { for: 'star' + n, title: n + ' Sterne' }, '★', el('span', { class: 'sr' }, n + (n === 1 ? ' Stern' : ' Sterne')))])),
      A.checks('strengths', m.strengths, [], 'Was war besonders gut?', '(optional, mehrere möglich)'),
      A.field('Kommentar (optional)', el('textarea', { name: 'comment', maxlength: 1000 }), 'Bitte keine Namen oder Kontaktdaten.'),
      msg, el('button', { class: 'btn primary', type: 'submit' }, 'Bewertung abgeben'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = A.formData(form);
      if (!f.stars) { msg.replaceChildren(A.alert('err', 'Bitte 1 bis 5 Sterne wählen.')); return; }
      try { await A.post(`/api/orders/${d.order.id}/review`, { stars: Number(f.stars), strengths: f.strengths || [], comment: f.comment }); A.toast('Danke für deine Bewertung!'); A.render(); }
      catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });
    return form;
  };
})();
