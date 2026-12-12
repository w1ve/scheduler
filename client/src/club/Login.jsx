import { useState } from 'react';
import { ClubBrand } from './Header.jsx';
import { useI18n } from '../i18n/index.js';

/** Sign-in screen with the club's branding and an "email me a link" option. */
export default function Login({ api, club, logoVersion, onSignedIn, initialMessage = '' }) {
  const { t, errorText } = useI18n();
  const [mode, setMode] = useState('login'); // login | forgot
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialMessage);
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setInfo('');

    if (!login.trim() || (mode === 'login' && !password)) {
      setError(t(mode === 'login' ? 'club.login_enter_both' : 'club.login_enter_login'));
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        const { user } = await api.login(login.trim(), password);
        onSignedIn(user);
      } else {
        await api.forgot(login.trim());
        setInfo(t('club.forgot_sent'));
      }
    } catch (err) {
      setError(errorText(err));
      if (mode === 'login') setPassword('');
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next) {
    setMode(next);
    setError('');
    setInfo('');
  }

  return (
    <div className="login-screen">
      <div className="login-stack">
        <form className="login-card" onSubmit={handleSubmit} noValidate>
          <div className="login-brand">
            {club.logoUrl && <img src={`${club.logoUrl}?v=${logoVersion}`} alt="" className="login-logo" />}
            <h1>{club.name}</h1>
            <p className="login-sub">
              {club.callsign}
              {club.location ? ` \u00b7 ${club.location}` : ''}
            </p>
          </div>

          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}
          {info && (
            <div className="login-info" role="status">
              {info}
            </div>
          )}

          <label className="field">
            <span className="field-label">{t('club.login_label')}</span>
            <input
              type="text"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck="false"
              required
              autoFocus
            />
          </label>

          {mode === 'login' && (
            <label className="field">
              <span className="field-label">{t('club.password')}</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {mode === 'login'
              ? busy
                ? t('club.signing_in')
                : t('club.sign_in')
              : busy
                ? t('common.sending')
                : t('club.forgot_send')}
          </button>

          <p className="login-switch">
            {mode === 'login' ? (
              <button type="button" className="link-button" onClick={() => switchMode('forgot')}>
                {t('club.forgot_link')}
              </button>
            ) : (
              <button type="button" className="link-button" onClick={() => switchMode('login')}>
                {t('club.back_to_sign_in')}
              </button>
            )}
          </p>

          {mode === 'forgot' && <p className="login-note">{t('club.forgot_note')}</p>}
          {mode === 'login' && <p className="login-note">{t('club.login_note')}</p>}
        </form>
      </div>
    </div>
  );
}
