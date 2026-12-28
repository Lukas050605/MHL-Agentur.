'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pw_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL CHECK (role IN ('kunde','betrieb','admin','partner')),
  locked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS postcodes (
  plz TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  contact_person TEXT NOT NULL DEFAULT '',
  street TEXT NOT NULL DEFAULT '',
  plz TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  services TEXT NOT NULL DEFAULT '[]',
  mobile INTEGER NOT NULL DEFAULT 0,
  mobile_radius_km INTEGER,
  workshop INTEGER NOT NULL DEFAULT 0,
  workshop_address TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  vat_mode TEXT NOT NULL DEFAULT 'regel' CHECK (vat_mode IN ('regel','klein')),
  self_insurance TEXT NOT NULL DEFAULT '',
  self_trade TEXT NOT NULL DEFAULT '',
  lat REAL, lng REAL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS verifications (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('gewerbe','versicherung','sonstiges')),
  note TEXT NOT NULL,
  file_id TEXT,
  valid_until TEXT,
  checked_by INTEGER NOT NULL REFERENCES users(id),
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  area TEXT NOT NULL,
  service TEXT NOT NULL,
  location_pref TEXT NOT NULL CHECK (location_pref IN ('mobil','betrieb','beides')),
  vehicle_make TEXT NOT NULL,
  vehicle_model TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  plz TEXT NOT NULL,
  city TEXT NOT NULL,
  address_private TEXT NOT NULL DEFAULT '',
  lat REAL, lng REAL,
  timeframe TEXT NOT NULL,
  recurrence TEXT NOT NULL CHECK (recurrence IN ('einmalig','regelmaessig')),
  customer_type TEXT NOT NULL CHECK (customer_type IN ('privat','flotte')),
  fleet_count INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL,
  budget_cents INTEGER,
  damage_part TEXT, damage_type TEXT, damage_size TEXT,
  mobile_parking TEXT, mobile_power TEXT, mobile_water TEXT,
  status TEXT NOT NULL DEFAULT 'offen',
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('request_photo','work_example','proof')),
  label TEXT NOT NULL DEFAULT '',
  request_id INTEGER REFERENCES requests(id) ON DELETE CASCADE,
  company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES requests(id),
  company_id INTEGER NOT NULL REFERENCES companies(id),
  scope TEXT NOT NULL,
  location TEXT NOT NULL CHECK (location IN ('mobil','betrieb')),
  appointment TEXT NOT NULL,
  duration TEXT NOT NULL,
  travel_included INTEGER NOT NULL DEFAULT 0,
  travel_note TEXT NOT NULL DEFAULT '',
  extras TEXT NOT NULL DEFAULT '',
  gross_cents INTEGER NOT NULL CHECK (gross_cents > 0),
  provider_vat_bp INTEGER NOT NULL,
  net_cents INTEGER NOT NULL,
  commission_bp INTEGER NOT NULL,
  commission_cents INTEGER NOT NULL,
  agency_vat_bp INTEGER NOT NULL,
  commission_vat_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','angenommen','abgelehnt','zurueckgezogen')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_offer ON offers(request_id, company_id) WHERE status = 'offen';

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL UNIQUE REFERENCES requests(id),
  offer_id INTEGER NOT NULL UNIQUE REFERENCES offers(id),
  company_id INTEGER NOT NULL REFERENCES companies(id),
  customer_id INTEGER NOT NULL REFERENCES users(id),
  gross_cents INTEGER NOT NULL,
  net_cents INTEGER NOT NULL,
  provider_vat_bp INTEGER NOT NULL,
  commission_bp INTEGER NOT NULL,
  agency_vat_bp INTEGER NOT NULL,
  status TEXT NOT NULL,
  terms_accepted_at TEXT NOT NULL,
  started_at TEXT,
  done_reported_at TEXT,
  provider_paid_cents INTEGER,
  provider_paid_at TEXT,
  customer_paid_cents INTEGER,
  customer_confirmed_at TEXT,
  dispute_reason TEXT,
  cancelled_at TEXT,
  cancelled_by INTEGER,
  cancel_reason TEXT,
  refund_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS commissions (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
  company_id INTEGER NOT NULL REFERENCES companies(id),
  net_cents INTEGER NOT NULL,
  rate_bp INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL,
  vat_bp INTEGER NOT NULL,
  vat_cents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('voraussichtlich','abrechenbar','rechnung_erstellt','bezahlt','klaerung','storniert')),
  invoice_number TEXT UNIQUE,
  invoiced_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  commission_id INTEGER NOT NULL REFERENCES commissions(id),
  amount_cents INTEGER NOT NULL,
  received_on TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  recorded_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookmarks (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  PRIMARY KEY (company_id, request_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  reporter_id INTEGER NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('request','offer','company')),
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','erledigt')),
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  nickname TEXT NOT NULL DEFAULT '',
  last_cleaning_on TEXT,
  last_cleaning_source TEXT CHECK (last_cleaning_source IN ('manuell','plattform')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  sender_id INTEGER REFERENCES users(id),
  body TEXT NOT NULL,
  system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS calendar_entries (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'plattform.sqlite'));
  db.exec(SCHEMA);
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  // Umstellung 28.12.2026: 16 % statt 15 %, davon bleibt bei Online-Zahlung 1 % beim Betrieb (Ausgleich für die Stripe-Gebühr).
  // Nur einmal und nur, wenn noch der alte Startwert gilt. Bestehende Angebote und Aufträge behalten ihren Satz.
  if (!db.prepare("SELECT 1 FROM settings WHERE key = 'satz_16'").get()) {
    db.prepare("UPDATE settings SET value = '1600' WHERE key = 'commission_bp' AND value = '1500'").run();
    ins.run('satz_16', '1');
  }
  ins.run('signup_open', '1');          // 0 = „MHL startet bald“, keine neuen Konten
  ins.run('commission_bp', '1600');      // Startwert 16 %
  ins.run('agency_vat_bp', '0');         // USt auf Agenturprovision; 0 = Kleinunternehmer (§ 19 UStG), sonst 1900
  ins.run('invoice_counter', '0');

  // einfache Migrationen für bestehende Datenbanken
  const addCol = (table, col, def) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  addCol('requests', 'vehicle_id', 'INTEGER REFERENCES vehicles(id) ON DELETE SET NULL');
  // Festpreis des Betriebs; gross_cents ist der Gesamtpreis des Kunden inkl. Vermittlung. Leer = alter Auftrag, Provision im Preis enthalten
  addCol('offers', 'fixed_cents', 'INTEGER');
  addCol('orders', 'fixed_cents', 'INTEGER');
  // Online-Zahlung (Stripe): Konto des Betriebs mit Umgebung (test/live), Bezahlseite und Zahlung je Auftrag
  addCol('companies', 'stripe_account_id', 'TEXT');
  addCol('companies', 'stripe_mode', 'TEXT');
  addCol('companies', 'stripe_ready', 'INTEGER NOT NULL DEFAULT 0');
  addCol('orders', 'stripe_session_id', 'TEXT');
  addCol('orders', 'stripe_payment_intent', 'TEXT');
  addCol('orders', 'paid_online_at', 'TEXT');
  addCol('orders', 'stripe_net_cents', 'INTEGER'); // kommt beim Betrieb an, nach Vermittlung und Stripe-Gebühr
  addCol('orders', 'stripe_available_on', 'TEXT');
  // Sicherer Ablauf: Anzahlung vor Auftrag und Kontaktdaten, Freischaltung und Sperre von Betrieben
  if (!db.prepare('PRAGMA table_info(companies)').all().some((c) => c.name === 'approved_at')) {
    addCol('companies', 'approved_at', 'TEXT');
    db.exec("UPDATE companies SET approved_at = datetime('now')"); // wer schon da ist, bleibt freigeschaltet
  }
  addCol('companies', 'paused_reason', "TEXT NOT NULL DEFAULT ''");
  addCol('companies', 'strikes_since', 'TEXT');
  addCol('companies', 'approval_asked', 'INTEGER NOT NULL DEFAULT 0');
  addCol('orders', 'deposit_cents', 'INTEGER NOT NULL DEFAULT 0');
  addCol('orders', 'deposit_paid_at', 'TEXT');
  addCol('orders', 'deposit_intent', 'TEXT');
  addCol('orders', 'provider_reacted_at', 'TEXT');
  addCol('orders', 'noshow', 'INTEGER NOT NULL DEFAULT 0'); // 1 = Kunde meldet, 2 = von MHL bestätigt
  // Rest automatisch abbuchen: Zustimmung (auto_ok), Fälligkeit und Stand ('' | laeuft | bank | fehlgeschlagen)
  addCol('orders', 'auto_ok', 'INTEGER NOT NULL DEFAULT 0');
  addCol('orders', 'auto_due_at', 'TEXT');
  addCol('orders', 'auto_state', "TEXT NOT NULL DEFAULT ''");
  addCol('orders', 'auto_started_at', 'TEXT');
  addCol('orders', 'reminded', 'INTEGER NOT NULL DEFAULT 0');
  addCol('files', 'order_id', 'INTEGER');
  // Widerrufe von Verbrauchern (§ 356a BGB): Erklärung mit Eingangszeit
  db.exec(`CREATE TABLE IF NOT EXISTS withdrawals (
    id INTEGER PRIMARY KEY,
    order_id INTEGER,
    order_ref TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    part TEXT NOT NULL,
    done_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS deposits (
    id INTEGER PRIMARY KEY,
    offer_id INTEGER NOT NULL,
    customer_id INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL,
    fee_cents INTEGER NOT NULL,
    data TEXT NOT NULL,
    session_id TEXT,
    status TEXT NOT NULL DEFAULT 'offen',
    order_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS refund_jobs (
    id INTEGER PRIMARY KEY,
    order_id INTEGER,
    customer_id INTEGER,
    account TEXT NOT NULL,
    payment_intent TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    with_fee INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'offen',
    tries INTEGER NOT NULL DEFAULT 0,
    key_nr INTEGER NOT NULL DEFAULT 0,
    refund_id TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  addCol('orders', 'online_credit_cents', 'INTEGER NOT NULL DEFAULT 0');
  addCol('orders', 'scheduled_start', 'TEXT');
  addCol('orders', 'scheduled_end', 'TEXT');
  // 0 = registriert, aber noch nicht gewählt: „Ich suche einen Profi“ oder „Ich bin der Profi“
  // mehrere Leistungen pro Anfrage (JSON-Liste); 'service' bleibt die erste/Hauptleistung
  addCol('requests', 'services', "TEXT NOT NULL DEFAULT '[]'");
  addCol('users', 'role_chosen', 'INTEGER NOT NULL DEFAULT 1');
  // Auftritt auf MHL: Art des Anbieters, Logo, Videos; Bild-Arten (Galerie, Vorher/Nachher, Logo)
  addCol('companies', 'provider_type', "TEXT NOT NULL DEFAULT 'unternehmen'");
  addCol('companies', 'videos', "TEXT NOT NULL DEFAULT '[]'");
  addCol('files', 'kind', "TEXT NOT NULL DEFAULT ''");
  addCol('files', 'pair', "TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    customer_id INTEGER NOT NULL REFERENCES users(id),
    stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    strengths TEXT NOT NULL DEFAULT '[]',
    comment TEXT NOT NULL DEFAULT '',
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS reviews_company ON reviews(company_id)');
  // Aufträge finden per Swipe: nach links weggewischte Anfragen je Betrieb
  db.exec(`CREATE TABLE IF NOT EXISTS job_skips (
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (company_id, request_id)
  )`);

  // Vertriebspartner: bestehende Datenbanken bekommen die Rolle 'partner' (Tabelle neu anlegen, Daten übernehmen)
  const usersSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get().sql;
  if (!usersSql.includes("'partner'")) {
    const newSql = usersSql.replace(/CREATE TABLE\s+(IF NOT EXISTS\s+)?"?users"?/i, 'CREATE TABLE users_neu').replace("('kunde','betrieb','admin')", "('kunde','betrieb','admin','partner')");
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      db.exec(newSql);
      const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name).join(', ');
      db.exec(`INSERT INTO users_neu (${cols}) SELECT ${cols} FROM users`);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_neu RENAME TO users');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
  }
  // Partnerprogramm: Werbe-Code, Empfehlungen, Abo-Tarife (Platzhalter), Abos
  addCol('users', 'ref_code', 'TEXT');
  addCol('users', 'company_name', "TEXT NOT NULL DEFAULT ''");
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_ref_code ON users(ref_code) WHERE ref_code IS NOT NULL');
  db.exec(`CREATE TABLE IF NOT EXISTS referrals (
    id INTEGER PRIMARY KEY,
    referrer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    referred_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS abo_plans (
    key TEXT PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER, active INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0
  )`);
  const plan = db.prepare('INSERT OR IGNORE INTO abo_plans (key, name, sort) VALUES (?, ?, ?)');
  plan.run('abo1', 'Abo 1 (Name folgt)', 1); plan.run('abo2', 'Abo 2 (Name folgt)', 2); plan.run('abo3', 'Abo 3 (Name folgt)', 3);
  // Drei Abo-Modelle: Beschreibung, Leistungen, Mindestlaufzeit (in der Verwaltung änderbar)
  addCol('abo_plans', 'tagline', "TEXT NOT NULL DEFAULT ''");
  addCol('abo_plans', 'features', "TEXT NOT NULL DEFAULT '[]'");
  addCol('abo_plans', 'min_term_months', 'INTEGER');
  db.prepare("UPDATE abo_plans SET name = ?, tagline = ?, features = ? WHERE key = ? AND name LIKE '%(Name folgt)%'").run("Basis", "Für den Start: Anfragen in deiner Region sehen und Angebote abgeben.", "[\"Anfragen aus deiner Region per Swipe und Liste\", \"Unbegrenzt Angebote abgeben\", \"Profil, Portfolio und Profilkarte\", \"Kundenbewertungen und Ranking\", \"Kalender und Auftragsverwaltung\"]", 'abo1');
  db.prepare("UPDATE abo_plans SET name = ?, tagline = ?, features = ? WHERE key = ? AND name LIKE '%(Name folgt)%'").run("Exklusiv", "Gebietsschutz: In deinem Bereich und deiner Region bist du der feste Partner.", "[\"Alles aus Basis\", \"Gebietsschutz je Bereich (mobil, Halle, Lack) und Region\", \"Anfragen in deinem Gebiet zuerst bei dir\", \"Begrenzte Plätze je Gebiet\"]", 'abo2');
  db.prepare("UPDATE abo_plans SET name = ?, tagline = ?, features = ? WHERE key = ? AND name LIKE '%(Name folgt)%'").run("B2B", "Für Teams und Unternehmen: Firmenaufträge von Autohäusern, Fuhrparks und Leasing.", "[\"Alles aus Basis\", \"Firmenaufträge über MHL als Auftragnehmer\", \"Regelmäßige Mengen, z. B. Gebrauchtwagen und Leasingrückläufer\", \"Abrechnung und Abstimmung über MHL\"]", 'abo3');
  db.exec(`CREATE TABLE IF NOT EXISTS abo_requests (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_key TEXT NOT NULL REFERENCES abo_plans(key),
    status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','erledigt')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  // Gerätesperre für die Verwaltung: nur Browser mit passendem Geräte-Cookie kommen hinein
  db.exec("CREATE TABLE IF NOT EXISTS admin_devices (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL DEFAULT (datetime('now')))");
  // Partnerprogramm: Partner werben Kunden für das CAR CARE VALU Pflege-Abo (Anfrage über die Valu-Seite auf MHL)
  db.exec(`CREATE TABLE IF NOT EXISTS valu_leads (
    id INTEGER PRIMARY KEY,
    ref_code TEXT NOT NULL DEFAULT '',
    referrer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '', email TEXT NOT NULL, phone TEXT NOT NULL,
    plz TEXT NOT NULL, city TEXT NOT NULL, vehicles INTEGER NOT NULL DEFAULT 1,
    abo_type TEXT NOT NULL, rhythm TEXT NOT NULL, message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'neu' CHECK (status IN ('neu','aktiv','abgelehnt','beendet')),
    paid_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  // Start mit Provision; Abos kommen später (Verwaltung: „buchbar“ je Abo). Bestehende Datenbanken einmalig umstellen.
  ins.run('commission_enabled', '1');
  if (ins.run('modell_start', 'provision').changes) db.exec("UPDATE settings SET value = '1' WHERE key = 'commission_enabled'; UPDATE settings SET value = '0' WHERE key = 'agency_vat_bp'");
  db.exec(`CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_key TEXT NOT NULL REFERENCES abo_plans(key),
    status TEXT NOT NULL CHECK (status IN ('aktiv','beendet')),
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    first_paid_at TEXT,
    ended_at TEXT
  )`);
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_active ON subscriptions(user_id) WHERE status = 'aktiv'");
  ins.run('partner_tiers', JSON.stringify([{ min: 1, pct: 10 }, { min: 3, pct: 25 }, { min: 5, pct: 50 }, { min: 10, pct: 100 }]));

  // Eigene Leistungs-Kategorien, die Dienstleister anlegen (sofort für alle sichtbar; Verwaltung kann umbenennen/ausblenden)
  db.exec(`CREATE TABLE IF NOT EXISTS custom_services (
    id INTEGER PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    norm TEXT NOT NULL UNIQUE,
    area TEXT NOT NULL CHECK (area IN ('pflege','lack')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  // Je Leistung eigene Kurzbeschreibung und „ab“-Preis des Dienstleisters; Reihenfolge = Reihenfolge in companies.services
  addCol('companies', 'service_details', "TEXT NOT NULL DEFAULT '{}'");

  // Benachrichtigungen in der Plattform (Glocke oben). E-Mail folgt, sobald ein Mailversand eingerichtet ist.
  db.exec(`CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, id)');

  // Mitarbeiter eines Dienstleisters: Aufträge zuteilen, Kunden bewerten die Arbeit des Mitarbeiters
  db.exec(`CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    role_title TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS employees_company ON employees(company_id)');
  addCol('orders', 'employee_id', 'INTEGER REFERENCES employees(id) ON DELETE SET NULL');
  addCol('reviews', 'employee_id', 'INTEGER REFERENCES employees(id) ON DELETE SET NULL');
  addCol('reviews', 'employee_stars', 'INTEGER');
  // Wunsch-Mitarbeiter des Kunden; Kalendereinträge (z. B. Urlaub) je Mitarbeiter
  addCol('orders', 'wish_employee_id', 'INTEGER REFERENCES employees(id) ON DELETE SET NULL');
  addCol('calendar_entries', 'employee_id', 'INTEGER REFERENCES employees(id) ON DELETE SET NULL');
  // Mitarbeiter im öffentlichen Profil zeigen (Vorname, Rolle, Sterne) – Standard aus, Inhaber schaltet je Mitarbeiter ein
  addCol('employees', 'show_in_profile', 'INTEGER NOT NULL DEFAULT 0');
  // Foto je Mitarbeiter (Datei in files, kind = 'mitarbeiter'; Zugriff nur nach Rechteprüfung)
  addCol('employees', 'photo_file_id', 'TEXT');

  // Team-Zugänge: weitere Logins für einen Dienstleister (Verwalter, Büro, Mitarbeiter)
  db.exec(`CREATE TABLE IF NOT EXISTS company_members (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    team_role TEXT NOT NULL CHECK (team_role IN ('verwalter','buero','teamleiter','mitarbeiter')),
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS team_invites (
    id INTEGER PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    email TEXT NOT NULL COLLATE NOCASE,
    name TEXT NOT NULL DEFAULT '',
    team_role TEXT NOT NULL CHECK (team_role IN ('verwalter','buero','teamleiter','mitarbeiter')),
    employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    invited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    expires_at INTEGER NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  addCol('users', 'last_seen_at', 'TEXT');
  // Rolle „Teamleiter / Stationsleiter“ nachrüsten (SQLite kann CHECK nicht ändern → Tabellen neu aufbauen)
  for (const t of ['company_members', 'team_invites']) {
    const sql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t) || {}).sql || '';
    if (sql && !sql.includes('teamleiter')) {
      const fixed = sql.replace("('verwalter','buero','mitarbeiter')", "('verwalter','buero','teamleiter','mitarbeiter')").replace(/CREATE TABLE (IF NOT EXISTS )?\w+/, `CREATE TABLE ${t}_neu`);
      db.exec('PRAGMA foreign_keys = OFF');
      db.exec(`${fixed}; INSERT INTO ${t}_neu SELECT * FROM ${t}; DROP TABLE ${t}; ALTER TABLE ${t}_neu RENAME TO ${t};`);
      db.exec('PRAGMA foreign_keys = ON');
    }
  }
  // Abnahme durch Teamleiter und Büro-Export
  addCol('orders', 'review_requested_at', 'TEXT');
  addCol('orders', 'review_note', "TEXT NOT NULL DEFAULT ''");
  addCol('orders', 'review_by', 'INTEGER');
  addCol('orders', 'approved_by', 'INTEGER');
  addCol('orders', 'approved_at', 'TEXT');
  addCol('orders', 'rework_note', "TEXT NOT NULL DEFAULT ''");
  addCol('companies', 'office_export', 'INTEGER NOT NULL DEFAULT 1');
  addCol('companies', 'office_email', "TEXT NOT NULL DEFAULT ''");
  addCol('users', 'photo_file_id', 'TEXT'); // Profilbild (nicht öffentlich; Betriebe nutzen ihr Logo)
  // Gezielte Anfrage an einen Betrieb. target_open = 1: auch andere Betriebe dürfen anbieten.
  // Bewusst ohne Fremdschlüssel: Verschwindet der Betrieb, darf die Anfrage nicht von allein für alle sichtbar werden.
  addCol('requests', 'target_company_id', 'INTEGER');
  addCol('requests', 'target_open', 'INTEGER NOT NULL DEFAULT 0');
  // Passwort vergessen: nur der Hash des Links wird gespeichert, 60 Minuten gültig, einmal nutzbar
  db.exec(`CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  )`);

  db.tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  db.setting = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value;
  return db;
}

module.exports = { openDb };
