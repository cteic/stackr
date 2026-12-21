// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AuthCallbackPage from './page';

const replace = vi.fn();
const getSession = vi.fn();
const exchangeCodeForSession = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
vi.mock('@/components/narrow-page', () => ({
  NarrowPage: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock('@/lib/supabase/config', () => ({
  supabaseConfig: () => ({ url: 'https://proj.supabase.co', anonKey: 'anon-key' }),
}));
vi.mock('@/lib/supabase/client', () => ({
  loadSupabaseBrowserClient: async () => ({ auth: { getSession, exchangeCodeForSession } }),
}));

beforeEach(() => {
  window.history.replaceState(null, '', '/auth/callback?code=abc');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('AuthCallbackPage', () => {
  it('goes to the account when the client already exchanged the code while starting', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null });
    // The verifier is used up by then, so a second exchange can only fail.
    exchangeCodeForSession.mockResolvedValue({
      error: { message: 'PKCE code verifier not found in storage.' },
    });

    render(<AuthCallbackPage />);

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/account'));
    expect(screen.queryByText(/PKCE code verifier/)).toBeNull();
  });

  it('exchanges the code itself when the client holds no session yet', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    exchangeCodeForSession.mockResolvedValue({ error: null });

    render(<AuthCallbackPage />);

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/account'));
    expect(exchangeCodeForSession).toHaveBeenCalledWith('abc');
  });

  it('shows the reason when the code cannot be exchanged', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    exchangeCodeForSession.mockResolvedValue({ error: { message: 'Link expired' } });

    render(<AuthCallbackPage />);

    expect(await screen.findByText('Link expired')).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});
