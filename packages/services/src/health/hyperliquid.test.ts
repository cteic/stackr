import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchHyperliquidAccount, type HyperliquidAccountState } from '../hyperliquid.js';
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
    expect(pos?.native.ltv).toBeUndefined();
    expect(pos?.native.leverage).toBeCloseTo(2, 6);
    expect(pos?.oracle).toBe('hyperliquid-oracle');
  });

  it('derives maintenance margin from the leverage cap when the exchange omits it', () => {
    const [position] = makeAccount().positions;
    const pos = normalizeHyperliquidAccount(
      ADDR,
      makeAccount({
        crossMaintenanceMarginUsedUsd: undefined,
        positions: position === undefined ? [] : [{ ...position, maxLeverage: 40 }],
      })
    );
    // 20,000 / (2 * 40) = 250 of maintenance against 10,000 of equity.
    expect(pos?.liquidationRisk).toBeCloseTo(0.025, 6);
  });

  it.each([
    ['long', 9_990, 134.875, 125 / 134.875],
    ['short', 10_010, 135.125, 125 / 135.125],
    ['long', 10_100, 26.25, 125 / 26.25],
  ] as const)(
    'reports an isolated %s with liquidation at %d however healthy the account is',
    (side, liquidationPx, marginUsedUsd, expected) => {
      const [position] = makeAccount().positions;
      const isolated = {
        side,
        size: 1,
        positionValueUsd: 10_000,
        liquidationPx,
        marginUsedUsd,
        leverageType: 'isolated',
      } as const;
      const account = makeAccount({
        crossMaintenanceMarginUsedUsd: 0,
        positions: position === undefined ? [] : [{ ...position, ...isolated }],
      });
      const pos = normalizeHyperliquidAccount(ADDR, account);
      expect(pos?.liquidationRisk).toBeCloseTo(expected, 6);
    }
  );

  it('measures cross risk against cross equity, not the whole account', () => {
    const pos = normalizeHyperliquidAccount(ADDR, makeAccount({ crossAccountValueUsd: 5_000 }));
    expect(pos?.liquidationRisk).toBeCloseTo(0.5, 6);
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

/**
 * The `clearinghouseState` example from Hyperliquid's info endpoint docs
 * (https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/perpetuals):
 * one isolated 20x ETH long on a 50x market.
 */
const DOCUMENTED_ISOLATED_STATE = {
  assetPositions: [
    {
      position: {
        coin: 'ETH',
        cumFunding: { allTime: '514.085417', sinceChange: '0.0', sinceOpen: '0.0' },
        entryPx: '2986.3',
        leverage: { rawUsd: '-95.059824', type: 'isolated', value: 20 },
        liquidationPx: '2866.26936529',
        marginUsed: '4.967826',
        maxLeverage: 50,
        positionValue: '100.02765',
        returnOnEquity: '-0.0026789',
        szi: '0.0335',
        unrealizedPnl: '-0.0134',
      },
      type: 'oneWay',
    },
  ],
  crossMaintenanceMarginUsed: '0.0',
  crossMarginSummary: {
    accountValue: '13104.514502',
    totalMarginUsed: '0.0',
    totalNtlPos: '0.0',
    totalRawUsd: '13104.514502',
  },
  marginSummary: {
    accountValue: '13109.482328',
    totalMarginUsed: '4.967826',
    totalNtlPos: '100.02765',
    totalRawUsd: '13009.454678',
  },
  time: 1708622398623,
  withdrawable: '13104.514502',
};

describe('isolated risk against the documented clearinghouseState shape', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports isolated margin marked to market: marginUsed = rawUsd + positionValue', () => {
    const [entry] = DOCUMENTED_ISOLATED_STATE.assetPositions;
    if (entry === undefined) throw new Error('fixture has a position');
    const { leverage, marginUsed, positionValue } = entry.position;
    expect(Number(leverage.rawUsd) + Number(positionValue)).toBeCloseTo(Number(marginUsed), 6);
  });

  it('puts the documented liquidation price where equity meets maintenance', () => {
    const [entry] = DOCUMENTED_ISOLATED_STATE.assetPositions;
    if (entry === undefined) throw new Error('fixture has a position');
    const { leverage, liquidationPx, maxLeverage, szi } = entry.position;
    const notionalAtLiq = Number(szi) * Number(liquidationPx);
    const equityAtLiq = Number(leverage.rawUsd) + notionalAtLiq;
    expect(equityAtLiq).toBeCloseTo(notionalAtLiq / (2 * maxLeverage), 5);
  });

  it('reads the documented response into maintenance over isolated equity', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(DOCUMENTED_ISOLATED_STATE), { status: 200 })
    );
    const account = await fetchHyperliquidAccount(ADDR);
    const pos = normalizeHyperliquidAccount(ADDR, account);

    // Maintenance at the mark is 1% (50x cap) of 100.02765, against 4.967826 of equity.
    const expected = (100.02765 * 0.01) / 4.967826;
    expect(pos?.liquidationRisk).toBeCloseTo(expected, 5);
    expect(pos?.collateralValueUsd).toBeCloseTo(13_109.482328, 6);
    expect(pos?.debtValueUsd).toBeCloseTo(100.02765, 6);
    expect(pos?.native.leverage).toBeCloseTo(100.02765 / 13_109.482328, 9);
  });
});
