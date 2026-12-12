import { useI18n } from '../i18n/index.js';
import { Link } from '../router.jsx';
import { DONATE_URL, GITHUB_URL, LICENSE_URL } from '../config.js';
import LanguagePicker from './LanguagePicker.jsx';

/** Footer shown on every page. */
export default function Footer() {
  const { t } = useI18n();
  return (
    <footer className="site-footer">
      <p className="site-footer-line">{t('common.footer_service')}</p>
      <nav className="site-footer-links" aria-label={t('common.footer_nav')}>
        <Link href="/privacy">{t('common.privacy')}</Link>
        <span aria-hidden="true">&middot;</span>
        <Link href="/terms">{t('common.terms')}</Link>
        <span aria-hidden="true">&middot;</span>
        <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">
          {t('common.license')}
        </a>
        <span aria-hidden="true">&middot;</span>
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
          {t('common.github')}
        </a>
        <span aria-hidden="true">&middot;</span>
        <a href={DONATE_URL} target="_blank" rel="noopener noreferrer" className="site-footer-donate">
          {t('common.donate')}
        </a>
      </nav>
      <LanguagePicker />
    </footer>
  );
}
