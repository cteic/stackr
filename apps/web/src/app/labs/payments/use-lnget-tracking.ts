import { useEffect, useRef, useState } from 'react';
import { parseLngetSnapshot, type LngetSnapshot } from '@stackr/payment-activity/live';

export function useLngetTracking() {
  const [enabled, setEnabled] = useState(false);
  const [snapshot, setSnapshot] = useState<LngetSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  function start(): void {
    generation.current += 1;
    setSnapshot(null);
    setError(null);
    setEnabled(true);
  }
  function stop(): void {
    generation.current += 1;
    setEnabled(false);
    setSnapshot(null);
    setError(null);
  }

  useEffect(() => {
    if (!enabled) return;
    const current = generation.current;
    const controller = new AbortController();
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh(): Promise<void> {
      try {
        const response = await fetch('/api/payment-activity', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Local tracking unavailable.');
        const next = parseLngetSnapshot(await response.text());
        if (active && generation.current === current) {
          setSnapshot(next);
          setError(null);
        }
      } catch {
        if (active && generation.current === current)
          setError(
            'Local tracking is unavailable. Any shown records are from the last successful update. Retrying.',
          );
      } finally {
        if (active && generation.current === current)
          timer = setTimeout(() => {
            void refresh();
          }, 2000);
      }
    }
    void refresh();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled]);

  return { enabled, snapshot, error, start, stop };
}
