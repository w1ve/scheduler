import { useCallback, useEffect, useState } from 'react';
import ReserveDialog from './ReserveDialog.jsx';
import { useI18n } from '../i18n/index.js';
import {
  DAY,
  HOUR,
  dateStrToStartEpoch,
  formatDateLong,
  hourRangeLabel,
  nowUtc,
  shiftDateStr,
  todayUtc,
} from '../time.js';

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/**
 * Hour-by-hour schedule for one UTC day on the selected radio.
 *
 * 24 rows, one per UTC hour. A free hour can be claimed; an hour you own can
 * be released. Admins may also release other operators' hours and book hours
 * that have already passed.
 */
export default function DayView({ api, user, radio, radioId, dateStr, onChangeDate, notify, fail }) {
  const { t, lang } = useI18n();
  const [reservations, setReservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(null);
  const [dialogStart, setDialogStart] = useState(null);

  // Re-render periodically so "now" and past-hour state follow the clock.
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  const dayStart = dateStrToStartEpoch(dateStr);
  const isAdmin = user.role === 'admin' || user.role === 'super_admin';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { reservations: rows } = await api.listReservations(dayStart, dayStart + DAY, radioId);
      setReservations(rows);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [api, dayStart, radioId, fail]);

  useEffect(() => {
    load();
  }, [load]);

  const byHour = new Map(reservations.map((r) => [r.startUtc, r]));

  function handleReserved(created) {
    setDialogStart(null);
    const n = created.length;
    const desc = created[0]?.description;
    const key = `day.reserved_${n === 1 ? 'hour' : 'hours'}${desc ? '_event' : ''}`;
    notify('success', t(key, { n, event: desc || '' }));
    // A block can run into following days; reload to show this day exactly.
    load();
  }

  async function handleRelease(reservation) {
    setPending(reservation.startUtc);
    try {
      await api.release(reservation.id);
      setReservations((prev) => prev.filter((r) => r.id !== reservation.id));
    } catch (err) {
      fail(err);
      if (err.status === 404) load();
    } finally {
      setPending(null);
    }
  }

  const currentHourStart = Math.floor(nowUtc() / HOUR) * HOUR;
  const myCount = reservations.filter((r) => r.userId === user.id).length;

  return (
    <section className="view">
      <div className="toolbar">
        <div className="toolbar-nav">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onChangeDate(shiftDateStr(dateStr, -1))}
            aria-label={t('day.previous')}
          >
            &larr;
          </button>
          <input
            type="date"
            className="date-input"
            value={dateStr}
            onChange={(e) => e.target.value && onChangeDate(e.target.value)}
            aria-label={t('day.date_label')}
          />
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onChangeDate(shiftDateStr(dateStr, 1))}
            aria-label={t('day.next')}
          >
            &rarr;
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onChangeDate(todayUtc())}>
            {t('day.today')}
          </button>
        </div>
        <h2 className="toolbar-title">
          {formatDateLong(dateStr, lang)} <span className="utc-tag">UTC</span>
        </h2>
      </div>

      <p className="day-summary">
        {radio ? <strong>{radio.name}</strong> : null}
        {' \u00b7 '}
        {t('day.summary', { count: reservations.length })}
        {myCount > 0 && <> &middot; {t('day.yours', { n: myCount })}</>}
      </p>

      {loading && <p className="muted">{t('day.loading')}</p>}

      {!loading && (
        <div className="grid-scroll">
          <table className="schedule">
            <thead>
              <tr>
                <th className="hour-col">UTC</th>
                <th>{t('day.col_reserved_by')}</th>
                <th className="action-col">
                  <span className="sr-only">{t('day.col_action')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {HOURS.map((hour) => {
                const startUtc = dayStart + hour * HOUR;
                const reservation = byHour.get(startUtc);
                const isPast = startUtc + HOUR <= nowUtc();
                const isNow = startUtc === currentHourStart;
                const busy = pending === startUtc;

                const mine = reservation?.userId === user.id;
                const canRelease = reservation && (mine || isAdmin);
                const blocked = !reservation && isPast && !isAdmin;

                return (
                  <tr
                    key={hour}
                    className={[
                      isNow ? 'row-now' : '',
                      reservation ? (mine ? 'row-mine' : 'row-taken') : '',
                      blocked ? 'row-blocked' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <th scope="row" className="hour-col">
                      {hourRangeLabel(hour)}
                    </th>

                    <td className="who-col">
                      {reservation ? (
                        <>
                          <span className="who-callsign">{reservation.callsign}</span>
                          {mine && <span className="who-you">{t('day.you')}</span>}
                          {reservation.description && (
                            <span className="who-event" title={t('day.special_event')}>
                              {reservation.description}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="muted small">{blocked ? t('day.past') : t('day.available')}</span>
                      )}
                    </td>

                    <td className="action-col">
                      {reservation ? (
                        canRelease ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-small"
                            onClick={() => handleRelease(reservation)}
                            disabled={busy}
                            title={
                              mine ? t('day.release_own') : t('day.release_other', { callsign: reservation.callsign })
                            }
                          >
                            {busy ? '\u2026' : t('day.release')}
                          </button>
                        ) : (
                          <span className="muted small">&mdash;</span>
                        )
                      ) : (
                        <button
                          type="button"
                          className={`btn btn-small ${isPast ? 'btn-past' : 'btn-primary'}`}
                          onClick={() => setDialogStart(startUtc)}
                          disabled={busy || blocked}
                          title={
                            blocked
                              ? t('day.hour_passed')
                              : isPast
                                ? t('day.record_past', { hours: hourRangeLabel(hour) })
                                : t('day.reserve_as', { hours: hourRangeLabel(hour), callsign: user.callsign })
                          }
                        >
                          {busy ? '\u2026' : isPast ? t('day.in_past') : t('day.reserve')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="legend">
        <span className="swatch swatch-mine" /> {t('day.legend_mine')}
        <span className="swatch swatch-taken" /> {t('day.legend_taken')}
        <span className="swatch swatch-free" /> {t('day.legend_free')}
        <span className="legend-note">{t('day.legend_note', { callsign: user.callsign })}</span>
      </p>

      {dialogStart !== null && (
        <ReserveDialog
          api={api}
          radio={radio}
          startUtc={dialogStart}
          user={user}
          onClose={() => setDialogStart(null)}
          onReserved={handleReserved}
        />
      )}
    </section>
  );
}
