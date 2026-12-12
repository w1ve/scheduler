import SiteHeader from '../components/SiteHeader.jsx';
import Footer from '../components/Footer.jsx';
import { Link } from '../router.jsx';
import { SITE_URL, SITE_NAME } from '../config.js';
import { useI18n } from '../i18n/index.js';

/** Unknown path (callsign set) or unknown club (callsign given). */
export default function NotFound({ callsign }) {
  const { t } = useI18n();
  return (
    <div className="site">
      <SiteHeader />
      <main className="page page-narrow">
        <h1 className="page-title">
          {callsign ? t('club.not_found', { callsign }) : t('common.page_not_found')}
        </h1>
        <p>
          <a className="btn btn-primary" href={SITE_URL}>
            {t('club.not_found_link', { site: SITE_NAME })}
          </a>
        </p>
        {!callsign && (
          <p>
            <Link href="/">{t('common.home')}</Link>
          </p>
        )}
      </main>
      <Footer />
    </div>
  );
}
