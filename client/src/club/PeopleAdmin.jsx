import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';

const EMPTY = { callsign: '', firstName: '', lastName: '', email: '', role: 'user' };

/** Admin section 4: people (super admin, administrators, operators). */
export default function PeopleAdmin({ api, user, notify, fail }) {
  const { t } = useI18n();
  const isSuper = user.role === 'super_admin';
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listUsers();
      setUsers(res.users);
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [api, fail]);

  useEffect(() => {
    load();
  }, [load]);

  const setField = (name, value) => setForm((prev) => ({ ...prev, [name]: value }));

  // Admins manage operators; only the super admin manages administrators.
  function canManage(target) {
    if (target.id === user.id || target.role === 'super_admin') return false;
    return isSuper || target.role === 'user';
  }

  async function handleCreate(event) {
    event.preventDefault();
    setCreating(true);
    try {
      const { user: created, emailSent } = await api.createUser({
        callsign: form.callsign.trim().toUpperCase(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        role: isSuper ? form.role : 'user',
      });
      setUsers((prev) => [...prev, { reservationCount: 0, ...created }]);
      setForm(EMPTY);
      notify(
        emailSent ? 'success' : 'error',
        t(emailSent ? 'people.created_sent' : 'people.created_not_sent', {
          callsign: created.callsign,
          email: created.email,
        })
      );
    } catch (err) {
      fail(err);
    } finally {
      setCreating(false);
    }
  }

  async function handleReset(target) {
    if (!window.confirm(t('people.reset_confirm', { callsign: target.callsign }))) return;
    try {
      const { emailSent } = await api.resetPassword(target.id);
      setUsers((prev) => prev.map((u) => (u.id === target.id ? { ...u, mustChangePassword: true } : u)));
      notify(
        emailSent ? 'success' : 'error',
        t(emailSent ? 'people.reset_sent' : 'people.reset_not_sent', {
          callsign: target.callsign,
          email: target.email,
        })
      );
    } catch (err) {
      fail(err);
    }
  }

  async function handleDelete(target) {
    const message =
      target.reservationCount > 0
        ? t('people.delete_confirm_hours', { callsign: target.callsign, n: target.reservationCount })
        : t('people.delete_confirm', { callsign: target.callsign });
    if (!window.confirm(message)) return;
    try {
      await api.deleteUser(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      notify('success', t('people.deleted', { callsign: target.callsign }));
    } catch (err) {
      fail(err);
    }
  }

  return (
    <div className="panel" id="admin-people">
      <h3 className="panel-title">{t('people.title')}</h3>
      <div className="explain-box">
        <p>{t('people.explain_intro')}</p>
        <ul>
          <li>{t('people.explain_super')}</li>
          <li>{t('people.explain_admin')}</li>
          <li>{t('people.explain_user')}</li>
        </ul>
        <p>{t('people.explain_temp')}</p>
      </div>

      <h4 className="subhead">{t('people.add_title')}</h4>
      <form className="user-form" onSubmit={handleCreate} noValidate>
        <label className="field">
          <span className="field-label">{t('people.first_name')}</span>
          <input type="text" value={form.firstName} onChange={(e) => setField('firstName', e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">{t('people.last_name')}</span>
          <input type="text" value={form.lastName} onChange={(e) => setField('lastName', e.target.value)} required />
        </label>
        <label className="field">
          <span className="field-label">{t('people.callsign')}</span>
          <input
            type="text"
            value={form.callsign}
            onChange={(e) => setField('callsign', e.target.value.toUpperCase())}
            spellCheck="false"
            required
          />
        </label>
        <label className="field">
          <span className="field-label">{t('people.email')}</span>
          <input type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} required />
        </label>
        {isSuper && (
          <label className="field">
            <span className="field-label">{t('people.role')}</span>
            <select value={form.role} onChange={(e) => setField('role', e.target.value)}>
              <option value="user">{t('people.role.user')}</option>
              <option value="admin">{t('people.role.admin')}</option>
            </select>
          </label>
        )}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? t('common.saving') : t('people.add_button')}
          </button>
        </div>
      </form>

      <h4 className="subhead">{t('people.list_title', { n: users.length })}</h4>
      {loading ? (
        <p className="muted">{t('common.loading')}</p>
      ) : (
        <div className="grid-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('people.callsign')}</th>
                <th>{t('people.name')}</th>
                <th>{t('people.email')}</th>
                <th>{t('people.role')}</th>
                <th>{t('people.hours_booked')}</th>
                <th>
                  <span className="sr-only">{t('admin.col_actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.callsign}</strong>
                  </td>
                  <td>
                    {u.firstName} {u.lastName}
                  </td>
                  <td className="wrap">{u.email}</td>
                  <td>
                    <span className={`pill pill-${u.role}`}>{t(`people.role.${u.role}`)}</span>
                    {u.mustChangePassword && (
                      <span className="pill pill-pending" title={t('people.pending_title')}>
                        {t('people.pending')}
                      </span>
                    )}
                  </td>
                  <td>{u.reservationCount ?? 0}</td>
                  <td className="row-actions">
                    {u.id === user.id ? (
                      <span className="muted small">{t('people.you')}</span>
                    ) : canManage(u) ? (
                      <>
                        <button type="button" className="btn btn-ghost btn-small" onClick={() => handleReset(u)}>
                          {t('people.reset_password')}
                        </button>
                        <button type="button" className="btn btn-danger btn-small" onClick={() => handleDelete(u)}>
                          {t('common.delete')}
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
