import { useState } from 'react';
import { STATUS_KEYS } from '../config.js';
import { useI18n } from '../i18n/index.js';
import { clockLabel, epochToDateStr, formatDateLong } from '../time.js';

/** Status banner at the top of the selected radio's schedule. Admins can change it. */
export default function RadioStatus({ api, radio, isAdmin, notify, fail, onUpdated }) {
  const { t, lang } = useI18n();
  const [saving, setSaving] = useState(false);
  if (!radio) return null;

  const status = radio.status || 'unset';
  const label = radio.status ? t(`status.${radio.status}`) : t('status.unset');

  function updatedText() {
    if (!radio.statusUpdatedAt) return null;
    const date = formatDateLong(epochToDateStr(radio.statusUpdatedAt), lang);
    const time = clockLabel(radio.statusUpdatedAt);
    return radio.statusUpdatedBy
      ? t('status.updated_by', { date, time, who: radio.statusUpdatedBy })
      : t('status.updated', { date, time });
  }

  async function change(next) {
    if (!next || next === radio.status) return;
    setSaving(true);
    try {
      const { radio: updated } = await api.setRadioStatus(radio.id, next);
      onUpdated(updated);
      notify('success', t('status.set_to', { radio: updated.name, status: t(`status.${updated.status}`) }));
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  }

  const meta = updatedText();
  return (
    <div className={`radio-status radio-status-${status}`} role="status">
      <span className="radio-status-dot" aria-hidden="true" />
      <div className="radio-status-text">
        <span className="radio-status-kicker">{t('status.kicker')}</span>
        <strong className="radio-status-label">{label}</strong>
        {meta && <span className="radio-status-meta">{meta}</span>}
      </div>
      {isAdmin && (
        <label className="radio-status-edit">
          <span className="radio-status-edit-label">{t('status.change')}</span>
          <select
            value={radio.status || ''}
            onChange={(e) => change(e.target.value)}
            disabled={saving}
            aria-label={t('status.set_for', { radio: radio.name })}
          >
            {!radio.status && <option value="">{t('status.choose')}</option>}
            {STATUS_KEYS.map((key) => (
              <option key={key} value={key}>
                {t(`status.${key}`)}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
