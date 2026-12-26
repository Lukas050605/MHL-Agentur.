// Test der statischen Netlify-Testversion (ohne Demo-Daten). Aufruf: BASE=http://localhost:3200 SHOTS=/pfad node test/e2e/demo.js
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:3200';
const SHOTS = process.env.SHOTS || '.';
const errors = [];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) errors.push('console: ' + m.text()); });
  const shot = (n) => p.screenshot({ path: `${SHOTS}/demo-${n}.png`, fullPage: true });
  const logout = async () => { await p.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'fetch' } })); await p.waitForTimeout(300); await p.goto(BASE + '/#/konto'); await p.reload(); };
  const register = async (name, email, phone, role) => {
    await p.goto(BASE + '/#/konto'); await p.reload(); await p.waitForSelector('h1:has-text("Konto anlegen")').catch(async (e) => { await shot('fehler'); console.log('URL', p.url(), (await p.textContent('main')).slice(0, 300)); throw e; });
    await p.fill('#f_name', name); await p.fill('#f_email', email); await p.fill('#f_phone', phone); await p.fill('#f_password', 'testpasswort1');
    await p.check('input[name=accept_terms]'); await p.click('form button[type=submit]');
    await p.click(`button.role-card:has-text("${role}")`);
  };

  // Begrüßung ohne Demo-Balken
  await p.goto(BASE + '/#/'); await p.waitForSelector('.w-logo');
  if (await p.locator('.demo-banner').count()) errors.push('Demo-Balken ist noch sichtbar');
  await p.click('button:has-text("Los geht")'); await p.waitForSelector('h1:has-text("Wie können wir dir helfen")');
  await p.click('a.st-card:has-text("Ich suche einen Profi")'); await p.waitForSelector('h1:has-text("Was braucht dein Auto")'); // Suche geht ohne Konto
  if (!(await p.textContent('footer')).includes('Testversion')) errors.push('Hinweis „Testversion“ fehlt im Fußbereich');
  await shot('1-suche-ohne-konto');

  // Kunde stellt Anfrage
  await register('Test Kundin', 'kunde@test.de', '0170 1111111', 'Ich suche einen Profi');
  // Start nach der Anmeldung: Umkreissuche
  await p.waitForSelector('h1:has-text("Was braucht dein Auto")');
  await p.fill('#f_plz', '63694'); await p.click('button:has-text("Profis zeigen")');
  await p.click('a:has-text("Anfrage einstellen")'); await p.waitForSelector('text=Schritt 1 von 2');
  await p.click('label.choice:has-text("Innenreinigung")'); await p.click('label.choice:has-text("Außenreinigung")'); await p.click('button:has-text("Weiter")');
  await p.fill('#f_vehicle_make', 'BMW'); await p.fill('#f_vehicle_model', '320d'); await p.selectOption('#f_vehicle_type', 'kombi');
  await p.click('button:has-text("Kostenlos anfragen")');
  await p.waitForSelector('text=Noch keine Angebote'); await shot('2-anfrage');
  await logout();

  // Betrieb gibt Angebot ab
  await register('Test Betrieb', 'betrieb@test.de', '06187 222', 'Ich bin der Profi');
  await p.waitForSelector('text=Unternehmensprofil');
  await p.fill('#f_name', 'Test Glanz GmbH'); await p.fill('#f_street', 'Werkweg 2'); await p.fill('#f_plz', '63694'); await p.fill('#f_city', 'Limeshain');
  await p.check('input[value=innen]'); await p.check('input[name=mobile]'); await p.fill('#f_mobile_radius_km', '25');
  await p.click('button:has-text("Profil speichern")'); await p.waitForSelector('text=Dein Profil ist vollständig');
  await p.goto(BASE + '/#/auftraege'); await p.waitForSelector('.scard.pos0 h2:has-text("Innenreinigung + Außenreinigung")');
  await p.click('a.sw-btn.info'); await p.waitForSelector('text=Angebot abgeben');
  await p.fill('textarea[name=scope]', 'Innenraum saugen und wischen, Außenwäsche von Hand.');
  await p.fill('#f_appointment', 'Samstag vormittags'); await p.fill('#f_duration', 'ca. 3 Stunden'); await p.fill('#f_price', '119');
  await p.waitForSelector('text=Dir bleiben');
  await p.click('button:has-text("Angebot verbindlich senden")'); await p.waitForSelector('text=liegt dem Kunden vor');
  await logout();

  // Kunde beauftragt
  await p.goto(BASE + '/#/konto?tab=anmelden'); await p.reload();
  await p.fill('#f_email', 'kunde@test.de'); await p.fill('#f_password', 'testpasswort1'); await p.click('form button[type=submit]');
  await p.waitForSelector('h1:has-text("Was braucht dein Auto")'); // Start nach der Anmeldung
  await p.goto(BASE + '/#/meine-anfragen'); await p.waitForSelector('h1:has-text("Meine Anfragen")');
  await p.click('text=Angebote vergleichen'); await p.waitForSelector('text=Test Glanz GmbH');
  const ot = await p.textContent('main'); if (!/136,85\s€ Gesamtpreis/.test(ot) || !/Vermittlung MHL \(15 %\)/.test(ot)) errors.push('Kunde sieht Gesamtpreis oder Vermittlung nicht'); await shot('2b-angebot-kunde');
  await p.click('button:has-text("verbindlich beauftragen")'); await p.waitForSelector('dialog .sum:has-text("136,85")'); await p.waitForTimeout(500); await p.screenshot({ path: SHOTS + '/dlg.png' });
  await p.check('dialog label.check >> nth=0'); await p.check('dialog label.check >> nth=1');
  await p.fill('#f_accept_address', 'Teststraße 1');
  await p.click('dialog button:has-text("Zahlungspflichtig beauftragen")'); await p.waitForURL(/auftrag\/\d+/);
  await p.waitForSelector('text=Werkweg 2'); await shot('3-auftrag');
  await p.reload(); await p.waitForSelector('text=Werkweg 2'); // bleibt nach Neuladen erhalten

  // Dienstleister über „Zwei Wege“ mit eigenem Anmeldeformular
  await logout();
  await p.goto(BASE + '/#/wege'); await p.reload(); await p.click('a.st-card:has-text("Ich bin Dienstleister")');
  await p.waitForSelector('h1:has-text("Aufträge aus deiner Region")'); await shot('4-dienstleister-anmeldung');
  await p.click('button:has-text("Weiter")'); await p.waitForSelector('text=Tippe an, was du machst');
  await p.click('label.choice:has-text("Politur und Lackaufbereitung")'); await p.fill('#f_plz', '63694'); await p.waitForFunction(() => document.querySelector('#f_city').value === 'Limeshain');
  await p.click('button:has-text("Weiter")'); await p.fill('#f_company_name', 'Glanzwerk Dana'); await p.fill('#f_name', 'Dana Glanz');
  await p.fill('#f_email', 'dana@test.de'); await p.fill('#f_phone', '0170 3333333'); await p.fill('#f_password', 'testpasswort1');
  await p.check('input[name=accept_terms]'); await p.click('button:has-text("Los geht")');
  await p.waitForSelector('h2:has-text("Fast fertig")'); await p.waitForTimeout(700); await shot('5-heute');
  await p.click('#tabbar a:has-text("Profil")'); await p.waitForSelector('h1:has-text("Dein Profil")');
  const bild = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
  await p.setInputFiles('#profilbild', { name: 'logo.png', mimeType: 'image/png', buffer: bild }); await p.waitForSelector('.pp-round img'); await p.waitForTimeout(900); await shot('5b-profil');
  // Tutorial: Übersicht, jede Anleitung bis „Fertig“, alle Links führen auf echte Seiten
  await p.click('#tabbar a:has-text("Tutorial")'); await p.waitForSelector('h1:has-text("Tutorial")'); await p.waitForTimeout(700); await shot('5c-tutorial');
  for (const key of await p.$$eval('.tut-tile', (x) => x.map((a) => a.getAttribute('href')))) {
    await p.goto(BASE + '/' + key); await p.waitForSelector('.tut-step h2'); const links = [];
    for (;;) { links.push(...await p.$$eval('.tut-step a', (x) => x.map((a) => a.getAttribute('href')))); const t = await p.textContent('.wiz-actions .primary'); if (key.endsWith('=anfragen') && t === 'Weiter') { await p.waitForTimeout(400); await shot('5d-tutorial-schritt'); } await p.click('.wiz-actions .primary'); if (t === 'Fertig') break; }
    await p.waitForSelector('h1:has-text("Tutorial")');
    for (const l of links) { await p.goto(BASE + '/' + l); await p.waitForSelector('main h1'); const tx = await p.textContent('main'); if (/Seite nicht gefunden|Keine Berechtigung/.test(tx)) errors.push('Tutorial-Link kaputt: ' + l); }
  }
  await p.goto(BASE + '/#/heute');

  // Partnerprogramm: Vertriebspartner wirbt einen Dienstleister
  await logout();
  await p.goto(BASE + '/#/partner'); await p.reload(); await p.waitForSelector('h1:has-text("Werde Partner")'); await shot('6-partner');
  await p.click('.pw-start'); await p.click('.pw-card[data-k=valu]'); await p.waitForSelector('.pw-detail');
  await p.waitForSelector('.pw-detail:has-text("Bald verfügbar")'); if (await p.locator('.pw-detail a').count()) errors.push('Valu-Modell ist schon buchbar');
  await p.click('.pw-detail button:has-text("Provisionsbasis ansehen")'); await p.waitForSelector('.pw-detail a:has-text("Kostenlos als Dienstleister anmelden")');
  await p.goto(BASE + '/#/konto?tab=registrieren&rolle=partner'); await p.waitForSelector('h1:has-text("Vertriebspartner werden")');
  await p.fill('#f_name', 'Vera Partner'); await p.fill('#f_company_name', 'VP Vertrieb'); await p.fill('#f_email', 'vera@test.de'); await p.fill('#f_phone', '0170 4444444'); await p.fill('#f_password', 'testpasswort1');
  await p.click('button:has-text("Als Vertriebspartner registrieren")'); await p.waitForSelector('text=Vertriebspartner brauchen ein angemeldetes Gewerbe');
  await p.check('input[name=trade_confirmed]'); await p.check('input[name=accept_terms]'); await p.click('button:has-text("Als Vertriebspartner registrieren")');
  await p.waitForSelector('h2:has-text("Dein Werbe-Link")'); await shot('7-partnerbereich');
  const code = (await p.textContent('.pp-code')).trim();
  if (!(await p.inputValue('.pp-link-input')).includes('#/valu?ref=' + code)) errors.push('Werbe-Link führt nicht zur Valu-Seite');
  await logout();
  // Kunde fragt über den Partner-Link das CAR CARE VALU Pflege-Abo an
  await p.goto(BASE + '/#/valu?ref=' + code); await p.reload(); await p.waitForSelector('text=Empfohlen von'); await shot('8-valu');
  if ((await p.inputValue('#f_ref')) !== code) errors.push('Partner-Code nicht vorausgefüllt');
  await p.fill('#f_name', 'Clara Kunde'); await p.fill('#f_email', 'clara@test.de'); await p.fill('#f_phone', '0170 6666666'); await p.fill('#f_plz', '63694'); await p.fill('#f_city', 'Limeshain');
  await p.click('button:has-text("Abo unverbindlich anfragen")'); await p.waitForSelector('text=Bitte stimme der Weitergabe');
  await p.check('input[name=consent]'); await p.click('button:has-text("Abo unverbindlich anfragen")'); await p.waitForSelector('text=Danke, deine Anfrage ist da');
  // Abo-Seite für Betriebe
  await p.goto(BASE + '/#/abos'); await p.waitForSelector('.ab-card h3:has-text("Exklusiv")'); if (await p.locator('.ab-card.is-soon').count() !== 3 || await p.locator('.ab-card .ab-btn').count()) errors.push('Abos sind nicht als „Bald verfügbar“ markiert'); await p.waitForSelector('.pv-card:has-text("15 %")'); await shot('9-abos');
  await p.goto(BASE + '/#/konto?tab=anmelden'); await p.reload(); await p.fill('#f_email', 'vera@test.de'); await p.fill('#f_password', 'testpasswort1'); await p.click('form button[type=submit]');
  await p.waitForSelector('.pp-refs li:has-text("Clara K.")'); await shot('10-partner-valu-kunde');

  // Gast sucht, wählt einen Betrieb und bekommt sein Konto erst beim Absenden
  await p.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Requested-With': 'fetch' } })); await p.goto(BASE + '/#/wege'); await p.reload(); await p.goto(BASE + '/#/start');
  await p.fill('#f_plz', '61169'); await p.waitForTimeout(700); await shot('11-gast-start'); await p.click('button:has-text("Profis zeigen")');
  await p.waitForSelector('.pcard:has-text("Test Glanz GmbH")'); await p.waitForTimeout(900);
  if (!/\d km/.test(await p.textContent('main'))) errors.push('Keine Kilometer in der Umkreissuche');
  await shot('11b-gast-treffer');
  await p.locator('a[href*="betrieb="]').first().click(); await p.waitForSelector('h1:has-text("Anfrage an Test Glanz GmbH")'); await p.waitForTimeout(700); await shot('12-gezielt');
  if (await p.locator('label.choice:has-text("Politur")').count()) errors.push('Leistung wählbar, die der Betrieb nicht anbietet');
  await p.click('button:has-text("Weiter")'); // einzige Leistung ist schon gewählt
  await p.fill('#f_vehicle_make', 'Audi'); await p.fill('#f_vehicle_model', 'A4'); await p.selectOption('#f_vehicle_type', 'kombi'); await shot('12b-auto'); await p.click('button:has-text("Weiter")');
  await p.click('button:has-text("Kostenlos anfragen")'); await p.waitForSelector('text=Bitte deine E-Mail angeben');
  await p.fill('#f_acc_email', 'gast@test.de'); await p.fill('#f_acc_password', 'gastpasswort1'); await p.fill('#f_acc_name', 'Gabi Gast'); await p.fill('#f_acc_phone', '0170 7777777'); await p.check('input[name=acc_terms]'); await shot('13-konto-beim-absenden');
  if (/gastpasswort1|gast@test/.test(await p.evaluate(() => JSON.stringify(sessionStorage)))) errors.push('Zugangsdaten im Entwurf gespeichert');
  await p.click('button:has-text("Kostenlos anfragen")'); await p.waitForSelector('text=Diese Anfrage sieht nur'); await shot('14-nur-ein-betrieb');
  await p.click('button:has-text("Für alle passenden Betriebe öffnen")'); await p.waitForSelector('text=Diese Anfrage sieht nur', { state: 'detached' });
  // Passwort vergessen, ändern, Konto löschen
  await logout(); await p.goto(BASE + '/#/konto?tab=anmelden'); await p.click('a:has-text("Passwort vergessen")'); await p.waitForSelector('h1:has-text("Passwort vergessen")'); await p.fill('#f_email', 'gast@test.de'); await p.click('button:has-text("Link anfordern")');
  await p.click('a:has-text("Neues Passwort festlegen")'); await p.waitForSelector('h1:has-text("Neues Passwort")'); await p.fill('#f_password', 'neuespasswort1'); await p.click('button:has-text("Passwort speichern")');
  await p.waitForSelector('h1:has-text("Willkommen zurück")'); await p.fill('#f_email', 'gast@test.de'); await p.fill('#f_password', 'neuespasswort1'); await p.click('form button[type=submit]');
  await p.waitForSelector('h1:has-text("Was braucht dein Auto")'); await p.goto(BASE + '/#/mein-profil'); await p.waitForSelector('summary:has-text("Passwort ändern")'); await p.waitForTimeout(900); await p.click('summary:has-text("Konto löschen")'); await shot('15-profil');
  await p.fill('.acc-del input[type=password]', 'neuespasswort1'); await p.check('.acc-del input[type=checkbox]'); await p.click('button:has-text("Konto löschen")');
  await p.waitForSelector('h1:has-text("Wie können wir dir helfen")');

  // Testdaten löschen
  await p.goto(BASE + '/#/start'); await p.waitForSelector('h1:has-text("Was braucht dein Auto")');
  p.once('dialog', (d) => d.accept());
  await p.click('footer button:has-text("Testdaten löschen")'); await p.waitForSelector('.w-logo');
  await p.goto(BASE + '/#/auftraege'); await p.waitForSelector('text=Keine passenden Anfragen');
  await browser.close();
  if (errors.length) { console.log('FEHLER:\n' + errors.join('\n')); process.exit(1); }
  console.log('Netlify-Testversion ok');
})().catch((e) => { console.error(e.message); console.log(errors.join('\n')); process.exit(1); });
