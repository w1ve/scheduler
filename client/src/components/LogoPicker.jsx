import { useId, useState } from 'react';
import { imageFileToPngDataUrl } from '../logo.js';
import { useI18n } from '../i18n/index.js';

/**
 * Logo chooser shared by Get Started and Club details.
 *
 * value: undefined = unchanged, null = removed, string = new PNG data URL.
 * currentUrl: the logo already on the server (shown while value is undefined).
 */
export default function LogoPicker({ value, onChange, currentUrl = null, allowRemove = true }) {
  const { t } = useI18n();
  const id = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const shown = value === undefined ? currentUrl : value;

  async function pick(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      onChange(await imageFileToPngDataUrl(file));
    } catch (err) {
      setError(err.message === 'size' ? t('common.logo_too_big') : t('common.logo_unreadable'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="logo-picker">
      <label className="field-label" htmlFor={id}>
        {t('common.logo')}
      </label>
      <input id={id} type="file" accept="image/*" onChange={pick} disabled={busy} />
      <p className="field-hint">{t('common.logo_hint')}</p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {shown && (
        <div className="logo-preview">
          <span className="logo-preview-label">{t('common.logo_preview')}</span>
          <div className="logo-preview-bar">
            <img src={shown} alt={t('common.logo_alt')} />
          </div>
          {allowRemove && (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => onChange(null)}>
              {t('common.logo_remove')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
