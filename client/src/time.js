/**
 * UTC-only date helpers.
 *
 * The scheduler never displays local time. Every function here works from
 * Date.UTC / getUTC* so behaviour is identical wherever the operator sits.
 * Names of days and months come from Intl in the chosen UI language.
 */

export const HOUR = 3600;
export const DAY = 86400;

function pad(n) {
  return String(n).padStart(2, '0');
}

const fmtCache = new Map();
function fmt(lang, options) {
  const key = `${lang}|${JSON.stringify(options)}`;
  let f = fmtCache.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(lang, { ...options, timeZone: 'UTC' });
    } catch {
      f = new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' });
    }
    fmtCache.set(key, f);
  }
  return f;
}

/** 'YYYY-MM-DD' for a UTC epoch (seconds). */
export function epochToDateStr(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Epoch seconds at 00:00:00 UTC on the given 'YYYY-MM-DD'. */
export function dateStrToStartEpoch(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d, 0, 0, 0) / 1000);
}

// Milliseconds to add to the browser clock to get server time. Every "now" in
// the UI goes through nowUtc(), so a wrong system clock on the viewer's
// machine cannot change which hours look past or which day is "today".
let serverOffsetMs = 0;

/** Record the server's current epoch seconds (from /health). */
export function syncServerTime(serverNowSeconds, requestStartedMs = Date.now()) {
  if (!Number.isFinite(serverNowSeconds)) return;
  // Assume the server stamped the reply halfway through the round trip.
  const midpoint = (requestStartedMs + Date.now()) / 2;
  serverOffsetMs = serverNowSeconds * 1000 - midpoint;
}

/** Current server-based UTC epoch seconds. */
export function nowUtc() {
  return Math.floor((Date.now() + serverOffsetMs) / 1000);
}

/** Today's date in UTC as 'YYYY-MM-DD', by the server clock. */
export function todayUtc() {
  return epochToDateStr(nowUtc());
}

/** Shift a 'YYYY-MM-DD' by a whole number of days. */
export function shiftDateStr(dateStr, days) {
  return epochToDateStr(dateStrToStartEpoch(dateStr) + days * DAY);
}

/** Shift a 'YYYY-MM-DD' by whole months, clamping the day of month. */
export function shiftMonthStr(dateStr, months) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth();
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return `${ty}-${pad(tm + 1)}-${pad(Math.min(d, lastDay))}`;
}

/** '14:00' for an hour index 0-23. */
export function hourLabel(hour) {
  return `${pad(hour)}:00`;
}

/** '14:00\u201315:00' for an hour index. */
export function hourRangeLabel(hour) {
  return `${pad(hour)}:00\u2013${pad((hour + 1) % 24)}:00`;
}

/** 'HH:MM' (UTC) for an epoch. */
export function clockLabel(epoch) {
  const d = new Date(epoch * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** Like clockLabel but an end time at midnight reads 24:00. */
export function endClockLabel(epoch) {
  const s = clockLabel(epoch);
  return s === '00:00' ? '24:00' : s;
}

/** 'Monday, 17 August 2026' (in the UI language) for a 'YYYY-MM-DD'. */
export function formatDateLong(dateStr, lang = 'en') {
  const d = new Date(dateStrToStartEpoch(dateStr) * 1000);
  return fmt(lang, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

/** 'August 2026' for a 'YYYY-MM-DD'. */
export function formatMonthLong(dateStr, lang = 'en') {
  const d = new Date(dateStrToStartEpoch(dateStr) * 1000);
  return fmt(lang, { month: 'long', year: 'numeric' }).format(d);
}

/** Seven short weekday names, Sunday first. */
export function weekdayAbbr(lang = 'en') {
  const sunday = Date.UTC(2023, 0, 1);
  const f = fmt(lang, { weekday: 'short' });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(sunday + i * DAY * 1000)));
}

/**
 * Build the calendar grid for the month containing dateStr.
 * Weeks start on Sunday. Returns a flat list of cells, padded so the grid is
 * whole weeks, plus a flag for days outside the target month.
 */
export function monthGrid(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  const firstOfMonth = Date.UTC(y, m - 1, 1) / 1000;
  const leading = new Date(firstOfMonth * 1000).getUTCDay(); // 0 = Sunday
  const gridStart = firstOfMonth - leading * DAY;

  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const totalCells = Math.ceil((leading + daysInMonth) / 7) * 7;

  const cells = [];
  for (let i = 0; i < totalCells; i += 1) {
    const epoch = gridStart + i * DAY;
    const ds = epochToDateStr(epoch);
    cells.push({
      dateStr: ds,
      inMonth: Number(ds.split('-')[1]) === m,
      epoch,
    });
  }
  return cells;
}

/** Start/end epoch bounds covering the whole month grid of dateStr. */
export function monthGridBounds(dateStr) {
  const cells = monthGrid(dateStr);
  return { start: cells[0].epoch, end: cells[cells.length - 1].epoch + DAY };
}
