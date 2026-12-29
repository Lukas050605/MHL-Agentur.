'use strict';
// Tutorial: Der Fuchs führt je Bereich durch die echten Seiten (Ablauf in tour.js). Hier stehen die Schritte und die Übersicht.
(() => {
  const A = window.App, el = A.el;
  // ---------- Passende echte Seite suchen: den eigenen Auftrag, die eigene Anfrage … ----------
  const auftrag = (...st) => async () => { const o = (await A.get('/api/my/orders')).orders.find((x) => !st.length || st.includes(x.status)); return o ? '#/auftrag/' + o.id : null; };
  const anfrage = (test) => async () => { const r = (await A.get('/api/my/requests')).requests.find(test); return r ? '#/anfrage/' + r.id : null; };
  const job = async () => {
    const m = (await A.get('/api/my/bookmarks')).jobs[0]; if (m) return '#/job/' + m.id;
    for (const q of ['matching=1&', '']) { const j = (await A.get(`/api/jobs?stapel=1&${q}sort=new`)).jobs[0]; if (j) return '#/job/' + j.id; }
    return null;
  };
  const AUFTRAG = /^#\/auftrag\/\d+$/, ANFRAGE = /^#\/anfrage\/\d+$/;
  const KEIN_AUFTRAG = 'Dafür brauchst du einen laufenden Auftrag. Sobald einer da ist, zeig ich dir die Stelle direkt darin.';
  const val = (n) => { const e = document.querySelector(`#app [name="${n}"]`); return !!(e && e.value.trim()); };

  // Schritte für die Mitmach-Tour, die Felder erklärt tour.js
  A.GUIDES = {
    // ---------- Kunden ----------
    suchen: { rolle: 'kunde', icon: '🔍', titel: 'Preise vergleichen', kurz: 'In drei Klicks zu den Preisen in deiner Nähe', steps: [
      { t: 'Was braucht dein Auto?', x: 'Sauber machen, Politur oder ein Kratzer. Genauer wird’s erst später.', wo: '#/start', ziel: ['.needs'], tun: 'Tipp das passende Bild an.', klick: true },
      { t: 'Deine Adresse', x: 'Die Postleitzahl reicht. Ich suche erst im Umkreis von 25 km. Ist da niemand, gehe ich von allein auf 50 und dann auf 100 km.', wo: '#/start', ziel: ['.find input[name=plz]'], tun: 'Gib deine Adresse oder Postleitzahl ein.', feld: true, schon: () => val('plz') },
      { t: 'Preise anzeigen', x: 'Jetzt vergleiche ich für dich. Ein Konto brauchst du dafür nicht.', wo: '#/start', ziel: ['.find button::Preise vergleichen'], tun: 'Tipp auf „Preise vergleichen“.', klick: true },
      { t: 'Betriebe vergleichen', x: 'Oben wählst du Leistung, Umkreis und Sortierung. Bei jedem Betrieb siehst du Preis, Entfernung und Sterne. „Ansehen“ zeigt Bilder und Bewertungen.', wo: '#/start', ziel: ['#treffer .pcard', '#treffer'], vorher: ['.find button::Preise vergleichen'], vorherText: 'Gib deine Adresse ein und tipp auf „Preise vergleichen“.' },
    ] },
    anfrage: { rolle: 'kunde', icon: '📝', titel: 'Anfrage stellen', kurz: 'Einmal ausfüllen, Angebote bekommen', steps: [
      { t: 'Was soll gemacht werden?', x: 'Du kannst mehrere Leistungen auswählen. Die Anfrage kostet nichts.', wo: '#/anfrage/neu', ziel: ['input[name=services]'], tun: 'Tipp alles an, was du brauchst.', feld: true },
      { t: 'Wo soll es passieren?', x: 'Der Betrieb kommt zu dir oder du bringst das Auto hin. „Beides okay“ bringt dir die meisten Angebote.', wo: '#/anfrage/neu', ziel: ['input[name=location_pref]'], tun: 'Wähl aus, was dir passt.', feld: true },
      { t: 'Deine Postleitzahl', x: 'Betriebe sehen nur Ort und PLZ-Bereich, nicht deinen Namen. Den Ort trage ich von allein ein.', wo: '#/anfrage/neu', ziel: ['#wizardForm input[name=plz]', 'input[name=plz]'], tun: 'Gib deine Postleitzahl ein.', feld: true, schon: () => val('plz') },
      { t: 'Weiter zu deinem Auto', x: 'Der erste Teil ist fertig.', wo: '#/anfrage/neu', ziel: ['.wiz-actions button::Weiter'], tun: 'Tipp auf „Weiter“ in der Anfrage.', klick: true },
      { t: 'Welches Auto?', x: 'Marke, Modell und Typ reichen. Hast du ein Auto gespeichert, wählst du es einfach aus.', wo: '#/anfrage/neu', ziel: ['input[name=vehicle_id]', 'input[name=vehicle_make]'], vorher: ['.wiz-actions button::Weiter'], vorherText: 'Tipp erst unten in der Anfrage auf „Weiter“.', tun: 'Wähl dein Auto oder trag es ein.', feld: true },
      { t: 'Ein Foto hilft', x: 'Mit Bild kann der Betrieb den Preis viel besser schätzen. Bitte ohne Kennzeichen und Personen.', wo: '#/anfrage/neu', ziel: ['input[name=photo_detail]', 'input[name=photo_allgemein]'], vorher: ['.wiz-actions button::Weiter'], tun: 'Wähl ein Foto aus. Das ist freiwillig.', feld: true },
      { t: 'Absenden', x: 'Bist du neu hier, legst du dabei ein kostenloses Konto an. Dort kommen deine Angebote an.', wo: '#/anfrage/neu', ziel: ['.wiz-actions button::Kostenlos anfragen'], vorher: ['.wiz-actions button::Weiter'], vorherText: 'Tipp in der Anfrage auf „Weiter“, bis der Knopf zum Absenden kommt.', tun: 'Schau alles noch mal an und schick die Anfrage ab.', ok: /^POST \/api\/requests$/, echt: 'Das ist eine echte Anfrage, Betriebe sehen sie sofort. Willst du nur schauen, überspring das.' },
      { t: 'Später noch ändern', x: 'Solange du niemanden beauftragt hast, kannst du die Anfrage bearbeiten, Fotos ergänzen oder sie zurückziehen.', wo: '#/meine-anfragen', pfad: ANFRAGE, ziel: ['a::Bearbeiten', 'article a.btn', '.card.empty'] },
    ] },
    angebote: { rolle: 'kunde', icon: '💶', titel: 'Angebote & Beauftragen', kurz: 'Vergleichen und den Richtigen wählen', steps: [
      { t: 'Deine Anfragen', x: 'Hier stehen alle deine Anfragen. Neue Angebote meldet dir auch die Glocke oben.', wo: '#/meine-anfragen', ziel: ['article a::Angebote vergleichen', 'article', '.card.empty'] },
      { t: 'Angebote vergleichen', x: 'Du siehst Gesamtpreis, Termin, Dauer und was genau gemacht wird. Der Gesamtpreis ist der Festpreis des Betriebs plus die Vermittlung von MHL.', wo: anfrage((r) => r.offers && !r.order_id), sonst: '#/meine-anfragen', pfad: ANFRAGE, leer: 'Gerade liegt dir noch kein Angebot vor. Sobald eins da ist, siehst du es in deiner Anfrage.', ziel: ['.main article'] },
      { t: 'Nicht nur auf den Preis schauen', x: 'Lies den Leistungsumfang und tipp auf den Namen des Betriebs, um Bilder und Bewertungen zu sehen. Das günstigste Angebot ist nicht immer das passende.', wo: anfrage((r) => r.offers && !r.order_id), sonst: '#/meine-anfragen', leer: 'Das zeig ich dir, sobald ein Angebot da ist.', ziel: ['.main article h3'] },
      { t: 'Verbindlich beauftragen', x: 'Du gibst deine Anschrift an und zahlst etwa 20 % online an. Erst dann bekommt dieser Betrieb deine Kontaktdaten. Der Vertrag läuft direkt zwischen dir und dem Betrieb.', wo: anfrage((r) => r.offers && !r.order_id), sonst: '#/meine-anfragen', leer: 'Der Knopf heißt „Weiter zur Bestellung“ und steht unter jedem Angebot.', ziel: ['button::Weiter zur Bestellung'], tun: 'Tipp darauf, wenn du dich entschieden hast. Du siehst dann erst alle Einzelheiten.', klick: true, echt: 'Erst mit „Zahlungspflichtig bestellen“ im nächsten Fenster wird es verbindlich.' },
    ] },
    auftrag: { rolle: 'kunde', icon: '🚗', titel: 'Auftrag & Bewertung', kurz: 'Vom Termin bis zu den Sternen', steps: [
      { t: 'Der Termin', x: 'Der Betrieb trägt den Termin ein, du siehst ihn hier.', wo: auftrag('vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'bestaetigt', 'abgeschlossen'), sonst: '#/meine-anfragen', leer: 'Du hast noch keinen Betrieb beauftragt. Danach findest du den Termin in deinem Auftrag.', ziel: ['.card.stack h2::Termin'] },
      { t: 'Nachrichten schreiben', x: 'Fragen klärst du direkt hier mit dem Betrieb. Eine Meldung kommt über die Glocke.', wo: auftrag('vergeben', 'in_bearbeitung', 'fertig_gemeldet'), sonst: '#/meine-anfragen', leer: KEIN_AUFTRAG, ziel: ['textarea[name=body]'], tun: 'Schreib dem Betrieb, wenn du etwas wissen willst.', ok: /^POST \/api\/orders\/\d+\/messages$/ },
      { t: 'Fotos ansehen und Rest bezahlen', x: 'Ist die Arbeit fertig, siehst du die Fotos und bezahlst den Rest online. Machst du nichts, wird er nach 3 Tagen automatisch abgebucht. Zahl nichts bar, sonst bist du nicht geschützt.', wo: auftrag('fertig_gemeldet'), sonst: '#/meine-anfragen', leer: 'Bei dir ist gerade keine Arbeit fertig gemeldet. Wenn es so weit ist, bekommst du eine Meldung.', ziel: ['.main .card'] },
      { t: 'Etwas stimmt nicht?', x: 'Nutze „Problem melden“ oder „Betrieb ist nicht erschienen“. MHL prüft das und die Restzahlung ist so lange angehalten.', wo: auftrag('vergeben', 'in_bearbeitung', 'fertig_gemeldet'), sonst: '#/meine-anfragen', leer: KEIN_AUFTRAG, ziel: ['button::Problem melden'] },
      { t: 'Absagen', x: 'Sagst du selbst ab, behält MHL die Vermittlung und du bekommst den Rest der Anzahlung zurück. Sagt der Betrieb ab, bekommst du alles zurück.', wo: auftrag('vergeben', 'in_bearbeitung'), sonst: '#/meine-anfragen', leer: KEIN_AUFTRAG, ziel: ['button::Auftrag stornieren'] },
      { t: 'Sterne vergeben', x: 'Nach der Bestätigung bewertest du den Betrieb. Dein Name steht nicht dabei.', wo: auftrag('bestaetigt', 'abgeschlossen'), sonst: '#/meine-anfragen', leer: 'Das geht, sobald ein Auftrag abgeschlossen ist.', ziel: ['.rv-submit', 'h2::ewert'], tun: 'Gib Sterne und schick die Bewertung ab.', ok: /^POST \/api\/orders\/\d+\/review$/ },
    ] },
    kundenprofil: { rolle: 'kunde', icon: '👤', titel: 'Dein Profil', kurz: 'Bild, Fahrzeuge und Passwort', steps: [
      { t: 'Profilbild', x: 'Sehen kann es nur ein Betrieb, den du beauftragt hast.', wo: '#/mein-profil', ziel: ['#profilbild'], tun: 'Tipp auf den Kreis und wähl ein Bild.', ok: /^POST \/api\/my\/photo/, schon: () => !!document.querySelector('#app .pp-round img') },
      { t: 'Fahrzeug speichern', x: 'Gespeicherte Autos wählst du bei der nächsten Anfrage einfach aus. Du siehst auch, wann die letzte Reinigung war.', wo: '#/mein-profil', ziel: ['details button::Fahrzeug hinzufügen', 'button::Fahrzeug hinzufügen'], tun: 'Trag dein Auto ein und tipp auf „Fahrzeug hinzufügen“.', ok: /^POST \/api\/my\/vehicles$/ },
      { t: 'Name und Telefon', x: 'So erreicht dich der Betrieb, den du beauftragst.', wo: '#/mein-profil', ziel: ['form::Persönliche Daten'], tun: 'Prüf deine Daten und speicher, wenn du etwas änderst.', ok: /^PUT \/api\/my\/profile$/ },
      { t: 'Passwort und Konto', x: 'Hier änderst du dein Passwort. Darunter kannst du dein Konto löschen.', wo: '#/mein-profil', ziel: ['.acc-pw'] },
    ] },
    // ---------- Betriebe ----------
    start: { rolle: 'betrieb', icon: '🚀', titel: 'Erste Schritte', kurz: 'So bist du startklar', steps: [
      { t: 'Deine Anschrift', x: 'Ohne Anschrift finden dich Kunden nicht und du kannst keine Angebote abgeben.', wo: '#/profil', ziel: ['input[name=street]'], tun: 'Trag Straße, Postleitzahl und Ort ein.', feld: true, schon: () => val('street') && val('plz') && val('city') },
      { t: 'Was machst du?', x: 'Nur zu den Leistungen, die du hier auswählst, bekommst du Anfragen.', wo: '#/profil', ziel: ['input[name=services]'], tun: 'Tipp alles an, was du anbietest.', feld: true, schon: () => !!document.querySelector('#app input[name=services]:checked') },
      { t: 'Wo arbeitest du?', x: 'Fährst du zum Kunden, gib die Kilometer an. Hast du eine Halle oder Werkstatt, hak das auch an.', wo: '#/profil', ziel: ['input[name=mobile]'], tun: 'Setz die Haken, die auf dich zutreffen.', feld: true, schon: () => !!document.querySelector('#app input[name=mobile]:checked, #app input[name=workshop]:checked') },
      { t: 'Umsatzsteuer', x: 'Kleinunternehmer oder regelbesteuert. Das muss stimmen, sonst ist die Preisrechnung falsch.', wo: '#/profil', ziel: ['input[name=vat_mode]'], tun: 'Wähl aus, was für deinen Betrieb gilt.', feld: true, schon: () => !!document.querySelector('#app input[name=vat_mode]:checked') },
      { t: 'Speichern nicht vergessen', x: 'Erst mit dem Knopf wird alles übernommen.', wo: '#/profil', ziel: ['button::Profil speichern'], tun: 'Tipp auf „Profil speichern“.', ok: /^PUT \/api\/my\/company$/ },
      { t: 'Profilbild oder Logo', x: 'Mit Bild wirkst du gleich greifbarer. Kunden sehen es schon in der Suche.', wo: '#/auftritt', ziel: ['#profilbild'], tun: 'Tipp auf den Kreis und wähl ein Bild.', ok: /^POST \/api\/my\/company\/files$/, schon: () => !!document.querySelector('#app .pp-round img') },
      { t: 'Arbeitsbilder hochladen', x: 'Zwei, drei gute Bilder reichen für den Anfang. Bitte ohne Kennzeichen.', wo: '#/auftritt?seite=portfolio', ziel: ['#up_bild'], tun: 'Wähl ein Bild und tipp auf „Hochladen“.', ok: /^POST \/api\/my\/company\/files$/ },
      { t: 'Vorher und nachher', x: 'Das überzeugt am meisten: links das Auto vorher, rechts dein Ergebnis.', wo: '#/auftritt?seite=portfolio', ziel: ['#up_vorher'], tun: 'Wähl beide Bilder und tipp auf „Vergleich hochladen“.', ok: /^POST \/api\/my\/company\/files$/ },
      { t: 'Leistungen und Preise', x: 'Mit deinem „ab“-Preis tauchst du im Preisvergleich vorne auf. Ohne Preis stehst du hinten.', wo: '#/leistungen', ziel: ['input[name^=price_]', '.svc-item'], tun: 'Trag deinen ersten „ab“-Preis ein.', feld: true, schon: () => val('price_0') },
      { t: 'Leistungen speichern', x: 'Auch hier gilt: erst speichern, dann ist es online.', wo: '#/leistungen', ziel: ['button::Leistungen speichern'], tun: 'Tipp auf „Leistungen speichern“.', ok: /^PUT \/api\/my\/services$/ },
      { t: 'Stripe-Konto verbinden', x: 'Kunden zahlen online direkt an dich. Ohne Konto kannst du keine Angebote abgeben. Halte Ausweis, IBAN und Firmendaten bereit. Danach prüft MHL deinen Betrieb und schaltet dich frei.', wo: '#/zahlungen', ziel: ['button::Mit Stripe verbinden', 'button::Bei Stripe weitermachen', 'button::Angaben ergänzen', '.card'], tun: 'Tipp auf den Knopf. Du kommst zu Stripe und danach wieder hierher zurück, ich warte.', schon: () => !!(A.company && !A.company.pay_missing && A.meta.securePay) },
      { t: 'Was kostet dich MHL?', x: 'Nichts. Du nennst deinen Festpreis und behältst ihn ganz. Die Vermittlung kommt für den Kunden oben drauf.', wo: '#/abos', ziel: ['.pv-card'] },
    ] },
    heute: { rolle: 'betrieb', icon: '🏠', titel: 'Heute', kurz: 'Deine Startseite', steps: [
      { t: 'Das steht an', x: 'Ganz oben steht, was du als Nächstes tun musst: Termin eintragen, Arbeit beginnen oder fertig melden. Antippen führt direkt hin.', wo: '#/heute', ziel: ['a.todo', '.first'], leer: 'Bei dir steht gerade nichts an. Sobald etwas zu tun ist, erscheint es hier ganz oben.' },
      { t: 'Neue Anfragen', x: 'Hier siehst du, wie viele Anfragen zu dir passen und ob eine direkt an dich ging.', wo: '#/heute', ziel: ['section::neue Anfrage'] },
      { t: 'Nächste Termine', x: 'Die nächsten drei Termine und was du diese Woche schon erledigt hast.', wo: '#/heute', ziel: ['section::Nächste Termine'], leer: 'Du hast noch keinen Termin eingetragen. Danach stehen die nächsten drei hier.' },
    ] },
    anfragen: { rolle: 'betrieb', icon: '👆', titel: 'Anfragen & Angebote', kurz: 'Swipen, merken, Preis nennen', steps: [
      { t: 'Eine Anfrage ansehen', x: 'Auf der Karte stehen Leistung, Auto, Ort und Budget. Steht „Direkt an dich“ drauf, hat ein Kunde gezielt dich gefragt. Da lohnt sich eine schnelle Antwort.', wo: '#/auftraege', ziel: ['.scard.pos0'], leer: 'Gerade gibt es keine passende Anfrage. Sobald eine da ist, liegt sie hier als Karte.' },
      { t: 'Merken oder weg', x: 'Herz oder nach rechts wischen heißt merken. Kreuz oder nach links heißt weg.', wo: '#/auftraege', ziel: ['.sw-btn.like'], tun: 'Merk dir eine Anfrage, die dir gefällt.', klick: true, leer: 'Die Knöpfe erscheinen, sobald eine Karte da ist.' },
      { t: 'Vertippt?', x: 'Mit dem Pfeil holst du die letzte Karte zurück.', wo: '#/auftraege', ziel: ['.sw-btn.undo'], leer: 'Der Pfeil steht links neben dem Kreuz, sobald Karten da sind.' },
      { t: 'Filter', x: 'Hier grenzt du Umkreis, Leistung und Budget ein.', wo: '#/auftraege', ziel: ['.sw-filter summary'] },
      { t: 'Gemerkte Anfragen', x: 'Alles mit Herz landet hier.', wo: '#/gemerkt', ziel: ['article', '.card'] },
      { t: 'Angebot ausfüllen', x: 'Trag ein, was enthalten ist, wann du kannst, wie lange es dauert und deinen Festpreis. Der Festpreis enthält Steuern und, wenn angekreuzt, die Anfahrt. Darunter siehst du gleich, was der Kunde zahlt.', wo: job, sonst: '#/gemerkt', pfad: /^#\/job\/\d+$/, leer: 'Gerade ist keine passende Anfrage offen. Öffne später eine und tipp mich im Tutorial noch mal an, dann machen wir es zusammen.', ziel: ['#angebot form', '#angebot'], tun: 'Füll die markierten Felder von oben nach unten aus.' },
      { t: 'Angebot senden', x: 'Lies noch mal drüber. Der Kunde bekommt dein Angebot sofort.', wo: job, sonst: '#/gemerkt', leer: 'Der Knopf heißt „Angebot verbindlich senden“ und steht unten im Angebot.', ziel: ['button::Angebot verbindlich senden'], tun: 'Tipp nur darauf, wenn Preis und Termin stimmen.', ok: /^POST \/api\/requests\/\d+\/offers$/, echt: 'Das Angebot ist verbindlich. Zum Üben überspring diesen Schritt.' },
      { t: 'Warten oder zurückziehen', x: 'Hier siehst du, was beim Kunden liegt. Ein offenes Angebot kannst du in der Anfrage zurückziehen und neu abgeben.', wo: '#/meine-angebote', ziel: ['.tablebox', '.card'] },
    ] },
    abwickeln: { rolle: 'betrieb', icon: '🔧', titel: 'Auftrag abwickeln', kurz: 'Von der Zusage bis zur Zahlung', steps: [
      { t: 'Deine Aufträge', x: 'Hat der Kunde angezahlt, steht der Auftrag hier und du bekommst seine Kontaktdaten.', wo: '#/meine-auftraege', ziel: ['article', '.card.empty'] },
      { t: 'Kunden anrufen', x: 'Melde dich innerhalb von 48 Stunden, sonst kann er kostenlos absagen. Name, Telefon und Anschrift stehen im Auftrag.', wo: auftrag('vergeben'), sonst: '#/meine-auftraege', pfad: AUFTRAG, leer: KEIN_AUFTRAG, ziel: ['aside .card::Diese Daten dürfen'] },
      { t: 'Termin eintragen', x: 'Datum und Uhrzeit wählen, der Kunde sieht den Termin sofort.', wo: auftrag('vergeben', 'in_bearbeitung'), sonst: '#/meine-auftraege', leer: KEIN_AUFTRAG, ziel: ['.card.stack:has(input[name=day])'], tun: 'Trag den Termin ein und tipp auf den Knopf darunter.', ok: /^PUT \/api\/orders\/\d+\/schedule$/ },
      { t: 'Vorher-Fotos', x: 'Mach Bilder, bevor du anfängst. Das ist dein Beleg, falls es später Fragen gibt.', wo: auftrag('vergeben'), sonst: '#/meine-auftraege', leer: KEIN_AUFTRAG, ziel: ['label::Vorher-Fotos', '.ns-start'] },
      { t: 'Arbeit beginnen', x: 'Erst antippen, wenn du am Auto bist.', wo: auftrag('vergeben'), sonst: '#/meine-auftraege', leer: KEIN_AUFTRAG, ziel: ['button::Arbeit beginnen'], tun: 'Tipp auf „Arbeit beginnen“, sobald du loslegst.', ok: /^POST \/api\/orders\/\d+\/start$/, echt: 'Der Kunde bekommt sofort eine Meldung. Bist du noch nicht am Auto, überspring das.' },
      { t: 'Fertigstellung melden', x: 'Lade mindestens ein Nachher-Foto hoch und melde fertig. Danach bezahlt der Kunde den Rest.', wo: auftrag('in_bearbeitung'), sonst: '#/meine-auftraege', leer: 'Du hast gerade keinen Auftrag in Arbeit. Nach „Arbeit beginnen“ steht der Knopf oben im Auftrag.', ziel: ['.ns-done'], tun: 'Foto hochladen, dann „Fertigstellung melden“.', ok: /^POST \/api\/orders\/\d+\/(report-done|review-request)$/, echt: 'Melde erst fertig, wenn die Arbeit wirklich erledigt ist.' },
      { t: 'Das Geld kommt online', x: 'Es geht auf dein Stripe-Konto und von dort auf dein Bankkonto. Nimm kein Bargeld an. Stripe nimmt eine eigene Gebühr.', wo: '#/zahlungen', ziel: ['.card'] },
      { t: 'Nicht absagen', x: 'Sagst du einen angezahlten Auftrag ab, bekommt der Kunde alles zurück und du trägst die Vermittlung. Ab 2 Absagen in 90 Tagen prüft MHL deinen Betrieb.' },
    ] },
    kalender: { rolle: 'betrieb', icon: '📅', titel: 'Kalender', kurz: 'Termine, Urlaub und Übersicht', steps: [
      { t: 'Aufträge erscheinen von allein', x: 'Jeder Auftrag mit Termin steht im Kalender. Erledigte sind ausgegraut.', wo: '#/kalender', ziel: ['.cal', '.cal-grid', 'h1'] },
      { t: 'Eigener Termin oder Urlaub', x: 'So blockst du Zeiten. Das siehst nur du mit deinem Team.', wo: '#/kalender', ziel: ['details:has(input[name=title])'], tun: 'Trag Titel, Tag und Uhrzeit ein und tipp auf „Eintragen“.', ok: /^POST \/api\/my\/calendar$/ },
      { t: 'Nach Mitarbeiter filtern', x: 'Hast du Mitarbeiter angelegt, zeigst du oben nur die Termine von einem.', wo: '#/kalender', ziel: ['.cal-filter'], leer: 'Der Filter erscheint, sobald du Mitarbeiter angelegt hast.' },
    ] },
    auftritt: { rolle: 'betrieb', icon: '⭐', titel: 'Profil & Bewertungen', kurz: 'So überzeugst du Kunden', steps: [
      { t: 'So sehen dich Kunden', x: 'Die Profilvorschau zeigt genau das, was Kunden sehen.', wo: '#/auftritt', ziel: ['.au-preview'] },
      { t: 'Über dich', x: 'Zwei, drei Sätze reichen: Was machst du, wie lange schon, was ist dir wichtig?', wo: '#/auftritt?seite=portfolio', ziel: ['textarea[name=description]'], tun: 'Schreib etwas über deinen Betrieb.', feld: true, schon: () => val('description') },
      { t: 'Speichern', x: 'Hier speicherst du Text, Art des Betriebs und Videolinks.', wo: '#/auftritt?seite=portfolio', ziel: ['form button::Speichern'], tun: 'Tipp auf „Speichern“.', ok: /^PUT \/api\/my\/auftritt$/ },
      { t: 'Bilder', x: 'Bis zu 12 Bilder und 6 Vorher-nachher-Vergleiche passen rein.', wo: '#/auftritt?seite=portfolio', ziel: ['#up_bild'], tun: 'Wähl ein Bild und lade es hoch.', ok: /^POST \/api\/my\/company\/files$/ },
      { t: 'Bewertungen', x: 'Sterne gibt es nur nach bestätigten Aufträgen. Kaufen kann man sie nicht.', wo: '#/auftritt?seite=bewertungen', ziel: ['section.card'] },
    ] },
    team: { rolle: 'betrieb', icon: '👥', titel: 'Mitarbeiter & Zugänge', kurz: 'Autos zuteilen, Rechte vergeben', steps: [
      { t: 'Mitarbeiter anlegen', x: 'Mit Name, Foto und Farbe. Danach kannst du ihm Autos zuteilen.', wo: '#/mitarbeiter', ziel: ['button::Mitarbeiter hinzufügen', 'button.tk-primary'], tun: 'Tipp auf den Knopf und leg jemanden an. Arbeitest du allein, überspring das.', ok: /^POST \/api\/my\/employees$/ },
      { t: 'So sehen Kunden dein Team', x: 'Nur wenn du es einschaltest, sehen Kunden Vorname, Rolle und Sterne. Frag deinen Mitarbeiter vorher.', wo: '#/mitarbeiter?tab=kunden', ziel: ['h1'] },
      { t: 'Eigener Login fürs Team', x: 'Verwalter, Büro, Teamleiter oder Mitarbeiter: Jeder sieht nur, was er braucht.', wo: '#/team', ziel: ['section:has(input[name=inv_role])'], tun: 'E-Mail und Rolle eintragen, dann „Einladungslink erstellen“.', ok: /^POST \/api\/my\/team\/invites$/ },
      { t: 'Abnahme', x: 'Ein Mitarbeiter meldet das Auto zur Abnahme. Du oder der Teamleiter nehmt es im Auftrag ab oder gebt es zur Nacharbeit zurück. Der Kunde sieht das nicht.', wo: '#/meine-auftraege', ziel: ['article', '.card.empty'] },
    ] },
    buero: { rolle: 'betrieb', icon: '🗂️', titel: 'Büro', kurz: 'Überblick und Unterlagen', steps: [
      { t: 'Wer macht was?', x: 'Oben siehst du dein Team und wer gerade online ist.', wo: '#/office', ziel: ['section::Team'] },
      { t: 'Offene To-dos', x: 'Alles, was noch jemand erledigen muss. Antippen klappt die Liste auf.', wo: '#/office', ziel: ['section:has(> h2)::To-dos', 'h2::To-dos'] },
      { t: 'Plantafel', x: 'Die nächsten 7 Tage auf einen Blick.', wo: '#/office', ziel: ['h2::Plantafel'] },
      { t: 'Auftragsbogen und Rechnungsdaten', x: 'Bei fertigen Aufträgen bekommst du hier einen Bogen zum Drucken und eine Datei für Lexware Office oder sevDesk. Die Rechnung schreibst du in deinem Programm.', wo: auftrag('fertig_gemeldet', 'bestaetigt', 'abgeschlossen'), sonst: '#/meine-auftraege', leer: 'Du hast noch keinen fertigen Auftrag. Danach steht der Kasten „Fertiger Auftrag fürs Büro“ im Auftrag.', ziel: ['.of-box', 'section::Fertiger Auftrag fürs Büro'] },
    ] },
    // ---------- weitere Bereiche ----------
    mitarbeiter: { rolle: 'mitarbeiter', icon: '🧽', titel: 'Als Mitarbeiter', kurz: 'Deine Autos und die Abnahme', steps: [
      { t: 'Meine Autos', x: 'Als Mitarbeiter siehst du hier nur die Autos, die dir zugeteilt sind.', wo: '#/meine-auftraege', ziel: ['article', '.card.empty'] },
      { t: 'Arbeit beginnen', x: 'Öffne das Auto und tipp erst darauf, wenn du wirklich loslegst.', wo: auftrag('vergeben'), sonst: '#/meine-auftraege', pfad: AUFTRAG, leer: 'Gerade wartet kein Auto auf dich. Sonst steht der Knopf oben im Auftrag.', ziel: ['button::Arbeit beginnen'], tun: 'Tipp auf „Arbeit beginnen“, sobald du am Auto bist.', ok: /^POST \/api\/orders\/\d+\/start$/, echt: 'Der Kunde bekommt sofort eine Meldung.' },
      { t: 'Zur Abnahme melden', x: 'Bist du fertig, schreib dazu, was wichtig ist. Dein Teamleiter schaut drüber.', wo: auftrag('in_bearbeitung'), sonst: '#/meine-auftraege', leer: 'Gerade ist kein Auto in Arbeit. Nach dem Start steht der Knopf oben im Auftrag.', ziel: ['.ns'], tun: 'Melde das Auto, wenn alles erledigt ist.', ok: /^POST \/api\/orders\/\d+\/(review-request|report-done)$/, echt: 'Nur melden, wenn du wirklich fertig bist.' },
      { t: 'Termine', x: 'Im Kalender siehst du deine Einsätze.', wo: '#/kalender', ziel: ['.cal', '.cal-grid', 'h1'] },
    ] },
    firmen: { rolle: 'firma', icon: '🏢', titel: 'Für Firmen', kurz: 'Autohaus, Fuhrpark und Leasing', steps: [
      { t: 'Bedarf in einem Satz', x: 'Zum Beispiel: „30 Transporter in 61130, jede Woche innen reinigen, bei uns vor Ort“.', wo: '#/b2b', ziel: ['#b2bText'], tun: 'Schreib deinen Bedarf rein oder tipp auf ein Beispiel darunter.', feld: true },
      { t: 'Passende Betriebe finden', x: 'MHL liest Leistung, Ort, Menge und Rhythmus heraus. Fehlt etwas, ergänzt du den Satz.', wo: '#/b2b', ziel: ['button::Passende Betriebe finden'], tun: 'Tipp auf „Passende Betriebe finden“.', klick: true },
      { t: 'Das Ergebnis', x: 'Die Prozentzahl zeigt, wie gut Leistung, Entfernung, Bewertungen und Größe passen. Bezahlte Plätze gibt es nicht. Von dort übernimmst du alles mit einem Knopf in die Anfrage.', wo: '#/b2b' },
    ] },
    partner: { rolle: 'partner', icon: '🤝', titel: 'Partnerprogramm', kurz: 'Valu-Abos empfehlen, Rabatt bekommen', steps: [
      { t: 'Die drei Modelle', x: 'Heute läuft die Provisionsbasis. Abos und der Verkauf von Valu-Abos kommen bald.', wo: '#/partner', ziel: ['.pw-mini'] },
      { t: 'Dein Werbe-Link', x: 'Im Partnerbereich bekommst du einen Link mit deinem Code. Wer darüber das CAR CARE VALU Pflege-Abo anfragt, wird dir zugeordnet.', wo: '#/partner', ziel: ['.pp-top'] },
      { t: 'Wann ein Kunde zählt', x: 'Sobald das Abo abgeschlossen und das erste Mal bezahlt ist, und so lange es läuft. Je mehr Kunden, desto mehr Rabatt auf dein MHL-Abo.', wo: '#/partner' },
    ] },
    verwaltung: { rolle: 'admin', icon: '🛡️', titel: 'Verwaltung', kurz: 'Prüfen, klären, einstellen', steps: [
      { t: 'Übersicht', x: 'Zeigt, was gerade offen ist.', wo: '#/verwaltung', ziel: ['.card.stack', 'h1'] },
      { t: 'Betriebe & Nachweise', x: 'Hier prüfst du hochgeladene Nachweise und hältst fest, was du wann geprüft hast.', wo: '#/verwaltung?tab=betriebe', ziel: ['.card.stack'] },
      { t: 'Meldungen', x: 'Was Kunden und Betriebe gemeldet haben.', wo: '#/verwaltung?tab=meldungen', ziel: ['.card', '.tablebox', 'button.on'] },
      { t: 'Aufträge & Streitfälle', x: 'Abweichende Beträge und Probleme klärst du hier.', wo: '#/verwaltung?tab=auftraege', ziel: ['.tablebox', '.card', 'button.on'], echt: 'Klären und Rückerstatten bewegt echtes Geld.' },
      { t: 'Abos & Partner', x: 'Abo-Anfragen freischalten, Preise pflegen, Valu-Kunden bestätigen.', wo: '#/verwaltung?tab=partner', ziel: ['form.card', '.card'] },
      { t: 'Einstellungen', x: 'Vermittlung ein- oder ausschalten und den Satz ändern. Das gilt nur für neue Angebote.', wo: '#/verwaltung?tab=einstellungen', ziel: ['input[name=commission_percent]'], echt: 'Änderungen gelten sofort für alle neuen Angebote.' },
    ] },
  };
  const GROUPS = { kunde: 'Für Kunden', betrieb: 'Für Betriebe', mitarbeiter: 'Für Mitarbeiter', firma: 'Für Firmen', partner: 'Für Partner', admin: 'Für die Verwaltung' };
  const DONE = 'mhl_tutorial';
  const done = () => { try { return new Set(JSON.parse(localStorage.getItem(DONE) || '[]')); } catch { return new Set(); } };
  const markDone = (k) => { try { localStorage.setItem(DONE, JSON.stringify([...done().add(k)])); } catch { /* egal */ } };
  // Eigener Bereich zuerst; die Verwaltung sieht nur die Agentur
  const order = () => {
    const me = A.me && A.me.role_chosen ? (A.me.role === 'betrieb' && A.me.team_role === 'mitarbeiter' ? 'mitarbeiter' : A.me.role) : '';
    const all = Object.keys(GROUPS).filter((g) => g !== 'admin' || me === 'admin');
    if (!me || me === 'admin') return me ? ['admin', ...all.filter((g) => g !== 'admin')] : all;
    return { kunde: ['kunde', 'firma'], betrieb: ['betrieb', 'mitarbeiter', 'partner'], mitarbeiter: ['mitarbeiter'], partner: ['partner'] }[me] || all;
  };

  // Büro und Teamleiter kommen nicht an Stammdaten, Preise und Zahlungen; Zugänge vergibt nur der Inhaber
  A.tourSteps = (k) => A.GUIDES[k].steps.filter((s) => {
    const t = A.me && A.me.role === 'betrieb' ? A.me.team_role || 'inhaber' : 'inhaber', wo = typeof s.wo === 'string' ? s.wo.split('?')[0] : '';
    return !(['buero', 'teamleiter'].includes(t) && ['#/profil', '#/leistungen', '#/zahlungen'].includes(wo)) && !(t !== 'inhaber' && wo === '#/team');
  });
  const keys = (g) => Object.keys(A.GUIDES).filter((k) => A.GUIDES[k].rolle === g && A.tourSteps(k).length);
  A.tourMark = markDone;
  A.tourNext = (k) => { const l = keys(A.GUIDES[k].rolle), d = done(); const nach = [...l.slice(l.indexOf(k) + 1), ...l.slice(0, l.indexOf(k))]; return nach.find((x) => !d.has(x)) || null; };

  A.route('/tutorial', async (_, q) => {
    const groups = order(), key = q.get('b'), d = done(), rest = A.tourRest();
    if (key && A.GUIDES[key] && groups.includes(A.GUIDES[key].rolle)) { history.replaceState(null, '', '#/tutorial'); setTimeout(() => A.tourStart([key]), 0); }
    const eigene = keys(groups[0]), n = eigene.reduce((a, k) => a + A.tourSteps(k).length, 0);
    const g = rest && !key && A.GUIDES[rest.liste[rest.g]];
    return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Tutorial'),
      A.fuchsSagt('hallo', 'Ich geh mit dir durch die echten Seiten, zeig dir jede Stelle und du machst es gleich mit. Such dir einen Bereich aus oder starte den ganzen Rundgang.'),
      el('div', { class: 'row tut-start' },
        g ? el('button', { type: 'button', class: 'btn primary', onclick: () => A.tourWeiter() }, `Weitermachen: ${g.titel}, Schritt ${rest.i + 1}`) : null,
        el('button', { type: 'button', class: 'btn ' + (g ? 'ghost' : 'primary'), onclick: () => A.tourStart(eigene) }, `Ganzen Rundgang starten (${n} Schritte)`)),
      groups.map((gr) => el('section', { class: 'stack' }, groups.length > 1 ? el('h2', {}, GROUPS[gr]) : null,
        el('div', { class: 'tut-grid' }, keys(gr).map((k) => { const x = A.GUIDES[k]; return el('button', { type: 'button', class: 'tut-tile', 'data-b': k, onclick: () => A.tourStart([k]) },
          el('span', { class: 'tut-ico', 'aria-hidden': 'true' }, x.icon), el('span', {}, el('b', {}, x.titel), el('span', { class: 'small muted' }, x.kurz)),
          d.has(k) ? el('span', { class: 'tut-ok', role: 'img', 'aria-label': 'Schon angesehen' }, '✓') : null); }))))));
  });
})();
