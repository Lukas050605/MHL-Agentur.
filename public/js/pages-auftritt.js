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
      best ? el('span', { class: 'chip green pc-flag' }, typeof best === 'string' ? best : 'Bester Treffer') : null,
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
    abo: ['Mein Abo', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>'],
    partner: ['Partnerprogramm', '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M19 8v6M16 11h6"/>'],
    website: ['Website & Inhalte', '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'],
  };
  const navIcon = (path) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '22'); s.setAttribute('height', '22'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; }; // eigene Konstanten

  const planned = (icon, title, text, note) => el('div', { class: 'card dl-plan' },
    el('span', { class: 'dl-plan-icon' }, navIcon(icon)),
    el('div', { class: 'stack tight' }, el('div', { class: 'row' }, el('h3', {}, title), el('span', { class: 'chip blue' }, 'Geplant')), el('p', {}, text), el('p', { class: 'small muted' }, note)));
  const PLAN_WEB = ['<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', 'Deine kleine Website', 'Eine eigene Seite innerhalb von MHL, mit deinem Portfolio, deinen Bewertungen und deinem Kontaktweg.', 'Abo-Zuordnung und Umfang sind noch offen.'];
  const PLAN_VID = ['<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>', 'Videodrehs & regelmäßige Inhalte', 'Videos für dein Gewerbe und deine Social-Media-Kanäle.', 'Umfang und Drehhäufigkeit sind noch offen.'];

  const BEREICHE = [
    ['mobil', 'Mobile Aufbereitung', '/img/bereich-mobil.jpg', 'Aufbereiter saugt den Innenraum eines Autos, daneben ein Transporter', (c) => c.mobile],
    ['halle', 'Aufbereitung in der Halle', '/img/bereich-halle.jpg', 'Aufbereiter poliert ein Auto in der Halle', (c) => c.workshop],
    ['lack', 'Lackschäden', '/img/bereich-lack.jpg', 'Prüfung eines Lackkratzers mit Lampe', (c) => (c.services || []).includes('lack')],
  ];
  const ICON = {
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
    imagePlus: '<rect x="3" y="6" width="15" height="14" rx="2"/><circle cx="8.5" cy="11" r="1.8"/><path d="M18 16l-4-4-8 8"/><path d="M19 2v6M16 5h6"/>',
    car: '<path d="M5 17h14M6 17l1.5-5h9L18 17M8 12l1-3h6l1 3"/><circle cx="8" cy="17" r="1.5"/><circle cx="16" cy="17" r="1.5"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    web: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };
  const ic = (k, size) => { const s = navIcon(ICON[k]); if (size) { s.setAttribute('width', size); s.setAttribute('height', size); } return s; };

  async function seiteUebersicht(d) {
    const c = d.card, m = A.meta;
    const r = c.rating;
    const pic = c.logo ? el('img', { src: '/api/files/' + c.logo, alt: 'Foto oder Logo' }) : el('span', {}, A.initials(c.name));
    const thumbs = c.gallery.slice(0, 3);
    const canPhoto = !['buero', 'teamleiter'].includes(A.me.team_role);
    return [
      canPhoto ? A.photoPicker({ photo: c.logo, name: c.name, hint: 'JPG oder PNG. Das sehen Kunden in der Suche.', upload: (f) => { const fd = new FormData(); fd.append('purpose', 'work_example'); fd.append('kind', 'logo'); fd.append('files', f); return A.api('POST', '/api/my/company/files', fd, true); }, remove: () => A.api('DELETE', '/api/files/' + c.logo) }) : null,
      d.missing && d.missing.length ? el('div', { class: 'au-open', role: 'status' },
        el('span', { class: 'au-dot', 'aria-hidden': 'true' }),
        el('p', {}, el('b', {}, 'Noch offen: '), d.missing.join(', ').replace(/, ([^,]*)$/, ' und $1') + '.'),
        el('a', { href: '#/profil' }, 'Profil vervollständigen')) : null,
      el('div', { class: 'au-cards' },
        el('section', { class: 'au-card' },
          el('div', { class: 'au-card-head' }, ic('image', 30), el('div', {}, el('h2', {}, 'Portfolio'), el('p', {}, 'Deine Arbeit in Bildern.'))),
          thumbs.length
            ? el('div', { class: 'au-thumbs' }, thumbs.map((f) => el('img', { src: '/api/files/' + f.id, alt: f.label || 'Arbeitsbeispiel', loading: 'lazy' })))
            : el('a', { class: 'au-empty', href: '#/auftritt?seite=portfolio' }, ic('imagePlus', 40), el('b', {}, 'Noch keine Arbeitsbilder'), el('span', {}, 'Fotos und Vorher-nachher-Ergebnisse')),
          el('a', { class: 'btn au-primary', href: '#/auftritt?seite=portfolio' }, thumbs.length ? 'Portfolio bearbeiten' : 'Bilder hochladen')),
        el('section', { class: 'au-card' },
          el('div', { class: 'au-card-head' }, ic('car', 30), el('div', {}, el('h2', {}, 'Profilkarte'))),
          el('div', { class: 'au-mini' }, el('span', { class: 'au-avatar' }, pic),
            el('div', {}, el('b', {}, c.name || 'Dein Name'), el('span', {}, [m.providerTypes[c.provider_type], c.city].filter(Boolean).join(' · ')))),
          el('ul', { class: 'au-list' },
            (c.services || []).slice(0, 2).map((sv, i) => el('li', {}, ic(i ? 'spark' : 'car', 18), A.label('services', sv))),
            el('li', {}, ic('star', 18), r.count ? `${String(r.avg).replace('.', ',')} / 5 · ${r.count === 1 ? '1 Bewertung' : r.count + ' Bewertungen'}` : 'Noch keine Bewertungen')),
          el('a', { class: 'btn au-ghost', href: '#/auftritt?seite=profilkarte' }, 'Profil bearbeiten')),
        el('section', { class: 'au-card' },
          el('div', { class: 'au-card-head' }, ic('star', 30), el('div', {}, el('h2', {}, 'Bewertungen'))),
          r.count
            ? el('div', { class: 'au-rv' }, A.ratingLine(r, true), r.strengths.length ? el('div', { class: 'chips' }, r.strengths.map((x) => el('span', { class: 'chip blue' }, '✓ ' + m.strengths[x.key]))) : null)
            : el('div', { class: 'au-rv' }, el('b', {}, 'Deine erste Bewertung zählt.'), el('span', {}, 'Kunden bewerten dich nach abgeschlossenen Aufträgen.')),
          el('p', { class: 'au-rank' }, d.ranking.position ? `Platz ${d.ranking.position} von ${d.ranking.total} (${m.providerTypes[d.ranking.type]})` : 'Noch kein Rang vorhanden'),
          el('a', { class: 'btn au-ghost', href: '#/auftritt?seite=bewertungen' }, 'Bewertungen ansehen'))),
      el('section', { class: 'more-list' }, el('h2', {}, 'Mehr'), A.moreLinks().map(([h, t]) => el('a', { href: h }, t, el('span', { 'aria-hidden': 'true' }, '→'))), el('button', { class: 'link', type: 'button', onclick: A.logout }, 'Abmelden')),
      el('details', { class: 'more-box' }, el('summary', {}, 'Abo, Partnerprogramm und mehr'), el('div', { class: 'stack' },
      el('a', { class: 'au-strip', href: '#/auftritt?seite=abo' },
        el('span', { class: 'au-strip-icons' }, ic('web', 26)),
        el('span', { class: 'au-strip-text' }, el('b', {}, 'Mein Abo ', el('span', { class: 'chip' }, 'Basis · Exklusiv · B2B')), el('span', {}, 'Keine Provision – ein fester Monatsbetrag')),
        el('span', { class: 'au-strip-more' }, 'Abos ansehen ', ic('arrow', 18))),
      el('a', { class: 'au-strip pp-strip', href: '#/auftritt?seite=partner' },
        el('span', { class: 'au-strip-icons' }, ic('star', 26)),
        el('span', { class: 'au-strip-text' }, el('b', {}, 'Partnerprogramm ', el('span', { class: 'chip green' }, 'Rabatt sichern')), el('span', {}, 'Verkauf das CAR CARE VALU Pflege-Abo und spare bei deinem MHL-Abo')),
        el('span', { class: 'au-strip-more' }, 'Werbe-Link holen ', ic('arrow', 18))),
      el('a', { class: 'au-strip', href: '#/auftritt?seite=website' },
        el('span', { class: 'au-strip-icons' }, ic('web', 26), ic('video', 26)),
        el('span', { class: 'au-strip-text' }, el('b', {}, 'Website & regelmäßige Videos ', el('span', { class: 'chip' }, 'In Planung')), el('span', {}, 'Abo-Umfang noch offen')),
        el('span', { class: 'au-strip-more' }, 'Mehr erfahren ', ic('arrow', 18)))))];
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
      el('section', { class: 'card stack' }, el('div', { class: 'row between' }, el('h2', {}, 'Leistungen & Einsatzgebiet'), el('a', { class: 'dl-edit', href: '#/leistungen' }, 'Leistungen gestalten')),
        A.serviceDetailList(c),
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

  async function seiteAbo() {
    const d = await A.get('/api/my/abo');
    const s = d.subscription;
    const action = (p) => {
      if (s && s.plan_key === p.key) return el('span', { class: 'btn ab-btn current' }, 'Dein aktuelles Abo');
      if (d.request && d.request.plan_key === p.key) return el('span', { class: 'btn ab-btn current' }, 'Angefragt – wir melden uns');
      return el('button', { class: 'btn ab-btn', type: 'button', onclick: async () => { try { await A.post('/api/my/abo-request', { plan_key: p.key }); A.toast(`${p.name} angefragt. Wir melden uns zur Freischaltung.`); A.render(); } catch (e) { A.toast(e.message); } } }, s ? 'Zu ' + p.name + ' wechseln' : p.name + ' anfragen');
    };
    return [
      el('section', { class: 'card stack' }, el('h2', {}, 'Dein Abo'),
        s ? el('p', {}, el('b', {}, s.plan), s.paid ? ' · aktiv' : ' · freigeschaltet, erste Zahlung noch offen', el('span', { class: 'muted' }, ` · seit ${A.date(s.since)}`))
          : d.request ? el('p', {}, 'Angefragt: ', el('b', {}, d.request.name), '. Wir melden uns zur Freischaltung.')
            : el('p', {}, 'Du hast noch kein Abo. In der Gründerphase starten die ersten Betriebe je Bereich kostenlos oder vergünstigt – frag einfach an.'),
        el('p', { class: 'small muted' }, 'Keine Provision: Du zahlst nur dein Abo und behältst deinen ganzen Auftragswert. Über das ', el('a', { href: '#/auftritt?seite=partner' }, 'Partnerprogramm'), ' bekommst du Rabatt darauf.')),
      A.aboCards(d.plans, action)];
  }

  async function seitePartner() {
    const d = await A.get('/api/my/partner');
    return A.partnerPanel(d);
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
    const body = await ({ uebersicht: seiteUebersicht, portfolio: seitePortfolio, bewertungen: seiteBewertungen, profilkarte: seiteProfilkarte, abo: seiteAbo, partner: seitePartner, website: seiteWebsite }[seite])(d, q);
    return el('div', { class: 'au' }, el('div', { class: 'wrap au-inner stack' },
      el('header', { class: 'au-head' },
        el('div', {},
          el('p', { class: 'au-eyebrow' }, 'Dein Dienstleisterbereich'),
          el('h1', {}, seite === 'uebersicht' ? 'Dein Profil' : SEITEN[seite][0]),
          seite === 'uebersicht' ? el('p', { class: 'au-sub' }, 'Zeige deine Arbeit. Gewinne das Vertrauen deiner Kunden.') : null),
        el('a', { class: 'btn au-ghost au-preview', href: '#/firma/' + d.card.id }, ic('eye', 20), 'Profilvorschau')),
      seite === 'uebersicht' ? null : el('nav', { class: 'au-tabs', 'aria-label': 'Dienstleisterbereich' },
        Object.entries(SEITEN).map(([k, [t]]) => el('a', { href: '#/auftritt?seite=' + k, class: k === seite ? 'on' : '', 'aria-current': k === seite ? 'page' : null }, t))),
      ...body));
  });

  // ---------- Bewertung im Auftrag (Kunde) ----------
  const starPick = (name, prefix, label) => el('fieldset', { class: 'star-input' }, el('legend', { class: 'sr' }, label),
    [5, 4, 3, 2, 1].map((n) => [el('input', { type: 'radio', name, value: String(n), id: prefix + n }),
      el('label', { for: prefix + n, title: n + (n === 1 ? ' Stern' : ' Sterne') }, '★', el('span', { class: 'sr' }, n + (n === 1 ? ' Stern' : ' Sterne')))]));
  const okIcon = () => el('span', { class: 'rv-ok', 'aria-hidden': 'true' }, '✓');

  A.reviewBox = (d) => {
    const emp = d.employee;
    if (d.review) return el('div', { class: 'card stack' }, el('h3', {}, 'Deine Bewertung'), A.reviewList([d.review]),
      d.review.employee_stars && emp ? el('div', { class: 'row rv-emp-done' }, A.empAvatar ? A.empAvatar(emp, 'sm') : null,
        el('span', {}, `${emp.name}: `), A.stars(d.review.employee_stars), el('b', {}, ` ${d.review.employee_stars} / 5`)) : null);
    if (!d.can_review) return null;
    const m = A.meta, msg = el('div');
    const r = d.request || {};

    // Links: worum es geht und warum bewertet werden darf
    const summary = el('aside', { class: 'rv-summary' },
      el('div', { class: 'row between' }, el('h3', {}, 'Dein Auftrag'), el('span', { class: 'chip green' }, '● Abgeschlossen')),
      el('div', { class: 'row rv-car' }, el('span', { class: 'rv-car-ic', 'aria-hidden': 'true' }, '🚗'),
        el('div', {}, el('b', {}, r.vehicle || 'Fahrzeug'), el('br'), el('span', { class: 'small muted' }, A.serviceText(r)))),
      emp ? el('p', { class: 'small rv-by' }, '👤 Betreut von ', el('b', {}, emp.name)) : null,
      el('ul', { class: 'rv-checks small' },
        el('li', {}, okIcon(), 'Durchführung beidseitig bestätigt'),
        el('li', {}, okIcon(), 'Zahlung beidseitig bestätigt')),
      el('p', { class: 'small muted' }, '🔒 Pro Auftrag ist eine Bewertung möglich.'));

    // Stärken als antippbare Chips
    const chips = el('fieldset', { class: 'rv-chips' }, el('legend', {}, 'Was lief besonders gut?', el('span', { class: 'legend-hint' }, ' (optional)')),
      el('div', { class: 'chips' }, Object.entries(m.strengths).map(([k, v]) => el('label', { class: 'chip-check' },
        el('input', { type: 'checkbox', name: 'strengths', value: k, 'data-multi': '1' }), el('span', {}, v)))));

    // Eigene Sterne für den Mitarbeiter
    let empBox = null;
    if (emp) {
      const clear = el('button', { class: 'link small', type: 'button', hidden: true }, 'Entfernen');
      const stars = starPick('employee_stars', 'estar', `Sterne für ${emp.name}`);
      stars.addEventListener('change', () => { clear.hidden = false; });
      clear.addEventListener('click', () => { stars.querySelectorAll('input').forEach((i) => { i.checked = false; }); clear.hidden = true; });
      empBox = el('div', { class: 'rv-emp' },
        el('div', { class: 'row' }, A.empAvatar ? A.empAvatar(emp, 'md') : null,
          el('div', {}, el('b', { class: 'rv-emp-q' }, `Wie war die Arbeit von ${emp.name}?`), el('br'), el('span', { class: 'small muted' }, `Eigene Sterne für ${emp.name} · optional`))),
        el('div', { class: 'row between' }, stars, clear));
    }

    const form = el('form', { class: 'rv-form stack', novalidate: true },
      el('h3', {}, 'Wie zufrieden bist du mit dem Betrieb?'),
      starPick('stars', 'star', 'Sterne für den Betrieb'),
      chips,
      A.field('Kommentar zum Betrieb (optional)', el('textarea', { name: 'comment', maxlength: 1000, placeholder: 'Was möchtest du anderen Kunden erzählen?' }), 'Bitte keine Namen oder Kontaktdaten.'),
      empBox,
      msg, el('button', { class: 'btn primary rv-submit', type: 'submit' }, 'Bewertung abgeben'),
      el('p', { class: 'small muted' }, (emp ? `Die Sterne für ${emp.name} zählen nur für seine persönliche Teamkarte. ` : '') + 'Deine Bewertung erscheint ohne deinen Namen. Ein Abo hat keinen Einfluss auf Bewertungen.'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = A.formData(form);
      if (!f.stars) { msg.replaceChildren(A.alert('err', 'Bitte 1 bis 5 Sterne für den Betrieb wählen.')); return; }
      try { await A.post(`/api/orders/${d.order.id}/review`, { stars: Number(f.stars), employee_stars: f.employee_stars ? Number(f.employee_stars) : undefined, strengths: f.strengths || [], comment: f.comment }); A.toast('Danke für deine Bewertung!'); A.render(); }
      catch (e) { msg.replaceChildren(A.alert('err', e.message)); }
    });
    return el('section', { class: 'card rv-card' }, (A.slashTitle ? A.slashTitle('h2', 'Auftrag bewerten') : el('h2', {}, 'Auftrag bewerten')), el('div', { class: 'rv-grid' }, summary, form));
  };
})();
