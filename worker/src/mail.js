/** Outbound mail: Mailgun HTTP API, or the outbox table when MAIL_ENABLED = "false". */
import { run, now } from './db.js';

const BATCH = 1000; // Mailgun's per-request recipient limit
export const DEFAULT_FROM = 'Remote Radio Scheduler <noreply@scheduler.remote.radio>';

/**
 * Build the Mailgun "send message" request. Several recipients are sent as one
 * batch with recipient-variables, so each gets a separate copy and nobody sees
 * the other addresses.
 */
export function mailgunRequest(env, msg) {
  const host = String(env.MAILGUN_REGION).toUpperCase() === 'EU' ? 'api.eu.mailgun.net' : 'api.mailgun.net';
  const body = new URLSearchParams();
  body.append('from', env.MAIL_FROM || DEFAULT_FROM);
  for (const to of msg.to) body.append('to', to);
  body.append('subject', msg.subject);
  body.append('html', msg.html);
  if (msg.text) body.append('text', msg.text);
  if (msg.replyTo) body.append('h:Reply-To', msg.replyTo);
  if (msg.tag) body.append('o:tag', msg.tag);
  if (msg.to.length > 1) {
    body.append('recipient-variables', JSON.stringify(Object.fromEntries(msg.to.map((t) => [t, {}]))));
  }
  return {
    url: `https://${host}/v3/${encodeURIComponent(env.MAILGUN_DOMAIN)}/messages`,
    headers: { Authorization: `Basic ${btoa(`api:${env.MAILGUN_API_KEY ?? ''}`)}` },
    body,
  };
}

/**
 * @param {object} env
 * @param {{to: string|string[], subject: string, html: string, text: string, tag?: string, replyTo?: string}} msg
 * @returns {Promise<boolean>} true when the message was accepted (or stored in the outbox)
 */
export async function sendMail(env, { to, subject, html, text, tag = 'mail', replyTo }) {
  const recipients = [...new Set((Array.isArray(to) ? to : [to]).filter(Boolean))];
  if (recipients.length === 0) return true;
  if (env.MAIL_ENABLED === 'false') {
    await run(
      env,
      'INSERT INTO outbox (created_at, recipients, subject, html, text, tag) VALUES (?, ?, ?, ?, ?, ?)',
      now(),
      JSON.stringify(recipients),
      subject,
      html,
      text,
      tag
    );
    return true;
  }
  if (!env.MAILGUN_API_KEY) {
    console.error('[mail] MAILGUN_API_KEY is not set; cannot send', subject);
    return false;
  }
  try {
    for (let i = 0; i < recipients.length; i += BATCH) {
      const req = mailgunRequest(env, { to: recipients.slice(i, i + BATCH), subject, html, text, tag, replyTo });
      const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: req.body });
      if (!res.ok) {
        console.error(`[mail] Mailgun HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error('[mail] send failed:', err?.message ?? err);
    return false;
  }
}
