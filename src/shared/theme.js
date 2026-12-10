import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'color-scheme';
const MEDIA_QUERY = '(prefers-color-scheme: dark)';

function readStoredScheme() {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function readSystemScheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia(MEDIA_QUERY).matches ? 'dark' : 'light';
}

function syncMetaScheme(stored) {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', stored ?? 'light dark');
}

/**
 * Manages light/dark color scheme with system-preference default and
 * two-state toggle semantics (reverts to system when toggling back).
 */
export function useColorScheme() {
  const [stored, setStored] = useState(readStoredScheme);
  const [system, setSystem] = useState(readSystemScheme);

  useEffect(() => {
    syncMetaScheme(stored);
  }, [stored]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia(MEDIA_QUERY);
    const onSystemChange = (e) => setSystem(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', onSystemChange);

    const onStorage = (e) => {
      if (e.key === STORAGE_KEY) setStored(readStoredScheme());
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mq.removeEventListener('change', onSystemChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const resolved = stored ?? system;

  const toggle = useCallback(() => {
    const currentRendered = stored ?? system;
    const target = currentRendered === 'dark' ? 'light' : 'dark';
    const nextStored = target === system ? null : target;
    try {
      if (nextStored === null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, nextStored);
    } catch {
      // Ignore storage errors; in-memory state still updates the page.
    }
    setStored(nextStored);
  }, [stored, system]);

  return { resolved, stored, system, toggle };
}
