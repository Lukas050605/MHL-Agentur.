# MHL Agentur – Aufbereitung mobil, in der Halle & Lackschäden

Vermittlungsplattform: Kunden stellen kostenlos Anfragen ein, Fahrzeugaufbereiter und Lack-Fachbetriebe geben Angebote ab.
Die Agentur erhält 16 % Vermittlung (einstellbar) auf den Festpreis des Betriebs. Der Kunde zahlt sie als Teil des Gesamtpreises.

## Technik

- **Node.js ≥ 22.5** mit Express. Die Datenbank ist **SQLite** (eingebautes `node:sqlite`) und liegt dauerhaft in `data/plattform.sqlite`.
- **Anmeldung:** Passwörter werden mit scrypt gehasht. Sitzungen laufen über ein HttpOnly-Cookie mit SameSite=Lax. Schreibende Aufrufe sind gegen CSRF geschützt.
- **Rechte:** Alle Berechtigungsprüfungen laufen auf dem Server. Private Daten werden gar nicht erst ausgeliefert, nicht bloß im Frontend ausgeblendet.
- **Uploads:**
  - Der Dateityp wird an den echten Bytes erkannt. Erlaubt sind JPG und PNG, für Nachweise zusätzlich PDF.
  - EXIF-, GPS- und Text-Metadaten werden entfernt.
  - Dateien werden unter Zufallsnamen in `data/uploads/` gespeichert, nicht öffentlich. Ausgeliefert werden sie erst nach einer Rechteprüfung.
- **Geldbeträge** werden ausschließlich in Cent und auf dem Server berechnet (`src/money.js`).
- **Frontend:** Vanilla JS ohne Build-Schritt (`public/`). Schriften liegen lokal, es gibt kein externes CDN und kein Tracking.

## Starten (lokal)

```bash
npm install
ADMIN_PASSWORD='ein-langes-passwort' npm run create-admin -- du@example.de "Dein Name"
npm start            # http://localhost:3000
```

Einen Administrator legst du **nur per Kommandozeile** an. Über die Website kann sich niemand selbst zum Admin machen.

Umgebungsvariablen:
- `PORT` (Standard 3000)
- `DATA_DIR` (Ordner für Datenbank und Uploads, Standard `data`)
- `SECURE_COOKIES=1` hinter HTTPS
- `ADMIN_DEVICE_LOCK=1`: Verwaltung nur im zuerst angemeldeten Browser. Zurücksetzen (Gerät und Passwort): `ADMIN_RESET` auf einen neuen Wert setzen und neu starten.

## Testen (Codespaces, Demo-Zugänge, automatische Tests)

Siehe **[TESTEN.md](TESTEN.md)**. Kurz: `npm run demo` startet die Website mit Demo-Konten, und auf GitHub laufen bei jeder Änderung alle Tests automatisch.

## Tests

```bash
npm test                                   # 13 API-Tests: Rechte, Provision, Storno, Doppelabrechnung, Uploads, Filter, Kalender …
BASE=http://localhost:3000 SHOTS=/tmp node test/e2e/flow.js   # Browser-Durchlauf am Handy (Playwright nötig)
```

## Postleitzahlen (für Umkreis und Entfernung)

Rund 10.800 deutsche Postleitzahlen mit Koordinaten liegen in `src/plz-data.js` und werden beim ersten Start automatisch geladen. Quelle: GeoNames, Lizenz CC BY 4.0 (Quellenangabe steht im Impressum). Neuere Daten importierst du bei Bedarf mit `npm run import-plz -- DE.txt`.

## E-Mails einschalten

Mails gehen raus bei neuer oder direkter Anfrage (Betrieb), neuem Angebot, Termin und Fertigmeldung (Kunde), Beauftragung (Betrieb) und „Passwort vergessen“. Dafür setzt du auf dem Server diese Umgebungsvariablen (nie ins Repository schreiben):

| Variable | Beispiel |
|---|---|
| `SMTP_HOST` | `smtp.dein-anbieter.de` |
| `SMTP_PORT` | `587` (oder `465`) |
| `SMTP_USER`, `SMTP_PASS` | Zugang vom Mailanbieter |
| `MAIL_FROM` | `MHL Agentur <info@deine-domain.de>` |
| `PUBLIC_URL` | `https://deine-domain.de` |

Fehlt `SMTP_HOST`, `MAIL_FROM` oder `PUBLIC_URL`, bleibt der Versand aus und die Seite sagt das ehrlich.

## Online stellen

Netlify hostet nur statische Seiten (dafür gibt es die Browser-Demo, siehe TESTEN.md). Die echte Plattform braucht einen **Server mit dauerhaftem Speicher**, zum Beispiel:
- einen kleinen VPS (Hetzner, netcup) mit Node 22 und einem Reverse-Proxy (Caddy oder nginx) für HTTPS
- Render oder Fly.io mit einem Persistent Volume für `DATA_DIR`

Wichtig:
- Sichere `DATA_DIR` regelmäßig, also Datenbank **und** Uploads.
- Setze hinter HTTPS `SECURE_COOKIES=1`.
- Wähle einen Hoster in der EU und schließe einen Vertrag zur Auftragsverarbeitung (AV-Vertrag).

## Was tatsächlich funktioniert

- **Konten:** Registrierung und Anmeldung für Kunden und Betriebe. Administratoren entstehen nur per Kommandozeile.
- **Einstieg:** Begrüßungs-Animation → „Wie können wir dir helfen?“ (Ich bin Dienstleister / Ich suche eine Dienstleistung, animiert) → Registrierung mit vorausgewählter Rolle.
- **Für Firmen (B2B, `#/b2b`):** Autohäuser, Fuhrparks und Leasingfirmen beschreiben ihren Bedarf in einem Satz. **MHL Match** (regelbasiert, keine KI, `src/match.js`) erkennt Leistungen, PLZ/Ort, Umkreis, Menge, Rhythmus und Arbeitsort und zeigt passende Betriebe mit „Passung in %“ und Gründen. Keine bezahlten Platzierungen. „Anfrage für Ihre Flotte stellen“ füllt den Anfrage-Assistenten vor.
- **Preise (`#/abos`):** MHL startet auf Provisionsbasis: Der Betrieb nennt seinen Festpreis (`fixed_cents`), 16 % Vermittlung kommen oben drauf, der Kunde zahlt den Gesamtpreis (`gross_cents`) an den Betrieb, der die Vermittlung weitergibt (Satz änderbar, USt. auf die Provision 0 % = Kleinunternehmer, änderbar unter „Einstellungen“). Drei Abos sind als „Bald verfügbar“ zu sehen, bis die Verwaltung sie auf „buchbar“ stellt: **Basis**, **Exklusiv** (Gebietsschutz je Bereich und Region) und **B2B** (Firmenaufträge über MHL). Name, Preis, Kurzbeschreibung, Leistungen, Mindestlaufzeit und „buchbar“ pflegt die Verwaltung unter „Abos & Partner“. Dienstleister fragen ihr Abo unter „Mein Auftritt → Mein Abo“ an, die Verwaltung schaltet es frei.
- **Partnerprogramm (`#/partner`, `#/partnerbereich`):** Dienstleister und Vertriebspartner (eigene Rolle, nur mit Gewerbe) verkaufen das **CAR CARE VALU Pflege-Abo**. Ihr Werbe-Link führt auf `#/valu` (Anfrageformular mit vorausgefülltem Partner-Code). Belohnung: Rabatt auf das eigene MHL-Abo als Staffel (Start: 1 = 10 %, 3 = 25 %, 5 = 50 %, 10 = 100 %, änderbar). Ein Valu-Kunde zählt erst, wenn die Verwaltung Abschluss **und** erste Zahlung bestätigt hat, und nur, solange sein Abo läuft. Partner sehen nur Name/Firma und Stand, keine Kontaktdaten.
- **Preisvergleich:** `#/start` (`public/js/pages-vergleich.js`). Vergleicht die „ab“-Preise der Betriebe inklusive Vermittlung nach Leistung, Ort und Umkreis. Aus der Adresse wird im Browser nur die Postleitzahl genommen, Ortsnamen löst `/api/orte` auf.
- **Marke und Fuchs:** Logo in `public/img/` (`logo-schild.webp` Fuchs vor Schild für Begrüßung und Startseite, `marke-teilen.jpg` Vorschaubild beim Teilen; Slogan über `A.slogan()`, `logo-quer.webp` für dunkle Kopfzeilen, Favicons). Der Fuchs wird in `public/js/fuchs.js` gezeichnet, seine Bewegung steht in `public/fuchs.css`. `A.fuchs(pose)` = ganzer Körper, `A.fuchsBueste(pose)` = Oberkörper, `A.fuchsSagt(pose, text)` = mit Sprechblase, `A.fuchsKopf()` = Gesicht (Laden, später KI-Assistent). Kopf, Jacke, Arme und Schweif sind Ebenen aus der freigegebenen Vorlage (`fuchs-*.webp`), nur die Gesten werden dazugezeichnet. Posen: `marke`, `hallo`, `zeigt`, `sucht`, `prueft`, `jubelt`. Aussehen, Kleidung und Farben nur dort ändern, damit er überall gleich bleibt.
- **Hell/Dunkel:** Umschalter (Sonne/Mond) in der Kopfzeile; ohne eigene Wahl gilt die Systemeinstellung. Gespeichert im Browser.
- **Animationen:** sanfte Seitenübergänge, Karten erscheinen nacheinander, Hover-Effekte, Sterne füllen sich, Swipe-Karten rücken nach. Bei „Bewegung reduzieren“ im System abgeschaltet.
- **Aufträge finden per Swipe (Dienstleister):** offene Anfragen als Kartenstapel. Nach rechts = merken (→ „Gemerkt“, von dort Angebot abgeben), nach links = weg (serverseitig gespeichert, geräteübergreifend). Rückgängig-Knopf, Pfeiltasten am Computer, Filter einklappbar, „Übersprungene wieder anzeigen“. Umschalter „Als Liste“ für die bisherige Ansicht.
- **Dienstleister-Anmeldung:** eigenes Formular (Name des Auftritts, Einzelperson/Team/Unternehmen, PLZ/Ort, mobil/Halle, Leistungen).
- **Dienstleisterbereich „Dein Auftritt bei MHL“** (`#/auftritt`, helles Design): Übersicht mit Leistungsbereichen, „Noch offen“-Hinweis, Karten für Portfolio, Profilkarte und Bewertungen; Portfolio (Bilder, Vorher-nachher, Video-Links, Leistungen, Einsatzgebiet), Bewertungen & Ranking, Profilkarte (Foto/Logo), Website & Inhalte (geplant: kleine Website, Videodrehs; Abo-Umfang offen).
- **Bewertungen:** Kunden vergeben 1–5 Sterne und Stärken, erst wenn ein Auftrag von beiden Seiten bestätigt ist, je Auftrag einmal. Neben dem Durchschnitt steht immer die Anzahl; neue Anbieter zeigen „Noch keine Bewertungen“. Ranking je Art (Einzelperson/Team/Unternehmen), gewichtet nach Anzahl. Abo oder Zahlungen haben keinen Einfluss.
- **Mitarbeiter (`#/mitarbeiter`):** Team anlegen, Autos zuteilen, Kunden bewerten die Arbeit des zugeteilten Mitarbeiters mit 1–5 Sternen. Pro Mitarbeiter schaltet der Inhaber „Im Profil zeigen“ ein (Standard: aus, nur mit Einverständnis des Mitarbeiters). Dann erscheint er auf der Profilseite unter „Unser Team“ mit Vorname, Rolle und Sternen samt Anzahl. Nachname und Telefon werden nie öffentlich ausgeliefert. Jeder Mitarbeiter kann ein Foto bekommen (Metadaten werden entfernt; öffentlich abrufbar nur bei Freigabe, sonst nur für den eigenen Betrieb und Kunden, deren Auto er betreut). Teamkarten mit Leuchtring in der Mitarbeiterfarbe neigen sich in 3D zur Maus (aus bei „Bewegung reduzieren“). Als Wunsch-Mitarbeiter wählbar sind nur freigegebene Mitarbeiter. Im Bereich „Mein Team“ gibt es die Tabs Mitarbeiter, Kundenansicht und Bewertung (jede Mitarbeiter-Bewertung einzeln, Rangliste). Teamkarten drehen sich per „Details“ in 3D um (hinten: Telefon, aktuelle Autos, Zuteilen, „+ Auto zuteilen“). Der 3D-Schalter dort schaltet Neigen und Umdrehen ab (gespeichert im Browser). Die Bewertungsseite zeigt links den Auftrag, rechts Sterne, Stärken als Chips, Kommentar und eigene Sterne für den Mitarbeiter.
- **Profilkarte** in Suche und Ranking: Foto/Logo, Name, Art, Ort, Sterne, die drei häufigsten Stärken aus Bewertungen; Klick öffnet das vollständige Portfolio.
- **Suche (`#/start`, ohne Konto):** Bedarf antippen, Adresse eingeben, Preise vergleichen (siehe Preisvergleich). Gäste können nur schauen: „Anfragen“ führt erst zur Anmeldung und danach mit derselben Auswahl weiter. Auf Seiten für Dienstleister und Partner steht der Vergleich nicht im Menü.
- **Anfrage:** zwei Schritte (Was und wo, Dein Auto), nur mit Kundenkonto. Beschreibung, Budget und weitere Angaben sind freiwillig. Die genaue Anschrift wird erst bei der Beauftragung gefragt.
- **Tutorial (`#/tutorial`):** Mitmach-Tour. Der Fuchs wechselt durch die echten Seiten, markiert die Stelle und merkt, wenn etwas gespeichert wurde. Er klickt nie selbst. Einzelne Bereiche oder der ganze Rundgang, mit Pause und Weitermachen. Ablauf in `public/js/tour.js`, Schritte in `public/js/pages-tutorial.js`; bei neuen oder umbenannten Knöpfen dort `ziel` und Text mitpflegen.
- **Profilbild:** Betriebe laden ihr Bild direkt auf der Profil-Seite hoch (öffentlich). Bilder von Kunden sieht nur ein beauftragter Betrieb.
- **Heute (`#/heute`):** Startseite für Betriebe mit offenen Aufgaben, neuen Anfragen und nächsten Terminen. Am Handy führt eine Leiste unten durch die Hauptbereiche, alles andere steht unter „Profil“.
- **Kundenprofil:** Name, Telefon und Fahrzeuge mit **letzter Reinigung**. Das Datum aktualisiert sich automatisch, sobald ein Auftrag über die Plattform beidseitig bestätigt ist, und lässt sich manuell eintragen.
- **Anfragen verwalten:** Kunden können Anfragen bearbeiten, Fotos ergänzen und Anfragen zurückziehen, solange nichts vergeben ist.
- **Auftragsübersicht:**
  - Betriebe sehen nur PLZ-Bereich, Ort, Leistung, Fahrzeug, Budget und Beschreibung, keine Namen und keine Kontaktdaten.
  - Filter: Ort/PLZ, Umkreis, mobil oder Werkstatt, Lack, Leistung, Budget, Privat oder Flotte, einmalig oder regelmäßig.
  - Sortierung: neueste zuerst, Entfernung, Budget.
  - Leere Ergebnisse und Fehler werden verständlich angezeigt.
- **Betriebsprofil:**
  - Firmendaten, Leistungen, mobiles Einsatzgebiet, Halle/Werkstatt und Umsatzsteuerstatus (regelbesteuert oder Kleinunternehmer).
  - Arbeitsbeispiele und Nachweise lassen sich hochladen.
  - Selbstauskunft und **von der Agentur dokumentierte Prüfungen** werden getrennt geführt.
- **Angebote:**
  - Pflichtangaben: Leistungsumfang, Ort, Termin, Endpreis inklusive Steuern, Anfahrt, Zusatzleistungen und Dauer.
  - Vor dem Absenden zeigt der Server die Provisionsvorschau: netto, Satz, Provision, Umsatzsteuer und Restbetrag.
  - Eine mobile Lackreparatur ist nur möglich, wenn der Fachbetrieb die Machbarkeit bestätigt.
- **Beauftragung:**
  - Der Kunde vergleicht die Angebote und beauftragt verbindlich.
  - Dabei bestätigt er, dass der Vertrag direkt mit dem Betrieb zustande kommt und die Agentur nur vermittelt.
  - Erst danach werden die Kontaktdaten gegenseitig freigegeben.
- **Nach der Beauftragung läuft alles über die Website:**
  - **Nachrichten** im Auftrag, nur für die Beteiligten.
  - Der Betrieb trägt den **Termin** ein, der Kunde sieht ihn.
  - Der Betrieb hat ein **Dashboard mit Kalender**: Monatsansicht und Liste, eigene Blockzeiten und Aufträge ohne festen Termin.
- **Statusablauf:**
  - Betrieb: vergeben → in Bearbeitung → Fertigstellung gemeldet.
  - Betrieb und Kunde bestätigen getrennt Durchführung und Zahlung. Weichen ihre Beträge ab, geht der Auftrag in **Klärung**.
  - Stornieren ist nur vor der Fertigmeldung möglich.
- **Provisionen:**
  - Stufen: voraussichtlich → abrechenbar (erst nach beidseitiger Bestätigung) → Rechnung erstellt (fortlaufende, eindeutige Nummer) → bezahlt (erst wenn die Zahlungseingänge erfasst sind).
  - Stornierungen und Rückerstattungen werden berücksichtigt.
  - Pro Auftrag ist nur eine Provision möglich, das sichert die Datenbank mit `UNIQUE` ab.
- **Verwaltung:**
  - Anfragen, Betriebe und Nachweise prüfen, Meldungen bearbeiten, Aufträge und Streitfälle klären, Rückerstattungen erfassen.
  - Provisionen und tatsächliche Zahlungseingänge werden getrennt ausgewertet.
  - Den Provisionssatz kann die Verwaltung ändern. Die Änderung gilt nur für künftige Angebote, der Satz wird je Angebot und Auftrag gespeichert.
  - CSV-Export und Protokoll sind enthalten.

## Online-Zahlung einschalten (Stripe Connect)

1. Stripe-Konto für die MHL Agentur anlegen und dort **Connect** einrichten (Plattform, Betriebe mit eigenem Konto).
2. Bei Render unter **Environment** `STRIPE_SECRET_KEY` eintragen, erst `sk_test_…`, später `sk_live_…`. Nie ins Repository schreiben.
3. Neu starten. Den Webhook legt der Server selbst an. Im Protokoll steht „Online-Zahlung ist an“.

### Sicherer Ablauf (immer aktiv, wenn der Server normal startet)

1. **Beauftragen = Anzahlung.** Ohne bestätigte Stripe-Zahlung gibt es keinen Auftrag und keine Kontaktdaten. Anzahlung: 20 % vom Gesamtpreis, mindestens Vermittlung + 0,50 €. Die Vermittlung geht als `application_fee_amount` sofort an MHL.
2. **Rest nach der Arbeit.** Der Betrieb lädt ein Nachher-Foto hoch und meldet fertig, der Kunde zahlt den Rest online. Macht er 3 Tage nichts, wird automatisch abgebucht (Zustimmung bei der Anzahlung). Bei echtem Geld nur mit eingerichtetem E-Mail-Versand. Bar ist gesperrt.
3. **Absagen:** Betrieb sagt ab, erscheint nicht oder reagiert 48 h nicht → Kunde bekommt alles zurück, der Betrieb trägt die Vermittlung. Ab 2 Absagen in 90 Tagen Prüfung durch die Verwaltung (keine automatische Sperre). Widerrufe gehen über `#/widerruf` ein und halten den Auftrag an. Kunde sagt ab → MHL behält die Vermittlung. Betrieb reagiert 48 h nicht → Kunde kann kostenlos absagen.
4. **Nicht erschienen / Problem:** Die Verwaltung entscheidet unter „Aufträge“. Rückzahlungen laufen automatisch über Stripe und werden bei Fehlern stündlich wiederholt.
5. **Neue Betriebe** brauchen eine Freigabe unter „Betriebe“ und ein verbundenes Stripe-Konto.
6. **Abo-Betriebe** (aktiv und bezahlt unter „Abos & Partner“) zahlen keine Vermittlung und dürfen bar abrechnen.

Ohne `STRIPE_SECRET_KEY` sind Beauftragungen gesperrt. Kontaktdaten in Texten erkennt `src/kontakt.js`.

- Test und echt sind getrennt: Nach dem Wechsel auf `sk_live_…` verbindet sich jeder Betrieb neu.
- Erstattet ein Betrieb selbst in seinem Stripe-Konto, gilt: Die Verwaltung bekommt eine Meldung, die Vermittlung geht in Klärung und wird **nicht** automatisch zurückgezahlt.
- Zieht die Plattform auf eine eigene Domain um, `PUBLIC_URL` anpassen. Der Webhook wird beim Start neu angelegt.

## Noch nicht aktiv (ehrlich gekennzeichnet)

| Funktion | Was fehlt | Wie aktivieren |
|---|---|---|
| E-Mails (neues Angebot, Passwort vergessen) | Server und SMTP-Zugang | siehe „E-Mails einschalten“ |
| Online-Zahlung | `STRIPE_SECRET_KEY` | siehe „Online-Zahlung einschalten“. Ohne Schlüssel gibt es keinen Bezahlknopf |
| PDF-Rechnungen der Agentur | Rechnungsvorlage mit deinen Firmendaten | Rechnungsnummer wird vergeben, Rechnung vorerst im Buchhaltungsprogramm schreiben |
| Virenscan für Uploads | z. B. ClamAV auf dem Server | optional, empfohlen für Nachweis-PDFs |

## Rechtliches

Datenschutz, Vermittlungsbedingungen und Verbraucherinformationen sind noch nicht anwaltlich geprüft. Offene Prüfpunkte sind auf den Seiten markiert, aber nur für die Verwaltung sichtbar.
