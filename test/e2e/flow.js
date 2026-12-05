// Browser-Durchlauf am Handy (Playwright). Aufruf: BASE=http://localhost:3123 SHOTS=/pfad node test/e2e/flow.js
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:3000';
const SHOTS = process.env.SHOTS || '.';
const errors = [];
(async () => {
  const browser = await chromium.launch();
  const mk = async () => { const c = await browser.newContext({ ...devices['iPhone 13'] }); const p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/status of 400/.test(m.text())) errors.push(m.text()); }); return p; };
  const shot = async (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
  const noHScroll = async (p, n) => { const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (w > 1) errors.push(`${n}: horizontaler Scroll ${w}px`); };

  // Kunde
  const k = await mk();
  // 1. Begrüßung (Animation) → 2. Registrieren → 3. Auswahl
  await k.goto(BASE + '/#/'); await k.waitForSelector('.w-logo');
  await k.waitForTimeout(2600); await noHScroll(k, 'willkommen'); await shot(k, '01-willkommen');
  await k.waitForSelector('h1:has-text("Wie können wir dir helfen")', { timeout: 8000 }); // automatische Weiterleitung
  await k.waitForTimeout(2200); await noHScroll(k, 'wege'); await shot(k, '01b-zwei-wege');
  await k.goto(BASE + '/#/konto'); await k.waitForSelector('h1:has-text("Konto anlegen")'); // ohne Vorauswahl → Auswahlseite testen
  await shot(k, '02-registrieren');
  await k.fill('#f_name', 'Erika Beispiel'); await k.fill('#f_email', 'kunde@mhl.test'); await k.fill('#f_password', 'kundenpasswort1');
  await k.check('input[name=accept_terms]'); await k.click('button:has-text("Kostenlos registrieren")');
  await k.waitForSelector('text=Bitte gib deine Telefonnummer an'); // Telefon ist Pflicht
  await k.fill('#f_phone', '0170 000000'); await k.click('button:has-text("Kostenlos registrieren")');
  await k.waitForSelector('text=Ich suche einen Profi'); await noHScroll(k, 'rolle'); await shot(k, '02b-auswahl');
  await k.goto(BASE + '/#/auftraege'); await k.waitForSelector('text=Ich bin der Profi'); // ohne Auswahl geht es nicht weiter
  await k.click('button.role-card:has-text("Ich suche einen Profi")');
  // Start nach der Anmeldung: Umkreissuche
  await k.waitForSelector('h1:has-text("Wo steht dein Auto")');
  await k.fill('#f_adresse', 'Teststraße 1, 61130 Nidderau'); await k.click('button:has-text("Aufbereiter finden")');
  await k.waitForSelector('h2:has-text("passende")');
  await k.click('a:has-text("Anfrage stellen") >> nth=0');
  await k.waitForSelector('text=Wo wohnst du');
  await k.fill('#f_plz', '61130'); await k.fill('#f_city', 'Nidderau');
  await k.click('label.choice:has-text("Mobile Aufbereitung")'); await k.click('label.choice:has-text("Tierhaarentfernung")'); await k.click('label.choice:has-text("Außenreinigung")');
  await shot(k, '03-ort-leistung'); await k.click('button:has-text("Weiter")');
  await k.click('fieldset:has-text("Stellplatz") label.choice:has-text("Ja")'); await k.click('fieldset:has-text("Strom") label.choice:has-text("Nein")'); await k.click('fieldset:has-text("Wasser") label.choice:has-text("Weiß nicht")');
  await k.click('button:has-text("Weiter")');
  await k.fill('#f_vehicle_make', 'VW'); await k.fill('#f_vehicle_model', 'Touran'); await k.selectOption('#f_vehicle_type', 'van');
  await k.click('button:has-text("Weiter")');
  await k.fill('#f_description', 'Viele Hundehaare im Kofferraum und auf der Rückbank.'); await k.selectOption('#f_timeframe', 'zwei_wochen');
  await k.fill('#f_budget', '150');
  // Upload eines echten PNG
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  await k.setInputFiles('input[name=photo_allgemein]', { name: 'kofferraum.png', mimeType: 'image/png', buffer: png });
  await k.click('button:has-text("Weiter")');
  await k.waitForSelector('text=Verdeckte Angaben'); await shot(k, '04-verdeckte-angaben');
  await k.click('button:has-text("Anfrage kostenlos einstellen")');
  await k.waitForSelector('text=Bitte Straße und Hausnummer');
  await k.fill('#f_address_private', 'Musterweg 12'); await k.click('button:has-text("Anfrage kostenlos einstellen")');
  await k.waitForSelector('text=Noch keine Angebote'); await noHScroll(k, 'anfrage'); await shot(k, '05-anfrage-online');
  const reqUrl = k.url();

  // Betrieb
  const b = await mk();
  await b.goto(BASE + '/#/konto');
  await b.fill('#f_name', 'Max Glanz'); await b.fill('#f_email', 'betrieb@mhl.test'); await b.fill('#f_phone', '06187 1'); await b.fill('#f_password', 'betriebpasswort1');
  await b.check('input[name=accept_terms]'); await b.click('button:has-text("Kostenlos registrieren")');
  await b.click('button.role-card:has-text("Ich bin der Profi")');
  await b.waitForSelector('text=Unternehmensprofil');
  await b.fill('#f_name', 'Glanzwerk Beispiel'); await b.fill('#f_street', 'Werkstraße 1'); await b.fill('#f_plz', '61130'); await b.fill('#f_city', 'Nidderau'); await b.fill('#f_phone', '06187 1');
  await b.check('input[value=tierhaar]'); await b.check('input[name=mobile]'); await b.fill('#f_mobile_radius_km', '30');
  await b.click('button:has-text("Profil speichern")'); await b.waitForSelector('text=Dein Profil ist vollständig');
  // Swipen: Karte nach links wischen (weg), rückgängig, dann per Knopf merken
  await b.goto(BASE + '/#/auftraege'); await b.waitForSelector('.scard.pos0 h2:has-text("Tierhaarentfernung")'); await noHScroll(b, 'swipe'); await shot(b, '06a-swipen');
  await b.evaluate(() => document.querySelector('.scard.pos0').scrollIntoView({ block: 'center' }));
  const box = await b.locator('.scard.pos0').boundingBox();
  const gy = box.y + box.height * 0.6;
  await b.mouse.move(box.x + box.width / 2, gy); await b.mouse.down();
  for (let i = 1; i <= 10; i++) await b.mouse.move(box.x + box.width / 2 - i * 25, gy);
  await shot(b, '06b-swipen-links'); await b.mouse.up();
  await b.waitForSelector('text=Alles durchgeschaut');
  await b.reload(); await b.waitForSelector('text=Alles durchgeschaut'); // übersprungen bleibt gespeichert
  await b.click('button:has-text("Übersprungene wieder anzeigen")'); await b.waitForSelector('.scard.pos0 h2:has-text("Tierhaarentfernung")');
  await b.click('button.sw-btn.like'); await b.waitForSelector('text=Alles durchgeschaut');
  await b.click('button.sw-btn.undo'); await b.waitForSelector('.scard.pos0');
  await b.click('button.sw-btn.like'); await b.waitForSelector('text=Alles durchgeschaut');
  await b.goto(BASE + '/#/gemerkt'); await b.waitForSelector('article h3:has-text("Tierhaarentfernung")');
  await b.goto(BASE + '/#/auftraege?ansicht=liste'); await b.waitForSelector('article h3:has-text("Tierhaarentfernung")'); await noHScroll(b, 'auftraege'); await shot(b, '06-auftraege-finden');
  const txt = await b.textContent('main'); if (/Musterweg|Erika|0170/.test(txt)) errors.push('Private Daten in Auftragsübersicht!');
  // leeres Ergebnis
  await b.goto(BASE + '/#/auftraege?ansicht=liste&service=leder'); await b.waitForSelector('text=Keine passenden Anfragen'); await shot(b, '07-leer');
  await b.goto(BASE + '/#/auftraege?ansicht=liste'); await b.click('text=Details ansehen');
  await b.waitForSelector('text=Angebot abgeben');
  await b.fill('textarea[name=scope]', 'Tierhaare entfernen, Innenraum saugen, Kofferraum reinigen.');
  await b.fill('#f_appointment', 'KW 50 vormittags'); await b.fill('#f_duration', 'ca. 3 Stunden'); await b.fill('#f_price', '119');
  await b.waitForSelector('text=Dir verbleiben netto'); await shot(b, '08-angebot-provision');
  const calcTxt = await b.textContent('.calc'); if (!/keine/.test(calcTxt) || !/100,00\s€/.test(calcTxt) || /15,00\s€/.test(calcTxt)) errors.push('Vorschau ohne Provision falsch: ' + calcTxt);
  await b.click('button:has-text("Angebot verbindlich senden")'); await b.waitForSelector('text=liegt dem Kunden vor');

  // Kunde nimmt an
  await k.goto(reqUrl); await k.reload(); await k.waitForSelector('text=Glanzwerk Beispiel'); await shot(k, '09-angebote-vergleichen');
  await k.click('button:has-text("verbindlich beauftragen")');
  await k.click('dialog button:has-text("Jetzt verbindlich beauftragen")'); await k.waitForSelector('dialog >> text=Bitte bestätige');
  await k.check('dialog label.check:nth-of-type(1) input'); await k.check('dialog label.check:nth-of-type(2) input');
  await k.click('dialog button:has-text("Jetzt verbindlich beauftragen")');
  await k.waitForURL(/#\/auftrag\/\d+/); await k.waitForSelector('h1:has-text("Auftrag #")'); const orderUrl = k.url();
  await k.fill('textarea[name=body]', 'Parkplatz ist direkt vor dem Haus.'); await k.click('button:has-text("Senden")'); await k.waitForSelector('.msg.mine');

  // Betrieb: Termin, Kalender, Fertigstellung
  await b.goto(orderUrl); await b.reload(); await b.waitForSelector('text=Termin in Kalender eintragen').catch(async (e) => { await shot(b, 'fehler-betrieb'); console.log(await b.textContent('main')); throw e; });
  if (!/Musterweg 12/.test(await b.textContent('main'))) errors.push('Betrieb sieht nach Beauftragung keine Adresse');
  await b.click('button:has-text("Termin in Kalender eintragen")'); await b.waitForSelector('dialog.sp-dialog');
  await b.click('dialog .sp-day:text-is("10")'); await b.click('dialog .sp-dur:has-text("3 Std")'); await b.click('dialog .sp-slot:text-is("09:00")');
  await b.waitForSelector('dialog .sp-summary:has-text("09:00–12:00")'); await shot(b, '10a-zeitplaner');
  await b.click('dialog button:has-text("Termin speichern")'); await b.waitForSelector('text=Termin festgelegt');
  await b.waitForSelector('.atc summary:has-text("In meinen Kalender")'); await b.click('.atc summary'); await b.waitForSelector('.atc-menu a:has-text("Google Kalender")');
  const gHref = await b.getAttribute('.atc-menu a:has-text("Google Kalender")', 'href');
  if (!/dates=20261210T080000Z%2F20261210T110000Z/.test(gHref)) errors.push('Google-Link hat falsche Zeit: ' + gHref);
  await b.goto(BASE + '/#/kalender?monat=2026-12'); await b.waitForSelector('.cal-item.order'); await noHScroll(b, 'kalender'); await shot(b, '10-kalender');
  // Eigenen Eintrag per Tag antippen: 10. ist ab 9–12 belegt
  await b.click('.cal-cell.pickable:has(.cal-item.order)'); await b.waitForSelector('dialog.sp-dialog .sp-slot.busy');
  await b.click('dialog .sp-qt:has-text("Werkstatt belegt")'); await b.click('dialog .sp-dur:has-text("1 Std")'); await b.click('dialog .sp-slot:text-is("14:00")');
  await b.click('dialog button:has-text("Eintragen")'); await b.waitForSelector('.cal-item:has-text("Werkstatt belegt")');
  await b.waitForSelector('.cal-sync button:has-text("Kalender-Abo einrichten")'); await b.click('.cal-sync button:has-text("Kalender-Abo einrichten")');
  await b.waitForSelector('.cal-sync input[aria-label="Kalender-Abo-Link"]');
  const feed = await b.inputValue('.cal-sync input[aria-label="Kalender-Abo-Link"]');
  const ics = await (await fetch(feed)).text(); if (!/Werkstatt belegt/.test(ics) || !/BEGIN:VALARM/.test(ics)) errors.push('Kalender-Abo liefert die Termine nicht');
  await noHScroll(b, 'kalender-abo'); await shot(b, '10b-kalender-abo');
  await b.goto(orderUrl); await b.reload(); await b.waitForSelector('text=Fertigstellung melden');
  await b.check('label.check:has-text("bereits bezahlt") input'); await b.click('button:has-text("Fertigstellung melden")');
  await b.waitForSelector('text=Zahlung 119,00 € bestätigt');

  // Kunde bestätigt
  await k.goto(orderUrl); await k.reload(); await k.waitForSelector('text=Durchführung und Bezahlung bestätigen');
  await k.check('label.check:has-text("durchgeführt") input'); await k.click('button:has-text("Bestätigen")');
  await k.waitForSelector('.chip:has-text("Durchführung und Bezahlung bestätigt")'); await shot(k, '11-auftrag-bestaetigt');
  // Kunde bewertet
  await k.waitForSelector('text=Wie zufrieden warst du');
  await k.click('label[for=star5]'); await k.click('label.choice:has-text("Gründlichkeit")'); await k.fill('textarea[name=comment]', 'Hundehaare restlos weg.');
  await k.click('button:has-text("Bewertung abgeben")'); await k.waitForSelector('h3:has-text("Deine Bewertung")'); await shot(k, '11b-bewertung');
  // Betrieb: Auftritt mit Sternen, Ranking und Profilkarte
  await b.goto(BASE + '/#/auftritt'); await b.reload(); await b.waitForSelector('h1:has-text("Dein Auftritt bei MHL")');
  if (!/5\s\/\s5/.test(await b.textContent('main'))) errors.push('Auftritt zeigt die Bewertung nicht');
  await noHScroll(b, 'auftritt'); await shot(b, '13a-auftritt');
  await b.goto(BASE + '/#/auftritt?seite=bewertungen'); await b.waitForSelector('.rank-list li.me'); await noHScroll(b, 'bewertungen'); await shot(b, '13b-bewertungen');
  await b.goto(BASE + '/#/auftritt?seite=portfolio'); await b.waitForSelector('h2:has-text("Vorher")'); await noHScroll(b, 'portfolio'); await shot(b, '13c-portfolio');
  await b.goto(BASE + '/#/auftritt?seite=profilkarte'); await b.waitForSelector('.pcard'); await noHScroll(b, 'profilkarte'); await shot(b, '13d-profilkarte');
  // Für Firmen (B2B): Bedarf in einem Satz, passende Betriebe mit Passung
  const f = await mk();
  await f.goto(BASE + '/#/b2b'); await f.waitForSelector('h1:has-text("Wir finden die passenden Betriebe")'); await noHScroll(f, 'b2b'); await shot(f, '14a-b2b');
  await f.fill('#b2bText', 'Fuhrpark in 61130 mit 30 Transportern, wöchentlich Tierhaare entfernen, bei uns vor Ort');
  await f.click('button:has-text("Passende Betriebe finden")');
  await f.waitForSelector('.b2b-hit:has-text("Glanzwerk Beispiel")'); await f.waitForSelector('.b2b-chip:has-text("Tierhaarentfernung")'); await noHScroll(f, 'b2b-ergebnis'); await shot(f, '14b-b2b-ergebnis');
  await f.click('button:has-text("Anfrage für Ihre Flotte stellen")'); await f.waitForSelector('text=Kostenlos Auftrag einstellen');
    // Profil-Symbol oben rechts führt zurück in den Dienstleisterbereich (auch am Handy ohne Menü)
  await b.goto(BASE + '/#/auftraege?ansicht=liste'); await b.waitForSelector('h1:has-text("Aufträge finden")');
  await b.click('#userChip'); await b.waitForSelector('h1:has-text("Dein Auftritt bei MHL")');
  await k.goto(BASE + '/#/start?adresse=61130&bereich=mobil&radius=25'); await k.waitForSelector('.pcard:has-text("Glanzwerk Beispiel")'); await shot(k, '13e-suche-profilkarte');
  await k.click('.pcard a:has-text("Portfolio ansehen")'); await k.waitForSelector('h2:has-text("Kundenbewertungen")'); await noHScroll(k, 'firma'); await shot(k, '13f-portfolio-oeffentlich');
  await k.goto(BASE + '/#/mein-profil'); await k.waitForSelector('text=über die Plattform bestätigt'); await shot(k, '12-kundenprofil');

  // Verwaltung
  const a = await mk();
  await a.goto(BASE + '/#/konto?tab=anmelden'); await a.fill('#f_email', 'admin@mhl.test'); await a.fill('#f_password', 'admin-passwort-123'); await a.click('form button[type=submit]');
  await a.waitForSelector('h1:has-text("Verwaltung")'); await a.goto(BASE + '/#/verwaltung?tab=provisionen'); await a.waitForSelector('text=Die Provision ist derzeit ausgeschaltet');
  await a.goto(BASE + '/#/verwaltung?tab=partner'); await a.waitForSelector('h3:has-text("Die drei MHL-Abos")'); await shot(a, '13-verwaltung-abos');
  // Kunde darf nicht in die Verwaltung
  await k.goto(BASE + '/#/verwaltung'); await k.waitForSelector('text=Kein Zugriff');

  await browser.close();
  if (errors.length) { console.log('FEHLER:\n' + errors.join('\n')); process.exit(1); }
  console.log('E2E ok');
})().catch((e) => { console.error(e); console.log(errors.join('\n')); process.exit(1); });
