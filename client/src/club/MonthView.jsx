import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';
import {
  epochToDateStr,
  formatMonthLong,
  shiftMonthStr,
  todayUtc,
  monthGrid,
  monthGridBounds,
  weekdayAbbr,
} from '../time.js';

/**
 * Month overview. Each day cell summarises who has time booked, with the
 * special-event description when there is one; selecting a day opens the
 * hour-by-hour day view.
 */
export default function MonthView({ api, user, radio, radioId, dateStr, onPickDay, onChangeDate, fail }) {
  const { t, lang } = useI18n();
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);

  const cells = monthGrid(dateStr);
  const { start, end } = monthGridBounds(dateStr);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { reservations: rows } = await api.listReservations(start, end, radioId);
      setReservations(rows);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [api, start, end, radioId, fail]);

  useEffect(() => {
    load();
  }, [load]);

  const byDay = new Map();
  for (const r of reservations) {
    const key = epochToDateStr(r.startUtc);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(r);
  }

  const today = todayUtc();
  const monthName = formatMonthLong(dateStr, lang);
  const hoursText = (n) => t(n === 1 ? 'month.hours_one' : 'month.hours_other', { n });

  return (
    <section className="view">
      <div className="toolbar">
        <div className="toolbar-nav">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onChangeDate(shiftMonthStr(dateStr, -1))}
            aria-label={t('month.previous')}
          >
            &larr;
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onChangeDate(shiftMonthStr(dateStr, 1))}
            aria-label={t('month.next')}
          >
            &rarr;
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onChangeDate(todayUtc())}>
            {t('month.this_month')}
          </button>
        </div>
        <h2 className="toolbar-title">
          {monthName} <span className="utc-tag">UTC</span>
        </h2>
      </div>

      <p className="day-summary">
        {radio ? <strong>{radio.name}</strong> : null}
        {' \u00b7 '}
        {t(reservations.length === 1 ? 'month.summary_one' : 'month.summary_other', { n: reservations.length })}
      </p>

      {loading && <p className="muted">{t('month.loading')}</p>}

      <div className="month-grid" role="grid" aria-label={`${monthName} UTC`}>
        {weekdayAbbr(lang).map((abbr, i) => (
          <div key={i} className="month-dow" role="columnheader">
            {abbr}
          </div>
        ))}

        {cells.map((cell) => {
          const dayReservations = byDay.get(cell.dateStr) || [];
          const mine = dayReservations.filter((r) => r.userId === user.id).length;
          const callsigns = [...new Set(dayReservations.map((r) => r.callsign))];
          const events = [...new Set(dayReservations.map((r) => r.description).filter(Boolean))];

          return (
            <button
              type="button"
              key={cell.dateStr}
              role="gridcell"
              className={[
                'month-cell',
                cell.inMonth ? '' : 'month-cell-out',
                cell.dateStr === today ? 'month-cell-today' : '',
                cell.dateStr === dateStr ? 'month-cell-selected' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => onPickDay(cell.dateStr)}
              title={`${t('month.open_day', { date: cell.dateStr })}${events.length ? `\n${events.join('\n')}` : ''}`}
            >
              <span className="month-cell-date">{Number(cell.dateStr.split('-')[2])}</span>

              {dayReservations.length > 0 && (
                <>
                  <span className="month-cell-count">
                    {hoursText(dayReservations.length)}
                    {mine > 0 && <em> &middot; {t('month.yours', { n: mine })}</em>}
                  </span>
                  {events.length > 0 && (
                    <span className="month-cell-event">
                      {events[0]}
                      {events.length > 1 ? ` +${events.length - 1}` : ''}
                    </span>
                  )}
                  <span className="month-cell-calls">
                    {callsigns.slice(0, 3).join(', ')}
                    {callsigns.length > 3 ? ` +${callsigns.length - 3}` : ''}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      <p className="legend">
        <span className="legend-note">{t('month.legend_note')}</span>
      </p>
    </section>
  );
}
