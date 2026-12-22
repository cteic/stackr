import { useCallback, useSyncExternalStore } from 'react';

function serverSnapshot(): boolean {
  return false;
}

/**
 * Whether `query` matches, kept current as the window changes. The server and
 * the hydrating render read false, so the first client render matches the
 * server's HTML; the real value follows straight after.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query]
  );
  const read = useCallback(() => window.matchMedia(query).matches, [query]);
  return useSyncExternalStore(subscribe, read, serverSnapshot);
}
