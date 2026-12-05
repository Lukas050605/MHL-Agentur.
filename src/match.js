'use strict';
// MHL Match: Freitext eines Firmenkunden → Suchkriterien. Regelbasiert (keine KI), nachvollziehbar.
const C = require('./catalog');

// Schlüsselwörter je Leistung (klein geschrieben, ohne Umlaute vergleichen)
const SERVICE_WORDS = {
  innen: ['innenreinigung', 'innenraum', 'innen ', 'saugen', 'interieur'],
  innen_intensiv: ['intensiv', 'tiefenreinigung', 'grundreinigung', 'raucher', 'geruch'],
  polster: ['polster', 'sitze', 'sitzreinigung', 'flecken'],
  leder: ['leder'],
  tierhaar: ['tierhaar', 'hundehaar', 'haare'],
  aussen: ['aussen', 'außen', 'wasche', 'wäsche', 'handwasche', 'handwäsche'],
  politur: ['politur', 'polieren', 'hologramm', 'swirl', 'lackaufbereitung'],
  versiegelung: ['versiegel', 'keramik', 'ceramic', 'coating', 'wachs'],
  komplett: ['komplett', 'aufbereitung', 'aufbereiten', 'aufbereitet', 'verkaufsfertig', 'showroom', 'gebrauchtwagen', 'fahrzeugpflege', 'pflege'],
  leasing: ['leasing', 'rückläufer', 'ruecklaeufer', 'rücklaeufer', 'rückgabe', 'ruckgabe', 'rueckgabe'],
  lack: ['lack', 'kratzer', 'delle', 'dellen', 'smart repair', 'smart-repair', 'steinschlag', 'parkschaden', 'spot repair', 'beule'],
};
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ');

function parseNeed(text, { cityLookup } = {}) {
  const t = ' ' + norm(text) + ' ';
  const out = { services: [], plz: null, city: null, radius: null, volume: null, period: null, location: null, provider_type: null, recognized: [] };
  for (const [k, words] of Object.entries(SERVICE_WORDS)) if (words.some((w) => t.includes(w))) out.services.push(k);
  // „komplett“ nur, wenn nichts Spezielleres erkannt wurde (außer Leasing/Lack)
  if (out.services.includes('komplett') && out.services.filter((s) => !['komplett', 'leasing', 'lack'].includes(s)).length && !/komplett|verkaufsfertig|showroom/.test(t)) out.services = out.services.filter((s) => s !== 'komplett');
  const plz = t.match(/\b(\d{5})\b/); if (plz) out.plz = plz[1];
  const rad = t.match(/(\d{1,3})\s?(?:km|kilometer)/); if (rad) out.radius = Math.min(300, Number(rad[1]));
  const vol = t.match(/(\d{1,4})\s*(?:[a-zäöüß-]+\s+)?(?:fahrzeuge|fahrzeugen|autos|pkw|wagen|gebrauchtwagen|neuwagen|transporter|rückläufer|rueckläufer|leasingrückläufer|leasingfahrzeuge|stück|stk|einheiten|kfz)/);
  if (vol) out.volume = Number(vol[1]);
  if (/pro woche|wöchentlich|woechentlich|jede woche|je woche/.test(t)) out.period = 'woche';
  else if (/pro monat|monatlich|im monat|jeden monat|je monat/.test(t)) out.period = 'monat';
  else if (/regelmäßig|regelmaessig|laufend|dauerhaft|fortlaufend/.test(t)) out.period = 'regelmaessig';
  if (/vor ort|bei uns|auf unserem|auf dem hof|auf unserem gelände|gelände|mobil|beim kunden/.test(t)) out.location = 'mobil';
  else if (/halle|werkstatt|bringen|abholen|hinbringen|überführen|ueberfuehren/.test(t)) out.location = 'betrieb';
  if (/\bteam\b|mehrere mitarbeiter/.test(t)) out.provider_type = 'team';
  if (!out.plz && cityLookup) {
    const m = t.match(/\b(?:in|bei|um|nahe|raum|umkreis von|umgebung)\s+([a-zäöüß][a-zäöüß .-]{2,40}?)(?=[ ,.;!?]|$)/g);
    for (const hit of m || []) {
      const name = hit.replace(/^\s*(in|bei|um|nahe|raum|umkreis von|umgebung)\s+/, '').trim();
      const g = cityLookup(name); if (g) { out.plz = g.plz; out.city = g.city; break; }
    }
  }
  const S = C.SERVICES;
  out.recognized = [
    ...out.services.map((s) => ({ key: 'service', label: S[s] })),
    out.plz ? { key: 'ort', label: out.city ? `${out.city} (${out.plz})` : `PLZ ${out.plz}` } : null,
    out.radius ? { key: 'radius', label: `Umkreis ${out.radius} km` } : null,
    out.volume ? { key: 'menge', label: `${out.volume} Fahrzeuge${out.period === 'woche' ? ' pro Woche' : out.period === 'monat' ? ' pro Monat' : ''}` } : null,
    !out.volume && out.period ? { key: 'rhythmus', label: out.period === 'woche' ? 'wöchentlich' : out.period === 'monat' ? 'monatlich' : 'regelmäßig' } : null,
    out.location ? { key: 'ort_art', label: out.location === 'mobil' ? 'Bei Ihnen vor Ort' : 'In der Halle des Betriebs' } : null,
  ].filter(Boolean);
  return out;
}

module.exports = { parseNeed, SERVICE_WORDS };
