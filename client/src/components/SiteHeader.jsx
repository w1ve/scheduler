import { Link } from '../router.jsx';
import { SITE_NAME } from '../config.js';
import { useI18n } from '../i18n/index.js';
import LanguagePicker from './LanguagePicker.jsx';

/** Top bar for the site pages (not used inside a club). */
export default function SiteHeader() {
  const { t } = useI18n();
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Link href="/" className="brand brand-link" aria-label={t('common.home')}>
          <img src="/img/logo-mark.svg" alt="" className="brand-logo" />
          <div className="brand-text">
            <strong>{SITE_NAME}</strong>
            <span>{t('common.tagline')}</span>
          </div>
        </Link>
        <div className="header-right">
          <LanguagePicker className="lang-picker-header" />
        </div>
      </div>
    </header>
  );
}
