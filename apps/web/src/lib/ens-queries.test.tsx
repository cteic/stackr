import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useEnsAddress, useEnsName } from './ens-queries';

// The viem-backed client is a separate module so the dashboard does not ship
// it in first-load JS. These tests stand in for it without network access.
const client = vi.hoisted(() => ({
  lookupEnsName: vi.fn<(address: `0x${string}`) => Promise<string | null>>(),
  lookupEnsAddress: vi.fn<(name: string) => Promise<`0x${string}` | null>>(),
}));
vi.mock('./ens-client', () => client);

const ADDRESS = '0x1111111111111111111111111111111111111111';

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useEnsName', () => {
  it('resolves the name through the lazily loaded client', async () => {
    client.lookupEnsName.mockResolvedValue('stackr.eth');
    const { result } = renderHook(() => useEnsName(ADDRESS), { wrapper });

    await waitFor(() => expect(result.current.data).toBe('stackr.eth'));
    expect(client.lookupEnsName).toHaveBeenCalledWith(ADDRESS);
  });

  it('does not load the client without an address', () => {
    const { result } = renderHook(() => useEnsName(undefined), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(client.lookupEnsName).not.toHaveBeenCalled();
  });
});

describe('useEnsAddress', () => {
  it('resolves an .eth name through the lazily loaded client', async () => {
    client.lookupEnsAddress.mockResolvedValue(ADDRESS);
    const { result } = renderHook(() => useEnsAddress('stackr.eth'), { wrapper });

    await waitFor(() => expect(result.current.data).toBe(ADDRESS));
    expect(client.lookupEnsAddress).toHaveBeenCalledWith('stackr.eth');
  });

  it('skips names that are not .eth', () => {
    const { result } = renderHook(() => useEnsAddress('stackr.btc'), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(client.lookupEnsAddress).not.toHaveBeenCalled();
  });
});
