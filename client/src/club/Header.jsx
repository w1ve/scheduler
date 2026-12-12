import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/index.js';

/**
 * Top bar: club logo (46 px) and name, live UTC clock, and the account menu
 * with "Change password" and "Sign out".
 */
export default function Header({ club, logoVersion, user, onSignOut, onChangePassword, menuDisabled = false }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [utcNow, setUtcNow] = useState(() => new Date());
  const menuRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => setUtcNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const initials = `${user?.firstName?.[0] || ''}${user?.lastName?.[0] || ''}`.toUpperCase();
  const clock = [utcNow.getUTCHours(), utcNow.getUTCMinutes(), utcNow.getUTCSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <ClubBrand club={club} logoVersion={logoVersion} />

        <div className="header-right">
          <div className="utc-clock" title={t('club.utc_now')}>
            <span className="utc-badge">UTC</span>
            <span className="utc-time">{clock}</span>
          </div>

          {user && (
            <div className="account" ref={menuRef}>
              <button
                type="button"
                className="account-button"
                onClick={() => setOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={open}
              >
                <span className="avatar" aria-hidden="true">
                  {initials || '\u2022'}
                </span>
                <span className="account-callsign">{user.callsign}</span>
                <span className="caret" aria-hidden="true" />
              </button>

              {open && (
                <div className="account-menu" role="menu">
                  <div className="account-menu-head">
                    <div className="account-menu-name">
                      {user.firstName} {user.lastName}
                    </div>
                    <div className="account-menu-meta">{user.email}</div>
                    <div className="account-menu-role">{t(`people.role.${user.role}`)}</div>
                  </div>
                  {!menuDisabled && (
                    <button
                      type="button"
                      role="menuitem"
                      className="account-menu-item"
                      onClick={() => {
                        setOpen(false);
                        onChangePassword();
                      }}
                    >
                      {t('club.change_password')}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="account-menu-item danger"
                    onClick={() => {
                      setOpen(false);
                      onSignOut();
                    }}
                  >
                    {t('club.sign_out')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

/** Club logo (46 px) when the club has one, otherwise its name; plus the callsign. */
export function ClubBrand({ club, logoVersion = 0 }) {
  return (
    <div className="brand">
      {club.logoUrl ? (
        <img src={`${club.logoUrl}?v=${logoVersion}`} alt={club.name} className="brand-logo" />
      ) : (
        <strong className="brand-name">{club.name}</strong>
      )}
      <div className="brand-text">
        <span>{club.callsign}</span>
      </div>
    </div>
  );
}
