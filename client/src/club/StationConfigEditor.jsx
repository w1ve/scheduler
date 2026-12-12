import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';

/** Must match the limit in DESIGN.md section 6. */
export const CONFIG_MAX = 512;

/**
 * Editor for one radio's station details: configuration notes (max 512
 * characters) and location (grid square or "lat, lon", used for sunrise and
 * sunset on the desktop display). Both appear on the radio computer's desktop.
 */
export default function StationConfigEditor({ api, radio, notify, fail, onSaved }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(radio.config || '');
  const [location, setLocation] = useState(radio.location || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(radio.config || ''), [radio.config]);
  useEffect(() => setLocation(radio.location || ''), [radio.location]);

  const dirty = draft.trim() !== (radio.config || '') || location.trim() !== (radio.location || '');
  const id = `station-config-${radio.id}`;
  const locId = `station-location-${radio.id}`;

  function reset() {
    setDraft(radio.config || '');
    setLocation(radio.location || '');
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const { radio: updated } = await api.updateRadio(radio.id, { config: draft, location: location.trim() });
      onSaved(updated);
      notify('success', t('admin.station_saved', { radio: updated.name }));
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="station-config" onSubmit={save}>
      <label className="station-config-label" htmlFor={id}>
        {t('admin.station_config')}
      </label>
      <textarea
        id={id}
        className="station-config-input"
        value={draft}
        maxLength={CONFIG_MAX}
        rows={4}
        placeholder={t('admin.station_config_placeholder')}
        onChange={(e) => setDraft(e.target.value.replace(/[\r\n]+/g, ' '))}
      />
      <div className="station-config-foot">
        <span className={`station-config-count ${draft.length >= CONFIG_MAX ? 'is-full' : ''}`}>
          {draft.length}/{CONFIG_MAX}
        </span>
        <span className="station-location">
          <label className="station-config-label" htmlFor={locId}>
            {t('admin.station_location')}
          </label>
          <input
            id={locId}
            type="text"
            value={location}
            maxLength={40}
            onChange={(e) => setLocation(e.target.value)}
            placeholder={t('admin.station_location_placeholder')}
            title={t('admin.station_location_hint')}
          />
          {radio.latitude != null && radio.longitude != null && (
            <span className="station-location-coords">
              {radio.latitude.toFixed(2)}, {radio.longitude.toFixed(2)}
            </span>
          )}
        </span>
        {dirty && (
          <button type="button" className="btn btn-ghost btn-small" onClick={reset} disabled={saving}>
            {t('common.cancel')}
          </button>
        )}
        <button type="submit" className="btn btn-primary btn-small" disabled={!dirty || saving}>
          {saving ? t('common.saving') : t('common.save')}
        </button>
      </div>
    </form>
  );
}
