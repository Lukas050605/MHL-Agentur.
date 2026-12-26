'use strict';
// Alle Geldbeträge in ganzen Cent. Sätze in Basispunkten (1500 = 15,00 %).

function roundDiv(num, den) {
  // kaufmännisch runden (half up) für positive ganze Zahlen
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den <= 0) throw new Error('Ungültige Rechnung');
  return Math.floor((2 * num + den) / (2 * den));
}

const check = (...v) => { for (const x of v) if (!Number.isSafeInteger(x) || x < 0) throw new Error('Ungültiger Betrag'); };

/**
 * Rechnet ein Angebot durch. Die Vermittlung kommt auf den Festpreis des Betriebs oben drauf und wird vom Kunden bezahlt.
 * @param {number} fixedCents Festpreis des Betriebs inkl. ggf. USt.
 * @param {number} providerVatBp USt-Satz des Betriebs (1900 regelbesteuert, 0 Kleinunternehmer §19 UStG)
 * @param {number} commissionBp Vermittlungssatz der Agentur, gerechnet auf den Festpreis
 * @param {number} agencyVatBp USt-Satz auf die Vermittlung (1900, oder 0 falls Agentur Kleinunternehmer)
 */
function calcOffer(fixedCents, providerVatBp, commissionBp, agencyVatBp) {
  check(fixedCents, providerVatBp, commissionBp, agencyVatBp);
  const netCents = providerVatBp === 0 ? fixedCents : roundDiv(fixedCents * 10000, 10000 + providerVatBp);
  const commissionCents = roundDiv(fixedCents * commissionBp, 10000);
  const commissionVatCents = roundDiv(commissionCents * agencyVatBp, 10000);
  const commissionTotalCents = commissionCents + commissionVatCents;
  return {
    fixedCents, netCents, providerVatCents: fixedCents - netCents, providerVatBp,
    commissionBp, commissionCents, agencyVatBp, commissionVatCents, commissionTotalCents,
    grossCents: fixedCents + commissionTotalCents, // Gesamtpreis für den Kunden
  };
}

/** Rückwärts: tatsächlich gezahlter Gesamtpreis → Anteil des Betriebs und Vermittlung (Klärung, Teilerstattung). */
function calcFromTotal(totalCents, providerVatBp, commissionBp, agencyVatBp) {
  check(totalCents, providerVatBp, commissionBp, agencyVatBp);
  const fixedCents = roundDiv(totalCents * 1e8, 1e8 + commissionBp * (10000 + agencyVatBp));
  const commissionTotalCents = totalCents - fixedCents;
  const commissionCents = roundDiv(commissionTotalCents * 10000, 10000 + agencyVatBp);
  return { ...calcOffer(fixedCents, providerVatBp, commissionBp, agencyVatBp), commissionCents, commissionVatCents: commissionTotalCents - commissionCents, commissionTotalCents, grossCents: totalCents };
}

/** Ältere Aufträge ohne eigenen Festpreis: Provision war im Preis enthalten und wurde vom Netto gerechnet. */
function calcIncluded(grossCents, providerVatBp, commissionBp, agencyVatBp) {
  const netCents = calcOffer(grossCents, providerVatBp, 0, 0).netCents;
  const commissionCents = roundDiv(netCents * commissionBp, 10000);
  return { fixedCents: grossCents, netCents, commissionCents, commissionVatCents: roundDiv(commissionCents * agencyVatBp, 10000), baseCents: netCents };
}

/** "119,50" / "119.5" / "119" → 11950. Wirft bei ungültiger Eingabe. */
function parseEuroToCents(input) {
  if (typeof input === 'number') input = String(input);
  if (typeof input !== 'string') throw new Error('Betrag fehlt');
  const s = input.trim().replace(/\s|€/g, '');
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) throw new Error('Betrag bitte als Zahl angeben, z. B. 119,00');
  return parseInt(m[1], 10) * 100 + (m[2] ? parseInt(m[2].padEnd(2, '0'), 10) : 0);
}

function formatCents(c) {
  const neg = c < 0; c = Math.abs(c);
  const e = Math.floor(c / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + e + ',' + String(c % 100).padStart(2, '0') + ' €';
}

module.exports = { calcOffer, calcFromTotal, calcIncluded, parseEuroToCents, formatCents, roundDiv };
