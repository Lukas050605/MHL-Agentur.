'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const C = require('./catalog');
const { openDb } = require('./db');
const { calcOffer, calcFromTotal, calcIncluded, parseEuroToCents, formatCents } = require('./money');
const auth = require('./auth');
const { storeUpload, filePath } = require('./uploads');
const { parseNeed } = require('./match');
const { mountWebhook, mountPayments } = require('./zahlung');
const { findContact } = require('./kontakt');

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const forbidden = (m = 'Keine Berechtigung') => new HttpError(403, m);
const notFound = (m = 'Nicht gefunden') => new HttpError(404, m);

// ---------- Validierung ----------
function str(v, label, { min = 0, max = 2000, required = true } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(`${label}: ungültige Eingabe`);
  v = v.trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  if (required && v.length === 0) throw bad(`${label} fehlt`);
  if (v.length < min) throw bad(`${label} ist zu kurz (mindestens ${min} Zeichen)`);
  if (v.length > max) throw bad(`${label} ist zu lang (höchstens ${max} Zeichen)`);
  return v;
}
function oneOf(v, map, label) {
  if (typeof v !== 'string' || !Object.prototype.hasOwnProperty.call(map, v)) throw bad(`${label}: bitte auswählen`);
  return v;
}
function plzOf(v) {
  if (typeof v !== 'string' || !/^\d{5}$/.test(v.trim())) throw bad('Postleitzahl: bitte 5 Ziffern angeben');
  return v.trim();
}
function intIn(v, label, min, max) {
  const n = typeof v === 'string' ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${label}: Zahl zwischen ${min} und ${max} angeben`);
  return n;
}
function emailOf(v) {
  v = str(v, 'E-Mail', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw bad('E-Mail-Adresse ist ungültig');
  return v;
}
const optEuro = (v) => (v === undefined || v === null || v === '' ? null : parseEuroToCentsSafe(v));
function parseEuroToCentsSafe(v) { try { return parseEuroToCents(v); } catch (e) { throw bad(e.message); } }
const truthy = (v) => v === true || v === 'true' || v === '1' || v === 1 || v === 'on';

// ---------- Geo (nur echte Daten aus der Tabelle postcodes) ----------
function haversineKm(a, b) {
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// mailer: { baseUrl, send({ to, subject, text }) } oder null. showResetLink: nur für die Browser-Testversion, dort gibt es keine Mails.
function createApp({ dataDir, secureCookies = false, authLimit = 10, mailer = null, seedGeo = false, showResetLink = false, adminDeviceLock = false, payments = null, securePay = !!payments } = {}) {
  dataDir = dataDir || path.join(__dirname, '..', 'data');
  const db = openDb(dataDir);
  if (seedGeo) require('./geo-seed')(db);
  const uploadDir = path.join(dataDir, 'uploads');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const commissionOn = () => db.setting('commission_enabled') === '1';
  const geo = (plz) => db.prepare('SELECT plz, city, lat, lng FROM postcodes WHERE plz = ?').get(plz) || null;
  const geoAvailable = () => db.prepare('SELECT COUNT(*) AS n FROM postcodes').get().n > 0;
  const audit = (userId, action, entity, id, detail = '') =>
    db.prepare('INSERT INTO audit (user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?)').run(userId ?? null, action, entity, id ?? null, String(detail));

  // ---------- Grundschutz ----------
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; style-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    next();
  });
  const signupOpen = () => db.setting('signup_open') !== '0';
  const safe = securePay; // Sicherer Ablauf: ohne Anzahlung kein Auftrag und keine Kontaktdaten
  let pay = null; // Online-Zahlung, siehe zahlung.js
  mountWebhook(app, express, payments, { event: (ev) => pay.event(ev) });
  app.use('/api', express.json({ limit: '200kb' }));
  // CSRF-Schutz: schreibende API-Aufrufe brauchen einen eigenen Header (Browser senden ihn fremdseitig nicht ohne CORS-Freigabe)
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('X-Requested-With') !== 'fetch') {
      return next(forbidden('Anfrage abgelehnt (fehlender Sicherheits-Header)'));
    }
    next();
  });
  app.use((req, res, next) => {
    req.user = auth.sessionUser(db, req);
    // Verwaltung nur vom freigegebenen Gerät, auch wenn eine Sitzung gestohlen wurde
    if (adminDeviceLock && req.user && req.user.role === 'admin' && !auth.deviceKnown(db, req, req.user.id)) req.user = null;
    if (req.user && req.user.role === 'betrieb') {
      const m = db.prepare('SELECT * FROM company_members WHERE user_id = ?').get(req.user.id);
      req.user.team_role = m ? m.team_role : 'inhaber';
      req.user.employee_id = m ? m.employee_id : null;
    }
    // „zuletzt online“ höchstens einmal pro Minute schreiben
    if (req.user) {
      const now = Date.now();
      if (!lastSeenCache.has(req.user.id) || now - lastSeenCache.get(req.user.id) > 60000) {
        lastSeenCache.set(req.user.id, now);
        db.prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?").run(req.user.id);
      }
    }
    next();
  });
  const lastSeenCache = new Map();

  // Rechte im Team. Inhaber: alles. Verwalter: alles außer Team-Zugänge. Büro: Tagesgeschäft ohne Geld und Stammdaten.
  // Mitarbeiter: nur eigene zugeteilte Aufträge, eigener Kalender, Meldungen.
  const TEAM_DENY = {
    buero: [/^PUT \/api\/my\/company$/, /^PUT \/api\/my\/services$/, /^POST \/api\/services\/custom$/, /^(GET|POST) \/api\/my\/abo/, /^GET \/api\/my\/revenue$/, /^(GET|POST|PUT|DELETE) \/api\/my\/partner/, /^(POST|PUT|DELETE) \/api\/my\/team/, /^POST \/api\/my\/company\/files$/, /^DELETE \/api\/files\//, /^PUT \/api\/my\/auftritt$/],
    verwalter: [/^(POST|PUT|DELETE) \/api\/my\/team/],
  };
  TEAM_DENY.teamleiter = TEAM_DENY.buero;
  const TEAM_ALLOW_MITARBEITER = [/^GET \/api\/(me|meta)$/, /^(GET|POST) \/api\/notifications/, /^GET \/api\/my\/orders$/, /^GET \/api\/my\/calendar$/, /^GET \/api\/my\/team$/, /^GET \/api\/my\/company$/,
    /^GET \/api\/orders\/\d+$/, /^POST \/api\/orders\/\d+\/(start|review-request|messages|dispute)$/, /^PUT \/api\/orders\/\d+\/schedule$/, /^GET \/api\/orders\/\d+\/messages$/, /^\w+ \/api\/auth\//, /^GET \/api\/files\//, /^GET \/api\/companies\//];
  app.use('/api', (req, res, next) => {
    const tr = req.user && req.user.team_role;
    if (!tr || tr === 'inhaber') return next();
    const key = `${req.method} /api${req.path.replace(/\/$/, '')}`;
    if (tr === 'mitarbeiter') return TEAM_ALLOW_MITARBEITER.some((r) => r.test(key)) ? next() : next(forbidden('Dafür hat dein Zugang keine Berechtigung. Frag deinen Chef.'));
    if ((TEAM_DENY[tr] || []).some((r) => r.test(key))) return next(forbidden('Dafür hat dein Zugang keine Berechtigung. Frag deinen Chef.'));
    next();
  });

  const need = (...roles) => (req, res, next) => {
    if (!req.user) return next(new HttpError(401, 'Bitte melde dich an'));
    if (roles.length && !req.user.role_chosen) return next(forbidden('Bitte wähle zuerst: „Ich suche einen Profi“ oder „Ich bin der Profi“'));
    if (roles.length && !roles.includes(req.user.role)) return next(forbidden());
    next();
  };
  const h = (fn) => (req, res, next) => { try { const r = fn(req, res); if (r !== undefined) res.json(r); } catch (e) { next(e); } };

  // einfache Bremse gegen Passwort-Raten
  const attempts = new Map();
  function throttle(key) {
    const now = Date.now(), list = (attempts.get(key) || []).filter((t) => now - t < 15 * 60000);
    if (list.length >= authLimit) throw new HttpError(429, 'Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.');
    list.push(now); attempts.set(key, list);
  }

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 8, fields: 10 } });

  const companyOf = (userId) => db.prepare('SELECT * FROM companies WHERE user_id = ?').get(userId)
    || db.prepare('SELECT c.* FROM company_members m JOIN companies c ON c.id = m.company_id WHERE m.user_id = ?').get(userId);
  const requireCompany = (req) => {
    const c = companyOf(req.user.id);
    if (!c) throw forbidden('Kein Unternehmensprofil vorhanden');
    return c;
  };
  // Abo-Betriebe (aktiv und bezahlt) zahlen keine Vermittlung und rechnen selbst mit dem Kunden ab
  const hasAbo = (c) => !!db.prepare("SELECT 1 FROM subscriptions WHERE user_id = ? AND status = 'aktiv' AND first_paid_at IS NOT NULL").get(c.user_id);
  // Warum darf ein Betrieb gerade nicht arbeiten? null = alles gut
  const blockedWhy = (c) => (c.paused_reason ? 'Dein Betrieb ist gerade pausiert. Bitte melde dich bei der MHL Agentur.'
    : c.stripe_account_id && db.prepare("SELECT 1 FROM refund_jobs WHERE account = ? AND status <> 'fertig' AND created_at < datetime('now','-7 days')").get(c.stripe_account_id) ? 'Eine Rückzahlung an einen Kunden ist noch offen. Bitte lade dein Stripe-Konto auf, dann geht es automatisch weiter.'
    : safe && !c.approved_at ? 'MHL prüft deinen Betrieb noch. Sobald du freigeschaltet bist, kannst du Angebote abgeben.' : null);
  const noContact = (text, label) => { const f = safe && text ? findContact(text) : null; if (f) throw bad(`${label}: Hier steht ${f}. Kontaktdaten gibt MHL automatisch frei, sobald der Auftrag zustande kommt. Bitte nimm sie raus.`); return text; };
  const profileComplete = (c) => !!(c.name && c.contact_person && c.street && c.plz && c.city && c.email && c.phone && (c.mobile || c.workshop) && JSON.parse(c.services).length);

  // ================= Leistungen: Standard + eigene Kategorien =================
  const customRows = () => db.prepare('SELECT * FROM custom_services ORDER BY label COLLATE NOCASE').all();
  // alle Bezeichnungen (auch ausgeblendete, damit alte Anfragen lesbar bleiben)
  const allServices = () => { const o = { ...C.SERVICES }; for (const r of customRows()) o[r.key] = r.label; return o; };
  // wählbar: Standard + nicht ausgeblendete eigene
  const selectableServices = () => { const o = { ...C.SERVICES }; for (const r of customRows()) if (!r.hidden) o[r.key] = r.label; return o; };
  const lackKeys = () => new Set(['lack', ...customRows().filter((r) => r.area === 'lack').map((r) => r.key)]);
  const normLabel = (t) => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '');
  const detailsOf = (c) => { try { const d = JSON.parse(c.service_details || '{}'); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch { return {}; } };
  // Leistungsliste eines Betriebs prüfen: wählbar oder schon vorhanden (falls die Verwaltung eine Kategorie inzwischen ausgeblendet hat)
  const checkProviderServices = (list, current = []) => {
    const sel = selectableServices();
    const services = Array.isArray(list) ? [...new Set(list)] : [];
    services.forEach((x) => { if (!(typeof x === 'string' && (Object.prototype.hasOwnProperty.call(sel, x) || current.includes(x)))) throw bad('Leistung: bitte auswählen'); });
    if (!services.length) throw bad('Bitte mindestens eine Leistung auswählen');
    if (services.length > 40) throw bad('Leistungen: höchstens 40');
    return services;
  };

  // ================= Benachrichtigungen =================
  // E-Mail im Hintergrund: Ein Fehler beim Versand darf nie die eigentliche Aktion verhindern
  const sendMail = (to, subject, text) => {
    if (!mailer) return;
    Promise.resolve().then(() => mailer.send({ to, subject, text })).catch((e) => console.error('E-Mail konnte nicht gesendet werden:', e.code || e.message));
  };
  const MAIL_KINDS = new Set(['neues_angebot', 'termin', 'fertig_gemeldet', 'neue_anfrage', 'direkte_anfrage', 'angebot_angenommen', 'online_bezahlt', 'storniert', 'rest_offen', 'betrieb_still', 'klaerung', 'verwaltung', 'freigabe', 'pause', 'auftrag_bestaetigt', 'widerruf']); // diese Meldungen gehen zusätzlich per E-Mail raus
  const notify = (userId, kind, title, body = '', link = '', fanOut = true) => {
    if (!userId) return;
    if (mailer && MAIL_KINDS.has(kind)) {
      const u = db.prepare('SELECT email, name FROM users WHERE id = ? AND locked = 0').get(userId);
      if (u) sendMail(u.email, title + ' – MHL Agentur', `Hallo ${u.name},\n\n${body}\n\nHier kannst du es ansehen:\n${mailer.baseUrl}/${link}\n\nViele Grüße\nMHL Agentur`);
    }
    const ins = db.prepare('INSERT INTO notifications (user_id, kind, title, body, link) VALUES (?,?,?,?,?)');
    ins.run(userId, kind, title.slice(0, 160), String(body).slice(0, 400), link);
    // Meldungen an den Inhaber eines Betriebs bekommen auch Verwalter und Büro (Abo-Meldungen nur der Inhaber)
    if (!fanOut || kind === 'abo') return;
    const owned = db.prepare('SELECT id FROM companies WHERE user_id = ?').get(userId);
    if (owned) for (const m of db.prepare("SELECT user_id FROM company_members WHERE company_id = ? AND team_role IN ('verwalter','buero')").all(owned.id)) ins.run(m.user_id, kind, title.slice(0, 160), String(body).slice(0, 400), link);
  };
  const companyUserId = (companyId) => db.prepare('SELECT user_id FROM companies WHERE id = ?').get(companyId)?.user_id;
  const tellAdmins = (title, body, link) => { for (const a of db.prepare("SELECT id FROM users WHERE role = 'admin'").all()) notify(a.id, 'verwaltung', title, body, link); };
  const companyName = (companyId) => db.prepare('SELECT name FROM companies WHERE id = ?').get(companyId)?.name || 'Der Betrieb';
  const reqTitle = (r) => { try { const l = JSON.parse(r.services || '[]'); const all = allServices(); return (l.length ? l : [r.service]).map((k) => all[k] || k).join(' + '); } catch { return 'Anfrage'; } };
  // die jeweils andere Seite eines Auftrags
  const otherSide = (o, user) => (user.role === 'kunde' ? companyUserId(o.company_id) : o.customer_id);
  const orderLabel = (o) => { const r = db.prepare('SELECT service, services, vehicle_make, vehicle_model FROM requests WHERE id = ?').get(o.request_id); return r ? `${reqTitle(r)} · ${r.vehicle_make} ${r.vehicle_model}` : 'Auftrag'; };

  app.get('/api/notifications', need(), h((req) => {
    const items = db.prepare('SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id);
    const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(req.user.id).n;
    return { items: items.map((n) => ({ ...n, read: !!n.read_at })), unread };
  }));
  app.get('/api/notifications/count', need(), h((req) => {
    const r = db.prepare('SELECT COUNT(*) AS n, MAX(id) AS last FROM notifications WHERE user_id = ? AND read_at IS NULL').get(req.user.id);
    return { unread: r.n, last: r.last || 0 };
  }));
  app.post('/api/notifications/read', need(), h((req) => {
    const id = (req.body || {}).id;
    if (id === undefined || id === 'all') db.prepare("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL").run(req.user.id);
    else db.prepare("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND id = ? AND read_at IS NULL").run(req.user.id, Number(id));
    return { ok: true };
  }));

  // Neue Anfrage: passende Dienstleister per Glocke informieren (Leistung passt, mobil/Halle passt, im Umkreis falls Geodaten da sind)
  // Gezielte Anfragen sieht nur der gewählte Betrieb, bis der Kunde sie für alle öffnet
  const visibleTo = (r, companyId) => !r.target_company_id || !!r.target_open || r.target_company_id === companyId;
  const notifyMatchingProviders = (r) => {
    if (!r) return;
    let wanted = []; try { wanted = JSON.parse(r.services || '[]'); } catch { /* alt */ }
    if (!wanted.length && r.service) wanted = [r.service];
    const title = reqTitle(r);
    for (const c of db.prepare('SELECT id, user_id, services, mobile, workshop, mobile_radius_km, lat, lng FROM companies').all()) {
      if (c.id === r.target_company_id) continue; // hat schon eine eigene Meldung bekommen
      let svc = []; try { svc = JSON.parse(c.services || '[]'); } catch { /* egal */ }
      if (!wanted.some((x) => svc.includes(x))) continue;
      const okLoc = r.location_pref === 'beides' || (r.location_pref === 'mobil' ? c.mobile : c.workshop);
      if (!okLoc) continue;
      let dist = null;
      if (c.lat != null && r.lat != null) {
        dist = haversineKm(c, r);
        const max = r.location_pref === 'mobil' && !c.workshop ? (c.mobile_radius_km || 50) : Math.max(c.mobile_radius_km || 0, 50);
        if (dist > max) continue;
      }
      notify(c.user_id, 'neue_anfrage', 'Neue passende Anfrage', `${title} · ${r.vehicle_make} ${r.vehicle_model} · ${r.plz.slice(0, 3)}xx ${r.city}${dist != null ? ` (ca. ${Math.round(dist)} km)` : ''}`, '#/job/' + r.id);
    }
  };

  // ================= Auth =================
  app.post('/api/auth/register', h((req, res) => {
    throttle('reg:' + req.ip);
    const b = req.body || {};
    // Administratoren werden ausschließlich per Kommandozeile angelegt (scripts/create-admin.js)
    // Rolle wird normalerweise erst NACH der Registrierung gewählt (Auswahlseite). Administratoren nie über die Website.
    const chosen = b.role !== undefined && b.role !== null && b.role !== '';
    const role = chosen ? oneOf(b.role, { kunde: 1, betrieb: 1, partner: 1 }, 'Rolle') : 'kunde';
    // Vertriebspartner: nur mit angemeldetem Gewerbe
    let partnerCompany = '';
    if (role === 'partner') {
      partnerCompany = str(b.company_name, 'Name deines Gewerbes', { max: 120 });
      if (!truthy(b.trade_confirmed)) throw bad('Bitte bestätige, dass du ein angemeldetes Gewerbe hast');
    }
    // Empfehlung: Werbe-Code eines Dienstleisters oder Vertriebspartners
    if (!signupOpen()) throw new HttpError(403, 'MHL startet bald. Neue Konten sind noch nicht möglich. Schau zum Start gern wieder vorbei.');
    const refCode = typeof b.ref === 'string' ? b.ref.trim().toUpperCase().slice(0, 16) : '';
    const referrer = refCode ? db.prepare("SELECT id FROM users WHERE ref_code = ? AND role IN ('betrieb','partner') AND locked = 0").get(refCode) : null;
    const email = emailOf(b.email);
    const password = str(b.password, 'Passwort', { min: 10, max: 200 });
    const name = str(b.name, 'Name', { max: 120 });
    const phone = str(b.phone, 'Telefonnummer', { max: 40 });
    if (!/^\+?[0-9 ()/-]{6,}$/.test(phone) || phone.replace(/\D/g, '').length < 6) throw bad('Telefonnummer: bitte eine gültige Nummer angeben, z. B. 0170 1234567');
    if (!truthy(b.accept_terms)) throw bad('Bitte bestätige die Vermittlungsbedingungen und die Datenschutzinformationen');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'Für diese E-Mail-Adresse besteht bereits ein Konto');
    // Dienstleister-Anmeldeformular: Angaben für Auftritt und Suche gleich mit speichern
    let pc = null;
    if (chosen && role === 'betrieb' && truthy(b.provider_form)) {
      const services = checkProviderServices(b.services);
      const mobile = truthy(b.mobile), workshop = truthy(b.workshop);
      if (!mobile && !workshop) throw bad('Bitte angeben: mobil, mit Halle/Werkstatt oder beides');
      const plz = plzOf(b.plz); const g = geo(plz);
      pc = {
        name: str(b.company_name, 'Name deines Auftritts', { max: 120 }), provider_type: oneOf(b.provider_type, C.PROVIDER_TYPES, 'Art des Anbieters'),
        plz, city: str(b.city, 'Ort', { max: 80 }), services: JSON.stringify(services), mobile: mobile ? 1 : 0, workshop: workshop ? 1 : 0,
        mobile_radius_km: mobile ? intIn(b.mobile_radius_km, 'Mobiles Einsatzgebiet (km)', 1, 300) : null, lat: g ? g.lat : null, lng: g ? g.lng : null,
      };
    }
    const id = db.tx(() => {
      const r = db.prepare('INSERT INTO users (email, pw_hash, name, phone, role, role_chosen, company_name) VALUES (?,?,?,?,?,?,?)').run(email, auth.hashPassword(password), name, phone, role, chosen ? 1 : 0, partnerCompany);
      const uid = Number(r.lastInsertRowid);
      if (referrer) db.prepare('INSERT INTO referrals (referrer_id, referred_id) VALUES (?, ?)').run(referrer.id, uid);
      if (chosen && role === 'betrieb') {
        const cid = Number(db.prepare('INSERT INTO companies (user_id, contact_person, email, phone) VALUES (?,?,?,?)').run(uid, name, email, phone).lastInsertRowid);
        if (pc) { const k = Object.keys(pc); db.prepare(`UPDATE companies SET ${k.map((x) => x + ' = ?').join(', ')} WHERE id = ?`).run(...k.map((x) => pc[x]), cid); }
      }
      return uid;
    });
    audit(id, 'register', 'user', id, role);
    res.set('Set-Cookie', auth.cookieHeader(auth.createSession(db, id), secureCookies));
    return { ok: true };
  }));

  app.post('/api/auth/login', h((req, res) => {
    throttle('login:' + req.ip);
    const b = req.body || {};
    const email = String(b.email || '').trim().toLowerCase();
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!u || !auth.verifyPassword(String(b.password || ''), u.pw_hash)) throw new HttpError(401, 'E-Mail oder Passwort ist falsch');
    if (u.locked) throw forbidden('Dieses Konto ist gesperrt. Bitte wende dich an die Agentur.');
    let device = null;
    if (adminDeviceLock && u.role === 'admin') {
      device = auth.claimDevice(db, req, u.id, secureCookies);
      if (!device) { audit(u.id, 'login_fremdes_geraet', 'user', u.id); throw forbidden('Die Verwaltung ist nur auf dem freigegebenen Gerät erreichbar.'); }
    }
    const session = auth.cookieHeader(auth.createSession(db, u.id), secureCookies);
    res.set('Set-Cookie', device ? [session, device] : session);
    return { ok: true };
  }));

  app.post('/api/auth/logout', h((req, res) => {
    auth.destroySession(db, req);
    res.set('Set-Cookie', auth.cookieHeader('', secureCookies));
    return { ok: true };
  }));

  // ---------- Passwort vergessen / ändern, Konto löschen ----------
  const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
  const RESET_MINUTES = 60;
  app.post('/api/auth/forgot', h((req) => {
    throttle('forgot:' + req.ip);
    const email = emailOf((req.body || {}).email);
    if (!mailer && !showResetLink) throw new HttpError(503, 'Das Zurücksetzen per E-Mail ist noch nicht aktiv. Bitte wende dich an die Agentur.');
    throttle('forgot:' + email);
    const u = db.prepare('SELECT id, name, email FROM users WHERE email = ? AND locked = 0').get(email);
    let link = null;
    if (u) {
      const token = crypto.randomBytes(32).toString('base64url');
      db.prepare('DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?').run(u.id, Date.now());
      db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)').run(hashToken(token), u.id, Date.now() + RESET_MINUTES * 60000);
      link = '#/passwort-neu?token=' + token;
      if (mailer) sendMail(u.email, 'Neues Passwort für MHL Agentur', `Hallo ${u.name},\n\nüber diesen Link kannst du ein neues Passwort festlegen. Er gilt ${RESET_MINUTES} Minuten und nur einmal:\n${mailer.baseUrl}/${link}\n\nDu hast das nicht angefordert? Dann ignoriere diese E-Mail, dein Passwort bleibt gleich.\n\nViele Grüße\nMHL Agentur`);
    }
    // Immer dieselbe Antwort, damit niemand herausfinden kann, wer ein Konto hat
    return { ok: true, ...(showResetLink && link ? { demo_link: link } : {}) };
  }));
  app.post('/api/auth/reset', h((req, res) => {
    throttle('reset:' + req.ip);
    const b = req.body || {};
    const row = db.prepare('SELECT r.user_id, r.expires_at FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND u.locked = 0').get(hashToken(b.token || ''));
    if (!row || row.expires_at < Date.now()) throw bad('Dieser Link ist abgelaufen oder wurde schon benutzt. Bitte fordere einen neuen an.');
    const password = str(b.password, 'Passwort', { min: 10, max: 200 });
    db.tx(() => {
      db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(auth.hashPassword(password), row.user_id);
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(row.user_id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id); // überall abmelden
    });
    audit(row.user_id, 'password_reset', 'user', row.user_id);
    res.set('Set-Cookie', auth.cookieHeader('', secureCookies));
    return { ok: true };
  }));
  const checkOwnPassword = (req) => {
    throttle('pw:' + req.user.id);
    if (!auth.verifyPassword(String((req.body || {}).current_password || ''), db.prepare('SELECT pw_hash FROM users WHERE id = ?').get(req.user.id).pw_hash)) throw forbidden('Das aktuelle Passwort ist falsch');
  };
  app.post('/api/auth/password', need(), h((req, res) => {
    const password = str((req.body || {}).password, 'Neues Passwort', { min: 10, max: 200 });
    checkOwnPassword(req);
    db.tx(() => {
      db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(auth.hashPassword(password), req.user.id);
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(req.user.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id); // andere Geräte abmelden
    });
    audit(req.user.id, 'password_change', 'user', req.user.id);
    res.set('Set-Cookie', auth.cookieHeader(auth.createSession(db, req.user.id), secureCookies));
    return { ok: true };
  }));

  // Konto löschen: Zugang und persönliche Daten weg. Erledigte Aufträge bleiben ohne Kundendaten als Beleg erhalten.
  app.post('/api/auth/delete-account', need(), h((req, res) => {
    const u = req.user;
    if (u.role === 'admin') throw forbidden('Verwaltungskonten können hier nicht gelöscht werden');
    if (!truthy((req.body || {}).confirm)) throw bad('Bitte bestätige, dass du dein Konto endgültig löschen willst');
    checkOwnPassword(req);
    const c = db.prepare('SELECT * FROM companies WHERE user_id = ?').get(u.id); // nur der Inhaber, nicht Team-Zugänge
    const running = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE (customer_id = ? OR company_id = ?) AND status IN ('vergeben','in_bearbeitung','fertig_gemeldet','klaerung')").get(u.id, c ? c.id : 0).n;
    if (running) throw new HttpError(409, `Du hast noch ${running === 1 ? 'einen laufenden Auftrag' : running + ' laufende Aufträge'}. Schließe erst alles ab oder storniere es, dann kannst du dein Konto löschen.`);
    if (db.prepare("SELECT 1 FROM subscriptions WHERE user_id = ? AND status = 'aktiv'").get(u.id)) throw new HttpError(409, 'Dein MHL-Abo läuft noch. Bitte lass es zuerst von der Agentur beenden.');
    if (c && db.prepare('SELECT 1 FROM company_members WHERE company_id = ?').get(c.id)) throw new HttpError(409, 'Entferne zuerst alle Team-Zugänge unter „Team & Zugänge“.');
    const gone = [];
    db.tx(() => {
      // Kunde: offene Anfragen zurückziehen, Angaben und Fotos löschen
      for (const r of db.prepare('SELECT * FROM requests WHERE customer_id = ?').all(u.id)) {
        if (r.status === 'offen') {
          for (const o of db.prepare("SELECT DISTINCT company_id FROM offers WHERE request_id = ? AND status = 'offen'").all(r.id)) notify(companyUserId(o.company_id), 'anfrage_zurueckgezogen', 'Anfrage zurückgezogen', `Der Kunde hat „${reqTitle(r)}“ zurückgezogen. Dein Angebot ist damit erledigt.`, '#/meine-angebote');
          db.prepare("UPDATE offers SET status = 'abgelehnt' WHERE request_id = ? AND status = 'offen'").run(r.id);
          db.prepare("UPDATE requests SET status = 'zurueckgezogen' WHERE id = ?").run(r.id);
        }
        db.prepare("UPDATE requests SET address_private = '' WHERE id = ?").run(r.id);
        if (!orderOfRequest(r.id)) {
          db.prepare("UPDATE requests SET description = '', plz = '', city = '', lat = NULL, lng = NULL WHERE id = ?").run(r.id);
          gone.push(...db.prepare('SELECT id FROM files WHERE request_id = ?').all(r.id));
        }
      }
      db.prepare('DELETE FROM vehicles WHERE user_id = ?').run(u.id);
      gone.push(...db.prepare("SELECT id FROM files WHERE owner_user_id = ? AND kind = 'profilbild'").all(u.id));
      db.prepare('UPDATE users SET photo_file_id = NULL WHERE id = ?').run(u.id);
      if (c) {
        const kept = !!db.prepare('SELECT 1 FROM orders WHERE company_id = ?').get(c.id);
        for (const o of db.prepare("SELECT o.id, r.id AS rid, r.customer_id FROM offers o JOIN requests r ON r.id = o.request_id WHERE o.company_id = ? AND o.status = 'offen'").all(c.id)) {
          db.prepare("UPDATE offers SET status = 'zurueckgezogen' WHERE id = ?").run(o.id);
          notify(o.customer_id, 'angebot_zurueckgezogen', 'Angebot zurückgezogen', `${c.name} ist nicht mehr bei MHL. Das Angebot gilt nicht mehr.`, '#/anfrage/' + o.rid);
        }
        for (const r of db.prepare("SELECT id, customer_id FROM requests WHERE target_company_id = ? AND target_open = 0 AND status = 'offen'").all(c.id)) notify(r.customer_id, 'betrieb_weg', 'Betrieb nicht mehr verfügbar', `${c.name} ist nicht mehr bei MHL. Öffne deine Anfrage für andere Betriebe.`, '#/anfrage/' + r.id);
        gone.push(...db.prepare('SELECT id FROM files WHERE company_id = ?').all(c.id));
        for (const t of ['verifications', 'employees', 'calendar_entries', 'bookmarks', 'job_skips', 'team_invites']) db.prepare(`DELETE FROM ${t} WHERE company_id = ?`).run(c.id);
        // Name und Anschrift bleiben nur, wenn es Aufträge gibt (Beleg für Kunden und Abrechnung)
        if (!kept) db.prepare("UPDATE companies SET name = '', street = '', plz = '', city = '' WHERE id = ?").run(c.id);
        db.prepare("UPDATE companies SET contact_person = '', email = '', phone = '', description = '', services = '[]', service_details = '{}', videos = '[]', workshop_address = '', self_insurance = '', self_trade = '', office_email = '', mobile = 0, workshop = 0, lat = NULL, lng = NULL WHERE id = ?").run(c.id);
      }
      for (const f of gone) db.prepare('DELETE FROM files WHERE id = ?').run(f.id);
      for (const t of ['sessions', 'notifications', 'password_resets', 'company_members', 'abo_requests']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(u.id);
      db.prepare("UPDATE users SET email = ?, pw_hash = 'geloescht', name = 'Gelöschtes Konto', phone = '', company_name = '', ref_code = NULL, locked = 1 WHERE id = ?").run(`geloescht-${u.id}@geloescht.invalid`, u.id);
    });
    for (const f of gone) { const p = filePath(uploadDir, f.id); if (p) fs.rmSync(p, { force: true }); }
    audit(null, 'delete_account', 'user', u.id);
    res.set('Set-Cookie', auth.cookieHeader('', secureCookies));
    return { ok: true };
  }));

  // Auswahl nach der Registrierung – genau einmal möglich, nie „admin“
  app.post('/api/auth/choose-role', need(), h((req) => {
    if (req.user.role_chosen) throw new HttpError(409, 'Die Auswahl wurde bereits getroffen. Änderungen nur über die Agentur.');
    const role = oneOf((req.body || {}).role, { kunde: 1, betrieb: 1 }, 'Auswahl');
    db.tx(() => {
      db.prepare('UPDATE users SET role = ?, role_chosen = 1 WHERE id = ? AND role_chosen = 0').run(role, req.user.id);
      if (role === 'betrieb' && !companyOf(req.user.id)) db.prepare('INSERT INTO companies (user_id, contact_person, email, phone) VALUES (?,?,?,?)').run(req.user.id, req.user.name, req.user.email, req.user.phone);
    });
    audit(req.user.id, 'choose_role', 'user', req.user.id, role);
    return { ok: true, role };
  }));

  app.get('/api/me', h((req) => {
    if (!req.user) return { user: null };
    const c = req.user.role === 'betrieb' ? companyOf(req.user.id) : null;
    const photo = c ? portfolioFiles(c.id).logo : db.prepare('SELECT photo_file_id AS p FROM users WHERE id = ?').get(req.user.id).p;
    return { user: { ...req.user, photo: photo || null }, company: c ? { id: c.id, name: c.name, complete: profileComplete(c), owner: c.user_id === req.user.id, blocked: blockedWhy(c), abo: hasAbo(c), pay_missing: safe && !hasAbo(c) && !pay.companyReady(c) } : null };
  }));

  app.get('/api/meta', h(() => ({
    areas: C.AREAS, services: allServices(), customServices: customRows().map((r) => ({ key: r.key, label: r.label, area: r.area, hidden: !!r.hidden })), locations: C.LOCATIONS, vehicleTypes: C.VEHICLE_TYPES, timeframes: C.TIMEFRAMES,
    damageTypes: C.DAMAGE_TYPES, damageSizes: C.DAMAGE_SIZES, parts: C.PARTS, tristate: C.TRISTATE,
    requestStatus: C.REQUEST_STATUS, commissionStatus: C.COMMISSION_STATUS,
    providerTypes: C.PROVIDER_TYPES, strengths: C.STRENGTHS,
    commissionBp: commissionOn() ? Number(db.setting('commission_bp')) : 0, agencyVatBp: Number(db.setting('agency_vat_bp')), commissionEnabled: commissionOn(),
    geoAvailable: geoAvailable(), mailEnabled: !!mailer, onlinePay: pay.meta(), securePay: safe, signupOpen: signupOpen(), resetEnabled: !!mailer || showResetLink,
    demo: process.env.DEMO_MODE === '1',
  })));

  // ================= Profilbild (Kunden und Partner; Betriebe nutzen ihr Logo) =================
  const dropPhoto = (userId) => {
    const old = db.prepare('SELECT photo_file_id AS p FROM users WHERE id = ?').get(userId).p;
    if (!old) return;
    db.prepare('UPDATE users SET photo_file_id = NULL WHERE id = ?').run(userId);
    db.prepare('DELETE FROM files WHERE id = ?').run(old);
    const p = filePath(uploadDir, old); if (p) fs.rmSync(p, { force: true });
  };
  app.post('/api/my/photo', need('kunde', 'partner'), upload.array('photo', 1), h((req) => {
    const f = (req.files || [])[0];
    if (!f) throw bad('Keine Datei ausgewählt');
    let s; try { s = storeUpload(uploadDir, f.buffer); } catch (e) { throw bad(e.message); }
    dropPhoto(req.user.id);
    db.prepare("INSERT INTO files (id, owner_user_id, purpose, kind, mime, size) VALUES (?,?,'request_photo','profilbild',?,?)").run(s.id, req.user.id, s.mime, s.size);
    db.prepare('UPDATE users SET photo_file_id = ? WHERE id = ?').run(s.id, req.user.id);
    return { id: s.id };
  }));
  app.delete('/api/my/photo', need('kunde', 'partner'), h((req) => { dropPhoto(req.user.id); return { ok: true }; }));

  // ================= Anfragen (Kunde) =================
  function readRequest(b, userId) {
    // gespeichertes Fahrzeug aus dem Kundenprofil übernehmen
    let vehicle_id = null;
    if (b.vehicle_id) {
      const v = db.prepare('SELECT * FROM vehicles WHERE id = ? AND user_id = ?').get(Number(b.vehicle_id), userId);
      if (!v) throw bad('Fahrzeug nicht gefunden');
      vehicle_id = v.id; b = { ...b, vehicle_make: v.make, vehicle_model: v.model, vehicle_type: v.vehicle_type };
    }
    const area = oneOf(b.area, C.AREAS, 'Hauptbereich');
    // eine oder mehrere Leistungen (z. B. Innenreinigung + Tierhaarentfernung + Außenreinigung)
    let list = Array.isArray(b.services) ? b.services : (b.service ? [b.service] : []);
    list = [...new Set(list)];
    if (!list.length) throw bad('Leistung: bitte mindestens eine auswählen');
    if (list.length > 20) throw bad('Leistung: zu viele ausgewählt');
    const selectable = selectableServices();
    list.forEach((s) => oneOf(s, selectable, 'Leistung'));
    const paintKeys = lackKeys();
    if (area === 'lack') {
      if (!list.every((x) => paintKeys.has(x))) throw bad('Im Bereich Lackschäden bitte nur Lack-Leistungen wählen');
      // „Lackschäden und Smart Repair“ ist immer die Hauptleistung, eigene Lack-Kategorien kommen dazu
      list = ['lack', ...list.filter((x) => x !== 'lack')];
    }
    if (area !== 'lack' && list.some((x) => paintKeys.has(x))) throw bad('Lackschäden bitte im Bereich „Lackschäden & Smart Repair“ anfragen');
    const service = list[0];
    const location_pref = oneOf(b.location_pref, C.LOCATIONS, 'Ausführungsort');
    const customer_type = oneOf(b.customer_type, { privat: 1, flotte: 1 }, 'Kundenart');
    const plz = plzOf(b.plz);
    const g = geo(plz);
    const r = {
      area, service, services: JSON.stringify(list), location_pref, customer_type,
      vehicle_make: noContact(str(b.vehicle_make, 'Fahrzeugmarke', { max: 60 }), 'Fahrzeugmarke'),
      vehicle_model: noContact(str(b.vehicle_model, 'Modell', { max: 60 }), 'Modell'),
      vehicle_type: oneOf(b.vehicle_type, C.VEHICLE_TYPES, 'Fahrzeugtyp'),
      plz,
      city: noContact(str(b.city, 'Ort', { max: 80 }), 'Ort'),
      address_private: str(b.address_private, 'Straße und Hausnummer (verdeckte Angabe)', { max: 200, required: false }) /* spätestens bei der Beauftragung Pflicht */,
      lat: g ? g.lat : null, lng: g ? g.lng : null,
      timeframe: oneOf(b.timeframe, C.TIMEFRAMES, 'Zeitraum'),
      recurrence: oneOf(b.recurrence, { einmalig: 1, regelmaessig: 1 }, 'Einmalig oder regelmäßig'),
      fleet_count: customer_type === 'flotte' ? intIn(b.fleet_count, 'Anzahl Fahrzeuge', 1, 5000) : 1,
      description: noContact(str(b.description, 'Beschreibung', { max: 3000, required: false }), 'Beschreibung'),
      budget_cents: truthy(b.budget_none) ? null : optEuro(b.budget),
      damage_part: null, damage_type: null, damage_size: null, mobile_parking: null, mobile_power: null, mobile_water: null,
      vehicle_id,
    };
    if (service === 'lack') {
      r.damage_part = oneOf(b.damage_part, C.PARTS, 'Betroffenes Bauteil');
      r.damage_type = oneOf(b.damage_type, C.DAMAGE_TYPES, 'Schadensart');
      r.damage_size = oneOf(b.damage_size, C.DAMAGE_SIZES, 'Ungefähre Größe');
    }
    if (location_pref !== 'betrieb') {
      r.mobile_parking = oneOf(b.mobile_parking, C.TRISTATE, 'Stellplatz');
      r.mobile_power = oneOf(b.mobile_power, C.TRISTATE, 'Strom');
      r.mobile_water = oneOf(b.mobile_water, C.TRISTATE, 'Wasser');
    }
    return r;
  }
  const REQ_COLS = ['area', 'service', 'services', 'location_pref', 'customer_type', 'vehicle_make', 'vehicle_model', 'vehicle_type', 'plz', 'city', 'address_private', 'lat', 'lng', 'timeframe', 'recurrence', 'fleet_count', 'description', 'budget_cents', 'damage_part', 'damage_type', 'damage_size', 'mobile_parking', 'mobile_power', 'mobile_water', 'vehicle_id'];

  // Passt die Anfrage zum gewählten Betrieb? Sonst könnte er gar kein Angebot abgeben.
  const checkTarget = (id, r) => {
    const c = db.prepare('SELECT c.* FROM companies c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND u.locked = 0').get(Number(id));
    if (!c || !profileComplete(c) || blockedWhy(c) || (safe && !hasAbo(c) && !pay.companyReady(c))) throw bad('Dieser Betrieb ist gerade nicht verfügbar. Schick deine Anfrage bitte an alle passenden Betriebe.');
    const offered = JSON.parse(c.services);
    if (!JSON.parse(r.services).some((x) => offered.includes(x))) throw bad(`${c.name} bietet diese Leistung nicht an`);
    if (r.location_pref === 'mobil' && !c.mobile) throw bad(`${c.name} arbeitet nur in der eigenen Halle`);
    if (r.location_pref === 'betrieb' && !c.workshop) throw bad(`${c.name} arbeitet nur mobil`);
    return c;
  };
  app.post('/api/requests', need('kunde'), h((req) => {
    const r = readRequest(req.body || {}, req.user.id);
    const target = (req.body || {}).target_company_id ? checkTarget(req.body.target_company_id, r) : null;
    const targetOpen = target && truthy(req.body.target_open) ? 1 : 0;
    if (!r.vehicle_id && truthy((req.body || {}).save_vehicle)) {
      r.vehicle_id = Number(db.prepare('INSERT INTO vehicles (user_id, make, model, vehicle_type) VALUES (?,?,?,?)').run(req.user.id, r.vehicle_make, r.vehicle_model, r.vehicle_type).lastInsertRowid);
    }
    const res = db.prepare(`INSERT INTO requests (customer_id, target_company_id, target_open, ${REQ_COLS.join(',')}) VALUES (?, ?, ?, ${REQ_COLS.map(() => '?').join(',')})`)
      .run(req.user.id, target ? target.id : null, targetOpen, ...REQ_COLS.map((k) => r[k]));
    const id = Number(res.lastInsertRowid);
    audit(req.user.id, 'create', 'request', id);
    const saved = getRequest(id);
    if (target) notify(target.user_id, 'direkte_anfrage', 'Direkte Anfrage an dich', `${reqTitle(saved)} · ${saved.vehicle_make} ${saved.vehicle_model} · ${saved.plz.slice(0, 3)}xx ${saved.city}. Der Kunde hat gezielt dich ausgewählt.`, '#/job/' + id);
    if (!target || targetOpen) notifyMatchingProviders(saved);
    return { id };
  }));
  // Gezielte Anfrage nachträglich für alle passenden Betriebe öffnen
  app.post('/api/requests/:id/open', need('kunde'), h((req) => {
    const r = ownRequest(req);
    if (r.status !== 'offen') throw new HttpError(409, 'Diese Anfrage ist nicht mehr offen');
    if (!r.target_company_id || r.target_open) return { ok: true };
    db.prepare('UPDATE requests SET target_open = 1 WHERE id = ?').run(r.id);
    audit(req.user.id, 'open_target', 'request', r.id);
    notifyMatchingProviders(getRequest(r.id));
    return { ok: true };
  }));

  const servicesOf = (r) => { try { const l = JSON.parse(r.services || '[]'); if (Array.isArray(l) && l.length) return l; } catch { /* alt */ } return r.service ? [r.service] : []; };
  const getRequest = (id) => db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(id));
  const orderOfRequest = (id) => db.prepare('SELECT * FROM orders WHERE request_id = ?').get(id);
  const offerCount = (id) => db.prepare("SELECT COUNT(*) AS n FROM offers WHERE request_id = ? AND status = 'offen'").get(id).n;
  const displayStatus = (r) => (r.status === 'offen' && offerCount(r.id) > 0 ? 'angebote' : r.status);
  const ownRequest = (req) => {
    const r = getRequest(req.params.id);
    if (!r || r.customer_id !== req.user.id) throw notFound();
    return r;
  };

  app.put('/api/requests/:id', need('kunde'), h((req) => {
    const old = ownRequest(req);
    if (old.status !== 'offen' || orderOfRequest(old.id)) throw new HttpError(409, 'Die Anfrage kann nicht mehr bearbeitet werden, weil der Auftrag bereits vergeben ist');
    const r = readRequest(req.body || {}, req.user.id);
    if (old.target_company_id && !old.target_open) checkTarget(old.target_company_id, r);
    db.prepare(`UPDATE requests SET ${REQ_COLS.map((k) => k + ' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...REQ_COLS.map((k) => r[k]), old.id);
    audit(req.user.id, 'update', 'request', old.id);
    for (const of of db.prepare("SELECT DISTINCT company_id FROM offers WHERE request_id = ? AND status = 'offen'").all(old.id)) {
      notify(companyUserId(of.company_id), 'anfrage_geaendert', 'Anfrage wurde geändert', `Der Kunde hat „${reqTitle(old)}“ geändert. Prüfe, ob dein Angebot noch passt.`, '#/job/' + old.id);
    }
    return { ok: true };
  }));

  app.post('/api/requests/:id/withdraw', need('kunde'), h((req) => {
    const r = ownRequest(req);
    if (r.status !== 'offen' || orderOfRequest(r.id)) throw new HttpError(409, 'Ein vergebener Auftrag kann nicht zurückgezogen werden. Nutze „Stornieren“ im Auftrag.');
    const affected = db.prepare("SELECT DISTINCT company_id FROM offers WHERE request_id = ? AND status = 'offen'").all(r.id);
    db.tx(() => {
      db.prepare("UPDATE requests SET status = 'zurueckgezogen', updated_at = datetime('now') WHERE id = ?").run(r.id);
      db.prepare("UPDATE offers SET status = 'abgelehnt' WHERE request_id = ? AND status = 'offen'").run(r.id);
    });
    for (const a of affected) notify(companyUserId(a.company_id), 'anfrage_zurueckgezogen', 'Anfrage zurückgezogen', `Der Kunde hat „${reqTitle(r)}“ zurückgezogen. Dein Angebot ist damit erledigt.`, '#/meine-angebote');
    audit(req.user.id, 'withdraw', 'request', r.id);
    return { ok: true };
  }));

  app.post('/api/requests/:id/photos', need('kunde'), upload.array('photos', 8), h((req) => {
    const r = ownRequest(req);
    if (r.status !== 'offen') throw new HttpError(409, 'Fotos können nur bei offenen Anfragen ergänzt werden');
    const label = oneOf(req.body.label || 'allgemein', { allgemein: 1, detail: 1, uebersicht: 1 }, 'Bildart');
    const have = db.prepare("SELECT COUNT(*) AS n FROM files WHERE request_id = ? AND purpose = 'request_photo'").get(r.id).n;
    const files = req.files || [];
    if (!files.length) throw bad('Keine Datei ausgewählt');
    if (have + files.length > 8) throw bad('Höchstens 8 Fotos pro Anfrage');
    const saved = files.map((f) => {
      let s; try { s = storeUpload(uploadDir, f.buffer); } catch (e) { throw bad(`${f.originalname}: ${e.message}`); }
      db.prepare("INSERT INTO files (id, owner_user_id, purpose, label, request_id, mime, size) VALUES (?,?,'request_photo',?,?,?,?)").run(s.id, req.user.id, label, r.id, s.mime, s.size);
      return s.id;
    });
    return { ids: saved };
  }));

  app.get('/api/my/requests', need('kunde'), h((req) => {
    const rows = db.prepare('SELECT * FROM requests WHERE customer_id = ? ORDER BY id DESC').all(req.user.id);
    return { requests: rows.map((r) => ({ ...publicRequest(r, null, true), status: displayStatus(r), offers: offerCount(r.id), order_id: orderOfRequest(r.id)?.id ?? null })) };
  }));

  // Öffentliche Sicht: keine Namen, Kontaktdaten oder genaue Anschrift
  function publicRequest(r, origin, full = false) {
    let distance_km = null;
    if (origin && r.lat != null && origin.lat != null) distance_km = Math.round(haversineKm(origin, r) * 10) / 10;
    const photos = db.prepare("SELECT id, label FROM files WHERE request_id = ? AND purpose = 'request_photo' ORDER BY created_at").all(r.id);
    const o = {
      id: r.id, area: r.area, service: r.service, services: servicesOf(r), location_pref: r.location_pref,
      vehicle: `${r.vehicle_make} ${r.vehicle_model}`, vehicle_type: r.vehicle_type,
      area_approx: r.plz.slice(0, 3) + 'xx', city: r.city,
      timeframe: r.timeframe, recurrence: r.recurrence, customer_type: r.customer_type, fleet_count: r.fleet_count,
      budget_cents: r.budget_cents, description: full ? r.description : (r.description.length > 220 ? r.description.slice(0, 217) + '…' : r.description),
      status: displayStatus(r), created_at: r.created_at, updated_at: r.updated_at, photo_count: photos.length, distance_km,
    };
    if (full) {
      Object.assign(o, { damage_part: r.damage_part, damage_type: r.damage_type, damage_size: r.damage_size, mobile_parking: r.mobile_parking, mobile_power: r.mobile_power, mobile_water: r.mobile_water, photos });
    }
    return o;
  }

  // ---------- Bewertungen: nur aus bestätigten Aufträgen, unabhängig von Abo oder Bezahlung ----------
  function ratingOf(companyId) {
    const rows = db.prepare('SELECT stars, strengths FROM reviews WHERE company_id = ? AND hidden = 0').all(companyId);
    const count = rows.length;
    const sum = rows.reduce((a, r) => a + r.stars, 0);
    const tally = {};
    for (const r of rows) for (const k of JSON.parse(r.strengths)) tally[k] = (tally[k] || 0) + 1;
    const strengths = Object.entries(tally).filter(([k]) => C.STRENGTHS[k]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([k, n]) => ({ key: k, count: n }));
    return { count, avg: count ? Math.round((sum / count) * 10) / 10 : null, sum, strengths };
  }
  // Rangfolge je Anbieter-Art: gewichteter Durchschnitt, damit wenige Bewertungen nicht sofort ganz oben landen.
  // Grundlage sind ausschließlich Kundenbewertungen – kein Abo, keine Provision, kein Bezahlplatz.
  const RANK_PRIOR = { n: 3, avg: 4 };
  function rankingFor(type) {
    const list = db.prepare("SELECT c.id, c.name, c.city, c.plz FROM companies c JOIN users u ON u.id = c.user_id WHERE u.locked = 0 AND c.name <> '' AND c.provider_type = ?").all(type)
      .map((c) => ({ c, r: ratingOf(c.id) })).filter((x) => x.r.count > 0)
      .map((x) => ({ ...x, score: (RANK_PRIOR.n * RANK_PRIOR.avg + x.r.sum) / (RANK_PRIOR.n + x.r.count) }))
      .sort((a, b) => b.score - a.score || b.r.count - a.r.count || a.c.name.localeCompare(b.c.name, 'de'));
    return list.map((x, i) => ({ rank: i + 1, id: x.c.id, name: x.c.name, city: x.c.city, avg: x.r.avg, count: x.r.count }));
  }
  const safeVideos = (c) => { try { return JSON.parse(c.videos || '[]').filter((v) => typeof v.url === 'string' && /^https:\/\//.test(v.url)); } catch { return []; } };
  function portfolioFiles(companyId) {
    const rows = db.prepare("SELECT id, kind, pair, label FROM files WHERE company_id = ? AND purpose = 'work_example' ORDER BY created_at, rowid").all(companyId);
    const pairs = {};
    for (const f of rows.filter((x) => x.kind === 'vorher' || x.kind === 'nachher')) (pairs[f.pair] ||= { pair: f.pair, label: f.label })[f.kind] = f.id;
    return {
      gallery: rows.filter((f) => f.kind === '' || f.kind === 'bild').map((f) => ({ id: f.id, label: f.label })),
      before_after: Object.values(pairs).filter((p) => p.vorher && p.nachher),
      logo: rows.find((f) => f.kind === 'logo')?.id || null,
    };
  }

  function publicCompany(c) {
    const ver = db.prepare('SELECT kind, checked_at, valid_until FROM verifications WHERE company_id = ? AND revoked_at IS NULL ORDER BY checked_at').all(c.id);
    const pf = portfolioFiles(c.id);
    const examples = pf.gallery.map((f) => f.id);
    return {
      provider_type: c.provider_type, logo: pf.logo, gallery: pf.gallery, before_after: pf.before_after, videos: safeVideos(c), rating: ratingOf(c.id),
      id: c.id, name: c.name, city: c.city, plz_area: c.plz ? c.plz.slice(0, 3) + 'xx' : '', services: JSON.parse(c.services), service_details: detailsOf(c),
      mobile: !!c.mobile, mobile_radius_km: c.mobile_radius_km, workshop: !!c.workshop, description: c.description,
      vat_mode: c.vat_mode,
      self_declared: { insurance: c.self_insurance, trade: c.self_trade },
      verified: ver, examples,
      // Team im öffentlichen Profil und zur Wahl als Wunsch-Mitarbeiter: nur Mitarbeiter, die der Inhaber freigegeben hat.
      // Nur Vorname, Rolle, Farbe, Foto und Bewertung – nie Nachname oder Telefon.
      ...(() => {
        const t = db.prepare('SELECT id, name, role_title, color, photo_file_id FROM employees WHERE company_id = ? AND active = 1 AND show_in_profile = 1 ORDER BY name COLLATE NOCASE').all(c.id).map(publicEmployee);
        return { team: t, team_public: t };
      })(),
    };
  }

  // Umkreissuche für Kunden: passende Betriebe rund um die PLZ des Kunden.
  // Entfernungen nur mit echten PLZ-Geodaten; ohne Geodaten Abgleich über die PLZ-Region (erste 2 Ziffern).
  // Auch ohne Konto nutzbar: Gezeigt wird nur, was im öffentlichen Profil steht.
  app.get('/api/umkreis', h((req) => {
    if (req.user && req.user.role !== 'kunde') throw forbidden();
    const q = req.query || {};
    const area = oneOf(String(q.bereich || ''), C.AREAS, 'Bereich');
    const plz = plzOf(String(q.plz || ''));
    const radius = intIn(String(q.radius || '25'), 'Umkreis (km)', 1, 300);
    const origin = geo(plz);
    const notices = [];
    const fits = (c) => {
      const s = JSON.parse(c.services);
      if (area === 'lack') return s.includes('lack');
      const care = s.some((x) => x !== 'lack');
      return area === 'mobil' ? !!c.mobile && care : !!c.workshop && care;
    };
    const rows = db.prepare("SELECT c.* FROM companies c JOIN users u ON u.id = c.user_id WHERE u.locked = 0 AND c.name <> ''").all()
      .filter((c) => profileComplete(c) && !blockedWhy(c) && (!safe || hasAbo(c) || pay.companyReady(c)) && fits(c));
    let hits;
    if (origin) {
      hits = rows.map((c) => ({ c, d: c.lat != null && c.lng != null ? haversineKm(origin, c) : null }))
        .filter(({ c, d }) => d !== null && d <= radius && (area !== 'mobil' || c.mobile_radius_km == null || d <= c.mobile_radius_km))
        .sort((a, b) => a.d - b.d || a.c.name.localeCompare(b.c.name, 'de'));
    } else {
      const region = plz.slice(0, 2);
      hits = rows.filter((c) => c.plz.startsWith(region)).map((c) => ({ c, d: null }))
        .sort((a, b) => a.c.name.localeCompare(b.c.name, 'de'));
      notices.push(geoAvailable()
        ? 'Für diese Postleitzahl liegen keine Standortdaten vor. Gezeigt werden Betriebe aus derselben PLZ-Region.'
        : 'Entfernungen sind noch nicht verfügbar. Gezeigt werden Betriebe aus derselben PLZ-Region.');
    }
    return {
      companies: hits.slice(0, 50).map(({ c, d }) => ({ ...publicCompany(c), distance_km: d === null ? null : Math.round(d * 10) / 10 })),
      total: hits.length, notices, origin: { plz, city: origin ? origin.city : null }, radius, area,
    };
  }));

  // Ortsname → Postleitzahl für den Preisvergleich. Gleichnamige Orte kommen getrennt zurück, große Städte einmal.
  app.get('/api/orte', h((req) => {
    const name = str(String((req.query || {}).name || ''), 'Ort', { min: 2, max: 80 }).toLocaleLowerCase('de');
    const seen = new Map();
    for (const r of db.prepare('SELECT plz, city FROM postcodes ORDER BY plz').all()) {
      const c = r.city.toLocaleLowerCase('de');
      if (c !== name && !(c.startsWith(name) && /[^\p{L}]/u.test(c[name.length]))) continue;
      const k = c + r.plz.slice(0, 2); if (!seen.has(k)) seen.set(k, { plz: r.plz, city: r.city });
    }
    return { orte: [...seen.values()].sort((a, b) => (b.city.toLocaleLowerCase('de') === name) - (a.city.toLocaleLowerCase('de') === name)).slice(0, 8) };
  }));

  // Ort zur Postleitzahl, damit ihn niemand eintippen muss
  app.get('/api/plz/:plz', h((req) => ({ city: geo(plzOf(req.params.plz))?.city || null })));

  app.get('/api/companies/:id', h((req) => {
    const c = db.prepare('SELECT c.* FROM companies c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND u.locked = 0').get(Number(req.params.id));
    if (!c || !c.name) throw notFound();
    return { company: publicCompany(c) };
  }));

  // Detailansicht je nach Rolle
  app.get('/api/requests/:id', need(), h((req) => {
    const r = getRequest(req.params.id);
    if (!r) throw notFound();
    const order = orderOfRequest(r.id);
    const u = req.user;
    if (u.role === 'admin' || r.customer_id === u.id) {
      const offers = db.prepare('SELECT o.*, c.id AS cid FROM offers o JOIN companies c ON c.id = o.company_id WHERE o.request_id = ? ORDER BY o.gross_cents').all(r.id)
        .map((o) => ({ ...customerOffer(o, r), company: publicCompany(companyById(o.company_id)) }));
      return { request: { ...publicRequest(r, null, true), plz: r.plz, address_private: r.address_private, vehicle_make: r.vehicle_make, vehicle_model: r.vehicle_model, vehicle_id: r.vehicle_id,
        target: r.target_company_id ? { id: r.target_company_id, name: companyName(r.target_company_id), open: !!r.target_open } : null }, offers, order_id: order?.id ?? null, editable: r.status === 'offen' && !order };
    }
    if (u.role === 'betrieb') {
      const c = requireCompany(req);
      const mine = db.prepare('SELECT * FROM offers WHERE request_id = ? AND company_id = ? ORDER BY id DESC').all(r.id, c.id);
      const isMyOrder = order && order.company_id === c.id;
      if (r.hidden || (!visibleTo(r, c.id) && !mine.length) || (!['offen'].includes(r.status) && !mine.length && !isMyOrder)) throw notFound('Diese Anfrage ist nicht mehr verfügbar');
      const origin = c.lat != null ? { lat: c.lat, lng: c.lng } : null;
      const bm = !!db.prepare('SELECT 1 FROM bookmarks WHERE company_id = ? AND request_id = ?').get(c.id, r.id);
      return { request: { ...publicRequest(r, origin, true), direct: r.target_company_id === c.id }, places: placesOf(r, c), my_offers: mine.map((o) => customerOffer(o, r, true)), bookmarked: bm, order_id: isMyOrder ? order.id : null };
    }
    throw notFound();
  }));

  // Anteil des Betriebs am Gesamtpreis (ohne Vermittlung), auch bei abweichend gezahltem Betrag
  // Wo kann dieser Betrieb die Anfrage ausführen?
  const placesOf = (r, c) => ['mobil', 'betrieb'].filter((x) => (r.location_pref === 'beides' || r.location_pref === x) && (x === 'mobil' ? c.mobile : c.workshop));
  const fixedOf = (o) => o.fixed_cents ?? o.gross_cents;
  const shareOf = (o, total) => (total === o.gross_cents ? fixedOf(o) : Math.round(total * fixedOf(o) / o.gross_cents));
  const recalc = (o, total) => { const a = [total, o.provider_vat_bp, o.commission_bp, o.agency_vat_bp]; if (o.fixed_cents == null) return calcIncluded(...a); const k = calcFromTotal(...a); return { ...k, baseCents: k.fixedCents }; };
  const companyById = (id) => db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
  function customerOffer(o, r, forProvider = false) {
    const x = {
      id: o.id, request_id: o.request_id, company_id: o.company_id, scope: o.scope, location: o.location, appointment: o.appointment, duration: o.duration,
      travel_included: !!o.travel_included, travel_note: o.travel_note, extras: o.extras, gross_cents: o.gross_cents, fixed_cents: fixedOf(o), fee_cents: o.gross_cents - fixedOf(o), commission_bp: o.commission_bp,
      provider_vat_bp: o.provider_vat_bp, status: o.status, created_at: o.created_at,
      request_changed_after: r ? r.updated_at > o.created_at : false,
    };
    if (safe && !forProvider && o.status === 'offen') { const c = companyById(o.company_id); if (pay.needsDeposit(c)) { const d = pay.depositFor(o); x.deposit = { cents: d.cents, rest_cents: o.gross_cents - d.cents, fee_cents: d.fee, ready: pay.companyReady(c) }; } }
    if (forProvider) Object.assign(x, { net_cents: o.net_cents, commission_bp: o.commission_bp, commission_cents: o.commission_cents, agency_vat_bp: o.agency_vat_bp, commission_vat_cents: o.commission_vat_cents });
    return x;
  }

  // ================= Aufträge finden (öffentlich ansehbar, ohne private Daten) =================
  app.get('/api/jobs', h((req) => {
    const q = req.query;
    const where = ["r.status = 'offen'", 'r.hidden = 0'];
    const args = [];
    const locs = String(q.loc || '').split(',').filter((x) => ['mobil', 'betrieb'].includes(x));
    if (locs.length === 1) { where.push("(r.location_pref = ? OR r.location_pref = 'beides')"); args.push(locs[0]); }
    if (q.lack === '1') where.push("r.service = 'lack'");
    if (q.service && Object.prototype.hasOwnProperty.call(allServices(), q.service)) { where.push('(r.service = ? OR r.services LIKE ?)'); args.push(q.service, `%"${q.service}"%`); }
    if (q.customer_type && ['privat', 'flotte'].includes(q.customer_type)) { where.push('r.customer_type = ?'); args.push(q.customer_type); }
    if (q.recurrence && ['einmalig', 'regelmaessig'].includes(q.recurrence)) { where.push('r.recurrence = ?'); args.push(q.recurrence); }
    if (q.budget_min) { try { const v = parseEuroToCents(String(q.budget_min)); where.push('r.budget_cents >= ?'); args.push(v); } catch { throw bad('Budget ab: ungültiger Betrag'); } }
    if (q.budget_max) { try { const v = parseEuroToCents(String(q.budget_max)); where.push('r.budget_cents <= ?'); args.push(v); } catch { throw bad('Budget bis: ungültiger Betrag'); } }

    let company = null;
    if (req.user && req.user.role === 'betrieb') company = companyOf(req.user.id);
    where.push('(r.target_company_id IS NULL OR r.target_open = 1 OR r.target_company_id = ?)'); args.push(company ? company.id : 0);
    if (q.matching === '1' && company) {
      const svc = JSON.parse(company.services);
      // passend, wenn der Betrieb mindestens eine der gewünschten Leistungen anbietet
      if (svc.length) { where.push(`(r.service IN (${svc.map(() => '?').join(',')}) OR ${svc.map(() => 'r.services LIKE ?').join(' OR ')})`); args.push(...svc, ...svc.map((x) => `%"${x}"%`)); }
      if (company.mobile && !company.workshop) where.push("r.location_pref IN ('mobil','beides')");
      if (!company.mobile && company.workshop) where.push("r.location_pref IN ('betrieb','beides')");
    }

    const notices = [];
    let origin = null;
    const plz = String(q.plz || '').trim();
    if (plz) {
      if (!/^\d{2,5}$/.test(plz)) throw bad('Postleitzahl: bitte 2 bis 5 Ziffern angeben');
      const g = plz.length === 5 ? geo(plz) : null;
      if (g) origin = g;
      else { where.push('r.plz LIKE ?'); args.push(plz + '%'); if (q.radius) notices.push('Umkreissuche nicht möglich: Für diese Postleitzahl liegen keine Standortdaten vor. Es wird nach Postleitzahl-Anfang gefiltert.'); }
    } else if (company && company.lat != null) origin = { lat: company.lat, lng: company.lng };
    if (!geoAvailable()) notices.push('Entfernungen werden nicht angezeigt, weil noch keine Postleitzahl-Geodaten importiert sind.');

    let rows = db.prepare(`SELECT r.* FROM requests r WHERE ${where.join(' AND ')}`).all(...args).map((r) => ({ ...publicRequest(r, origin), direct: !!company && r.target_company_id === company.id }));
    const radius = q.radius ? intIn(q.radius, 'Umkreis', 1, 500) : null;
    if (radius && origin) rows = rows.filter((r) => r.distance_km !== null && r.distance_km <= radius);
    const sort = q.sort || 'new';
    if (sort === 'distance') {
      if (!origin) notices.push('Sortierung nach Entfernung nicht möglich: kein Standort mit Geodaten angegeben.');
      rows.sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity) || b.id - a.id);
    } else if (sort === 'budget') rows.sort((a, b) => (b.budget_cents ?? -1) - (a.budget_cents ?? -1) || b.id - a.id);
    else rows.sort((a, b) => Number(b.direct) - Number(a.direct) || b.id - a.id); // direkte Anfragen zuerst
    let deck = null;
    if (company) {
      const bm = new Set(db.prepare('SELECT request_id FROM bookmarks WHERE company_id = ?').all(company.id).map((x) => x.request_id));
      rows.forEach((r) => { r.bookmarked = bm.has(r.id); });
      // Swipe-Stapel: nur Anfragen, die der Betrieb noch nicht gemerkt, weggewischt oder angeboten hat
      if (q.stapel === '1') {
        const skipped = new Set(db.prepare('SELECT request_id FROM job_skips WHERE company_id = ?').all(company.id).map((x) => x.request_id));
        const offered = new Set(db.prepare("SELECT request_id FROM offers WHERE company_id = ? AND status <> 'zurueckgezogen'").all(company.id).map((x) => x.request_id));
        deck = { all: rows.length, skipped: rows.filter((r) => skipped.has(r.id)).length, bookmarked: rows.filter((r) => bm.has(r.id)).length };
        // Was der Betrieb laut Profil nicht anbieten kann (Halle oder mobil), kommt gar nicht erst in den Stapel
        rows = rows.filter((r) => placesOf(r, company).length && !bm.has(r.id) && !skipped.has(r.id) && !offered.has(r.id));
      }
    }
    return { jobs: rows.slice(0, 200), total: rows.length, notices, deck, origin: origin ? { plz: origin.plz || company?.plz, city: origin.city || company?.city } : null };
  }));

  app.post('/api/jobs/:id/bookmark', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const r = getRequest(req.params.id); if (!r || r.hidden || !visibleTo(r, c.id)) throw notFound();
    db.prepare('INSERT OR IGNORE INTO bookmarks (company_id, request_id) VALUES (?, ?)').run(c.id, r.id);
    return { ok: true };
  }));
  app.delete('/api/jobs/:id/bookmark', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    db.prepare('DELETE FROM bookmarks WHERE company_id = ? AND request_id = ?').run(c.id, Number(req.params.id));
    return { ok: true };
  }));
  app.post('/api/jobs/:id/skip', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const r = getRequest(req.params.id); if (!r || r.hidden || !visibleTo(r, c.id)) throw notFound();
    db.prepare('INSERT OR IGNORE INTO job_skips (company_id, request_id) VALUES (?, ?)').run(c.id, r.id);
    return { ok: true };
  }));
  app.delete('/api/jobs/:id/skip', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    db.prepare('DELETE FROM job_skips WHERE company_id = ? AND request_id = ?').run(c.id, Number(req.params.id));
    return { ok: true };
  }));
  app.delete('/api/my/skips', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    return { restored: Number(db.prepare('DELETE FROM job_skips WHERE company_id = ?').run(c.id).changes) };
  }));
  app.get('/api/my/bookmarks', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const rows = db.prepare(`SELECT r.* FROM bookmarks b JOIN requests r ON r.id = b.request_id WHERE b.company_id = ? AND r.hidden = 0 AND r.status = 'offen'
      AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.request_id = r.id AND o.company_id = b.company_id AND o.status IN ('offen','angenommen')) ORDER BY r.id DESC`).all(c.id); // nur, was noch ein Angebot braucht
    const origin = c.lat != null ? { lat: c.lat, lng: c.lng } : null;
    return { jobs: rows.map((r) => ({ ...publicRequest(r, origin), direct: r.target_company_id === c.id, bookmarked: true,
      can_offer: r.status === 'offen' && !db.prepare("SELECT 1 FROM offers WHERE request_id = ? AND company_id = ? AND status IN ('offen','angenommen')").get(r.id, c.id) })) };
  }));

  // ================= Meine Leistungen (Dienstleister gestaltet seinen Bereich selbst) =================
  app.get('/api/my/services', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    return { services: JSON.parse(c.services), details: detailsOf(c), mine: customRows().filter((r) => r.created_by === req.user.id).length, limit: 10 };
  }));

  app.put('/api/my/services', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const items = Array.isArray((req.body || {}).items) ? req.body.items : [];
    const services = checkProviderServices(items.map((i) => i && i.key), JSON.parse(c.services));
    const details = {};
    for (const it of items) {
      if (!services.includes(it.key) || details[it.key]) continue;
      const desc = noContact(str(it.desc ?? '', 'Beschreibung', { max: 200, required: false }), 'Beschreibung der Leistung');
      let price_cents = null;
      if (it.price !== undefined && it.price !== null && String(it.price).trim() !== '') {
        const n = Number(String(it.price).trim().replace(/\./g, '').replace(',', '.'));
        if (!Number.isFinite(n) || n < 0 || n > 100000) throw bad('„ab“-Preis: bitte einen Betrag zwischen 0 und 100.000 € angeben');
        price_cents = Math.round(n * 100);
      }
      if (desc || price_cents !== null) details[it.key] = { desc, price_cents };
    }
    db.prepare("UPDATE companies SET services = ?, service_details = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(services), JSON.stringify(details), c.id);
    audit(req.user.id, 'update_services', 'company', c.id);
    return { ok: true };
  }));

  // Eigene Kategorie anlegen: sofort für alle wählbar. Gleiche Bezeichnung = gleiche Kategorie (keine Doppelungen).
  app.post('/api/services/custom', need('betrieb'), h((req) => {
    requireCompany(req);
    const b = req.body || {};
    let label = str(b.label, 'Name der Leistung', { min: 3, max: 40 }).replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N} &+\-/().,]+$/u.test(label) || /https?:|www\./i.test(label)) throw bad('Name der Leistung: bitte nur Buchstaben, Zahlen und einfache Zeichen verwenden');
    label = label.charAt(0).toUpperCase() + label.slice(1);
    const area = oneOf(b.area, { pflege: 1, lack: 1 }, 'Bereich');
    const norm = normLabel(label);
    if (norm.length < 3) throw bad('Name der Leistung ist zu kurz');
    const std = Object.entries(C.SERVICES).find(([, v]) => normLabel(v) === norm);
    if (std) return { key: std[0], label: std[1], area: std[0] === 'lack' ? 'lack' : 'pflege', existed: true };
    const ex = db.prepare('SELECT * FROM custom_services WHERE norm = ?').get(norm);
    if (ex) {
      if (ex.hidden) throw bad('Diese Leistung wurde von der Verwaltung entfernt und kann nicht neu angelegt werden');
      return { key: ex.key, label: ex.label, area: ex.area, existed: true };
    }
    const mine = db.prepare('SELECT COUNT(*) AS n FROM custom_services WHERE created_by = ?').get(req.user.id).n;
    if (mine >= 10) throw bad('Du hast schon 10 eigene Leistungen angelegt. Für weitere melde dich bitte bei der Agentur.');
    const key = 'eigen_' + crypto.randomBytes(5).toString('hex');
    db.prepare('INSERT INTO custom_services (key, label, norm, area, created_by) VALUES (?,?,?,?,?)').run(key, label, norm, area, req.user.id);
    audit(req.user.id, 'create', 'custom_service', null, label);
    return { key, label, area, existed: false };
  }));

  // ================= Unternehmensprofil =================
  app.get('/api/my/company', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const files = db.prepare("SELECT id, purpose, label, mime, created_at FROM files WHERE company_id = ? AND purpose IN ('work_example','proof') AND kind <> 'mitarbeiter' ORDER BY created_at").all(c.id);
    const ver = db.prepare('SELECT id, kind, note, checked_at, valid_until, revoked_at FROM verifications WHERE company_id = ? ORDER BY checked_at').all(c.id);
    return { company: { ...c, services: JSON.parse(c.services), service_details: detailsOf(c), mobile: !!c.mobile, workshop: !!c.workshop }, files, verifications: ver, complete: profileComplete(c) };
  }));

  app.put('/api/my/company', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const b = req.body || {};
    // Leistungen werden unter „Meine Leistungen“ gepflegt; ohne Angabe bleiben sie unverändert
    const services = b.services === undefined ? JSON.parse(c.services) : checkProviderServices(b.services, JSON.parse(c.services));
    const mobile = truthy(b.mobile), workshop = truthy(b.workshop);
    if (!mobile && !workshop) throw bad('Bitte angeben: mobil, mit Halle/Werkstatt oder beides');
    const plz = plzOf(b.plz);
    const g = geo(plz);
    const v = {
      name: noContact(str(b.name, 'Firmenname', { max: 120 }), 'Firmenname'), contact_person: str(b.contact_person, 'Ansprechpartner', { max: 120 }),
      street: str(b.street, 'Straße und Hausnummer', { max: 120 }), plz, city: str(b.city, 'Ort', { max: 80 }),
      email: emailOf(b.email), phone: str(b.phone, 'Telefon', { max: 40 }),
      services: JSON.stringify(services), mobile: mobile ? 1 : 0,
      mobile_radius_km: mobile ? intIn(b.mobile_radius_km, 'Mobiles Einsatzgebiet (km)', 1, 300) : null,
      workshop: workshop ? 1 : 0, workshop_address: workshop ? str(b.workshop_address, 'Adresse Halle/Werkstatt', { max: 200, required: false }) : '',
      description: noContact(str(b.description, 'Beschreibung', { max: 3000, required: false }), 'Beschreibung'),
      vat_mode: oneOf(b.vat_mode, { regel: 1, klein: 1 }, 'Umsatzsteuer'),
      self_insurance: noContact(str(b.self_insurance, 'Angaben zur Versicherung', { max: 500, required: false }), 'Angaben zur Versicherung'),
      self_trade: noContact(str(b.self_trade, 'Angaben zur gewerblichen Tätigkeit', { max: 500, required: false }), 'Angaben zur gewerblichen Tätigkeit'),
      lat: g ? g.lat : null, lng: g ? g.lng : null,
    };
    const keys = Object.keys(v);
    db.prepare(`UPDATE companies SET ${keys.map((k) => k + ' = ?').join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...keys.map((k) => v[k]), c.id);
    audit(req.user.id, 'update', 'company', c.id);
    const now = companyById(c.id);
    if (safe && !now.approved_at && !now.approval_asked && profileComplete(now)) {
      db.prepare('UPDATE companies SET approval_asked = 1 WHERE id = ?').run(c.id);
      tellAdmins('Neuer Betrieb wartet auf Freigabe', `${now.name} aus ${now.city} hat sein Profil fertig. Bitte prüfen und freischalten.`, '#/verwaltung?tab=betriebe');
    }
    return { ok: true };
  }));

  // Arbeitsort direkt beim Angebot ergänzen (Halle oder mobil), ohne das ganze Profil zu öffnen
  app.post('/api/my/company/arbeitsort', need('betrieb'), h((req) => {
    const c = requireCompany(req), place = oneOf((req.body || {}).place, { mobil: 1, betrieb: 1 }, 'Arbeitsort');
    if (!['inhaber', 'verwalter'].includes(req.user.team_role)) throw forbidden('Das dürfen nur Inhaber und Verwalter ändern.');
    if (place === 'betrieb') db.prepare("UPDATE companies SET workshop = 1, updated_at = datetime('now') WHERE id = ?").run(c.id);
    else db.prepare("UPDATE companies SET mobile = 1, mobile_radius_km = COALESCE(mobile_radius_km, 30), updated_at = datetime('now') WHERE id = ?").run(c.id);
    audit(req.user.id, 'update', 'company', c.id, 'arbeitsort ' + place);
    return { ok: true };
  }));
  app.post('/api/my/company/files', need('betrieb'), upload.array('files', 8), h((req) => {
    const c = requireCompany(req);
    const purpose = oneOf(req.body.purpose, { work_example: 1, proof: 1 }, 'Dateiart');
    // Arten im Portfolio: bild (Galerie), vorher_nachher (genau 2 Bilder: vorher, nachher), logo (1 Bild, ersetzt das alte)
    const kind = purpose === 'proof' ? '' : oneOf(req.body.kind || 'bild', { bild: 1, vorher_nachher: 1, logo: 1 }, 'Bildart');
    const files = req.files || [];
    if (!files.length) throw bad('Keine Datei ausgewählt');
    if (kind === 'vorher_nachher' && files.length !== 2) throw bad('Bitte genau zwei Bilder wählen: zuerst Vorher, dann Nachher');
    if (kind === 'logo' && files.length !== 1) throw bad('Bitte genau ein Bild als Foto oder Logo wählen');
    const countOf = (where, ...a) => db.prepare(`SELECT COUNT(*) AS n FROM files WHERE company_id = ? AND ${where}`).get(c.id, ...a).n;
    if (purpose === 'proof' && countOf("purpose = 'proof'") + files.length > 12) throw bad('Höchstens 12 Nachweise');
    if (kind === 'bild' && countOf("purpose = 'work_example' AND kind IN ('', 'bild')") + files.length > 12) throw bad('Höchstens 12 Bilder in der Galerie');
    if (kind === 'vorher_nachher' && countOf("purpose = 'work_example' AND kind = 'vorher'") >= 6) throw bad('Höchstens 6 Vorher-nachher-Vergleiche');
    const label = purpose === 'proof' ? str(req.body.label, 'Bezeichnung des Nachweises', { max: 80 }) : noContact(str(req.body.label, 'Bildunterschrift', { max: 80, required: false }), 'Bildunterschrift');
    const stored = files.map((f) => { try { return storeUpload(uploadDir, f.buffer, { allowPdf: purpose === 'proof' }); } catch (e) { throw bad(`${f.originalname}: ${e.message}`); } });
    const pair = kind === 'vorher_nachher' ? stored[0].id.slice(0, 16) : '';
    const old = kind === 'logo' ? db.prepare("SELECT id FROM files WHERE company_id = ? AND purpose = 'work_example' AND kind = 'logo'").all(c.id) : [];
    db.tx(() => {
      stored.forEach((s, i) => db.prepare('INSERT INTO files (id, owner_user_id, purpose, label, company_id, mime, size, kind, pair) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(s.id, req.user.id, purpose, label, c.id, s.mime, s.size, kind === 'vorher_nachher' ? (i === 0 ? 'vorher' : 'nachher') : kind === 'logo' ? 'logo' : '', pair));
      for (const o of old) db.prepare('DELETE FROM files WHERE id = ?').run(o.id);
    });
    for (const o of old) { const p = filePath(uploadDir, o.id); if (p) fs.rmSync(p, { force: true }); }
    return { ids: stored.map((s) => s.id) };
  }));

  // ================= Dateien: Zugriff serverseitig geprüft =================
  function canReadFile(user, f) {
    // Mitarbeiterfoto: öffentlich nur bei Freigabe fürs Profil, sonst nur für den eigenen Betrieb und Kunden, deren Auto der Mitarbeiter betreut
    if (f.kind === 'mitarbeiter') {
      const e = db.prepare('SELECT * FROM employees WHERE photo_file_id = ?').get(f.id);
      if (!e) return false;
      if (e.active && e.show_in_profile) return true;
      if (!user) return false;
      if (user.role === 'admin') return true;
      if (user.role === 'betrieb') return companyOf(user.id)?.id === e.company_id;
      return !!db.prepare('SELECT 1 FROM orders WHERE customer_id = ? AND employee_id = ?').get(user.id, e.id);
    }
    if (f.order_id) { // Fotos zum Auftrag: nur Kunde, Betrieb und Verwaltung
      if (!user) return false;
      if (user.role === 'admin') return true;
      const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(f.order_id);
      if (!o) return false;
      if (user.role === 'kunde') return o.customer_id === user.id;
      return user.role === 'betrieb' && companyOf(user.id)?.id === o.company_id && (user.team_role !== 'mitarbeiter' || (!!user.employee_id && o.employee_id === user.employee_id));
    }
    if (f.purpose === 'work_example') return true; // Arbeitsbeispiele sind Teil des öffentlichen Profils
    if (!user) return false;
    if (user.role === 'admin' || f.owner_user_id === user.id) return true;
    // Profilbild eines Kunden: nur für Betriebe, die er beauftragt hat
    if (f.kind === 'profilbild') return user.role === 'betrieb' && !!db.prepare('SELECT 1 FROM orders WHERE customer_id = ? AND company_id = ?').get(f.owner_user_id, companyOf(user.id)?.id ?? 0);
    if (f.purpose === 'request_photo' && user.role === 'betrieb') {
      const r = getRequest(f.request_id); const c = companyOf(user.id);
      if (!r || !c || r.hidden) return false;
      if (r.status === 'offen' && visibleTo(r, c.id)) return true;
      return !!db.prepare('SELECT 1 FROM offers WHERE request_id = ? AND company_id = ?').get(r.id, c.id);
    }
    return false;
  }
  app.get('/api/files/:id', (req, res, next) => {
    try {
      const f = db.prepare('SELECT * FROM files WHERE id = ?').get(String(req.params.id));
      if (!f || !canReadFile(req.user, f)) throw notFound();
      const p = filePath(uploadDir, f.id);
      if (!p || !fs.existsSync(p)) throw notFound();
      res.set({ 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=3600', 'Content-Disposition': f.mime === 'application/pdf' ? 'attachment' : 'inline', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; sandbox" });
      fs.createReadStream(p).pipe(res);
    } catch (e) { next(e); }
  });
  app.delete('/api/files/:id', need(), h((req) => {
    const f = db.prepare('SELECT * FROM files WHERE id = ?').get(String(req.params.id));
    if (!f || f.owner_user_id !== req.user.id) throw notFound();
    if (f.order_id) throw new HttpError(409, 'Fotos zum Auftrag bleiben als Beleg gespeichert');
    if (f.purpose === 'request_photo' && f.kind !== 'profilbild' && getRequest(f.request_id)?.status !== 'offen') throw new HttpError(409, 'Fotos vergebener Aufträge bleiben zur Nachvollziehbarkeit erhalten');
    if (f.purpose === 'proof' && db.prepare('SELECT 1 FROM verifications WHERE file_id = ?').get(f.id)) throw new HttpError(409, 'Dieser Nachweis wurde bereits geprüft und bleibt gespeichert');
    const gone = f.pair ? db.prepare('SELECT id FROM files WHERE company_id = ? AND pair = ?').all(f.company_id, f.pair) : [f];
    for (const g of gone) { db.prepare('UPDATE employees SET photo_file_id = NULL WHERE photo_file_id = ?').run(g.id); db.prepare('DELETE FROM files WHERE id = ?').run(g.id); const p = filePath(uploadDir, g.id); if (p) fs.rmSync(p, { force: true }); }
    return { ok: true };
  }));

  // ================= Auftritt auf MHL (Dienstleister) =================
  app.get('/api/my/auftritt', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const reviews = db.prepare('SELECT stars, strengths, comment, created_at FROM reviews WHERE company_id = ? AND hidden = 0 ORDER BY id DESC LIMIT 50').all(c.id)
      .map((r) => ({ ...r, strengths: JSON.parse(r.strengths) }));
    const ranking = rankingFor(c.provider_type);
    return {
      card: publicCompany(c), complete: profileComplete(c), reviews,
      missing: [[!c.street, 'Anschrift'], [!c.contact_person, 'Ansprechpartner'], [!c.name, 'Name'], [!c.plz || !c.city, 'PLZ und Ort'], [!c.email, 'E-Mail'], [!c.phone, 'Telefon'], [!c.mobile && !c.workshop, 'Arbeitsort'], [!JSON.parse(c.services).length, 'Leistungen']].filter(([x]) => x).map(([, l]) => l),
      ranking: { type: c.provider_type, position: ranking.find((x) => x.id === c.id)?.rank ?? null, total: ranking.length },
      area: { mobile: !!c.mobile, mobile_radius_km: c.mobile_radius_km, workshop: !!c.workshop, plz: c.plz, city: c.city },
    };
  }));
  app.put('/api/my/auftritt', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const b = req.body || {};
    const raw = Array.isArray(b.videos) ? b.videos : [];
    if (raw.length > 6) throw bad('Höchstens 6 Videos');
    const videos = raw.map((v, i) => {
      const url = str(v && v.url, `Video ${i + 1}: Link`, { max: 300 });
      let u; try { u = new URL(url); } catch { throw bad(`Video ${i + 1}: Link ist ungültig`); }
      if (u.protocol !== 'https:') throw bad(`Video ${i + 1}: Link muss mit https:// beginnen`);
      return { url: u.href, title: noContact(str(v.title, `Video ${i + 1}: Titel`, { max: 80, required: false }), `Video ${i + 1}: Titel`) };
    });
    db.prepare("UPDATE companies SET name = ?, provider_type = ?, description = ?, videos = ?, updated_at = datetime('now') WHERE id = ?").run(
      noContact(str(b.name, 'Name deines Auftritts', { max: 120 }), 'Name deines Auftritts'), oneOf(b.provider_type, C.PROVIDER_TYPES, 'Art des Anbieters'),
      noContact(str(b.description, 'Beschreibung', { max: 3000, required: false }), 'Beschreibung'), JSON.stringify(videos), c.id);
    audit(req.user.id, 'update', 'auftritt', c.id);
    return { ok: true };
  }));
  app.get('/api/ranking', h((req) => {
    const type = oneOf(String((req.query || {}).typ || 'einzelperson'), C.PROVIDER_TYPES, 'Art des Anbieters');
    return { type, ranking: rankingFor(type).slice(0, 50), prior: RANK_PRIOR };
  }));
  // ================= Partnerprogramm: Abos vermitteln, Rabatt auf eigene Abos =================
  // Ein geworbener Kunde zählt erst mit aktivem Abo UND erster bestätigter Zahlung.
  const tiers = () => { try { return JSON.parse(db.setting('partner_tiers')).filter((t) => Number.isInteger(t.min) && Number.isInteger(t.pct)).sort((a, b) => a.min - b.min); } catch { return []; } };
  const pctFor = (n) => tiers().filter((t) => n >= t.min).reduce((a, t) => Math.max(a, t.pct), 0);
  const plans = () => db.prepare('SELECT key, name, price_cents, active, tagline, features, min_term_months FROM abo_plans ORDER BY sort').all()
    .map((p) => ({ ...p, features: (() => { try { return JSON.parse(p.features); } catch { return []; } })() }));
  const publicPlan = (p) => ({ key: p.key, name: p.name, price_cents: p.price_cents, active: !!p.active, tagline: p.tagline, features: p.features, min_term_months: p.min_term_months });
  const activeSub = (uid) => db.prepare("SELECT s.*, p.name AS plan_name FROM subscriptions s JOIN abo_plans p ON p.key = s.plan_key WHERE s.user_id = ? AND s.status = 'aktiv'").get(uid) || null;
  const refStatus = (uid) => {
    const sub = activeSub(uid);
    if (sub && sub.first_paid_at) return { status: 'zaehlt', label: 'Abo aktiv und bezahlt – zählt', plan: sub.plan_name };
    if (sub) return { status: 'abo', label: 'Abo abgeschlossen, Zahlung noch offen', plan: sub.plan_name };
    if (db.prepare("SELECT 1 FROM subscriptions WHERE user_id = ? AND status = 'beendet'").get(uid)) return { status: 'beendet', label: 'Abo beendet – zählt nicht mehr', plan: null };
    return { status: 'registriert', label: 'Registriert, noch kein Abo', plan: null };
  };
  const displayName = (u) => {
    if (u.role === 'betrieb') { const c = companyOf(u.id); if (c && c.name) return c.name; }
    if (u.company_name) return u.company_name;
    const parts = String(u.name || '').trim().split(/\s+/); return parts[0] + (parts[1] ? ' ' + parts[1][0] + '.' : '');
  };
  const ensureCode = (uid) => {
    const u = db.prepare('SELECT ref_code FROM users WHERE id = ?').get(uid);
    if (u.ref_code) return u.ref_code;
    const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let i = 0; i < 20; i++) {
      const code = 'MHL' + Array.from(crypto.randomBytes(5), (x) => ABC[x % ABC.length]).join('');
      try { db.prepare('UPDATE users SET ref_code = ? WHERE id = ? AND ref_code IS NULL').run(code, uid); return db.prepare('SELECT ref_code FROM users WHERE id = ?').get(uid).ref_code; } catch { /* Kollision, neu */ }
    }
    throw new HttpError(500, 'Werbe-Code konnte nicht erzeugt werden');
  };
  // ---------- CAR CARE VALU Pflege-Abo: Anfragen über die Valu-Seite, Partner-Code ordnet zu ----------
  const VALU_ABO = { komfort: 'Komfort Abo (Innenreinigung)', innen_aussen: 'Innen + Außen Abo', unsicher: 'Weiß ich noch nicht – bitte beraten' };
  const VALU_RHYTHM = { monatlich: 'Monatlich', zweiwoechentlich: 'Alle 2 Wochen', woechentlich: 'Wöchentlich' };
  const VALU_STATUS = { neu: 'Anfrage eingegangen', aktiv: 'Abo abgeschlossen', abgelehnt: 'Kein Abschluss', beendet: 'Abo beendet' };
  const referrerByCode = (code) => (code ? db.prepare("SELECT id FROM users WHERE ref_code = ? AND role IN ('betrieb','partner') AND locked = 0").get(code) : null);
  const valuCounting = (uid) => db.prepare("SELECT COUNT(*) AS n FROM valu_leads WHERE referrer_id = ? AND status = 'aktiv' AND paid_at IS NOT NULL").get(uid).n;
  const leadLabel = (l) => (l.status === 'aktiv' ? (l.paid_at ? 'Abo aktiv und bezahlt – zählt' : 'Abo abgeschlossen, Zahlung noch offen') : VALU_STATUS[l.status]);
  const leadShort = (l) => { if (l.company) return l.company; const p = l.name.trim().split(/\s+/); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : ''); };
  app.post('/api/valu/anfrage', h((req) => {
    throttle('valu:' + req.ip);
    const b = req.body || {};
    if (!truthy(b.consent)) throw bad('Bitte stimme der Verarbeitung deiner Angaben zu');
    const phone = str(b.phone, 'Telefonnummer', { max: 40 });
    if (phone.replace(/\D/g, '').length < 6) throw bad('Telefonnummer: bitte eine gültige Nummer angeben');
    const code = typeof b.ref === 'string' ? b.ref.trim().toUpperCase().slice(0, 16) : '';
    const ref = referrerByCode(code);
    db.prepare('INSERT INTO valu_leads (ref_code, referrer_id, name, company, email, phone, plz, city, vehicles, abo_type, rhythm, message) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
      ref ? code : '', ref ? ref.id : null, str(b.name, 'Name', { max: 120 }), str(b.company, 'Firma', { max: 120, required: false }), emailOf(b.email), phone,
      plzOf(String(b.plz || '')), str(b.city, 'Ort', { max: 80 }), intIn(String(b.vehicles || '1'), 'Anzahl Fahrzeuge', 1, 500),
      oneOf(b.abo_type, VALU_ABO, 'Abo'), oneOf(b.rhythm, VALU_RHYTHM, 'Rhythmus'), str(b.message, 'Nachricht', { max: 1000, required: false }));
    audit(req.user ? req.user.id : null, 'valu_lead', 'valu_lead', null, ref ? 'Partner ' + code : 'ohne Partner');
    return { ok: true, partner: !!ref };
  }));
  app.get('/api/partner/info', h(() => ({ tiers: tiers(), plans: plans().map(publicPlan), commission_bp: Number(db.setting('commission_bp')), agency_vat_bp: Number(db.setting('agency_vat_bp')) })));
  app.get('/api/abos', h(() => ({ plans: plans().map(publicPlan), commission_enabled: commissionOn(), commission_bp: Number(db.setting('commission_bp')), agency_vat_bp: Number(db.setting('agency_vat_bp')) })));
  app.get('/api/my/abo', need('betrieb'), h((req) => {
    const sub = activeSub(req.user.id);
    const open = db.prepare("SELECT r.plan_key, r.created_at, p.name FROM abo_requests r JOIN abo_plans p ON p.key = r.plan_key WHERE r.user_id = ? AND r.status = 'offen' ORDER BY r.id DESC").get(req.user.id) || null;
    return { plans: plans().map(publicPlan), subscription: sub ? { plan_key: sub.plan_key, plan: sub.plan_name, paid: !!sub.first_paid_at, since: sub.started_at } : null, request: open };
  }));
  app.post('/api/my/abo-request', need('betrieb'), h((req) => {
    const key = oneOf(String((req.body || {}).plan_key || ''), { abo1: 1, abo2: 1, abo3: 1 }, 'Abo');
    if (!db.prepare('SELECT active FROM abo_plans WHERE key = ?').get(key).active) throw new HttpError(409, 'Dieses Abo gibt es noch nicht. Du nutzt MHL auf Provisionsbasis.');
    if (activeSub(req.user.id)?.plan_key === key) throw new HttpError(409, 'Dieses Abo hast du schon');
    db.tx(() => {
      db.prepare("UPDATE abo_requests SET status = 'erledigt' WHERE user_id = ? AND status = 'offen'").run(req.user.id);
      db.prepare('INSERT INTO abo_requests (user_id, plan_key) VALUES (?, ?)').run(req.user.id, key);
    });
    audit(req.user.id, 'abo_request', 'user', req.user.id, key);
    return { ok: true };
  }));
  app.get('/api/partner/check', h((req) => {
    const code = String((req.query || {}).code || '').trim().toUpperCase().slice(0, 16);
    const u = code ? db.prepare("SELECT id, name, role, company_name FROM users WHERE ref_code = ? AND role IN ('betrieb','partner') AND locked = 0").get(code) : null;
    return { valid: !!u, name: u ? displayName(u) : null };
  }));
  app.get('/api/my/partner', need('betrieb', 'partner'), h((req) => {
    const code = ensureCode(req.user.id);
    const list = db.prepare('SELECT r.created_at, u.id, u.name, u.role, u.company_name FROM referrals r JOIN users u ON u.id = r.referred_id WHERE r.referrer_id = ? ORDER BY r.id DESC').all(req.user.id)
      .map((u) => ({ name: displayName(u), role: u.role, created_at: u.created_at, ...refStatus(u.id) }));
    const leads = db.prepare('SELECT * FROM valu_leads WHERE referrer_id = ? ORDER BY id DESC').all(req.user.id)
      .map((l) => ({ name: leadShort(l), abo: VALU_ABO[l.abo_type], vehicles: l.vehicles, created_at: l.created_at, status: l.status === 'aktiv' && l.paid_at ? 'zaehlt' : l.status === 'aktiv' ? 'abo' : l.status === 'neu' ? 'registriert' : 'beendet', label: leadLabel(l) }));
    const counting = valuCounting(req.user.id);
    const t = tiers();
    const next = t.find((x) => x.min > counting) || null;
    const mySub = activeSub(req.user.id);
    return { code, referrals: list, valu: leads, counting, pct: pctFor(counting), tiers: t, next: next ? { ...next, missing: next.min - counting } : null,
      plans: plans().map(publicPlan), my_subscription: mySub ? { plan: mySub.plan_name, paid: !!mySub.first_paid_at } : null };
  }));

  // ================= B2B: Firmenkunden finden Betriebe (MHL Match) =================
  // Freitext → Kriterien (regelbasiert), dann Betriebe nach Passung sortiert. Nur öffentliche Betriebsdaten.
  app.get('/api/b2b/match', h((req) => {
    const text = str(String((req.query || {}).text || ''), 'Beschreibung', { min: 3, max: 1000 });
    const cityLookup = (name) => db.prepare('SELECT plz, city, lat, lng FROM postcodes WHERE lower(city) = lower(?) ORDER BY plz LIMIT 1').get(name) || null;
    const need = parseNeed(text, { cityLookup });
    const radius = need.radius || 50;
    const origin = need.plz ? geo(need.plz) : null;
    const notices = [];
    if (need.plz && !origin) notices.push(geoAvailable() ? 'Für diese Postleitzahl liegen keine Standortdaten vor. Gezeigt werden Betriebe aus derselben PLZ-Region.' : 'Entfernungen sind noch nicht verfügbar. Gezeigt werden Betriebe aus derselben PLZ-Region.');
    if (!need.plz) notices.push('Kein Ort erkannt. Nennen Sie eine Postleitzahl, z. B. „in 61169“, dann sortieren wir nach Entfernung.');
    if (!need.services.length) notices.push('Keine konkrete Leistung erkannt. Gezeigt werden alle Betriebe; nennen Sie z. B. Innenreinigung, Politur, Leasingrückläufer oder Smart Repair.');
    const wantsPaintOnly = need.services.length && need.services.every((x) => x === 'lack');
    const rows = db.prepare("SELECT c.* FROM companies c JOIN users u ON u.id = c.user_id WHERE u.locked = 0 AND c.name <> ''").all().filter((c) => profileComplete(c));
    const hits = [];
    for (const c of rows) {
      const offered = JSON.parse(c.services);
      const covered = need.services.filter((x) => offered.includes(x));
      if (need.services.length && !covered.length) continue;
      if (!wantsPaintOnly && need.location === 'mobil' && !c.mobile) continue;
      if (!wantsPaintOnly && need.location === 'betrieb' && !c.workshop) continue;
      let d = null;
      if (origin) {
        if (c.lat == null) continue;
        d = haversineKm(origin, c);
        if (d > radius) continue;
        if (need.location === 'mobil' && c.mobile_radius_km && d > c.mobile_radius_km) continue;
      } else if (need.plz && !c.plz.startsWith(need.plz.slice(0, 2))) continue;
      const r = ratingOf(c.id);
      const coverage = need.services.length ? covered.length / need.services.length : 0.6;
      const distScore = d == null ? 0.5 : Math.max(0, 1 - d / radius);
      const ratingScore = r.count ? ((RANK_PRIOR.n * RANK_PRIOR.avg + r.sum) / (RANK_PRIOR.n + r.count) - 1) / 4 : 0.5;
      const big = (need.volume || 0) >= 10 || need.period === 'woche';
      const capScore = big ? (c.provider_type === 'einzelperson' ? 0.4 : 1) : 0.7;
      const percent = Math.round(100 * (0.45 * coverage + 0.2 * distScore + 0.2 * ratingScore + 0.15 * capScore));
      const reasons = [
        covered.length ? 'Bietet ' + covered.map((x) => C.SERVICES[x]).join(', ') : null,
        d != null ? `ca. ${Math.round(d)} km entfernt` : null,
        need.location === 'mobil' && c.mobile ? 'Kommt zu Ihnen' : null,
        need.location === 'betrieb' && c.workshop ? 'Eigene Halle' : null,
        r.count ? `${String(r.avg).replace('.', ',')} ★ aus ${r.count} Bewertung${r.count === 1 ? '' : 'en'}` : null,
        big && c.provider_type !== 'einzelperson' ? `${C.PROVIDER_TYPES[c.provider_type]}: für größere Mengen geeignet` : null,
      ].filter(Boolean);
      const missing = need.services.filter((x) => !offered.includes(x)).map((x) => C.SERVICES[x]);
      hits.push({ ...publicCompany(c), distance_km: d == null ? null : Math.round(d * 10) / 10, match: { percent, reasons, missing } });
    }
    hits.sort((a, b) => b.match.percent - a.match.percent || (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9));
    return { need: { ...need, radius }, companies: hits.slice(0, 20), total: hits.length, notices };
  }));
  app.get('/api/companies/:id/reviews', h((req) => {
    const c = db.prepare('SELECT c.id FROM companies c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND u.locked = 0').get(Number(req.params.id));
    if (!c) throw notFound();
    return { reviews: db.prepare('SELECT stars, strengths, comment, created_at FROM reviews WHERE company_id = ? AND hidden = 0 ORDER BY id DESC LIMIT 50').all(c.id).map((r) => ({ ...r, strengths: JSON.parse(r.strengths) })) };
  }));
  // Kunde bewertet die ausgeführte Arbeit – erst wenn Durchführung und Zahlung von beiden Seiten bestätigt sind, je Auftrag einmal
  app.post('/api/orders/:id/review', need('kunde'), h((req) => {
    const { o } = loadOrder(req);
    if (!['bestaetigt', 'abgeschlossen'].includes(o.status)) throw new HttpError(409, 'Bewerten kannst du, sobald Durchführung und Bezahlung bestätigt sind');
    if (db.prepare('SELECT 1 FROM reviews WHERE order_id = ?').get(o.id)) throw new HttpError(409, 'Du hast diesen Auftrag bereits bewertet');
    const b = req.body || {};
    const stars = intIn(b.stars, 'Sterne', 1, 5);
    const strengths = Array.isArray(b.strengths) ? [...new Set(b.strengths)] : [];
    strengths.forEach((x) => oneOf(x, C.STRENGTHS, 'Stärke'));
    const empStars = o.employee_id && b.employee_stars !== undefined && b.employee_stars !== null && b.employee_stars !== '' ? intIn(b.employee_stars, 'Sterne für den Mitarbeiter', 1, 5) : null;
    db.prepare('INSERT INTO reviews (order_id, company_id, customer_id, stars, strengths, comment, employee_id, employee_stars) VALUES (?,?,?,?,?,?,?,?)').run(o.id, o.company_id, req.user.id, stars, JSON.stringify(strengths), noContact(str(b.comment, 'Kommentar', { max: 1000, required: false }), 'Kommentar'), o.employee_id || null, empStars);
    audit(req.user.id, 'review', 'order', o.id, String(stars));
    notify(companyUserId(o.company_id), 'bewertung', 'Neue Bewertung', `Du hast ${stars} von 5 Sternen für „${orderLabel(o)}“ bekommen.`, '#/auftritt?seite=bewertungen');
    return { ok: true };
  }));

  // ================= Angebote =================
  // Provision nur, wenn in der Verwaltung eingeschaltet – sonst 0 % (Abo-Modell)
  const currentRates = (c) => ({ commissionBp: commissionOn() && !(c && hasAbo(c)) ? Number(db.setting('commission_bp')) : 0, agencyVatBp: Number(db.setting('agency_vat_bp')) });
  const vatBpOf = (c) => (c.vat_mode === 'klein' ? 0 : 1900);

  app.post('/api/offers/preview', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const fixed = parseEuroToCentsSafe((req.body || {}).price);
    if (fixed <= 0) throw bad('Preis muss größer als 0 sein');
    const { commissionBp, agencyVatBp } = currentRates(c);
    return { calc: calcOffer(fixed, vatBpOf(c), commissionBp, agencyVatBp), vat_mode: c.vat_mode };
  }));

  app.post('/api/requests/:id/offers', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    if (!profileComplete(c)) throw bad('Bitte vervollständige zuerst dein Unternehmensprofil');
    if (blockedWhy(c)) throw new HttpError(409, blockedWhy(c));
    if (safe && !hasAbo(c) && !pay.companyReady(c)) throw new HttpError(409, 'Verbinde zuerst dein Stripe-Konto unter Mehr → Zahlungen. Der Kunde zahlt online, das Geld kommt direkt zu dir.');
    const r = getRequest(req.params.id);
    if (!r || r.hidden || r.status !== 'offen' || !visibleTo(r, c.id)) throw new HttpError(409, 'Für diese Anfrage können keine Angebote mehr abgegeben werden');
    const b = req.body || {};
    const location = oneOf(b.location, { mobil: 1, betrieb: 1 }, 'Ausführungsort');
    if (r.location_pref !== 'beides' && r.location_pref !== location) throw bad(`Der Kunde wünscht: ${C.LOCATIONS[r.location_pref]}`);
    if (location === 'mobil' && !c.mobile) throw bad('Laut Profil bietest du keine mobilen Einsätze an');
    if (location === 'betrieb' && !c.workshop) throw bad('Laut Profil hast du keine Halle/Werkstatt');
    if (r.service === 'lack' && location === 'mobil' && !truthy(b.feasibility_confirmed)) {
      throw bad('Bitte bestätige, dass du die mobile Reparatur anhand der Angaben für machbar hältst – oder biete die Reparatur im Betrieb an');
    }
    const fixed = parseEuroToCentsSafe(b.price); // Festpreis des Betriebs
    if (fixed <= 0 || fixed > 10000000) throw bad('Preis bitte zwischen 0,01 € und 100.000 € angeben');
    const { commissionBp, agencyVatBp } = currentRates(c);
    const k = calcOffer(fixed, vatBpOf(c), commissionBp, agencyVatBp);
    const o = {
      scope: noContact(str(b.scope, 'Leistungsumfang', { min: 10, max: 3000 }), 'Leistungsumfang'),
      appointment: noContact(str(b.appointment, 'Termin oder Zeitfenster', { max: 200 }), 'Termin oder Zeitfenster'),
      duration: noContact(str(b.duration, 'Geschätzte Dauer', { max: 100 }), 'Geschätzte Dauer'),
      travel_included: truthy(b.travel_included) ? 1 : 0,
      travel_note: noContact(str(b.travel_note, 'Anfahrt', { max: 200, required: false }), 'Anfahrt'),
      extras: noContact(str(b.extras, 'Zusatzleistungen', { max: 1000, required: false }), 'Zusatzleistungen'),
    };
    if (location === 'mobil' && !o.travel_included && !o.travel_note) throw bad('Bitte angeben, ob Anfahrtskosten im Festpreis enthalten sind');
    if (db.prepare("SELECT 1 FROM offers WHERE request_id = ? AND company_id = ? AND status = 'offen'").get(r.id, c.id)) throw new HttpError(409, 'Du hast bereits ein offenes Angebot. Ziehe es zurück, um ein neues abzugeben.');
    const res = db.prepare(`INSERT INTO offers (request_id, company_id, scope, location, appointment, duration, travel_included, travel_note, extras, gross_cents, fixed_cents, provider_vat_bp, net_cents, commission_bp, commission_cents, agency_vat_bp, commission_vat_cents)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(r.id, c.id, o.scope, location, o.appointment, o.duration, o.travel_included, o.travel_note, o.extras, k.grossCents, k.fixedCents, k.providerVatBp, k.netCents, k.commissionBp, k.commissionCents, k.agencyVatBp, k.commissionVatCents);
    audit(req.user.id, 'create', 'offer', Number(res.lastInsertRowid), formatCents(k.grossCents));
    notify(r.customer_id, 'neues_angebot', 'Neues Angebot erhalten', `${c.name} bietet „${reqTitle(r)}“ für ${formatCents(k.grossCents)} Gesamtpreis an.`, '#/anfrage/' + r.id);
    return { id: Number(res.lastInsertRowid), calc: k };
  }));

  app.post('/api/offers/:id/withdraw', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const o = db.prepare('SELECT * FROM offers WHERE id = ? AND company_id = ?').get(Number(req.params.id), c.id);
    if (!o) throw notFound();
    if (o.status !== 'offen') throw new HttpError(409, 'Nur offene Angebote können zurückgezogen werden');
    db.prepare("UPDATE offers SET status = 'zurueckgezogen' WHERE id = ?").run(o.id);
    const rq = getRequest(o.request_id);
    if (rq) notify(rq.customer_id, 'angebot_zurueckgezogen', 'Angebot zurückgezogen', `${c.name} hat das Angebot für „${reqTitle(rq)}“ zurückgezogen.`, '#/anfrage/' + rq.id);
    return { ok: true };
  }));

  app.get('/api/my/offers', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const rows = db.prepare('SELECT o.*, r.service, r.services, r.vehicle_make, r.vehicle_model, r.city, r.plz, r.updated_at AS r_updated FROM offers o JOIN requests r ON r.id = o.request_id WHERE o.company_id = ? ORDER BY o.id DESC').all(c.id);
    return { offers: rows.map((o) => ({ ...customerOffer(o, { updated_at: o.r_updated }, true), service: o.service, services: servicesOf(o), vehicle: `${o.vehicle_make} ${o.vehicle_model}`, area_approx: o.plz.slice(0, 3) + 'xx', city: o.city, order_id: db.prepare('SELECT id FROM orders WHERE offer_id = ?').get(o.id)?.id ?? null })) };
  }));

  // Prüft, ob der Kunde dieses Angebot jetzt beauftragen kann. Ändert nichts.
  function checkAccept(offerId, customerId, b) {
    if (!truthy(b.accept_terms) || !truthy(b.acknowledge_intermediary)) throw bad('Bitte bestätige die Hinweise zur Beauftragung');
    const { o, r } = openOffer(offerId, customerId);
    const c = companyById(o.company_id);
    if (blockedWhy(c) || db.prepare('SELECT locked FROM users WHERE id = ?').get(c.user_id).locked) throw new HttpError(409, 'Dieser Betrieb nimmt gerade keine Aufträge an. Bitte wähl ein anderes Angebot.');
    // Angebote von vor einem Abo-Wechsel gelten nicht mehr, sonst wäre die Vermittlung falsch berechnet
    if (safe && commissionOn() && hasAbo(c) !== (o.commission_bp === 0)) throw new HttpError(409, 'Dieses Angebot ist veraltet. Bitte den Betrieb um ein neues Angebot oder wähl ein anderes.');
    const data = { address_private: r.address_private || str(b.address_private, 'Straße und Hausnummer', { min: 4, max: 200 }), wish_employee_id: null };
    if (b.wish_employee_id !== undefined && b.wish_employee_id !== null && b.wish_employee_id !== '') {
      const w = db.prepare('SELECT id FROM employees WHERE id = ? AND company_id = ? AND active = 1 AND show_in_profile = 1').get(Number(b.wish_employee_id), o.company_id);
      if (!w) throw bad('Dieser Mitarbeiter ist nicht verfügbar');
      data.wish_employee_id = w.id;
    }
    return { o, r, data };
  }
  function openOffer(offerId, customerId) {
    const o = db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId);
    if (!o) throw notFound();
    const r = getRequest(o.request_id);
    if (!r || r.customer_id !== customerId) throw notFound();
    if (r.status !== 'offen' || orderOfRequest(r.id)) throw new HttpError(409, 'Für diese Anfrage wurde bereits ein Auftrag vergeben');
    if (o.status !== 'offen') throw new HttpError(409, 'Dieses Angebot ist nicht mehr gültig');
    return { o, r };
  }
  // Legt den Auftrag an und gibt die Kontaktdaten frei. Nur in einer Transaktion aufrufen, im sicheren Ablauf erst nach der Anzahlung.
  function acceptOffer(offerId, customerId, d) {
    const { o, r } = openOffer(offerId, customerId);
    // Die genaue Anschrift braucht erst der beauftragte Betrieb
    if (!r.address_private) db.prepare('UPDATE requests SET address_private = ? WHERE id = ?').run(d.address_private, r.id);
    const res = db.prepare(`INSERT INTO orders (request_id, offer_id, company_id, customer_id, gross_cents, fixed_cents, net_cents, provider_vat_bp, commission_bp, agency_vat_bp, status, terms_accepted_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'vergeben',datetime('now'))`).run(r.id, o.id, o.company_id, r.customer_id, o.gross_cents, o.fixed_cents, o.net_cents, o.provider_vat_bp, o.commission_bp, o.agency_vat_bp);
    const orderId = Number(res.lastInsertRowid);
    let wish = null;
    // Wunsch-Mitarbeiter: wird direkt zugeteilt, der Betrieb kann umteilen
    if (d.wish_employee_id) {
      wish = db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ? AND active = 1 AND show_in_profile = 1').get(d.wish_employee_id, o.company_id);
      if (wish) {
        db.prepare('UPDATE orders SET wish_employee_id = ?, employee_id = ? WHERE id = ?').run(wish.id, wish.id, orderId);
        sysMsg(orderId, `Der Kunde wünscht sich ${firstName(wish.name)} für diesen Auftrag.`);
      }
    }
    db.prepare("UPDATE offers SET status = 'angenommen' WHERE id = ?").run(o.id);
    const losers = db.prepare("SELECT company_id FROM offers WHERE request_id = ? AND id <> ? AND status = 'offen'").all(r.id, o.id);
    db.prepare("UPDATE offers SET status = 'abgelehnt' WHERE request_id = ? AND id <> ? AND status = 'offen'").run(r.id, o.id);
    notify(companyUserId(o.company_id), 'angebot_angenommen', 'Dein Angebot wurde angenommen! 🎉', `Der Kunde hat dich für „${reqTitle(r)}“ (dein Festpreis: ${formatCents(fixedOf(o))}) beauftragt. Die Kontaktdaten sind jetzt freigegeben. Trag den Termin ein.${wish ? ` Wunsch-Mitarbeiter: ${wish.name}.` : ''}`, '#/auftrag/' + orderId);
    for (const l of losers) notify(companyUserId(l.company_id), 'angebot_abgelehnt', 'Anderer Betrieb gewählt', `Für „${reqTitle(r)}“ hat sich der Kunde für ein anderes Angebot entschieden.`, '#/meine-angebote');
    db.prepare("UPDATE requests SET status = 'vergeben' WHERE id = ?").run(r.id);
    // voraussichtliche Provision – wird erst nach beidseitiger Bestätigung abrechenbar (nur wenn Provision gilt)
    if (o.commission_bp > 0) db.prepare("INSERT INTO commissions (order_id, company_id, net_cents, rate_bp, amount_cents, vat_bp, vat_cents, status) VALUES (?,?,?,?,?,?,?,'voraussichtlich')")
      .run(orderId, o.company_id, o.fixed_cents ?? o.net_cents, o.commission_bp, o.commission_cents, o.agency_vat_bp, o.commission_vat_cents);
    return orderId;
  }

  // Bestätigung mit allen Vertragsdaten, geht auch per E-Mail an den Kunden
  function orderMail(id) {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id), f = db.prepare('SELECT * FROM offers WHERE id = ?').get(o.offer_id), c = companyById(o.company_id), r = getRequest(o.request_id);
    notify(o.customer_id, 'auftrag_bestaetigt', `Auftrag #${o.id} ist bestätigt`, [
      `Du hast ${c.name} beauftragt: ${orderLabel(o)}.`, '',
      `Gesamtpreis: ${formatCents(o.gross_cents)}`, `Festpreis des Betriebs: ${formatCents(fixedOf(o))}`, ...(o.gross_cents > fixedOf(o) ? [`Vermittlung MHL: ${formatCents(o.gross_cents - fixedOf(o))}`] : []),
      ...(o.deposit_cents ? [`Angezahlt: ${formatCents(o.deposit_cents)}`, `Rest nach der Arbeit: ${formatCents(o.gross_cents - o.deposit_cents)}`] : []), '',
      `Leistung: ${f.scope}`, `Ort: ${f.location === 'mobil' ? 'mobil bei dir' : 'beim Betrieb'}`, `Termin: ${f.appointment}`, `Dauer: ${f.duration}`, ...(f.location === 'mobil' ? [`Anfahrt: ${f.travel_included ? 'im Preis enthalten' : f.travel_note}`] : []), `Fahrzeug: ${r.vehicle_make} ${r.vehicle_model}`, '',
      'Dein Vertragspartner für die Arbeit:', c.name, c.contact_person, c.street, `${c.plz} ${c.city}`, `Telefon ${c.phone}`, c.email, '',
      'Widerrufen kannst du in deinem Auftrag oder unten auf jeder Seite über „Vertrag widerrufen“.'].join('\n'), '#/auftrag/' + o.id);
  }
  // Letztes Bestellfenster: vollständige Angaben zum Betrieb. Nur für den Kunden mit einem offenen Angebot, nicht in Suche oder Angebotsliste.
  app.get('/api/offers/:id/anbieter', need('kunde'), h((req) => {
    const { o } = openOffer(Number(req.params.id), req.user.id), c = companyById(o.company_id);
    audit(req.user.id, 'anbieter_angaben', 'offer', o.id);
    return { name: c.name, contact_person: c.contact_person, street: c.street, plz: c.plz, city: c.city, phone: c.phone, email: c.email };
  }));

  // Vertrag widerrufen: ohne Anmeldung möglich, Eingangsbestätigung sofort per E-Mail
  const PARTS = { beide: 'Fahrzeugarbeiten und Vermittlung', arbeit: 'nur Fahrzeugarbeiten', vermittlung: 'nur Vermittlung' };
  app.post('/api/widerruf', h((req) => {
    throttle('widerruf:' + req.ip);
    const b = req.body || {};
    const name = str(b.name, 'Name', { min: 2, max: 120 }), email = emailOf(b.email), part = oneOf(b.part || 'beide', PARTS, 'Vertragsteil');
    const ref = str(b.order_ref, 'Auftragsnummer', { max: 60 });
    const nr = Number((ref.match(/\d+/) || [])[0]);
    const found = nr ? db.prepare('SELECT o.*, u.email AS customer_email FROM orders o JOIN users u ON u.id = o.customer_id WHERE o.id = ?').get(nr) : null;
    // Zuordnen nur, wenn der Kunde angemeldet ist oder die E-Mail zum Auftrag passt. Sonst prüft die Verwaltung.
    const o = found && ((req.user && req.user.id === found.customer_id) || found.customer_email.toLowerCase() === email.toLowerCase()) ? found : null;
    const now = new Date(), when = now.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'long', timeStyle: 'medium' }) + ' Uhr';
    const id = Number(db.tx(() => {
      const x = db.prepare('INSERT INTO withdrawals (order_id, order_ref, name, email, part, received_at) VALUES (?,?,?,?,?,?)').run(o ? o.id : null, ref, name, email, part, now.toISOString()).lastInsertRowid;
      if (o) {
        if (['vergeben', 'in_bearbeitung', 'fertig_gemeldet'].includes(o.status)) setOrderStatus(o, 'klaerung', { dispute_reason: `Kunde hat am ${when} widerrufen (${PARTS[part]})` }); // hält auch die Abbuchung an
        sysMsg(o.id, `Der Kunde hat am ${when} den Widerruf erklärt (${PARTS[part]}).`);
      }
      return x;
    }));
    if (o) pay.closeCheckout(o.id);
    const text = `Name: ${name}\nAuftrag: ${ref}\nWiderrufen: ${PARTS[part]}\nE-Mail: ${email}\nEingegangen am: ${when}`;
    sendMail(email, 'Dein Widerruf ist eingegangen – MHL Agentur', `Hallo ${name},\n\nwir haben deinen Widerruf erhalten.\n\n${text}\n\nMHL prüft den Vorgang und meldet sich bei dir.\n\nViele Grüße\nMHL Agentur`);
    tellAdmins('Widerruf eingegangen', `${text}\n${o ? 'Der Auftrag ist angehalten. Bitte zeitnah entscheiden, eine Rückzahlung muss in der Regel innerhalb von 14 Tagen raus.' : 'Der Widerruf passt zu keinem Auftrag mit dieser E-Mail. Bitte selbst zuordnen.'}`, '#/verwaltung?tab=auftraege');
    if (o) notify(companyUserId(o.company_id), 'widerruf', 'Kunde hat widerrufen', `Zu „${orderLabel(o)}“ ist ein Widerruf eingegangen (${PARTS[part]}). Bitte fang nicht mit der Arbeit an oder unterbrich sie. MHL meldet sich.`, '#/auftrag/' + o.id);
    audit(req.user ? req.user.id : null, 'widerruf', 'order', o ? o.id : null, `#${id} ${part}`);
    return { id, received: when, mail: !!mailer };
  }));

  // Kunde nimmt Angebot ohne Anzahlung an (Abo-Betriebe). Alle anderen gehen über /anzahlung in zahlung.js.
  app.post('/api/offers/:id/accept', need('kunde'), h((req) => {
    const { o, data } = checkAccept(Number(req.params.id), req.user.id, req.body || {});
    if (pay.needsDeposit(companyById(o.company_id))) throw new HttpError(409, 'Dieser Auftrag startet mit einer Anzahlung. Bitte lade die Seite neu.');
    const id = db.tx(() => acceptOffer(o.id, req.user.id, data));
    orderMail(id);
    audit(req.user.id, 'accept', 'order', id);
    return { order_id: id };
  }));

  // ================= Auftragsabwicklung =================
  const setOrderStatus = (o, status, extra = {}) => {
    const keys = Object.keys(extra);
    db.prepare(`UPDATE orders SET status = ?, ${keys.map((k) => k + ' = ?').join(', ')}${keys.length ? ',' : ''} updated_at = datetime('now') WHERE id = ?`).run(status, ...keys.map((k) => extra[k]), o.id);
    db.prepare('UPDATE requests SET status = ? WHERE id = ?').run(status, o.request_id);
  };
  const commissionOf = (orderId) => db.prepare('SELECT * FROM commissions WHERE order_id = ?').get(orderId);
  const setCommission = (orderId, status, note) => {
    const k = commissionOf(orderId);
    if (!k) return;
    if (['rechnung_erstellt', 'bezahlt'].includes(k.status) && status !== 'klaerung') return; // bereits abgerechnet → nur Klärung
    db.prepare(`UPDATE commissions SET status = ?, note = CASE WHEN ? = '' THEN note ELSE ? END, updated_at = datetime('now') WHERE id = ?`).run(status, note || '', note || '', k.id);
  };

  function loadOrder(req) {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id));
    if (!o) throw notFound();
    const u = req.user;
    let role = null;
    if (u.role === 'admin') role = 'admin';
    else if (u.role === 'kunde' && o.customer_id === u.id) role = 'kunde';
    else if (u.role === 'betrieb' && companyOf(u.id)?.id === o.company_id && (u.team_role !== 'mitarbeiter' || (u.employee_id && o.employee_id === u.employee_id))) role = 'betrieb';
    if (!role) throw notFound();
    return { o, role };
  }

  // Letzte Reinigung am Fahrzeug des Kunden vermerken (nur Pflege-/Reinigungsleistungen, nicht reine Lackreparatur)
  function markCleaned(o) {
    const r = getRequest(o.request_id);
    if (!r.vehicle_id || servicesOf(r).every((s) => s === 'lack')) return;
    const today = new Date().toISOString().slice(0, 10);
    const planned = o.scheduled_start ? o.scheduled_start.slice(0, 10) : today;
    const day = planned < today ? planned : today; // nie ein Datum in der Zukunft
    db.prepare("UPDATE vehicles SET last_cleaning_on = ?, last_cleaning_source = 'plattform' WHERE id = ? AND user_id = ? AND (last_cleaning_on IS NULL OR last_cleaning_on <= ?)").run(day, r.vehicle_id, o.customer_id, day);
  }

  // Nach beidseitiger Bestätigung prüfen, ob die Provision abrechenbar wird
  function evaluateConfirmations(orderId) {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (o.status !== 'fertig_gemeldet' || o.provider_paid_cents == null || o.customer_paid_cents == null) return;
    if (o.provider_paid_cents !== o.customer_paid_cents) {
      setOrderStatus(o, 'klaerung', { dispute_reason: `Abweichende Zahlungsangaben: Betrieb ${formatCents(o.provider_paid_cents)}, Kunde ${formatCents(o.customer_paid_cents)}` });
      setCommission(o.id, 'klaerung', 'Zahlungsangaben weichen ab');
    } else if (o.provider_paid_cents !== o.gross_cents - o.refund_cents) {
      setOrderStatus(o, 'klaerung', { dispute_reason: `Bezahlter Betrag ${formatCents(o.provider_paid_cents)} weicht vom vereinbarten Preis ${formatCents(o.gross_cents)} ab` });
      setCommission(o.id, 'klaerung', 'Bezahlter Betrag weicht vom Angebotspreis ab');
    } else {
      setOrderStatus(o, 'bestaetigt');
      setCommission(o.id, 'abrechenbar', '');
      markCleaned(o);
    }
  }

  pay = mountPayments(app, payments, { orderMail, canMail: !!mailer, safe, hasAbo, checkAccept, acceptOffer, reqTitle, db, need, HttpError, loadOrder, companyById, requireCompany, commissionOf, setOrderStatus, setCommission, markCleaned, notify, audit, sysMsg: (...a) => sysMsg(...a), orderLabel, companyUserId, formatCents, truthy });

  app.get('/api/orders/:id', need(), h((req) => {
    const { o, role } = loadOrder(req);
    const r = getRequest(o.request_id);
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(o.offer_id);
    const c = companyById(o.company_id);
    const cust = db.prepare('SELECT name, email, phone, photo_file_id FROM users WHERE id = ?').get(o.customer_id);
    const out = {
      order: { ...o, stripe_session_id: undefined, stripe_payment_intent: undefined, deposit_intent: undefined, photos: orderPhotos(o.id) }, online_pay: pay.forOrder(o), role, request: { ...publicRequest(r, null, true), plz: r.plz },
      offer: customerOffer(offer, null, role !== 'kunde'),
      // Kontaktdaten nur für die Beteiligten dieses Auftrags (zweckgebunden)
      company_contact: { id: c.id, name: c.name, contact_person: c.contact_person, street: c.street, plz: c.plz, city: c.city, email: c.email, phone: c.phone, workshop_address: c.workshop_address, vat_mode: c.vat_mode },
      customer_contact: role === 'kunde' ? null : { name: cust.name, photo: cust.photo_file_id || null, email: cust.email, phone: cust.phone, address: r.address_private, plz: r.plz, city: r.city },
    };
    if (role !== 'kunde') out.commission = commissionOf(o.id);
    const emp = o.employee_id ? db.prepare('SELECT id, name, role_title, color, photo_file_id FROM employees WHERE id = ?').get(o.employee_id) : null;
    // Kunden sehen nur den Vornamen des Mitarbeiters (dazu Rolle, Farbe und Foto)
    out.employee = emp ? (role === 'kunde' ? { name: firstName(emp.name), role_title: emp.role_title, color: empColor(emp), photo: emp.photo_file_id || null }
      : { id: emp.id, name: emp.name, role_title: emp.role_title, color: empColor(emp), photo: emp.photo_file_id || null }) : null;
    const wishE = o.wish_employee_id ? db.prepare('SELECT id, name FROM employees WHERE id = ?').get(o.wish_employee_id) : null;
    if (role === 'betrieb') {
      const nm = (id) => (id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || '' : '');
      const cc = companyById(o.company_id);
      out.abnahme = { requested_at: o.review_requested_at, note: o.review_note, by: nm(o.review_by), rework_note: o.rework_note, approved_by: nm(o.approved_by), approved_at: o.approved_at,
        can_approve: APPROVERS.includes(req.user.team_role), team_role: req.user.team_role };
      out.office = { export: !!cc.office_export, email: cc.office_email, can_edit: ['inhaber', 'verwalter'].includes(req.user.team_role) };
    }
    out.wish_employee = wishE ? { id: wishE.id, name: role === 'kunde' ? firstName(wishE.name) : wishE.name } : null;
    if (role === 'betrieb') out.employees = db.prepare('SELECT id, name, role_title FROM employees WHERE company_id = ? AND active = 1 ORDER BY name COLLATE NOCASE').all(o.company_id);
    const rv = db.prepare('SELECT stars, strengths, comment, created_at, employee_stars FROM reviews WHERE order_id = ?').get(o.id);
    out.review = rv ? { ...rv, strengths: JSON.parse(rv.strengths) } : null;
    out.can_review = role === 'kunde' && !rv && ['bestaetigt', 'abgeschlossen'].includes(o.status);
    return out;
  }));

  app.get('/api/my/orders', need('kunde', 'betrieb'), h((req) => {
    const rows = req.user.role === 'kunde'
      ? db.prepare('SELECT o.*, r.service, r.services, r.vehicle_make, r.vehicle_model, c.name AS company_name FROM orders o JOIN requests r ON r.id = o.request_id JOIN companies c ON c.id = o.company_id WHERE o.customer_id = ? ORDER BY o.id DESC').all(req.user.id)
      : db.prepare('SELECT o.*, r.service, r.services, r.vehicle_make, r.vehicle_model, c.name AS company_name, e.name AS employee_name FROM orders o JOIN requests r ON r.id = o.request_id JOIN companies c ON c.id = o.company_id LEFT JOIN employees e ON e.id = o.employee_id WHERE o.company_id = ? ORDER BY o.id DESC').all(requireCompany(req).id).filter((o) => req.user.team_role !== 'mitarbeiter' || (req.user.employee_id && o.employee_id === req.user.employee_id));
    return { orders: rows.map((o) => ({ id: o.id, status: o.status, employee_name: req.user.role === 'betrieb' ? o.employee_name || null : undefined, service: o.service, services: servicesOf(o), vehicle: `${o.vehicle_make} ${o.vehicle_model}`, company_name: o.company_name, gross_cents: req.user.role === 'betrieb' ? fixedOf(o) : o.gross_cents, created_at: o.created_at, provider_paid_cents: o.provider_paid_cents, secured: !!o.deposit_paid_at, commission: req.user.role === 'betrieb' ? commissionOf(o.id) : undefined })) };
  }));

  const noCash = () => new HttpError(409, 'Dieser Auftrag wird nur online bezahlt. Barzahlung und Überweisung am Portal vorbei sind nicht möglich.');
  const reacted = (o) => db.prepare("UPDATE orders SET provider_reacted_at = COALESCE(provider_reacted_at, datetime('now')) WHERE id = ?").run(o.id);
  const orderPhotos = (id) => db.prepare("SELECT id, kind FROM files WHERE order_id = ? ORDER BY created_at, rowid").all(id).map((f) => ({ id: f.id, kind: f.kind.replace('auftrag_', '') }));
  // Absagen nach der Freigabe und bestätigtes Nichterscheinen zählen 90 Tage. Ab 2 prüft die Verwaltung den Betrieb, gesperrt wird nie automatisch.
  const strikesOf = (c) => db.prepare(`SELECT COUNT(*) AS n FROM orders o LEFT JOIN users u ON u.id = o.cancelled_by WHERE o.company_id = ? AND o.deposit_paid_at IS NOT NULL AND o.status = 'storniert' AND (o.noshow = 2 OR u.role = 'betrieb')
    AND datetime(o.cancelled_at) >= datetime('now','-90 days') AND datetime(o.cancelled_at) > datetime(?)`).get(c.id, c.strikes_since || '2000-01-01').n;
  const strikeCheck = (companyId) => {
    const c = companyById(companyId), n = strikesOf(c);
    if (n < 2 || c.paused_reason) return;
    tellAdmins('Betrieb prüfen', `${c.name}: ${n} Absagen oder Nichterscheinen in 90 Tagen. Bitte schau dir die Fälle an und hör den Betrieb an, bevor du ihn pausierst.`, '#/verwaltung?tab=betriebe');
    notify(c.user_id, 'pause', 'Mehrere Absagen in kurzer Zeit', `In den letzten 90 Tagen gab es ${n} Absagen oder versäumte Termine bei bezahlten Aufträgen. MHL prüft das. Bitte schreib an die MHL Agentur, wenn es gute Gründe gab. Bis dahin bleibt dein Betrieb aktiv.`, '#/heute');
  };

  // Fotos zum Auftrag (vorher und nachher): Beleg für beide Seiten, danach nicht mehr änderbar
  app.post('/api/orders/:id/photos', need('betrieb'), upload.array('photos', 8), h((req) => {
    const { o } = loadOrder(req);
    if (!['vergeben', 'in_bearbeitung', 'klaerung'].includes(o.status)) throw new HttpError(409, 'Fotos gehen nur, solange der Auftrag läuft');
    const kind = oneOf(String((req.body || {}).kind || ''), { vorher: 1, nachher: 1 }, 'Vorher oder nachher');
    const files = req.files || [];
    if (!files.length) throw bad('Bitte ein Foto auswählen');
    if (orderPhotos(o.id).filter((f) => f.kind === kind).length + files.length > 10) throw bad('Höchstens 10 Fotos pro Seite');
    const stored = files.map((f) => { try { return storeUpload(uploadDir, f.buffer); } catch (e) { throw bad(`${f.originalname}: ${e.message}`); } });
    db.tx(() => { for (const s of stored) db.prepare("INSERT INTO files (id, owner_user_id, purpose, label, order_id, mime, size, kind) VALUES (?,?,'proof','',?,?,?,?)").run(s.id, req.user.id, o.id, s.mime, s.size, 'auftrag_' + kind); });
    audit(req.user.id, 'foto_' + kind, 'order', o.id, String(files.length));
    return { photos: orderPhotos(o.id) };
  }));

  // Kunde: Betrieb ist nicht erschienen. Die Verwaltung entscheidet, sonst ließe sich so die Vermittlung umgehen.
  app.post('/api/orders/:id/nicht-erschienen', need('kunde'), h((req) => {
    const { o } = loadOrder(req);
    if (!o.deposit_paid_at || !['vergeben', 'in_bearbeitung'].includes(o.status)) throw new HttpError(409, 'Das geht in diesem Status nicht');
    const reason = str((req.body || {}).reason, 'Was ist passiert?', { min: 10, max: 1000 });
    db.tx(() => { setOrderStatus(o, 'klaerung', { dispute_reason: `Kunde: Betrieb ist nicht erschienen. ${reason}`, noshow: 1 }); });
    audit(req.user.id, 'nicht_erschienen', 'order', o.id, reason);
    tellAdmins('Betrieb nicht erschienen?', `Auftrag #${o.id} bei ${companyName(o.company_id)}: ${reason}`, '#/verwaltung?tab=auftraege');
    notify(companyUserId(o.company_id), 'klaerung', 'Kunde meldet: nicht erschienen', `Zu „${orderLabel(o)}“ meldet der Kunde, dass du nicht da warst. Bitte antworte im Auftrag mit einer Nachricht. MHL entscheidet dann.`, '#/auftrag/' + o.id);
    return { ok: true };
  }));

  app.post('/api/orders/:id/start', need('betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (o.status !== 'vergeben') throw new HttpError(409, 'Auftrag kann in diesem Status nicht begonnen werden');
    reacted(o);
    setOrderStatus(o, 'in_bearbeitung', { started_at: new Date().toISOString() });
    sysMsg(o.id, 'Der Betrieb hat mit der Arbeit begonnen.');
    notify(o.customer_id, 'auftrag_begonnen', 'Arbeit hat begonnen', `${companyName(o.company_id)} hat mit „${orderLabel(o)}“ begonnen.`, '#/auftrag/' + o.id);
    return { ok: true };
  }));

  app.post('/api/orders/:id/report-done', need('betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (!['vergeben', 'in_bearbeitung'].includes(o.status)) throw new HttpError(409, 'Fertigstellung kann in diesem Status nicht gemeldet werden');
    if (o.deposit_paid_at && truthy((req.body || {}).payment_received)) throw noCash();
    if (o.deposit_paid_at && !orderPhotos(o.id).some((f) => f.kind === 'nachher')) throw bad('Bitte lade zuerst mindestens ein Nachher-Foto hoch. Es ist dein Beleg, falls es Streit gibt.');
    db.tx(() => {
      setOrderStatus(o, 'fertig_gemeldet', { done_reported_at: new Date().toISOString() });
      // Abnahme festhalten (wer die Fertigstellung meldet, hat das Auto abgenommen)
      db.prepare("UPDATE orders SET approved_by = ?, approved_at = datetime('now'), review_requested_at = NULL WHERE id = ?").run(req.user.id, o.id);
      sysMsg(o.id, o.deposit_paid_at ? 'Der Betrieb hat die Fertigstellung gemeldet.' : 'Der Betrieb hat die Fertigstellung gemeldet. Bitte Durchführung und Zahlung bestätigen.');
      const b = req.body || {};
      if (truthy(b.payment_received)) {
        db.prepare("UPDATE orders SET provider_paid_cents = ?, provider_paid_at = datetime('now') WHERE id = ?").run(parseEuroToCentsSafe(b.amount), o.id);
      }
      evaluateConfirmations(o.id);
    });
    const due = o.deposit_paid_at ? pay.scheduleAuto(o) : null;
    audit(req.user.id, 'report_done', 'order', o.id);
    notify(o.customer_id, 'fertig_gemeldet', 'Auftrag fertig gemeldet', `${companyName(o.company_id)} hat „${orderLabel(o)}“ als erledigt gemeldet. ${o.deposit_paid_at ? 'Schau dir die Fotos an und bezahl den Rest. Passt etwas nicht, melde ein Problem.' + (due ? ` Sonst wird der Rest von ${formatCents(o.gross_cents - o.deposit_cents)} am ${pay.dayOf(due)} automatisch abgebucht.` : '') : 'Bitte Durchführung und Zahlung bestätigen.'}`, '#/auftrag/' + o.id);
    return { ok: true };
  }));

  app.post('/api/orders/:id/provider-payment', need('betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (o.deposit_paid_at) throw noCash();
    if (o.status !== 'fertig_gemeldet') throw new HttpError(409, 'Zahlungseingang kann erst nach gemeldeter Fertigstellung bestätigt werden');
    if (o.provider_paid_cents != null) throw new HttpError(409, 'Zahlungseingang wurde bereits bestätigt');
    db.tx(() => {
      db.prepare("UPDATE orders SET provider_paid_cents = ?, provider_paid_at = datetime('now') WHERE id = ?").run(parseEuroToCentsSafe((req.body || {}).amount), o.id);
      evaluateConfirmations(o.id);
    });
    pay.closeCheckout(o.id);
    audit(req.user.id, 'provider_payment', 'order', o.id);
    notify(o.customer_id, 'zahlung_bestaetigt', 'Zahlung bestätigt', `${companyName(o.company_id)} hat den Zahlungseingang für „${orderLabel(o)}“ bestätigt.`, '#/auftrag/' + o.id);
    return { ok: true };
  }));

  app.post('/api/orders/:id/customer-confirm', need('kunde'), h((req) => {
    const { o } = loadOrder(req);
    if (o.deposit_paid_at) throw noCash();
    if (o.status !== 'fertig_gemeldet') throw new HttpError(409, 'Bestätigung ist erst möglich, wenn der Betrieb die Fertigstellung gemeldet hat');
    if (o.customer_paid_cents != null) throw new HttpError(409, 'Du hast bereits bestätigt');
    const b = req.body || {};
    if (!truthy(b.work_done)) throw bad('Bitte bestätige die Durchführung oder melde ein Problem');
    db.tx(() => {
      db.prepare("UPDATE orders SET customer_paid_cents = ?, customer_confirmed_at = datetime('now') WHERE id = ?").run(parseEuroToCentsSafe(b.amount), o.id);
      evaluateConfirmations(o.id);
    });
    pay.closeCheckout(o.id);
    audit(req.user.id, 'customer_confirm', 'order', o.id);
    notify(companyUserId(o.company_id), 'kunde_bestaetigt', 'Kunde hat bestätigt', `Der Kunde hat Durchführung und Zahlung für „${orderLabel(o)}“ bestätigt.`, '#/auftrag/' + o.id);
    return { ok: true };
  }));

  app.post('/api/orders/:id/dispute', need('kunde', 'betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (['storniert', 'abgeschlossen', 'klaerung'].includes(o.status)) throw new HttpError(409, 'In diesem Status ist keine Klärung möglich');
    const reason = str((req.body || {}).reason, 'Beschreibung des Problems', { min: 10, max: 1000 });
    db.tx(() => { setOrderStatus(o, 'klaerung', { dispute_reason: `${req.user.role === 'kunde' ? 'Kunde' : 'Betrieb'}: ${reason}` }); if (!o.deposit_paid_at) setCommission(o.id, 'klaerung', 'Auftrag in Klärung'); });
    if (o.deposit_paid_at) tellAdmins('Problem gemeldet', `Auftrag #${o.id}, ${req.user.role === 'kunde' ? 'Kunde' : 'Betrieb'}: ${reason}`, '#/verwaltung?tab=auftraege');
    pay.closeCheckout(o.id);
    audit(req.user.id, 'dispute', 'order', o.id, reason);
    notify(otherSide(o, req.user), 'klaerung', 'Problem gemeldet', `Zu „${orderLabel(o)}“ wurde ein Problem gemeldet. Die Agentur klärt das.`, '#/auftrag/' + o.id);
    return { ok: true };
  }));

  app.post('/api/orders/:id/cancel', need('kunde', 'betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (!['vergeben', 'in_bearbeitung'].includes(o.status)) throw new HttpError(409, 'Nach gemeldeter Fertigstellung ist keine einseitige Stornierung möglich. Bitte „Problem melden“ nutzen.');
    const reason = str((req.body || {}).reason, 'Grund der Stornierung', { min: 3, max: 500 });
    const data = { cancelled_at: new Date().toISOString(), cancelled_by: req.user.id, cancel_reason: reason };
    if (o.deposit_paid_at) {
      const byCompany = req.user.role === 'betrieb', info = pay.cancelInfo(o), full = byCompany || info.free;
      const jobs = db.tx(() => {
        setOrderStatus(o, 'storniert', data);
        const l = pay.refund(o, full ? pay.paidOf(o) : info.refund_cents, false); // MHL behält die Vermittlung immer. Liegt es am Betrieb, trägt er sie.
        return l;
      });
      pay.run(jobs);
      const back = full ? o.deposit_cents : info.refund_cents, text = back ? `${formatCents(back)} gehen zurück auf das Zahlungsmittel des Kunden, meist in 5 bis 10 Tagen.` : 'Es gibt keine Rückzahlung.';
      sysMsg(o.id, `Der Auftrag wurde ${byCompany ? 'vom Betrieb' : 'vom Kunden'} storniert. ${text}`);
      audit(req.user.id, 'cancel', 'order', o.id, reason);
      notify(o.customer_id, 'storniert', 'Auftrag storniert', `„${orderLabel(o)}“: ${text}`, '#/auftrag/' + o.id);
      notify(companyUserId(o.company_id), 'storniert', 'Auftrag storniert', `„${orderLabel(o)}“ wurde ${byCompany ? 'von euch' : 'vom Kunden'} storniert. Grund: ${reason}`, '#/auftrag/' + o.id);
      if (byCompany) { tellAdmins('Betrieb hat abgesagt', `Auftrag #${o.id}, ${companyName(o.company_id)}: ${reason}. Der Kunde bekommt alles zurück, deine Vermittlung zahlt der Betrieb.`, '#/auftrag/' + o.id); strikeCheck(o.company_id); }
      return { ok: true, refund_cents: back };
    }
    db.tx(() => { setOrderStatus(o, 'storniert', data); setCommission(o.id, 'storniert', 'Auftrag storniert'); });
    audit(req.user.id, 'cancel', 'order', o.id, reason);
    notify(otherSide(o, req.user), 'storniert', 'Auftrag storniert', `„${orderLabel(o)}“ wurde storniert. Grund: ${reason}`, '#/auftrag/' + o.id);
    return { ok: true };
  }));

  // ================= Nachrichten im Auftrag (nur Beteiligte) =================
  app.get('/api/orders/:id/messages', need(), h((req) => {
    const { o } = loadOrder(req);
    return { messages: db.prepare(`SELECT m.id, m.body, m.system, m.created_at, m.sender_id, u.role AS sender_role,
      CASE WHEN u.role = 'betrieb' THEN (SELECT name FROM companies WHERE user_id = u.id) ELSE u.name END AS sender_name
      FROM messages m LEFT JOIN users u ON u.id = m.sender_id WHERE m.order_id = ? ORDER BY m.id`).all(o.id).map((m) => ({ ...m, mine: m.sender_id === req.user.id })) };
  }));
  app.post('/api/orders/:id/messages', need('kunde', 'betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (o.status === 'storniert') throw new HttpError(409, 'Der Auftrag ist storniert');
    const body = str((req.body || {}).body, 'Nachricht', { max: 2000 });
    db.prepare('INSERT INTO messages (order_id, sender_id, body) VALUES (?,?,?)').run(o.id, req.user.id, body);
    if (req.user.role === 'betrieb') reacted(o);
    // pro Auftrag nur eine ungelesene Nachrichten-Benachrichtigung, damit die Glocke nicht überläuft
    const to = otherSide(o, req.user);
    const link = '#/auftrag/' + o.id;
    const from = req.user.role === 'kunde' ? 'Der Kunde' : companyName(o.company_id);
    const open = db.prepare("SELECT id FROM notifications WHERE user_id = ? AND kind = 'nachricht' AND link = ? AND read_at IS NULL").get(to, link);
    if (open) db.prepare("UPDATE notifications SET body = ?, created_at = datetime('now') WHERE id = ?").run(`${from}: ${body.slice(0, 140)}`, open.id);
    else notify(to, 'nachricht', 'Neue Nachricht', `${from}: ${body.slice(0, 140)}`, link);
    return { ok: true };
  }));
  const sysMsg = (orderId, text) => db.prepare('INSERT INTO messages (order_id, sender_id, body, system) VALUES (?, NULL, ?, 1)').run(orderId, text);

  // ================= Team-Zugänge (mehrere Logins pro Dienstleister) =================
  const TEAM_ROLES = { verwalter: 'Verwalter', buero: 'Büro', teamleiter: 'Teamleiter / Stationsleiter', mitarbeiter: 'Mitarbeiter' };
  const APPROVERS = ['inhaber', 'verwalter', 'teamleiter'];
  const shaHex = (t) => crypto.createHash('sha256').update(t).digest('hex');
  const ONLINE_MS = 3 * 60000;
  const isOnline = (ts) => !!ts && Date.now() - new Date(ts.replace(' ', 'T') + 'Z').getTime() < ONLINE_MS;
  const teamMembers = (c) => {
    const owner = db.prepare('SELECT id, name, email, last_seen_at FROM users WHERE id = ?').get(c.user_id);
    const members = db.prepare('SELECT u.id, u.name, u.email, u.last_seen_at, u.locked, m.team_role, m.employee_id, e.name AS employee_name FROM company_members m JOIN users u ON u.id = m.user_id LEFT JOIN employees e ON e.id = m.employee_id WHERE m.company_id = ? ORDER BY u.name COLLATE NOCASE').all(c.id);
    const lastAct = (uid) => db.prepare("SELECT action, entity, entity_id, created_at FROM audit WHERE user_id = ? AND action NOT IN ('login') ORDER BY id DESC LIMIT 1").get(uid) || null;
    return [{ ...owner, team_role: 'inhaber' }, ...members.filter((m) => !m.locked)].map((u) => ({ id: u.id, name: u.name, email: u.email, team_role: u.team_role, employee_id: u.employee_id || null, employee_name: u.employee_name || null, online: isOnline(u.last_seen_at), last_seen_at: u.last_seen_at, last_action: lastAct(u.id) }));
  };

  app.get('/api/my/team', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const members = teamMembers(c);
    const canManage = req.user.team_role === 'inhaber';
    const invites = canManage ? db.prepare("SELECT id, email, name, team_role, employee_id, expires_at, created_at FROM team_invites WHERE company_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC").all(c.id, Date.now()) : [];
    return { members: req.user.team_role === 'mitarbeiter' ? members.map(({ email, last_action, ...m }) => m) : members, invites, can_manage: canManage, me: req.user.id, roles: TEAM_ROLES };
  }));
  app.post('/api/my/team/invites', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    if (req.user.team_role !== 'inhaber') throw forbidden('Nur der Inhaber kann Zugänge vergeben');
    const b = req.body || {};
    const email = emailOf(b.email);
    const team_role = oneOf(b.team_role, TEAM_ROLES, 'Rolle');
    let employee_id = null;
    if (b.employee_id !== undefined && b.employee_id !== null && b.employee_id !== '') employee_id = ownEmployee(c, b.employee_id).id;
    if (team_role === 'mitarbeiter' && !employee_id) throw bad('Bitte wähle, welcher Mitarbeiter aus deinem Team das ist, damit er seine Autos sieht');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'Mit dieser E-Mail gibt es schon ein Konto. Bitte eine andere E-Mail-Adresse nehmen.');
    if (db.prepare('SELECT COUNT(*) AS n FROM company_members WHERE company_id = ?').get(c.id).n >= 50) throw bad('Höchstens 50 Team-Zugänge');
    const token = crypto.randomBytes(24).toString('base64url');
    db.prepare("UPDATE team_invites SET expires_at = 0 WHERE company_id = ? AND email = ? AND used_at IS NULL").run(c.id, email);
    db.prepare('INSERT INTO team_invites (token_hash, company_id, email, name, team_role, employee_id, invited_by, expires_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(shaHex(token), c.id, email, str(b.name, 'Name', { max: 120, required: false }), team_role, employee_id, req.user.id, Date.now() + 7 * 864e5);
    audit(req.user.id, 'invite', 'team', c.id, `${email} (${team_role})`);
    return { token, path: '#/team-einladung?t=' + token };
  }));
  app.delete('/api/my/team/invites/:id', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    if (req.user.team_role !== 'inhaber') throw forbidden();
    db.prepare('UPDATE team_invites SET expires_at = 0 WHERE id = ? AND company_id = ?').run(Number(req.params.id), c.id);
    return { ok: true };
  }));
  app.put('/api/my/team/:userId', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    if (req.user.team_role !== 'inhaber') throw forbidden();
    const m = db.prepare('SELECT * FROM company_members WHERE user_id = ? AND company_id = ?').get(Number(req.params.userId), c.id);
    if (!m) throw notFound();
    const b = req.body || {};
    const team_role = b.team_role === undefined ? m.team_role : oneOf(b.team_role, TEAM_ROLES, 'Rolle');
    let employee_id = m.employee_id;
    if (b.employee_id !== undefined) employee_id = b.employee_id === null || b.employee_id === '' ? null : ownEmployee(c, b.employee_id).id;
    if (team_role === 'mitarbeiter' && !employee_id) throw bad('Bitte wähle den passenden Mitarbeiter aus deinem Team');
    db.prepare('UPDATE company_members SET team_role = ?, employee_id = ? WHERE user_id = ?').run(team_role, employee_id, m.user_id);
    audit(req.user.id, 'team_role', 'user', m.user_id, team_role);
    return { ok: true };
  }));
  // Zugang entfernen: Mitgliedschaft weg, Konto gesperrt, alle Sitzungen beendet
  app.delete('/api/my/team/:userId', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    if (req.user.team_role !== 'inhaber') throw forbidden();
    const m = db.prepare('SELECT * FROM company_members WHERE user_id = ? AND company_id = ?').get(Number(req.params.userId), c.id);
    if (!m) throw notFound();
    db.tx(() => {
      db.prepare('DELETE FROM company_members WHERE user_id = ?').run(m.user_id);
      db.prepare('UPDATE users SET locked = 1 WHERE id = ?').run(m.user_id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(m.user_id);
    });
    audit(req.user.id, 'team_remove', 'user', m.user_id);
    return { ok: true };
  }));
  // Einladung ansehen und annehmen (öffentlich, über den Link)
  const inviteOf = (t) => {
    const i = db.prepare('SELECT i.*, c.name AS company_name FROM team_invites i JOIN companies c ON c.id = i.company_id WHERE i.token_hash = ?').get(shaHex(String(t || '')));
    if (!i || i.used_at || i.expires_at < Date.now()) throw new HttpError(404, 'Diese Einladung ist abgelaufen oder wurde schon benutzt. Bitte frag nach einem neuen Link.');
    return i;
  };
  app.get('/api/team-invite/:token', h((req) => {
    const i = inviteOf(req.params.token);
    return { company: i.company_name || 'Dienstleister', email: i.email, name: i.name, team_role: i.team_role, role_label: TEAM_ROLES[i.team_role] };
  }));
  app.post('/api/team-invite/:token/accept', h((req, res) => {
    throttle('reg:' + req.ip);
    const i = inviteOf(req.params.token);
    const b = req.body || {};
    const name = str(b.name, 'Name', { max: 120 });
    const password = str(b.password, 'Passwort', { min: 10, max: 200 });
    const phone = str(b.phone, 'Telefonnummer', { max: 40, required: false });
    if (!truthy(b.accept_terms)) throw bad('Bitte bestätige die Nutzungsbedingungen und die Datenschutzinformationen');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(i.email)) throw new HttpError(409, 'Mit dieser E-Mail gibt es schon ein Konto');
    const uid = db.tx(() => {
      const u = Number(db.prepare("INSERT INTO users (email, pw_hash, name, phone, role, role_chosen) VALUES (?,?,?,?,'betrieb',1)").run(i.email, auth.hashPassword(password), name, phone).lastInsertRowid);
      db.prepare('INSERT INTO company_members (user_id, company_id, team_role, employee_id) VALUES (?,?,?,?)').run(u, i.company_id, i.team_role, i.employee_id);
      db.prepare("UPDATE team_invites SET used_at = datetime('now') WHERE id = ?").run(i.id);
      return u;
    });
    audit(uid, 'team_join', 'company', i.company_id, i.team_role);
    const owner = db.prepare('SELECT user_id FROM companies WHERE id = ?').get(i.company_id);
    notify(owner.user_id, 'team', `${name} ist jetzt im Team`, `Zugang als ${TEAM_ROLES[i.team_role]} angenommen.`, '#/team', false);
    res.set('Set-Cookie', auth.cookieHeader(auth.createSession(db, uid), secureCookies));
    return { ok: true };
  }));

  // ================= Office-Übersicht =================
  const ACTION_LABEL = { create: 'hat erstellt', accept: 'Auftrag angenommen', report_done: 'hat Fertigstellung gemeldet', provider_payment: 'hat Zahlung bestätigt', assign_employee: 'hat Mitarbeiter zugeteilt', update_services: 'hat Leistungen geändert', invite: 'hat eingeladen', team_join: 'ist dem Team beigetreten', update: 'hat bearbeitet', cancel: 'hat storniert', dispute: 'hat ein Problem gemeldet' };
  const ENTITY_LABEL = { offer: 'Angebot', order: 'Auftrag', employee: 'Mitarbeiter', calendar: 'Termin', company: 'Profil', custom_service: 'Leistung', request: 'Anfrage', team: 'Zugang' };
  app.get('/api/my/office', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const money = ['inhaber', 'verwalter'].includes(req.user.team_role);
    const members = teamMembers(c);
    const ids = members.map((m) => m.id);
    const activity = db.prepare(`SELECT a.user_id, a.action, a.entity, a.entity_id, a.detail, a.created_at, u.name FROM audit a JOIN users u ON u.id = a.user_id WHERE a.user_id IN (${ids.map(() => '?').join(',')}) AND a.action NOT IN ('login','register','choose_role') ORDER BY a.id DESC LIMIT 25`).all(...ids)
      .map((a) => ({ ...a, text: a.action === 'invite' ? `hat ${a.detail.replace(/\s*\(.*\)$/, '')} eingeladen` : a.action === 'team_join' ? 'ist dem Team beigetreten' : `${ACTION_LABEL[a.action] || a.action}${ENTITY_LABEL[a.entity] ? ' · ' + ENTITY_LABEL[a.entity] + (a.entity_id ? ' #' + a.entity_id : '') : ''}`,
        link: a.entity === 'order' && a.entity_id ? '#/auftrag/' + a.entity_id : a.entity === 'offer' ? '#/meine-angebote' : null }));
    const active = db.prepare(`SELECT o.id, o.status, o.employee_id, o.scheduled_start, o.scheduled_end, o.provider_paid_cents, o.created_at, r.service, r.services, r.vehicle_make, r.vehicle_model, r.city, e.name AS employee_name, e.color AS employee_color
      FROM orders o JOIN requests r ON r.id = o.request_id LEFT JOIN employees e ON e.id = o.employee_id WHERE o.company_id = ? AND o.status IN ('vergeben','in_bearbeitung','fertig_gemeldet','klaerung')`).all(c.id)
      .map((o) => ({ ...o, label: `${servicesOf(o).map((k) => allServices()[k] || k).join(' + ')} · ${o.vehicle_make} ${o.vehicle_model}` }));
    const openOffers = db.prepare("SELECT of.id, of.request_id, of.created_at, of.gross_cents, of.fixed_cents, r.vehicle_make, r.vehicle_model FROM offers of JOIN requests r ON r.id = of.request_id WHERE of.company_id = ? AND of.status = 'offen' ORDER BY of.id").all(c.id);
    const todos = [
      { key: 'kein_termin', title: 'Aufträge ohne Termin', items: active.filter((o) => !o.scheduled_start && ['vergeben', 'in_bearbeitung'].includes(o.status)).map((o) => ({ label: o.label, link: '#/auftrag/' + o.id })) },
      { key: 'kein_mitarbeiter', title: 'Aufträge ohne Mitarbeiter', items: active.filter((o) => !o.employee_id && ['vergeben', 'in_bearbeitung'].includes(o.status)).map((o) => ({ label: o.label, link: '#/auftrag/' + o.id })) },
      { key: 'zahlung', title: 'Zahlung noch nicht bestätigt', items: active.filter((o) => o.status === 'fertig_gemeldet' && o.provider_paid_cents == null).map((o) => ({ label: o.label, link: '#/auftrag/' + o.id })) },
      { key: 'angebote', title: 'Angebote warten auf Antwort', items: openOffers.map((o) => ({ label: `${o.vehicle_make} ${o.vehicle_model} · ${formatCents(fixedOf(o))}`, link: '#/job/' + o.request_id })) },
      { key: 'klaerung', title: 'In Klärung', items: active.filter((o) => o.status === 'klaerung').map((o) => ({ label: o.label, link: '#/auftrag/' + o.id })) },
    ];
    // Plantafel: 7 Tage ab heute (Datum kommt vom Browser), Zeilen = Mitarbeiter
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.start || '')) ? String(req.query.start) : new Date().toISOString().slice(0, 10);
    const end = (() => { const d = new Date(start + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10); })();
    const planned = db.prepare(`SELECT o.id, o.status, o.employee_id, o.scheduled_start, o.scheduled_end, r.service, r.services, r.vehicle_make, r.vehicle_model, r.city FROM orders o JOIN requests r ON r.id = o.request_id
      WHERE o.company_id = ? AND o.status <> 'storniert' AND o.scheduled_start IS NOT NULL AND substr(o.scheduled_start,1,10) BETWEEN ? AND ? ORDER BY o.scheduled_start`).all(c.id, start, end)
      .map((o) => ({ id: o.id, status: o.status, employee_id: o.employee_id, day: o.scheduled_start.slice(0, 10), from: o.scheduled_start.slice(11, 16), to: (o.scheduled_end || '').slice(11, 16), label: `${o.vehicle_make} ${o.vehicle_model}`, services: servicesOf(o), city: o.city }));
    const blocks = db.prepare('SELECT id, employee_id, title, starts_at, ends_at FROM calendar_entries WHERE company_id = ? AND substr(starts_at,1,10) BETWEEN ? AND ?').all(c.id, start, end)
      .map((b) => ({ id: b.id, employee_id: b.employee_id, day: b.starts_at.slice(0, 10), from: b.starts_at.slice(11, 16), to: b.ends_at.slice(11, 16), title: b.title }));
    const employees = db.prepare('SELECT id, name, color FROM employees WHERE company_id = ? AND active = 1 ORDER BY name COLLATE NOCASE').all(c.id);
    // Zahlen (letzte 30 Tage)
    const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 19).replace('T', ' ');
    const off30 = db.prepare('SELECT status FROM offers WHERE company_id = ? AND created_at >= ?').all(c.id, since);
    const decided = off30.filter((o) => ['angenommen', 'abgelehnt'].includes(o.status));
    const stats = {
      offers_30: off30.length, accepted_30: off30.filter((o) => o.status === 'angenommen').length,
      accept_rate: decided.length ? Math.round(off30.filter((o) => o.status === 'angenommen').length / decided.length * 100) : null,
      active_orders: active.length, rating: ratingOf(c.id),
      revenue_30_cents: money ? db.prepare("SELECT COALESCE(SUM(ROUND(COALESCE(provider_paid_cents, customer_paid_cents, gross_cents) * 1.0 * COALESCE(fixed_cents, gross_cents) / gross_cents)),0) AS s FROM orders WHERE company_id = ? AND status IN ('fertig_gemeldet','bestaetigt','abgeschlossen') AND COALESCE(done_reported_at, updated_at, created_at) >= ?").get(c.id, since).s : null,
      pipeline_cents: money ? active.filter((o) => o.status !== 'fertig_gemeldet').reduce((s, o) => s + fixedOf(db.prepare('SELECT gross_cents, fixed_cents FROM orders WHERE id = ?').get(o.id)), 0) : null,
    };
    return { members, activity, todos, plan: { start, end, employees, orders: planned, blocks }, stats, money };
  }));

  // ================= Mitarbeiter (Dienstleister) =================
  const COLORS = ['#22C55E', '#3B82F6', '#F59E0B', '#A855F7', '#EF4444', '#14B8A6', '#EC4899', '#84CC16'];
  const ACTIVE_ORDER = "('vergeben','in_bearbeitung','fertig_gemeldet','klaerung')";
  const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
  const ownEmployee = (c, id) => {
    const e = db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ?').get(Number(id), c.id);
    if (!e) throw new HttpError(404, 'Mitarbeiter nicht gefunden');
    return e;
  };
  const empColor = (e) => (/^#[0-9A-Fa-f]{6}$/.test(e.color || '') ? e.color : '');
  const publicEmployee = (e) => ({ id: e.id, name: firstName(e.name), role_title: e.role_title, color: empColor(e), photo: e.photo_file_id || null, rating: empRating(e.id) });
  const empRating = (id) => { const r = db.prepare('SELECT AVG(employee_stars) AS avg, COUNT(employee_stars) AS n FROM reviews WHERE employee_id = ? AND hidden = 0 AND employee_stars IS NOT NULL').get(id); return { avg: r.n ? Math.round(r.avg * 10) / 10 : null, count: r.n }; };
  const teamOrder = (o) => ({ id: o.id, status: o.status, vehicle: `${o.vehicle_make} ${o.vehicle_model}`.trim(), services: servicesOf(o), city: o.city, scheduled_start: o.scheduled_start, scheduled_end: o.scheduled_end, appointment: o.appointment, location: o.location });
  const empInput = (b) => ({
    name: str(b.name, 'Name', { min: 2, max: 80 }),
    role_title: noContact(str(b.role_title, 'Aufgabe / Rolle', { max: 60, required: false }), 'Aufgabe / Rolle'),
    phone: str(b.phone, 'Telefon', { max: 40, required: false }),
  });

  app.get('/api/my/employees', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const orders = db.prepare(`SELECT o.id, o.status, o.employee_id, o.scheduled_start, o.scheduled_end, r.service, r.services, r.vehicle_make, r.vehicle_model, r.city, of.appointment, of.location
      FROM orders o JOIN requests r ON r.id = o.request_id JOIN offers of ON of.id = o.offer_id
      WHERE o.company_id = ? AND o.status IN ${ACTIVE_ORDER} ORDER BY COALESCE(o.scheduled_start, '9999'), o.id`).all(c.id);
    const done = db.prepare(`SELECT employee_id, COUNT(*) AS n FROM orders WHERE company_id = ? AND employee_id IS NOT NULL AND status IN ('bestaetigt','abgeschlossen') GROUP BY employee_id`).all(c.id);
    const emps = db.prepare('SELECT * FROM employees WHERE company_id = ? ORDER BY active DESC, name COLLATE NOCASE').all(c.id);
    return {
      employees: emps.map((e) => ({ id: e.id, name: e.name, role_title: e.role_title, phone: e.phone, color: e.color, photo: e.photo_file_id || null, active: !!e.active, show_in_profile: !!e.show_in_profile,
        rating: empRating(e.id), done: done.find((d) => d.employee_id === e.id)?.n || 0,
        orders: orders.filter((o) => o.employee_id === e.id).map(teamOrder) })),
      unassigned: orders.filter((o) => !o.employee_id).map(teamOrder),
    };
  }));
  app.post('/api/my/employees', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const v = empInput(req.body || {});
    const n = db.prepare('SELECT COUNT(*) AS n FROM employees WHERE company_id = ?').get(c.id).n;
    if (n >= 50) throw bad('Höchstens 50 Mitarbeiter');
    const r = db.prepare('INSERT INTO employees (company_id, name, role_title, phone, color, show_in_profile) VALUES (?,?,?,?,?,?)').run(c.id, v.name, v.role_title, v.phone, COLORS[n % COLORS.length], truthy((req.body || {}).show_in_profile) ? 1 : 0);
    audit(req.user.id, 'create', 'employee', Number(r.lastInsertRowid));
    return { id: Number(r.lastInsertRowid) };
  }));
  app.put('/api/my/employees/:id', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const e = ownEmployee(c, req.params.id);
    const b = req.body || {};
    const v = empInput({ name: b.name ?? e.name, role_title: b.role_title ?? e.role_title, phone: b.phone ?? e.phone });
    const active = b.active === undefined ? e.active : (truthy(b.active) ? 1 : 0);
    const show = b.show_in_profile === undefined ? e.show_in_profile : (truthy(b.show_in_profile) ? 1 : 0);
    db.prepare('UPDATE employees SET name = ?, role_title = ?, phone = ?, active = ?, show_in_profile = ? WHERE id = ?').run(v.name, v.role_title, v.phone, active, show, e.id);
    if (!active) db.prepare(`UPDATE orders SET employee_id = NULL WHERE employee_id = ? AND status IN ${ACTIVE_ORDER}`).run(e.id);
    audit(req.user.id, 'update', 'employee', e.id);
    return { ok: true };
  }));
  // Entfernen: mit Verlauf (Aufträge/Bewertungen) nur deaktivieren, sonst löschen. Laufende Aufträge werden wieder frei.
  app.delete('/api/my/employees/:id', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const e = ownEmployee(c, req.params.id);
    db.prepare(`UPDATE orders SET employee_id = NULL WHERE employee_id = ? AND status IN ${ACTIVE_ORDER}`).run(e.id);
    const history = db.prepare('SELECT 1 FROM orders WHERE employee_id = ? UNION SELECT 1 FROM reviews WHERE employee_id = ?').get(e.id, e.id);
    if (history) db.prepare('UPDATE employees SET active = 0 WHERE id = ?').run(e.id);
    else { dropEmpPhoto(e); db.prepare('DELETE FROM employees WHERE id = ?').run(e.id); }
    audit(req.user.id, history ? 'deactivate' : 'delete', 'employee', e.id);
    return { ok: true, archived: !!history };
  }));
  // Einzelne Mitarbeiter-Bewertungen für den Betrieb (Tab „Bewertung“): neueste zuerst, ohne Kundendaten
  app.get('/api/my/employee-reviews', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const rows = db.prepare(`SELECT rv.employee_id, rv.employee_stars, rv.stars, rv.strengths, rv.comment, rv.created_at, rv.order_id, r.service, r.services, r.vehicle_make, r.vehicle_model
      FROM reviews rv JOIN orders o ON o.id = rv.order_id JOIN requests r ON r.id = o.request_id
      WHERE rv.company_id = ? AND rv.hidden = 0 AND rv.employee_id IS NOT NULL AND rv.employee_stars IS NOT NULL ORDER BY rv.id DESC LIMIT 300`).all(c.id);
    return { reviews: rows.map((x) => ({ employee_id: x.employee_id, employee_stars: x.employee_stars, stars: x.stars, strengths: JSON.parse(x.strengths || '[]'), comment: x.comment, created_at: x.created_at,
      order_id: x.order_id, vehicle: `${x.vehicle_make} ${x.vehicle_model}`.trim(), services: servicesOf(x) })) };
  }));

  // Foto eines Mitarbeiters hochladen (ersetzt ein altes) oder entfernen
  const dropEmpPhoto = (e) => {
    if (!e.photo_file_id) return;
    db.prepare('DELETE FROM files WHERE id = ?').run(e.photo_file_id);
    const p = filePath(uploadDir, e.photo_file_id); if (p) fs.rmSync(p, { force: true });
  };
  app.post('/api/my/employees/:id/photo', need('betrieb'), upload.array('photo', 1), h((req) => {
    const c = requireCompany(req);
    const e = ownEmployee(c, req.params.id);
    const f = (req.files || [])[0];
    if (!f) throw bad('Bitte ein Foto auswählen');
    let s; try { s = storeUpload(uploadDir, f.buffer); } catch (er) { throw bad(er.message); }
    db.tx(() => {
      db.prepare("INSERT INTO files (id, owner_user_id, purpose, label, company_id, mime, size, kind) VALUES (?,?,'work_example','',?,?,?,'mitarbeiter')").run(s.id, req.user.id, c.id, s.mime, s.size);
      db.prepare('UPDATE employees SET photo_file_id = ? WHERE id = ?').run(s.id, e.id);
    });
    dropEmpPhoto(e);
    audit(req.user.id, 'update', 'employee', e.id, 'photo');
    return { photo: s.id };
  }));
  app.delete('/api/my/employees/:id/photo', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const e = ownEmployee(c, req.params.id);
    db.prepare('UPDATE employees SET photo_file_id = NULL WHERE id = ?').run(e.id);
    dropEmpPhoto(e);
    return { ok: true };
  }));

  app.put('/api/orders/:id/employee', need('betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (!['vergeben', 'in_bearbeitung', 'fertig_gemeldet', 'klaerung'].includes(o.status)) throw new HttpError(409, 'In diesem Status kann kein Mitarbeiter mehr zugeteilt werden');
    const raw = (req.body || {}).employee_id;
    let e = null;
    if (raw !== null && raw !== undefined && raw !== '') {
      e = ownEmployee(companyById(o.company_id), raw);
      if (!e.active) throw bad('Dieser Mitarbeiter ist nicht mehr aktiv');
    }
    if ((e ? e.id : null) === o.employee_id) return { ok: true };
    db.prepare("UPDATE orders SET employee_id = ?, updated_at = datetime('now') WHERE id = ?").run(e ? e.id : null, o.id);
    if (e) {
      sysMsg(o.id, `${firstName(e.name)} kümmert sich um diesen Auftrag.`);
      for (const m of db.prepare("SELECT user_id FROM company_members WHERE employee_id = ? AND team_role = 'mitarbeiter'").all(e.id)) notify(m.user_id, 'mitarbeiter', 'Dir wurde ein Auto zugeteilt', orderLabel(o), '#/auftrag/' + o.id, false);
      notify(o.customer_id, 'mitarbeiter', `${firstName(e.name)} kümmert sich um dein Auto`, `${companyName(o.company_id)} hat „${orderLabel(o)}“ ${firstName(e.name)} zugeteilt.`, '#/auftrag/' + o.id);
    }
    audit(req.user.id, 'assign_employee', 'order', o.id, e ? String(e.id) : 'none');
    return { ok: true };
  }));

  // ================= Abnahme: Mitarbeiter meldet fertig, Teamleiter nimmt ab =================
  const approverIds = (companyId) => {
    const c = db.prepare('SELECT user_id FROM companies WHERE id = ?').get(companyId);
    return [c.user_id, ...db.prepare("SELECT user_id FROM company_members WHERE company_id = ? AND team_role IN ('verwalter','teamleiter')").all(companyId).map((m) => m.user_id)];
  };
  app.post('/api/orders/:id/review-request', need('betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (!['vergeben', 'in_bearbeitung'].includes(o.status)) throw new HttpError(409, 'Zur Abnahme melden geht nur bei laufenden Aufträgen');
    const note = str((req.body || {}).note, 'Hinweis', { max: 1000, required: false });
    db.prepare("UPDATE orders SET status = 'in_bearbeitung', review_requested_at = datetime('now'), review_note = ?, review_by = ?, rework_note = '', updated_at = datetime('now') WHERE id = ?").run(note, req.user.id, o.id);
    audit(req.user.id, 'review_request', 'order', o.id);
    for (const uid of approverIds(o.company_id)) if (uid !== req.user.id) notify(uid, 'abnahme', 'Auto fertig – bitte abnehmen', `${req.user.name}: ${orderLabel(o)}${note ? ' · „' + note.slice(0, 80) + '“' : ''}`, '#/auftrag/' + o.id, false);
    return { ok: true };
  }));
  app.post('/api/orders/:id/rework', need('betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (!APPROVERS.includes(req.user.team_role)) throw forbidden('Nur Inhaber, Verwalter oder Teamleiter dürfen abnehmen');
    if (!o.review_requested_at) throw new HttpError(409, 'Dieser Auftrag wartet nicht auf Abnahme');
    const reason = str((req.body || {}).reason, 'Was muss nachgearbeitet werden?', { min: 3, max: 1000 });
    db.prepare("UPDATE orders SET review_requested_at = NULL, rework_note = ?, updated_at = datetime('now') WHERE id = ?").run(reason, o.id);
    audit(req.user.id, 'rework', 'order', o.id, reason);
    const targets = new Set([o.review_by, ...db.prepare("SELECT user_id FROM company_members WHERE employee_id = ? AND team_role = 'mitarbeiter'").all(o.employee_id || -1).map((m) => m.user_id)]);
    for (const uid of targets) if (uid) notify(uid, 'nacharbeit', 'Bitte nacharbeiten', `${orderLabel(o)} · ${reason.slice(0, 140)}`, '#/auftrag/' + o.id, false);
    return { ok: true };
  }));

  // ================= Fertiger Auftrag fürs Büro (Lexware Office, sevDesk & Co.) =================
  const csvCell = (v) => { const s = v == null ? '' : String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
  const euro = (c) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
  app.put('/api/my/office-settings', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    if (!['inhaber', 'verwalter'].includes(req.user.team_role)) throw forbidden();
    const b = req.body || {};
    const email = b.office_email ? emailOf(b.office_email) : '';
    db.prepare('UPDATE companies SET office_export = ?, office_email = ? WHERE id = ?').run(truthy(b.office_export) ? 1 : 0, email, c.id);
    return { ok: true };
  }));
  app.get('/api/orders/:id/export', need('betrieb'), (req, res, next) => {
    try {
      const { o } = loadOrder(req);
      if (req.user.team_role === 'mitarbeiter') throw forbidden();
      if (!['fertig_gemeldet', 'bestaetigt', 'abgeschlossen'].includes(o.status)) throw new HttpError(409, 'Den fertigen Auftrag gibt es erst nach der Fertigstellung');
      const c = companyById(o.company_id);
      if (!c.office_export) throw forbidden('Der Büro-Export ist ausgeschaltet');
      const r = getRequest(o.request_id), of = db.prepare('SELECT * FROM offers WHERE id = ?').get(o.offer_id);
      const cu = db.prepare('SELECT name, email, phone FROM users WHERE id = ?').get(o.customer_id);
      const emp = o.employee_id ? db.prepare('SELECT name FROM employees WHERE id = ?').get(o.employee_id) : null;
      const appr = o.approved_by ? db.prepare('SELECT name FROM users WHERE id = ?').get(o.approved_by) : null;
      const addr = String(r.address_private || '').trim();
      const nr = `MHL-${o.id}`;
      const type = req.query.type === 'kunde' ? 'kunde' : 'auftrag';
      let body;
      if (type === 'kunde') {
        // Spalten mit üblichen Bezeichnungen: im Import-Dialog von Lexware Office / sevDesk per Auswahl zuordnen
        const [first, ...rest] = String(cu.name || '').trim().split(/\s+/);
        body = csv([['Kundennummer', 'Firma', 'Vorname', 'Nachname', 'Straße', 'PLZ', 'Ort', 'Land', 'E-Mail', 'Telefon', 'Notiz'],
          ['', r.customer_type === 'flotte' ? (r.company_name || '') : '', first || '', rest.join(' '), addr, r.plz, r.city, 'Deutschland', cu.email, cu.phone || '', `Kunde aus MHL-Auftrag ${nr}`]]);
      } else {
        const net = o.net_cents, gross = fixedOf(o), vat = gross - net;
        body = csv([['Auftragsnummer', 'Datum Fertigstellung', 'Kunde', 'E-Mail', 'Straße', 'PLZ', 'Ort', 'Fahrzeug', 'Leistung', 'Leistungsumfang', 'Netto (EUR)', 'USt.-Satz', 'USt. (EUR)', 'Brutto (EUR)', 'Vermittlung MHL (EUR)', 'Gesamtpreis (EUR)', 'Erhalten (EUR)', 'Ausführungsort', 'Mitarbeiter', 'Abgenommen von'],
          [nr, o.done_reported_at ? new Date(o.done_reported_at).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }) : '', cu.name, cu.email, addr, r.plz, r.city, `${r.vehicle_make} ${r.vehicle_model}`, servicesOf(r).map((k) => allServices()[k] || k).join(' + '), of.scope,
            euro(net), (o.provider_vat_bp / 100) + ' %', euro(vat), euro(gross), euro(o.gross_cents - gross), euro(o.gross_cents), euro(o.provider_paid_cents ?? o.customer_paid_cents), of.location === 'mobil' ? 'Mobil beim Kunden' : 'Im Betrieb', emp ? emp.name : '', appr ? appr.name : '']]);
      }
      audit(req.user.id, 'export_' + type, 'order', o.id);
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="${nr}-${type === 'kunde' ? 'Kunde' : 'Auftrag'}.csv"`);
      res.send(body);
    } catch (e) { next(e); }
  });

  // ================= Termine & Kalender (Betrieb) =================
  const dt = (v, label) => { v = str(v, label, { max: 16 }); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) || isNaN(new Date(v))) throw bad(`${label}: Datum und Uhrzeit angeben`); return v; };
  app.put('/api/orders/:id/schedule', need('betrieb'), h((req) => {
    const { o } = loadOrder(req);
    if (!['vergeben', 'in_bearbeitung'].includes(o.status)) throw new HttpError(409, 'Termin kann in diesem Status nicht geändert werden');
    const b = req.body || {};
    const start = dt(b.start, 'Beginn'), end = dt(b.end, 'Ende');
    if (end <= start) throw bad('Ende muss nach dem Beginn liegen');
    db.prepare("UPDATE orders SET scheduled_start = ?, scheduled_end = ?, updated_at = datetime('now') WHERE id = ?").run(start, end, o.id);
    reacted(o);
    const fmt = (x) => x.slice(8, 10) + '.' + x.slice(5, 7) + '.' + x.slice(0, 4) + ' ' + x.slice(11);
    sysMsg(o.id, `Termin ${o.scheduled_start ? 'geändert' : 'festgelegt'}: ${fmt(start)} bis ${fmt(end).slice(11)} Uhr`);
    notify(o.customer_id, 'termin', o.scheduled_start ? 'Termin geändert' : 'Termin steht fest', `${companyName(o.company_id)}: ${fmt(start)} bis ${fmt(end).slice(11)} Uhr`, '#/auftrag/' + o.id);
    return { ok: true };
  }));
  // Umsatz Ist/Soll: diese Woche und 4 Wochen ab Wochenbeginn. Ist = fertig/bestätigt, Soll = Ist + geplante offene Aufträge (nach Termin)
  app.get('/api/my/revenue', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.start || '')) ? String(req.query.start) : (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); })();
    const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const DONE = ['fertig_gemeldet', 'bestaetigt', 'abgeschlossen'], OPEN = ['vergeben', 'in_bearbeitung', 'klaerung'];
    const rows = db.prepare(`SELECT id, status, gross_cents, fixed_cents, provider_paid_cents, customer_paid_cents, scheduled_start FROM orders WHERE company_id = ? AND status <> 'storniert'`).all(c.id);
    const amount = (o) => shareOf(o, o.provider_paid_cents ?? o.customer_paid_cents ?? o.gross_cents);
    const win = (days) => {
      const end = addDays(start, days - 1);
      const inWin = rows.filter((o) => o.scheduled_start && o.scheduled_start.slice(0, 10) >= start && o.scheduled_start.slice(0, 10) <= end);
      const ist = inWin.filter((o) => DONE.includes(o.status));
      const offen = inWin.filter((o) => OPEN.includes(o.status));
      const istC = ist.reduce((s, o) => s + amount(o), 0), offenC = offen.reduce((s, o) => s + fixedOf(o), 0);
      return { from: start, to: end, ist_cents: istC, soll_cents: istC + offenC, offen_cents: offenC, done: ist.length, open: offen.length };
    };
    const noDate = rows.filter((o) => OPEN.includes(o.status) && !o.scheduled_start);
    return { week: win(7), four_weeks: win(28), unscheduled: { count: noDate.length, cents: noDate.reduce((s, o) => s + fixedOf(o), 0) } };
  }));

  app.get('/api/my/calendar', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from)) ? String(req.query.from) : new Date().toISOString().slice(0, 10);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to)) ? String(req.query.to) : '9999-12-31';
    const orders = db.prepare(`SELECT o.id, o.status, o.scheduled_start, o.scheduled_end, o.employee_id, o.wish_employee_id, e.name AS employee_name, e.color AS employee_color, r.service, r.services, r.city, r.plz, r.vehicle_make, r.vehicle_model, of.location
      FROM orders o JOIN requests r ON r.id = o.request_id JOIN offers of ON of.id = o.offer_id LEFT JOIN employees e ON e.id = o.employee_id
      WHERE o.company_id = ? AND o.scheduled_start IS NOT NULL AND substr(o.scheduled_start,1,10) BETWEEN ? AND ? ORDER BY o.scheduled_start`).all(c.id, from, to);
    const unscheduled = db.prepare(`SELECT o.id, o.status, r.service, r.services, r.city, of.appointment FROM orders o JOIN requests r ON r.id = o.request_id JOIN offers of ON of.id = o.offer_id
      WHERE o.company_id = ? AND o.status IN ('vergeben','in_bearbeitung') AND o.scheduled_start IS NULL ORDER BY o.id`).all(c.id);
    const entries = db.prepare('SELECT ce.*, e.name AS employee_name, e.color AS employee_color FROM calendar_entries ce LEFT JOIN employees e ON e.id = ce.employee_id WHERE ce.company_id = ? AND substr(ce.starts_at,1,10) BETWEEN ? AND ? ORDER BY ce.starts_at').all(c.id, from, to);
    const team = db.prepare('SELECT id, name, color, active FROM employees WHERE company_id = ? ORDER BY active DESC, name COLLATE NOCASE').all(c.id);
    if (req.user.team_role === 'mitarbeiter') {
      const me = req.user.employee_id;
      return { orders: orders.filter((o) => me && o.employee_id === me), entries: entries.filter((e) => !e.employee_id || e.employee_id === me), unscheduled: [], team: team.filter((t) => t.id === me) };
    }
    return { orders, entries, unscheduled, team };
  }));
  app.post('/api/my/calendar', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const b = req.body || {};
    const start = dt(b.start, 'Beginn'), end = dt(b.end, 'Ende');
    if (end <= start) throw bad('Ende muss nach dem Beginn liegen');
    let empId = null;
    if (b.employee_id !== undefined && b.employee_id !== null && b.employee_id !== '') empId = ownEmployee(c, b.employee_id).id;
    const r = db.prepare('INSERT INTO calendar_entries (company_id, title, starts_at, ends_at, note, employee_id) VALUES (?,?,?,?,?,?)').run(c.id, str(b.title, 'Titel', { max: 120 }), start, end, str(b.note, 'Notiz', { max: 500, required: false }), empId);
    return { id: Number(r.lastInsertRowid) };
  }));
  app.delete('/api/my/calendar/:id', need('betrieb'), h((req) => {
    const c = requireCompany(req);
    const r = db.prepare('DELETE FROM calendar_entries WHERE id = ? AND company_id = ?').run(Number(req.params.id), c.id);
    if (!r.changes) throw notFound();
    return { ok: true };
  }));

  // ================= Kundenprofil & Fahrzeuge =================
  app.get('/api/my/profile', need(), h((req) => {
    const u = req.user;
    const vehicles = u.role === 'kunde' ? db.prepare(`SELECT v.*, (SELECT COUNT(*) FROM requests r JOIN orders o ON o.request_id = r.id WHERE r.vehicle_id = v.id AND o.status IN ('bestaetigt','abgeschlossen')) AS jobs_done
      FROM vehicles v WHERE v.user_id = ? ORDER BY v.id`).all(u.id) : [];
    return { profile: { name: u.name, email: u.email, phone: u.phone }, vehicles };
  }));
  app.put('/api/my/profile', need(), h((req) => {
    const b = req.body || {};
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(str(b.name, 'Name', { max: 120 }), str(b.phone, 'Telefon', { max: 40, required: false }), req.user.id);
    return { ok: true };
  }));
  const readVehicle = (b) => {
    const last = b.last_cleaning_on ? str(b.last_cleaning_on, 'Letzte Reinigung', { max: 10 }) : null;
    if (last && (!/^\d{4}-\d{2}-\d{2}$/.test(last) || last > new Date().toISOString().slice(0, 10))) throw bad('Letzte Reinigung: gültiges Datum, nicht in der Zukunft');
    return { make: str(b.make, 'Marke', { max: 60 }), model: str(b.model, 'Modell', { max: 60 }), vehicle_type: oneOf(b.vehicle_type, C.VEHICLE_TYPES, 'Fahrzeugtyp'), nickname: str(b.nickname, 'Bezeichnung', { max: 60, required: false }), last };
  };
  app.post('/api/my/vehicles', need('kunde'), h((req) => {
    const v = readVehicle(req.body || {});
    if (db.prepare('SELECT COUNT(*) AS n FROM vehicles WHERE user_id = ?').get(req.user.id).n >= 50) throw bad('Höchstens 50 Fahrzeuge');
    const r = db.prepare('INSERT INTO vehicles (user_id, make, model, vehicle_type, nickname, last_cleaning_on, last_cleaning_source) VALUES (?,?,?,?,?,?,?)').run(req.user.id, v.make, v.model, v.vehicle_type, v.nickname, v.last, v.last ? 'manuell' : null);
    return { id: Number(r.lastInsertRowid) };
  }));
  app.put('/api/my/vehicles/:id', need('kunde'), h((req) => {
    const old = db.prepare('SELECT * FROM vehicles WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!old) throw notFound();
    const v = readVehicle(req.body || {});
    const src = v.last === old.last_cleaning_on ? old.last_cleaning_source : (v.last ? 'manuell' : null);
    db.prepare('UPDATE vehicles SET make = ?, model = ?, vehicle_type = ?, nickname = ?, last_cleaning_on = ?, last_cleaning_source = ? WHERE id = ?').run(v.make, v.model, v.vehicle_type, v.nickname, v.last, src, old.id);
    return { ok: true };
  }));
  app.delete('/api/my/vehicles/:id', need('kunde'), h((req) => {
    const r = db.prepare('DELETE FROM vehicles WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
    if (!r.changes) throw notFound();
    return { ok: true };
  }));

  // ================= Meldungen =================
  app.post('/api/reports', need(), h((req) => {
    const b = req.body || {};
    const t = oneOf(b.target_type, { request: 1, offer: 1, company: 1 }, 'Art');
    const id = intIn(b.target_id, 'ID', 1, 1e12);
    db.prepare('INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES (?,?,?,?)').run(req.user.id, t, id, str(b.reason, 'Grund', { min: 5, max: 1000 }));
    return { ok: true };
  }));

  // ================= Verwaltung (nur Rolle admin, serverseitig geprüft) =================
  const admin = express.Router();
  admin.use(need('admin'));

  admin.get('/overview', h(() => {
    const cnt = (sql, ...a) => db.prepare(sql).get(...a).n;
    const sum = (status) => db.prepare('SELECT COALESCE(SUM(amount_cents + vat_cents),0) AS s, COUNT(*) AS n FROM commissions WHERE status = ?').get(status);
    const out = {};
    for (const s of Object.keys(C.COMMISSION_STATUS)) out[s] = sum(s);
    return {
      requests_open: cnt("SELECT COUNT(*) AS n FROM requests WHERE status = 'offen'"),
      orders_total: cnt('SELECT COUNT(*) AS n FROM orders'),
      disputes: cnt("SELECT COUNT(*) AS n FROM orders WHERE status = 'klaerung'"),
      reports_open: cnt("SELECT COUNT(*) AS n FROM reports WHERE status = 'offen'"),
      companies: cnt('SELECT COUNT(*) AS n FROM companies'),
      commissions: out,
      payments_received_cents: db.prepare('SELECT COALESCE(SUM(amount_cents),0) AS s FROM payments').get().s,
      geo_available: geoAvailable(),
    };
  }));

  admin.get('/requests', h(() => ({ requests: db.prepare('SELECT r.*, u.email AS customer_email FROM requests r JOIN users u ON u.id = r.customer_id ORDER BY r.id DESC LIMIT 500').all().map((r) => ({ ...r, display_status: displayStatus(r) })) })));
  admin.post('/requests/:id/hide', h((req) => {
    const r = getRequest(req.params.id); if (!r) throw notFound();
    db.prepare('UPDATE requests SET hidden = ? WHERE id = ?').run(truthy((req.body || {}).hidden) ? 1 : 0, r.id);
    audit(req.user.id, 'hide', 'request', r.id, String((req.body || {}).hidden));
    return { ok: true };
  }));

  admin.get('/companies', h(() => ({ companies: db.prepare('SELECT c.*, u.email AS login_email, u.locked FROM companies c JOIN users u ON u.id = c.user_id ORDER BY c.id DESC').all().map((c) => ({
    ...c, services: JSON.parse(c.services), complete: profileComplete(c), blocked: blockedWhy(c), waiting: safe && !c.approved_at, abo: hasAbo(c), pay_ready: pay.companyReady(c), strikes: strikesOf(c),
    files: db.prepare("SELECT id, purpose, label, mime, created_at FROM files WHERE company_id = ? AND purpose = 'proof'").all(c.id),
    verifications: db.prepare('SELECT v.*, u.email AS checked_by_email FROM verifications v JOIN users u ON u.id = v.checked_by WHERE v.company_id = ? ORDER BY v.id').all(c.id),
  })) })));
  admin.post('/companies/:id/verify', h((req) => {
    const c = companyById(Number(req.params.id)); if (!c) throw notFound();
    const b = req.body || {};
    const kind = oneOf(b.kind, { gewerbe: 1, versicherung: 1, sonstiges: 1 }, 'Nachweisart');
    const note = str(b.note, 'Prüfvermerk (was wurde wie geprüft?)', { min: 10, max: 1000 });
    let fileId = null;
    if (b.file_id) {
      const f = db.prepare("SELECT id FROM files WHERE id = ? AND company_id = ? AND purpose = 'proof'").get(String(b.file_id), c.id);
      if (!f) throw bad('Nachweisdatei nicht gefunden'); fileId = f.id;
    }
    const valid = b.valid_until ? str(b.valid_until, 'Gültig bis', { max: 10 }) : null;
    if (valid && !/^\d{4}-\d{2}-\d{2}$/.test(valid)) throw bad('Gültig bis: Datum im Format JJJJ-MM-TT');
    db.prepare('INSERT INTO verifications (company_id, kind, note, file_id, valid_until, checked_by) VALUES (?,?,?,?,?,?)').run(c.id, kind, note, fileId, valid, req.user.id);
    audit(req.user.id, 'verify', 'company', c.id, kind);
    return { ok: true };
  }));
  admin.post('/verifications/:id/revoke', h((req) => {
    db.prepare("UPDATE verifications SET revoked_at = datetime('now') WHERE id = ? AND revoked_at IS NULL").run(Number(req.params.id));
    audit(req.user.id, 'revoke', 'verification', Number(req.params.id));
    return { ok: true };
  }));
  // Freischalten, pausieren, wieder freigeben
  admin.post('/companies/:id/freigabe', h((req) => {
    const c = companyById(Number(req.params.id)); if (!c) throw notFound();
    const b = req.body || {};
    const action = oneOf(b.action, { freigeben: 1, pausieren: 1, fortsetzen: 1 }, 'Aktion');
    if (action === 'freigeben') {
      if (!profileComplete(c)) throw new HttpError(409, 'Das Profil ist noch nicht vollständig');
      db.prepare("UPDATE companies SET approved_at = COALESCE(approved_at, datetime('now')) WHERE id = ?").run(c.id);
      notify(c.user_id, 'freigabe', 'Du bist freigeschaltet 🎉', 'MHL hat deinen Betrieb geprüft. Du kannst jetzt Angebote abgeben.', '#/auftraege');
    } else if (action === 'pausieren') {
      db.prepare('UPDATE companies SET paused_reason = ? WHERE id = ?').run(str(b.reason, 'Grund', { min: 3, max: 300 }), c.id);
      notify(c.user_id, 'pause', 'Dein Betrieb ist pausiert', `Du bekommst gerade keine neuen Aufträge. Laufende Aufträge gehen weiter. Grund: ${String(b.reason).trim()}. Du kannst der Pause jederzeit widersprechen, schreib dazu an die MHL Agentur.`, '#/heute');
    } else {
      db.prepare("UPDATE companies SET paused_reason = '', strikes_since = datetime('now') WHERE id = ?").run(c.id);
      notify(c.user_id, 'freigabe', 'Dein Betrieb ist wieder aktiv', 'Du kannst wieder Angebote abgeben.', '#/heute');
    }
    audit(req.user.id, action, 'company', c.id, String(b.reason || ''));
    return { ok: true };
  }));
  admin.post('/companies/:id/lock', h((req) => {
    const c = companyById(Number(req.params.id)); if (!c) throw notFound();
    const locked = truthy((req.body || {}).locked) ? 1 : 0;
    db.prepare('UPDATE users SET locked = ? WHERE id = ?').run(locked, c.user_id);
    if (locked) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(c.user_id);
    audit(req.user.id, locked ? 'lock' : 'unlock', 'company', c.id);
    return { ok: true };
  }));

  admin.get('/reports', h(() => ({ reports: db.prepare('SELECT rp.*, u.email AS reporter_email FROM reports rp JOIN users u ON u.id = rp.reporter_id ORDER BY rp.status, rp.id DESC').all() })));
  admin.post('/reports/:id/resolve', h((req) => {
    const rp = db.prepare('SELECT * FROM reports WHERE id = ?').get(Number(req.params.id)); if (!rp) throw notFound();
    const b = req.body || {};
    db.tx(() => {
      db.prepare("UPDATE reports SET status = 'erledigt', admin_note = ? WHERE id = ?").run(str(b.note, 'Vermerk', { max: 1000, required: false }), rp.id);
      if (truthy(b.hide_target) && rp.target_type === 'request') db.prepare('UPDATE requests SET hidden = 1 WHERE id = ?').run(rp.target_id);
      if (truthy(b.hide_target) && rp.target_type === 'offer') db.prepare("UPDATE offers SET status = 'zurueckgezogen' WHERE id = ? AND status = 'offen'").run(rp.target_id);
    });
    audit(req.user.id, 'resolve', 'report', rp.id);
    return { ok: true };
  }));

  admin.get('/orders', h((req) => {
    const st = req.query.status && C.REQUEST_STATUS[req.query.status] ? String(req.query.status) : null;
    const rows = db.prepare(`SELECT o.*, c.name AS company_name, u.email AS customer_email, r.service, r.services FROM orders o JOIN companies c ON c.id = o.company_id JOIN users u ON u.id = o.customer_id JOIN requests r ON r.id = o.request_id ${st ? 'WHERE o.status = ?' : ''} ORDER BY o.id DESC`).all(...(st ? [st] : []));
    return { orders: rows.map((o) => ({ ...o, commission: commissionOf(o.id) })) };
  }));

  admin.get('/widerrufe', h(() => ({ withdrawals: db.prepare('SELECT * FROM withdrawals ORDER BY done_at IS NOT NULL, id DESC LIMIT 200').all().map((w) => ({ ...w, part: PARTS[w.part] })) })));
  admin.post('/widerrufe/:id/erledigt', h((req) => {
    const note = str((req.body || {}).note, 'Vermerk', { min: 3, max: 500 });
    if (!db.prepare("UPDATE withdrawals SET done_at = datetime('now'), note = ? WHERE id = ?").run(note, Number(req.params.id)).changes) throw notFound();
    audit(req.user.id, 'widerruf_erledigt', 'withdrawal', Number(req.params.id), note);
    return { ok: true };
  }));
  // Online bezahlte Aufträge: weiterlaufen lassen, alles erstatten oder ohne Restzahlung abschließen
  const resolveSecured = (req, o, b) => {
    const action = oneOf(b.action, { fortsetzen: 1, erstatten: 1, nicht_erschienen: 1, abschliessen: 1 }, 'Aktion');
    const note = str(b.note, 'Klärungsvermerk', { min: 5, max: 1000 });
    const link = '#/auftrag/' + o.id, both = (title, body) => { notify(o.customer_id, 'klaerung', title, body, link); notify(companyUserId(o.company_id), 'klaerung', title, body, link); };
    if (!['klaerung', 'fertig_gemeldet', 'vergeben', 'in_bearbeitung'].includes(o.status)) throw new HttpError(409, 'Der Auftrag ist schon beendet');
    if (action === 'fortsetzen') {
      if (o.status !== 'klaerung') throw new HttpError(409, 'Auftrag ist nicht in Klärung');
      db.tx(() => {
        const to = o.paid_online_at ? 'abgeschlossen' : o.done_reported_at ? 'fertig_gemeldet' : o.started_at ? 'in_bearbeitung' : 'vergeben';
        setOrderStatus(o, to, { dispute_reason: `${o.dispute_reason || ''} | Geklärt: ${note}`, noshow: 0 });
        if (to === 'fertig_gemeldet') pay.scheduleAuto(o); // neue Frist, damit nicht sofort abgebucht wird
        sysMsg(o.id, 'MHL hat den Vorgang geprüft. Der Auftrag läuft weiter.');
      });
      both('Klärung abgeschlossen', `„${orderLabel(o)}“ läuft weiter.`);
    } else if (action === 'abschliessen') {
      db.tx(() => { setOrderStatus(o, 'abgeschlossen', { dispute_reason: `${o.dispute_reason || ''} | Ohne Restzahlung abgeschlossen: ${note}` }); sysMsg(o.id, 'MHL hat den Auftrag abgeschlossen.'); });
      both('Auftrag abgeschlossen', `MHL hat „${orderLabel(o)}“ abgeschlossen.`);
    } else {
      const back = pay.paidOf(o);
      const jobs = db.tx(() => {
        setOrderStatus(o, 'storniert', { cancelled_at: new Date().toISOString(), cancelled_by: req.user.id, cancel_reason: 'Verwaltung: ' + note, noshow: action === 'nicht_erschienen' ? 2 : 0 });
        const fault = action === 'nicht_erschienen', l = pay.refund(o, back, !fault);
        if (!fault) pay.voidCommission(o, 'Nach Klärung alles erstattet: ' + note);
        sysMsg(o.id, `MHL hat entschieden: Der Kunde bekommt ${formatCents(back)} zurück.`);
        return l;
      });
      pay.run(jobs);
      both('Klärung abgeschlossen', `„${orderLabel(o)}“ ist storniert. Der Kunde bekommt ${formatCents(back)} zurück, meist in 5 bis 10 Tagen.`);
      if (action === 'nicht_erschienen') strikeCheck(o.company_id);
    }
    pay.closeCheckout(o.id);
    audit(req.user.id, 'resolve_' + action, 'order', o.id, note);
    return { ok: true };
  };

  // Streitfall manuell klären
  admin.post('/orders/:id/resolve', h((req) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id)); if (!o) throw notFound();
    const b = req.body || {};
    if (o.deposit_paid_at) return resolveSecured(req, o, b);
    const action = oneOf(b.action, { bestaetigen: 1, stornieren: 1 }, 'Aktion');
    const note = str(b.note, 'Klärungsvermerk', { min: 5, max: 1000 });
    if (!['klaerung', 'fertig_gemeldet', 'vergeben', 'in_bearbeitung'].includes(o.status)) throw new HttpError(409, 'Auftrag ist nicht in Klärung');
    db.tx(() => {
      if (action === 'stornieren') {
        setOrderStatus(o, 'storniert', { cancelled_at: new Date().toISOString(), cancelled_by: req.user.id, cancel_reason: 'Verwaltung: ' + note });
        setCommission(o.id, 'storniert', note);
        const k = commissionOf(o.id);
        if (k && ['rechnung_erstellt', 'bezahlt'].includes(k.status)) db.prepare("UPDATE commissions SET status = 'klaerung', note = ? WHERE id = ?").run('Storniert nach Rechnungsstellung – Gutschrift/Erstattung prüfen. ' + note, k.id);
      } else {
        // bestätigter, tatsächlich bezahlter Bruttobetrag (beide Seiten oder Nachweis)
        const paid = parseEuroToCentsSafe(b.paid_amount);
        const k = commissionOf(o.id);
        if (k && ['rechnung_erstellt', 'bezahlt'].includes(k.status)) throw new HttpError(409, 'Provision ist bereits abgerechnet. Änderungen nur per Gutschrift.');
        const calc = recalc(o, paid);
        setOrderStatus(o, 'bestaetigt', { provider_paid_cents: paid, customer_paid_cents: paid, dispute_reason: (o.dispute_reason || '') + ' | Geklärt: ' + note });
        db.prepare("UPDATE commissions SET net_cents = ?, amount_cents = ?, vat_cents = ?, status = 'abrechenbar', note = ?, updated_at = datetime('now') WHERE order_id = ?").run(calc.baseCents, calc.commissionCents, calc.commissionVatCents, 'Nach Klärung: ' + note, o.id);
        markCleaned(o);
      }
    });
    pay.closeCheckout(o.id);
    audit(req.user.id, 'resolve_' + action, 'order', o.id, note);
    return { ok: true };
  }));

  // Rückerstattung an den Kunden erfassen → Provision anpassen
  admin.post('/orders/:id/abbuchung-test', (req, res, next) => pay.autoNow(Number(req.params.id)).then((r) => { audit(req.user.id, 'abbuchung_test', 'order', Number(req.params.id)); res.json(r); }).catch(next));
  admin.post('/orders/:id/refund', h((req) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(req.params.id)); if (!o) throw notFound();
    const b = req.body || {};
    const refund = parseEuroToCentsSafe(b.amount);
    const note = str(b.note, 'Vermerk', { min: 3, max: 500 });
    if (refund <= 0 || o.refund_cents + refund > o.gross_cents) throw bad('Erstattung muss größer 0 und darf nicht höher als der Auftragswert sein');
    if (o.deposit_paid_at) { // echte Rückzahlung über Stripe, die Vermittlung bleibt
      if (!o.paid_online_at) throw new HttpError(409, 'Teilweise erstatten geht erst, wenn der Kunde alles bezahlt hat. Vorher kannst du den Auftrag klären und alles erstatten.');
      if (refund > pay.paidOf(o)) throw bad(`Höchstens ${formatCents(pay.paidOf(o))} möglich`);
      pay.run(db.tx(() => pay.refund(o, refund, false)));
      notify(o.customer_id, 'zahlung', 'Du bekommst Geld zurück', `${formatCents(refund)} für „${orderLabel(o)}“ sind unterwegs, meist in 5 bis 10 Tagen.`, '#/auftrag/' + o.id);
      notify(companyUserId(o.company_id), 'zahlung', 'Rückzahlung an den Kunden', `${formatCents(refund)} für „${orderLabel(o)}“ wurden nach Klärung erstattet. Grund: ${note}`, '#/auftrag/' + o.id);
      audit(req.user.id, 'refund', 'order', o.id, formatCents(refund));
      return { ok: true };
    }
    db.tx(() => {
      const totalRefund = o.refund_cents + refund;
      db.prepare("UPDATE orders SET refund_cents = ?, updated_at = datetime('now') WHERE id = ?").run(totalRefund, o.id);
      const k = commissionOf(o.id);
      if (!k || k.status === 'storniert') return;
      if (['rechnung_erstellt', 'bezahlt'].includes(k.status)) {
        db.prepare("UPDATE commissions SET status = 'klaerung', note = ?, updated_at = datetime('now') WHERE id = ?").run(`Rückerstattung ${formatCents(refund)} nach Rechnungsstellung – Gutschrift erstellen. ${note}`, k.id);
        return;
      }
      if (totalRefund === o.gross_cents) {
        db.prepare("UPDATE commissions SET status = 'storniert', amount_cents = 0, vat_cents = 0, net_cents = 0, note = ?, updated_at = datetime('now') WHERE id = ?").run('Vollständig erstattet. ' + note, k.id);
        setOrderStatus(o, 'storniert', { cancel_reason: 'Vollständige Rückerstattung', cancelled_at: new Date().toISOString(), cancelled_by: req.user.id });
      } else {
        const calc = recalc(o, o.gross_cents - totalRefund);
        db.prepare("UPDATE commissions SET net_cents = ?, amount_cents = ?, vat_cents = ?, note = ?, updated_at = datetime('now') WHERE id = ?").run(calc.baseCents, calc.commissionCents, calc.commissionVatCents, `Teilerstattung ${formatCents(refund)}. ${note}`, k.id);
      }
    });
    audit(req.user.id, 'refund', 'order', o.id, formatCents(refund));
    return { ok: true };
  }));

  admin.get('/commissions', h((req) => {
    const st = req.query.status && C.COMMISSION_STATUS[req.query.status] ? String(req.query.status) : null;
    const rows = db.prepare(`SELECT k.*, c.name AS company_name, o.status AS order_status, o.gross_cents,
      (SELECT COALESCE(SUM(amount_cents),0) FROM payments p WHERE p.commission_id = k.id) AS paid_cents
      FROM commissions k JOIN companies c ON c.id = k.company_id JOIN orders o ON o.id = k.order_id ${st ? 'WHERE k.status = ?' : ''} ORDER BY k.id DESC`).all(...(st ? [st] : []));
    return { commissions: rows };
  }));

  // Rechnungsnummer vergeben – nur für abrechenbare Provisionen, nie doppelt
  admin.post('/commissions/:id/invoice', h((req) => {
    const out = db.tx(() => {
      const k = db.prepare('SELECT * FROM commissions WHERE id = ?').get(Number(req.params.id));
      if (!k) throw notFound();
      if (k.status !== 'abrechenbar') throw new HttpError(409, 'Rechnung nur für abrechenbare Provisionen (Durchführung und Zahlung beidseitig bestätigt)');
      if (k.invoice_number) throw new HttpError(409, 'Für diese Provision existiert bereits eine Rechnung');
      const n = Number(db.setting('invoice_counter')) + 1;
      db.prepare("UPDATE settings SET value = ? WHERE key = 'invoice_counter'").run(String(n));
      const number = `AMP-${new Date().getFullYear()}-${String(n).padStart(5, '0')}`;
      db.prepare("UPDATE commissions SET status = 'rechnung_erstellt', invoice_number = ?, invoiced_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(number, k.id);
      return number;
    });
    audit(req.user.id, 'invoice', 'commission', Number(req.params.id), out);
    return { invoice_number: out };
  }));

  // Tatsächlichen Zahlungseingang erfassen (manuell aus dem Kontoauszug)
  admin.post('/commissions/:id/payment', h((req) => {
    const b = req.body || {};
    db.tx(() => {
      const k = db.prepare('SELECT * FROM commissions WHERE id = ?').get(Number(req.params.id));
      if (!k) throw notFound();
      if (!['rechnung_erstellt', 'klaerung'].includes(k.status) || !k.invoice_number) throw new HttpError(409, 'Zahlungseingänge nur für Provisionen mit Rechnung');
      const amount = parseEuroToCentsSafe(b.amount);
      if (amount <= 0) throw bad('Betrag muss größer 0 sein');
      const day = str(b.received_on, 'Eingangsdatum', { max: 10 });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw bad('Eingangsdatum im Format JJJJ-MM-TT');
      db.prepare('INSERT INTO payments (commission_id, amount_cents, received_on, reference, recorded_by) VALUES (?,?,?,?,?)').run(k.id, amount, day, str(b.reference, 'Verwendungszweck', { max: 200, required: false }), req.user.id);
      const paid = db.prepare('SELECT SUM(amount_cents) AS s FROM payments WHERE commission_id = ?').get(k.id).s;
      if (k.status === 'rechnung_erstellt' && paid >= k.amount_cents + k.vat_cents) {
        db.prepare("UPDATE commissions SET status = 'bezahlt', updated_at = datetime('now') WHERE id = ?").run(k.id);
        const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(k.order_id);
        if (o.status === 'bestaetigt') setOrderStatus(o, 'abgeschlossen');
      }
    });
    audit(req.user.id, 'payment', 'commission', Number(req.params.id), String(b.amount));
    return { ok: true };
  }));

  admin.post('/commissions/:id/status', h((req) => {
    const b = req.body || {};
    const status = oneOf(b.status, { klaerung: 1, abrechenbar: 1, storniert: 1 }, 'Status');
    const note = str(b.note, 'Vermerk', { min: 3, max: 500 });
    const k = db.prepare('SELECT * FROM commissions WHERE id = ?').get(Number(req.params.id)); if (!k) throw notFound();
    const o = db.prepare('SELECT status FROM orders WHERE id = ?').get(k.order_id);
    if (status === 'abrechenbar' && (k.invoice_number || !['bestaetigt', 'abgeschlossen'].includes(o.status))) throw new HttpError(409, 'Abrechenbar nur bei bestätigtem Auftrag ohne bestehende Rechnung');
    if (status === 'storniert' && k.invoice_number) throw new HttpError(409, 'Bereits in Rechnung gestellt – bitte Gutschrift außerhalb erstellen und als Klärung vermerken');
    db.prepare("UPDATE commissions SET status = ?, note = ?, updated_at = datetime('now') WHERE id = ?").run(status, note, k.id);
    audit(req.user.id, 'commission_status', 'commission', k.id, status + ': ' + note);
    return { ok: true };
  }));

  admin.get('/settings', h(() => ({ commission_bp: Number(db.setting('commission_bp')), agency_vat_bp: Number(db.setting('agency_vat_bp')), commission_enabled: commissionOn(), signup_open: signupOpen() })));
  admin.post('/signup', h((req) => {
    const open = truthy((req.body || {}).open);
    db.prepare("UPDATE settings SET value = ? WHERE key = 'signup_open'").run(open ? '1' : '0');
    audit(req.user.id, 'signup', 'settings', null, open ? 'offen' : 'geschlossen');
    return { ok: true };
  }));
  admin.put('/settings', h((req) => {
    const b = req.body || {};
    const pct = String(b.commission_percent ?? '').replace(',', '.');
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(pct)) throw bad('Provisionssatz in Prozent, z. B. 15 oder 12,5');
    const bp = Math.round(Number(pct) * 100);
    if (bp < 0 || bp > 5000) throw bad('Provisionssatz zwischen 0 und 50 %');
    const vat = intIn(Number(b.agency_vat_bp), 'USt auf Provision', 0, 1900);
    if (![0, 1900].includes(vat)) throw bad('USt auf Provision: 19 % oder 0 % (Kleinunternehmer)');
    const old = db.setting('commission_bp');
    db.prepare("UPDATE settings SET value = ? WHERE key = 'commission_bp'").run(String(bp));
    db.prepare("UPDATE settings SET value = ? WHERE key = 'agency_vat_bp'").run(String(vat));
    if (b.commission_enabled !== undefined) db.prepare("UPDATE settings SET value = ? WHERE key = 'commission_enabled'").run(truthy(b.commission_enabled) ? '1' : '0');
    audit(req.user.id, 'settings', 'settings', null, `commission_bp ${old} → ${bp}, agency_vat_bp ${vat}, provision ${commissionOn() ? 'an' : 'aus'}`);
    return { ok: true, note: 'Gilt nur für künftig abgegebene Angebote. Bestehende Angebote und Aufträge behalten ihren gespeicherten Satz.' };
  }));

  // Partnerprogramm: Abo-Tarife, Rabattstaffel, Abos erfassen (bis es Online-Zahlung gibt)
  admin.get('/partner', h(() => {
    const users = db.prepare("SELECT u.id, u.name, u.email, u.role, u.company_name, u.ref_code, u.created_at FROM users u WHERE u.role IN ('betrieb','partner') ORDER BY u.id DESC LIMIT 500").all();
    return {
      plans: plans(), tiers: tiers(),
      users: users.map((u) => {
        const ref = db.prepare('SELECT r.referrer_id, x.name, x.role, x.company_name, x.id FROM referrals r JOIN users x ON x.id = r.referrer_id WHERE r.referred_id = ?').get(u.id);
        const counting = valuCounting(u.id);
        const sub = activeSub(u.id);
        return { id: u.id, name: displayName(u), email: u.email, role: u.role, ref_code: u.ref_code, referred_by: ref ? displayName(ref) : null,
          subscription: sub ? { id: sub.id, plan: sub.plan_name, plan_key: sub.plan_key, paid_at: sub.first_paid_at } : null, counting, pct: pctFor(counting),
          request: db.prepare("SELECT r.plan_key, r.created_at, p.name FROM abo_requests r JOIN abo_plans p ON p.key = r.plan_key WHERE r.user_id = ? AND r.status = 'offen'").get(u.id) || null };
      }),
    };
  }));
  admin.get('/valu', h(() => ({
    leads: db.prepare('SELECT l.*, u.name AS ref_name, u.company_name AS ref_company FROM valu_leads l LEFT JOIN users u ON u.id = l.referrer_id ORDER BY l.id DESC LIMIT 500').all()
      .map((l) => ({ ...l, abo: VALU_ABO[l.abo_type], rhythm_label: VALU_RHYTHM[l.rhythm], status_label: leadLabel(l), referrer: l.referrer_id ? (l.ref_company || l.ref_name) : null })),
  })));
  admin.post('/valu/:id', h((req) => {
    const l = db.prepare('SELECT * FROM valu_leads WHERE id = ?').get(Number(req.params.id)); if (!l) throw notFound();
    const action = oneOf(String((req.body || {}).action || ''), { aktiv: 1, bezahlt: 1, aktiv_bezahlt: 1, abgelehnt: 1, beendet: 1, neu: 1 }, 'Aktion');
    const set = { aktiv: ["status = 'aktiv'"], bezahlt: ["paid_at = COALESCE(paid_at, datetime('now'))"], aktiv_bezahlt: ["status = 'aktiv'", "paid_at = COALESCE(paid_at, datetime('now'))"], abgelehnt: ["status = 'abgelehnt'"], beendet: ["status = 'beendet'"], neu: ["status = 'neu'", 'paid_at = NULL'] }[action];
    if (action === 'bezahlt' && l.status !== 'aktiv') throw new HttpError(409, 'Erst das Abo als abgeschlossen markieren');
    db.prepare(`UPDATE valu_leads SET ${set.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(l.id);
    audit(req.user.id, 'valu_' + action, 'valu_lead', l.id);
    return { ok: true };
  }));
  admin.put('/partner/plans', h((req) => {
    const list = Array.isArray((req.body || {}).plans) ? req.body.plans : [];
    db.tx(() => {
      for (const p of list) {
        const key = oneOf(String(p.key), { abo1: 1, abo2: 1, abo3: 1 }, 'Tarif');
        const price = p.price === '' || p.price == null ? null : parseEuroToCentsSafe(String(p.price));
        const cur = db.prepare('SELECT tagline, features, min_term_months FROM abo_plans WHERE key = ?').get(key);
        // nicht gesendete Felder bleiben, wie sie sind
        const feats = p.features === undefined ? cur.features : JSON.stringify(String(p.features).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 10).map((x, i) => str(x, `Leistung ${i + 1}`, { max: 120 })));
        const term = p.min_term_months === undefined ? cur.min_term_months : p.min_term_months === '' || p.min_term_months == null ? null : intIn(String(p.min_term_months), 'Mindestlaufzeit (Monate)', 1, 36);
        const tagline = p.tagline === undefined ? cur.tagline : str(p.tagline, 'Kurzbeschreibung', { max: 200, required: false });
        db.prepare('UPDATE abo_plans SET name = ?, price_cents = ?, active = ?, tagline = ?, features = ?, min_term_months = ? WHERE key = ?').run(str(p.name, 'Name des Abos', { max: 60 }), price, truthy(p.active) ? 1 : 0, tagline, feats, term, key);
      }
    });
    audit(req.user.id, 'update', 'abo_plans', null);
    return { ok: true };
  }));
  admin.put('/partner/tiers', h((req) => {
    const raw = Array.isArray((req.body || {}).tiers) ? req.body.tiers : [];
    const t = raw.map((x, i) => ({ min: intIn(String(x.min), `Stufe ${i + 1}: ab Anzahl`, 1, 1000), pct: intIn(String(x.pct), `Stufe ${i + 1}: Rabatt in %`, 1, 100) })).sort((a, b) => a.min - b.min);
    if (!t.length || t.length > 8) throw bad('Bitte 1 bis 8 Stufen angeben');
    for (let i = 1; i < t.length; i++) { if (t[i].min === t[i - 1].min) throw bad('Jede Anzahl nur einmal'); if (t[i].pct < t[i - 1].pct) throw bad('Höhere Stufen brauchen mindestens so viel Rabatt wie niedrigere'); }
    db.prepare("UPDATE settings SET value = ? WHERE key = 'partner_tiers'").run(JSON.stringify(t));
    audit(req.user.id, 'update', 'partner_tiers', null, JSON.stringify(t));
    return { ok: true, tiers: t };
  }));
  admin.post('/users/:id/subscription', h((req) => {
    const u = db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('betrieb','partner')").get(Number(req.params.id));
    if (!u) throw notFound();
    const b = req.body || {};
    const action = oneOf(String(b.action || ''), { start: 1, paid: 1, end: 1 }, 'Aktion');
    const sub = activeSub(u.id);
    if (action === 'start') {
      if (sub) throw new HttpError(409, 'Es gibt schon ein aktives Abo');
      const key = oneOf(String(b.plan_key || ''), { abo1: 1, abo2: 1, abo3: 1 }, 'Tarif');
      db.prepare("INSERT INTO subscriptions (user_id, plan_key, status, first_paid_at) VALUES (?, ?, 'aktiv', ?)").run(u.id, key, truthy(b.paid) ? new Date().toISOString().slice(0, 19).replace('T', ' ') : null);
      db.prepare("UPDATE abo_requests SET status = 'erledigt' WHERE user_id = ? AND status = 'offen'").run(u.id);
    } else if (action === 'paid') {
      if (!sub) throw new HttpError(409, 'Kein aktives Abo');
      db.prepare("UPDATE subscriptions SET first_paid_at = COALESCE(first_paid_at, datetime('now')) WHERE id = ?").run(sub.id);
    } else {
      if (!sub) throw new HttpError(409, 'Kein aktives Abo');
      db.prepare("UPDATE subscriptions SET status = 'beendet', ended_at = datetime('now') WHERE id = ?").run(sub.id);
    }
    // Offene Angebote wurden mit dem alten Satz gerechnet und gelten nach dem Wechsel nicht mehr
    const comp = db.prepare('SELECT * FROM companies WHERE user_id = ?').get(u.id);
    if (safe && comp && commissionOn()) for (const f of db.prepare("SELECT o.id, o.commission_bp, r.id AS rid, r.customer_id FROM offers o JOIN requests r ON r.id = o.request_id WHERE o.company_id = ? AND o.status = 'offen'").all(comp.id)) {
      if (hasAbo(comp) === (f.commission_bp === 0)) continue;
      db.prepare("UPDATE offers SET status = 'zurueckgezogen' WHERE id = ?").run(f.id);
      notify(f.customer_id, 'angebot_zurueckgezogen', 'Angebot zurückgezogen', `${comp.name} muss sein Angebot neu berechnen.`, '#/anfrage/' + f.rid);
      notify(u.id, 'angebot_zurueckgezogen', 'Bitte Angebot neu abgeben', 'Durch die Abo-Änderung gilt dein altes Angebot nicht mehr.', '#/job/' + f.rid);
    }
    audit(req.user.id, 'subscription_' + action, 'user', u.id, String(b.plan_key || ''));
    if (action === 'start') notify(u.id, 'abo', 'Dein Abo ist freigeschaltet', 'Die Agentur hat dein MHL-Abo aktiviert.', u.role === 'partner' ? '#/partnerbereich' : '#/auftritt?seite=abo');
    if (action === 'end') notify(u.id, 'abo', 'Dein Abo wurde beendet', 'Die Agentur hat dein MHL-Abo beendet.', '#/abos');
    return { ok: true };
  }));
  admin.get('/custom-services', h(() => {
    const companies = db.prepare('SELECT services FROM companies').all().map((c) => { try { return JSON.parse(c.services); } catch { return []; } });
    return { services: db.prepare('SELECT cs.*, u.email AS creator_email, u.name AS creator_name FROM custom_services cs LEFT JOIN users u ON u.id = cs.created_by ORDER BY cs.id DESC').all()
      .map((r) => ({ ...r, hidden: !!r.hidden, used_by: companies.filter((l) => l.includes(r.key)).length })) };
  }));
  admin.post('/custom-services/:key', h((req) => {
    const r = db.prepare('SELECT * FROM custom_services WHERE key = ?').get(String(req.params.key));
    if (!r) throw new HttpError(404, 'Leistung nicht gefunden');
    const b = req.body || {};
    if (b.label !== undefined) {
      const label = str(b.label, 'Bezeichnung', { min: 3, max: 40 }).replace(/\s+/g, ' ');
      const norm = normLabel(label);
      const clash = db.prepare('SELECT 1 FROM custom_services WHERE norm = ? AND key <> ?').get(norm, r.key) || Object.values(C.SERVICES).some((v) => normLabel(v) === norm);
      if (clash) throw new HttpError(409, 'Diese Bezeichnung gibt es schon');
      db.prepare('UPDATE custom_services SET label = ?, norm = ? WHERE key = ?').run(label, norm, r.key);
    }
    if (b.area !== undefined) db.prepare('UPDATE custom_services SET area = ? WHERE key = ?').run(oneOf(b.area, { pflege: 1, lack: 1 }, 'Bereich'), r.key);
    if (b.hidden !== undefined) db.prepare('UPDATE custom_services SET hidden = ? WHERE key = ?').run(truthy(b.hidden) ? 1 : 0, r.key);
    audit(req.user.id, 'update', 'custom_service', r.id, JSON.stringify(b).slice(0, 200));
    return { ok: true };
  }));
  admin.get('/audit', h(() => ({ audit: db.prepare('SELECT a.*, u.email FROM audit a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 300').all() })));

  admin.get('/export/commissions.csv', (req, res, next) => {
    try {
      const rows = db.prepare(`SELECT k.id, k.invoice_number, k.invoiced_at, k.status, c.name AS betrieb, c.street, c.plz, c.city, k.order_id, k.net_cents, k.rate_bp, k.amount_cents, k.vat_bp, k.vat_cents,
        (SELECT COALESCE(SUM(amount_cents),0) FROM payments p WHERE p.commission_id = k.id) AS paid_cents, k.note
        FROM commissions k JOIN companies c ON c.id = k.company_id ORDER BY k.id`).all();
      const eur = (c) => (c / 100).toFixed(2).replace('.', ',');
      const esc = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
      const head = ['Provision-ID', 'Rechnungsnummer', 'Rechnungsdatum', 'Status', 'Betrieb', 'Straße', 'PLZ', 'Ort', 'Auftrag', 'Berechnet auf €', 'Satz %', 'Vermittlung netto €', 'USt %', 'USt €', 'Vermittlung brutto €', 'Zahlungseingang €', 'Offen €', 'Vermerk'];
      const lines = rows.map((r) => [r.id, r.invoice_number, r.invoiced_at, C.COMMISSION_STATUS[r.status], r.betrieb, r.street, r.plz, r.city, r.order_id, eur(r.net_cents), (r.rate_bp / 100).toFixed(2).replace('.', ','), eur(r.amount_cents), (r.vat_bp / 100).toFixed(0), eur(r.vat_cents), eur(r.amount_cents + r.vat_cents), eur(r.paid_cents), eur(['storniert', 'voraussichtlich'].includes(r.status) ? 0 : r.amount_cents + r.vat_cents - r.paid_cents), r.note].map(esc).join(';'));
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="provisionen.csv"' });
      res.send('﻿' + [head.map(esc).join(';'), ...lines].join('\r\n'));
    } catch (e) { next(e); }
  });

  app.use('/api/admin', admin);

  // ---------- Frontend ----------
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    index: 'index.html', maxAge: '1h',
    // Seite, Skripte und Stile jedes Mal kurz prüfen (304, wenn unverändert), damit Änderungen sofort ankommen
    setHeaders: (res, file) => { if (/\.(html|js|css)$/.test(file)) res.set('Cache-Control', 'no-cache'); },
  }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannte Schnittstelle' }));
  app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

  // ---------- Fehler ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Datei ist größer als 8 MB' : err.code === 'LIMIT_FILE_COUNT' ? 'Höchstens 8 Dateien auf einmal' : 'Upload fehlgeschlagen';
      return res.status(400).json({ error: msg });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Ungültige Daten' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Daten zu groß' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 && !(err instanceof HttpError) ? 'Interner Fehler. Bitte später erneut versuchen.' : err.message });
  });

  app.locals.db = db;
  // Löschfrist: Anfragen ohne Auftrag werden 6 Monate nach der letzten Änderung geleert (Beschreibung, Ort, Anschrift, Fotos)
  const cleanup = () => {
    const old = db.prepare("SELECT r.id FROM requests r WHERE r.updated_at < datetime('now','-6 months') AND (r.plz <> '' OR r.description <> '' OR r.address_private <> '') AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.request_id = r.id) LIMIT 200").all();
    for (const { id } of old) {
      const files = db.prepare('SELECT id FROM files WHERE request_id = ?').all(id);
      db.tx(() => {
        db.prepare("UPDATE offers SET status = 'zurueckgezogen' WHERE request_id = ? AND status = 'offen'").run(id);
        db.prepare("UPDATE requests SET status = 'zurueckgezogen', description = '', plz = '', city = '', address_private = '', lat = NULL, lng = NULL WHERE id = ?").run(id);
        db.prepare('DELETE FROM files WHERE request_id = ?').run(id);
      });
      for (const f of files) { const p = filePath(uploadDir, f.id); if (p) fs.rmSync(p, { force: true }); }
      audit(null, 'loeschfrist', 'request', id);
    }
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    db.prepare('DELETE FROM password_resets WHERE expires_at < ?').run(Date.now());
    db.prepare("DELETE FROM notifications WHERE created_at < datetime('now','-12 months')").run();
  };
  app.locals.tick = async () => { try { cleanup(); } catch (e) { console.error('Löschfrist:', e.message); } await pay.tick(); };
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const { mailerFromEnv } = require('./mailer');
  const { paymentsFromEnv, ensureWebhook } = require('./stripe-client');
  const payments = paymentsFromEnv();
  const app = createApp({ dataDir: process.env.DATA_DIR, secureCookies: process.env.SECURE_COOKIES === '1', adminDeviceLock: process.env.ADMIN_DEVICE_LOCK === '1', seedGeo: true, mailer: mailerFromEnv(), payments, securePay: true });
  const tick = () => app.locals.tick().catch((e) => console.error('Regelmäßige Aufgabe:', e.message));
  setTimeout(tick, 60000); setInterval(tick, 3600e3);
  app.listen(port, () => console.log(`MHL Agentur läuft auf http://localhost:${port}`));
  if (payments) ensureWebhook(payments, app.locals.db).then(() => console.log(`Online-Zahlung ist an (${payments.mode === 'live' ? 'echtes Geld' : 'Testmodus'}).`)).catch((e) => console.error('Online-Zahlung ist aus. Stripe meldet:', e.message));
}

module.exports = { createApp };
