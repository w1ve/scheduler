import { useCallback, useEffect, useMemo, useState } from 'react';
import { clubApi } from '../api.js';
import { navigate } from '../router.jsx';
import { syncServerTime, todayUtc } from '../time.js';
import { useI18n } from '../i18n/index.js';
import Footer from '../components/Footer.jsx';
import NotFound from '../pages/NotFound.jsx';
import Header from './Header.jsx';
import Login from './Login.jsx';
import TokenLogin from './TokenLogin.jsx';
import ChangePassword from './ChangePassword.jsx';
import RadioPicker from './RadioPicker.jsx';
import RadioStatus from './RadioStatus.jsx';
import DayView from './DayView.jsx';
import MonthView from './MonthView.jsx';
import StationInfo from './StationInfo.jsx';
import AdminPanel from './AdminPanel.jsx';
import Toast from './Toast.jsx';

/** One club's scheduler, at /<CALL>. */
export default function ClubApp({ callsign, mode, token }) {
  const { t, errorText, setClubLang } = useI18n();
  const api = useMemo(() => clubApi(callsign), [callsign]);

  const [clubState, setClubState] = useState('loading'); // loading | ok | notfound | error
  const [club, setClub] = useState(null);
  const [clubError, setClubError] = useState('');
  const [logoVersion, setLogoVersion] = useState(() => Date.now());

  const [user, setUser] = useState(null);
  const [canSetPassword, setCanSetPassword] = useState(false);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState('day');
  const [dateStr, setDateStr] = useState(todayUtc);
  const [toast, setToast] = useState(null);
  const [showChangePassword, setShowChangePassword] = useState(false);

  // The schedule is scoped to one radio, held here so the choice survives
  // switching between the day and month views.
  const [radios, setRadios] = useState([]);
  const [radioId, setRadioId] = useState(null);
  const [radiosLoading, setRadiosLoading] = useState(true);

  const tokenMode = mode === 'welcome' || mode === 'reset';

  const notify = useCallback((type, message) => setToast({ type, message }), []);
  const dismissToast = useCallback(() => setToast(null), []);

  // Report an API failure; also react to an expired session.
  const fail = useCallback(
    (err) => {
      if (err?.code === 'not_signed_in') {
        setUser(null);
        return;
      }
      if (err?.code === 'password_change_required') {
        setUser((u) => (u ? { ...u, mustChangePassword: true } : u));
        return;
      }
      setToast({ type: 'error', message: errorText(err) });
    },
    [errorText]
  );

  // Leaving the club (e.g. back to the main site) restores the visitor's own language.
  useEffect(() => () => setClubLang(null), [setClubLang]);

  // Club details are public; a 404 means no such scheduler.
  const loadClub = useCallback(async () => {
    setClubState('loading');
    try {
      const { club: c } = await api.club();
      setClub(c);
      setClubLang(c.language);
      setClubState('ok');
    } catch (err) {
      if (err.status === 404) setClubState('notfound');
      else {
        setClubError(errorText(err));
        setClubState('error');
      }
    }
  }, [api, setClubLang, errorText]);

  useEffect(() => {
    loadClub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  useEffect(() => {
    if (club) document.title = `${club.name} | ${t('common.app_name')}`;
  }, [club, t]);

  // Take "now" from the server, not this computer, then keep it fresh.
  useEffect(() => {
    if (clubState !== 'ok') return undefined;
    let cancelled = false;
    async function sync(first) {
      const started = Date.now();
      try {
        const { now } = await api.health();
        if (cancelled) return;
        syncServerTime(now, started);
        if (first) setDateStr(todayUtc());
      } catch {
        /* keep the previous offset */
      }
    }
    sync(true);
    const timer = setInterval(() => sync(false), 10 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [api, clubState]);

  // Restore an existing session (not on /welcome or /reset: the token decides).
  useEffect(() => {
    if (clubState !== 'ok') return undefined;
    if (tokenMode) {
      setBooting(false);
      return undefined;
    }
    let cancelled = false;
    api
      .me()
      .then(({ user: me, canSetPassword: can }) => {
        if (cancelled) return;
        setUser(me);
        setCanSetPassword(!!can);
      })
      .catch(() => {
        /* not signed in */
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, clubState]);

  // silent: background refresh (keeps station status current).
  const loadRadios = useCallback(
    async (silent = false) => {
      if (!silent) setRadiosLoading(true);
      try {
        const { radios: rows } = await api.listRadios();
        setRadios(rows);
        setRadioId((current) => (current && rows.some((r) => r.id === current) ? current : (rows[0]?.id ?? null)));
      } catch (err) {
        if (!silent) fail(err);
      } finally {
        if (!silent) setRadiosLoading(false);
      }
    },
    [api, fail]
  );

  const usable = user && !user.mustChangePassword && !canSetPassword;
  useEffect(() => {
    if (!usable) return undefined;
    loadRadios();
    const timer = setInterval(() => loadRadios(true), 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [usable, loadRadios]);

  async function handleSignOut() {
    try {
      await api.logout();
    } catch {
      /* sign out locally regardless */
    }
    setUser(null);
    setCanSetPassword(false);
    setView('day');
    setRadios([]);
    setRadioId(null);
    setToast(null);
  }

  function handleTokenDone(me, can) {
    setUser(me);
    setCanSetPassword(can);
    setView(me.role === 'user' ? 'day' : 'admin');
    navigate(`/${callsign}`, { replace: true });
  }

  function handlePasswordChanged(updated) {
    if (updated) setUser(updated);
    else setUser((u) => ({ ...u, mustChangePassword: false }));
    setCanSetPassword(false);
  }

  if (clubState === 'loading') {
    return (
      <div className="boot">
        <p className="muted">{t('common.loading')}</p>
      </div>
    );
  }
  if (clubState === 'notfound') return <NotFound callsign={callsign} />;
  if (clubState === 'error') {
    return (
      <div className="boot">
        <div className="card token-card">
          <p className="login-error" role="alert">
            {clubError}
          </p>
          <button type="button" className="btn btn-primary" onClick={loadClub}>
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  if (tokenMode) {
    return (
      <div className="app">
        <Header club={club} logoVersion={logoVersion} user={null} />
        <TokenLogin api={api} callsign={callsign} token={token} onDone={handleTokenDone} />
        <Footer />
      </div>
    );
  }

  if (booting) {
    return (
      <div className="boot">
        <p className="muted">{t('common.loading')}</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="app app-login">
        <Login api={api} club={club} logoVersion={logoVersion} onSignedIn={setUser} />
        <Footer />
      </div>
    );
  }

  // A temporary password, or a session from an emailed link, must be
  // replaced first. The API refuses everything else until then.
  if (user.mustChangePassword || canSetPassword) {
    return (
      <div className="app">
        <Header
          club={club}
          logoVersion={logoVersion}
          user={user}
          onSignOut={handleSignOut}
          onChangePassword={() => {}}
          menuDisabled
        />
        <main className="app-main">
          <Toast toast={toast} onDismiss={dismissToast} />
          <ChangePassword
            api={api}
            forced
            noCurrent={canSetPassword}
            user={user}
            notify={notify}
            onChanged={(updated) => {
              const me = updated || user;
              handlePasswordChanged(updated);
              if (me.role !== 'user') setView('admin');
            }}
          />
        </main>
        <Footer />
      </div>
    );
  }

  const isAdmin = user.role === 'admin' || user.role === 'super_admin';
  const isSchedule = view === 'day' || view === 'month';
  const radio = radios.find((r) => r.id === radioId);
  const tabs = [
    ['day', t('club.tab_day')],
    ['month', t('club.tab_month')],
    ['info', t('club.tab_info')],
    ...(isAdmin ? [['admin', t('club.tab_admin')]] : []),
  ];

  return (
    <div className="app">
      <Header
        club={club}
        logoVersion={logoVersion}
        user={user}
        onSignOut={handleSignOut}
        onChangePassword={() => setShowChangePassword(true)}
      />

      <nav className="tabs" aria-label={t('club.views')}>
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`tab ${view === key ? 'tab-active' : ''}`}
            aria-current={view === key ? 'page' : undefined}
            onClick={() => setView(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      <main className="app-main">
        <Toast toast={toast} onDismiss={dismissToast} />

        {isSchedule && (
          <RadioPicker radios={radios} radioId={radioId} onChange={setRadioId} loading={radiosLoading} />
        )}

        {/* Station status applies to stations, not to club callsigns. */}
        {isSchedule && radio && radio.kind !== 'callsign' && (
          <RadioStatus
            api={api}
            radio={radio}
            isAdmin={isAdmin}
            notify={notify}
            fail={fail}
            onUpdated={(updated) => setRadios((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))}
          />
        )}

        {isSchedule && !radiosLoading && radios.length === 0 && (
          <p className="empty-state">{t(isAdmin ? 'club.no_radios_admin' : 'club.no_radios')}</p>
        )}

        {view === 'day' && radioId && (
          <DayView
            api={api}
            user={user}
            radio={radio}
            radioId={radioId}
            dateStr={dateStr}
            onChangeDate={setDateStr}
            notify={notify}
            fail={fail}
          />
        )}

        {view === 'month' && radioId && (
          <MonthView
            api={api}
            user={user}
            radio={radio}
            radioId={radioId}
            dateStr={dateStr}
            onChangeDate={setDateStr}
            onPickDay={(ds) => {
              setDateStr(ds);
              setView('day');
            }}
            fail={fail}
          />
        )}

        {view === 'info' && <StationInfo club={club} />}

        {view === 'admin' && isAdmin && (
          <AdminPanel
            api={api}
            user={user}
            club={club}
            notify={notify}
            fail={fail}
            onRadiosChanged={loadRadios}
            onClubChanged={(c) => {
              setClub(c);
              setClubLang(c.language);
              setLogoVersion(Date.now());
            }}
          />
        )}
      </main>

      <Footer />

      {showChangePassword && (
        <ChangePassword api={api} user={user} onClose={() => setShowChangePassword(false)} notify={notify} />
      )}
    </div>
  );
}

