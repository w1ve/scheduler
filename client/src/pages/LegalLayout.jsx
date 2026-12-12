import SiteHeader from '../components/SiteHeader.jsx';
import Footer from '../components/Footer.jsx';
import { useI18n } from '../i18n/index.js';

/** Shared frame for the English-only legal pages. */
export default function LegalLayout({ titleKey, children }) {
  const { t, lang } = useI18n();
  return (
    <div className="site">
      <SiteHeader />
      <main className="page page-narrow legal">
        {lang !== 'en' && (
          <p className="notice" lang={lang}>
            {t('legal.english_only')}
          </p>
        )}
        <h1 className="page-title">{t(titleKey)}</h1>
        <div lang="en">{children}</div>
      </main>
      <Footer />
    </div>
  );
}
