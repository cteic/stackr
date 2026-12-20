'use client';

import { NarrowPage } from '@/components/narrow-page';
import { loadSupabaseBrowserClient } from '@/lib/supabase/client';
import { supabaseConfig } from '@/lib/supabase/config';
import { Button, Callout, Card, Input } from '@stackr/ui';
import { useEffect, useState } from 'react';

type LoginState =
  | { phase: 'idle' }
  | { phase: 'sending' }
  | { phase: 'sent' }
  | { phase: 'error'; message: string };

/**
 * Email magic-link sign-in. Accounts are optional — they exist only to power
 * liquidation alerts (and later sync); the portfolio itself stays local.
 */
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<LoginState>({ phase: 'idle' });
  const configured = supabaseConfig() !== null;

  // Fetch the auth SDK after first paint so it is usually ready by submit.
  useEffect(() => {
    if (configured) {
      loadSupabaseBrowserClient().catch(() => undefined);
    }
  }, [configured]);

  async function sendMagicLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState({ phase: 'sending' });
    const supabase = await loadSupabaseBrowserClient().catch(() => null);
    if (supabase === null) {
      setState({
        phase: 'error',
        message: 'Sign-in could not load. Check your connection and try again.',
      });
      return;
    }
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    setState(error ? { phase: 'error', message: error.message } : { phase: 'sent' });
  }

  return (
    <NarrowPage>
      <h1 className="text-2xl font-bold mb-2">Sign in</h1>
      <p className="text-sm text-muted-foreground mb-6">
        An account powers liquidation alerts — your portfolio itself stays on this device, no
        account needed.
      </p>

      {!configured ? (
        <Callout variant="info">
          Sign-in isn&apos;t set up for this deployment yet — it only unlocks liquidation alerts.
          Your portfolio itself never needed an account.
        </Callout>
      ) : state.phase === 'sent' ? (
        <Callout variant="info">
          Check your email — we sent a sign-in link to {email}. Open it on this device.
        </Callout>
      ) : (
        <Card className="p-4">
          <form onSubmit={sendMagicLink} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="email" className="text-sm font-medium text-muted-foreground">
                Email
              </label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            {state.phase === 'error' ? <Callout variant="error">{state.message}</Callout> : null}
            <Button type="submit" disabled={state.phase === 'sending' || email.length === 0}>
              {state.phase === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
            </Button>
          </form>
        </Card>
      )}
    </NarrowPage>
  );
}
