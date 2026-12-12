/** Passwords, sessions, tokens and request middleware. */
import { fail, first, run, now } from './db.js';

const ITERATIONS = 100000;
const enc = new TextEncoder();

// ---------------------------------------------------------------- encoding
export function b64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
export function unb64(str) {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const b64url = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function randomToken() {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256hex(text) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const TEMP_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function tempPassword() {
  const out = [];
  const limit = 256 - (256 % TEMP_CHARS.length); // rejection sampling: no modulo bias
  while (out.length < 12) {
    for (const b of crypto.getRandomValues(new Uint8Array(24))) {
      if (b < limit && out.length < 12) out.push(TEMP_CHARS[b % TEMP_CHARS.length]);
    }
  }
  return out.join('');
}

// --------------------------------------------------------------- passwords
async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > ITERATIONS) return false;
  const hash = await pbkdf2(password, unb64(parts[2]), iterations);
  return safeEqual(hash, unb64(parts[3]));
}

let dummyHash;
/** Burn the same time as a real check, so unknown logins are not distinguishable. */
export async function verifyDummy(password) {
  dummyHash ??= await hashPassword('dummy-password-for-timing');
  await verifyPassword(password, dummyHash);
  return false;
}

// ---------------------------------------------------------------- sessions
export const SESSION_COOKIE = 'rrs_sid';
export const SESSION_TTL = 12 * 3600;
const REFRESH_BELOW = 6 * 3600;

export function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export function sessionCookie(env, club, value, maxAge) {
  const secure = env.DEV_MODE === 'true' ? '' : '; Secure';
  return `${SESSION_COOKIE}=${value}; Path=/${club.callsign}; Max-Age=${maxAge}; HttpOnly${secure}; SameSite=Lax`;
}

export async function createSession(env, club, userId, canSetPassword = false) {
  const token = randomToken();
  await run(
    env,
    'INSERT INTO sessions (token_hash, user_id, expires_at, can_set_password) VALUES (?, ?, ?, ?)',
    await sha256hex(token),
    userId,
    now() + SESSION_TTL,
    canSetPassword ? 1 : 0
  );
  return sessionCookie(env, club, token, SESSION_TTL);
}

/**
 * Resolve the signed-in user of `club` from the cookie. The user row is read
 * on every request, so role and flags are never stale.
 * @returns {{user, session, setCookie?: string}|null}
 */
export async function loadSession(env, request, club) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256hex(token);
  const row = await first(
    env,
    `SELECT s.expires_at, s.can_set_password, u.*
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND u.club_id = ?`,
    hash,
    club.id
  );
  if (!row) return null;
  const t = now();
  if (row.expires_at <= t) {
    await run(env, 'DELETE FROM sessions WHERE token_hash = ?', hash);
    return null;
  }
  const session = { hash, canSetPassword: !!row.can_set_password };
  let setCookie;
  if (row.expires_at - t < REFRESH_BELOW) {
    await run(env, 'UPDATE sessions SET expires_at = ? WHERE token_hash = ?', t + SESSION_TTL, hash);
    setCookie = sessionCookie(env, club, token, SESSION_TTL);
  }
  const { expires_at, can_set_password, ...user } = row; // eslint-disable-line no-unused-vars
  return { user, session, setCookie };
}

export function shapeUser(u) {
  return {
    id: u.id,
    callsign: u.callsign,
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    role: u.role,
    mustChangePassword: !!u.must_change_password,
  };
}

export const isAdmin = (user) => user.role === 'admin' || user.role === 'super_admin';

// -------------------------------------------------------------- middleware
const GATE_EXEMPT = new Set(['/me', '/me/password', '/logout']);

/** Hono middleware: require a signed-in user (and a changed password unless exempt). */
export function requireAuth({ gate = true } = {}) {
  return async (c, next) => {
    const club = c.get('club');
    const found = await loadSession(c.env, c.req.raw, club);
    if (!found) fail(401, 'not_signed_in', 'You are not signed in.');
    c.set('user', found.user);
    c.set('session', found.session);
    if (found.setCookie) c.header('Set-Cookie', found.setCookie, { append: true });
    if (gate && found.user.must_change_password) {
      const sub = new URL(c.req.url).pathname.slice(`/${club.callsign}/api`.length);
      if (!GATE_EXEMPT.has(sub)) {
        fail(403, 'password_change_required', 'You must change your password before continuing.');
      }
    }
    await next();
  };
}

export function requireAdmin() {
  return async (c, next) => {
    if (!isAdmin(c.get('user'))) fail(403, 'forbidden', 'Administrator access required.');
    await next();
  };
}
