import { useState } from 'react';
import { useI18n } from '../i18n/index.js';

/**
 * Password dialog.
 *
 *  - normal: opened from the account menu, dismissable, asks for the current password.
 *  - forced: first sign-in with a temporary password, or arriving by emailed
 *    link. No cancel: the API refuses everything else until this is done.
 *  - noCurrent: the session came from an emailed link, so the current
 *    password is not asked for.
 */
export default function ChangePassword({ api, onClose, onChanged, notify, forced = false, noCurrent = false, user }) {
  const { t, errorText } = useI18n();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!noCurrent && !currentPassword) {
      setError(t('club.pw_enter_current'));
      return;
    }
    if (newPassword.length < 8) {
      setError(t('error.password_too_short'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t('club.pw_mismatch'));
      return;
    }
    if (user && newPassword.toUpperCase() === user.callsign.toUpperCase()) {
      setError(t('error.password_is_callsign'));
      return;
    }

    setBusy(true);
    try {
      const res = await api.changePassword(noCurrent ? '' : currentPassword, newPassword);
      if (notify) notify('success', t('club.pw_changed'));
      if (onChanged) onChanged(res?.user);
      if (onClose) onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (!forced && e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (!forced && e.key === 'Escape') onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="cp-title">
        <h2 id="cp-title" className="modal-title">
          {noCurrent ? t('club.pw_choose_title') : forced ? t('club.pw_change_required_title') : t('club.change_password')}
        </h2>

        {forced && (
          <div className="modal-intro">
            <p>{t(noCurrent ? 'club.pw_intro_link' : 'club.pw_intro_temp', { name: user?.firstName || user?.callsign || '' })}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}

          {!noCurrent && (
            <label className="field">
              <span className="field-label">
                {forced ? t('club.pw_temporary') : t('club.pw_current')}
              </span>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
                autoFocus
              />
            </label>
          )}

          <label className="field">
            <span className="field-label">{t('club.pw_new')}</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
              autoFocus={noCurrent}
            />
            <span className="field-hint">{t('club.pw_hint')}</span>
          </label>

          <label className="field">
            <span className="field-label">{t('club.pw_confirm')}</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>

          <div className="modal-actions">
            {!forced && (
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
                {t('common.cancel')}
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? t('common.saving') : forced ? t('club.pw_save_continue') : t('club.change_password')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

