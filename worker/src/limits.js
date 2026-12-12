/** Fixed-window rate limiter stored in D1 (table rate_limits). */
import { fail, now } from './db.js';

export const LIMITS = {
  login: { max: 10, window: 15 * 60 },
  password: { max: 10, window: 15 * 60 },
  forgot: { max: 5, window: 3600 },
  createClub: { max: 5, window: 3600 },
  invite: { max: 50, window: 86400 },
};

/**
 * Count one attempt for `key`. Returns true while the attempt is within the
 * limit, false once the window's budget is spent.
 */
export async function hit(env, key, limit) {
  const t = now();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start <= ?2 - ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start <= ?2 - ?3 THEN ?2 ELSE window_start END
     RETURNING count`
  )
    .bind(key, t, limit.window)
    .first();
  // Opportunistic cleanup of old windows.
  if (Math.random() < 0.02) {
    await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(t - 2 * 86400).run();
  }
  return row.count <= limit.max;
}

/** hit() that throws 429 too_many_attempts when over the limit. */
export async function enforce(env, key, limit) {
  if (!(await hit(env, key, limit))) {
    fail(429, 'too_many_attempts', 'Too many attempts. Please try again later.');
  }
}
