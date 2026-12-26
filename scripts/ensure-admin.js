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
// Neuer PC, Cookies gelöscht oder Passwort vergessen: bei Render ADMIN_RESET auf einen neuen Wert setzen (z. B. 1, dann 2 …).
// Beim nächsten Start gilt wieder ADMIN_PASSWORD, und das nächste Gerät wird freigegeben.
const reset = process.env.ADMIN_RESET || '';
if (reset && reset !== (db.setting('admin_reset') || '')) {
  const u = email && pw && pw.length >= 12 ? db.prepare("SELECT id FROM users WHERE email = ? AND role = 'admin'").get(email.toLowerCase()) : null;
  if (!u) console.warn('ADMIN_RESET nicht ausgeführt: Verwaltungszugang oder ADMIN_PASSWORD fehlt.');
  else {
    db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(hashPassword(pw), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    db.prepare('DELETE FROM admin_devices WHERE user_id = ?').run(u.id);
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('admin_reset', reset);
    console.log('Verwaltungszugang zurückgesetzt. Das nächste angemeldete Gerät wird freigegeben.');
  }
}
db.close();
