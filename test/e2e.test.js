import { readFileSync } from 'node:fs';
/**
 * End-to-end tests against `wrangler dev --local` (see test/harness.js).
 * Run: node --test --test-force-exit "test/**\/*.test.js"
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, nextIp, PNG_1x1 } from './harness.js';

let srv;
let anon; // client with no session
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3600;
const nowS = () => Math.floor(Date.now() / 1000);
const nextHour = (k = 1) => Math.floor(nowS() / HOUR) * HOUR + k * HOUR;

before(async () => {
  srv = await startServer();
  anon = new Client(srv.base);
}, { timeout: 240000 });

after(async () => {
  await srv?.stop();
});

const outbox = async () => (await anon.get('/api/dev/outbox')).body.messages;
const clearOutbox = () => anon.del('/api/dev/outbox');

function clubBody(call, extra = {}) {
  return {
    clubName: `Club ${call}`, callsign: call, location: 'Portland, Maine, USA', clubEmail: `club-${call}@example.org`.toLowerCase(),
    adminFirstName: 'Pat', adminLastName: 'Jones', adminCallsign: `S${call}`.slice(0, 12), adminEmail: `pat-${call}@example.org`.toLowerCase(),
    language: 'en', acceptTerms: true, ...extra,
  };
}

/** Create a club and finish setup. Returns handles for the super admin and the club. */
async function makeClub(call, extra = {}, password = 'correct-horse-9') {
  const c = new Client(srv.base);
  const body = clubBody(call, extra);
  const r = await c.post('/api/clubs', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const mails = await outbox();
  const welcome = mails.find((m) => m.recipients.includes(body.adminEmail) && m.tag === 'welcome');
  const token = /\/welcome\?token=([\w-]+)/.exec(welcome.text)[1];
  const sa = new Client(srv.base);
  const t = await sa.post(`/${call}/api/token-login`, { token });
  assert.equal(t.status, 200);
  const p = await sa.patch(`/${call}/api/me/password`, { newPassword: password });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  return { call, sa, body, password, api: (p2) => `/${call}/api${p2}` };
}

const EMAIL_LANGS = ['en', 'fr', 'de', 'it', 'es', 'pt', 'nl', 'da', 'sv', 'fi', 'hr', 'el', 'ja', 'zh'];
const emailDicts = new Map();
function readEmailDict(lang) {
  if (!emailDicts.has(lang)) {
    const file = new URL(`../worker/src/i18n/emails/${lang}.json`, import.meta.url);
    emailDicts.set(lang, JSON.parse(readFileSync(file, 'utf8')));
  }
  return emailDicts.get(lang);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Invite a person, read the temporary password from the outbox, sign in and choose a password. */
async function addPerson(club, actor, { callsign, role, email }, finalPassword = 'my-new-password-1') {
  email ??= `${callsign.toLowerCase()}@example.org`;
  const r = await actor.post(club.api('/users'), { callsign, firstName: 'First', lastName: callsign, email, role });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const mail = (await outbox()).find((m) => m.recipients.includes(email));
  // The label is in the club's language; accept any of the translations.
  const labels = EMAIL_LANGS.map((l) => readEmailDict(l)['common.password_label']).filter(Boolean);
  const m = labels.map((label) => new RegExp(`${escapeRe(label)}\\s*[:：]\\s*(\\S+)`).exec(mail.text)).find(Boolean);
  assert.ok(m, `temporary password not found in: ${mail.text.slice(0, 300)}`);
  const temp = m[1];
  const c = new Client(srv.base);
  const l = await c.post(club.api('/login'), { login: callsign, password: temp });
  assert.equal(l.status, 200, JSON.stringify(l.body));
  const p = await c.patch(club.api('/me/password'), { currentPassword: temp, newPassword: finalPassword });
  assert.equal(p.status, 200, JSON.stringify(p.body));
  return { c, id: r.body.user.id, temp, email, callsign };
}

describe('health and club creation', () => {
  it('answers /api/health', async () => {
    const r = await anon.get('/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.ok(Math.abs(r.body.now - nowS()) < 30);
  });

  it('checks callsign availability', async () => {
    assert.deepEqual((await anon.get('/api/clubs/check?callsign=zz9abc')).body, { callsign: 'ZZ9ABC', valid: true, available: true });
    assert.equal((await anon.get('/api/clubs/check?callsign=ADMIN')).body.valid, false);
    assert.equal((await anon.get('/api/clubs/check?callsign=a')).body.valid, false);
  });

  it('rejects invalid fields with the field name', async () => {
    const cases = [
      [{ clubName: 'x' }, 'clubName'],
      [{ callsign: 'a!' }, 'callsign'],
      [{ callsign: 'ADMIN' }, 'callsign'],
      [{ clubEmail: 'nope' }, 'clubEmail'],
      [{ adminFirstName: '' }, 'adminFirstName'],
      [{ adminLastName: '' }, 'adminLastName'],
      [{ adminCallsign: '' }, 'adminCallsign'],
      [{ adminEmail: 'x@' }, 'adminEmail'],
      [{ language: 'xx' }, 'language'],
      [{ acceptTerms: false }, 'acceptTerms'],
      [{ location: 'x'.repeat(81) }, 'location'],
    ];
    for (const [extra, field] of cases) {
      const c = new Client(srv.base);
      const r = await c.post('/api/clubs', clubBody('VALID1', extra));
      assert.equal(r.status, 400, field);
      assert.equal(r.body.error, 'invalid_field', field);
      assert.equal(r.body.field, field);
      assert.ok(r.body.message);
    }
  });

  it('rejects reserved names and offensive text', async () => {
    for (const name of ['TEST', 'privacy', 'Support']) {
      const r = await new Client(srv.base).post('/api/clubs', clubBody(name));
      assert.equal(r.status, 400, name);
      assert.equal(r.body.field, 'callsign');
    }
    const r = await new Client(srv.base).post('/api/clubs', clubBody('BADCLUB', { clubName: 'Fucking Radio Club' }));
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'offensive');
  });

  it('rejects a non-PNG logo and a fake PNG', async () => {
    const jpeg = await new Client(srv.base).post('/api/clubs', clubBody('JPGCLUB', { logo: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }));
    assert.equal(jpeg.status, 400);
    assert.equal(jpeg.body.field, 'logo');
    const fake = await new Client(srv.base).post('/api/clubs', clubBody('FAKEPNG', { logo: `data:image/png;base64,${Buffer.from('not a png at all').toString('base64')}` }));
    assert.equal(fake.status, 400);
    assert.equal(fake.body.field, 'logo');
    assert.equal((await anon.get('/api/clubs/check?callsign=JPGCLUB')).body.available, true);
  });

  it('creates a club with a logo, serves it, and refuses a duplicate', async () => {
    const c = new Client(srv.base);
    const r = await c.post('/api/clubs', clubBody('LOGOCLUB', { logo: PNG_1x1 }));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual(r.body, {
      club: { callsign: 'LOGOCLUB', name: 'Club LOGOCLUB', url: 'https://scheduler.remote.radio/LOGOCLUB' },
      emailSent: true,
    });
    const logo = await c.raw('GET', '/LOGOCLUB/logo.png');
    assert.equal(logo.status, 200);
    assert.equal(logo.headers.get('content-type'), 'image/png');
    assert.match(logo.headers.get('cache-control'), /max-age=300/);
    const bytes = Buffer.from(await logo.arrayBuffer());
    assert.deepEqual(bytes, Buffer.from(PNG_1x1.split(',')[1], 'base64'));
    const info = await c.get('/LOGOCLUB/api/club');
    assert.equal(info.body.club.logoUrl, '/LOGOCLUB/logo.png');

    const dup = await new Client(srv.base).post('/api/clubs', clubBody('logoclub'));
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error, 'callsign_taken');
    assert.equal((await anon.get('/api/clubs/check?callsign=LOGOCLUB')).body.available, false);
  });

  it('sends a branded welcome email with the setup link (logo header only when the club has a logo)', async () => {
    const mails = await outbox();
    const withLogo = mails.find((m) => m.recipients.includes('pat-logoclub@example.org'));
    assert.ok(withLogo, 'welcome email in outbox');
    assert.equal(withLogo.tag, 'welcome');
    assert.match(withLogo.text, /\/LOGOCLUB\/welcome\?token=[\w-]+/);
    assert.match(withLogo.html, /\/LOGOCLUB\/welcome\?token=[\w-]+/);
    assert.match(withLogo.html, /https:\/\/scheduler\.remote\.radio\/LOGOCLUB\/logo\.png/);
    assert.match(withLogo.html, /#ffc800/);

    const plain = new Client(srv.base);
    assert.equal((await plain.post('/api/clubs', clubBody('NOLOGO'))).status, 201);
    const m2 = (await outbox()).find((m) => m.recipients.includes('pat-nologo@example.org'));
    assert.match(m2.html, /scheduler\.remote\.radio<\/p>/);
    assert.doesNotMatch(m2.html, /NOLOGO\/logo\.png/);
  });

  it('limits club creation to 5 per hour per IP', async () => {
    const c = new Client(srv.base, '10.200.0.1');
    for (let i = 0; i < 5; i++) await c.post('/api/clubs', { clubName: '' });
    const r = await c.post('/api/clubs', clubBody('LIMITED'));
    assert.equal(r.status, 429);
    assert.equal(r.body.error, 'too_many_attempts');
  });
});

describe('routing, headers and CSRF', () => {
  it('redirects lower-case club paths to upper case with 301', async () => {
    const r = await anon.raw('GET', '/logoclub/something?x=1', undefined, { redirect: 'manual' });
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), '/LOGOCLUB/something?x=1');
  });

  it('serves the SPA for known clubs and pages with security headers', async () => {
    for (const p of ['/', '/get-started', '/privacy', '/terms', '/LOGOCLUB', '/LOGOCLUB/welcome']) {
      const r = await anon.raw('GET', p);
      assert.equal(r.status, 200, p);
      assert.match(r.headers.get('content-type'), /text\/html/);
      assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(r.headers.get('referrer-policy'), 'same-origin');
      await r.text();
    }
  });

  it('answers unknown clubs and paths with 404 HTML and club APIs with 404 JSON', async () => {
    const html = await anon.raw('GET', '/NOSUCHCLUB');
    assert.equal(html.status, 404);
    assert.match(html.headers.get('content-type'), /text\/html/);
    assert.match(html.headers.get('content-security-policy'), /default-src 'self'/);
    await html.text();
    const deep = await anon.raw('GET', '/NOSUCHCLUB/some/page');
    assert.equal(deep.status, 404);
    await deep.text();
    const other = await anon.raw('GET', '/not-a-club-name/x');
    assert.equal(other.status, 404);
    await other.text();
    const json = await anon.get('/NOSUCHCLUB/api/club');
    assert.equal(json.status, 404);
    assert.equal(json.body.error, 'club_not_found');
    assert.equal((await anon.get('/NOSUCHCLUB/logo.png')).status, 404);
  });

  it('requires the X-Requested-With header on state-changing requests', async () => {
    const g = await anon.post('/api/clubs', clubBody('NOCSRF'), { csrf: false });
    assert.equal(g.status, 403);
    assert.equal(g.body.error, 'bad_origin');
    const c = await anon.post('/LOGOCLUB/api/login', { login: 'x', password: 'y' }, { csrf: false });
    assert.equal(c.status, 403);
    assert.equal(c.body.error, 'bad_origin');
    assert.equal((await anon.get('/LOGOCLUB/api/health', { csrf: false })).status, 200);
  });
});

describe('sign-in', () => {
  let club;
  before(async () => {
    club = await makeClub('SIGNIN1');
  });

  it('token login created a super admin session and the setup token is single use', async () => {
    const me = await club.sa.get(club.api('/me'));
    assert.equal(me.status, 200);
    assert.equal(me.body.user.role, 'super_admin');
    assert.equal(me.body.user.callsign, club.body.adminCallsign);
    assert.equal(me.body.canSetPassword, false); // cleared after choosing a password
    const mail = (await outbox()).find((m) => m.recipients.includes(club.body.adminEmail));
    const token = /token=([\w-]+)/.exec(mail.text)[1];
    const again = await new Client(srv.base).post(club.api('/token-login'), { token });
    assert.equal(again.status, 400);
    assert.equal(again.body.error, 'invalid_token');
    assert.equal((await new Client(srv.base).post(club.api('/token-login'), { token: 'nonsense' })).body.error, 'invalid_token');
  });

  it('token login allows setting a password without the current one, with validation', async () => {
    const c2 = new Client(srv.base);
    await c2.post('/api/clubs', clubBody('SIGNIN2'));
    const mail = (await outbox()).find((m) => m.recipients.includes('pat-signin2@example.org'));
    const token = /token=([\w-]+)/.exec(mail.text)[1];
    const t = await c2.post('/SIGNIN2/api/token-login', { token });
    assert.equal(t.body.canSetPassword, true);
    assert.equal((await c2.get('/SIGNIN2/api/me')).body.canSetPassword, true);
    assert.equal((await c2.patch('/SIGNIN2/api/me/password', { newPassword: 'short' })).body.error, 'password_too_short');
    const callAsPw = await c2.patch('/SIGNIN2/api/me/password', { newPassword: 'ssignin2' });
    assert.equal(callAsPw.body.error, 'password_is_callsign');
    const ok = await c2.patch('/SIGNIN2/api/me/password', { newPassword: 'a-fine-password' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ok, true);
    assert.equal(ok.body.user.role, 'super_admin');
    assert.equal((await c2.get('/SIGNIN2/api/me')).body.canSetPassword, false);
    const unchanged = await c2.patch('/SIGNIN2/api/me/password', { currentPassword: 'a-fine-password', newPassword: 'a-fine-password' });
    assert.equal(unchanged.body.error, 'password_unchanged');
    const wrong = await c2.patch('/SIGNIN2/api/me/password', { currentPassword: 'nope-nope-1', newPassword: 'another-password' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error, 'wrong_password');
  });

  it('logs in by callsign and by email, rejects wrong passwords, logs out', async () => {
    const byCall = new Client(srv.base);
    const a = await byCall.post(club.api('/login'), { login: club.body.adminCallsign.toLowerCase(), password: club.password });
    assert.equal(a.status, 200);
    assert.deepEqual(Object.keys(a.body.user).sort(), ['callsign', 'email', 'firstName', 'id', 'lastName', 'mustChangePassword', 'role']);
    const byEmail = new Client(srv.base);
    const b = await byEmail.post(club.api('/login'), { login: club.body.adminEmail.toUpperCase(), password: club.password });
    assert.equal(b.status, 200);
    const bad = await new Client(srv.base).post(club.api('/login'), { login: club.body.adminCallsign, password: 'wrong-password' });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error, 'bad_credentials');
    assert.equal((await new Client(srv.base).post(club.api('/login'), { login: 'NOBODY', password: 'x' })).body.error, 'bad_credentials');
    // A super admin who never set a password cannot sign in.
    await new Client(srv.base).post('/api/clubs', clubBody('NOPASS'));
    const np = await new Client(srv.base).post('/NOPASS/api/login', { login: 'SNOPASS', password: '' });
    assert.equal(np.status, 401);

    assert.equal((await new Client(srv.base).get(club.api('/me'))).body.error, 'not_signed_in');
    const out = await byCall.post(club.api('/logout'));
    assert.equal(out.body.ok, true);
    assert.equal((await byCall.get(club.api('/me'))).status, 401);
  });

  it('sets a path-scoped HttpOnly cookie (not Secure in dev mode)', async () => {
    const c = new Client(srv.base);
    const res = await c.raw('POST', club.api('/login'), { login: club.body.adminCallsign, password: club.password });
    const sc = res.headers.getSetCookie().join('\n');
    assert.match(sc, /rrs_sid=/);
    assert.match(sc, /Path=\/SIGNIN1/);
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Lax/);
    assert.doesNotMatch(sc, /Secure/);
    await res.text();
  });

  it('emails a one-hour sign-in link for "forgot password" and never reveals unknown users', async () => {
    await clearOutbox();
    const f = new Client(srv.base);
    const r = await f.post(club.api('/forgot'), { login: club.body.adminEmail });
    assert.deepEqual(r.body, { ok: true });
    const mail = (await outbox()).find((m) => m.recipients.includes(club.body.adminEmail));
    assert.ok(mail);
    assert.equal(mail.tag, 'reset-link');
    assert.match(mail.text, /\/SIGNIN1\/reset\?token=[\w-]+/);
    assert.match(mail.html, /\/SIGNIN1\/reset\?token=[\w-]+/);
    const unknown = await new Client(srv.base).post(club.api('/forgot'), { login: 'NOBODY' });
    assert.deepEqual(unknown.body, { ok: true });
    assert.equal((await outbox()).length, 1);
    const token = /token=([\w-]+)/.exec(mail.text)[1];
    const t = await new Client(srv.base).post(club.api('/token-login'), { token });
    assert.equal(t.status, 200);
    assert.equal(t.body.canSetPassword, true);
  });

  it('rate limits login: the 11th attempt in a window gets 429', async () => {
    const c = new Client(srv.base, '10.77.0.1');
    for (let i = 1; i <= 10; i++) {
      const r = await c.post(club.api('/login'), { login: club.body.adminCallsign, password: `wrong-${i}` });
      assert.equal(r.status, 401, `attempt ${i}`);
    }
    const r = await c.post(club.api('/login'), { login: club.body.adminCallsign, password: club.password });
    assert.equal(r.status, 429);
    assert.equal(r.body.error, 'too_many_attempts');
    // A different IP is unaffected.
    const other = new Client(srv.base, '10.77.0.2');
    assert.equal((await other.post(club.api('/login'), { login: club.body.adminCallsign, password: club.password })).status, 200);
  });
});

describe('people and roles', () => {
  let club;
  let admin;
  let op;
  before(async () => {
    club = await makeClub('PEOPLE1');
  });

  it('only the super admin can invite admins; the invite email carries a temporary password', async () => {
    await clearOutbox();
    const r = await club.sa.post(club.api('/users'), { callsign: 'adm1', firstName: 'Ann', lastName: 'Admin', email: 'adm1@example.org', role: 'admin' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.emailSent, true);
    assert.equal(r.body.user.role, 'admin');
    assert.equal(r.body.user.callsign, 'ADM1');
    assert.equal(r.body.user.mustChangePassword, true);
    const mail = (await outbox()).find((m) => m.recipients.includes('adm1@example.org'));
    assert.equal(mail.tag, 'invite');
    assert.match(mail.subject, /administrator/i);
    // The label is in the club's language; accept any of the translations.
  const labels = EMAIL_LANGS.map((l) => readEmailDict(l)['common.password_label']).filter(Boolean);
  const m = labels.map((label) => new RegExp(`${escapeRe(label)}\\s*[:：]\\s*(\\S+)`).exec(mail.text)).find(Boolean);
  assert.ok(m, `temporary password not found in: ${mail.text.slice(0, 300)}`);
  const temp = m[1];
    assert.match(temp, /^[ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789]{12}$/);
    assert.ok(mail.html.includes(temp));
    assert.match(mail.text, /\/PEOPLE1/);

    const dup = await club.sa.post(club.api('/users'), { callsign: 'ADM1', firstName: 'A', lastName: 'B', email: 'x@example.org', role: 'user' });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error, 'callsign_taken');

    // Forced password change gate.
    const c = new Client(srv.base);
    const l = await c.post(club.api('/login'), { login: 'ADM1', password: temp });
    assert.equal(l.status, 200);
    assert.equal(l.body.user.mustChangePassword, true);
    assert.equal((await c.get(club.api('/me'))).status, 200);
    for (const p of ['/radios', '/users', '/reservations?start=0&end=100']) {
      const g = await c.get(club.api(p));
      assert.equal(g.status, 403, p);
      assert.equal(g.body.error, 'password_change_required', p);
    }
    assert.equal((await c.post(club.api('/radios'), { name: 'X' })).body.error, 'password_change_required');
    const ch = await c.patch(club.api('/me/password'), { currentPassword: temp, newPassword: 'admin-pass-123' });
    assert.equal(ch.status, 200);
    assert.equal(ch.body.user.mustChangePassword, false);
    assert.equal((await c.get(club.api('/radios'))).status, 200);
    admin = { c, id: r.body.user.id };
  });

  it('an administrator cannot invite administrators but can invite operators', async () => {
    const r = await admin.c.post(club.api('/users'), { callsign: 'ADM2', firstName: 'B', lastName: 'C', email: 'adm2@example.org', role: 'admin' });
    assert.equal(r.status, 403);
    assert.equal(r.body.error, 'forbidden');
    await clearOutbox();
    op = await addPerson(club, admin.c, { callsign: 'OP1', role: 'user' });
    const mail = (await outbox()).find((m) => m.recipients.includes('op1@example.org'));
    assert.match(mail.html, /Welcome/);
    const bad = await admin.c.post(club.api('/users'), { callsign: 'OP9', firstName: 'A', lastName: 'B', email: 'bad', role: 'user' });
    assert.equal(bad.body.field, 'email');
    const rude = await admin.c.post(club.api('/users'), { callsign: 'OP8', firstName: 'Shit', lastName: 'B', email: 'a@example.org', role: 'user' });
    assert.equal(rude.body.error, 'offensive');
  });

  it('operators cannot use admin routes', async () => {
    for (const [m, p] of [['get', '/users'], ['post', '/radios'], ['patch', '/club'], ['get', '/radios?all=1']]) {
      const r = await op.c[m](club.api(p), {});
      assert.equal(r.status, 403, `${m} ${p}`);
      assert.equal(r.body.error, 'forbidden');
    }
    assert.equal((await op.c.del(club.api('/club'), { confirm: 'PEOPLE1' })).status, 403);
  });

  it('administrators cannot edit, reset or delete administrators or the super admin', async () => {
    const a2 = await club.sa.post(club.api('/users'), { callsign: 'ADM2', firstName: 'B', lastName: 'C', email: 'adm2@example.org', role: 'admin' });
    assert.equal(a2.status, 201);
    const list = await admin.c.get(club.api('/users'));
    assert.equal(list.status, 200);
    const saUser = list.body.users.find((u) => u.role === 'super_admin');
    assert.deepEqual(list.body.users.map((u) => u.role), ['super_admin', 'admin', 'admin', 'user']);
    assert.ok(Number.isInteger(list.body.users[0].createdAt));
    assert.equal(list.body.users[0].reservationCount, 0);

    for (const id of [a2.body.user.id, saUser.id]) {
      assert.equal((await admin.c.patch(club.api(`/users/${id}`), { firstName: 'Hacked' })).status, 403);
      assert.equal((await admin.c.post(club.api(`/users/${id}/reset-password`))).status, 403);
      assert.equal((await admin.c.del(club.api(`/users/${id}`))).status, 403);
    }
    // Admin may edit operators but not promote them.
    const edit = await admin.c.patch(club.api(`/users/${op.id}`), { firstName: 'Olive', email: 'olive@example.org' });
    assert.equal(edit.status, 200);
    assert.equal(edit.body.user.firstName, 'Olive');
    assert.equal((await admin.c.patch(club.api(`/users/${op.id}`), { role: 'admin' })).status, 403);
    // Super admin can promote and demote.
    const up = await club.sa.patch(club.api(`/users/${op.id}`), { role: 'admin' });
    assert.equal(up.body.user.role, 'admin');
    const down = await club.sa.patch(club.api(`/users/${op.id}`), { role: 'user' });
    assert.equal(down.body.user.role, 'user');
    // The super admin's role is fixed and the super admin cannot be deleted.
    assert.equal((await club.sa.patch(club.api(`/users/${saUser.id}`), { role: 'user' })).status, 403);
    const delSa = await club.sa.del(club.api(`/users/${saUser.id}`));
    assert.equal(delSa.status, 403);
    assert.equal(delSa.body.error, 'forbidden');
    // Super admin deletes an admin.
    assert.equal((await club.sa.del(club.api(`/users/${a2.body.user.id}`))).body.ok, true);
    assert.equal((await club.sa.del(club.api('/users/999999'))).status, 404);
  });

  it('resets an operator password: new temporary password emailed, forced change', async () => {
    await clearOutbox();
    const r = await admin.c.post(club.api(`/users/${op.id}/reset-password`));
    assert.deepEqual(r.body, { ok: true, emailSent: true });
    const mail = (await outbox()).find((m) => m.recipients.includes('olive@example.org'));
    // The label is in the club's language; accept any of the translations.
  const labels = EMAIL_LANGS.map((l) => readEmailDict(l)['common.password_label']).filter(Boolean);
  const m = labels.map((label) => new RegExp(`${escapeRe(label)}\\s*[:：]\\s*(\\S+)`).exec(mail.text)).find(Boolean);
  assert.ok(m, `temporary password not found in: ${mail.text.slice(0, 300)}`);
  const temp = m[1];
    assert.equal((await op.c.get(club.api('/radios'))).status, 401); // old sessions are gone
    const c = new Client(srv.base);
    const l = await c.post(club.api('/login'), { login: 'OP1', password: temp });
    assert.equal(l.body.user.mustChangePassword, true);
    assert.equal((await c.get(club.api('/radios'))).body.error, 'password_change_required');
    await c.patch(club.api('/me/password'), { currentPassword: temp, newPassword: 'op-new-password-1' });
    op.c = c;
  });

  it('deleting a user removes their reservations', async () => {
    const victim = await addPerson(club, club.sa, { callsign: 'VIC1', role: 'user' });
    const radio = (await club.sa.post(club.api('/radios'), { name: 'Del Radio' })).body.radio;
    const start = nextHour(5);
    assert.equal((await victim.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start, hours: 2 })).status, 201);
    const list = await club.sa.get(club.api('/users'));
    assert.equal(list.body.users.find((u) => u.callsign === 'VIC1').reservationCount, 2);
    assert.equal((await club.sa.del(club.api(`/users/${victim.id}`))).status, 200);
    const res = await club.sa.get(club.api(`/reservations?start=${start}&end=${start + 4 * HOUR}&radioId=${radio.id}`));
    assert.equal(res.body.reservations.length, 0);
    assert.equal((await victim.c.get(club.api('/me'))).status, 401);
    // Cannot delete yourself.
    const self = (await club.sa.get(club.api('/me'))).body.user;
    assert.equal((await admin.c.del(club.api(`/users/${(await admin.c.get(club.api('/me'))).body.user.id}`))).status, 400);
    assert.ok(self);
  });
});

describe('radios', () => {
  let club;
  let op;
  before(async () => {
    club = await makeClub('RADIOS1');
    op = await addPerson(club, club.sa, { callsign: 'RO1', role: 'user' });
  });

  it('creates, lists and rejects duplicate radios', async () => {
    const r = await club.sa.post(club.api('/radios'), { name: 'IC-7610', description: 'Hilltop, 100 W' });
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.body.radio).sort(), [
      'active', 'config', 'description', 'id', 'kind', 'latitude', 'location', 'longitude', 'name', 'sortOrder', 'status', 'statusUpdatedAt', 'statusUpdatedBy',
    ]);
    assert.equal(r.body.radio.status, null);
    assert.equal(r.body.radio.active, true);
    const dup = await club.sa.post(club.api('/radios'), { name: 'ic-7610' });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error, 'radio_exists');
    assert.equal((await club.sa.post(club.api('/radios'), { name: 'Rude Fuck' })).body.error, 'offensive');
    await club.sa.post(club.api('/radios'), { name: 'Backup' });
    const list = await op.c.get(club.api('/radios'));
    assert.deepEqual(list.body.radios.map((x) => x.name), ['IC-7610', 'Backup']);
  });

  it('sets each of the four statuses and rejects others', async () => {
    const radio = (await op.c.get(club.api('/radios'))).body.radios[0];
    for (const status of ['available', 'radio_down', 'power_off', 'off_notice']) {
      const r = await club.sa.put(club.api(`/radios/${radio.id}/status`), { status });
      assert.equal(r.status, 200);
      assert.equal(r.body.radio.status, status);
      assert.equal(r.body.radio.statusUpdatedBy, club.body.adminCallsign);
      assert.ok(r.body.radio.statusUpdatedAt > 0);
    }
    const bad = await club.sa.put(club.api(`/radios/${radio.id}/status`), { status: 'broken' });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'invalid_status');
    assert.equal((await op.c.put(club.api(`/radios/${radio.id}/status`), { status: 'available' })).status, 403);
  });

  it('enforces the 512 character config limit and flattens newlines', async () => {
    const radio = (await op.c.get(club.api('/radios'))).body.radios[0];
    const ok = await club.sa.patch(club.api(`/radios/${radio.id}`), { config: 'Server: a.example\nPort: 1234\n\n  Mode: USB' });
    assert.equal(ok.body.radio.config, 'Server: a.example Port: 1234 Mode: USB');
    const exactly = await club.sa.patch(club.api(`/radios/${radio.id}`), { config: 'x'.repeat(512) });
    assert.equal(exactly.status, 200);
    const tooLong = await club.sa.patch(club.api(`/radios/${radio.id}`), { config: 'x'.repeat(513) });
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.body.error, 'config_too_long');
    assert.equal((await club.sa.patch(club.api(`/radios/${radio.id}`), { config: 'this is bullshit' })).body.error, 'offensive');
  });

  it('parses grid squares and lat/lon, rejects nonsense, and retires radios', async () => {
    const radio = (await op.c.get(club.api('/radios'))).body.radios[0];
    const grid = await club.sa.patch(club.api(`/radios/${radio.id}`), { location: 'FN43' });
    assert.equal(grid.body.radio.location, 'FN43');
    assert.ok(Math.abs(grid.body.radio.latitude - 43.5) < 0.01);
    assert.ok(Math.abs(grid.body.radio.longitude - -71) < 0.01);
    const ll = await club.sa.patch(club.api(`/radios/${radio.id}`), { location: '43.66, -70.26' });
    assert.equal(ll.body.radio.latitude, 43.66);
    assert.equal(ll.body.radio.longitude, -70.26);
    const bad = await club.sa.patch(club.api(`/radios/${radio.id}`), { location: 'somewhere' });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'invalid_location');
    const clear = await club.sa.patch(club.api(`/radios/${radio.id}`), { location: '' });
    assert.equal(clear.body.radio.latitude, null);
    const renamed = await club.sa.patch(club.api(`/radios/${radio.id}`), { name: 'Backup' });
    assert.equal(renamed.body.error, 'radio_exists');

    const backup = (await op.c.get(club.api('/radios'))).body.radios[1];
    await club.sa.patch(club.api(`/radios/${backup.id}`), { active: false });
    assert.equal((await op.c.get(club.api('/radios'))).body.radios.length, 1);
    assert.equal((await club.sa.get(club.api('/radios?all=1'))).body.radios.length, 2);
    const hidden = await op.c.post(club.api('/reservations'), { radioId: backup.id, startUtc: nextHour(3) });
    assert.equal(hidden.status, 404);
    assert.equal(hidden.body.error, 'radio_not_found');
  });

  it('refuses to delete a radio with reservations unless forced', async () => {
    const r = (await club.sa.post(club.api('/radios'), { name: 'Temp' })).body.radio;
    await op.c.post(club.api('/reservations'), { radioId: r.id, startUtc: nextHour(30), hours: 3 });
    const d = await club.sa.del(club.api(`/radios/${r.id}`));
    assert.equal(d.status, 409);
    assert.equal(d.body.error, 'radio_has_reservations');
    assert.equal(d.body.reservations, 3);
    assert.equal((await club.sa.del(club.api(`/radios/${r.id}?force=1`))).body.ok, true);
    assert.equal((await club.sa.del(club.api(`/radios/${r.id}`))).status, 404);
  });
});

describe('reservations', () => {
  let club;
  let radio;
  let op1;
  let op2;
  let admin;
  before(async () => {
    club = await makeClub('RESERV1');
    radio = (await club.sa.post(club.api('/radios'), { name: 'IC-7610' })).body.radio;
    op1 = await addPerson(club, club.sa, { callsign: 'RS1', role: 'user' });
    op2 = await addPerson(club, club.sa, { callsign: 'RS2', role: 'user' });
    admin = await addPerson(club, club.sa, { callsign: 'RSA', role: 'admin' });
  });

  it('books a 6 hour block, lists it, and returns the first reservation', async () => {
    const start = nextHour(10);
    const r = await op1.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start, hours: 6, description: 'CQ WW' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.reservations.length, 6);
    assert.deepEqual(r.body.reservation, r.body.reservations[0]);
    assert.deepEqual(Object.keys(r.body.reservation).sort(), ['callsign', 'description', 'endUtc', 'id', 'radioId', 'startUtc', 'userId']);
    assert.equal(r.body.reservation.callsign, 'RS1');
    assert.equal(r.body.reservation.startUtc, start);
    assert.equal(r.body.reservation.endUtc, start + HOUR);
    assert.equal(r.body.reservations[5].startUtc, start + 5 * HOUR);
    assert.equal(r.body.reservations[5].description, 'CQ WW');
    const list = await op2.c.get(club.api(`/reservations?start=${start}&end=${start + 10 * HOUR}&radioId=${radio.id}`));
    assert.equal(list.body.reservations.length, 6);
    const all = await op2.c.get(club.api(`/reservations?start=${start}&end=${start + 10 * HOUR}`));
    assert.equal(all.body.reservations.length, 6);
    assert.equal((await op2.c.get(club.api('/reservations?start=0&end=99999999'))).status, 400);
    assert.equal((await op2.c.get(club.api('/reservations?start=x&end=5'))).status, 400);
  });

  it('overlap gives 409 with the conflicts list and books nothing', async () => {
    const start = nextHour(10);
    const r = await op2.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start + 4 * HOUR, hours: 4 });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'hours_taken');
    assert.equal(r.body.conflicts.length, 2);
    assert.deepEqual(r.body.conflicts.map((c) => c.startUtc), [start + 4 * HOUR, start + 5 * HOUR]);
    assert.equal(r.body.conflicts[0].callsign, 'RS1');
    const list = await op2.c.get(club.api(`/reservations?start=${start}&end=${start + 20 * HOUR}&radioId=${radio.id}`));
    assert.equal(list.body.reservations.length, 6);
    const one = await op2.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start, hours: 1 });
    assert.equal(one.status, 409);
    assert.equal(one.body.conflicts.length, 1);
  });

  it('validates hours, description, start and moderation', async () => {
    const start = nextHour(40);
    const post = (b) => op2.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start, ...b });
    assert.equal((await post({ hours: 49 })).status, 400);
    assert.equal((await post({ hours: 49 })).body.error, 'invalid_field');
    assert.equal((await post({ hours: 0 })).status, 400);
    const long = await post({ description: 'x'.repeat(51) });
    assert.equal(long.status, 400);
    assert.equal(long.body.field, 'description');
    const rude = await post({ description: 'what the fuck' });
    assert.equal(rude.status, 400);
    assert.equal(rude.body.error, 'offensive');
    assert.equal((await post({ startUtc: start + 5 })).status, 400);
    assert.equal((await post({ radioId: 'abc' })).status, 400);
    assert.equal((await post({ radioId: 99999 })).body.error, 'radio_not_found');
    const fifty = await post({ description: 'y'.repeat(50), hours: 48 });
    assert.equal(fifty.status, 201);
    assert.equal(fifty.body.reservations.length, 48);
  });

  it('operators cannot book finished hours; admins can', async () => {
    const past = Math.floor(nowS() / HOUR) * HOUR - 5 * HOUR;
    const r = await op1.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: past });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'hour_passed');
    const a = await admin.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: past });
    assert.equal(a.status, 201);
    // The current hour is still open to operators.
    const cur = await op2.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: Math.floor(nowS() / HOUR) * HOUR });
    assert.equal(cur.status, 201);
  });

  it('release rules: owner and admins only', async () => {
    const start = nextHour(200);
    const r = await op1.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start, hours: 2 });
    const [a, b] = r.body.reservations;
    const other = await op2.c.del(club.api(`/reservations/${a.id}`));
    assert.equal(other.status, 403);
    assert.equal(other.body.error, 'forbidden');
    assert.equal((await op1.c.del(club.api(`/reservations/${a.id}`))).body.ok, true);
    assert.equal((await op1.c.del(club.api(`/reservations/${a.id}`))).status, 404);
    assert.equal((await op1.c.del(club.api('/reservations/abc'))).status, 404);
    assert.equal((await admin.c.del(club.api(`/reservations/${b.id}`))).body.ok, true);
    const left = await op1.c.get(club.api(`/reservations?start=${start}&end=${start + 5 * HOUR}`));
    assert.equal(left.body.reservations.length, 0);
  });

  it('keeps reservations isolated between clubs', async () => {
    const other = await makeClub('RESERV2');
    const otherRadio = (await other.sa.post(other.api('/radios'), { name: 'IC-7610' })).body.radio;
    const start = nextHour(300);
    const r = await other.sa.post(other.api('/reservations'), { radioId: otherRadio.id, startUtc: start });
    assert.equal(r.status, 201);
    // Same radio name, different club: booking the other club's radio id is refused.
    const cross = await op1.c.post(club.api('/reservations'), { radioId: otherRadio.id, startUtc: start });
    assert.equal(cross.status, 404);
    assert.equal((await op1.c.del(club.api(`/reservations/${r.body.reservation.id}`))).status, 404);
    // And a session from one club does not work in the other.
    assert.equal((await op1.c.get(`/RESERV2/api/me`)).status, 401);
  });
});

describe('desktop feed and long poll', () => {
  let club;
  let radio;
  let op;
  const feed = (q, c = anon) => c.get(`/${club.call}/api/public/schedule?${q}`);
  before(async () => {
    club = await makeClub('FEED1', { language: 'fr' });
    radio = (await club.sa.post(club.api('/radios'), { name: 'IC-7610' })).body.radio;
    await club.sa.patch(club.api(`/radios/${radio.id}`), { config: 'Server 1', location: '43.66, -70.26' });
    await club.sa.put(club.api(`/radios/${radio.id}/status`), { status: 'available' });
    op = await addPerson(club, club.sa, { callsign: 'FD1', role: 'user' });
  });

  it('serves the public feed shape (no sign-in needed)', async () => {
    const curHour = Math.floor(nowS() / HOUR) * HOUR;
    const b = await op.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: curHour, description: 'CQ WW' });
    assert.equal(b.status, 201);
    const r = await feed('radio=ic-7610');
    assert.equal(r.status, 200);
    assert.equal(r.res.headers.get('cache-control'), 'no-store');
    const f = r.body;
    assert.equal(f.title, 'Club FEED1');
    assert.equal(f.clubCallsign, 'FEED1');
    assert.equal(f.radio, 'IC-7610');
    assert.match(f.version, /^[0-9a-z]+-\d+-\d+$/);
    assert.equal(f.status, 'available');
    assert.equal(f.statusLabel, 'Disponible, vérifiez la connexion Internet'); // club language
    assert.equal(f.statusUpdatedBy, 'SFEED1'.slice(0, 12));
    assert.ok(f.statusUpdatedAt > 0);
    assert.equal(f.config, 'Server 1');
    assert.equal(f.latitude, 43.66);
    assert.equal(f.longitude, -70.26);
    assert.equal(f.dayEndUtc - f.dayStartUtc, 86400);
    assert.ok(f.nowUtc >= f.dayStartUtc && f.nowUtc < f.dayEndUtc);
    assert.deepEqual(f.reservations, [{ callsign: 'FD1', startUtc: curHour, endUtc: curHour + HOUR, description: 'CQ WW' }]);
    assert.equal((await feed('radio=nope')).body.error, 'radio_not_found');
    assert.equal((await feed('radio=nope')).status, 404);
    assert.equal((await feed('')).status, 400);
  });

  it('holds a request with the current version for about FEED_WAIT_MS', async () => {
    const v = (await feed('radio=IC-7610')).body.version;
    const t0 = Date.now();
    const r = await feed(`radio=IC-7610&since=${encodeURIComponent(v)}`);
    const dt = Date.now() - t0;
    assert.equal(r.status, 200);
    assert.equal(r.body.version, v);
    assert.ok(dt >= 450 && dt < 5000, `held ${dt} ms`);
    // A stale version returns at once.
    const t1 = Date.now();
    const s = await feed('radio=IC-7610&since=old-0-0');
    assert.ok(Date.now() - t1 < 450);
    assert.equal(s.body.version, v);
  });

  it('wakes the held request immediately when a booking happens', async () => {
    const v = (await feed('radio=IC-7610')).body.version;
    const t0 = Date.now();
    const held = feed(`radio=IC-7610&since=${encodeURIComponent(v)}`);
    await sleep(150);
    const start = nextHour(60);
    assert.equal((await op.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start })).status, 201);
    const r = await held;
    const dt = Date.now() - t0;
    assert.notEqual(r.body.version, v);
    assert.ok(dt < 550, `woken after ${dt} ms`);
  });

  it('wakes on status change, and a client disconnect does not break later polls', async () => {
    const v = (await feed('radio=IC-7610')).body.version;
    const held = feed(`radio=IC-7610&since=${encodeURIComponent(v)}`);
    await sleep(100);
    await club.sa.put(club.api(`/radios/${radio.id}/status`), { status: 'power_off' });
    const r = await held;
    assert.equal(r.body.status, 'power_off');
    assert.notEqual(r.body.version, v);

    const ac = new AbortController();
    const abortable = new Client(srv.base).raw('GET', `/${club.call}/api/public/schedule?radio=IC-7610&since=${encodeURIComponent(r.body.version)}`, undefined, { signal: ac.signal }).catch((e) => e);
    await sleep(100);
    ac.abort();
    assert.ok((await abortable) instanceof Error);
    assert.equal((await feed('radio=IC-7610')).status, 200);
  });

  it('hides retired radios from the feed', async () => {
    const r2 = (await club.sa.post(club.api('/radios'), { name: 'Old' })).body.radio;
    assert.equal((await feed('radio=Old')).status, 200);
    await club.sa.patch(club.api(`/radios/${r2.id}`), { active: false });
    assert.equal((await feed('radio=Old')).status, 404);
  });
});

describe('schedule change emails', () => {
  let club;
  let radio;
  let op1;
  let op2;
  before(async () => {
    club = await makeClub('NOTIFY1', { language: 'en' });
    radio = (await club.sa.post(club.api('/radios'), { name: 'IC-7610' })).body.radio;
    op1 = await addPerson(club, club.sa, { callsign: 'NT1', role: 'user' });
    op2 = await addPerson(club, club.sa, { callsign: 'NT2', role: 'user' });
  });

  it('batches one actor\'s changes into one message to every user', async () => {
    await sleep(1200); // let earlier notifications flush
    await clearOutbox();
    const start = nextHour(20);
    assert.equal((await op1.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start, hours: 3, description: 'Field Day' })).status, 201);
    assert.equal((await op1.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start + 10 * HOUR })).status, 201);
    assert.equal((await outbox()).length, 0, 'nothing is sent inside the batching window');
    await sleep(1500);
    const mails = await outbox();
    assert.equal(mails.length, 1, `got ${mails.length} messages`);
    const m = mails[0];
    assert.equal(m.tag, 'schedule-change');
    assert.deepEqual([...m.recipients].sort(), [
      'nt1@example.org', 'nt2@example.org', club.body.adminEmail,
    ].sort());
    assert.match(m.subject, /NT1 reserved 4 hours on IC-7610/);
    assert.match(m.html, /Field Day/);
    assert.match(m.text, /Field Day/);
    assert.match(m.html, /Reserved/);
    assert.match(m.html, /scheduler\.remote\.radio/);
  });

  it('cancels out a reserve followed by a release inside the window', async () => {
    await clearOutbox();
    const start = nextHour(50);
    const r = await op1.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start });
    assert.equal((await op1.c.del(club.api(`/reservations/${r.body.reservation.id}`))).status, 200);
    await sleep(1200);
    assert.equal((await outbox()).length, 0);
  });

  it('reports releases by an admin under the admin\'s name, with the owner noted', async () => {
    const start = nextHour(70);
    const r = await op2.c.post(club.api('/reservations'), { radioId: radio.id, startUtc: start });
    await sleep(1200);
    await clearOutbox();
    assert.equal((await club.sa.del(club.api(`/reservations/${r.body.reservation.id}`))).status, 200);
    await sleep(1200);
    const mails = await outbox();
    assert.equal(mails.length, 1);
    assert.match(mails[0].subject, new RegExp(`${club.body.adminCallsign} released 1 hour on IC-7610`));
    assert.match(mails[0].html, /NT2&#039;s hour|NT2's hour/);
  });
});

describe('station information page and club details', () => {
  let club;
  let op;
  before(async () => {
    club = await makeClub('INFO1');
    op = await addPerson(club, club.sa, { callsign: 'IN1', role: 'user' });
  });

  it('sanitizes HTML with the allowlist and keeps allowed tags', async () => {
    const dirty =
      '<h2>Title</h2><p>Hello <strong>bold</strong> <em>it</em></p><script>alert(1)</script>' +
      '<img src=x onerror=alert(1)><img src="https://example.org/a.png" alt="A" width="20" onclick="x()">' +
      '<a href="javascript:alert(1)">bad</a><a href=" JaVaScRiPt:alert(2)">bad2</a><a href="https://example.org/" title="T" onclick="x()">good</a>' +
      '<a href="mailto:me@example.org">mail</a><img src="http://example.org/insecure.png">' +
      '<iframe src="https://evil.example"></iframe><table><tbody><tr><td>cell</td></tr></tbody></table>' +
      '<ul><li>one</li></ul><span style="color:red" class="x">span</span>';
    const r = await club.sa.patch(club.api('/club'), { configHtml: dirty });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const html = r.body.club.configHtml;
    assert.doesNotMatch(html, /<script/i);
    assert.doesNotMatch(html, /<iframe/i);
    assert.doesNotMatch(html, /onerror|onclick/i);
    assert.doesNotMatch(html, /javascript:/i);
    assert.doesNotMatch(html, /style=|class=/i);
    assert.doesNotMatch(html, /http:\/\/example\.org\/insecure/);
    assert.match(html, /<h2>Title<\/h2>/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<img src="https:\/\/example\.org\/a\.png" alt="A" width="20">/);
    assert.match(html, /<a href="https:\/\/example\.org\/" title="T" rel="noopener noreferrer" target="_blank">good<\/a>/);
    assert.match(html, /<a href="mailto:me@example\.org" rel="noopener noreferrer" target="_blank">mail<\/a>/);
    assert.match(html, /<table><tbody><tr><td>cell<\/td><\/tr><\/tbody><\/table>/);
    assert.match(html, /<ul><li>one<\/li><\/ul>/);
    // Public, and returned unchanged to anyone.
    const pub = await new Client(srv.base).get(club.api('/club'));
    assert.equal(pub.body.club.configHtml, html);
  });

  it('limits the page to 20,000 characters and moderates its text', async () => {
    const big = await club.sa.patch(club.api('/club'), { configHtml: `<p>${'a'.repeat(20000)}</p>` });
    assert.equal(big.status, 400);
    assert.equal(big.body.field, 'configHtml');
    const rude = await club.sa.patch(club.api('/club'), { configHtml: '<p>this is <b>bullshit</b></p>' });
    assert.equal(rude.body.error, 'offensive');
  });

  it('updates club details with moderation, validation, and logo set/remove', async () => {
    const ok = await club.sa.patch(club.api('/club'), { name: 'New Name ARC', location: 'Augusta, Maine', language: 'de', email: 'new@example.org' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.club.name, 'New Name ARC');
    assert.equal(ok.body.club.language, 'de');
    assert.equal((await club.sa.patch(club.api('/club'), { name: 'Shitty Club' })).body.error, 'offensive');
    assert.equal((await club.sa.patch(club.api('/club'), { location: 'Fuckville' })).body.error, 'offensive');
    assert.equal((await club.sa.patch(club.api('/club'), { name: 'x' })).body.field, 'name');
    assert.equal((await club.sa.patch(club.api('/club'), { language: 'xx' })).body.field, 'language');
    assert.equal((await club.sa.patch(club.api('/club'), { email: 'bad' })).body.field, 'email');
    assert.equal((await op.c.patch(club.api('/club'), { name: 'Hijack' })).status, 403);
    assert.equal((await anon.get(club.api('/club'))).body.club.name, 'New Name ARC');

    const withLogo = await club.sa.patch(club.api('/club'), { logo: PNG_1x1 });
    assert.equal(withLogo.body.club.logoUrl, '/INFO1/logo.png');
    assert.equal((await anon.raw('GET', '/INFO1/logo.png')).status, 200);
    assert.equal((await club.sa.patch(club.api('/club'), { logo: 'data:image/gif;base64,R0lGODlh' })).body.field, 'logo');
    const removed = await club.sa.patch(club.api('/club'), { logo: null });
    assert.equal(removed.body.club.logoUrl, null);
    assert.equal((await anon.get('/INFO1/logo.png')).status, 404);
  });
});

describe('club deletion', () => {
  it('only the super admin can delete the club, and only with the callsign as confirmation', async () => {
    const club = await makeClub('DELME1', { logo: PNG_1x1 });
    const admin = await addPerson(club, club.sa, { callsign: 'DA1', role: 'admin' });
    const radio = (await club.sa.post(club.api('/radios'), { name: 'R1' })).body.radio;
    await club.sa.post(club.api('/reservations'), { radioId: radio.id, startUtc: nextHour(4) });

    const denied = await admin.c.del(club.api('/club'), { confirm: 'DELME1' });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error, 'forbidden');
    assert.equal((await club.sa.del(club.api('/club'), { confirm: 'WRONG' })).status, 400);
    assert.equal((await club.sa.get(club.api('/club'))).status, 200);

    const r = await club.sa.del(club.api('/club'), { confirm: 'DELME1' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true });
    assert.equal(club.sa.cookies.size, 0);
    const gone = await anon.get(club.api('/club'));
    assert.equal(gone.status, 404);
    assert.equal(gone.body.error, 'club_not_found');
    assert.equal((await anon.get('/DELME1/logo.png')).status, 404);
    assert.equal((await anon.raw('GET', '/DELME1')).status, 404);
    assert.equal((await anon.get('/api/clubs/check?callsign=DELME1')).body.available, true);
    assert.equal((await admin.c.get(club.api('/me'))).status, 404);
  });
});

void nextIp;

describe('site owner console', () => {
  const OWNER = 'owner@example.org';
  const ownerMail = async () => (await outbox()).find((m) => m.tag === 'owner-link' && m.recipients.includes(OWNER));
  const tokenOf = (mail) => /owner\?token=([A-Za-z0-9_-]+)/.exec(mail.html)[1];

  it('serves the /owner page and refuses the API without a session', async () => {
    const page = await anon.raw('GET', '/owner');
    assert.equal(page.status, 200);
    assert.equal((await anon.get('/api/owner/clubs')).status, 401);
    assert.equal((await anon.get('/api/owner/me')).status, 401);
    // OWNER cannot be taken as a club callsign.
    const check = await anon.get('/api/clubs/check?callsign=OWNER');
    assert.equal(check.body.valid, false);
  });

  it('only emails a sign-in link to the owner address, and never says which address it is', async () => {
    await anon.del('/api/dev/outbox');
    const stranger = await new Client(srv.base).post('/api/owner/login-link', { email: 'someone@example.org' });
    assert.equal(stranger.status, 200);
    assert.deepEqual(stranger.body, { ok: true });
    assert.equal((await outbox()).filter((m) => m.tag === 'owner-link').length, 0);

    const owner = await new Client(srv.base).post('/api/owner/login-link', { email: '  Owner@Example.org ' });
    assert.deepEqual(owner.body, { ok: true });
    const mail = await ownerMail();
    assert.ok(mail, 'owner link email sent');
    assert.match(mail.html, /\/owner\?token=/);
  });

  it('signs in once per link, lists every club, and deletes any club with a typed confirmation', async () => {
    const victim = await makeClub('OWNDEL1');
    const radio = (await victim.sa.post(victim.api('/radios'), { name: 'IC-7300' })).body.radio;
    const now = Math.floor(Date.now() / 1000);
    await victim.sa.post(victim.api('/reservations'), { radioId: radio.id, startUtc: now - (now % 3600) + 3 * 3600, hours: 2 });
    await makeClub('OWNKEEP1');

    await anon.del('/api/dev/outbox');
    const owner = new Client(srv.base);
    await owner.post('/api/owner/login-link', { email: OWNER });
    const token = tokenOf(await ownerMail());

    const login = await owner.post('/api/owner/token-login', { token });
    assert.equal(login.status, 200);
    assert.equal(login.body.email, OWNER);
    const setCookie = login.res.headers.get('set-cookie');
    assert.match(setCookie, /rrs_owner=/);
    assert.match(setCookie, /Path=\/api\/owner/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);

    // The same link cannot be used twice.
    assert.equal((await new Client(srv.base).post('/api/owner/token-login', { token })).status, 400);
    assert.equal((await new Client(srv.base).post('/api/owner/token-login', { token: 'nope' })).status, 400);

    assert.equal((await owner.get('/api/owner/me')).body.email, OWNER);
    const list = (await owner.get('/api/owner/clubs')).body.clubs;
    const row = list.find((c) => c.callsign === 'OWNDEL1');
    assert.ok(row && list.some((c) => c.callsign === 'OWNKEEP1'));
    assert.equal(row.radios, 1);
    assert.equal(row.reservations, 2);
    assert.equal(row.users, 1);
    assert.equal(row.superAdmin.callsign, victim.body.adminCallsign);

    // A club super admin's session does not open the owner console.
    assert.equal((await victim.sa.get('/api/owner/clubs')).status, 401);

    // CSRF header required, and the callsign must be typed.
    assert.equal((await owner.del('/api/owner/clubs/OWNDEL1', { confirm: 'OWNDEL1' }, { csrf: false })).status, 403);
    assert.equal((await owner.del('/api/owner/clubs/OWNDEL1', { confirm: 'WRONG' })).status, 400);
    assert.equal((await owner.del('/api/owner/clubs/NOSUCH9', { confirm: 'NOSUCH9' })).status, 404);

    const del = await owner.del('/api/owner/clubs/OWNDEL1', { confirm: 'owndel1', reason: 'Test of owner removal' });
    assert.equal(del.status, 200);
    assert.equal((await anon.get('/OWNDEL1/api/club')).status, 404);
    assert.equal((await anon.raw('GET', '/OWNDEL1')).status, 404);
    assert.equal((await victim.sa.get(victim.api('/me'))).status, 404); // club gone entirely
    assert.equal((await anon.get('/OWNKEEP1/api/club')).status, 200, 'other clubs untouched');

    const audit = (await owner.get('/api/owner/audit')).body.entries;
    assert.equal(audit[0].callsign, 'OWNDEL1');
    assert.equal(audit[0].action, 'delete_club');
    assert.match(audit[0].detail, /Test of owner removal/);
    assert.match(audit[0].detail, /2 bookings/);

    // The callsign is free again.
    assert.equal((await anon.get('/api/clubs/check?callsign=OWNDEL1')).body.available, true);

    // Sign out ends the session.
    assert.equal((await owner.post('/api/owner/logout')).status, 200);
    assert.equal((await owner.get('/api/owner/clubs')).status, 401);
  });
});

describe('club callsigns', () => {
  let club;
  let station;
  let call;
  let opA;
  let opB;
  const hourStart = (offsetHours) => {
    const t = Math.floor(Date.now() / 1000) + offsetHours * 3600;
    return t - (t % 3600);
  };

  before(async () => {
    club = await makeClub('CALLS1');
    station = (await club.sa.post(club.api('/radios'), { name: 'IC-7610' })).body.radio;
    opA = await addPerson(club, club.sa, { callsign: 'CA1A', role: 'user' });
    opB = await addPerson(club, club.sa, { callsign: 'CA1B', role: 'user' });
  });

  it('adds a club callsign (upper-cased), validates it and refuses duplicates', async () => {
    const r = await club.sa.post(club.api('/radios'), { kind: 'callsign', name: 'w1aw', description: 'Club call' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    call = r.body.radio;
    assert.equal(call.name, 'W1AW');
    assert.equal(call.kind, 'callsign');
    assert.equal(station.kind, 'station');

    for (const bad of ['HELLO', '12', 'W1AW/QRP/X', '']) {
      const x = await club.sa.post(club.api('/radios'), { kind: 'callsign', name: bad });
      assert.equal(x.status, 400, bad);
      assert.equal(x.body.field, 'callsign');
    }
    assert.equal((await club.sa.post(club.api('/radios'), { kind: 'callsign', name: 'W1AW' })).status, 409);
    assert.equal((await club.sa.post(club.api('/radios'), { kind: 'antenna', name: 'X' })).status, 400);
    assert.ok((await club.sa.post(club.api('/radios'), { kind: 'callsign', name: 'VE1/W1AW' })).status === 201);
    // Operators cannot add callsigns.
    assert.equal((await opA.c.post(club.api('/radios'), { kind: 'callsign', name: 'K1ABC' })).status, 403);
  });

  it('lists stations first, then club callsigns, for everyone signed in', async () => {
    const list = (await opA.c.get(club.api('/radios'))).body.radios;
    const kinds = list.map((r) => r.kind);
    assert.deepEqual(kinds, [...kinds].sort().reverse(), 'stations before callsigns');
    assert.ok(list.some((r) => r.name === 'W1AW' && r.kind === 'callsign'));
  });

  it('has no station status, configuration or location', async () => {
    assert.equal((await club.sa.put(club.api(`/radios/${call.id}/status`), { status: 'available' })).status, 400);
    assert.equal((await club.sa.patch(club.api(`/radios/${call.id}`), { config: 'x' })).status, 400);
    assert.equal((await club.sa.patch(club.api(`/radios/${call.id}`), { location: 'FN43' })).status, 400);
    // Name and description can be edited; the name is re-validated and upper-cased.
    const ok = await club.sa.patch(club.api(`/radios/${call.id}`), { name: 'w1aw', description: 'Club call, contests' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.radio.name, 'W1AW');
    assert.equal(ok.body.radio.description, 'Club call, contests');
    assert.equal((await club.sa.patch(club.api(`/radios/${call.id}`), { name: 'NOT A CALL' })).status, 400);
  });

  it('is booked exactly like a station: one operator at a time, independent of the radios', async () => {
    const start = hourStart(30);
    const a = await opA.c.post(club.api('/reservations'), { radioId: call.id, startUtc: start, hours: 4, description: 'CQ WW CW' });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.equal(a.body.reservations.length, 4);

    // Someone else cannot hold the callsign for any of those hours.
    const b = await opB.c.post(club.api('/reservations'), { radioId: call.id, startUtc: start + 2 * 3600, hours: 3 });
    assert.equal(b.status, 409);
    assert.equal(b.body.error, 'hours_taken');
    assert.deepEqual(b.body.conflicts.map((x) => x.startUtc), [start + 2 * 3600, start + 3 * 3600]);

    // The station's schedule is separate.
    const s = await opB.c.post(club.api('/reservations'), { radioId: station.id, startUtc: start, hours: 2 });
    assert.equal(s.status, 201);

    const listed = await opB.c.get(club.api(`/reservations?start=${start}&end=${start + 86400}&radioId=${call.id}`));
    assert.equal(listed.body.reservations.length, 4);
    assert.ok(listed.body.reservations.every((r) => r.callsign === 'CA1A' && r.description === 'CQ WW CW'));
  });

  it('is not served on the desktop feed, and deleting one with bookings needs force', async () => {
    assert.equal((await anon.get(`/${club.call}/api/public/schedule?radio=W1AW`)).status, 404);
    assert.equal((await anon.get(`/${club.call}/api/public/schedule?radio=IC-7610`)).status, 200);
    const del = await club.sa.del(club.api(`/radios/${call.id}`));
    assert.equal(del.status, 409);
    assert.equal(del.body.error, 'radio_has_reservations');
    assert.equal((await club.sa.del(club.api(`/radios/${call.id}?force=1`))).status, 200);
  });
});