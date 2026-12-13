import { Fragment, useCallback, useEffect, useState } from 'react';
import StationConfigEditor from './StationConfigEditor.jsx';
import { STATUS_KEYS } from '../config.js';
import { useI18n } from '../i18n/index.js';

/** Admin section 2: radio locations, status, station configuration. */
export default function RadiosAdmin({ api, notify, fail, onRadiosChanged }) {
  const { t, errorText } = useI18n();
  const [radios, setRadios] = useState([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listRadios(true);
      // Club callsigns have their own section (CallsignsAdmin).
      setRadios(res.radios.filter((r) => r.kind !== 'callsign'));
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [api, fail]);

  useEffect(() => {
    load();
  }, [load]);

  const replace = (updated) => setRadios((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  const changed = () => onRadiosChanged && onRadiosChanged();

  async function handleAdd(event) {
    event.preventDefault();
    try {
      const { radio } = await api.createRadio({ kind: 'station', name: name.trim(), description: description.trim() });
      setRadios((prev) => [...prev, radio]);
      setName('');
      setDescription('');
      notify('success', t('admin.radio_added', { radio: radio.name }));
      changed();
    } catch (err) {
      fail(err);
    }
  }

  async function handleToggle(radio) {
    try {
      const { radio: updated } = await api.updateRadio(radio.id, { active: !radio.active });
      replace(updated);
      notify('success', t(updated.active ? 'admin.radio_reactivated' : 'admin.radio_retired', { radio: updated.name }));
      changed();
    } catch (err) {
      fail(err);
    }
  }

  async function handleStatus(radio, status) {
    if (!status) return;
    try {
      const { radio: updated } = await api.setRadioStatus(radio.id, status);
      replace(updated);
      notify('success', t('status.set_to', { radio: updated.name, status: t(`status.${updated.status}`) }));
      changed();
    } catch (err) {
      fail(err);
    }
  }

  async function handleDelete(radio) {
    if (!window.confirm(t('admin.radio_delete_confirm', { radio: radio.name }))) return;
    try {
      await api.deleteRadio(radio.id);
    } catch (err) {
      if (err.code === 'radio_has_reservations') {
        if (!window.confirm(`${errorText(err)}\n\n${t('admin.radio_delete_anyway')}`)) return;
        try {
          await api.deleteRadio(radio.id, true);
        } catch (inner) {
          fail(inner);
          return;
        }
      } else {
        fail(err);
        return;
      }
    }
    setRadios((prev) => prev.filter((r) => r.id !== radio.id));
    notify('success', t('admin.radio_deleted', { radio: radio.name }));
    changed();
  }

  return (
    <div className="panel" id="admin-radios">
      <h3 className="panel-title">{t('admin.radios_title')}</h3>
      <p className="panel-hint">{t('admin.radios_hint')}</p>

      <form className="radio-form" onSubmit={handleAdd} noValidate>
        <label className="field">
          <span className="field-label">{t('admin.radio_name')}</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('admin.radio_name_placeholder')}
            required
          />
        </label>
        <label className="field">
          <span className="field-label">{t('admin.radio_description')}</span>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('admin.radio_description_placeholder')}
          />
        </label>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
            {t('admin.radio_add')}
          </button>
        </div>
      </form>

      {loading ? (
        <p className="muted">{t('common.loading')}</p>
      ) : radios.length === 0 ? (
        <p className="muted">{t('admin.radios_none')}</p>
      ) : (
        <div className="grid-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('admin.col_name')}</th>
                <th>{t('admin.col_description')}</th>
                <th>{t('admin.col_status')}</th>
                <th>{t('admin.col_state')}</th>
                <th>
                  <span className="sr-only">{t('admin.col_actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {radios.map((r) => (
                <Fragment key={r.id}>
                  <tr className="radio-row">
                    <td>
                      <strong>{r.name}</strong>
                    </td>
                    <td className="wrap">{r.description || <span className="muted">&mdash;</span>}</td>
                    <td>
                      <select
                        className="inline-select"
                        value={r.status || ''}
                        onChange={(e) => handleStatus(r, e.target.value)}
                        aria-label={t('status.set_for', { radio: r.name })}
                      >
                        {!r.status && <option value="">{t('status.unset')}</option>}
                        {STATUS_KEYS.map((key) => (
                          <option key={key} value={key}>
                            {t(`status.${key}`)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <span className={`pill ${r.active ? 'pill-active' : ''}`}>
                        {r.active ? t('admin.state_active') : t('admin.state_retired')}
                      </span>
                    </td>
                    <td className="row-actions">
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => handleToggle(r)}>
                        {r.active ? t('admin.retire') : t('admin.reactivate')}
                      </button>
                      <button type="button" className="btn btn-danger btn-small" onClick={() => handleDelete(r)}>
                        {t('common.delete')}
                      </button>
                    </td>
                  </tr>
                  <tr className="radio-config-row">
                    <td colSpan={5}>
                      <StationConfigEditor
                        api={api}
                        radio={r}
                        notify={notify}
                        fail={fail}
                        onSaved={(updated) => {
                          replace(updated);
                          changed();
                        }}
                      />
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
