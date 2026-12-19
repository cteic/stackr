import type { HealthPosition } from '@stackr/models';
import { useHealthPositions } from '@stackr/queries';
import type * as ServicesModule from '@stackr/services';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { fetchLegacy, fetchZestV2 } = vi.hoisted(() => ({
  fetchLegacy: vi.fn(),
  fetchZestV2: vi.fn(),
}));

vi.mock('@stackr/services', async (importOriginal) => {
  const actual = await importOriginal<typeof ServicesModule>();
  return {
    ...actual,
    // Use real TanStack queries with replaceable service boundaries.
    healthAdapters: actual.healthAdapters.map((adapter) => ({
      ...adapter,
      fetchPosition: adapter.protocol === 'zest' ? fetchLegacy : async () => null,
    })),
    fetchZestV2Position: fetchZestV2,
  };
});

const address = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
const legacy: HealthPosition = {
  chain: 'stx',
  protocol: 'zest',
  address,
  collateralValueUsd: 1_000,
  debtValueUsd: 500,
  native: {},
  oracle: 'zest',
  liquidationRisk: 0.4,
  updatedAt: '2026-06-11T00:00:00.000Z',
};

const clients: QueryClient[] = [];
function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  clients.push(queryClient);
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <>{children}</>
      </QueryClientProvider>
    );
  }
  return renderHook(() => useHealthPositions({ stx: [address] }), { wrapper: Wrapper }).result;
}

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  fetchLegacy.mockReset();
  fetchZestV2.mockReset();
});

describe('lending health results', () => {
  it('updates V2 through refresh without moving unpriced positions into priced results', async () => {
    fetchLegacy.mockResolvedValue(legacy);
    const initial = { address, collateralAssetCount: 1, debtAssetCount: 1 };
    const refreshed = { ...initial, collateralAssetCount: 2, debtAssetCount: 0 };
    fetchZestV2.mockImplementation(async (requested: string) =>
      requested === address ? initial : null
    );
    const result = mount();
    await waitFor(() => {
      expect(result.current.positions).toEqual([legacy]);
      expect(result.current.zestV2Positions).toEqual([initial]);
    });

    fetchZestV2.mockImplementation(async (requested: string) =>
      requested === address ? refreshed : null
    );
    act(() => result.current.refresh());

    await waitFor(() => {
      expect(result.current.positions).toEqual([legacy]);
      expect(result.current.zestV2Positions).toEqual([refreshed]);
    });
  });

  it('does not present a V2 outage as an empty result', async () => {
    fetchLegacy.mockResolvedValue(null);
    fetchZestV2.mockRejectedValue(new Error('Unavailable'));
    const result = mount();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.positions).toEqual([]);
    expect(result.current.zestV2Positions).toEqual([]);
  });
});
