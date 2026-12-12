import { useI18n } from '../i18n/index.js';

/** The "Station information" tab. configHtml is sanitized by the server. */
export default function StationInfo({ club }) {
  const { t } = useI18n();
  return (
    <section className="view">
      <h2 className="section-title">{t('club.tab_info')}</h2>
      {club.configHtml ? (
        <div className="station-info" dangerouslySetInnerHTML={{ __html: club.configHtml }} />
      ) : (
        <p className="empty-state">{t('club.info_empty')}</p>
      )}
    </section>
  );
}
