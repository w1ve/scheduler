/** Global API: /api/* */
import { Hono } from 'hono';
import {
  fail, invalid, first, all, run, stmt, now, readBody, clean, isEmail, isUniqueError, clientIp,
  LANGUAGES, isReserved, HttpError,
} from '../db.js';
import { randomToken, sha256hex } from '../auth.js';
import { enforce, LIMITS } from '../limits.js';
import { containsProfanity } from '../moderation.js';
import { parseLogoDataUrl } from '../sanitize.js';
import { sendMail } from '../mail.js';
import { welcomeSuperAdmin } from '../emails.js';
import { ownerApp } from './owner.js';

export const globalApp = new Hono();

globalApp.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message, ...err.extra }, err.status);
  }
  console.error('[error]', err?.stack ?? err);
  return c.json({ error: 'server_error', message: 'Something went wrong.' }, 500);
});

const CALL_RE = /^[A-Z0-9]{3,12}$/;
const OPERATOR_CALL_RE = /^[A-Z0-9/]{3,15}$/;

globalApp.get('/api/health', (c) => c.json({ ok: true, now: now() }));

globalApp.get('/api/clubs/check', async (c) => {
  const callsign = String(c.req.query('callsign') ?? '').trim().toUpperCase();
  const valid = CALL_RE.test(callsign) && !isReserved(callsign);
  let available = false;
  if (valid) available = !(await first(c.env, 'SELECT 1 AS x FROM clubs WHERE callsign = ?', callsign));
  return c.json({ callsign, valid, available });
});

globalApp.post('/api/clubs', async (c) => {
  const env = c.env;
  const ip = clientIp(c.req.raw);
  // Without a working mail setup the new super admin would never get the
  // setup link, leaving a club nobody can sign in to. Refuse until it exists.
  if (env.MAIL_ENABLED !== 'false' && !env.MAILGUN_API_KEY) {
    return c.json(
      {
        error: 'mail_not_configured',
        message: 'New sign-ups are paused while email is being set up. Please try again soon.',
      },
      503
    );
  }
  await enforce(env, `create-club:${ip}`, LIMITS.createClub);
  const b = await readBody(c);

  const clubName = clean(b.clubName);
  if (clubName.length < 2 || clubName.length > 80) invalid('clubName', 'Club name must be 2 to 80 characters.');
  const callsign = String(b.callsign ?? '').trim().toUpperCase();
  if (!CALL_RE.test(callsign) || isReserved(callsign)) {
    invalid('callsign', 'Use 3 to 12 letters or digits that are not a reserved word.');
  }
  const location = clean(b.location);
  if (location.length > 80) invalid('location', 'Location can be at most 80 characters.');
  const clubEmail = String(b.clubEmail ?? '').trim();
  if (!isEmail(clubEmail)) invalid('clubEmail', 'Enter a valid club email address.');
  const firstName = clean(b.adminFirstName);
  if (!firstName || firstName.length > 50) invalid('adminFirstName', 'First name is required (50 characters at most).');
  const lastName = clean(b.adminLastName);
  if (!lastName || lastName.length > 50) invalid('adminLastName', 'Last name is required (50 characters at most).');
  const adminCallsign = String(b.adminCallsign ?? '').trim().toUpperCase();
  if (!OPERATOR_CALL_RE.test(adminCallsign)) invalid('adminCallsign', 'Enter your callsign.');
  const adminEmail = String(b.adminEmail ?? '').trim();
  if (!isEmail(adminEmail)) invalid('adminEmail', 'Enter a valid email address.');
  const language = b.language === undefined || b.language === '' ? 'en' : b.language;
  if (!LANGUAGES.includes(language)) invalid('language', 'Unsupported language.');
  let logo = null;
  if (b.logo !== undefined && b.logo !== null && b.logo !== '') {
    logo = parseLogoDataUrl(b.logo);
    if (!logo) invalid('logo', 'The logo must be a PNG image of at most 300 KB.');
  }
  if (b.acceptTerms !== true) invalid('acceptTerms', 'You must accept the terms.');

  if ([clubName, location, firstName, lastName].some(containsProfanity)) {
    fail(400, 'offensive', 'Please remove the offensive language.');
  }

  if (await first(env, 'SELECT 1 AS x FROM clubs WHERE callsign = ?', callsign)) {
    fail(409, 'callsign_taken', 'That callsign already has a scheduler.');
  }

  const t = now();
  let clubId;
  try {
    const r = await run(
      env,
      `INSERT INTO clubs (callsign, name, location, email, language, logo, logo_updated_at, created_at, created_ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      callsign, clubName, location, clubEmail, language,
      logo ? logo.buffer : null, logo ? t : null, t, ip
    );
    clubId = r.meta.last_row_id;
  } catch (err) {
    if (isUniqueError(err)) fail(409, 'callsign_taken', 'That callsign already has a scheduler.');
    throw err;
  }

  const token = randomToken();
  const tokenHash = await sha256hex(token);
  try {
    await env.DB.batch([
      stmt(
        env,
        `INSERT INTO users (club_id, callsign, first_name, last_name, email, password_hash, role, must_change_password, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, 'super_admin', 0, ?)`,
        clubId, adminCallsign, firstName, lastName, adminEmail, t
      ),
      stmt(
        env,
        `INSERT INTO login_tokens (token_hash, user_id, purpose, expires_at)
         VALUES (?, (SELECT id FROM users WHERE club_id = ? AND callsign = ?), 'setup', ?)`,
        tokenHash, clubId, adminCallsign, t + 7 * 86400
      ),
    ]);
  } catch (err) {
    await run(env, 'DELETE FROM clubs WHERE id = ?', clubId).catch(() => {});
    throw err;
  }

  const club = { id: clubId, callsign, name: clubName, language, hasLogo: !!logo };
  const msg = welcomeSuperAdmin(env, club, { first_name: firstName, callsign: adminCallsign }, token);
  const emailSent = await sendMail(env, { to: adminEmail, ...msg, tag: 'welcome', replyTo: undefined });

  const site = String(env.SITE_URL || 'https://scheduler.remote.radio').replace(/\/+$/, '');
  return c.json({ club: { callsign, name: clubName, url: `${site}/${callsign}` }, emailSent }, 201);
});

// ------------------------------------------------------------ site owner
globalApp.route('/api/owner', ownerApp);

// ------------------------------------------------------------ dev outbox
function requireDev(env) {
  if (env.DEV_MODE !== 'true') fail(404, 'not_found', 'Not found.');
}

globalApp.get('/api/dev/outbox', async (c) => {
  requireDev(c.env);
  const rows = await all(c.env, 'SELECT * FROM outbox ORDER BY id DESC LIMIT 200');
  return c.json({
    messages: rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      recipients: JSON.parse(r.recipients),
      subject: r.subject,
      html: r.html,
      text: r.text,
      tag: r.tag,
    })),
  });
});

globalApp.delete('/api/dev/outbox', async (c) => {
  requireDev(c.env);
  await run(c.env, 'DELETE FROM outbox');
  return c.json({ ok: true });
});
