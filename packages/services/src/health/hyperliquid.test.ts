import { describe, expect, it } from 'vitest';

import type { HyperliquidAccountState } from '../hyperliquid.js';
import { fetchHyperliquidPosition, normalizeHyperliquidAccount } from './hyperliquid.js';

const ADDR = '0x1111111111111111111111111111111111111111';

function makeAccount(overrides: Partial<HyperliquidAccountState> = {}): HyperliquidAccountState {
  return {
    address: ADDR,
    accountValueUsd: 10_000,
    totalMarginUsedUsd: 4_000,
    totalNtlPosUsd: 20_000,
    withdrawableUsd: 6_000,
    crossMaintenanceMarginUsedUsd: 2_500,
    positions: [
      {
        coin: 'BTC',
        side: 'long',
        size: 0.2,
        entryPx: 100_000,
        positionValueUsd: 20_000,
        unrealizedPnlUsd: 250,
        returnOnEquityPct: 6.25,
        liquidationPx: 62_500,
        leverageValue: 5,
        leverageType: 'cross',
        marginUsedUsd: 4_000,
      },
    ],
    ...overrides,
  };
}

describe('normalizeHyperliquidAccount', () => {
  it('returns null when there are no open perp positions', () => {
    const pos = normalizeHyperliquidAccount(
      ADDR,
      makeAccount({ positions: [], totalNtlPosUsd: 0, totalMarginUsedUsd: 0 })
    );
    expect(pos).toBeNull();
  });

  it('computes liquidation risk from crossMaintenanceMarginUsed / accountValueUsd', () => {
    const pos = normalizeHyperliquidAccount(ADDR, makeAccount());
    expect(pos).not.toBeNull();
    expect(pos?.protocol).toBe('hyperliquid');
    expect(pos?.chain).toBe('eth');
    expect(pos?.collateralValueUsd).toBe(10_000);
    expect(pos?.debtValueUsd).toBe(20_000);
    expect(pos?.liquidationRisk).toBeCloseTo(0.25, 6);
    expect(pos?.native.healthFactor).toBeCloseTo(4, 6);
    expect(pos?.native.ltv).toBeCloseTo(0.4, 6);
    expect(pos?.oracle).toBe('hyperliquid-oracle');
  });

  it('falls back to half initial margin when crossMaintenanceMarginUsedUsd is omitted', () => {
    const pos = normalizeHyperliquidAccount(
      ADDR,
      makeAccount({ crossMaintenanceMarginUsedUsd: undefined })
    );
    expect(pos?.liquidationRisk).toBeCloseTo(0.2, 6);
    expect(pos?.native.healthFactor).toBeCloseTo(5, 6);
  });

  it('reports liquidationRisk >= 1 when equity is depleted', () => {
    const pos = normalizeHyperliquidAccount(
      ADDR,
      makeAccount({ accountValueUsd: 2_000, crossMaintenanceMarginUsedUsd: 2_500 })
    );
    expect(pos?.liquidationRisk).toBeCloseTo(1.25, 6);
  });
});

describe('fetchHyperliquidPosition', () => {
  it('validates the EVM address before querying', async () => {
    await expect(
      fetchHyperliquidPosition('not-an-address', async () => makeAccount())
    ).rejects.toThrow();
  });

  it('delegates to the injected reader and normalizes the result', async () => {
    const pos = await fetchHyperliquidPosition(ADDR, async () => makeAccount());
    expect(pos?.protocol).toBe('hyperliquid');
    expect(pos?.address).toBe(ADDR);
  });
});
