import { useLocation } from './router.jsx';
import Landing from './pages/Landing.jsx';
import GetStarted from './pages/GetStarted.jsx';
import Privacy from './pages/Privacy.jsx';
import Terms from './pages/Terms.jsx';
import NotFound from './pages/NotFound.jsx';
import Owner from './pages/Owner.jsx';
import ClubApp from './club/ClubApp.jsx';

const CLUB_RE = /^[A-Za-z0-9]{3,12}$/;

/** Top-level router: site pages, then /<CLUB>[/welcome|/reset]. */
export default function App() {
  const { path, search } = useLocation();
  const segs = path.split('/').filter(Boolean);

  if (segs.length === 0) return <Landing />;

  const first = segs[0].toLowerCase();
  if (segs.length === 1) {
    if (first === 'get-started') return <GetStarted />;
    if (first === 'privacy') return <Privacy />;
    if (first === 'terms') return <Terms />;
    if (first === 'owner') return <Owner />;
  }

  if (CLUB_RE.test(segs[0]) && segs.length <= 2) {
    const callsign = segs[0].toUpperCase();
    const sub = segs[1] ? segs[1].toLowerCase() : '';
    if (sub === '' || sub === 'welcome' || sub === 'reset') {
      const token = new URLSearchParams(search).get('token') || '';
      // key: a different club (or sub-page) starts from a clean state.
      return <ClubApp key={callsign} callsign={callsign} mode={sub} token={token} />;
    }
  }

  return <NotFound />;
}
