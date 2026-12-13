import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';

/**
 * Admin section: club callsigns. A club callsign can be used by one operator
 * at a time, so it gets its own schedule, booked exactly like a station.
 */
export default function CallsignsAdmin({ api, notify, fail, onRadiosChanged }) {
  const { t, errorText } = useI18n();
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [callsign, setCallsign] = useState('');
  const [description, setDescription] = useState('');
  // Row being edited: { id, name, description }
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listRadios(true);
      setCalls(res.radios.filter((r) => r.kind === 'callsign'));
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }, [api, fail]);

  useEffect(() => {
    load();
  }, [load]);

  const replace = (updated) => setCalls((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  const changed = () => onRadiosChanged && onRadiosChanged();

  async function handleAdd(event) {
    event.preventDefault();
    try {
      const { radio } = await api.createRadio({
        kind: 'callsign',
        name: callsign.trim().toUpperCase(),
        description: description.trim(),
      });
      setCalls((prev) => [...prev, radio]);
      setCallsign('');
      setDescription('');
      notify('success', t('admin.callsign_added', { callsign: radio.name }));
      changed();
    } catch (err) {
      fail(err);
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    try {
      const { radio } = await api.updateRadio(editing.id, {
        name: editing.name.trim().toUpperCase(),
        description: editing.description.trim(),
      });
      replace(radio);
      setEditing(null);
      notify('success', t('admin.callsign_saved', { callsign: radio.name }));
      changed();
    } catch (err) {
      fail(err);
    }
  }

  async function handleToggle(r) {
    try {
      const { radio } = await api.updateRadio(r.id, { active: !r.active });
      replace(radio);
      notify('success', t(radio.active ? 'admin.radio_reactivated' : 'admin.radio_retired', { radio: radio.name }));
      changed();
    } catch (err) {
      fail(err);
    }
  }

  async function handleDelete(r) {
    if (!window.confirm(t('admin.callsign_delete_confirm', { callsign: r.name }))) return;
    try {
      await api.deleteRadio(r.id);
    } catch (err) {
      if (err.code === 'radio_has_reservations') {
        if (!window.confirm(`${errorText(err)}\n\n${t('admin.radio_delete_anyway')}`)) return;
        try {
          await api.deleteRadio(r.id, true);
        } catch (inner) {
          fail(inner);
          return;
        }
      } else {
        fail(err);
        return;
      }
    }
    setCalls((prev) => prev.filter((x) => x.id !== r.id));
    notify('success', t('admin.callsign_deleted', { callsign: r.name }));
    changed();
  }

  return (
    <div className="panel" id="admin-callsigns">
      <h3 className="panel-title">{t('admin.callsigns_title')}</h3>
      <p className="panel-hint">{t('admin.callsigns_hint')}</p>

      <form className="radio-form" onSubmit={handleAdd} noValidate>
        <label className="field">
          <span className="field-label">{t('admin.callsign_label')}</span>
          <input
            type="text"
            value={callsign}
            onChange={(e) => setCallsign(e.target.value.toUpperCase())}
            placeholder="W1AW"
            spellCheck="false"
            autoCapitalize="characters"
            required
          />
        </label>
        <label className="field">
          <span className="field-label">{t('admin.radio_description')}</span>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('admin.callsign_description_placeholder')}
          />
        </label>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={!callsign.trim()}>
            {t('admin.callsign_add')}
          </button>
        </div>
      </form>

      {loading ? (
        <p className="muted">{t('common.loading')}</p>
      ) : calls.length === 0 ? (
        <p className="muted">{t('admin.callsigns_none')}</p>
      ) : (
        <div className="grid-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('admin.callsign_label')}</th>
                <th>{t('admin.col_description')}</th>
                <th>{t('admin.col_state')}</th>
                <th>
                  <span className="sr-only">{t('admin.col_actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {calls.map((r) =>
                editing?.id === r.id ? (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="text"
                        className="inline-input"
                        value={editing.name}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value.toUpperCase() })}
                        aria-label={t('admin.callsign_label')}
                        spellCheck="false"
                        autoFocus
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        className="inline-input"
                        value={editing.description}
                        onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                        aria-label={t('admin.col_description')}
                      />
                    </td>
                    <td />
                    <td className="row-actions">
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditing(null)}>
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={handleSave}
                        disabled={!editing.name.trim()}
                      >
                        {t('common.save')}
                      </button>
                    </td>
                  </tr>
                ) : (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                    </td>
                    <td className="wrap">{r.description || <span className="muted">&mdash;</span>}</td>
                    <td>
                      <span className={`pill ${r.active ? 'pill-active' : ''}`}>
                        {r.active ? t('admin.state_active') : t('admin.state_retired')}
                      </span>
                    </td>
                    <td className="row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={() => setEditing({ id: r.id, name: r.name, description: r.description || '' })}
                      >
                        {t('common.edit')}
                      </button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={() => handleToggle(r)}>
                        {r.active ? t('admin.retire') : t('admin.reactivate')}
                      </button>
                      <button type="button" className="btn btn-danger btn-small" onClick={() => handleDelete(r)}>
                        {t('common.delete')}
                      </button>
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
