import { useI18n } from '../i18n/index.js';
import { DESKTOP_DOWNLOAD_URL } from '../config.js';

/** Admin section 5: how to install the live desktop display. */
export default function DesktopAdmin({ club }) {
  const { t } = useI18n();
  const feed = `${window.location.origin}/${club.callsign}`;
  return (
    <div className="panel" id="admin-desktop">
      <h3 className="panel-title">{t('admin.desktop_title')}</h3>
      <p className="panel-hint">{t('admin.desktop_intro')}</p>
      <ol className="steps">
        <li>
          {t('admin.desktop_step_download')}{' '}
          <a className="btn btn-primary btn-small" href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">
            {t('admin.desktop_download')}
          </a>
        </li>
        <li>{t('admin.desktop_step_run')}</li>
        <li>{t('admin.desktop_step_club', { callsign: club.callsign })}</li>
        <li>{t('admin.desktop_step_radio')}</li>
      </ol>
      <p>
        <span className="field-label">{t('admin.desktop_feed')}</span>
        <code className="feed-address">{feed}</code>
      </p>
      <p className="panel-hint">{t('admin.desktop_note')}</p>
    </div>
  );
}
