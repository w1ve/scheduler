import { useEffect, useRef, useState } from 'react';
import SiteHeader from '../components/SiteHeader.jsx';
import Footer from '../components/Footer.jsx';
import LogoPicker from '../components/LogoPicker.jsx';
import { Link, navigate } from '../router.jsx';
import { globalApi } from '../api.js';
import { LANGUAGES, SITE_URL } from '../config.js';
import { useI18n } from '../i18n/index.js';

const CALL_RE = /^[A-Z0-9]{3,12}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function GetStarted() {
  const { t, tx, lang, errorText } = useI18n();
  const [form, setForm] = useState({
    clubName: '',
    callsign: '',
    location: '',
    clubEmail: '',
    adminFirstName: '',
    adminLastName: '',
    adminCallsign: '',
    adminEmail: '',
    language: lang,
  });
  const [logo, setLogo] = useState(null);
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  // idle | checking | available | taken | invalid
  const [availability, setAvailability] = useState('idle');
  const checkSeq = useRef(0);

  function set(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
  }

  // The club's language follows the site language picked in the header,
  // until the person chooses one in the form itself.
  const languageTouched = useRef(false);
  useEffect(() => {
    if (!languageTouched.current) set('language', lang);
  }, [lang]);

  // Live availability check, debounced.
  useEffect(() => {
    const call = form.callsign;
    if (!call) {
      setAvailability('idle');
      return undefined;
    }
    if (!CALL_RE.test(call)) {
      setAvailability('invalid');
      return undefined;
    }
    setAvailability('checking');
    const seq = ++checkSeq.current;
    const timer = setTimeout(async () => {
      try {
        const res = await globalApi.checkCallsign(call);
        if (seq !== checkSeq.current) return;
        if (!res.valid) setAvailability('invalid');
        else setAvailability(res.available ? 'available' : 'taken');
      } catch {
        if (seq === checkSeq.current) setAvailability('idle');
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [form.callsign]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    const required = [
      ['clubName', 'start.club_name'],
      ['callsign', 'start.club_callsign'],
      ['clubEmail', 'start.club_email'],
      ['adminFirstName', 'start.admin_first'],
      ['adminLastName', 'start.admin_last'],
      ['adminCallsign', 'start.admin_callsign'],
      ['adminEmail', 'start.admin_email'],
    ];
    for (const [name, label] of required) {
      if (!form[name].trim()) {
        setError(t('start.err_required', { field: t(label) }));
        return;
      }
    }
    if (!CALL_RE.test(form.callsign)) {
      setError(t('start.callsign_invalid'));
      return;
    }
    if (availability === 'taken') {
      setError(t('start.callsign_taken'));
      return;
    }
    if (!EMAIL_RE.test(form.clubEmail.trim()) || !EMAIL_RE.test(form.adminEmail.trim())) {
      setError(t('start.err_email'));
      return;
    }
    if (!accept) {
      setError(t('start.err_accept'));
      return;
    }

    setBusy(true);
    try {
      const payload = {
        clubName: form.clubName.trim(),
        callsign: form.callsign,
        location: form.location.trim(),
        clubEmail: form.clubEmail.trim(),
        adminFirstName: form.adminFirstName.trim(),
        adminLastName: form.adminLastName.trim(),
        adminCallsign: form.adminCallsign.trim().toUpperCase(),
        adminEmail: form.adminEmail.trim(),
        language: form.language,
        acceptTerms: true,
      };
      if (logo) payload.logo = logo;
      const res = await globalApi.createClub(payload);
      setDone(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const url = done.club?.url || SITE_URL + '/' + form.callsign;
    return (
      <div className="site">
        <SiteHeader />
        <main className="page page-narrow">
          <h1 className="page-title">
            {t(done.emailSent === false ? 'start.done_title_nomail' : 'start.done_title')}
          </h1>
          {done.emailSent !== false && <p>{t('start.done_text', { email: form.adminEmail.trim() })}</p>}
          <p className="done-address">
            <strong>{t('start.done_address')}</strong>{' '}
            <a href={url}>{url}</a>
          </p>
          {done.emailSent === false ? (
            <p className="login-error" role="alert">
              {t('start.done_email_failed', { email: form.adminEmail.trim() })}
            </p>
          ) : (
            <p className="muted">{t('start.done_next')}</p>
          )}
          <p>
            <Link href="/" className="btn btn-ghost">
              {t('common.home')}
            </Link>
          </p>
        </main>
        <Footer />
      </div>
    );
  }

  const availText = {
    checking: t('start.callsign_checking'),
    available: t('start.callsign_available'),
    taken: t('start.callsign_taken'),
    invalid: t('start.callsign_invalid'),
  }[availability];

  return (
    <div className="site">
      <SiteHeader />
      <main className="page page-narrow">
        <h1 className="page-title">{t('start.title')}</h1>
        <p className="lead">{t('start.intro')}</p>

        <form className="card form-card" onSubmit={submit} noValidate>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}

          <fieldset className="form-section">
            <legend>{t('start.section_club')}</legend>
            <label className="field">
              <span className="field-label">{t('start.club_name')}</span>
              <input
                type="text"
                value={form.clubName}
                maxLength={80}
                onChange={(e) => set('clubName', e.target.value)}
                autoComplete="organization"
                required
              />
            </label>
            <label className="field">
              <span className="field-label">{t('start.club_callsign')}</span>
              <input
                type="text"
                value={form.callsign}
                maxLength={12}
                onChange={(e) => set('callsign', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                spellCheck="false"
                autoCapitalize="characters"
                aria-describedby="callsign-status"
                required
              />
              <span
                id="callsign-status"
                className={`field-hint avail avail-${availability}`}
                aria-live="polite"
              >
                {availText || t('start.callsign_hint')}
              </span>
            </label>
            <label className="field">
              <span className="field-label">{t('start.club_location')}</span>
              <input
                type="text"
                value={form.location}
                maxLength={80}
                onChange={(e) => set('location', e.target.value)}
                placeholder={t('start.club_location_placeholder')}
              />
            </label>
            <label className="field">
              <span className="field-label">{t('start.club_email')}</span>
              <input
                type="email"
                value={form.clubEmail}
                onChange={(e) => set('clubEmail', e.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <label className="field">
              <span className="field-label">{t('start.language')}</span>
              <select
                value={form.language}
                onChange={(e) => {
                  languageTouched.current = true;
                  set('language', e.target.value);
                }}
              >
                {LANGUAGES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
              <span className="field-hint">{t('start.language_hint')}</span>
            </label>
            <LogoPicker value={logo === null ? undefined : logo} onChange={setLogo} currentUrl={null} />
          </fieldset>

          <fieldset className="form-section">
            <legend>{t('start.section_admin')}</legend>
            <p className="field-hint">{t('start.admin_hint')}</p>
            <div className="form-grid">
              <label className="field">
                <span className="field-label">{t('start.admin_first')}</span>
                <input
                  type="text"
                  value={form.adminFirstName}
                  onChange={(e) => set('adminFirstName', e.target.value)}
                  autoComplete="given-name"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">{t('start.admin_last')}</span>
                <input
                  type="text"
                  value={form.adminLastName}
                  onChange={(e) => set('adminLastName', e.target.value)}
                  autoComplete="family-name"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">{t('start.admin_callsign')}</span>
                <input
                  type="text"
                  value={form.adminCallsign}
                  onChange={(e) => set('adminCallsign', e.target.value.toUpperCase())}
                  spellCheck="false"
                  autoCapitalize="characters"
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">{t('start.admin_email')}</span>
                <input
                  type="email"
                  value={form.adminEmail}
                  onChange={(e) => set('adminEmail', e.target.value)}
                  autoComplete="email"
                  required
                />
              </label>
            </div>
          </fieldset>

          <label className="check-field">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
            <span>
              {tx('start.accept', {
                terms: (
                  <a href="/terms" target="_blank" rel="noopener noreferrer">
                    {t('common.terms')}
                  </a>
                ),
                privacy: (
                  <a href="/privacy" target="_blank" rel="noopener noreferrer">
                    {t('common.privacy')}
                  </a>
                ),
              })}
            </span>
          </label>

          <div className="form-buttons">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t('start.creating') : t('start.create')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => navigate('/')} disabled={busy}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
      </main>
      <Footer />
    </div>
  );
}

