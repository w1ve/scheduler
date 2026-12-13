/** Small D1 helpers, error type and validators shared by the routes. */

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** Throw an API error: {"error": code, "message": message, ...extra}. */
export function fail(status, code, message, extra) {
  throw new HttpError(status, code, message, extra);
}

export const now = () => Math.floor(Date.now() / 1000);

export function first(env, sql, ...params) {
  return env.DB.prepare(sql).bind(...params).first();
}

export async function all(env, sql, ...params) {
  const r = await env.DB.prepare(sql).bind(...params).all();
  return r.results ?? [];
}

export function run(env, sql, ...params) {
  return env.DB.prepare(sql).bind(...params).run();
}

export function stmt(env, sql, ...params) {
  return env.DB.prepare(sql).bind(...params);
}

export const isUniqueError = (err) => /UNIQUE|constraint/i.test(String(err?.message ?? err));

export const LANGUAGES = ['en', 'fr', 'de', 'it', 'es', 'pt', 'nl', 'da', 'sv', 'fi', 'hr', 'el', 'ja', 'zh'];

export const RESERVED_CLUBS = new Set(
  (
    'API ASSETS IMG STATIC ADMIN LOGIN LOGOUT GET-STARTED PRIVACY TERMS HELP ABOUT DOCS WWW MAIL ROOT ' +
    'SUPPORT DEMO INDEX DESKTOP DOWNLOAD FAVICON ROBOTS SITEMAP NULL UNDEFINED TEST OWNER DONATE'
  ).split(' ')
);

export const CLUB_RE = /^[A-Za-z0-9]{3,12}$/;
export const isReserved = (name) => RESERVED_CLUBS.has(String(name).toUpperCase());

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v);

/** Collapse whitespace and trim; non-strings become ''. */
export function clean(v) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}

/** Read a JSON object body; anything else becomes {}. */
export async function readBody(c) {
  try {
    const b = await c.req.json();
    return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  } catch {
    return {};
  }
}

export function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

export function invalid(field, message) {
  return fail(400, 'invalid_field', message || `Invalid ${field}.`, { field });
}
