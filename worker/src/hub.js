/**
 * ClubHub: one Durable Object per club.
 *  - per-radio change versions and long-poll waiters for the desktop feed
 *  - pending schedule-change emails, flushed by an alarm
 */
import { all, first } from './db.js';
import { sendMail } from './mail.js';
import { scheduleChangeEmail } from './emails.js';

export const MAX_WAITERS = 200;
const DEFAULT_NOTIFY_DELAY_MS = 120000;

export class ClubHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.boot = Date.now().toString(36);
    this.globalEpoch = 0;
    this.counters = new Map(); // radioId -> n
    this.waiters = new Map(); // radioId -> Set<wake()>
    this.waiterCount = 0;
  }

  version(radioId) {
    return `${this.boot}-${this.globalEpoch}-${this.counters.get(radioId) ?? 0}`;
  }

  bump(radioId) {
    if (radioId === undefined) {
      this.globalEpoch += 1;
      for (const set of this.waiters.values()) for (const wake of set) wake();
      this.waiters.clear();
      return;
    }
    this.counters.set(radioId, (this.counters.get(radioId) ?? 0) + 1);
    const set = this.waiters.get(radioId);
    if (set) {
      this.waiters.delete(radioId);
      for (const wake of set) wake();
    }
  }

  /** Resolve true when woken by a change, false on timeout, abort or when full. */
  waitForChange(radioId, ms, signal) {
    if (this.waiterCount >= MAX_WAITERS || signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      const finish = (changed) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.waiters.get(radioId)?.delete(wake);
        this.waiterCount -= 1;
        resolve(changed);
      };
      const wake = () => finish(true);
      const onAbort = () => finish(false);
      const timer = setTimeout(() => finish(false), ms);
      signal?.addEventListener('abort', onAbort);
      if (!this.waiters.has(radioId)) this.waiters.set(radioId, new Set());
      this.waiters.get(radioId).add(wake);
      this.waiterCount += 1;
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const json = (data) => Response.json(data);
    const radioId = url.searchParams.has('radioId') ? Number(url.searchParams.get('radioId')) : undefined;

    if (request.method === 'POST' && url.pathname === '/bump') {
      const body = await request.json().catch(() => ({}));
      this.bump(Number(body.radioId));
      return json({ ok: true });
    }
    if (request.method === 'POST' && url.pathname === '/bump-all') {
      this.bump();
      return json({ ok: true });
    }
    if (url.pathname === '/version') {
      return json({ version: this.version(radioId) });
    }
    if (url.pathname === '/wait') {
      const since = url.searchParams.get('since') ?? '';
      const ms = Math.max(0, Math.min(Number(url.searchParams.get('ms')) || 0, 60000));
      let changed = false;
      if (since === this.version(radioId)) {
        changed = await this.waitForChange(radioId, ms, request.signal);
      } else {
        changed = true;
      }
      return json({ version: this.version(radioId), changed });
    }
    if (request.method === 'POST' && url.pathname === '/queue') {
      const body = await request.json().catch(() => ({}));
      await this.queue(body);
      return json({ ok: true });
    }
    return new Response('not found', { status: 404 });
  }

  // ------------------------------------------------- batched notifications
  /** Accepts {clubId, actor, change} or {clubId, actor, changes: [...]}. */
  async queue({ clubId, actor, change, changes }) {
    const list = changes ?? (change ? [change] : []);
    if (!actor || list.length === 0) return;
    const pending = (await this.ctx.storage.get('pending')) ?? { clubId, actors: {} };
    pending.clubId = clubId;
    const entry = (pending.actors[actor.id] ??= { actor: { id: actor.id, callsign: actor.callsign }, changes: {} });
    for (const c of list) {
      const key = `${c.radioId}:${c.startUtc}`;
      const prior = entry.changes[key];
      if (prior && prior.action !== c.action) delete entry.changes[key]; // reserve then release cancels out
      else entry.changes[key] = c;
    }
    await this.ctx.storage.put('pending', pending);
    const delay = Number(this.env.NOTIFY_DELAY_MS ?? DEFAULT_NOTIFY_DELAY_MS);
    await this.ctx.storage.setAlarm(Date.now() + (Number.isFinite(delay) ? delay : DEFAULT_NOTIFY_DELAY_MS));
  }

  async alarm() {
    const pending = await this.ctx.storage.get('pending');
    await this.ctx.storage.delete('pending');
    if (!pending) return;
    const club = await first(
      this.env,
      'SELECT id, callsign, name, language, logo IS NOT NULL AS has_logo FROM clubs WHERE id = ?',
      pending.clubId
    );
    if (!club) return;
    const clubInfo = { id: club.id, callsign: club.callsign, name: club.name, language: club.language, hasLogo: !!club.has_logo };
    const users = await all(this.env, "SELECT email FROM users WHERE club_id = ? AND email <> ''", club.id);
    const recipients = [...new Set(users.map((u) => u.email))];
    for (const entry of Object.values(pending.actors)) {
      const changes = Object.values(entry.changes);
      if (changes.length === 0) continue;
      const msg = scheduleChangeEmail(this.env, clubInfo, entry.actor, changes);
      try {
        await sendMail(this.env, { to: recipients, ...msg, tag: 'schedule-change' });
      } catch (err) {
        console.error('[notify]', err?.message ?? err);
      }
    }
  }
}

// ------------------------------------------------------- Worker-side client
export function hubStub(env, clubId) {
  return env.HUB.get(env.HUB.idFromName(String(clubId)));
}

export async function hubPost(env, clubId, path, body) {
  try {
    await hubStub(env, clubId).fetch(`https://hub${path}`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    });
  } catch (err) {
    console.error('[hub]', path, err?.message ?? err);
  }
}

export const bump = (env, clubId, radioId) => hubPost(env, clubId, '/bump', { radioId });
export const bumpAll = (env, clubId) => hubPost(env, clubId, '/bump-all');
export const queueChange = (env, clubId, actor, changes) =>
  hubPost(env, clubId, '/queue', {
    clubId,
    actor: { id: actor.id, callsign: actor.callsign },
    changes,
  });
