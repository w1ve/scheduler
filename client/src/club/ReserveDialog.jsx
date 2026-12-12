import { useEffect, useRef, useState } from 'react';
import { HOUR, clockLabel, endClockLabel, epochToDateStr, formatDateLong } from '../time.js';
import { useI18n } from '../i18n/index.js';

/** Must match the limits in DESIGN.md section 6. */
const MAX_HOURS = 48;
const DESCRIPTION_MAX = 50;
const HOUR_CHOICES = Array.from({ length: MAX_HOURS }, (_, i) => i + 1);

/**
 * Booking dialog, opened from a free hour in the day view.
 *
 * Asks whether this is a special event (optional description, 50 characters)
 * and how many consecutive hours to reserve. The server books all of them or
 * none; if some are taken, those hours are listed and nothing is booked.
 */
export default function ReserveDialog({ api, radio, startUtc, user, onClose, onReserved }) {
  const { t, lang, errorText } = useI18n();
  const [description, setDescription] = useState('');
  const [hours, setHours] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflicts, setConflicts] = useState([]);
  const dialogRef = useRef(null);

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape' && !busy) onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const endUtc = startUtc + hours * HOUR;
  const when = (epoch) => `${formatDateLong(epochToDateStr(epoch), lang)} ${clockLabel(epoch)}`;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setConflicts([]);
    try {
      const result = await api.reserve(radio.id, startUtc, { hours, description: description.trim() });
      onReserved(result.reservations || [result.reservation]);
    } catch (err) {
      if (err.status === 409 && err.data?.conflicts?.length) {
        setError(hours === 1 ? t('reserve.conflict_one') : t('reserve.conflict_many', { hours }));
        setConflicts(err.data.conflicts);
      } else {
        setError(errorText(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const endsNextDay = epochToDateStr(endUtc - 1) !== epochToDateStr(startUtc);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal reserve-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reserve-title"
        ref={dialogRef}
      >
        <h2 id="reserve-title" className="modal-title">
          {t('reserve.title', { radio: radio?.name || '' })}
        </h2>
        <p className="reserve-when">
          <strong>{when(startUtc)}</strong> &ndash; {endClockLabel(endUtc)}
          {endsNextDay && <> {t('reserve.on_date', { date: formatDateLong(epochToDateStr(endUtc - 1), lang) })}</>} UTC
          <span className="muted small"> &middot; {t('reserve.as', { callsign: user.callsign })}</span>
        </p>

        <form onSubmit={submit} noValidate>
          {error && (
            <div className="login-error" role="alert">
              {error}
              {conflicts.length > 0 && (
                <ul className="reserve-conflicts">
                  {conflicts.map((c) => (
                    <li key={c.id}>
                      {when(c.startUtc)}&ndash;{endClockLabel(c.endUtc)} UTC &middot; <strong>{c.callsign}</strong>
                      {c.description ? ` (${c.description})` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <p className="reserve-question">{t('reserve.question')}</p>
          <label className="field">
            <span className="field-label">{t('reserve.description')}</span>
            <input
              type="text"
              value={description}
              maxLength={DESCRIPTION_MAX}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('reserve.placeholder')}
              autoFocus
            />
            <span className="field-hint">
              {description.length}/{DESCRIPTION_MAX} &middot; {t('reserve.description_hint')}
            </span>
          </label>

          <label className="field">
            <span className="field-label">{t('reserve.next_hours')}</span>
            <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {HOUR_CHOICES.map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? t('reserve.one_hour') : t('reserve.n_hours', { n })}
                </option>
              ))}
            </select>
          </label>

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t('reserve.reserving') : hours === 1 ? t('reserve.submit_one') : t('reserve.submit_many', { n: hours })}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
