import { useState } from 'react';
import { useI18n } from '../i18n/index.js';

/** Admin section 6 (super admin only): delete the whole scheduler. */
export default function DangerZone({ api, club, fail }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const matches = typed.trim().toUpperCase() === club.callsign;

  async function handleDelete(event) {
    event.preventDefault();
    if (!matches || !window.confirm(t('admin.danger_confirm', { callsign: club.callsign }))) return;
    setBusy(true);
    try {
      await api.deleteClub(club.callsign);
      window.location.assign('/');
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }

  return (
    <div className="panel panel-danger" id="admin-danger">
      <h3 className="panel-title">{t('admin.danger_title')}</h3>
      <p className="panel-hint">{t('admin.danger_text', { callsign: club.callsign })}</p>
      <form className="danger-form" onSubmit={handleDelete}>
        <label className="field">
          <span className="field-label">{t('admin.danger_type', { callsign: club.callsign })}</span>
          <input
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck="false"
          />
        </label>
        <button type="submit" className="btn btn-danger" disabled={!matches || busy}>
          {busy ? t('common.deleting') : t('admin.danger_button')}
        </button>
      </form>
    </div>
  );
}
