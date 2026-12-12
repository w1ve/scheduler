/**
 * Site owner console: /api/owner/*  (page: /owner).
 *
 * Only the address in the OWNER_EMAIL secret can sign in. Sign-in is by a
 * single-use link emailed to that address (valid 15 minutes), so the site
 * stores no owner password. The session cookie is scoped to /api/owner,
 * HttpOnly, SameSite=Strict, and lasts 4 hours.
 *
 * The owner can list every scheduler and delete any of them, for any reason
 * (see the Terms of Service). Deletions are recorded in owner_audit.
 */
import { Hono } from 'hono';
import { fail, invalid, first, all, run, now, readBody, clean, clientIp, HttpError } from '../db.js';
import { randomToken, sha256hex, readCookie } from '../auth.js';
import { enforce } from '../limits.js';
import { sendMail } from '../mail.js';
import { ownerLinkEmail } from '../emails.js';
import { bumpAll } from '../hub.js';

export const ownerApp = new Hono();

const COOKIE = 'rrs_owner';
const COOKIE_PATH = '/api/owner';
const LINK_TTL = 15 * 60;
const SESSION_TTL = 4 * 3600;
const LIMIT_LINK = { max: 5, window: 3600 };
const LIMIT_TOKEN = { max: 20, window: 3600 };
const REASON_MAX = 500;

ownerApp.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message, ...err.extra }, err.status);
  }
  console.error('[owner]', err);
  return c.json({ error: 'server_error', message: 'Something went wrong.' }, 500);
});

const ownerEmail = (env) => String(env.OWNER_EMAIL ?? '').trim().toLowerCase();

function cookie(env, value, maxAge) {
  const secure = env.DEV_MODE === 'true' ? '' : '; Secure';
  return `${COOKIE}=${value}; Path=${COOKIE_PATH}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

/** Middleware: a valid owner session, else 401. */
async function requireOwner(c, next) {
  const raw = readCookie(c.req.raw, COOKIE);
  if (!raw || !ownerEmail(c.env)) fail(401, 'not_signed_in', 'Not signed in.');
  const hash = await sha256hex(raw);
  const s = await first(c.env, 'SELECT expires_at FROM owner_sessions WHERE token_hash = ?', hash);
  if (!s || s.expires_at <= now()) fail(401, 'not_signed_in', 'Not signed in.');
  c.set('ownerSession', hash);
  await next();
}

// Ask for a sign-in link. Always answers ok, so it never reveals the owner address.
ownerApp.post('/login-link', async (c) => {
  const env = c.env;
  await enforce(env, `owner-link:${clientIp(c.req.raw)}`, LIMIT_LINK);
  const b = await readBody(c);
  const email = clean(b.email).toLowerCase();
  const owner = ownerEmail(env);
  if (owner && email === owner) {
    const token = randomToken();
    await run(
      env,
      'INSERT INTO owner_tokens (token_hash, expires_at) VALUES (?, ?)',
      await sha256hex(token),
      now() + LINK_TTL
    );
    await run(env, 'DELETE FROM owner_tokens WHERE expires_at < ?', now() - 86400);
    const site = String(env.SITE_URL || 'https://scheduler.remote.radio').replace(/\/+$/, '');
    const msg = ownerLinkEmail(env, `${site}/owner?token=${token}`);
    await sendMail(env, { to: owner, ...msg, tag: 'owner-link' });
  }
  return c.json({ ok: true });
});

// Exchange the emailed token for a session.
ownerApp.post('/token-login', async (c) => {
  const env = c.env;
  await enforce(env, `owner-token:${clientIp(c.req.raw)}`, LIMIT_TOKEN);
  const b = await readBody(c);
  const token = String(b.token ?? '');
  if (!token || !ownerEmail(env)) fail(400, 'invalid_token', 'This sign-in link is not valid.');
  const hash = await sha256hex(token);
  const t = now();
  // Mark used and check validity in one step, so a link works exactly once.
  const row = await env.DB.prepare(
    'UPDATE owner_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING token_hash'
  )
    .bind(t, hash, t)
    .first();
  if (!row) fail(400, 'invalid_token', 'This sign-in link has expired or was already used.');
  const session = randomToken();
  await run(
    env,
    'INSERT INTO owner_sessions (token_hash, expires_at) VALUES (?, ?)',
    await sha256hex(session),
    t + SESSION_TTL
  );
  await run(env, 'DELETE FROM owner_sessions WHERE expires_at < ?', t);
  c.header('Set-Cookie', cookie(env, session, SESSION_TTL));
  return c.json({ ok: true, email: ownerEmail(env) });
});

ownerApp.post('/logout', async (c) => {
  const raw = readCookie(c.req.raw, COOKIE);
  if (raw) await run(c.env, 'DELETE FROM owner_sessions WHERE token_hash = ?', await sha256hex(raw));
  c.header('Set-Cookie', cookie(c.env, '', 0));
  return c.json({ ok: true });
});

ownerApp.get('/me', requireOwner, (c) => c.json({ email: ownerEmail(c.env) }));

ownerApp.get('/clubs', requireOwner, async (c) => {
  const rows = await all(
    c.env,
    `SELECT c.id, c.callsign, c.name, c.location, c.email, c.language, c.created_at, c.created_ip,
            c.logo IS NOT NULL AS has_logo,
            (SELECT COUNT(*) FROM users u WHERE u.club_id = c.id) AS users,
            (SELECT COUNT(*) FROM radios r WHERE r.club_id = c.id) AS radios,
            (SELECT COUNT(*) FROM reservations x WHERE x.club_id = c.id) AS reservations,
            (SELECT MAX(x.created_at) FROM reservations x WHERE x.club_id = c.id) AS last_booking_at,
            (SELECT u.first_name || ' ' || u.last_name FROM users u WHERE u.club_id = c.id AND u.role = 'super_admin') AS super_admin_name,
            (SELECT u.email FROM users u WHERE u.club_id = c.id AND u.role = 'super_admin') AS super_admin_email,
            (SELECT u.callsign FROM users u WHERE u.club_id = c.id AND u.role = 'super_admin') AS super_admin_callsign
       FROM clubs c
      ORDER BY c.created_at DESC`
  );
  return c.json({
    clubs: rows.map((r) => ({
      callsign: r.callsign,
      name: r.name,
      location: r.location,
      email: r.email,
      language: r.language,
      createdAt: r.created_at,
      createdIp: r.created_ip,
      hasLogo: !!r.has_logo,
      users: r.users,
      radios: r.radios,
      reservations: r.reservations,
      lastBookingAt: r.last_booking_at,
      superAdmin: { name: r.super_admin_name, email: r.super_admin_email, callsign: r.super_admin_callsign },
    })),
  });
});

// Delete any scheduler. The owner's call, for any reason (Terms of Service).
ownerApp.delete('/clubs/:callsign', requireOwner, async (c) => {
  const env = c.env;
  const callsign = String(c.req.param('callsign')).toUpperCase();
  const b = await readBody(c);
  if (String(b.confirm ?? '').trim().toUpperCase() !== callsign) {
    invalid('confirm', 'Type the scheduler callsign to confirm.');
  }
  const reason = clean(b.reason).slice(0, REASON_MAX);
  const club = await first(
    env,
    `SELECT c.id, c.callsign, c.name,
            (SELECT COUNT(*) FROM users u WHERE u.club_id = c.id) AS users,
            (SELECT COUNT(*) FROM reservations x WHERE x.club_id = c.id) AS reservations
       FROM clubs c WHERE c.callsign = ?`,
    callsign
  );
  if (!club) fail(404, 'club_not_found', 'No scheduler with that callsign.');
  const detail = `${reason ? `${reason} | ` : ''}${club.users} people, ${club.reservations} bookings`;
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO owner_audit (at, action, club_callsign, club_name, detail, ip) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(now(), 'delete_club', club.callsign, club.name, detail, clientIp(c.req.raw)),
    env.DB.prepare('DELETE FROM clubs WHERE id = ?').bind(club.id), // cascades to everything else
  ]);
  // Wake any desktop displays so they notice the scheduler is gone.
  await bumpAll(env, club.id).catch(() => {});
  return c.json({ ok: true });
});

ownerApp.get('/audit', requireOwner, async (c) => {
  const rows = await all(c.env, 'SELECT * FROM owner_audit ORDER BY id DESC LIMIT 200');
  return c.json({
    entries: rows.map((r) => ({
      at: r.at,
      action: r.action,
      callsign: r.club_callsign,
      name: r.club_name,
      detail: r.detail,
    })),
  });
});
