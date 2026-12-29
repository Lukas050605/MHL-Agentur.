'use strict';
// Tutorial: je Bereich eine eigene Anleitung, ein Schritt pro Seite. Jeder Schritt führt mit einem Knopf direkt an die richtige Stelle.
(() => {
  const A = window.App, el = A.el;
  // Schritt: [Titel, Erklärung, Link, Text auf dem Knopf]
  const GUIDES = {
    // ---------- Kunden ----------
    suchen: { rolle: 'kunde', icon: '🔍', titel: 'Profi finden', kurz: 'In drei Klicks zu Betrieben in deiner Nähe', steps: [
      ['Tippe an, was dein Auto braucht', 'Sauber machen, Politur oder ein Kratzer. Genauer wird’s erst später.', '#/start', 'Suche öffnen'],
      ['Postleitzahl eingeben', 'Wir suchen erst im Umkreis von 25 km. Ist da niemand, gehen wir von allein auf 50 und dann 100 km.'],
      ['Betriebe vergleichen', 'Du siehst Entfernung, Sterne und Leistungen. „Ansehen“ zeigt Bilder und Bewertungen. Ein Konto brauchst du dafür nicht.'],
    ] },
    anfrage: { rolle: 'kunde', icon: '📝', titel: 'Anfrage stellen', kurz: 'Einmal ausfüllen, Angebote bekommen', steps: [
      ['An einen oder an alle', '„Anfragen“ geht nur an diesen Betrieb. „Angebote von allen holen“ geht an alle passenden. So kannst du vergleichen.', '#/start', 'Betrieb aussuchen'],
      ['Sag kurz, worum’s geht', 'Leistung antippen, wo es passieren soll, dein Auto. Ein Foto hilft dem Betrieb beim Preis. Alles andere ist freiwillig.'],
      ['Konto beim Absenden', 'Erst ganz am Ende legst du ein kostenloses Konto an, damit die Angebote bei dir ankommen. Betriebe sehen nur Ort und PLZ-Bereich, nicht deinen Namen.'],
      ['Später noch ändern', 'Solange du niemanden beauftragt hast, kannst du die Anfrage bearbeiten, Fotos ergänzen oder sie zurückziehen.', '#/meine-anfragen', 'Meine Anfragen'],
    ] },
    angebote: { rolle: 'kunde', icon: '💶', titel: 'Angebote & Beauftragen', kurz: 'Vergleichen und den Richtigen wählen', steps: [
      ['Angebote ansehen', 'Die Glocke oben meldet neue Angebote. Du siehst Gesamtpreis, Termin, Dauer und was genau gemacht wird. Der Gesamtpreis besteht aus dem Festpreis des Betriebs und der Vermittlung von MHL.', '#/meine-anfragen', 'Meine Anfragen'],
      ['Nicht nur auf den Preis schauen', 'Lies den Leistungsumfang und die Bewertungen. Das günstigste Angebot ist nicht immer das passende.'],
      ['Verbindlich beauftragen', 'Du gibst deine Anschrift an und zahlst etwa 20 % online an. Erst dann bekommt dieser Betrieb deine Kontaktdaten. Der Vertrag läuft direkt zwischen dir und dem Betrieb.'],
    ] },
    auftrag: { rolle: 'kunde', icon: '🚗', titel: 'Auftrag & Bewertung', kurz: 'Vom Termin bis zu den Sternen', steps: [
      ['Termin und Nachrichten', 'Im Auftrag siehst du den Termin und schreibst direkt mit dem Betrieb. Meldungen kommen über die Glocke.', '#/meine-anfragen', 'Meine Anfragen'],
      ['Fotos ansehen und Rest bezahlen', 'Ist die Arbeit fertig, siehst du die Fotos und bezahlst den Rest online im Auftrag. Machst du nichts, wird er nach 3 Tagen automatisch abgebucht. Stimmt etwas nicht, melde vorher ein Problem. Zahl nichts bar, sonst bist du nicht geschützt.'],
      ['Absagen', 'Sagst du selbst ab, behält MHL die Vermittlung und du bekommst den Rest der Anzahlung zurück. Sagt der Betrieb ab, bekommst du alles zurück.'],
      ['Etwas stimmt nicht?', 'Nutze „Problem melden“ oder „Betrieb ist nicht erschienen“ im Auftrag. MHL prüft das und die Restzahlung ist so lange angehalten.'],
      ['Sterne vergeben', 'Nach der Bestätigung bewertest du den Betrieb. Dein Name steht nicht dabei.'],
    ] },
    kundenprofil: { rolle: 'kunde', icon: '👤', titel: 'Dein Profil', kurz: 'Bild, Fahrzeuge und Passwort', steps: [
      ['Profilbild', 'Tippe auf den Kreis oben und wähle ein Bild. Sehen kann es nur ein Betrieb, den du beauftragt hast.', '#/mein-profil', 'Mein Profil'],
      ['Fahrzeuge speichern', 'Gespeicherte Autos wählst du bei der nächsten Anfrage einfach aus. Du siehst auch, wann die letzte Reinigung war.'],
      ['Passwort und Konto', 'Unten änderst du dein Passwort, meldest dich ab oder löschst dein Konto.'],
    ] },
    // ---------- Betriebe ----------
    start: { rolle: 'betrieb', icon: '🚀', titel: 'Erste Schritte', kurz: 'So bist du startklar', steps: [
      ['Anschrift und Umsatzsteuer eintragen', 'Ohne Anschrift finden dich Kunden nicht und du kannst keine Angebote abgeben. Wähle auch, ob du Kleinunternehmer bist, sonst stimmt die Preisrechnung nicht.', '#/profil', 'Stammdaten'],
      ['Profilbild oder Logo', 'Tippe auf deiner Profil-Seite auf den Kreis. Mit Bild wirkst du gleich greifbarer.', '#/auftritt', 'Mein Profil'],
      ['Arbeitsbilder hochladen', 'Zeig Vorher und Nachher. Zwei, drei gute Bilder reichen für den Anfang.', '#/auftritt?seite=portfolio', 'Bilder hochladen'],
      ['Leistungen und Preise', 'Trag bei deinen Leistungen einen „ab“-Preis und einen kurzen Satz ein.', '#/leistungen', 'Leistungen & Preise'],
      ['Stripe-Konto verbinden', 'Kunden zahlen online direkt an dich. Ohne verbundenes Konto kannst du keine Angebote abgeben. Danach prüft MHL deinen Betrieb und schaltet dich frei.', '#/zahlungen', 'Konto verbinden'],
      ['Was kostet dich MHL?', 'Nichts. Du nennst deinen Festpreis und behältst ihn ganz. Die Vermittlung kommt für den Kunden oben drauf. Sie geht automatisch von der Anzahlung des Kunden ab.', '#/abos', 'Preise ansehen'],
    ] },
    heute: { rolle: 'betrieb', icon: '🏠', titel: 'Heute', kurz: 'Deine Startseite', steps: [
      ['Das steht an', 'Ganz oben steht, was du als Nächstes tun musst: Termin eintragen, Arbeit beginnen oder fertig melden. Antippen führt direkt hin.', '#/heute', 'Heute öffnen'],
      ['Neue Anfragen', 'Darunter siehst du, wie viele Anfragen zu dir passen und ob eine direkt an dich ging.'],
      ['Termine und Umsatz', 'Die nächsten drei Termine und was du diese Woche schon erledigt hast.'],
    ] },
    anfragen: { rolle: 'betrieb', icon: '👆', titel: 'Anfragen & Angebote', kurz: 'Swipen, merken, Preis nennen', steps: [
      ['Swipen', 'Nach rechts wischen heißt merken, nach links heißt weg. Mit dem Pfeil machst du es rückgängig.', '#/auftraege', 'Anfragen öffnen'],
      ['Direkt an dich', 'Diese Anfragen hat ein Kunde gezielt dir geschickt. Sie stehen ganz vorne. Hier lohnt sich eine schnelle Antwort.'],
      ['Angebot abgeben', 'Öffne die Anfrage und trag Leistung, Termin, Dauer und deinen Festpreis ein. Der Festpreis enthält Steuern und, wenn angekreuzt, die Anfahrt.', '#/gemerkt', 'Gemerkte Anfragen'],
      ['Warten oder zurückziehen', 'Unter „Meine Angebote“ siehst du, was offen ist. Ein offenes Angebot kannst du zurückziehen und neu abgeben.', '#/meine-angebote', 'Meine Angebote'],
    ] },
    abwickeln: { rolle: 'betrieb', icon: '🔧', titel: 'Auftrag abwickeln', kurz: 'Von der Zusage bis zur Zahlung', steps: [
      ['Termin eintragen', 'Hat der Kunde angezahlt, bekommst du seine Kontaktdaten. Melde dich innerhalb von 48 Stunden und trag den Termin ein, sonst kann er kostenlos absagen.', '#/meine-auftraege', 'Meine Aufträge'],
      ['Arbeit beginnen', 'Tippe darauf, sobald du am Auto bist. Der Kunde bekommt eine Meldung.'],
      ['Fertigstellung melden', 'Lade mindestens ein Nachher-Foto hoch und melde fertig. Das Foto ist dein Beleg.'],
      ['Der Rest kommt online', 'Der Kunde bezahlt den Rest im Auftrag. Das Geld geht auf dein Stripe-Konto und von dort auf dein Bankkonto. Nimm kein Bargeld an. Stripe nimmt eine eigene Gebühr.', '#/zahlungen', 'Meine Zahlungen'],
      ['Nicht absagen', 'Sagst du einen angezahlten Auftrag ab, bekommt der Kunde alles zurück und du trägst die Vermittlung. Ab 2 Absagen in 90 Tagen prüft MHL deinen Betrieb.'],
    ] },
    kalender: { rolle: 'betrieb', icon: '📅', titel: 'Kalender', kurz: 'Termine, Urlaub und Übersicht', steps: [
      ['Aufträge erscheinen von allein', 'Jeder Auftrag mit Termin steht im Kalender. Erledigte sind ausgegraut.', '#/kalender', 'Kalender öffnen'],
      ['Eigene Termine', 'Unter „Eigenen Termin oder Urlaub eintragen“ blockst du Zeiten. Das siehst nur du mit deinem Team.'],
      ['Nach Mitarbeiter filtern', 'Hast du Mitarbeiter angelegt, zeigst du oben nur die Termine von einem.'],
    ] },
    auftritt: { rolle: 'betrieb', icon: '⭐', titel: 'Profil & Bewertungen', kurz: 'So überzeugst du Kunden', steps: [
      ['Profilvorschau', 'Der Knopf zeigt dir genau das, was Kunden sehen.', '#/auftritt', 'Mein Profil'],
      ['Portfolio pflegen', 'Bilder, Vorher-nachher, Videolinks und ein paar Sätze über dich.', '#/auftritt?seite=portfolio', 'Portfolio'],
      ['Bewertungen', 'Sterne gibt es nur nach bestätigten Aufträgen. Kaufen kann man sie nicht.', '#/auftritt?seite=bewertungen', 'Bewertungen'],
    ] },
    team: { rolle: 'betrieb', icon: '👥', titel: 'Mitarbeiter & Zugänge', kurz: 'Autos zuteilen, Rechte vergeben', steps: [
      ['Mitarbeiter anlegen', 'Lege deine Leute mit Foto und Farbe an und teile ihnen Autos zu.', '#/mitarbeiter', 'Mitarbeiter'],
      ['Im Profil zeigen', 'Nur wenn du es einschaltest, sehen Kunden Vorname, Rolle und Sterne. Frag deinen Mitarbeiter vorher.'],
      ['Eigene Logins', 'Als Inhaber lädst du per Link ein: Verwalter, Büro, Teamleiter oder Mitarbeiter. Jeder sieht nur, was er braucht.', '#/team', 'Team-Zugänge'],
      ['Abnahme', 'Ein Mitarbeiter meldet das Auto zur Abnahme. Du oder der Teamleiter nehmt es ab oder gebt es zur Nacharbeit zurück. Der Kunde sieht das nicht.'],
    ] },
    buero: { rolle: 'betrieb', icon: '🗂️', titel: 'Büro', kurz: 'Überblick und Unterlagen', steps: [
      ['Büro-Übersicht', 'Wer ist online, was ist offen, was steht die nächsten 7 Tage an.', '#/office', 'Büro-Übersicht'],
      ['Auftragsbogen', 'Bei fertigen Aufträgen findest du im Auftrag einen Bogen zum Drucken oder als PDF.', '#/meine-auftraege', 'Meine Aufträge'],
      ['Daten fürs Rechnungsprogramm', 'Dort lädst du Auftrag und Kunde als Datei für Lexware Office oder sevDesk herunter. Die Rechnung schreibst du in deinem Programm.'],
    ] },
    // ---------- weitere Bereiche ----------
    mitarbeiter: { rolle: 'mitarbeiter', icon: '🧽', titel: 'Als Mitarbeiter', kurz: 'Deine Autos und die Abnahme', steps: [
      ['Meine Autos', 'Hier stehen nur die Autos, die dir zugeteilt sind.', '#/meine-auftraege', 'Meine Autos'],
      ['Arbeit beginnen', 'Öffne das Auto und tippe auf „Arbeit beginnen“, sobald du loslegst.'],
      ['Zur Abnahme melden', 'Bist du fertig, meldest du das Auto zur Abnahme und schreibst dazu, was wichtig ist. Dein Teamleiter schaut drüber.'],
      ['Termine', 'Im Kalender siehst du deine Einsätze.', '#/kalender', 'Kalender'],
    ] },
    firmen: { rolle: 'firma', icon: '🏢', titel: 'Für Firmen', kurz: 'Autohaus, Fuhrpark und Leasing', steps: [
      ['Bedarf in einem Satz', 'Zum Beispiel: „30 Transporter in 61130, jede Woche innen reinigen, bei uns vor Ort“.', '#/b2b', 'Bedarf beschreiben'],
      ['Erkannt prüfen', 'MHL liest Leistung, Ort, Menge und Rhythmus heraus. Fehlt etwas, ergänze den Satz.'],
      ['Passende Betriebe', 'Die Prozentzahl zeigt, wie gut Leistung, Entfernung, Bewertungen und Größe passen. Bezahlte Plätze gibt es nicht.'],
      ['Anfrage für die Flotte', 'Der Knopf übernimmt deine Angaben in die Anfrage. Danach läuft es wie bei jedem Kunden.'],
    ] },
    partner: { rolle: 'partner', icon: '🤝', titel: 'Partnerprogramm', kurz: 'Valu-Abos empfehlen, Rabatt bekommen', steps: [
      ['Werbe-Link holen', 'Im Partnerbereich steht dein Link mit deinem Code.', '#/partner', 'Partnerprogramm'],
      ['Weitergeben', 'Wer über den Link das CAR CARE VALU Pflege-Abo anfragt, wird dir zugeordnet.'],
      ['Wann ein Kunde zählt', 'Sobald das Abo abgeschlossen und das erste Mal bezahlt ist, und so lange es läuft. Je mehr Kunden, desto mehr Rabatt auf dein MHL-Abo.'],
    ] },
    verwaltung: { rolle: 'admin', icon: '🛡️', titel: 'Verwaltung', kurz: 'Prüfen, klären, einstellen', steps: [
      ['Übersicht', 'Zeigt, was gerade offen ist.', '#/verwaltung', 'Übersicht'],
      ['Betriebe & Nachweise', 'Hier prüfst du hochgeladene Nachweise und hältst fest, was du wann geprüft hast.', '#/verwaltung?tab=betriebe', 'Betriebe & Nachweise'],
      ['Meldungen und Streitfälle', 'Meldungen bearbeitest du unter „Meldungen“, abweichende Beträge und Probleme unter „Aufträge & Streitfälle“.', '#/verwaltung?tab=auftraege', 'Streitfälle'],
      ['Abos & Partner', 'Abo-Anfragen freischalten, Preise pflegen, Valu-Kunden bestätigen.', '#/verwaltung?tab=partner', 'Abos & Partner'],
      ['Einstellungen', 'Vermittlung ein- oder ausschalten und den Satz ändern. Das gilt nur für neue Angebote.', '#/verwaltung?tab=einstellungen', 'Einstellungen'],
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

  A.route('/tutorial', async (_, q) => {
    const key = GUIDES[q.get('b')] && order().includes(GUIDES[q.get('b')].rolle) ? q.get('b') : '';
    if (!key) {
      const d = done();
      return A.page(el('div', { class: 'narrow stack' }, el('h1', {}, 'Tutorial'), A.fuchsSagt('hallo', 'Such dir einen Bereich aus, ich zeig dir, wie es geht. Jede Anleitung dauert etwa eine Minute.'),
        order().map((g) => el('section', { class: 'stack' }, order().length > 1 ? el('h2', {}, GROUPS[g]) : null,
          el('div', { class: 'tut-grid' }, Object.entries(GUIDES).filter(([, x]) => x.rolle === g).map(([k, x]) => el('a', { class: 'tut-tile', href: '#/tutorial?b=' + k },
            el('span', { class: 'tut-ico', 'aria-hidden': 'true' }, x.icon), el('span', {}, el('b', {}, x.titel), el('span', { class: 'small muted' }, x.kurz)),
            d.has(k) ? el('span', { class: 'tut-ok', role: 'img', 'aria-label': 'Schon angesehen' }, '✓') : null)))))));
    }
    const g = GUIDES[key], n = g.steps.length;
    let i = 0;
    const box = el('div', { class: 'card pad-lg stack tut-step', 'aria-live': 'polite' });
    const bar = el('div', { class: 'tut-bar', 'aria-hidden': 'true' });
    const back = el('button', { class: 'btn ghost', type: 'button', onclick: () => { i--; draw(); } }, 'Zurück');
    const next = el('button', { class: 'btn primary', type: 'button', onclick: () => { if (i < n - 1) { i++; draw(); } else { markDone(key); A.go('#/tutorial'); } } });
    const draw = () => {
      const [t, text, href, label] = g.steps[i];
      box.replaceChildren(el('span', { class: 'tut-no', 'aria-hidden': 'true' }, String(i + 1)), el('p', { class: 'small muted' }, `Schritt ${i + 1} von ${n}`), el('h2', {}, t), el('p', {}, text));
      if (href) box.append(el('div', {}, el('a', { class: 'btn ghost sm', href }, label + ' →')));
      box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
      bar.replaceChildren(...g.steps.map((_s, x) => el('span', { class: x <= i ? 'on' : '' })));
      back.hidden = i === 0; next.textContent = i < n - 1 ? 'Weiter' : 'Fertig';
    };
    draw();
    return A.page(el('div', { class: 'narrow stack' }, el('a', { href: '#/tutorial' }, '← Alle Anleitungen'), el('h1', {}, g.icon + ' ' + g.titel), bar, box, el('div', { class: 'row between wiz-actions' }, back, next)));
  });
})();
