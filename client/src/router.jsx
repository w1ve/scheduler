import { useEffect, useState } from 'react';

/**
 * A tiny history-API router: no library, just the current location and
 * navigate(). Links to other pages in this app use <Link>.
 */
const EVENT = 'rrs:navigate';

function snapshot() {
  return { path: window.location.pathname, search: window.location.search };
}

export function navigate(to, { replace = false } = {}) {
  if (replace) window.history.replaceState({}, '', to);
  else window.history.pushState({}, '', to);
  window.dispatchEvent(new Event(EVENT));
  window.scrollTo(0, 0);
}

export function useLocation() {
  const [loc, setLoc] = useState(snapshot);
  useEffect(() => {
    const update = () => setLoc(snapshot());
    window.addEventListener('popstate', update);
    window.addEventListener(EVENT, update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener(EVENT, update);
    };
  }, []);
  return loc;
}

export function Link({ href, children, onClick, ...rest }) {
  function handle(event) {
    if (onClick) onClick(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(href);
  }
  return (
    <a href={href} onClick={handle} {...rest}>
      {children}
    </a>
  );
}
