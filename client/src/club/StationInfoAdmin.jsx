import { useState } from 'react';
import HtmlEditor from './HtmlEditor.jsx';
import { useI18n } from '../i18n/index.js';

/** Admin section 3: the Station information page. */
export default function StationInfoAdmin({ api, club, notify, fail, onClubChanged }) {
  const { t } = useI18n();
  const [html, setHtml] = useState(club.configHtml || '');
  const [saved, setSaved] = useState(club.configHtml || '');
  const [resetKey, setResetKey] = useState(0);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const { club: updated } = await api.updateClub({ configHtml: html });
      onClubChanged(updated);
      setHtml(updated.configHtml || '');
      setSaved(updated.configHtml || '');
      setResetKey((k) => k + 1); // show what the server kept
      notify('success', t('admin.info_saved'));
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel" id="admin-info">
      <h3 className="panel-title">{t('admin.info_title')}</h3>
      <p className="panel-hint">{t('admin.info_hint')}</p>
      <HtmlEditor value={html} onChange={setHtml} resetKey={resetKey} label={t('admin.info_title')} />
      <div className="form-actions form-actions-right">
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || html === saved}>
          {saving ? t('common.saving') : t('common.save')}
        </button>
      </div>
    </div>
  );
}
