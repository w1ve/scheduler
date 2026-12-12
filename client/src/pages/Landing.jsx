import SiteHeader from '../components/SiteHeader.jsx';
import Footer from '../components/Footer.jsx';
import { Link } from '../router.jsx';
import { GITHUB_URL, LICENSE_URL, STATUS_KEYS } from '../config.js';
import { useI18n } from '../i18n/index.js';

const FEATURES = [
  'day_month',
  'blocks',
  'events',
  'status',
  'config',
  'desktop',
  'email',
  'roles',
  'languages',
  'utc',
  'free',
  'login',
];

export default function Landing() {
  const { t, tx } = useI18n();

  return (
    <div className="site">
      <SiteHeader />
      <main>
        <section className="hero">
          {/* Hero artwork: 1344x756 (16:9). Replace client/public/img/hero.jpg to change it. */}
          <img
            className="hero-art"
            src="/img/hero.jpg"
            width="1344"
            height="756"
            alt={t('landing.hero_alt')}
            fetchpriority="high"
          />
          <div className="hero-text">
            <h1>{t('landing.headline')}</h1>
            <p className="hero-intro">{t('landing.intro')}</p>
            <Link href="/get-started" className="btn btn-primary btn-xl">
              {t('landing.cta')}
            </Link>
            <p className="hero-sub">{t('landing.cta_sub')}</p>
          </div>
        </section>

        <section className="page page-wide" aria-labelledby="features-title">
          <h2 id="features-title" className="page-heading">
            {t('landing.features_title')}
          </h2>
          <ul className="feature-grid">
            {FEATURES.map((f) => (
              <li key={f} className="feature-card">
                <h3>{t(`landing.feature.${f}.title`)}</h3>
                <p>{t(`landing.feature.${f}.text`)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="band" aria-labelledby="desktop-title">
          <div className="page page-wide">
            <h2 id="desktop-title" className="page-heading">
              {t('landing.desktop_title')}
            </h2>
            <p className="lead">{t('landing.desktop_intro')}</p>
            <div className="split">
              <ul className="check-list">
                <li>{t('landing.desktop_point_background')}</li>
                <li>{t('landing.desktop_point_live')}</li>
                <li>{t('landing.desktop_point_info')}</li>
                <li>{t('landing.desktop_point_clock')}</li>
              </ul>
              <figure className="shot">
                <img src="/img/desktop-example.png" alt={t('landing.desktop_example_alt')} loading="lazy" />
              </figure>
            </div>
            <figure className="shot shot-panel">
              <img src="/img/desktop-panel.png" alt={t('landing.desktop_panel_alt')} loading="lazy" />
            </figure>
          </div>
        </section>

        <section className="page page-wide" aria-labelledby="statuses-title">
          <h2 id="statuses-title" className="page-heading">
            {t('landing.statuses_title')}
          </h2>
          <p className="lead">{t('landing.statuses_intro')}</p>
          <ul className="status-demo">
            {STATUS_KEYS.map((key) => (
              <li key={key} className={`radio-status radio-status-${key}`}>
                <span className="radio-status-dot" aria-hidden="true" />
                <div className="radio-status-text">
                  <strong className="radio-status-label">{t(`status.${key}`)}</strong>
                  <span className="radio-status-meta">{t(`landing.status_note.${key}`)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="band" aria-labelledby="config-title">
          <div className="page page-wide">
            <h2 id="config-title" className="page-heading">
              {t('landing.config_title')}
            </h2>
            <div className="two-col">
              <div>
                <h3>{t('landing.config_notes_title')}</h3>
                <p>{t('landing.config_notes_text')}</p>
              </div>
              <div>
                <h3>{t('landing.config_page_title')}</h3>
                <p>{t('landing.config_page_text')}</p>
              </div>
            </div>
          </div>
        </section>

        <section className="page page-wide" aria-labelledby="host-title">
          <h2 id="host-title" className="page-heading">
            {t('landing.host_title')}
          </h2>
          <div className="two-col">
            <div>
              <h3>{t('landing.host_free_title')}</h3>
              <p>{t('landing.host_free_text')}</p>
              <Link href="/get-started" className="btn btn-primary">
                {t('landing.cta')}
              </Link>
            </div>
            <div>
              <h3>{t('landing.host_own_title')}</h3>
              <p>{t('landing.host_own_text')}</p>
              <a className="btn btn-ghost" href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
                {t('landing.host_own_link')}
              </a>
            </div>
          </div>
          <p className="license-note">
            {tx('landing.license_note', {
              license: (
                <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">
                  {t('landing.license_name')}
                </a>
              ),
            })}
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
