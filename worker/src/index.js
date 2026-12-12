/** Worker entry: URL map from docs/DESIGN.md section 2. */
import { first, CLUB_RE, isReserved } from './db.js';
import { globalApp } from './routes/global.js';
import { clubApp } from './routes/club.js';

export { ClubHub } from './hub.js';

const SPA_PAGES = new Set(['/', '/get-started', '/privacy', '/terms', '/owner']);

const HTML_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com data:; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; " +
    "base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

const json = (status, error, message) => Response.json({ error, message }, { status });

/** Serve the SPA's index.html with the wanted status and the security headers. */
async function spa(request, env, status = 200) {
  const asset = await env.ASSETS.fetch(new Request(new URL('/', request.url)));
  const headers = new Headers(asset.headers);
  headers.delete('Content-Length');
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-cache');
  for (const [k, v] of Object.entries(HTML_HEADERS)) headers.set(k, v);
  return new Response(request.method === 'HEAD' ? null : asset.body, { status, headers });
}

function csrfOk(request) {
  const m = request.method;
  return m === 'GET' || m === 'HEAD' || m === 'OPTIONS' || request.headers.get('X-Requested-With') === 'XMLHttpRequest';
}

function bytesOf(value) {
  if (!value) return null;
  return new Uint8Array(value); // D1 returns blobs as number arrays or ArrayBuffers
}

async function logo(env, callsign) {
  const row = await first(env, 'SELECT logo, logo_updated_at FROM clubs WHERE callsign = ?', callsign);
  const bytes = bytesOf(row?.logo);
  if (!bytes) return json(404, 'not_found', 'No logo.');
  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

globalApp.notFound((c) => c.json({ error: 'not_found', message: 'Not found.' }, 404));
clubApp.notFound((c) => c.json({ error: 'not_found', message: 'Not found.' }, 404));

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

    if (SPA_PAGES.has(path)) return spa(request, env);

    if (path === '/api' || path.startsWith('/api/')) {
      if (!csrfOk(request)) return json(403, 'bad_origin', 'Missing X-Requested-With header.');
      return globalApp.fetch(request, env, ctx);
    }

    const segments = path.split('/').filter(Boolean);
    const first_ = segments[0] ?? '';
    if (first_ === 'assets' || first_ === 'img') return env.ASSETS.fetch(request);

    if (CLUB_RE.test(first_) && !isReserved(first_)) {
      const callsign = first_.toUpperCase();
      const rest = segments.slice(1).join('/');
      if (first_ !== callsign) {
        // Cookie paths are case-sensitive: normalise to the upper-case URL.
        return new Response(null, {
          status: 301,
          headers: { Location: `/${callsign}${rest ? `/${rest}` : ''}${url.search}` },
        });
      }
      if (segments[1] === 'api') {
        if (!csrfOk(request)) return json(403, 'bad_origin', 'Missing X-Requested-With header.');
        return clubApp.fetch(request, env, ctx);
      }
      if (rest === 'logo.png') return logo(env, callsign);
      const exists = await first(env, 'SELECT 1 AS x FROM clubs WHERE callsign = ?', callsign);
      return spa(request, env, exists ? 200 : 404);
    }

    const last = segments[segments.length - 1] ?? '';
    if (/\.[A-Za-z0-9]+$/.test(last)) return env.ASSETS.fetch(request);
    return spa(request, env, 404);
  },
};
