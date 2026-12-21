'use client';

import { NarrowPage } from '@/components/narrow-page';
import { loadSupabaseBrowserClient } from '@/lib/supabase/client';
import { supabaseConfig } from '@/lib/supabase/config';
import { Callout, Spinner } from '@stackr/ui';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

interface SignInOutcome {
  error: { message: string } | null;
}

/**
 * The client exchanges the code by itself while it starts, when the link is
 * opened in the browser that asked for it, and that uses up the stored
 * verifier. So read the session first, and exchange here only when the client
 * did not: a second exchange of the same code always fails.
 */
async function completeSignIn(supabase: SupabaseClient, code: string): Promise<SignInOutcome> {
  const { data } = await supabase.auth.getSession();
  if (data.session !== null) {
    return { error: null };
  }
  return supabase.auth.exchangeCodeForSession(code);
}

/**
 * Lands the magic link. The PKCE code exchange runs client-side (this page,
 * not a route handler) so the page needs no server runtime — the
 * mobile target has no server to run middleware or dynamic routes on.
 */
export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (supabaseConfig() === null) {
      setError('Accounts are not configured in this environment.');
      return;
    }

    const code = new URLSearchParams(window.location.search).get('code');
    if (code === null) {
      setError('This sign-in link is missing its code. Request a fresh one.');
      return;
    }

    let cancelled = false;
    loadSupabaseBrowserClient()
      .then((supabase) => {
        if (supabase === null) {
          throw new Error('Supabase client unavailable');
        }
        return completeSignIn(supabase, code);
      })
      .then(({ error: exchangeError }) => {
        if (cancelled) {
          return;
        }
        if (exchangeError) {
          setError(exchangeError.message);
        } else {
          router.replace('/account');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Sign-in failed. Request a fresh link.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <NarrowPage>
      {error === null ? (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Spinner /> Signing you in…
        </div>
      ) : (
        <Callout variant="error">{error}</Callout>
      )}
    </NarrowPage>
  );
}
