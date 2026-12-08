import { useEffect, useState } from 'react';

const NAV_EVENT = 'notver:navigate';

export function navigate(to: string, replace = false) {
  const clean = to.startsWith('/') ? to : `/${to}`;
  if (window.location.pathname === clean) return;
  if (replace) {
    window.history.replaceState(null, '', clean);
  } else {
    window.history.pushState(null, '', clean);
  }
  window.dispatchEvent(new Event(NAV_EVENT));
}

export function usePathname(): string {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    const sync = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', sync);
    window.addEventListener(NAV_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(NAV_EVENT, sync);
    };
  }, []);

  return pathname;
}
