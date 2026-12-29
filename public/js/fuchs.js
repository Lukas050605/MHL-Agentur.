'use strict';
// Der MHL-Fuchs: eine Figur, feste Farben und Kleidung, mehrere Posen.
// A.fuchs(pose, { groesse, label }) gibt ein fertiges Bild zurück. Bewegung steht in fuchs.css (aus bei „Bewegung reduzieren“).
// Posen: marke (Arme verschränkt), hallo, zeigt, sucht, prueft, jubelt. Nur Kopf: A.fuchsKopf().
(() => {
  const A = window.App;
  const NS = 'http://www.w3.org/2000/svg';
  let nr = 0;

  // ---------- Bausteine (nur eigene Konstanten, keine Fremddaten) ----------
  const K = '#0B0A09'; // Aussenkante
  const line = (d, w, c, x = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${x}/>`;
  // Fläche mit schwarzer Kante und orangem Lichtrand wie im Logo
  const teil = (d, fill, rand, u) => `<path d="${d}" fill="${K}" stroke="${K}" stroke-width="10" stroke-linejoin="round"/><path d="${d}" fill="${fill}" stroke="${rand || `url(#${u}r)`}" stroke-width="3.6" stroke-linejoin="round"/>`;

  // Hand: Handgelenk bei 0/0, Finger zeigen nach oben
  const hand = (art, x, y, rot, spiegel, u) => {
    const f = { // Finger als Striche
      offen: ['M-11 -30L-17 -52', 'M0 -34L-1 -60', 'M11 -30L15 -53', 'M-14 -14L-31 -25'],
      zeigt: ['M-9 -28L-11 -60', 'M-13 -13L-31 -22'],
      daumen: ['M-10 -11L-35 -9'],
      faust: [],
    }[art];
    const fell = `url(#${u}f)`;
    const ballen = 'M-17 -6C-23 -22 -17 -39 0 -39C17 -39 23 -22 17 -6C10 2 -10 2 -17 -6Z';
    return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${spiegel ? -1 : 1} 1)">
      ${f.map((d) => line(d, art === 'daumen' ? 25 : 21, K)).join('')}<path d="${ballen}" fill="${K}" stroke="${K}" stroke-width="7"/>
      ${f.map((d) => line(d, art === 'daumen' ? 18 : 14, fell)).join('')}<path d="${ballen}" fill="${fell}"/>
      ${f.map((d) => line(d, 3, '#FFC27A', 'opacity=".55" transform="translate(-2.5 -1)"')).join('')}
      ${art === 'offen' ? '<path d="M-9 -12C-10 -22 9 -23 9 -12C8 -5 -8 -5 -9 -12Z" fill="#3A1E10" opacity=".85"/>' : line('M4 -33C13 -32 16 -28 16 -26M5 -24C14 -23 17 -20 17 -18M4 -15C12 -14 15 -12 15 -10', 2.6, '#8A3A08')}
    </g>`;
  };

  // Arm im Kapuzenpulli: Schulter, Ellbogen, Handgelenk
  const arm = (s, e, h, u, klasse, innen) => {
    const d = `M${s[0]} ${s[1]}L${e[0]} ${e[1]}L${h[0]} ${h[1]}`;
    const len = Math.hypot(h[0] - e[0], h[1] - e[1]), ux = (h[0] - e[0]) / len, uy = (h[1] - e[1]) / len;
    const p = (t, q) => `${(h[0] - ux * t - uy * q).toFixed(1)} ${(h[1] - uy * t + ux * q).toFixed(1)}`;
    const len1 = Math.hypot(e[0] - s[0], e[1] - s[1]), vx = (e[0] - s[0]) / len1, vy = (e[1] - s[1]) / len1;
    const o = (t, q) => `${(s[0] + vx * t - vy * q).toFixed(1)} ${(s[1] + vy * t + vx * q).toFixed(1)}`;
    return `<g class="fx-arm ${klasse || ''}">${innen && innen.hinten ? innen.hinten : ''}
      ${line(d, 53, K)}${line(d, 46, `url(#${u}r)`)}${line(d, 40, `url(#${u}h)`)}
      <circle cx="${s[0] < 210 ? s[0] + 8 : s[0] - 8}" cy="${s[1] + 5}" r="20" fill="url(#${u}h)"/>
      ${line(`M${o(len1 * .62, -19)}L${o(len1 * .62, 19)}`, 5, '#F5821F')}
      ${innen && innen.schrift ? `<text transform="translate(${o(len1 * .3, 0)}) rotate(-14)" text-anchor="middle" dominant-baseline="middle" font-family="Manrope, Arial, sans-serif" font-weight="800" font-size="15" fill="#E6E8EC">MHL</text>` : ''}
      ${line(`M${p(len * .82, 12)}L${p(len * .55, 9)}M${p(len * .72, -11)}L${p(len * .42, -8)}`, 3.4, '#5A5C62', 'opacity=".75"')}
      ${line(`M${p(4, -17)}L${p(4, 17)}`, 13, K)}${line(`M${p(4, -17)}L${p(4, 17)}`, 7, '#F5821F')}
      ${innen && innen.vorn ? innen.vorn : ''}</g>`;
  };

  const DEFS = (u) => `<defs>
    <linearGradient id="${u}r" gradientUnits="userSpaceOnUse" x1="90" y1="200" x2="330" y2="620"><stop offset="0" stop-color="#FFA23C"/><stop offset=".55" stop-color="#F5751A"/><stop offset="1" stop-color="#C24A08"/></linearGradient>
    <linearGradient id="${u}h" gradientUnits="userSpaceOnUse" x1="110" y1="230" x2="300" y2="440"><stop offset="0" stop-color="#3A3C42"/><stop offset=".4" stop-color="#202226"/><stop offset="1" stop-color="#111214"/></linearGradient>
    <linearGradient id="${u}t" gradientUnits="userSpaceOnUse" x1="140" y1="420" x2="290" y2="600"><stop offset="0" stop-color="#2B2D32"/><stop offset="1" stop-color="#15161A"/></linearGradient>
    <linearGradient id="${u}f" gradientUnits="userSpaceOnUse" x1="-20" y1="-60" x2="20" y2="5"><stop offset="0" stop-color="#FF9A2E"/><stop offset="1" stop-color="#D9570B"/></linearGradient>
    <linearGradient id="${u}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFA63F"/><stop offset=".5" stop-color="#EE6F12"/><stop offset="1" stop-color="#A83C05"/></linearGradient>
    <linearGradient id="${u}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".5" stop-color="#B9BDC4"/><stop offset=".52" stop-color="#7E838C"/><stop offset="1" stop-color="#D9DCE1"/></linearGradient>
    <radialGradient id="${u}i" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#FFE07A"/><stop offset=".45" stop-color="#FFB02A"/><stop offset="1" stop-color="#C95A06"/></radialGradient>
    <linearGradient id="${u}l" gradientUnits="userSpaceOnUse" x1="325" y1="238" x2="430" y2="205"><stop offset="0" stop-color="#FFC766" stop-opacity=".85"/><stop offset="1" stop-color="#FFC766" stop-opacity="0"/></linearGradient>
    <clipPath id="${u}a"><path d="M288 303C300 285 330 278 350 296C360 306 364 322 366 338C348 344 318 342 303 328C296 321 291 312 288 303Z"/></clipPath>
    <clipPath id="${u}b"><path d="M431 362C431 345 440 333 456 333C464 334 467 340 468 347C464 359 448 368 431 362Z"/></clipPath></defs>`;

  // Kopf aus dem Logo, dazu wache, freundliche Augen zum Blinzeln
  const kopf = (u, froh) => `<image href="/img/fuchs-kopf.webp" width="572" height="553"/><path d="M163 32C169 21 175 14 180 10C188 15 195 23 202 33" fill="#E9741A" stroke="${K}" stroke-width="5" stroke-linejoin="round"/><path d="M168 34C174 27 178 24 181 23C186 25 191 30 196 36Z" fill="${K}"/><path d="M166 36C172 27 177 21 181 18" fill="none" stroke="#FFD9AE" stroke-width="2.4" stroke-linecap="round"/>
    <g class="fx-augen"><g clip-path="url(#${u}a)"><rect x="280" y="270" width="95" height="80" fill="${K}"/><g class="fx-blick"><circle cx="329" cy="313" r="27" fill="url(#${u}i)"/><circle cx="332" cy="315" r="14" fill="${K}"/><circle cx="325" cy="307" r="6" fill="#fff"/><circle cx="337" cy="319" r="2.6" fill="#fff" opacity=".8"/></g>
      <path d="M280 262H380V324C354 299 318 286 280 301Z" fill="#D9600C"/><path d="M284 299C318 286 352 298 374 324" fill="none" stroke="${K}" stroke-width="5"/><g class="fx-lid${froh ? ' zu' : ''}"><path d="M280 262H380V346C350 352 310 346 280 318Z" fill="#E56F12"/><path d="M284 300C310 330 344 342 372 340" fill="none" stroke="#FFA23C" stroke-width="4" opacity=".6"/></g></g>
    <g clip-path="url(#${u}b)"><rect x="425" y="325" width="50" height="50" fill="${K}"/><g class="fx-blick"><circle cx="450" cy="350" r="16" fill="url(#${u}i)"/><circle cx="453" cy="352" r="8" fill="${K}"/><circle cx="449" cy="347" r="3.4" fill="#fff"/></g>
      <path d="M425 322H475V342C462 338 446 341 425 352Z" fill="#D9600C"/><path d="M428 352C444 341 460 338 472 343" fill="none" stroke="${K}" stroke-width="3.6"/><g class="fx-lid${froh ? ' zu' : ''}"><path d="M425 322H475V356C462 366 445 370 425 366Z" fill="#E0660F"/></g></g>
    ${line(froh ? 'M286 322C300 296 338 296 366 338' : 'M285 303C300 283 331 276 351 294C361 304 365 322 368 340', froh ? 9 : 7, K)}${line(froh ? 'M430 362C434 342 454 336 469 348' : 'M430 362C430 343 440 331 457 331C465 332 468 340 469 348', froh ? 7 : 5, K)}</g>`;

  const SCHWANZ = (u) => `<g class="fx-schwanz">${teil('M262 420C300 452 352 440 366 398C378 360 352 336 372 292C386 322 420 344 424 396C428 462 372 506 312 498C276 492 252 466 246 440Z', `url(#${u}s)`, '#FFB45A', u)}
    <path d="M372 292C386 322 420 344 424 392C414 376 408 384 398 370C392 380 384 366 374 374C378 350 360 330 372 292Z" fill="#F4F1EC"/><path d="M372 292C382 320 398 336 402 366C396 376 384 366 374 374C378 350 360 330 372 292Z" fill="#C9C7C6" opacity=".6"/>
    ${line('M392 408C392 446 352 472 306 466M376 412C368 440 338 452 300 446', 5, '#FFC168', 'opacity=".55"')}${line('M410 420C404 462 356 486 312 482', 6, '#8C3305', 'opacity=".6"')}</g>`;

  const BEINE = (u) => {
    const schuh = (x) => `<g transform="translate(${x} 0)">${teil('M-22 588C-24 604 -26 618 -24 626H40C46 626 48 616 42 608C32 600 20 600 16 586Z', '#1A1B1E', '', u)}<path d="M-25 618H45C47 627 43 632 37 632H-19C-25 632 -27 626 -25 618Z" fill="#F4F1EC" stroke="${K}" stroke-width="3"/>${line('M-23 625H42', 2.6, '#F5821F')}${line('M4 594L18 600M-1 600L12 607', 3.4, '#E9E6E1')}<path d="M-18 604C-10 598 -6 610 -14 614Z" fill="#F5821F"/></g>`;
    return `<g>${schuh(166)}${schuh(252)}
      ${teil('M146 410H280C284 450 284 520 276 594H232C228 548 224 512 214 478C206 512 198 548 194 594H146C138 540 138 460 146 410Z', `url(#${u}t)`, '', u)}
      ${line('M154 440C150 500 152 545 156 588', 5, '#F5821F')}${line('M270 440C273 500 270 545 266 588', 5, '#F5821F')}
      ${line('M176 470C180 500 176 530 178 560M244 470C240 500 246 530 246 560M166 520L184 528M236 524L256 516', 3.4, '#565960', 'opacity=".7"')}
      ${line('M145 591H195M231 591H277', 7, '#0F1012')}</g>`;
  };

  const RUMPF = (u) => `${teil('M150 236C126 244 114 266 114 296L126 410C126 428 136 435 158 435H262C284 435 294 428 294 410L306 296C306 266 294 244 270 236Z', `url(#${u}h)`, '', u)}
    ${line('M127 419C152 427 268 427 293 419', 4, '#F5821F')}
    <path d="M164 374H256L268 410C240 415 178 415 152 410Z" fill="#17181B" stroke="#F5821F" stroke-width="2.6" stroke-linejoin="round"/>
    ${line('M134 312C140 330 138 350 134 372M286 312C280 330 282 350 288 372M168 330C180 338 196 340 206 338', 3.6, '#5A5C62', 'opacity=".7"')}`;
  const BRUST = (u) => `<g transform="translate(212 360) skewX(-12)"><text x="0" y="0" text-anchor="middle" font-family="Manrope, Arial, sans-serif" font-weight="800" font-size="29" letter-spacing="2" fill="url(#${u}m)">MHL</text></g>`;
  const KAPUZE_H = (u) => teil('M118 270C106 226 142 196 186 206L262 224C292 234 304 252 296 276L212 312Z', '#17181B', '', u);
  const KAPUZE_V = (u) => `${teil('M122 228C152 226 192 248 208 284C220 262 244 246 272 238C290 244 298 258 292 272C258 274 230 292 212 322C190 288 154 272 116 272C108 252 110 236 122 228Z', `url(#${u}h)`, '', u)}
    ${line('M132 240C160 242 190 262 206 296M280 250C254 254 230 270 216 296', 3.4, '#63656B', 'opacity=".75"')}
    ${line('M199 302C196 310 197 316 196 322M223 304C226 311 225 317 227 323', 4.4, '#F5821F')}${line('M196 322V328M227 323V329', 6, '#D9DCE1')}`;

  // ---------- Gegenstände ----------
  const LUPE = (u) => `<g transform="translate(330 268) rotate(-24)">${line('M0 36V84', 20, K)}${line('M0 40V84', 13, '#F5821F')}<circle r="37" fill="none" stroke="${K}" stroke-width="17"/><circle r="37" fill="#FFE9CF" fill-opacity=".22" stroke="url(#${u}m)" stroke-width="10"/><path class="fx-glanz" d="M-22 -10C-17 -22 -6 -26 4 -25" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g>`;
  const BRETT = (u) => `<g transform="translate(150 366) rotate(-7)"><rect x="-54" y="-62" width="108" height="134" rx="10" fill="${K}"/><rect x="-50" y="-58" width="100" height="126" rx="8" fill="#8E4A17"/><rect x="-42" y="-46" width="84" height="106" rx="4" fill="#FBF8F2"/><rect x="-20" y="-66" width="40" height="17" rx="5" fill="url(#${u}m)" stroke="${K}" stroke-width="3"/>
    ${[-24, 2, 28].map((y, i) => `${line(`M-8 ${y}H32`, 5, '#CFC6B6')}<path class="fx-haken h${i}" d="M-34 ${y}L-28 ${y + 7}L-17 ${y - 8}" fill="none" stroke="#E9782A" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/>`).join('')}</g>`;
  const LAMPE = (u) => `<path class="fx-strahl" d="M322 238L428 150L440 262Z" fill="url(#${u}l)"/><g transform="translate(316 262) rotate(52)">${line('M0 18V-34', 27, K)}${line('M0 18V-34', 20, '#26282C')}${line('M0 -14V-38', 12, '#FFF3DC')}${line('M-9 6H9', 5, '#F5821F')}</g>`;
  const KONFETTI = () => `<g class="fx-konfetti">${[[56, 120, '#F5821F'], [92, 60, '#fff'], [330, 70, '#FFB45A'], [386, 130, '#F5821F'], [40, 210, '#FFB45A'], [404, 220, '#fff'], [350, 170, '#E9782A'], [70, 270, '#F5821F'], [300, 30, '#F5821F'], [140, 28, '#FFB45A']].map(([x, y, c], i) => `<rect class="k${i}" x="${x}" y="${y}" width="${i % 2 ? 9 : 13}" height="${i % 2 ? 14 : 8}" rx="2" fill="${c}" stroke="${K}" stroke-width="1.6" transform="rotate(${i * 37} ${x} ${y})"/>`).join('')}</g>`;

  const L = [140, 284], R = [282, 284]; // Schultern
  const POSEN = {
    // Arme verschränkt wie im Logo
    marke: (u) => ({ vorn: arm(R, [300, 384], [190, 350], u, '', {}) + arm(L, [122, 386], [250, 344], u, '', { schrift: true, vorn: hand('faust', 250, 344, 66, true, u) }) }),
    hallo: (u) => ({ vorn: arm(R, [330, 352], [268, 398], u, '', { hinten: '', vorn: hand('faust', 268, 398, -118, true, u) }) + arm(L, [78, 342], [42, 268], u, 'fx-wink', { vorn: hand('offen', 42, 268, -8, true, u) }) }),
    zeigt: (u) => ({ vorn: arm(L, [98, 360], [168, 394], u, '', { vorn: hand('faust', 168, 394, 112, false, u) }) + arm(R, [336, 356], [380, 296], u, 'fx-zeig', { vorn: hand('zeigt', 380, 296, 72, false, u) }) }),
    sucht: (u) => ({ vorn: arm(L, [98, 360], [168, 394], u, '', { vorn: hand('faust', 168, 394, 112, false, u) }) + `<g class="fx-lupe">${LUPE(u)}${arm(R, [350, 402], [368, 352], u, '', { vorn: hand('faust', 368, 352, 0, true, u) })}</g>` }),
    prueft: (u) => ({ vorn: arm(L, [90, 362], [98, 408], u, '', { schrift: true }) + BRETT(u) + hand('faust', 98, 402, 40, false, u) + `<g class="fx-lampe">${LAMPE(u)}${arm(R, [344, 344], [310, 284], u, '', { vorn: hand('faust', 310, 284, -30, true, u) })}</g>` }),
    jubelt: (u) => ({ froh: true, hinten: KONFETTI(), vorn: arm(L, [80, 344], [48, 268], u, 'fx-jubel', { vorn: hand('faust', 48, 268, -6, true, u) }) + arm(R, [336, 362], [378, 312], u, 'fx-daumen', { vorn: hand('daumen', 378, 312, 84, false, u) }) }),
  };

  const svg = (box, inhalt, klasse, o) => {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', box); s.setAttribute('class', 'fx ' + klasse + (o.klasse ? ' ' + o.klasse : ''));
    if (o.label) { s.setAttribute('role', 'img'); s.setAttribute('aria-label', o.label); } else s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    s.innerHTML = inhalt; // nur eigene Konstanten, keine Fremddaten
    return s;
  };

  A.fuchs = (pose = 'marke', o = {}) => {
    const u = 'fx' + (++nr), p = (POSEN[pose] || POSEN.marke)(u);
    return svg('-14 0 464 650', `${DEFS(u)}<ellipse class="fx-schatten" cx="222" cy="632" rx="132" ry="11" fill="#000" opacity=".28"/>${p.hinten || ''}${SCHWANZ(u)}${BEINE(u)}
      <g class="fx-atem">${KAPUZE_H(u)}${RUMPF(u)}<g class="fx-kopf"><g transform="translate(43 4) scale(.47)">${kopf(u, p.froh)}</g></g>${KAPUZE_V(u)}${pose === 'marke' || pose === 'prueft' ? '' : BRUST(u)}${p.vorn}</g>`, 'fx-' + pose, o);
  };
  // Nur Oberkörper: für schmale Plätze
  A.fuchsBueste = (pose, o = {}) => { const s = A.fuchs(pose, { ...o, klasse: 'fx-bueste ' + (o.klasse || '') }); s.setAttribute('viewBox', '-14 0 464 420'); return s; };
  // Fuchs mit Sprechblase: begleitet durch die Schritte
  A.fuchsSagt = (pose, ...text) => A.el('div', { class: 'fx-sagt' }, A.fuchsBueste(pose), A.el('p', {}, ...text));
  // Gesicht für den späteren KI-Assistenten und kleine Plätze
  A.fuchsKopf = (o = {}) => { const u = 'fx' + (++nr); return svg('0 0 572 553', DEFS(u) + `<g class="fx-kopf">${kopf(u, o.froh)}</g>`, 'fx-nurkopf', o); };
})();
