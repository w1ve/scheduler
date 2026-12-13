/**
 * Email templates. Look copied from the 7Q scheduler emails (dark header, gold
 * rule and buttons, inline CSS, 600 px table). Every template returns
 * { subject, html, text } in the club's language; strings come from
 * i18n/emails/<lang>.json with a per-key fallback to English.
 */
import en from './i18n/emails/en.json';
import fr from './i18n/emails/fr.json';
import de from './i18n/emails/de.json';
import it from './i18n/emails/it.json';
import es from './i18n/emails/es.json';
import pt from './i18n/emails/pt.json';
import nl from './i18n/emails/nl.json';
import da from './i18n/emails/da.json';
import sv from './i18n/emails/sv.json';
import fi from './i18n/emails/fi.json';
import hr from './i18n/emails/hr.json';
import el from './i18n/emails/el.json';
import ja from './i18n/emails/ja.json';
import zh from './i18n/emails/zh.json';

const DICTS = { en, fr, de, it, es, pt, nl, da, sv, fi, hr, el, ja, zh };

export function makeT(lang) {
  const dict = DICTS[lang] ?? en;
  return (key, vars = {}) => {
    const s = dict[key] ?? en[key] ?? key;
    return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  };
}

const C = { gold: '#ffc800', dark: '#212529', gray: '#6c757d', light: '#f8f9fa', border: '#dee2e6', text: '#333333' };
const HEADING = "Montserrat,'Segoe UI',Arial,sans-serif";
const BODY = "'Roboto Slab',Georgia,'Times New Roman',serif";
const P = `font-family:${BODY};font-size:16px;line-height:1.7;color:${C.text};margin:0 0 18px 0;`;
const SP = `font-family:${BODY};font-size:15px;line-height:1.7;color:${C.text};margin:0 0 8px 0;`;
const CODE = 'font-family:Consolas,Monaco,monospace;font-size:15px;background:#fff4cc;padding:1px 6px;border-radius:3px;';

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
const e = escapeHtml;

const siteUrl = (env) => String(env.SITE_URL || 'https://scheduler.remote.radio').replace(/\/+$/, '');
const clubUrl = (env, club) => `${siteUrl(env)}/${club.callsign}`;

// ------------------------------------------------------------------ shell
function shell(env, club, t, lang, heading, bodyHtml, preheader) {
  const base = siteUrl(env);
  const header = club.hasLogo
    ? `<a href="${e(clubUrl(env, club))}" style="text-decoration:none;"><img src="${e(`${clubUrl(env, club)}/logo.png`)}" height="80" alt="${e(club.name)}" style="display:block;margin:0 auto 14px auto;height:80px;width:auto;max-width:520px;border:0;" /></a>
  <p style="font-family:${HEADING};font-size:15px;font-weight:700;color:#ffffff;margin:0;text-transform:uppercase;letter-spacing:1px;">${e(club.name)}</p>`
    : `<a href="${e(base)}" style="text-decoration:none;"><p style="font-family:${HEADING};font-size:20px;font-weight:700;color:#ffffff;margin:0;letter-spacing:1px;">${e(t('brand.title'))}</p></a>`;
  return `<!DOCTYPE html>
<html lang="${e(lang)}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light">
<title>${e(heading)}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700&family=Roboto+Slab:wght@400;700&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background-color:${C.light};color:${C.text};font-family:${BODY};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${e(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.light};padding:24px 0;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,0.1);">
<tr><td style="background-color:${C.dark};padding:28px 40px;text-align:center;">
  ${header}
</td></tr>
<tr><td style="background-color:${C.gold};height:4px;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:36px 40px;">
  <h1 style="font-family:${HEADING};font-size:22px;font-weight:700;color:${C.dark};margin:0 0 22px 0;">${e(heading)}</h1>
  ${bodyHtml}
</td></tr>
<tr><td style="background-color:${C.dark};padding:24px 40px;text-align:center;">
  <p style="font-family:${BODY};font-size:12px;color:rgba(255,255,255,0.7);margin:0 0 10px 0;">${e(t('footer.free_service'))}</p>
  <a href="${e(base)}" style="color:${C.gold};font-family:${HEADING};font-size:12px;text-decoration:none;">${e(t('brand.title'))}</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function button(label, href) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px auto;"><tr><td style="background-color:${C.gold};border-radius:4px;">
  <a href="${e(href)}" style="display:inline-block;padding:14px 32px;font-family:${HEADING};font-size:14px;font-weight:700;color:${C.dark};text-transform:uppercase;letter-spacing:1px;text-decoration:none;">${e(label)}</a>
</td></tr></table>`;
}

function step(n, title, body) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px 0;"><tr>
  <td width="44" valign="top" style="padding-top:2px;">
    <div style="width:32px;height:32px;line-height:32px;border-radius:16px;background-color:${C.gold};color:${C.dark};font-family:${HEADING};font-weight:700;font-size:15px;text-align:center;">${n}</div>
  </td>
  <td valign="top">
    <p style="font-family:${HEADING};font-size:16px;font-weight:700;color:${C.dark};margin:4px 0 8px 0;">${e(title)}</p>
    <p style="${SP}">${e(body)}</p>
  </td>
</tr></table>`;
}

function infoBox(rows) {
  const lines = rows
    .map(([label, value, code]) => {
      const v = code
        ? `<span style="${CODE}">${e(value)}</span>`
        : `<a href="${e(value)}" style="color:${C.dark};">${e(value.replace(/^https?:\/\//, ''))}</a>`;
      return `<p style="${SP}"><strong>${e(label)}:</strong> ${v}</p>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${C.light};border-left:4px solid ${C.gold};border-radius:4px;margin:0 0 28px 0;"><tr><td style="padding:18px 22px;">${lines}</td></tr></table>`;
}

/**
 * Render a list of blocks to both an HTML body and a plain-text body.
 * Blocks: {p}, {box:[[label,value,isCode]]}, {button:[label,url]}, {steps:[title,[[t,b]...]]},
 * {note}, {raw:{html,text}}.
 */
function compose(blocks) {
  const html = [];
  const text = [];
  for (const b of blocks) {
    if (b.p) {
      html.push(`<p style="${P}">${e(b.p)}</p>`);
      text.push(b.p, '');
    } else if (b.box) {
      html.push(infoBox(b.box));
      for (const [label, value] of b.box) text.push(`${label}: ${value}`);
      text.push('');
    } else if (b.button) {
      html.push(button(b.button[0], b.button[1]));
      text.push(`${b.button[0]}: ${b.button[1]}`, '');
    } else if (b.steps) {
      const [title, items] = b.steps;
      if (title) {
        html.push(`<p style="font-family:${HEADING};font-size:12px;font-weight:700;color:${C.gray};text-transform:uppercase;letter-spacing:1px;margin:0 0 14px 0;">${e(title)}</p>`);
        text.push(title.toUpperCase());
      }
      items.forEach(([tt, bb], i) => {
        html.push(step(i + 1, tt, bb));
        text.push(`${i + 1}. ${tt}`, `   ${bb}`);
      });
      text.push('');
    } else if (b.note) {
      html.push(`<p style="font-family:${BODY};font-size:13px;line-height:1.6;color:${C.gray};margin:0 0 12px 0;">${e(b.note)}</p>`);
      text.push(b.note, '');
    } else if (b.raw) {
      html.push(b.raw.html);
      text.push(b.raw.text, '');
    }
  }
  return { html: html.join('\n  '), text: text.join('\n').trim() };
}

function build(env, club, lang, subject, heading, blocks, preheader, t) {
  const body = compose(blocks);
  return {
    subject,
    html: shell(env, club, t, lang, heading, body.html, preheader || heading),
    text: `${heading}\n\n${body.text}\n\n--\n${t('footer.free_service')}\n${siteUrl(env)}`,
  };
}

const ctx = (env, club) => {
  const lang = DICTS[club.language] ? club.language : 'en';
  return { lang, t: makeT(lang) };
};

// --------------------------------------------------------------- templates
/** First admin: welcome with the one-time setup link. */
export function welcomeSuperAdmin(env, club, user, token) {
  const { lang, t } = ctx(env, club);
  const url = clubUrl(env, club);
  const link = `${url}/welcome?token=${token}`;
  return build(
    env, club, lang,
    t('welcome.subject', { club: club.name }),
    t('welcome.heading'),
    [
      { p: t('common.greeting', { name: user.first_name }) },
      { p: t('welcome.intro', { club: club.name }) },
      { box: [[t('common.scheduler_label'), url]] },
      { button: [t('welcome.button'), link] },
      { note: t('welcome.link_note') },
      { p: t('welcome.after', { callsign: user.callsign }) },
      {
        steps: [
          t('welcome.next_title'),
          [1, 2, 3, 4].map((n) => [t(`welcome.step${n}_title`), t(`welcome.step${n}_body`)]),
        ],
      },
    ],
    t('welcome.heading'),
    t
  );
}

function accountBox(env, club, t, user, password) {
  return {
    box: [
      [t('common.scheduler_label'), clubUrl(env, club)],
      [t('common.callsign_label'), user.callsign, true],
      [t('common.password_label'), password, true],
    ],
  };
}

/** New admin or operator, or a password reset by an administrator. */
export function inviteEmail(env, club, kind, user, inviterName, password) {
  const { lang, t } = ctx(env, club);
  const key = kind; // 'invite_admin' | 'invite_user' | 'reset_password'
  const vars = { club: club.name, inviter: inviterName };
  const blocks = [
    { p: t('common.greeting', { name: user.first_name }) },
    { p: t(`${key}.intro`, vars) },
    accountBox(env, club, t, user, password),
    { note: t('common.must_change') },
    { button: [t('common.sign_in_button'), clubUrl(env, club)] },
  ];
  if (kind === 'invite_admin') {
    blocks.push({ steps: [t('invite_admin.can_title'), []] }, { p: t('invite_admin.can_body') });
  } else if (kind === 'invite_user') {
    blocks.push({
      steps: ['', [1, 2, 3].map((n) => [t(`invite_user.step${n}_title`), t(`invite_user.step${n}_body`)])],
    });
  }
  blocks.push({ note: t('common.utc_note') });
  return build(env, club, lang, t(`${key}.subject`, vars), t(`${key}.heading`), blocks, t(`${key}.heading`), t);
}

/** "Email me a sign-in link". */
export function resetLinkEmail(env, club, user, token) {
  const { lang, t } = ctx(env, club);
  const link = `${clubUrl(env, club)}/reset?token=${token}`;
  return build(
    env, club, lang,
    t('reset_link.subject', { club: club.name }),
    t('reset_link.heading', { club: club.name }),
    [
      { p: t('common.greeting', { name: user.first_name }) },
      { p: t('reset_link.intro') },
      { button: [t('reset_link.button'), link] },
      { note: t('reset_link.note') },
    ],
    t('reset_link.intro'),
    t
  );
}

// ------------------------------------------------------ site owner
/** Sign-in link for the site owner console. English only: one recipient. */
export function ownerLinkEmail(env, link) {
  const t = makeT('en');
  const site = { name: 'scheduler.remote.radio', callsign: '', hasLogo: false };
  return build(
    env, site, 'en',
    'Your site owner sign-in link',
    'Site owner sign-in',
    [
      { p: 'Someone asked to sign in to the scheduler.remote.radio owner console with this address.' },
      { button: ['Open the owner console', link] },
      { note: 'The link works once and expires in 15 minutes. If you did not ask for it, ignore this email; nothing changes.' },
    ],
    'Sign-in link for the owner console',
    t
  );
}

// ------------------------------------------------------ schedule changes
const pad = (n) => String(n).padStart(2, '0');
const fmtHm = (epoch) => {
  const d = new Date(epoch * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};

function dateFormatter(lang) {
  try {
    return new Intl.DateTimeFormat(lang, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }
}

/** Collapse consecutive hours (same action, radio, callsign, description) into ranges. */
export function summariseChanges(changes) {
  const sorted = [...changes].sort(
    (a, b) =>
      a.action.localeCompare(b.action) ||
      a.radioName.localeCompare(b.radioName) ||
      a.callsign.localeCompare(b.callsign) ||
      a.startUtc - b.startUtc
  );
  const out = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    if (
      last && last.action === c.action && last.radioName === c.radioName && last.callsign === c.callsign &&
      (last.description || '') === (c.description || '') && last.endUtc === c.startUtc
    ) {
      last.endUtc = c.endUtc;
      last.hours += 1;
    } else {
      out.push({ ...c, hours: 1 });
    }
  }
  return out.sort((a, b) => a.startUtc - b.startUtc || a.action.localeCompare(b.action));
}

/** One email to every user describing what `actor` reserved or released. */
export function scheduleChangeEmail(env, club, actor, changes) {
  const { lang, t } = ctx(env, club);
  const fmtDate = dateFormatter(lang);
  const rows = summariseChanges(changes);
  const added = changes.filter((c) => c.action === 'added').length;
  const removed = changes.filter((c) => c.action === 'removed').length;
  const radios = [...new Set(changes.map((c) => c.radioName))];
  const part = (action, n) => t(`change.what_${action}_${n === 1 ? 'one' : 'other'}`, { n });
  const what =
    added && removed
      ? t('change.what_both', { added: part('added', added), removed: part('removed', removed) })
      : added
        ? part('added', added)
        : part('removed', removed);
  const where = radios.length === 1 ? t('change.where', { radio: radios[0] }) : '';
  const rangeText = (r) => {
    const end = fmtHm(r.endUtc) === '00:00' ? '24:00' : fmtHm(r.endUtc);
    return `${fmtDate.format(new Date(r.startUtc * 1000))}, ${fmtHm(r.startUtc)}\u2013${end} UTC`;
  };
  const tableRows = rows
    .map((r) => {
      const isAdd = r.action === 'added';
      const badge = `<span style="display:inline-block;padding:2px 8px;border-radius:3px;background:${isAdd ? '#fff4cc' : '#eceef0'};color:${isAdd ? C.dark : C.gray};font-family:${HEADING};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;">${e(t(isAdd ? 'change.badge_added' : 'change.badge_removed'))}</span>`;
      const event = r.description
        ? `<br><span style="font-size:14px;color:${C.dark};">${e(t('change.special_event', { text: r.description }))}</span>`
        : '';
      const owner =
        r.callsign !== actor.callsign
          ? `<br><span style="font-size:13px;color:${C.gray};">${e(t('change.owner', { call: r.callsign }))}</span>`
          : '';
      return `<tr>
        <td style="padding:10px 12px;border-bottom:1px solid ${C.border};vertical-align:top;">${badge}</td>
        <td style="padding:10px 12px;border-bottom:1px solid ${C.border};vertical-align:top;font-family:${BODY};font-size:15px;color:${C.text};"><strong>${e(r.radioName)}</strong><br>${e(rangeText(r))}${event}${owner}</td>
      </tr>`;
    })
    .join('');
  const tableText = rows
    .map(
      (r) =>
        `${t(r.action === 'added' ? 'change.badge_added' : 'change.badge_removed').toUpperCase()}  ${r.radioName}  ${rangeText(r)}` +
        (r.description ? `  [${t('change.special_event', { text: r.description })}]` : '') +
        (r.callsign !== actor.callsign ? `  (${t('change.owner', { call: r.callsign })})` : '')
    )
    .join('\n');
  const line = t('change.line', { call: actor.callsign, what, where });
  return build(
    env, club, lang,
    t('change.subject', { call: actor.callsign, what, where }),
    t('change.heading'),
    [
      { p: line },
      {
        raw: {
          html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.border};border-radius:6px;border-collapse:separate;margin:0 0 8px 0;">${tableRows}</table>`,
          text: tableText,
        },
      },
      { button: [t('change.button'), clubUrl(env, club)] },
      { note: t('change.footer', { club: club.name }) },
    ],
    line,
    t
  );
}
