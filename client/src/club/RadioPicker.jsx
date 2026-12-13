import { useI18n } from '../i18n/index.js';

/**
 * Selector shared by the day and month views: one schedule at a time, either
 * a station (remote radio) or a club callsign. Both are booked the same way;
 * when a club has both, they are grouped in the menu.
 */
export default function RadioPicker({ radios, radioId, onChange, loading }) {
  const { t } = useI18n();
  if (loading) {
    return <p className="muted">{t('club.loading_radios')}</p>;
  }
  if (radios.length === 0) {
    return null;
  }
  const selected = radios.find((r) => r.id === radioId);
  const stations = radios.filter((r) => r.kind !== 'callsign');
  const calls = radios.filter((r) => r.kind === 'callsign');
  const option = (r) => (
    <option key={r.id} value={r.id}>
      {r.name}
    </option>
  );
  // A plain label when the club only has one kind; "Schedule" when it has both.
  const label = calls.length === 0 ? t('club.radio') : stations.length === 0 ? t('club.callsign_pick') : t('club.schedule_pick');

  return (
    <div className="radio-picker">
      <label className="radio-picker-label" htmlFor="radio-select">
        {label}
      </label>
      <select
        id="radio-select"
        className="radio-select"
        value={radioId ?? ''}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {calls.length === 0 || stations.length === 0 ? (
          radios.map(option)
        ) : (
          <>
            <optgroup label={t('club.group_stations')}>{stations.map(option)}</optgroup>
            <optgroup label={t('club.group_callsigns')}>{calls.map(option)}</optgroup>
          </>
        )}
      </select>
      {selected?.kind === 'callsign' && <span className="pill pill-callsign">{t('club.callsign_badge')}</span>}
      {selected?.description && <span className="radio-picker-desc">{selected.description}</span>}
    </div>
  );
}
