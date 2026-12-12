import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';
import { Link } from '../router.jsx';

// The emailed token is single use, and React StrictMode runs effects twice in
// development. Remember the attempt so the token is only redeemed once.
const attempts = new Map();

/** /<CLUB>/welcome?token=... and /<CLUB>/reset?token=... */
export default function TokenLogin({ api, callsign, token, onDone }) {
  const { t, errorText } = useI18n();
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setError(t('club.token_invalid'));
      return undefined;
    }
    if (!attempts.has(token)) attempts.set(token, api.tokenLogin(token));
    attempts.get(token).then(
      (res) => {
        if (!cancelled) onDone(res.user, !!res.canSetPassword);
      },
      (err) => {
        if (!cancelled) setError(err.code === 'invalid_token' ? t('club.token_invalid') : errorText(err));
      }
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <div className="boot">
      {error ? (
        <div className="card token-card">
          <p className="login-error" role="alert">
            {error}
          </p>
          <Link href={`/${callsign}`} className="btn btn-primary">
            {t('club.go_to_sign_in')}
          </Link>
        </div>
      ) : (
        <p className="muted">{t('club.token_checking')}</p>
      )}
    </div>
  );
}
