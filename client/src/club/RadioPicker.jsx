import { useI18n } from '../i18n/index.js';

/** Radio selector shared by the day and month views. */
export default function RadioPicker({ radios, radioId, onChange, loading }) {
  const { t } = useI18n();
  if (loading) {
    return <p className="muted">{t('club.loading_radios')}</p>;
  }
  if (radios.length === 0) {
    return null;
  }
  const selected = radios.find((r) => r.id === radioId);

  return (
    <div className="radio-picker">
      <label className="radio-picker-label" htmlFor="radio-select">
        {t('club.radio')}
      </label>
      <select
        id="radio-select"
        className="radio-select"
        value={radioId ?? ''}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {radios.map((radio) => (
          <option key={radio.id} value={radio.id}>
            {radio.name}
          </option>
        ))}
      </select>
      {selected?.description && <span className="radio-picker-desc">{selected.description}</span>}
    </div>
  );
}
