'use strict';
// Mailversand über SMTP. Aktiv nur, wenn alle Pflichtangaben gesetzt sind:
// SMTP_HOST, MAIL_FROM, PUBLIC_URL (dazu meist SMTP_PORT, SMTP_USER, SMTP_PASS). Zugangsdaten nie ins Repository schreiben.
function mailerFromEnv(env = process.env) {
  // Bei Render ist die eigene Adresse als RENDER_EXTERNAL_URL bekannt, solange keine Domain eingetragen ist
  env = { ...env, PUBLIC_URL: env.PUBLIC_URL || env.RENDER_EXTERNAL_URL };
  if (env.SMTP_USER && !env.SMTP_PASS) { console.warn('Mailversand ist aus. Es fehlt: SMTP_PASS'); return null; }
  const missing = ['SMTP_HOST', 'MAIL_FROM', 'PUBLIC_URL'].filter((k) => !env[k]);
  if (!env.SMTP_HOST && !env.MAIL_FROM) return null;
  if (missing.length) { console.warn('Mailversand ist aus. Es fehlt: ' + missing.join(', ')); return null; }
  const baseUrl = env.PUBLIC_URL.replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) { console.warn('Mailversand ist aus. PUBLIC_URL muss mit https:// beginnen'); return null; }
  const port = Number(env.SMTP_PORT || 587);
  const transport = require('nodemailer').createTransport({
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465 && env.SMTP_INSECURE !== '1',
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } : undefined,
  });
  return { baseUrl, send: ({ to, subject, text }) => transport.sendMail({ from: env.MAIL_FROM, to, subject, text }) };
}
module.exports = { mailerFromEnv };
