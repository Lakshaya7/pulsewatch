import { useSyncExternalStore } from 'react';

const listeners = new Set();

export const normalizePath = (rawPath) => {
  if (!rawPath || rawPath === '/') return '/';
  const cleaned = rawPath.split('?')[0].split('#')[0];
  if (!cleaned || cleaned === '/') return '/';
  return cleaned.endsWith('/') ? cleaned.slice(0, -1) : cleaned;
};

const subscribe = (listener) => {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
};

const getSnapshot = () => normalizePath(window.location.pathname);

export const usePathname = () =>
  useSyncExternalStore(subscribe, getSnapshot, () => '/');

export const navigate = (to, { replace = false } = {}) => {
  const target = normalizePath(to);
  if (target === getSnapshot() && !replace) {
    window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }

  if (replace) {
    window.history.replaceState(null, '', target);
  } else {
    window.history.pushState(null, '', target);
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
  listeners.forEach((listener) => listener());
};

// Keep Cmd/Ctrl/Shift/middle-click opening in a new tab naturally
export const shouldHandleLinkClick = (e) =>
  !e.defaultPrevented &&
  e.button === 0 &&
  !e.metaKey &&
  !e.altKey &&
  !e.ctrlKey &&
  !e.shiftKey;