import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError } from '../api.js';
import SiteHeader from '../components/SiteHeader.jsx';
import Footer from '../components/Footer.jsx';

/**
 * Site owner console (/owner). English only: it has one user.
 *
 * Sign-in is by a one-time link emailed to the owner address configured on
 * the server; nothing here reveals what that address is. Once signed in the
 * owner can see every scheduler and delete any of them.
 */

async function call(method, path, body) {
  const res = await fetch(`/api/owner${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(data?.message || `Request failed (${res.status})`, res.status, data);
  return data;
}

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const when = (epoch) => (epoch ? `${fmt.format(new Date(epoch * 1000))} UTC` : '\u2014');

function SignIn() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await call('POST', '/login-link', { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel owner-signin">
      <h2 className="panel-title">Site owner sign-in</h2>
      {sent ? (
        <p>
          If that is the site owner&rsquo;s address, a sign-in link is on its way. It works once and
          expires in 15 minutes.
        </p>
      ) : (
        <form onSubmit={submit}>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}
          <label className="field">
            <span className="field-label">Owner email address</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              autoFocus
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || !email.trim()}>
            {busy ? 'Sending\u2026' : 'Email me a sign-in link'}
          </button>
        </form>
      )}
    </div>
  );
}

function DeleteDialog({ club, onClose, onDeleted }) {
  const [confirm, setConfirm] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matches = confirm.trim().toUpperCase() === club.callsign;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await call('DELETE', `/clubs/${encodeURIComponent(club.callsign)}`, { confirm: confirm.trim(), reason: reason.trim() });
      onDeleted(club);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="owner-del-title">
        <h2 id="owner-del-title" className="modal-title">
          Delete {club.callsign}
        </h2>
        <p>
          This permanently deletes <strong>{club.name}</strong> with its {club.users} people,{' '}
          {club.radios} radios and {club.reservations} bookings, and its logo. It cannot be undone.
          The club is not notified.
        </p>
        <form onSubmit={submit}>
          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}
          <label className="field">
            <span className="field-label">Reason (optional, kept in the owner log)</span>
            <textarea
              className="station-config-input"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Type {club.callsign} to confirm</span>
            <input type="text" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoFocus />
          </label>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-danger" disabled={busy || !matches}>
              {busy ? 'Deleting\u2026' : 'Delete permanently'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Console({ email, onSignedOut }) {
  const [clubs, setClubs] = useState(null);
  const [audit, setAudit] = useState([]);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [c, a] = await Promise.all([call('GET', '/clubs'), call('GET', '/audit')]);
      setClubs(c.clubs);
      setAudit(a.entries);
    } catch (err) {
      if (err.status === 401) onSignedOut();
      else setError(err.message);
    }
  }, [onSignedOut]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!clubs || !q) return clubs || [];
    return clubs.filter((c) =>
      [c.callsign, c.name, c.location, c.email, c.superAdmin?.name, c.superAdmin?.email, c.superAdmin?.callsign]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(q))
    );
  }, [clubs, query]);

  async function signOut() {
    await call('POST', '/logout').catch(() => {});
    onSignedOut();
  }

  return (
    <>
      <div className="owner-bar">
        <span>
          Signed in as <strong>{email}</strong>
        </span>
        <button type="button" className="btn btn-ghost btn-small" onClick={signOut}>
          Sign out
        </button>
      </div>

      {notice && (
        <div className="toast toast-success owner-notice" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}

      <div className="panel">
        <h2 className="panel-title">Schedulers ({clubs ? clubs.length : '\u2026'})</h2>
        <label className="field owner-search">
          <span className="field-label">Search</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Callsign, name, location, email"
          />
        </label>
        {clubs === null ? (
          <p className="muted">Loading&hellip;</p>
        ) : shown.length === 0 ? (
          <p className="muted">No schedulers{query ? ' match' : ' yet'}.</p>
        ) : (
          <div className="grid-scroll">
            <table className="data-table owner-table">
              <thead>
                <tr>
                  <th>Callsign</th>
                  <th>Club</th>
                  <th>Super admin</th>
                  <th>People</th>
                  <th>Radios</th>
                  <th>Bookings</th>
                  <th>Created</th>
                  <th>Last booking</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.callsign}>
                    <td>
                      <a href={`/${c.callsign}`} target="_blank" rel="noopener noreferrer">
                        <strong>{c.callsign}</strong>
                      </a>
                    </td>
                    <td className="wrap">
                      {c.name}
                      <div className="muted small">
                        {[c.location, c.email, c.language].filter(Boolean).join(' \u00b7 ')}
                      </div>
                    </td>
                    <td className="wrap">
                      {c.superAdmin?.name} {c.superAdmin?.callsign && <span className="muted">({c.superAdmin.callsign})</span>}
                      <div className="muted small">{c.superAdmin?.email}</div>
                    </td>
                    <td>{c.users}</td>
                    <td>{c.radios}</td>
                    <td>{c.reservations}</td>
                    <td className="small">
                      {when(c.createdAt)}
                      {c.createdIp && <div className="muted">{c.createdIp}</div>}
                    </td>
                    <td className="small">{when(c.lastBookingAt)}</td>
                    <td className="row-actions">
                      <button type="button" className="btn btn-danger btn-small" onClick={() => setTarget(c)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <h2 className="panel-title">Owner log</h2>
        {audit.length === 0 ? (
          <p className="muted">No owner actions yet.</p>
        ) : (
          <ul className="owner-audit">
            {audit.map((a, i) => (
              <li key={i}>
                <span className="muted small">{when(a.at)}</span> &middot; deleted <strong>{a.callsign}</strong> ({a.name})
                {a.detail && <span className="muted"> &middot; {a.detail}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {target && (
        <DeleteDialog
          club={target}
          onClose={() => setTarget(null)}
          onDeleted={(c) => {
            setTarget(null);
            setNotice(`${c.callsign} (${c.name}) was deleted.`);
            load();
          }}
        />
      )}
    </>
  );
}

export default function Owner() {
  // checking | signin | in | error
  const [state, setState] = useState('checking');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Site owner \u00b7 scheduler.remote.radio';
    const token = new URLSearchParams(window.location.search).get('token');
    (async () => {
      try {
        if (token) {
          // Drop the token from the address bar and history straight away.
          window.history.replaceState(null, '', '/owner');
          const r = await call('POST', '/token-login', { token });
          setEmail(r.email);
          setState('in');
          return;
        }
        const me = await call('GET', '/me');
        setEmail(me.email);
        setState('in');
      } catch (err) {
        if (err.status === 401 || err.status === 400) {
          if (token) setError(err.message);
          setState('signin');
        } else {
          setError(err.message);
          setState('error');
        }
      }
    })();
  }, []);

  return (
    <div className="site">
      <SiteHeader />
      <main className="page page-wide owner-page">
        <h1 className="page-title">Site owner</h1>
        {error && state !== 'in' && (
          <div className="login-error" role="alert">
            {error}
          </div>
        )}
        {state === 'checking' && <p className="muted">Loading&hellip;</p>}
        {state === 'signin' && <SignIn />}
        {state === 'in' && (
          <Console
            email={email}
            onSignedOut={() => {
              setEmail('');
              setError('');
              setState('signin');
            }}
          />
        )}
      </main>
      <Footer />
    </div>
  );
}
