import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const createBrowserClient = vi.fn((url: string, anonKey: string) => ({ url, anonKey }));

vi.mock('@supabase/ssr', () => ({ createBrowserClient }));

async function freshModule() {
  vi.resetModules();
  return import('./client');
}

beforeEach(() => {
  createBrowserClient.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('loadSupabaseBrowserClient', () => {
  it('resolves null without loading the SDK when accounts are not configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    const { loadSupabaseBrowserClient } = await freshModule();

    await expect(loadSupabaseBrowserClient()).resolves.toBeNull();
    expect(createBrowserClient).not.toHaveBeenCalled();
  });

  it('creates the client once and reuses it on later calls', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    const { loadSupabaseBrowserClient } = await freshModule();

    const first = await loadSupabaseBrowserClient();
    const second = await loadSupabaseBrowserClient();

    expect(first).toEqual({ url: 'https://proj.supabase.co', anonKey: 'anon-key' });
    expect(second).toBe(first);
    expect(createBrowserClient).toHaveBeenCalledTimes(1);
  });
});
