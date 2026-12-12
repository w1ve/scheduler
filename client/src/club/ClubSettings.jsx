import { useState } from 'react';
import LogoPicker from '../components/LogoPicker.jsx';
import { LANGUAGES } from '../config.js';
import { useI18n } from '../i18n/index.js';

/** Admin section 1: name, location, email, language and logo. */
export default function ClubSettings({ api, club, notify, fail, onClubChanged }) {
  const { t } = useI18n();
  const [name, setName] = useState(club.name);
  const [location, setLocation] = useState(club.location || '');
  const [email, setEmail] = useState(club.email || '');
  const [language, setLanguage] = useState(club.language || 'en');
  // undefined = keep the current logo, null = remove it, string = replace it.
  const [logo, setLogo] = useState(undefined);
  const [saving, setSaving] = useState(false);
  const [ver, setVer] = useState(() => Date.now());

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = { name: name.trim(), location: location.trim(), language };
      if (email.trim()) payload.email = email.trim();
      if (logo !== undefined) payload.logo = logo;
      const { club: updated } = await api.updateClub(payload);
      onClubChanged(updated);
      setLogo(undefined);
      setVer(Date.now());
      notify('success', t('admin.club_saved'));
    } catch (err) {
      fail(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel" id="admin-club">
      <h3 className="panel-title">{t('admin.club_title')}</h3>
      <form className="user-form" onSubmit={save} noValidate>
        <label className="field">
          <span className="field-label">{t('admin.club_name')}</span>
          <input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">{t('admin.club_location')}</span>
          <input type="text" value={location} maxLength={80} onChange={(e) => setLocation(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">{t('admin.club_email')}</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('admin.club_email_keep')}
          />
        </label>
        <label className="field">
          <span className="field-label">{t('admin.club_language')}</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="field span-all">
          <LogoPicker
            value={logo}
            onChange={setLogo}
            currentUrl={club.logoUrl ? `${club.logoUrl}?v=${ver}` : null}
          />
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </form>
    </div>
  );
}



