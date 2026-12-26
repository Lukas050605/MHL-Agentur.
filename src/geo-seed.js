'use strict';
// Lädt die mitgelieferten PLZ-Koordinaten, wenn noch keine importiert sind, und trägt sie bei Anfragen und Betrieben nach.
module.exports = function seedPostcodes(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM postcodes').get().n > 0) return 0;
  const lines = require('./plz-data').split('\n');
  const ins = db.prepare('INSERT OR IGNORE INTO postcodes (plz, city, lat, lng) VALUES (?, ?, ?, ?)');
  db.tx(() => {
    for (const l of lines) { const [plz, city, lat, lng] = l.split(';'); ins.run(plz, city, Number(lat), Number(lng)); }
    for (const t of ['requests', 'companies']) {
      db.exec(`UPDATE ${t} SET lat = (SELECT lat FROM postcodes p WHERE p.plz = ${t}.plz), lng = (SELECT lng FROM postcodes p WHERE p.plz = ${t}.plz) WHERE lat IS NULL`);
    }
  });
  return lines.length;
};
