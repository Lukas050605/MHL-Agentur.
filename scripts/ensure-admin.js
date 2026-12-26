'use strict';
// Erster Start auf dem echten Server: legt einmalig den Verwaltungszugang aus ADMIN_EMAIL und ADMIN_PASSWORD an.
// Gibt es schon einen, passiert nichts. Spätere Änderungen des Passworts laufen über die Website.
const path = require('node:path');
const { openDb } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { ADMIN_EMAIL: email, ADMIN_PASSWORD: pw } = process.env;
const db = openDb(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
if (db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) console.log('Verwaltungszugang ist vorhanden.');
else if (!email || !pw || pw.length < 12) console.warn('Kein Verwaltungszugang angelegt: ADMIN_EMAIL und ADMIN_PASSWORD (mindestens 12 Zeichen) fehlen.');
else if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.toLowerCase())) console.warn('Kein Verwaltungszugang angelegt: Diese E-Mail gehört schon zu einem anderen Konto.');
else { db.prepare("INSERT INTO users (email, pw_hash, name, role) VALUES (?, ?, 'MHL Agentur', 'admin')").run(email.toLowerCase(), hashPassword(pw)); console.log('Verwaltungszugang angelegt.'); }
db.close();
