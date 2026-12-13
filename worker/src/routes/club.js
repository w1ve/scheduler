/** Club API: /:club/api/* (docs/DESIGN.md section 6) */
import { Hono } from 'hono';
import {
  fail, invalid, first, all, run, stmt, now, readBody, clean, isEmail, isUniqueError, clientIp,
  LANGUAGES, HttpError,
} from '../db.js';
import {
  hashPassword, verifyPassword, verifyDummy, randomToken, sha256hex, tempPassword, createSession,
  sessionCookie, requireAuth, requireAdmin, readCookie, SESSION_COOKIE, shapeUser, isAdmin,
} from '../auth.js';
import { enforce, LIMITS } from '../limits.js';
import { containsProfanity } from '../moderation.js';
import { sanitizeHtml, htmlToText, parseLogoDataUrl } from '../sanitize.js';
import { parseLocation } from '../location.js';
import { isStatus, statusLabel } from '../statuses.js';
import { sendMail } from '../mail.js';
import { inviteEmail, resetLinkEmail } from '../emails.js';
import { bump, bumpAll, queueChange, hubStub } from '../hub.js';

const HOUR = 3600;
const DAY = 86400;
const MAX_RANGE = 62 * DAY;
const MAX_BLOCK_HOURS = 48;
const DESCRIPTION_MAX = 50;
const CONFIG_MAX = 512;
const HTML_MAX = 20000;
const CALL_RE = /^[A-Z0-9/]{3,15}$/;

export const clubApp = new Hono().basePath('/:club/api');

// ------------------------------------------------------------- shaping
const CLUB_COLS =
  'id, callsign, name, location, email, language, config_html, logo_updated_at, logo IS NOT NULL AS has_logo';

function shapeClub(club) {
  return {
    callsign: club.callsign,
    name: club.name,
    location: club.location,
    language: club.language,
    logoUrl: club.has_logo ? `/${club.callsign}/logo.png` : null,
    configHtml: club.config_html,
  };
}

const infoOf = (club) => ({
  id: club.id, callsign: club.callsign, name: club.name, language: club.language, hasLogo: !!club.has_logo,
});

function shapeRadio(r) {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    active: !!r.active,
    sortOrder: r.sort_order,
    kind: r.kind ?? 'station',
    status: r.status ?? null,
    statusUpdatedAt: r.status_updated_at ?? null,
    statusUpdatedBy: r.status_updated_by ?? null,
    config: r.config,
    location: r.location,
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
  };
}

function shapeReservation(r) {
  return {
    id: r.id,
    radioId: r.radio_id,
    userId: r.user_id,
    callsign: r.callsign,
    startUtc: r.start_utc,
    endUtc: r.end_utc,
    description: r.description ?? '',
  };
}

const offensive = () => fail(400, 'offensive', 'Please remove the offensive language.');
const notFound = (what = 'Not found.') => fail(404, 'not_found', what);

function paramId(c, name = 'id') {
  const id = Number(c.req.param(name));
  if (!Number.isInteger(id) || id < 1) notFound();
  return id;
}

// --------------------------------------------------------- club lookup
clubApp.use('*', async (c, next) => {
  const club = await first(
    c.env,
    `SELECT ${CLUB_COLS} FROM clubs WHERE callsign = ?`,
    String(c.req.param('club')).toUpperCase()
  );
  if (!club) fail(404, 'club_not_found', 'No scheduler with that name exists.');
  c.set('club', club);
  await next();
});

const auth = requireAuth();
const authNoGate = requireAuth({ gate: false });
const admin = requireAdmin();

// ----------------------------------------------------------- public
clubApp.get('/club', (c) => c.json({ club: shapeClub(c.get('club')) }));
clubApp.get('/health', (c) => c.json({ ok: true, now: now() }));

// Desktop feed (long poll through the club's Durable Object).
clubApp.get('/public/schedule', async (c) => {
  const club = c.get('club');
  const name = String(c.req.query('radio') ?? '').trim();
  if (!name || name.length > 60) fail(400, 'invalid_field', 'Provide a radio name.', { field: 'radio' });
  const findRadio = () =>
    first(c.env, "SELECT * FROM radios WHERE club_id = ? AND active = 1 AND kind = 'station' AND name = ? COLLATE NOCASE", club.id, name);
  let radio = await findRadio();
  if (!radio) fail(404, 'radio_not_found', 'No active radio has that name.');

  const hub = hubStub(c.env, club.id);
  const versionOf = async (id) => (await (await hub.fetch(`https://hub/version?radioId=${id}`)).json()).version;
  const since = c.req.query('since') ?? '';
  let version = await versionOf(radio.id);
  if (since && since === version) {
    const t = Date.now();
    const untilMidnight = DAY * 1000 - (t % (DAY * 1000)) + 500;
    const waitMs = Math.min(Number(c.env.FEED_WAIT_MS) || 25000, untilMidnight);
    const signal = c.req.raw.signal;
    try {
      const res = await hub.fetch(
        `https://hub/wait?radioId=${radio.id}&since=${encodeURIComponent(since)}&ms=${waitMs}`,
        { signal }
      );
      await res.json();
    } catch {
      if (signal?.aborted) return new Response(null, { status: 499 });
    }
    if (signal?.aborted) return new Response(null, { status: 499 });
    radio = await findRadio();
    if (!radio) fail(404, 'radio_not_found', 'No active radio has that name.');
    version = await versionOf(radio.id);
  }

  const nowUtc = now();
  const dayStartUtc = nowUtc - (nowUtc % DAY);
  const dayEndUtc = dayStartUtc + DAY;
  const rows = await all(
    c.env,
    `SELECT callsign, start_utc, end_utc, description FROM reservations
     WHERE radio_id = ? AND start_utc >= ? AND start_utc < ? ORDER BY start_utc`,
    radio.id, dayStartUtc, dayEndUtc
  );
  c.header('Cache-Control', 'no-store');
  return c.json({
    title: club.name,
    clubCallsign: club.callsign,
    radio: radio.name,
    version,
    status: radio.status ?? null,
    statusLabel: radio.status ? statusLabel(radio.status, club.language) : null,
    statusUpdatedAt: radio.status_updated_at ?? null,
    statusUpdatedBy: radio.status_updated_by ?? null,
    config: radio.config ?? '',
    latitude: radio.latitude ?? null,
    longitude: radio.longitude ?? null,
    nowUtc,
    dayStartUtc,
    dayEndUtc,
    reservations: rows.map((r) => ({
      callsign: r.callsign,
      startUtc: r.start_utc,
      endUtc: r.end_utc,
      description: r.description ?? '',
    })),
  });
});

// ---------------------------------------------------------- session
async function findLoginUsers(env, club, login) {
  const text = String(login ?? '').trim();
  if (!text || text.length > 254) return [];
  const byCall = await all(env, 'SELECT * FROM users WHERE club_id = ? AND callsign = ?', club.id, text.toUpperCase());
  if (byCall.length) return byCall;
  if (text.includes('@')) {
    return all(env, 'SELECT * FROM users WHERE club_id = ? AND lower(email) = lower(?) ORDER BY id', club.id, text);
  }
  return [];
}

clubApp.post('/login', async (c) => {
  const club = c.get('club');
  await enforce(c.env, `login:${club.callsign}:${clientIp(c.req.raw)}`, LIMITS.login);
  const b = await readBody(c);
  const password = typeof b.password === 'string' ? b.password : '';
  const candidates = await findLoginUsers(c.env, club, b.login);
  let matched = null;
  for (const u of candidates) {
    if (u.password_hash && (await verifyPassword(password, u.password_hash))) {
      matched = u;
      break;
    }
  }
  if (!candidates.length || (!matched && candidates.every((u) => !u.password_hash))) await verifyDummy(password);
  if (!matched) fail(401, 'bad_credentials', 'Callsign, email or password is incorrect.');
  c.header('Set-Cookie', await createSession(c.env, club, matched.id, false), { append: true });
  return c.json({ user: shapeUser(matched) });
});

clubApp.post('/token-login', async (c) => {
  const club = c.get('club');
  const b = await readBody(c);
  const token = typeof b.token === 'string' ? b.token.trim() : '';
  if (!token || token.length > 200) fail(400, 'invalid_token', 'This link is not valid any more.');
  const hash = await sha256hex(token);
  const row = await first(
    c.env,
    `SELECT t.user_id, t.expires_at, t.used_at, u.* FROM login_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ? AND u.club_id = ?`,
    hash, club.id
  );
  if (!row || row.used_at || row.expires_at <= now()) fail(400, 'invalid_token', 'This link is not valid any more.');
  // Single use: only one request can flip used_at from NULL.
  const claimed = await run(c.env, 'UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL', now(), hash);
  if (claimed.meta.changes !== 1) fail(400, 'invalid_token', 'This link is not valid any more.');
  c.header('Set-Cookie', await createSession(c.env, club, row.user_id, true), { append: true });
  return c.json({ user: shapeUser(row), canSetPassword: true });
});

clubApp.post('/forgot', async (c) => {
  const club = c.get('club');
  await enforce(c.env, `forgot:${clientIp(c.req.raw)}`, LIMITS.forgot);
  const b = await readBody(c);
  const users = await findLoginUsers(c.env, club, b.login);
  for (const user of users) {
    if (!user.email) continue;
    const token = randomToken();
    await run(
      c.env,
      `INSERT INTO login_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, 'reset', ?)`,
      await sha256hex(token), user.id, now() + 3600
    );
    const msg = resetLinkEmail(c.env, infoOf(club), user, token);
    await sendMail(c.env, { to: user.email, ...msg, tag: 'reset-link', replyTo: await clubEmail(c.env, club) });
  }
  return c.json({ ok: true });
});

const clubEmail = async (env, club) => (await first(env, 'SELECT email FROM clubs WHERE id = ?', club.id))?.email;

clubApp.post('/logout', async (c) => {
  const club = c.get('club');
  const token = readCookie(c.req.raw, SESSION_COOKIE);
  if (token) await run(c.env, 'DELETE FROM sessions WHERE token_hash = ?', await sha256hex(token));
  c.header('Set-Cookie', sessionCookie(c.env, club, '', 0), { append: true });
  return c.json({ ok: true });
});

clubApp.get('/me', authNoGate, (c) =>
  c.json({ user: shapeUser(c.get('user')), canSetPassword: c.get('session').canSetPassword })
);

clubApp.patch('/me/password', authNoGate, async (c) => {
  const user = c.get('user');
  const session = c.get('session');
  await enforce(c.env, `password:${user.id}`, LIMITS.password);
  const b = await readBody(c);
  const next = typeof b.newPassword === 'string' ? b.newPassword : '';
  if (next.length < 8) fail(400, 'password_too_short', 'The password must be at least 8 characters.');
  if (next.toUpperCase() === user.callsign.toUpperCase()) {
    fail(400, 'password_is_callsign', 'The password cannot be your callsign.');
  }
  if (!session.canSetPassword) {
    const current = typeof b.currentPassword === 'string' ? b.currentPassword : '';
    if (!user.password_hash || !(await verifyPassword(current, user.password_hash))) {
      fail(401, 'wrong_password', 'Your current password is incorrect.');
    }
  }
  if (user.password_hash && (await verifyPassword(next, user.password_hash))) {
    fail(400, 'password_unchanged', 'Choose a password different from the current one.');
  }
  await env_batch(c, [
    stmt(c.env, 'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', await hashPassword(next), user.id),
    stmt(c.env, 'UPDATE sessions SET can_set_password = 0 WHERE token_hash = ?', session.hash),
    stmt(c.env, 'DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', user.id, session.hash),
  ]);
  const fresh = await first(c.env, 'SELECT * FROM users WHERE id = ?', user.id);
  return c.json({ ok: true, user: shapeUser(fresh) });
});

const env_batch = (c, statements) => c.env.DB.batch(statements);

// ------------------------------------------------------ club details
clubApp.patch('/club', auth, admin, async (c) => {
  const club = c.get('club');
  const b = await readBody(c);
  const sets = [];
  const vals = [];
  if (b.name !== undefined) {
    const name = clean(b.name);
    if (name.length < 2 || name.length > 80) invalid('name', 'Club name must be 2 to 80 characters.');
    if (containsProfanity(name)) offensive();
    sets.push('name = ?'); vals.push(name);
  }
  if (b.location !== undefined) {
    const location = clean(b.location);
    if (location.length > 80) invalid('location', 'Location can be at most 80 characters.');
    if (containsProfanity(location)) offensive();
    sets.push('location = ?'); vals.push(location);
  }
  if (b.email !== undefined) {
    const email = String(b.email ?? '').trim();
    if (!isEmail(email)) invalid('email', 'Enter a valid email address.');
    sets.push('email = ?'); vals.push(email);
  }
  if (b.language !== undefined) {
    if (!LANGUAGES.includes(b.language)) invalid('language', 'Unsupported language.');
    sets.push('language = ?'); vals.push(b.language);
  }
  if (b.configHtml !== undefined) {
    const raw = typeof b.configHtml === 'string' ? b.configHtml : '';
    if (raw.length > HTML_MAX) invalid('configHtml', `The page can be at most ${HTML_MAX} characters.`);
    if (containsProfanity(htmlToText(raw))) offensive();
    sets.push('config_html = ?'); vals.push(sanitizeHtml(raw));
  }
  if (b.logo !== undefined) {
    if (b.logo === null) {
      sets.push('logo = NULL', 'logo_updated_at = NULL');
    } else {
      const logo = parseLogoDataUrl(b.logo);
      if (!logo) invalid('logo', 'The logo must be a PNG image of at most 300 KB.');
      sets.push('logo = ?', 'logo_updated_at = ?'); vals.push(logo.buffer, now());
    }
  }
  if (sets.length) await run(c.env, `UPDATE clubs SET ${sets.join(', ')} WHERE id = ?`, ...vals, club.id);
  const fresh = await first(c.env, `SELECT ${CLUB_COLS} FROM clubs WHERE id = ?`, club.id);
  if (b.name !== undefined || b.language !== undefined) await bumpAll(c.env, club.id); // feed title and label
  return c.json({ club: shapeClub(fresh) });
});

clubApp.delete('/club', auth, async (c) => {
  const club = c.get('club');
  if (c.get('user').role !== 'super_admin') fail(403, 'forbidden', 'Only the super admin can delete the scheduler.');
  const b = await readBody(c);
  if (String(b.confirm ?? '').trim().toUpperCase() !== club.callsign) {
    invalid('confirm', 'Type the callsign of the scheduler to confirm.');
  }
  await run(c.env, 'DELETE FROM clubs WHERE id = ?', club.id); // cascades to everything else
  await bumpAll(c.env, club.id);
  c.header('Set-Cookie', sessionCookie(c.env, club, '', 0), { append: true });
  return c.json({ ok: true });
});

// ------------------------------------------------------------ people
const roleRank = "CASE role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END";

function shapeUserRow(u) {
  return { ...shapeUser(u), createdAt: u.created_at, reservationCount: u.reservation_count ?? 0 };
}

/** Admins manage operators only; the super admin manages everyone. */
function assertCanManage(actor, target) {
  if (target.role !== 'user' && actor.role !== 'super_admin') {
    fail(403, 'forbidden', 'Only the super admin can manage administrators.');
  }
}

async function loadTarget(c) {
  const target = await first(c.env, 'SELECT * FROM users WHERE id = ? AND club_id = ?', paramId(c), c.get('club').id);
  if (!target) notFound('User not found.');
  return target;
}

function validateName(value, field) {
  const v = clean(value);
  if (!v || v.length > 50) invalid(field, 'Names are required and can be at most 50 characters.');
  if (containsProfanity(v)) offensive();
  return v;
}

clubApp.get('/users', auth, admin, async (c) => {
  const rows = await all(
    c.env,
    `SELECT u.*, (SELECT COUNT(*) FROM reservations r WHERE r.user_id = u.id) AS reservation_count
     FROM users u WHERE u.club_id = ? ORDER BY ${roleRank}, u.callsign`,
    c.get('club').id
  );
  return c.json({ users: rows.map(shapeUserRow) });
});

clubApp.post('/users', auth, admin, async (c) => {
  const club = c.get('club');
  const actor = c.get('user');
  const b = await readBody(c);
  const role = b.role;
  if (role !== 'admin' && role !== 'user') invalid('role', 'Role must be admin or user.');
  if (role === 'admin' && actor.role !== 'super_admin') {
    fail(403, 'forbidden', 'Only the super admin can add administrators.');
  }
  await enforce(c.env, `invite:${club.id}`, LIMITS.invite);
  const callsign = String(b.callsign ?? '').trim().toUpperCase();
  if (!CALL_RE.test(callsign)) invalid('callsign', 'Enter a valid callsign.');
  const firstName = validateName(b.firstName, 'firstName');
  const lastName = validateName(b.lastName, 'lastName');
  const email = String(b.email ?? '').trim();
  if (!isEmail(email)) invalid('email', 'Enter a valid email address.');

  const password = tempPassword();
  let id;
  try {
    const r = await run(
      c.env,
      `INSERT INTO users (club_id, callsign, first_name, last_name, email, password_hash, role, must_change_password, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      club.id, callsign, firstName, lastName, email, await hashPassword(password), role, now()
    );
    id = r.meta.last_row_id;
  } catch (err) {
    if (isUniqueError(err)) fail(409, 'callsign_taken', 'That callsign already has an account here.');
    throw err;
  }
  const user = await first(c.env, 'SELECT * FROM users WHERE id = ?', id);
  const msg = inviteEmail(
    c.env, infoOf(club), role === 'admin' ? 'invite_admin' : 'invite_user', user,
    `${actor.first_name} ${actor.last_name} (${actor.callsign})`, password
  );
  const emailSent = await sendMail(c.env, { to: email, ...msg, tag: 'invite', replyTo: await clubEmail(c.env, club) });
  return c.json({ user: shapeUserRow(user), emailSent }, 201);
});

clubApp.patch('/users/:id', auth, admin, async (c) => {
  const actor = c.get('user');
  const target = await loadTarget(c);
  assertCanManage(actor, target);
  const b = await readBody(c);
  const sets = [];
  const vals = [];
  if (b.firstName !== undefined) { sets.push('first_name = ?'); vals.push(validateName(b.firstName, 'firstName')); }
  if (b.lastName !== undefined) { sets.push('last_name = ?'); vals.push(validateName(b.lastName, 'lastName')); }
  if (b.email !== undefined) {
    const email = String(b.email ?? '').trim();
    if (!isEmail(email)) invalid('email', 'Enter a valid email address.');
    sets.push('email = ?'); vals.push(email);
  }
  if (b.role !== undefined && b.role !== target.role) {
    if (actor.role !== 'super_admin' || target.role === 'super_admin') {
      fail(403, 'forbidden', 'That role cannot be changed.');
    }
    if (b.role !== 'admin' && b.role !== 'user') invalid('role', 'Role must be admin or user.');
    sets.push('role = ?'); vals.push(b.role);
  }
  if (sets.length) await run(c.env, `UPDATE users SET ${sets.join(', ')} WHERE id = ?`, ...vals, target.id);
  const fresh = await first(c.env, 'SELECT * FROM users WHERE id = ?', target.id);
  return c.json({ user: shapeUserRow(fresh) });
});

clubApp.post('/users/:id/reset-password', auth, admin, async (c) => {
  const club = c.get('club');
  const actor = c.get('user');
  const target = await loadTarget(c);
  assertCanManage(actor, target);
  if (target.role === 'super_admin') {
    fail(403, 'forbidden', 'The super admin signs in with an emailed link instead.');
  }
  await enforce(c.env, `invite:${club.id}`, LIMITS.invite);
  const password = tempPassword();
  await env_batch(c, [
    stmt(c.env, 'UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', await hashPassword(password), target.id),
    stmt(c.env, 'DELETE FROM sessions WHERE user_id = ?', target.id),
  ]);
  const msg = inviteEmail(
    c.env, infoOf(club), 'reset_password', target, `${actor.first_name} ${actor.last_name} (${actor.callsign})`, password
  );
  const emailSent = await sendMail(c.env, { to: target.email, ...msg, tag: 'password-reset', replyTo: await clubEmail(c.env, club) });
  return c.json({ ok: true, emailSent });
});

clubApp.delete('/users/:id', auth, admin, async (c) => {
  const club = c.get('club');
  const actor = c.get('user');
  const target = await loadTarget(c);
  if (target.role === 'super_admin') fail(403, 'forbidden', 'The super admin cannot be deleted.');
  if (target.id === actor.id) fail(400, 'cannot_delete_self', 'You cannot delete yourself.');
  assertCanManage(actor, target);
  await run(c.env, 'DELETE FROM users WHERE id = ?', target.id); // sessions and reservations cascade
  await bumpAll(c.env, club.id);
  return c.json({ ok: true });
});

// ------------------------------------------------------------ radios
clubApp.get('/radios', auth, async (c) => {
  const club = c.get('club');
  const wantAll = c.req.query('all') === '1';
  if (wantAll && !isAdmin(c.get('user'))) fail(403, 'forbidden', 'Administrator access required.');
  const rows = await all(
    c.env,
    `SELECT * FROM radios WHERE club_id = ? ${wantAll ? '' : 'AND active = 1'} ORDER BY kind DESC, sort_order, name`,
    club.id
  );
  return c.json({ radios: rows.map(shapeRadio) });
});

function radioText(value, field, max) {
  const v = clean(value);
  if (v.length > max) invalid(field, `${field} can be at most ${max} characters.`);
  if (containsProfanity(v)) offensive();
  return v;
}

const radioNameTaken = (env, clubId, name, exceptId = 0) =>
  first(env, 'SELECT 1 AS x FROM radios WHERE club_id = ? AND lower(name) = lower(?) AND id <> ?', clubId, name, exceptId);

/** A club callsign: letters, digits and '/', stored upper case. */
const CLUB_CALL_RE = /^(?=[A-Z0-9/]*[A-Z])(?:[A-Z0-9]{1,4}[0-9][A-Z0-9]{0,6}(?:\/[A-Z0-9]{1,4})?|[A-Z0-9]{1,4}\/[A-Z0-9]{1,4}[0-9][A-Z0-9]{0,6})$/;

function resourceName(kind, value) {
  if (kind === 'callsign') {
    const call = clean(value).toUpperCase();
    if (!CLUB_CALL_RE.test(call)) invalid('callsign', 'Enter a valid callsign, such as W1AW or VE1/W1AW.');
    return call;
  }
  const name = radioText(value, 'name', 40);
  if (!name) invalid('name', 'A radio name is required.');
  return name;
}

clubApp.post('/radios', auth, admin, async (c) => {
  const club = c.get('club');
  const b = await readBody(c);
  const kind = b.kind === undefined ? 'station' : b.kind;
  if (kind !== 'station' && kind !== 'callsign') invalid('kind', 'Kind must be station or callsign.');
  const name = resourceName(kind, b.name);
  const description = radioText(b.description ?? '', 'description', 200);
  if (await radioNameTaken(c.env, club.id, name)) fail(409, 'radio_exists', 'A radio with that name already exists.');
  const max = await first(c.env, 'SELECT COALESCE(MAX(sort_order), 0) AS m FROM radios WHERE club_id = ?', club.id);
  let id;
  try {
    const r = await run(
      c.env,
      'INSERT INTO radios (club_id, name, description, sort_order, created_at, kind) VALUES (?, ?, ?, ?, ?, ?)',
      club.id, name, description, max.m + 1, now(), kind
    );
    id = r.meta.last_row_id;
  } catch (err) {
    if (isUniqueError(err)) fail(409, 'radio_exists', 'A radio with that name already exists.');
    throw err;
  }
  const radio = await first(c.env, 'SELECT * FROM radios WHERE id = ?', id);
  return c.json({ radio: shapeRadio(radio) }, 201);
});

async function loadRadio(c) {
  const radio = await first(c.env, 'SELECT * FROM radios WHERE id = ? AND club_id = ?', paramId(c), c.get('club').id);
  if (!radio) fail(404, 'radio_not_found', 'That radio does not exist.');
  return radio;
}

clubApp.patch('/radios/:id', auth, admin, async (c) => {
  const club = c.get('club');
  const radio = await loadRadio(c);
  const b = await readBody(c);
  const sets = [];
  const vals = [];
  const isCall = radio.kind === 'callsign';
  if (isCall && (b.config !== undefined || b.location !== undefined)) {
    invalid(b.config !== undefined ? 'config' : 'location', 'Club callsigns have no station configuration or location.');
  }
  if (b.name !== undefined) {
    const name = resourceName(radio.kind, b.name);
    if (await radioNameTaken(c.env, club.id, name, radio.id)) fail(409, 'radio_exists', 'A radio with that name already exists.');
    sets.push('name = ?'); vals.push(name);
  }
  if (b.description !== undefined) { sets.push('description = ?'); vals.push(radioText(b.description, 'description', 200)); }
  if (b.active !== undefined) { sets.push('active = ?'); vals.push(b.active ? 1 : 0); }
  if (b.config !== undefined) {
    const config = clean(String(b.config ?? ''));
    if (config.length > CONFIG_MAX) fail(400, 'config_too_long', `The configuration can be at most ${CONFIG_MAX} characters.`);
    if (containsProfanity(config)) offensive();
    sets.push('config = ?'); vals.push(config);
  }
  if (b.location !== undefined) {
    const text = clean(String(b.location ?? '')).slice(0, 40);
    const parsed = parseLocation(text);
    if (parsed === undefined) fail(400, 'invalid_location', 'Enter a grid square like FN43 or "lat, lon".');
    sets.push('location = ?', 'latitude = ?', 'longitude = ?');
    vals.push(text, parsed ? parsed.latitude : null, parsed ? parsed.longitude : null);
  }
  if (sets.length) {
    try {
      await run(c.env, `UPDATE radios SET ${sets.join(', ')} WHERE id = ?`, ...vals, radio.id);
    } catch (err) {
      if (isUniqueError(err)) fail(409, 'radio_exists', 'A radio with that name already exists.');
      throw err;
    }
    await bump(c.env, club.id, radio.id);
  }
  return c.json({ radio: shapeRadio(await first(c.env, 'SELECT * FROM radios WHERE id = ?', radio.id)) });
});

clubApp.put('/radios/:id/status', auth, admin, async (c) => {
  const club = c.get('club');
  const radio = await loadRadio(c);
  const b = await readBody(c);
  if (radio.kind === 'callsign') fail(400, 'invalid_status', 'Club callsigns have no station status.');
  if (!isStatus(b.status)) fail(400, 'invalid_status', 'Unknown status.');
  await run(
    c.env,
    'UPDATE radios SET status = ?, status_updated_at = ?, status_updated_by = ? WHERE id = ?',
    b.status, now(), c.get('user').callsign, radio.id
  );
  await bump(c.env, club.id, radio.id);
  return c.json({ radio: shapeRadio(await first(c.env, 'SELECT * FROM radios WHERE id = ?', radio.id)) });
});

clubApp.delete('/radios/:id', auth, admin, async (c) => {
  const club = c.get('club');
  const radio = await loadRadio(c);
  const count = (await first(c.env, 'SELECT COUNT(*) AS n FROM reservations WHERE radio_id = ?', radio.id)).n;
  if (count > 0 && c.req.query('force') !== '1') {
    fail(409, 'radio_has_reservations', 'That radio still has reservations.', { reservations: count });
  }
  await run(c.env, 'DELETE FROM radios WHERE id = ?', radio.id);
  await bump(c.env, club.id, radio.id);
  return c.json({ ok: true });
});

// ----------------------------------------------------- reservations
clubApp.get('/reservations', auth, async (c) => {
  const club = c.get('club');
  const start = Number(c.req.query('start'));
  const end = Number(c.req.query('end'));
  if (!Number.isInteger(start)) invalid('start', 'Provide integer start and end (UTC epoch seconds).');
  if (!Number.isInteger(end) || end <= start) invalid('end', 'Provide integer start and end (UTC epoch seconds).');
  if (end - start > MAX_RANGE) invalid('end', 'The requested range is too large.');
  const rid = c.req.query('radioId');
  let rows;
  if (rid !== undefined && rid !== '') {
    const radioId = Number(rid);
    if (!Number.isInteger(radioId)) invalid('radioId', 'radioId must be an integer.');
    rows = await all(
      c.env,
      `SELECT * FROM reservations WHERE club_id = ? AND radio_id = ? AND start_utc >= ? AND start_utc < ? ORDER BY start_utc`,
      club.id, radioId, start, end
    );
  } else {
    rows = await all(
      c.env,
      `SELECT * FROM reservations WHERE club_id = ? AND start_utc >= ? AND start_utc < ? ORDER BY start_utc, radio_id`,
      club.id, start, end
    );
  }
  return c.json({ reservations: rows.map(shapeReservation) });
});

clubApp.post('/reservations', auth, async (c) => {
  const club = c.get('club');
  const user = c.get('user');
  const b = await readBody(c);
  const radioId = Number(b.radioId);
  const startUtc = Number(b.startUtc);
  const hours = b.hours === undefined ? 1 : Number(b.hours);
  const description = clean(b.description ?? '');

  if (!Number.isInteger(radioId)) invalid('radioId', 'A radio must be selected.');
  if (!Number.isInteger(startUtc) || startUtc % HOUR !== 0) invalid('startUtc', 'Reservations must start exactly on the hour (UTC).');
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_BLOCK_HOURS) {
    invalid('hours', `You can reserve between 1 and ${MAX_BLOCK_HOURS} hours at a time.`);
  }
  if (description.length > DESCRIPTION_MAX) {
    invalid('description', `The event description can be at most ${DESCRIPTION_MAX} characters.`);
  }
  if (containsProfanity(description)) offensive();

  const radio = await first(c.env, 'SELECT * FROM radios WHERE id = ? AND club_id = ?', radioId, club.id);
  if (!radio || !radio.active) fail(404, 'radio_not_found', 'That radio is not available.');

  const t = now();
  if (startUtc + HOUR <= t && !isAdmin(user)) fail(400, 'hour_passed', 'That hour has already passed.');

  const endUtc = startUtc + hours * HOUR;
  const findConflicts = () =>
    all(c.env, 'SELECT * FROM reservations WHERE radio_id = ? AND start_utc >= ? AND start_utc < ? ORDER BY start_utc', radioId, startUtc, endUtc);
  const conflict = (rows) =>
    fail(
      409, 'hours_taken',
      hours === 1 ? `That hour is already reserved by ${rows[0].callsign}.` : `Some of those hours are already reserved.`,
      { conflicts: rows.map(shapeReservation) }
    );

  const existing = await findConflicts();
  if (existing.length) conflict(existing);

  const inserts = [];
  for (let s = startUtc; s < endUtc; s += HOUR) {
    inserts.push(
      stmt(
        c.env,
        `INSERT INTO reservations (club_id, radio_id, user_id, callsign, start_utc, end_utc, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        club.id, radioId, user.id, user.callsign, s, s + HOUR, description, t
      )
    );
  }
  let created;
  try {
    // One D1 batch is one transaction: a double booking race fails every hour.
    const results = await c.env.DB.batch(inserts);
    created = results.map((r) => r.results[0]);
  } catch (err) {
    if (isUniqueError(err)) {
      const rows = await findConflicts();
      if (rows.length) conflict(rows);
    }
    throw err;
  }

  await queueChange(
    c.env, club.id, user,
    created.map((r) => ({
      action: 'added', radioId, radioName: radio.name, callsign: r.callsign,
      startUtc: r.start_utc, endUtc: r.end_utc, description: r.description ?? '',
    }))
  );
  await bump(c.env, club.id, radioId);
  return c.json({ reservation: shapeReservation(created[0]), reservations: created.map(shapeReservation) }, 201);
});

clubApp.delete('/reservations/:id', auth, async (c) => {
  const club = c.get('club');
  const user = c.get('user');
  const row = await first(
    c.env,
    `SELECT r.*, ra.name AS radio_name FROM reservations r JOIN radios ra ON ra.id = r.radio_id
     WHERE r.id = ? AND r.club_id = ?`,
    paramId(c), club.id
  );
  if (!row) notFound('Reservation not found.');
  if (row.user_id !== user.id && !isAdmin(user)) {
    fail(403, 'forbidden', `Only ${row.callsign} can release that hour.`);
  }
  await run(c.env, 'DELETE FROM reservations WHERE id = ?', row.id);
  await queueChange(c.env, club.id, user, [
    {
      action: 'removed', radioId: row.radio_id, radioName: row.radio_name, callsign: row.callsign,
      startUtc: row.start_utc, endUtc: row.end_utc, description: row.description ?? '',
    },
  ]);
  await bump(c.env, club.id, row.radio_id);
  return c.json({ ok: true });
});

// ------------------------------------------------------------ errors
clubApp.onError((err, c) => errorResponse(err, c));

export function errorResponse(err, c) {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message, ...err.extra }, err.status);
  }
  console.error('[error]', err?.stack ?? err);
  return c.json({ error: 'server_error', message: 'Something went wrong.' }, 500);
}
