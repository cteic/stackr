'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

import { supabaseConfig } from './config';

/**
 * The browser Supabase client, or null when the project isn't configured.
 *
 * Deliberately browser-only: keeping auth client-side means the app stays a static
 * export, which rules out middleware and dynamic route handlers, so auth runs
 * entirely client-side (PKCE magic-link, exchanged on /auth/callback). Server
 * components never read the session — the account surface is a client island.
 *
 * The SDK loads with `import()` on first use, so it stays out of the first-load
 * JS of /account, /login and /auth/callback. Pages decide whether accounts are
 * configured synchronously with `supabaseConfig()` and await the client after
 * first paint.
 */
let pending: Promise<SupabaseClient | null> | undefined;

export function loadSupabaseBrowserClient(): Promise<SupabaseClient | null> {
  if (pending !== undefined) {
    return pending;
  }
  const config = supabaseConfig();
  if (config === null) {
    pending = Promise.resolve(null);
    return pending;
  }
  pending = import('@supabase/ssr').then(
    ({ createBrowserClient }) => createBrowserClient(config.url, config.anonKey),
    (cause: unknown) => {
      // Forget a failed chunk load so the next call can retry it.
      pending = undefined;
      throw cause;
    }
  );
  return pending;
}

export type SupabaseClientState =
  { phase: 'loading' } | { phase: 'ready'; client: SupabaseClient } | { phase: 'unavailable' };

/** The browser client as React state: `loading` until the SDK chunk arrives. */
export function useSupabaseBrowserClient(): SupabaseClientState {
  const [state, setState] = useState<SupabaseClientState>({ phase: 'loading' });

  useEffect(() => {
    let cancelled = false;
    loadSupabaseBrowserClient()
      .then((client) => {
        if (!cancelled) {
          setState(client === null ? { phase: 'unavailable' } : { phase: 'ready', client });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ phase: 'unavailable' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
