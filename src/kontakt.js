'use strict';
// Findet Kontaktdaten in Texten (Telefon, E-Mail, Links, Messenger), damit niemand an der Plattform vorbei vermittelt.
const WORDS = 'null|eins|zwei|zwo|drei|vier|fünf|fuenf|sechs|sieben|acht|neun';
function findContact(text) {
  const s = String(text || '').normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
  if (/[^\s@]+\s*(@|\(at\)|\[at\]|\bat\b(?=\s*\S+\s*(\.|\(dot\)|\bpunkt\b)))\s*[^\s@]+\s*(\.|\(dot\)|\bpunkt\b)\s*[a-z]{2,}/i.test(s)) return 'eine E-Mail-Adresse';
  if (/https?:|www\.|\b[a-z0-9äöüß-]{2,}\.(de|com|net|org|info|eu|shop|io|me|app|online|at|ch)\b/i.test(s)) return 'ein Link';
  if (/\b(whats\s?app|telegram|signal\s?(app|nummer)|insta(gram)?|facebook|tiktok|snapchat)\b|(^|\s)@[a-z0-9_.]{3,}/i.test(s)) return 'ein Messenger- oder Social-Media-Kontakt';
  // Datum, Uhrzeit und Geldbeträge zählen nicht als Nummer
  const n = s.replace(/\b\d{1,2}\.\s?\d{1,2}\.(\s?\d{2,4})?/g, ' x ').replace(/\b\d{1,2}[:.]\d{2}\s*(uhr|h)?\b(?!\d)/gi, ' x ').replace(/\d+(?:[.,]\d+)?\s*(€|euro|eur\b)/gi, ' x ');
  for (const m of n.match(/(?:\+|\b0)[\d\s()\/.\-–_]{6,}\d/g) || []) if (m.replace(/\D/g, '').length >= 7) return 'eine Telefonnummer';
  if (new RegExp(`(?:\\b(?:${WORDS})\\b[\\s,.-]*){6,}`, 'i').test(s)) return 'eine Telefonnummer';
  return null;
}
module.exports = { findContact };
